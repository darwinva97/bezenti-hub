/** The Thread and shell subscriptions of the WebSocket: a snapshot, then the live events. */

import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as Option from "effect/Option";
import * as Stream from "effect/Stream";
import { rpcInitialItems } from "./rpcInitialItems.ts";
import {
  OrchestrationV2GetShellSnapshotError,
  OrchestrationV2GetThreadProjectionError,
  type OrchestrationProjectShell,
  type OrchestrationV2ShellSnapshot,
  type OrchestrationV2ShellStreamItem,
  type OrchestrationV2ThreadStreamItem,
  type ApplicationStoredEvent,
  ThreadId,
} from "@t3tools/contracts";

import * as ThreadManagementService from "./orchestration-v2/ThreadManagementService.ts";
import {
  SHELL_EVENT_BATCH_SIZE,
  applyShellStreamWireOptions,
  bufferShellLiveStream,
  coalesceShellApplicationEvents,
  composeShellStreamWithEnrichment,
  dedupeShellEnrichment,
  guardShellChains,
  shellStreamItemFromEnrichmentRefresh,
  shellStreamItemFromThreadShell,
  shellStreamItemsFromInitialSnapshot,
  loadSubscriberShellSnapshot,
  planShellResume,
  resumeIdentityRoots,
  shellStreamItemsFromResumeSnapshot,
  shouldPublishShellApplicationEvent,
  skipUnchangedThreadShells,
  toShellApplicationEvent,
  type ShellApplicationEvent,
} from "./orchestration-v2/ShellStream.ts";
import { shellReplayFromChanges } from "./orchestration-v2/ShellChangeLog.ts";
import { ORCHESTRATION_V2_PROJECTION_SCHEMA_VERSION } from "./orchestration-v2/ProjectionStore.ts";
import {
  coalesceLiveUpdatedEvents,
  coalesceThreadLiveStream,
} from "./orchestration-v2/ThreadLiveEventCoalescer.ts";
import {
  buildBoundedThreadStreamSnapshot,
  decideThreadResume,
  isThreadReplayRawPayloadSafe,
  threadReplayEncodedBytes,
  THREAD_RESUME_MAX_REPLAY_EVENTS,
  withLiveTextDeltas,
} from "./orchestration-v2/ThreadStream.ts";
import {
  THREAD_HISTORY_PAGE_POLICY,
  THREAD_HISTORY_SNAPSHOT_ROW_LIMIT,
} from "./orchestration-v2/threadHistoryPaging.ts";
import {
  compactThreadStreamItemForWire,
  makeLiveBodyDeduper,
  projectDomainEventForWire,
  projectThreadProjectionForWire,
  threadStreamEventItem,
} from "./orchestration-v2/WireProjection.ts";
import { dedupeSnapshotBodies } from "@t3tools/shared/orchestrationV2DedupedBodies";
import * as ProjectStore from "./orchestration-v2/ProjectStore.ts";
import * as OrchestrationEventStore from "./persistence/OrchestrationEventStore.ts";
import * as ProjectEnrichmentService from "./project/ProjectEnrichmentService.ts";
import * as ProjectService from "./project/ProjectService.ts";
import type * as ProviderRegistry from "./provider/ProviderRegistry.ts";
import * as SpaceVisibility from "./spaces/SpaceVisibility.ts";
import * as SqlClient from "effect/sql/SqlClient";

export function shouldUseBoundedThreadSnapshot(input: {
  readonly acceptBoundedSnapshot?: boolean;
  readonly acceptDeferredWork?: boolean;
}): boolean {
  return input.acceptBoundedSnapshot === true;
}

