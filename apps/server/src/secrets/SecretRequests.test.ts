// oxlint-disable effecttsgo/node-builtin-import -- the test computes the folder name as the Hub does.
import * as NodeCrypto from "node:crypto";

import * as PlatformNodeCrypto from "@effect/platform-node/NodeCrypto";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, it } from "@effect/vitest";
import * as HostProcess from "@t3tools/shared/HostProcess";
import {
  EventId,
  MessageId,
  NodeId,
  ProjectId,
  ProviderDriverKind,
  ProviderInstanceId,
  ProviderSessionId,
  ProviderThreadId,
  ProviderTurnId,
  RunAttemptId,
  RunId,
  type OrchestrationV2ServerCommand,
  SecretProviderId,
  SecretProviderKind,
  SecretRef,
  ThreadId,
  TurnItemId,
} from "@t3tools/contracts";
import type * as ProviderAdapter from "@t3tools/provider-core/server/ProviderAdapter";
import {
  defineSecretProviderDriver,
  readError,
  readValue,
} from "@t3tools/secret-provider-core/server/driver";
import * as SecretResolver from "@t3tools/secret-provider-core/server/SecretResolver";
import { defineSecretProvider } from "@t3tools/secret-provider-core/shared/definition";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Metric from "effect/Metric";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import * as Schema from "effect/Schema";
import * as TestClock from "effect/testing/TestClock";
import * as Tracer from "effect/Tracer";

import * as ProviderReplayHarness from "../../testkit/ProviderReplayHarness.ts";
import type * as MasterKeyFile from "../auth/MasterKeyFile.ts";
import * as ServerSecretStore from "../auth/ServerSecretStore.ts";
import * as ServerConfig from "../config.ts";
import { CodexProviderCapabilities } from "../orchestration-v2/Adapters/CodexAdapterSupport.ts";
import * as CommandReceiptStore from "../orchestration-v2/CommandReceiptStore.ts";
import * as LegacyV1ThreadImporter from "../orchestration-v2/legacy/LegacyV1ThreadImporter.ts";
import * as Orchestrator from "../orchestration-v2/Orchestrator.ts";
import * as ProjectionStore from "../orchestration-v2/ProjectionStore.ts";
import * as ProviderAdapterRegistry from "../orchestration-v2/ProviderAdapterRegistry.ts";
import * as ThreadManagementService from "../orchestration-v2/ThreadManagementService.ts";
import * as SqlitePersistence from "../persistence/Sqlite.ts";
import * as ServerSettings from "../serverSettings.ts";
import * as SecretFilesDirectory from "./SecretFilesDirectory.ts";
import * as SecretRequests from "./SecretRequests.ts";

const now = DateTime.makeUnsafe("2026-01-01T00:00:00.000Z");
const threadId = ThreadId.make("thread-orchestrator");
const turnItemId = TurnItemId.make("turn-item:secret-request:1");
const projectId = ProjectId.make("project-1");
const instanceId = ProviderInstanceId.make("codex");
const driver = ProviderDriverKind.make("codex");
const modelSelection = { instanceId, model: "gpt-5.4" };
const providerSessionId = ProviderSessionId.make("session-1");
const providerThreadId = ProviderThreadId.make("provider-thread-1");
const runId = RunId.make("run-1");
const rootNodeId = NodeId.make("node-root");
const attemptId = RunAttemptId.make("attempt-1");
const providerTurnId = ProviderTurnId.make("provider-turn-1");

const stubAdapter: ProviderAdapter.ProviderAdapter["Service"] = {
  instanceId,
  driver,
  getCapabilities: () => Effect.succeed(CodexProviderCapabilities),
  planSelectionTransition: () => Effect.succeed({ type: "apply_on_next_turn" }),
  openSession: () => Effect.die("SecretRequests.test does not open provider sessions"),
};

const FAKE_KIND = SecretProviderKind.make("fake");
const vault = SecretProviderId.make("vault");
/** Reads `fake://` references from `values` while unlocked, as a password manager would. */
const fakeVault = () => {
  const state = { unlocked: true, values: new Map([["fake://github/token", "ghp_from_vault"]]) };
  const secretDriver = defineSecretProviderDriver({
    kind: FAKE_KIND,
    definition: defineSecretProvider({
      kind: FAKE_KIND,
      label: "Fake",
      configSchema: Schema.Struct({}),
      isReference: (reference) => reference.startsWith("fake://"),
      referencePlaceholder: "fake://item",
      invalidReferenceMessage: "Use fake://item.",
    }),
    read: (_config, references) =>
      Effect.sync(() =>
        references.map((reference) => {
          if (!state.unlocked) return readError("unavailable");
          const value = state.values.get(reference);
          return value === undefined ? readError("not-found") : readValue(value);
        }),
      ),
    test: () => Effect.succeed({ ok: true }),
  });
  return {
    state,
    layer: SecretResolver.layer({
      drivers: [secretDriver],
      secretProviders: Effect.succeed({ [vault]: { kind: FAKE_KIND, label: "Vault", config: {} } }),
    }).pipe(Layer.provide(Layer.merge(NodeServices.layer, PlatformNodeCrypto.layer))),
  };
};

const readStoredEntries = (fs: FileSystem.FileSystem, path: Path.Path, secretsDir: string) =>
  Effect.gen(function* () {
    if (!(yield* fs.exists(secretsDir))) return [];
    const entries = yield* fs.readDirectory(secretsDir);
    const out: Array<readonly [string, string]> = [];
    for (const file of entries) {
      if (!file.endsWith(".bin") || file === "secret-request-salt.bin") continue;
      const bytes = yield* fs.readFile(path.join(secretsDir, file));
      out.push([file.slice(0, -".bin".length), new TextDecoder().decode(bytes)]);
    }
    return out;
  });

const withService = <A, E>(
  body: (input: {
    readonly service: SecretRequests.SecretRequests["Service"];
    readonly storedValues: Effect.Effect<ReadonlyArray<string>>;
    readonly storedNames: Effect.Effect<ReadonlyArray<string>>;
    readonly dispatched: Array<OrchestrationV2ServerCommand>;
  }) => Effect.Effect<A, E>,
  options: {
    readonly threadId?: ThreadId;
    readonly delivery?: "file";
    readonly fields?: ReadonlyArray<{
      readonly name: string;
      readonly label: string;
      readonly optional?: boolean;
    }>;
    readonly directory?: string;
    /** Where file answers go; by default `<directory>/files`, `memory` finds the real one. */
    readonly filesIn?: "memory";
    /** A store's master key: answers are then kept sealed at rest. */
    readonly keyring?: MasterKeyFile.Keyring;
    readonly runStatus?: "running" | "completed";
    readonly failedRecords?: number;
    readonly resolver?: Layer.Layer<SecretResolver.SecretResolver>;
  } = {},
) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const secretsDir =
      options.directory ?? (yield* fs.makeTempDirectoryScoped({ prefix: "secret-store-test-" }));
    const dispatched: Array<OrchestrationV2ServerCommand> = [];
    let failedRecords = options.failedRecords ?? 0;
    const requestThreadId = options.threadId ?? threadId;

    const layerServerConfig = Layer.effect(
      ServerConfig.ServerConfig,
      Effect.map(ServerConfig.ServerConfig, (config) => ({ ...config, secretsDir })),
    ).pipe(
      Layer.provide(ServerConfig.layerTest(process.cwd(), { prefix: "secret-requests-test-" })),
    );

    const layerDb = SqlitePersistence.layerMemory;
    const layerSettings = ServerSettings.layerTest();
    const layerProjection = ProjectionStore.layer.pipe(
      Layer.provide(PlatformNodeCrypto.layerDigest),
      Layer.provide(layerDb),
    );
    const layerCore = ProviderReplayHarness.layerWithRegistry(
      { name: "secret-requests" },
      ProviderAdapterRegistry.layerFromAdapters([stubAdapter]),
      { databaseLayer: layerDb, runEffectWorker: false },
    );
    const layerRealThreads = ThreadManagementService.layer.pipe(
      Layer.provideMerge(layerCore),
      Layer.provide(
        LegacyV1ThreadImporter.layer.pipe(Layer.provide(layerCore), Layer.provide(layerDb)),
      ),
      Layer.provide(CommandReceiptStore.layer.pipe(Layer.provide(layerDb))),
      Layer.provideMerge(layerSettings),
    );
    const layerThreads = Layer.effect(
      ThreadManagementService.ThreadManagementService,
      Effect.map(ThreadManagementService.ThreadManagementService, (real) =>
        ThreadManagementService.ThreadManagementService.of({
          ...real,
          dispatch: (command) => {
            if (command.type === "secret_request.record" && failedRecords > 0) {
              failedRecords -= 1;
              return Effect.fail(
                new Orchestrator.OrchestratorCommandRejectedError({
                  commandId: command.commandId,
                  commandType: command.type,
                  cause: new Error("orchestrator unavailable"),
                }),
              );
            }
            dispatched.push(command);
            return real.dispatch(command);
          },
        }),
      ),
    ).pipe(Layer.provide(layerRealThreads));

    // Kept in clear, as on a joined machine, so a test can read what is stored; `keyring` stands
    // in for a Hub's master key.
    const layerSecretStore = ServerSecretStore.layerJoinedMachine.pipe(
      Layer.provide(layerServerConfig),
      Layer.provide(Layer.merge(NodeServices.layer, PlatformNodeCrypto.layer)),
    );
    const layerDeps = Layer.mergeAll(
      PlatformNodeCrypto.layer,
      NodeServices.layer,
      options.resolver ?? fakeVault().layer,
      layerSecretStore,
      layerCore,
      layerProjection,
      layerThreads,
    );
    const layerHub = Layer.mergeAll(
      options.keyring === undefined
        ? Layer.empty
        : Layer.succeed(ServerSecretStore.MasterKeyring, {
            keyring: Option.some(options.keyring),
            unavailable: Option.none(),
          }),
      options.filesIn === "memory"
        ? Layer.empty
        : Layer.succeed(SecretFilesDirectory.SecretFilesDirectory, {
            directory: path.join(secretsDir, "files"),
          }),
    );
    const layerAll = SecretRequests.layer.pipe(
      Layer.provide(layerHub),
      Layer.provideMerge(layerDeps),
    );

    return yield* Effect.gen(function* () {
      const projections = yield* ProjectionStore.ProjectionStoreV2;
      const runStatus = options.runStatus ?? "running";
      yield* projections.apply({
        id: EventId.make("seed:thread"),
        type: "thread.created",
        threadId: requestThreadId,
        occurredAt: now,
        payload: {
          id: requestThreadId,
          projectId,
          title: "Secret request thread",
          providerInstanceId: instanceId,
          modelSelection,
          runtimeMode: "full-access",
          interactionMode: "default",
          branch: null,
          worktreePath: null,
          createdBy: "user",
          creationSource: "web",
          activeProviderThreadId: providerThreadId,
          lineage: {
            rootThreadId: requestThreadId,
            parentThreadId: null,
            relationshipToParent: null,
          },
          forkedFrom: null,
          createdAt: now,
          updatedAt: now,
          archivedAt: null,
          settledOverride: null,
          settledAt: null,
          lastVisitedAt: null,
          deletedAt: null,
        },
      });
      yield* projections.apply({
        id: EventId.make("seed:provider-session"),
        type: "provider-session.attached",
        threadId: requestThreadId,
        occurredAt: now,
        payload: {
          id: providerSessionId,
          driver,
          providerInstanceId: instanceId,
          status: "ready",
          cwd: "/repo",
          model: modelSelection.model,
          capabilities: CodexProviderCapabilities,
          createdAt: now,
          updatedAt: now,
          lastError: null,
        },
      });
      yield* projections.apply({
        id: EventId.make("seed:provider-thread"),
        type: "provider-thread.updated",
        threadId: requestThreadId,
        occurredAt: now,
        payload: {
          id: providerThreadId,
          driver,
          providerInstanceId: instanceId,
          providerSessionId,
          appThreadId: requestThreadId,
          ownerNodeId: null,
          nativeThreadRef: { driver, nativeId: "native-1", strength: "strong" },
          nativeConversationHeadRef: null,
          status: "idle",
          firstRunOrdinal: 1,
          lastRunOrdinal: 1,
          handoffIds: [],
          forkedFrom: null,
          createdAt: now,
          updatedAt: now,
        },
      });
      yield* projections.apply({
        id: EventId.make("seed:run"),
        type: "run.created",
        threadId: requestThreadId,
        occurredAt: now,
        payload: {
          id: runId,
          threadId: requestThreadId,
          ordinal: 1,
          providerInstanceId: instanceId,
          modelSelection,
          providerThreadId,
          userMessageId: MessageId.make("message-1"),
          rootNodeId,
          activeAttemptId: attemptId,
          status: runStatus,
          requestedAt: now,
          startedAt: now,
          completedAt: runStatus === "completed" ? now : null,
          checkpointId: null,
          contextHandoffId: null,
        },
      });
      yield* projections.apply({
        id: EventId.make("seed:node"),
        type: "node.updated",
        threadId: requestThreadId,
        occurredAt: now,
        payload: {
          id: rootNodeId,
          threadId: requestThreadId,
          runId,
          parentNodeId: null,
          rootNodeId,
          kind: "root_turn",
          status: runStatus,
          countsForRun: true,
          providerThreadId,
          providerTurnId,
          nativeItemRef: null,
          runtimeRequestId: null,
          checkpointScopeId: null,
          startedAt: now,
          completedAt: runStatus === "completed" ? now : null,
        },
      });
      yield* projections.apply({
        id: EventId.make("seed:attempt"),
        type: "run-attempt.created",
        threadId: requestThreadId,
        occurredAt: now,
        payload: {
          id: attemptId,
          runId,
          attemptOrdinal: 1,
          rootNodeId,
          providerInstanceId: instanceId,
          providerThreadId,
          providerTurnId,
          reason: "initial",
          status: runStatus,
          startedAt: now,
          completedAt: runStatus === "completed" ? now : null,
        },
      });
      yield* projections.apply({
        id: EventId.make("seed:turn"),
        type: "provider-turn.updated",
        threadId: requestThreadId,
        occurredAt: now,
        payload: {
          id: providerTurnId,
          providerThreadId,
          nodeId: rootNodeId,
          runAttemptId: attemptId,
          nativeTurnRef: { driver, nativeId: "turn-1", strength: "strong" },
          ordinal: 1,
          status: runStatus,
          startedAt: now,
          completedAt: runStatus === "completed" ? now : null,
        },
      });
      yield* projections.apply({
        id: EventId.make("seed:secret-request"),
        type: "turn-item.updated",
        threadId: requestThreadId,
        runId,
        nodeId: rootNodeId,
        occurredAt: now,
        payload: {
          id: turnItemId,
          threadId: requestThreadId,
          runId,
          nodeId: rootNodeId,
          providerThreadId,
          providerTurnId,
          nativeItemRef: null,
          parentItemId: null,
          ordinal: 1,
          status: "waiting",
          title: null,
          startedAt: now,
          completedAt: null,
          updatedAt: now,
          type: "secret_request",
          label: "GitHub token",
          reason: "Used as GH_TOKEN.",
          url: "https://github.com/settings/tokens",
          ...(options.delivery === undefined ? {} : { delivery: options.delivery }),
          ...(options.fields === undefined ? {} : { fields: options.fields }),
          secretStatus: "pending",
        },
      });

      const service = yield* SecretRequests.SecretRequests;
      const storedValues = readStoredEntries(fs, path, secretsDir).pipe(
        Effect.map((entries) => entries.map(([, value]) => value)),
        Effect.orDie,
      );
      const storedNames = readStoredEntries(fs, path, secretsDir).pipe(
        Effect.map((entries) => entries.map(([name]) => name)),
        Effect.orDie,
      );
      return yield* body({ service, storedValues, storedNames, dispatched });
    }).pipe(Effect.provide(layerAll));
  }).pipe(Effect.provide(NodeServices.layer));