export const enrichProjectShells = Effect.fn("ws.orchestrationV2.enrichProjectShells")(
  (projects: ReadonlyArray<OrchestrationProjectShell>) =>
    Effect.flatMap(ProjectEnrichmentService.ProjectEnrichmentService, (projectEnrichment) =>
      Effect.forEach(
        projects,
        (project) =>
          projectEnrichment.getAvailable(project.workspaceRoot).pipe(
            Effect.map((enrichment) => ({
              project: {
                ...project,
                repositoryIdentity: enrichment.repositoryIdentity,
              },
              repositoryIdentityResolved: enrichment.repositoryIdentityResolved,
            })),
          ),
        { concurrency: 16 },
      ).pipe(
        Effect.map((enriched) => ({
          projects: enriched.map((entry) => entry.project),
          resolvedRepositoryIdentityRoots: enriched
            .filter((entry) => entry.repositoryIdentityResolved)
            .map((entry) => entry.project.workspaceRoot),
        })),
      ),
    ),
);

export const subscribeOrchestrationV2Thread = Effect.fn("ws.orchestrationV2.subscribeThread")(
  function* (
    input: {
      readonly threadId: ThreadId;
      readonly afterSequence?: number;
      readonly requestCompletionMarker?: boolean;
      readonly acceptBoundedSnapshot?: boolean;
      readonly acceptDeferredWork?: boolean;
      readonly acceptDeferredTurns?: boolean;
      readonly acceptCompactTurnItems?: boolean;
      readonly acceptDedupedBodies?: boolean;
      readonly acceptCompactIds?: boolean;
      readonly acceptTextDeltas?: boolean;
      readonly acceptCompactItemBodies?: boolean;
      readonly acceptPrunedOffWindowMessages?: boolean;
      readonly acceptHistoryGap?: boolean;
    },
    preloadAdapter?: ProviderRegistry.ProviderRegistry["Service"]["preloadAdapter"],
  ) {
    const threadManagement = yield* ThreadManagementService.ThreadManagementService;
    const dedupeBodies = input.acceptDedupedBodies === true;
    const textDeltas = input.acceptTextDeltas === true;
    const compactItemBodies = input.acceptCompactItemBodies === true;
    const pruneOffWindowMessages =
      input.acceptBoundedSnapshot === true && input.acceptPrunedOffWindowMessages === true;
    // Replay, snapshot, and live tail share one encoder and deduper: each must see every delivered record.
    // Compact after delta encoding: a settling item's final chunk must match its full streamed text.
    const withLiveDedupe = <E, R>(stream: Stream.Stream<OrchestrationV2ThreadStreamItem, E, R>) => {
      const withDeltas = textDeltas ? withLiveTextDeltas(stream) : stream;
      const compacted = compactItemBodies
        ? Stream.map(withDeltas, compactThreadStreamItemForWire)
        : withDeltas;
      return dedupeBodies
        ? Stream.suspend(() => Stream.map(compacted, makeLiveBodyDeduper()))
        : compacted;
    };
    const applicationEvents = yield* OrchestrationEventStore.OrchestrationEventStore;

    yield* Effect.annotateCurrentSpan({
      "orchestration_v2.thread_id": input.threadId,
    });
    yield* threadManagement.ensureLegacyTranscript(input.threadId).pipe(
      Effect.mapError(
        (cause) =>
          new OrchestrationV2GetThreadProjectionError({
            threadId: input.threadId,
            message: `Failed to hydrate migrated thread ${input.threadId}`,
            cause,
          }),
      ),
    );

    const eventStreamFrom = (afterSequence: number) =>
      threadManagement
        .streamStoredEventsFrom({
          threadId: input.threadId,
          afterSequence,
        })
        .pipe(
          Stream.map(threadStreamEventItem),
          coalesceThreadLiveStream,
          Stream.mapError(
            (cause) =>
              new OrchestrationV2GetThreadProjectionError({
                threadId: input.threadId,
                message: `Failed while streaming orchestration V2 thread ${input.threadId}`,
                cause,
              }),
          ),
        );

    const loadReplayThrough = (afterSequence: number, throughSequence: number) =>
      applicationEvents
        .readAgentEvents({
          threadId: input.threadId,
          afterSequence,
          throughSequence,
          limit: THREAD_RESUME_MAX_REPLAY_EVENTS + 1,
          // Downgrades can leave unknown rows; skip them and resume live from highWater so later events survive.
          skipUnknownEventTypes: true,
        })
        .pipe(
          Stream.map((stored) => ({
            kind: "event" as const,
            sequence: stored.sequence,
            event: projectDomainEventForWire(stored.event),
          })),
          Stream.runCollect,
          Effect.map((items) => Array.from(items)),
          Effect.mapError(
            (cause) =>
              new OrchestrationV2GetThreadProjectionError({
                threadId: input.threadId,
                message: `Failed while replaying orchestration V2 thread ${input.threadId}`,
                cause,
              }),
          ),
        );

    // The marker shares the initial chunk, so RPC sends it without waiting for an Ack.
    const initialThenLive = (
      items: ReadonlyArray<OrchestrationV2ThreadStreamItem>,
      liveAfterSequence: number,
    ) =>
      rpcInitialItems(
        input.requestCompletionMarker === true
          ? [...items, { kind: "synchronized" as const }]
          : items,
      ).pipe(Stream.concat(eventStreamFrom(liveAfterSequence)), withLiveDedupe);

    const snapshotThenLive = Effect.fn("ws.orchestrationV2.threadSnapshotThenLive")(function* () {
      const useBoundedSnapshot = shouldUseBoundedThreadSnapshot(input);
      const snapshot = yield* (
        useBoundedSnapshot
          ? threadManagement.getThreadSnapshotWindow(input.threadId, {
              rowLimit: THREAD_HISTORY_SNAPSHOT_ROW_LIMIT,
              deferWork:
                input.acceptDeferredWork === true
                  ? input.acceptDeferredTurns === true
                    ? "turn"
                    : true
                  : false,
              pruneOffWindowMessages,
              detachPrompt: input.acceptHistoryGap === true,
              userTurnLimit: THREAD_HISTORY_PAGE_POLICY.maxUserTurns,
            })
          : threadManagement.getThreadSnapshot(input.threadId)
      ).pipe(
        Effect.mapError(
          (cause) =>
            new OrchestrationV2GetThreadProjectionError({
              threadId: input.threadId,
              message: `Failed to load orchestration V2 thread ${input.threadId}`,
              cause,
            }),
        ),
      );
      if (preloadAdapter)
        yield* preloadAdapter(snapshot.projection.thread.modelSelection.instanceId);
      const { snapshotSequence } = snapshot;
      const snapshotItem = useBoundedSnapshot
        ? buildBoundedThreadStreamSnapshot({
            ...snapshot,
            compactTurnItems: input.acceptCompactTurnItems === true,
            dedupeBodies,
            compactIds: input.acceptCompactIds === true,
            compactItemBodies,
            pruneOffWindowMessages,
          })
        : (() => {
            const projection = projectThreadProjectionForWire(snapshot.projection, {
              compactItemBodies,
            });
            return {
              kind: "snapshot" as const,
              snapshotSequence,
              projection: dedupeBodies ? dedupeSnapshotBodies(projection) : projection,
            };
          })();
      return initialThenLive([snapshotItem], snapshotSequence);
    });

    // Subscribe before reading persisted events to retain concurrent publishes; clients dedupe overlap by sequence.
    if (input.afterSequence !== undefined) {
      const highWater = yield* applicationEvents.latestAgentSequence(input.threadId).pipe(
        Effect.mapError(
          (cause) =>
            new OrchestrationV2GetThreadProjectionError({
              threadId: input.threadId,
              message: `Failed to prepare orchestration V2 thread ${input.threadId} replay`,
              cause,
            }),
        ),
      );
      const prunedThrough = yield* applicationEvents.prunedThroughSequence.pipe(
        Effect.mapError(
          (cause) =>
            new OrchestrationV2GetThreadProjectionError({
              threadId: input.threadId,
              message: `Failed to prepare orchestration V2 thread ${input.threadId} replay`,
              cause,
            }),
        ),
      );
      // An idle thread's cursor sits at its own high-water: nothing was missed, so replay nothing.
      if (
        input.afterSequence > highWater ||
        (input.afterSequence < highWater && input.afterSequence < prunedThrough)
      ) {
        return yield* snapshotThenLive();
      }
      const stats = yield* applicationEvents
        .getAgentReplayStats({
          threadId: input.threadId,
          afterSequence: input.afterSequence,
          throughSequence: highWater,
          maxEvents: THREAD_RESUME_MAX_REPLAY_EVENTS,
        })
        .pipe(
          Effect.mapError(
            (cause) =>
              new OrchestrationV2GetThreadProjectionError({
                threadId: input.threadId,
                message: `Failed to measure orchestration V2 thread ${input.threadId} replay`,
                cause,
              }),
          ),
        );
      // Bound stored and projected payload bytes separately; neither bounds process memory.
      if (
        stats.eventCount > THREAD_RESUME_MAX_REPLAY_EVENTS ||
        !isThreadReplayRawPayloadSafe(stats.rawPayloadBytes)
      ) {
        return yield* snapshotThenLive();
      }
      if (stats.hasCreateEvent) {
        const shell = yield* threadManagement.getThreadShell(input.threadId).pipe(
          Effect.mapError(
            (cause) =>
              new OrchestrationV2GetThreadProjectionError({
                threadId: input.threadId,
                message: `Failed to locate recreated orchestration V2 thread ${input.threadId}`,
                cause,
              }),
          ),
        );
        // Retained creation events may describe deleted threads; replace replay only if a snapshot exists.
        if (shell !== null) return yield* snapshotThenLive();
      }
      const replayed = yield* loadReplayThrough(input.afterSequence, highWater);
      // Pruning publishes its boundary before deleting, so a pass during the read shows up here.
      if (
        input.afterSequence < highWater &&
        input.afterSequence <
          (yield* applicationEvents.prunedThroughSequence.pipe(
            Effect.mapError(
              (cause) =>
                new OrchestrationV2GetThreadProjectionError({
                  threadId: input.threadId,
                  message: `Failed to prepare orchestration V2 thread ${input.threadId} replay`,
                  cause,
                }),
            ),
          ))
      ) {
        return yield* snapshotThenLive();
      }
      // A deleted thread reads as gone: its replay starts at the deletion.
      const deletion = replayed.findLastIndex((item) => item.event.type === "thread.deleted");
      const replay = coalesceLiveUpdatedEvents(
        deletion === -1 ? replayed : replayed.slice(deletion),
      );
      const plan = decideThreadResume({
        afterSequence: input.afterSequence,
        highWater,
        replayEventCount: replay.length,
        replayEncodedBytes: threadReplayEncodedBytes(replay),
      });
      if (plan.mode === "snapshot") {
        return yield* snapshotThenLive();
      }
      return initialThenLive(replay, highWater);
    }

    return yield* snapshotThenLive();
  },
);