/** A real master key, from a store of its own. */
const realKeyring = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem;
  const baseDir = yield* fs.makeTempDirectoryScoped({ prefix: "secret-files-key-" });
  return yield* Effect.map(ServerSecretStore.MasterKeyring, ({ keyring }) =>
    Option.getOrThrow(keyring),
  ).pipe(
    Effect.provide(
      ServerSecretStore.layer.pipe(
        Layer.provideMerge(ServerConfig.layerTest(process.cwd(), baseDir)),
        Layer.provideMerge(PlatformNodeCrypto.layer),
      ),
    ),
  );
});

const singleFile = (saved: { readonly file: string } | { readonly files: unknown }) =>
  "file" in saved ? saved.file : assert.fail("expected a single file");

const firstSecretRecord = (dispatched: ReadonlyArray<OrchestrationV2ServerCommand>) => {
  const [first] = dispatched;
  if (first?.type !== "secret_request.record") {
    return assert.fail("expected a secret_request.record command");
  }
  return first;
};

it.effect("a saved answer becomes a one-use ref, and the thread only learns it was saved", () =>
  withService(({ service, storedValues, dispatched }) =>
    Effect.gen(function* () {
      yield* service.answer({
        threadId,
        turnItemId,
        answer: { type: "save", secret: "ghp_secret" },
      });
      assert.equal(dispatched.length, 1);
      const record = firstSecretRecord(dispatched);
      assert.include(record, {
        type: "secret_request.record",
        secretStatus: "saved",
        url: "https://github.com/settings/tokens",
      });
      assert.notInclude(Object.values(record).map(String), "ghp_secret");

      const ref = Option.getOrThrow(yield* service.savedRef({ threadId, turnItemId }));
      assert.equal(yield* service.consume({ ref, projectId }), "ghp_secret");
      assert.isFalse((yield* storedValues).some((value) => value.includes("ghp_secret")));
      const again = yield* service.consume({ ref, projectId }).pipe(Effect.flip);
      assert.include(again.message, "already used");
    }),
  ),
);

it.effect("a secret provider reference is read once and saved like a typed value", () =>
  withService(({ service, dispatched }) =>
    Effect.gen(function* () {
      yield* service.answer({
        threadId,
        turnItemId,
        answer: {
          type: "reference",
          reference: { provider: vault, reference: "fake://github/token" },
        },
      });
      assert.include(firstSecretRecord(dispatched), { secretStatus: "saved" });
      assert.notInclude(JSON.stringify(dispatched), "fake://");
      const ref = Option.getOrThrow(yield* service.savedRef({ threadId, turnItemId }));
      assert.equal(yield* service.consume({ ref, projectId }), "ghp_from_vault");
    }),
  ),
);

it.effect(
  "an unreadable reference leaves the request pending, and a retry after unlocking works",
  () => {
    const { state, layer } = fakeVault();
    state.unlocked = false;
    return withService(
      ({ service, storedValues, dispatched }) =>
        Effect.gen(function* () {
          const reference = { provider: vault, reference: "fake://github/token" };
          const locked = yield* service
            .answer({ threadId, turnItemId, answer: { type: "reference", reference } })
            .pipe(Effect.flip);
          assert.equal(locked.reason, "reference_unreadable");
          assert.include(locked.message, '"Vault"');
          assert.deepEqual(dispatched, []);
          assert.deepEqual(yield* storedValues, []);

          state.unlocked = true;
          yield* service.answer({ threadId, turnItemId, answer: { type: "reference", reference } });
          const ref = Option.getOrThrow(yield* service.savedRef({ threadId, turnItemId }));
          assert.equal(yield* service.consume({ ref, projectId }), "ghp_from_vault");
        }),
      { resolver: layer },
    );
  },
);