/** The same shell subscription from a fresh snapshot instead of a resume cursor. */
export const withoutResumeCursor = <I extends { readonly afterSequence?: number }>({
  afterSequence: _afterSequence,
  ...rest
}: I): Omit<I, "afterSequence"> => rest;

// Subscribers receive the same committed object. Share the compact identity, so
// neither slow consumers nor reads waiting on SQLite keep transcript bodies alive.
const liveShellEvents = new WeakMap<ApplicationStoredEvent, ShellApplicationEvent>();
const projectLiveShellEvent = (stored: ApplicationStoredEvent) => {
  const existing = liveShellEvents.get(stored);
  if (existing) return existing;
  const compact = toShellApplicationEvent(stored);
  liveShellEvents.set(stored, compact);
  return compact;
};
type ShellRead = ReturnType<
  ThreadManagementService.ThreadManagementService["Service"]["getThreadShell"]
>;
const shellReads = new WeakMap<
  Extract<ShellApplicationEvent, { event: unknown }>["event"],
  ShellRead
>();

export const subscribeOrchestrationV2Shell = Effect.fn("ws.orchestrationV2.subscribeShell")(
  function* (input: {
    readonly afterSequence?: number;
    readonly httpSnapshotFallback?: true;
    readonly knownProjectIdentities?: string;
    readonly requestCompletionMarker?: boolean;
    readonly omitIdleSubagents?: boolean;
    readonly omitOlderSettled?: boolean;
    readonly compactShell?: boolean;
    readonly compactIds?: boolean;
    readonly acceptShellDeltas?: boolean;
  }) {
    const sql = yield* SqlClient.SqlClient;
    const threadManagement = yield* ThreadManagementService.ThreadManagementService;
    const applicationEvents = yield* OrchestrationEventStore.OrchestrationEventStore;
    const projects = yield* ProjectStore.ProjectStoreV2;
    const projectService = yield* ProjectService.ProjectService;
    const projectEnrichment = yield* ProjectEnrichmentService.ProjectEnrichmentService;
    const spaceVisibility = yield* SpaceVisibility.SpaceVisibility;
    // Read per batch, so a new Membership shows up in later deltas without resubscribing.
    const { visibility: currentVisibility, lostAccessSince } = yield* SpaceVisibility.CurrentViewer;
    const visibleProjects = (all: ReadonlyArray<OrchestrationProjectShell>) =>
      currentVisibility.pipe(
        Effect.map((visibility) =>
          all.filter((project) => SpaceVisibility.seesProject(visibility, project)),
        ),
      );
    let subagentThreadIds = new Set<string>();
    const filterSubagentTranscript = (stored: ApplicationStoredEvent) =>
      shouldPublishShellApplicationEvent(stored, subagentThreadIds);

    const enrichmentChanges = yield* projectEnrichment.subscribeChanges;
    const loadProjectMetadataSnapshot = Effect.fn("ws.orchestrationV2.loadProjectMetadataSnapshot")(
      function* (snapshotSequence: number) {
        const enriched = yield* enrichProjectShells(
          yield* visibleProjects(yield* projects.listShells()),
        );
        return {
          snapshot: {
            schemaVersion: ORCHESTRATION_V2_PROJECTION_SCHEMA_VERSION,
            snapshotSequence,
            projects: enriched.projects,
            threads: [],
            archivedThreads: [],
          } as OrchestrationV2ShellSnapshot,
          resolvedRepositoryIdentityRoots: enriched.resolvedRepositoryIdentityRoots,
        };
      },
    );
    const loadSnapshot = Effect.fn("ws.orchestrationV2.loadShellSnapshot")(function* () {
      const spaceIds = SpaceVisibility.spaceFilter(yield* currentVisibility);
      const forSubscriber = yield* loadSubscriberShellSnapshot({
        sql,
        listShellIndex: threadManagement.listActiveShellIndex({ spaceIds }),
        readThreads: (threadIds) =>
          threadManagement.readShellSnapshot({
            location: "active",
            spaceIds,
            ...(threadIds === undefined ? {} : { threadIds }),
          }),
        listProjects: projects.listShells().pipe(Effect.flatMap(visibleProjects)),
        latestSequence: applicationEvents.latestApplicationSequence,
        options: {
          omitIdleSubagents: input.omitIdleSubagents === true,
          omitOlderSettled: input.omitOlderSettled === true,
        },
      });
      subagentThreadIds = forSubscriber.subagentThreadIds;
      const enriched = yield* enrichProjectShells(forSubscriber.snapshot.projects);
      return {
        snapshot: {
          ...forSubscriber.snapshot,
          projects: enriched.projects,
        } as OrchestrationV2ShellSnapshot,
        resolvedRepositoryIdentityRoots: enriched.resolvedRepositoryIdentityRoots,
      };
    });
    const projectItem = Effect.fn("ws.orchestrationV2.projectShellItem")(function* (
      stored: Extract<ShellApplicationEvent, { readonly aggregateKind: "project" }>,
    ) {
      if (stored.type === "project.deleted") {
        return {
          kind: "project.removed" as const,
          sequence: stored.sequence,
          projectId: stored.aggregateId,
        };
      }
      const project = yield* projectService.getShell(stored.aggregateId);
      return Option.match(project, {
        onNone: () => ({
          kind: "project.removed" as const,
          sequence: stored.sequence,
          projectId: stored.aggregateId,
        }),
        onSome: (value) => ({
          kind: "project.updated" as const,
          sequence: stored.sequence,
          project: value,
        }),
      });
    });

    const projectShellItems = Effect.fn("ws.orchestrationV2.projectShellItems")(function* (
      events: ReadonlyArray<ShellApplicationEvent>,
    ) {
      const coalesced = yield* visibleShellEvents(coalesceShellApplicationEvents(events));
      const missing = coalesced.flatMap((stored) =>
        "event" in stored && !shellReads.has(stored.event) ? [stored.event] : [],
      );
      // Share work only for this exact commit. Each socket still filters and
      // coalesces independently, and a new commit gets its own read immediately.
      if (missing.length > 0) {
        const threadIds = missing.map(({ threadId }) => threadId);
        const readBatch = yield* Effect.cached(
          threadIds.length > 1
            ? threadManagement.getShellSnapshot({ threadIds }).pipe(
                Effect.map(
                  (batch) =>
                    new Map(
                      [...batch.threads, ...batch.archivedThreads].map(
                        (shell) => [shell.id, shell] as const,
                      ),
                    ),
                ),
                Effect.orElseSucceed(() => null),
              )
            : Effect.succeed(null),
        );
        for (const key of missing) {
          if (shellReads.has(key)) continue;
          const read = yield* Effect.cached(
            readBatch.pipe(
              Effect.flatMap((batch) =>
                batch === null
                  ? threadManagement.getThreadShell(key.threadId)
                  : Effect.succeed(batch.get(key.threadId) ?? null),
              ),
            ),
          );
          shellReads.set(key, read);
        }
      }
      return yield* Effect.forEach(
        coalesced,
        (stored) =>
          Effect.gen(function* () {
            if ("aggregateKind" in stored) {
              return yield* projectItem(stored);
            }
            const shell = yield* shellReads.get(stored.event)!;
            return shellStreamItemFromThreadShell({ stored, shell });
          }),
        { concurrency: 8 },
      );
    });

    // A delta for a Project or Thread this viewer cannot see is dropped before it is read.
    const visibleShellEvents = Effect.fn("ws.orchestrationV2.visibleShellEvents")(function* (
      events: ReadonlyArray<ShellApplicationEvent>,
    ) {
      const visibility = yield* currentVisibility;
      if (visibility.all) return events;
      const [threads, projectIds] = yield* Effect.all([
        spaceVisibility.visibleThreadIds(
          visibility,
          events.flatMap((stored) => ("aggregateKind" in stored ? [] : [stored.event.threadId])),
        ),
        spaceVisibility.visibleProjectIds(
          visibility,
          events.flatMap((stored) => ("aggregateKind" in stored ? [stored.aggregateId] : [])),
        ),
      ]);
      return events.filter((stored) =>
        "aggregateKind" in stored
          ? projectIds.has(stored.aggregateId)
          : threads.has(stored.event.threadId),
      );
    });

    const toShellStream = <E, R>(stream: Stream.Stream<ShellApplicationEvent, E, R>) =>
      stream.pipe(
        Stream.groupedWithin(SHELL_EVENT_BATCH_SIZE, Duration.millis(50)),
        Stream.mapEffect((events) => projectShellItems(Array.from(events))),
        Stream.flatMap(Stream.fromIterable),
      );

    const liveFrom = (afterSequence: number) =>
      bufferShellLiveStream(
        toShellStream(
          applicationEvents.streamProjectedApplicationEvents({
            afterSequence,
            project: projectLiveShellEvent,
            filter: filterSubagentTranscript,
          }),
        ),
      );

    const enrichmentRefreshes = Stream.fromSubscription(enrichmentChanges).pipe(
      Stream.filter((change) => change.repositoryIdentityResolved),
      Stream.groupedWithin(64, Duration.millis(25)),
      Stream.mapEffect((changes) =>
        Effect.gen(function* () {
          const identities = new Map(
            Array.from(changes, (change) => [
              change.workspaceRoot,
              change.enrichment.repositoryIdentity,
            ]),
          );
          const snapshotSequence = yield* applicationEvents.latestApplicationSequence;
          const shown = yield* visibleProjects(
            yield* projects.listShells({ workspaceRoots: [...identities.keys()] }),
          );
          // A root names a checkout on disk, so only roots of visible Projects are announced.
          const visibleRoots = new Set(shown.map((project) => project.workspaceRoot));
          const announced = (yield* currentVisibility).all
            ? Array.from(changes)
            : Array.from(changes).filter((change) => visibleRoots.has(change.workspaceRoot));
          const changedProjects = shown.map((project) => ({
            ...project,
            repositoryIdentity: identities.get(project.workspaceRoot) ?? null,
          }));
          return shellStreamItemFromEnrichmentRefresh({
            snapshot: {
              schemaVersion: ORCHESTRATION_V2_PROJECTION_SCHEMA_VERSION,
              snapshotSequence,
              projects: changedProjects,
              threads: [],
              archivedThreads: [],
            } as OrchestrationV2ShellSnapshot,
            changes: announced,
          });
        }),
      ),
      Stream.filter((item) => (item.resolvedRepositoryIdentityRoots ?? []).length > 0),
    );

    // Subscribe before loading for racing enrichments; initial refresh covers pre-subscription completions and cold HTTP snapshots.
    const completionMarker = (throughSequence?: number) =>
      input.requestCompletionMarker === true
        ? Stream.make({
            kind: "synchronized" as const,
            ...(throughSequence === undefined ? {} : { throughSequence }),
          })
        : Stream.empty;
    const initialSnapshotItems = (loaded: {
      readonly snapshot: OrchestrationV2ShellSnapshot;
      readonly resolvedRepositoryIdentityRoots: ReadonlyArray<string>;
    }) =>
      rpcInitialItems(
        shellStreamItemsFromInitialSnapshot({
          snapshot: loaded.snapshot,
          resolvedRepositoryIdentityRoots: loaded.resolvedRepositoryIdentityRoots,
        }),
      );
    const initialEnrichmentItems = (loaded: {
      readonly snapshot: OrchestrationV2ShellSnapshot;
      readonly resolvedRepositoryIdentityRoots: ReadonlyArray<string>;
    }) =>
      rpcInitialItems(
        shellStreamItemsFromResumeSnapshot({
          snapshot: loaded.snapshot,
          resolvedRepositoryIdentityRoots: loaded.resolvedRepositoryIdentityRoots,
        }),
      );
    // Drain initial frames before merging enrichment with live events so marked refreshes cannot precede the initial frame.
    const completionThenLive = (
      afterSequence: number,
      replayed?: ReadonlyArray<ShellApplicationEvent>,
    ) => {
      // A verified replay advances the cursor even when every event was filtered out.
      const marker = completionMarker(replayed === undefined ? undefined : afterSequence);
      const live = liveFrom(afterSequence);
      if (!replayed?.length) return Stream.concat(marker, live);

      // Batch only the finite replay and its marker. Waiting for a live event would stall sync.
      const initial = Stream.concat(toShellStream(Stream.fromIterable(replayed)), marker);
      return Stream.concat(
        input.requestCompletionMarker === true && replayed.length <= SHELL_EVENT_BATCH_SIZE
          ? Stream.rechunk(initial, SHELL_EVENT_BATCH_SIZE + 1)
          : initial,
        live,
      );
    };

    const stream = yield* Effect.gen(function* () {
      if (input.afterSequence === undefined) {
        const loaded = yield* loadSnapshot();
        return composeShellStreamWithEnrichment({
          initial: initialSnapshotItems(loaded),
          tail: completionThenLive(loaded.snapshot.snapshotSequence),
          enrichment: enrichmentRefreshes,
        });
      }

      // A client that loads the snapshot over HTTP is told to, without the server building one.
      const snapshotRequired: Stream.Stream<OrchestrationV2ShellStreamItem> = Stream.make({
        kind: "snapshot-required",
      });
      const fromSnapshot =
        input.httpSnapshotFallback === true
          ? Effect.succeed(snapshotRequired)
          : Effect.gen(function* () {
              const loaded = yield* loadSnapshot();
              return composeShellStreamWithEnrichment({
                initial: initialSnapshotItems(loaded),
                tail: completionThenLive(loaded.snapshot.snapshotSequence),
                enrichment: enrichmentRefreshes,
              });
            });
      // Rows it held may be hidden now, and no replayed event would remove them.
      if (yield* lostAccessSince(input.afterSequence)) return yield* fromSnapshot;
      const resume = yield* planShellResume(
        applicationEvents,
        input.afterSequence,
        yield* applicationEvents.latestApplicationSequence,
      );
      yield* Effect.annotateCurrentSpan({
        "orchestration_v2.shell_resume": resume.kind,
        ...(resume.kind === "changes" && {
          "orchestration_v2.shell_resume_changes": resume.changes.length,
        }),
      });
      if (resume.kind === "snapshot") {
        return yield* fromSnapshot;
      }

      const highWater = resume.throughSequence;
      const projectMetadata = yield* Effect.forkChild(loadProjectMetadataSnapshot(highWater), {
        startImmediately: true,
      });
      subagentThreadIds = new Set(yield* threadManagement.listActiveSubagentThreadIds());
      let replayed: ReadonlyArray<ShellApplicationEvent> | undefined;
      if (input.afterSequence < highWater) {
        if (resume.kind === "changes") {
          replayed = shellReplayFromChanges(resume.changes, input.afterSequence, subagentThreadIds);
        } else {
          // Read before replying: the range is budgeted above, and a prune pass during the read
          // publishes its boundary first, so the recheck below catches deleted rows.
          const events = yield* applicationEvents
            .readApplicationEvents({
              afterSequence: input.afterSequence,
              throughSequence: highWater,
              // A row a newer build wrote (e.g. after a downgrade) must not fail every
              // resubscribe. The live tail resumes from highWater regardless.
              skipUnknownEventTypes: true,
            })
            .pipe(Stream.filter(filterSubagentTranscript), Stream.runCollect);
          if (input.afterSequence < (yield* applicationEvents.prunedThroughSequence)) {
            yield* Fiber.interrupt(projectMetadata);
            return yield* fromSnapshot;
          }
          replayed = events.map(toShellApplicationEvent);
        }
      }
      const loaded = yield* Fiber.join(projectMetadata);
      return composeShellStreamWithEnrichment({
        initial: initialEnrichmentItems({
          snapshot: loaded.snapshot,
          resolvedRepositoryIdentityRoots: resumeIdentityRoots({
            projects: loaded.snapshot.projects,
            resolvedRepositoryIdentityRoots: loaded.resolvedRepositoryIdentityRoots,
            knownProjectIdentities: input.knownProjectIdentities,
          }),
        }),
        tail: completionThenLive(highWater, replayed),
        enrichment: enrichmentRefreshes,
      });
    }).pipe(
      Effect.mapError(
        (cause) =>
          new OrchestrationV2GetShellSnapshotError({
            message: "Failed to prepare the application shell stream",
            cause,
          }),
      ),
    );

    // Trimmed snapshots leave out chains that a child waking later needs again.
    const guarded =
      input.omitIdleSubagents === true || input.omitOlderSettled === true
        ? stream.pipe(
            guardShellChains(
              loadSnapshot().pipe(
                Effect.map((loaded) => loaded.snapshot),
                Effect.provideService(
                  ProjectEnrichmentService.ProjectEnrichmentService,
                  projectEnrichment,
                ),
              ),
            ),
          )
        : stream;
    const deduped = (
      input.acceptShellDeltas === true ? guarded : skipUnchangedThreadShells(guarded)
    ).pipe(dedupeShellEnrichment);
    return applyShellStreamWireOptions(deduped, {
      compactShell: input.compactShell === true,
      compactIds: input.compactIds === true,
      acceptShellDeltas: input.acceptShellDeltas === true,
    }).pipe(
      Stream.mapError(
        (cause) =>
          new OrchestrationV2GetShellSnapshotError({
            message: "Failed while streaming the application shell",
            cause,
          }),
      ),
    );
  },
);

// A project's layout command is its owner's code: only a session that may already run
// commands on the host has it run from a worktree request.