it.effect("a ref only works in the project it was entered for", () =>
  withService(({ service }) =>
    Effect.gen(function* () {
      yield* service.answer({
        threadId,
        turnItemId,
        answer: { type: "save", secret: "ghp_secret" },
      });
      const ref = Option.getOrThrow(yield* service.savedRef({ threadId, turnItemId }));
      const elsewhere = yield* service
        .consume({ ref, projectId: ProjectId.make("project-other") })
        .pipe(Effect.flip);
      assert.include(elsewhere.message, "does not exist");
      assert.equal(yield* service.consume({ ref, projectId }), "ghp_secret");
    }),
  ),
);

it.effect("declining stores nothing, and a request is answered once", () =>
  withService(({ service, storedValues, dispatched }) =>
    Effect.gen(function* () {
      yield* service.answer({ threadId, turnItemId, answer: { type: "decline" } });
      assert.deepEqual(yield* storedValues, []);
      assert.isTrue(Option.isNone(yield* service.savedRef({ threadId, turnItemId })));
      const late = yield* service
        .answer({ threadId, turnItemId, answer: { type: "save", secret: "ghp_secret" } })
        .pipe(Effect.flip);
      assert.include(late.message, "already answered");
      assert.equal(dispatched.length, 1);
      assert.deepEqual(yield* storedValues, []);
    }),
  ),
);

it.effect("traces and counts a saved answer without ever recording the value", () =>
  Effect.gen(function* () {
    const spans: Array<Tracer.NativeSpan> = [];
    const tracer = Tracer.make({
      span: (options) => {
        const span = new Tracer.NativeSpan(options);
        spans.push(span);
        return span;
      },
    });
    const counted = Metric.snapshot.pipe(
      Effect.map((snapshots) => {
        const found = snapshots.find(
          (snapshot) =>
            snapshot.id === "t3_secret_refs_consumed_total" &&
            snapshot.attributes?.result === "used",
        );
        return found?.type === "Counter" ? Number(found.state.count) : 0;
      }),
    );
    const before = yield* counted;
    yield* withService(({ service }) =>
      Effect.gen(function* () {
        yield* service.answer({
          threadId,
          turnItemId,
          answer: { type: "save", secret: "ghp_secret" },
        });
        const ref = Option.getOrThrow(yield* service.savedRef({ threadId, turnItemId }));
        yield* service.consume({ ref, projectId });
      }),
    ).pipe(Effect.withTracer(tracer));
    assert.equal((yield* counted) - before, 1);
    const recorded = spans.flatMap((span) => [
      span.name,
      ...Array.from(span.attributes.values(), String),
    ]);
    assert.include(recorded, "SecretRequests.answer");
    assert.include(recorded, "SecretRequests.consume");
    assert.isFalse(recorded.some((value) => value.includes("ghp_secret")));
  }),
);

it.effect("works in threads with long ids, such as a delegated subagent's", () => {
  const delegatedThreadId = ThreadId.make(
    `thread:delegated-task:command%3Amcp%3A${"a".repeat(36)}%3Adelegate-task%3Arelease-notes-v0.2.0-${"b".repeat(40)}`,
  );
  return withService(
    ({ service, storedNames }) =>
      Effect.gen(function* () {
        yield* service.answer({
          threadId: delegatedThreadId,
          turnItemId,
          answer: { type: "save", secret: "ghp_secret" },
        });
        assert.isTrue((yield* storedNames).every((name) => name.length < 100));
        const ref = Option.getOrThrow(
          yield* service.savedRef({ threadId: delegatedThreadId, turnItemId }),
        );
        assert.equal(yield* service.consume({ ref, projectId }), "ghp_secret");
      }),
    { threadId: delegatedThreadId },
  );
});

it.effect("refuses an answer once the agent that asked has stopped", () =>
  withService(
    ({ service, storedValues, dispatched }) =>
      Effect.gen(function* () {
        const late = yield* service
          .answer({ threadId, turnItemId, answer: { type: "save", secret: "ghp_secret" } })
          .pipe(Effect.flip);
        assert.include(late.message, "has stopped");
        assert.deepEqual(yield* storedValues, []);
        assert.equal(dispatched.length, 0);
      }),
    { runStatus: "completed" },
  ),
);

const SECRET_FILE_TTL_MS = 24 * 60 * 60 * 1000;

it.effect("a file request moves its value to an owner-only file, once", () =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const directory = yield* fs.makeTempDirectoryScoped({ prefix: "secret-files-test-" });
    const file = yield* withService(
      ({ service, storedValues, dispatched }) =>
        Effect.gen(function* () {
          yield* service.answer({
            threadId,
            turnItemId,
            answer: { type: "save", secret: "cf_token'$(id)" },
          });
          assert.include(firstSecretRecord(dispatched), {
            secretStatus: "saved",
            delivery: "file",
          });
          const file = singleFile(yield* service.saveToFile({ threadId, turnItemId }));
          assert.equal(yield* fs.readFileString(file), "cf_token'$(id)");
          assert.deepEqual(yield* storedValues, []);
          if ((yield* HostProcess.Platform) !== "win32") {
            assert.equal((yield* fs.stat(file)).mode & 0o777, 0o600);
            assert.equal((yield* fs.stat(path.dirname(file))).mode & 0o777, 0o700);
          }
          // A retried request_secret gets the same file; the value is never a ref again.
          assert.deepEqual(yield* service.saveToFile({ threadId, turnItemId }), { file });
          const ref = SecretRef.make(`secret-ref:${path.basename(file)}`);
          const reused = yield* service.consume({ ref, projectId }).pipe(Effect.flip);
          assert.equal(reused.reason, "ref_unavailable");
          return file;
        }),
      { delivery: "file", directory },
    );

    const { mtime } = yield* fs.stat(file);
    yield* TestClock.setTime(Option.getOrThrow(mtime).getTime() + SECRET_FILE_TTL_MS);
    yield* withService(() => Effect.void, { directory });
    assert.isTrue(yield* fs.exists(file));
    yield* TestClock.setTime(Option.getOrThrow(mtime).getTime() + SECRET_FILE_TTL_MS + 1);
    yield* withService(() => Effect.void, { directory });
    assert.isFalse(yield* fs.exists(file));
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect("a file answer is sealed at rest and in clear only in memory, and comes back", () =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const directory = yield* fs.makeTempDirectoryScoped({ prefix: "secret-files-test-" });
    // Stands for the user's runtime folder in memory (owner-only, as systemd makes it).
    const runtime = yield* fs.makeTempDirectoryScoped({ prefix: "secret-runtime-test-" });
    yield* fs.chmod(runtime, 0o700);
    const keyring = yield* realKeyring;
    // An answer an earlier version left in clear on the disk.
    const legacyName = "0123456789abcdef0123456789abcdef";
    yield* fs.makeDirectory(path.join(directory, "files"), { recursive: true });
    yield* fs.writeFileString(path.join(directory, "files", legacyName), "legacy-answer-77");
    const options = { delivery: "file" as const, directory, filesIn: "memory" as const, keyring };
    const inMemory = Effect.provideService(HostProcess.Environment, { XDG_RUNTIME_DIR: runtime });
    const file = yield* withService(
      ({ service }) =>
        Effect.gen(function* () {
          yield* service.answer({
            threadId,
            turnItemId,
            answer: { type: "save", secret: "cf_token-on-disk-check" },
          });
          return singleFile(yield* service.saveToFile({ threadId, turnItemId }));
        }),
      options,
    ).pipe(inMemory);
    assert.equal(yield* fs.readFileString(file), "cf_token-on-disk-check");
    assert.isFalse(file.startsWith(directory), "the answer was written under the secrets folder");
    const id = path.basename(file);
    for (const sealed of [id, legacyName]) {
      assert.isTrue(yield* fs.exists(path.join(directory, "files", `${sealed}.sealed`)));
    }
    const onDisk = (yield* fs.readDirectory(directory, { recursive: true })).map((name) =>
      path.join(directory, name),
    );
    for (const entry of onDisk) {
      if ((yield* fs.stat(entry)).type !== "File") continue;
      const text = yield* fs.readFileString(entry);
      assert.notInclude(text, "cf_token-on-disk-check", `${entry} holds the answer`);
      assert.notInclude(text, "legacy-answer-77", `${entry} still holds an old answer`);
    }
    // A restart empties memory, and leaves a stale file there: the next start removes the
    // orphan, and a retry brings the answer back from its sealed copy.
    yield* fs.remove(file);
    yield* fs.writeFileString(path.join(runtime, path.basename(path.dirname(file)), "stale"), "x");
    const again = yield* withService(
      ({ service }) =>
        Effect.gen(function* () {
          // The Thread still records the answer as saved (this test double starts over).
          yield* service.answer({
            threadId,
            turnItemId,
            answer: { type: "save", secret: "other" },
          });
          return singleFile(yield* service.saveToFile({ threadId, turnItemId }));
        }),
      options,
    ).pipe(inMemory);
    assert.equal(again, file);
    // The sealed copy, not a new answer: a command holding the path never reads another value.
    assert.equal(yield* fs.readFileString(again), "cf_token-on-disk-check");
    assert.isFalse(yield* fs.exists(path.join(path.dirname(file), "stale")));
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect("a planted symlink where the folder in memory goes is never used", () =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const secretsDir = yield* fs.makeTempDirectoryScoped({ prefix: "secret-files-test-" });
    const runtime = yield* fs.makeTempDirectoryScoped({ prefix: "secret-runtime-test-" });
    const elsewhere = yield* fs.makeTempDirectoryScoped({ prefix: "secret-elsewhere-test-" });
    yield* fs.chmod(runtime, 0o700);
    yield* fs.chmod(elsewhere, 0o700);
    const name = `t3code-secret-files-${NodeCrypto.createHash("sha256").update(secretsDir).digest("hex").slice(0, 16)}`;
    yield* fs.symlink(elsewhere, path.join(runtime, name));
    const resolved = yield* SecretFilesDirectory.resolveSecretFilesDirectory(secretsDir).pipe(
      Effect.provideService(HostProcess.Environment, {
        XDG_RUNTIME_DIR: runtime,
        T3CODE_SHM_DIR: path.join(runtime, "no-shm"),
      }),
    );
    const found = Option.getOrUndefined(resolved) as unknown;
    const directory =
      typeof found === "string" ? found : (found as { directory?: string } | undefined)?.directory;
    assert.notEqual(directory, path.join(runtime, name), "the planted symlink was used");
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect("without a folder in memory a pasted secret still reaches the agent, from disk", () =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const directory = yield* fs.makeTempDirectoryScoped({ prefix: "secret-files-test-" });
    const keyring = yield* realKeyring;
    const noMemory = Effect.provideService(HostProcess.Environment, {
      T3CODE_SHM_DIR: path.join(directory, "no-shm"),
    });
    const options = { directory, filesIn: "memory" as const, keyring };
    const paste = withService(
      ({ service }) =>
        service.savePasted({
          threadId,
          requestNamespace: "session-a",
          requestKey: "key-1",
          value: "pasted-on-desktop-31",
        }),
      options,
    ).pipe(noMemory);
    const file = yield* paste;
    assert.equal(yield* fs.readFileString(file), "pasted-on-desktop-31");
    if ((yield* HostProcess.Platform) !== "win32") {
      assert.equal((yield* fs.stat(file)).mode & 0o777, 0o600);
      assert.equal((yield* fs.stat(path.dirname(file))).mode & 0o777, 0o700);
    }
    // The next start removes the copy in clear; the answer comes back from its sealed copy.
    yield* withService(() => Effect.void, options).pipe(noMemory);
    assert.isFalse(yield* fs.exists(file));
    const again = yield* paste;
    assert.equal(again, file);
    assert.equal(yield* fs.readFileString(again), "pasted-on-desktop-31");
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect("one bad old answer never stops the others from being sealed", () =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const directory = yield* fs.makeTempDirectoryScoped({ prefix: "secret-files-test-" });
    const runtime = yield* fs.makeTempDirectoryScoped({ prefix: "secret-runtime-test-" });
    yield* fs.chmod(runtime, 0o700);
    const keyring = yield* realKeyring;
    const files = path.join(directory, "files");
    yield* fs.makeDirectory(files, { recursive: true });
    // Sorted first: a dangling symlink, then a live answer left in clear.
    yield* fs.symlink(
      path.join(directory, "gone"),
      path.join(files, "00000000000000000000000000000000"),
    );
    yield* fs.writeFileString(
      path.join(files, "0123456789abcdef0123456789abcdef"),
      "old-answer-91",
    );
    yield* withService(() => Effect.void, { directory, filesIn: "memory", keyring }).pipe(
      Effect.provideService(HostProcess.Environment, { XDG_RUNTIME_DIR: runtime }),
    );
    const names = (yield* fs.readDirectory(files)).toSorted();
    assert.deepEqual(names, ["0123456789abcdef0123456789abcdef.sealed"]);
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect("a fields request keeps each value apart and delivers one file per field", () =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const directory = yield* fs.makeTempDirectoryScoped({ prefix: "secret-files-test-" });
    yield* withService(
      ({ service, storedValues, dispatched }) =>
        Effect.gen(function* () {
          const answer = (values: Record<string, string>) =>
            service.answer({ threadId, turnItemId, answer: { type: "save", values } });
          // An older client answers with one secret; a partial answer is just as wrong.
          for (const wrong of [
            service.answer({ threadId, turnItemId, answer: { type: "save", secret: "pw" } }),
            answer({ email: "qa@acme.dev" }),
            answer({ email: "qa@acme.dev", password: "pw", extra: "x" }),
          ]) {
            assert.equal((yield* wrong.pipe(Effect.flip)).reason, "fields_mismatch");
          }
          assert.deepEqual(yield* storedValues, []);
          // A failed record removes every field's value, not just the first.
          const failed = yield* answer({ email: "qa@acme.dev", password: "pw" }).pipe(Effect.flip);
          assert.equal(failed.reason, "record_failed");
          assert.deepEqual(yield* storedValues, []);

          yield* answer({ email: "qa@acme.dev", password: "hunter2" });
          const record = firstSecretRecord(dispatched);
          assert.include(record, { secretStatus: "saved", delivery: "file" });
          assert.deepEqual(record.fields, [
            { name: "email", label: "Email" },
            { name: "password", label: "Password" },
            { name: "host", label: "Host", optional: true },
          ]);
          assert.notInclude(JSON.stringify(dispatched), "hunter2");
          const saved = yield* service.saveToFile({ threadId, turnItemId });
          assert.isTrue("files" in saved);
          const files = "files" in saved ? saved.files : {};
          assert.deepEqual(Object.keys(files), ["email", "password"]);
          assert.equal(yield* fs.readFileString(files.email ?? ""), "qa@acme.dev");
          assert.equal(yield* fs.readFileString(files.password ?? ""), "hunter2");
          assert.deepEqual(yield* storedValues, []);
        }),
      {
        delivery: "file",
        directory,
        failedRecords: 1,
        fields: [
          { name: "email", label: "Email" },
          { name: "password", label: "Password" },
          // Left empty: no value is stored and `files` leaves it out.
          { name: "host", label: "Host", optional: true },
        ],
      },
    );
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect("a secret the card promised to keep from the agent is never written to a file", () =>
  withService(({ service, storedValues }) =>
    Effect.gen(function* () {
      yield* service.answer({
        threadId,
        turnItemId,
        answer: { type: "save", secret: "ghp_secret" },
      });
      const refused = yield* service.saveToFile({ threadId, turnItemId }).pipe(Effect.flip);
      assert.equal(refused.reason, "not_a_file_request");
      assert.isTrue((yield* storedValues).some((value) => value.includes("ghp_secret")));
    }),
  ),
);

it.effect("a pasted secret goes straight to an owner-only file, with no card", () =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const directory = yield* fs.makeTempDirectoryScoped({ prefix: "secret-files-test-" });
    const spans: Array<Tracer.NativeSpan> = [];
    const tracer = Tracer.make({
      span: (options) => {
        const span = new Tracer.NativeSpan(options);
        spans.push(span);
        return span;
      },
    });
    const pasted = "4829'$(id) 16";
    const file = yield* withService(
      ({ service, storedValues, dispatched }) =>
        Effect.gen(function* () {
          const file = yield* service.savePasted({
            threadId,
            requestNamespace: "session-a",
            requestKey: "key-1",
            value: pasted,
          });
          assert.equal(path.dirname(file), path.join(directory, "files"));
          assert.match(path.basename(file), /^[0-9a-f]{32}$/);
          assert.equal(yield* fs.readFileString(file), pasted);
          if ((yield* HostProcess.Platform) !== "win32") {
            assert.equal((yield* fs.stat(file)).mode & 0o777, 0o600);
            assert.equal((yield* fs.stat(path.dirname(file))).mode & 0o777, 0o700);
          }
          // No card and no stored copy: the thread never hears of it.
          assert.deepEqual(dispatched, []);
          assert.deepEqual(yield* storedValues, []);
          // A retry with the same key gets the same file, unchanged even if the value differs.
          assert.equal(
            yield* service.savePasted({
              threadId,
              requestNamespace: "session-a",
              requestKey: "key-1",
              value: "other",
            }),
            file,
          );
          assert.equal(yield* fs.readFileString(file), pasted);
          // Another key, or the same key from another provider session, gets its own file.
          const other = yield* service.savePasted({
            threadId,
            requestNamespace: "session-a",
            requestKey: "key-2",
            value: "x",
          });
          assert.notEqual(other, file);
          const otherSession = yield* service.savePasted({
            threadId,
            requestNamespace: "session-b",
            requestKey: "key-1",
            value: "y",
          });
          assert.notEqual(otherSession, file);
          assert.equal(yield* fs.readFileString(file), pasted);
          // Its name is not a ref to the value.
          const ref = SecretRef.make(`secret-ref:${path.basename(file)}`);
          const reused = yield* service.consume({ ref, projectId }).pipe(Effect.flip);
          assert.equal(reused.reason, "ref_unavailable");
          return file;
        }).pipe(Effect.withTracer(tracer)),
      { directory },
    );
    const recorded = spans.flatMap((span) => [
      span.name,
      ...Array.from(span.attributes.values(), String),
    ]);
    assert.include(recorded, "SecretRequests.savePasted");
    assert.isFalse(recorded.some((value) => value.includes("4829")));

    const { mtime } = yield* fs.stat(file);
    yield* TestClock.setTime(Option.getOrThrow(mtime).getTime() + SECRET_FILE_TTL_MS);
    yield* withService(() => Effect.void, { directory });
    assert.isTrue(yield* fs.exists(file));
    yield* TestClock.setTime(Option.getOrThrow(mtime).getTime() + SECRET_FILE_TTL_MS + 1);
    yield* withService(() => Effect.void, { directory });
    assert.isFalse(yield* fs.exists(file));
  }).pipe(Effect.provide(NodeServices.layer)),
);
