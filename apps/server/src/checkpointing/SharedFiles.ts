// oxlint-disable effecttsgo/node-builtin-import -- a random id names a prepared upload.
/**
 * Issue #31, point 3: a Project's shared files, without GitHub. A Thread's owner uploads a
 * checkpoint and the Hub makes its tree the next commit of `refs/t3/shared/main` (compare-and-swap,
 * never a merge). Only the Hub writes the line. See `.scratch/project-files-across-spaces/design.md`.
 */
import {
  CheckpointRef,
  type OrchestrationV2TurnItem,
  type ProjectId,
  SHARED_FILES_MAX_BYTES,
  SHARED_FILES_MAX_FILES,
  type SharedFilesChanges,
  type SharedFilesEntry,
  SharedFilesError,
  type SharedFilesHistory,
  type SharedFilesPrepared,
  type SharedFilesPullResult,
  type SharedFilesRefusal,
  type SharedFilesShareResult,
  type ThreadId,
  TurnItemId,
  UserId,
} from "@t3tools/contracts";
import * as IdAllocator from "@t3tools/provider-core/server/IdAllocator";
import * as NodeCrypto from "node:crypto";

import * as Context from "effect/Context";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import * as SqlClient from "effect/sql/SqlClient";

import * as AuditLog from "../audit/AuditLog.ts";
import * as EnvironmentExecutor from "../environment/EnvironmentExecutor.ts";
import * as ProjectCheckouts from "../environment/ProjectCheckouts.ts";
import * as EventSink from "../orchestration-v2/EventSink.ts";
import * as ProjectionStore from "../orchestration-v2/ProjectionStore.ts";
import * as TurnItemPositionStore from "../orchestration-v2/TurnItemPositionStore.ts";
import * as SpaceDirectory from "../spaces/SpaceDirectory.ts";
import * as SpaceVisibility from "../spaces/SpaceVisibility.ts";
import * as SecretMasker from "../vaults/SecretMasker.ts";
import * as VcsProcess from "../vcs/VcsProcess.ts";
import * as HubRepository from "./HubRepository.ts";
import { HUB_IDENTITY } from "./SharedFilesStart.ts";

/** Names that are secrets wherever they are, unless ignored: never shared (decision 3). */
const SECRET_NAME =
  /(^|\/)(\.env(\.(?!example$)[^/]+)?|[^/]*\.pem|[^/]*\.key|id_rsa[^/]*|[^/]*\.p12|\.npmrc|\.netrc)$/u;
const SHARED_BY = "T3-Shared-By";
const FROM_THREAD = "T3-Thread";
const UNDOES = "T3-Undoes";
const SHARED_TIP = "T3-Shared-Tip";
const BUSY_RUN = new Set(["preparing", "queued", "starting", "running", "waiting"]);
const PATHS_SHOWN = 200;
const HISTORY_SHOWN = 50;
const PREPARED_ID = /^[0-9a-f-]{36}$/u;

const preparedRef = (threadId: ThreadId, id: string) =>
  CheckpointRef.make(`${HubRepository.threadRefPrefixes(threadId)[0]}shares/${id}`);

const fail = (message: string, refusal?: SharedFilesRefusal) =>
  new SharedFilesError({ message, ...(refusal === undefined ? {} : { refusal }) });

const isSharedFilesError = Schema.is(SharedFilesError);

const asSharedFilesError = (error: unknown): SharedFilesError => {
  if (isSharedFilesError(error)) return error;
  const message =
    typeof error === "object" && error !== null && "message" in error
      ? String((error as { readonly message: unknown }).message)
      : String(error);
  return fail(message);
};

interface Checked {
  readonly commit: string;
  readonly tip: string | null;
  /** The commit a new share follows: the tip, else the Hub checkout's HEAD; null for neither. */
  readonly parent: string | null;
  readonly changes: SharedFilesChanges;
  readonly refusal: { readonly reason: SharedFilesRefusal; readonly message: string } | null;
}

export class SharedFiles extends Context.Service<
  SharedFiles,
  {
    /** Uploads the Thread's files from its machine and checks them against the line. */
    readonly prepare: (
      threadId: ThreadId,
      actor: UserId,
    ) => Effect.Effect<SharedFilesPrepared, SharedFilesError>;
    /** Makes a prepared upload the line's next commit, if the line is still at `tip`. */
    readonly share: (
      input: {
        readonly threadId: ThreadId;
        readonly prepared: string;
        readonly tip: string | null;
      },
      actor: UserId,
    ) => Effect.Effect<SharedFilesShareResult, SharedFilesError>;
    /** A commit that puts back the files from before the line's latest commit. */
    readonly undo: (
      input: { readonly projectId: ProjectId; readonly commit: string },
      actor: UserId,
    ) => Effect.Effect<SharedFilesShareResult, SharedFilesError>;
    /** Removes the line: new Threads start from the Hub's checkout again. */
    readonly disable: (
      projectId: ProjectId,
      actor: UserId,
    ) => Effect.Effect<void, SharedFilesError>;
    readonly history: (
      projectId: ProjectId,
      viewer: UserId,
    ) => Effect.Effect<SharedFilesHistory, SharedFilesError>;
    /** Merges the line into the Thread's workspace; with conflicts it writes nothing. */
    readonly pull: (
      threadId: ThreadId,
      actor: UserId,
    ) => Effect.Effect<SharedFilesPullResult, SharedFilesError>;
  }
>()("t3/checkpointing/SharedFiles") {}

export const make = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  const vcs = yield* VcsProcess.VcsProcess;
  const repositories = yield* HubRepository.HubRepositories;
  const registry = yield* EnvironmentExecutor.EnvironmentExecutorRegistry;
  const checkouts = yield* ProjectCheckouts.ProjectCheckouts;
  const projections = yield* ProjectionStore.ProjectionStoreV2;
  const spaces = yield* SpaceDirectory.SpaceDirectory;
  const visibility = yield* SpaceVisibility.SpaceVisibility;
  const eventSink = yield* EventSink.EventSinkV2;
  const ids = yield* IdAllocator.IdAllocatorV2;
  const positions = yield* TurnItemPositionStore.TurnItemPositionStoreV2;
  const audit = yield* Effect.serviceOption(AuditLog.AuditLog);
  const masker = yield* Effect.serviceOption(SecretMasker.SecretMasker);

  const repositoryOf = (projectId: ProjectId) => {
    const operation = "SharedFiles.git";
    return repositories.ensure({ projectId }).pipe(
      Effect.map((repository) => {
        const args = (rest: ReadonlyArray<string>) => ["--git-dir", repository, ...rest];
        return {
          path: repository,
          run: (rest: ReadonlyArray<string>, options?: { readonly stdin?: string }) =>
            HubRepository.gitIn(vcs, {
              operation,
              cwd: repositories.root,
              args: args(rest),
              env: HUB_IDENTITY,
              maxOutputBytes: SHARED_FILES_MAX_BYTES * 2,
              ...options,
            }).pipe(Effect.map((output) => output.stdout)),
          read: (rest: ReadonlyArray<string>) =>
            HubRepository.gitRead(vcs, { operation, cwd: repositories.root, args: args(rest) }),
          /** Exit 0 or 1 of a yes-or-no question. */
          ask: (rest: ReadonlyArray<string>) =>
            vcs
              .run({
                operation,
                command: "git",
                cwd: repositories.root,
                args: args(rest),
                allowNonZeroExit: true,
              })
              .pipe(Effect.map((output) => output.exitCode === 0)),
        };
      }),
    );
  };
  type Repository = Effect.Success<ReturnType<typeof repositoryOf>>;

  const commitOf = (repository: Repository, rev: string) =>
    repository.read(["rev-parse", "--verify", "--quiet", `${rev}^{commit}`]);

  const nameOf = Effect.fn("SharedFiles.nameOf")(function* (userId: string | null) {
    if (userId === null) return null;
    const rows = yield* sql<{ readonly name: string }>`
      SELECT display_name AS name FROM users WHERE user_id = ${userId}
    `.pipe(Effect.orElseSucceed(() => []));
    return rows[0]?.name ?? null;
  });

  const trailerOf = Effect.fn("SharedFiles.trailerOf")(function* (
    repository: Repository,
    commit: string,
    key: string,
  ) {
    const value = yield* repository.read([
      "log",
      "-1",
      `--format=%(trailers:key=${key},valueonly,separator=)`,
      commit,
    ]);
    return value === null || value.length === 0 ? null : value;
  });

  /** The Thread's owner, who continues it, in a Project. */
  const authorizeOwner = Effect.fn("SharedFiles.authorizeOwner")(function* (
    threadId: ThreadId,
    actor: UserId,
  ) {
    yield* spaces.authorizeItem(actor, "thread.continue", { kind: "thread", id: threadId });
    const thread = yield* projections.getThread(threadId);
    const scratch = yield* repositories.threads.scratchWorkspaceOf(threadId);
    if (scratch !== undefined) {
      return yield* fail("A Thread without a Project has no shared files.", "no-project");
    }
    return thread;
  });

  /** A Thread's owner, in a Space where they are no Guest, may share its files (decision 8). */
  const authorizeShare = Effect.fn("SharedFiles.authorizeShare")(function* (
    threadId: ThreadId,
    actor: UserId,
  ) {
    const thread = yield* authorizeOwner(threadId, actor);
    const space = yield* spaces.spaceOf({ kind: "thread", id: threadId });
    const principal = yield* spaces.principalOf(actor);
    if (Option.isSome(space) && principal.roles.get(space.value.id) === "guest") {
      return yield* fail("Guests cannot share files with the Project.");
    }
    return thread;
  });

  /** An Admin of the Project's Space, the Owner, or the User of its Personal space. */
  const isAdmin = Effect.fn("SharedFiles.isAdmin")(function* (projectId: ProjectId, actor: UserId) {
    const managed = yield* Effect.result(
      spaces.authorizeItem(actor, "project.manage", { kind: "project", id: projectId }),
    );
    if (managed._tag === "Failure") return false;
    const space = yield* spaces.spaceOf({ kind: "project", id: projectId });
    if (Option.isNone(space)) return false;
    if (space.value.kind === "personal") return space.value.personalOwnerUserId === actor;
    const principal = yield* spaces.principalOf(actor);
    return principal.isOwner || principal.roles.get(space.value.id) === "admin";
  });

  const authorizeView = Effect.fn("SharedFiles.authorizeView")(function* (
    projectId: ProjectId,
    viewer: UserId,
  ) {
    const seen = yield* visibility.visibleProjectIds(yield* visibility.of(viewer), [projectId]);
    if (!seen.has(projectId)) return yield* fail("Project not found.");
  });

  const changesBetween = Effect.fn("SharedFiles.changesBetween")(function* (
    repository: Repository,
    from: string,
    to: string,
  ) {
    const raw = yield* repository.run(["diff-tree", "-r", "-z", "--no-renames", "--raw", from, to]);
    const fields = raw.split("\0");
    const entries: Array<{ path: string; status: string; blob: string; mode: string }> = [];
    for (let index = 0; index + 1 < fields.length; index += 2) {
      const meta = fields[index]!.replace(/^:/u, "").split(" ");
      entries.push({ mode: meta[1]!, blob: meta[3]!, status: meta[4]!, path: fields[index + 1]! });
    }
    const kept = entries.filter((entry) => entry.status !== "D" && entry.mode !== "160000");
    let bytes = 0;
    if (kept.length > 0 && kept.length <= SHARED_FILES_MAX_FILES) {
      const sizes = yield* repository.run(["cat-file", "--batch-check=%(objectsize)"], {
        stdin: `${kept.map((entry) => entry.blob).join("\n")}\n`,
      });
      for (const size of sizes.split("\n")) bytes += Number(size) || 0;
    }
    return {
      entries,
      changes: {
        added: entries.filter((entry) => entry.status === "A").length,
        changed: entries.filter((entry) => entry.status !== "A" && entry.status !== "D").length,
        removed: entries.filter((entry) => entry.status === "D").length,
        bytes,
        paths: entries
          .slice(0, PATHS_SHOWN)
          .map((entry) => ({ path: entry.path, status: entry.status })),
      } satisfies SharedFilesChanges,
    };
  });

  /** The first added or changed file that holds a value of a Secret the Thread received. */
  const fileWithSecretValue = Effect.fn("SharedFiles.fileWithSecretValue")(function* (
    repository: Repository,
    threadId: ThreadId,
    from: string,
    to: string,
  ) {
    if (Option.isNone(masker)) return null;
    const patterns = yield* masker.value.forThread(threadId);
    if (patterns.isEmpty) return null;
    const patch = yield* repository.run([
      "diff-tree",
      "-p",
      "--text",
      "--no-color",
      "--no-ext-diff",
      "--no-renames",
      "-U0",
      from,
      to,
    ]);
    let path: string | null = null;
    let added: Array<string> = [];
    const check = () =>
      path !== null && patterns.intervals(added.join("\n")).length > 0 ? path : null;
    for (const line of patch.split("\n")) {
      if (line.startsWith("diff --git ")) {
        const found = check();
        if (found !== null) return found;
        path = null;
        added = [];
      } else if (line.startsWith("+++ ")) {
        path = line.slice(4).replace(/^b\//u, "");
      } else if (line.startsWith("+")) {
        added.push(line.slice(1));
      }
    }
    return check();
  });

  /** Checks `commit` (a Thread's upload) against the line as it is now. */
  const check = Effect.fn("SharedFiles.check")(function* (
    repository: Repository,
    threadId: ThreadId,
    commit: string,
  ) {
    const tip = yield* commitOf(repository, HubRepository.SHARED_LINE_REF);
    const parent = tip ?? (yield* commitOf(repository, HubRepository.PROJECT_CHECKOUT_HEAD_REF));
    const from = parent ?? (yield* repository.run(["mktree"], { stdin: "" })).trim();
    const { entries, changes } = yield* changesBetween(repository, from, commit);
    const refused = (reason: SharedFilesRefusal, message: string): Checked => ({
      commit,
      tip,
      parent,
      changes,
      refusal: { reason, message },
    });
    if (tip !== null) {
      const base = yield* commitOf(repository, HubRepository.sharedBaseRef(threadId));
      if (base !== tip && !(yield* repository.ask(["merge-base", "--is-ancestor", tip, commit]))) {
        const who = (yield* nameOf(yield* trailerOf(repository, tip, SHARED_BY))) ?? "Someone";
        return refused(
          "stale",
          `${who} shared files since this Thread last shared, pulled or started from them. Pull shared files first.`,
        );
      }
    }
    if (entries.length === 0) {
      return refused("nothing-to-share", "The Project already shares these files.");
    }
    if (entries.length > SHARED_FILES_MAX_FILES || changes.bytes > SHARED_FILES_MAX_BYTES) {
      return refused(
        "too-large",
        `A share changes at most ${SHARED_FILES_MAX_FILES.toLocaleString("en")} files and 256 MiB. This one changes ${entries.length.toLocaleString("en")} files, ${Math.ceil(changes.bytes / 1024 / 1024)} MiB.`,
      );
    }
    const secretName = entries.find(
      (entry) => entry.status !== "D" && SECRET_NAME.test(entry.path),
    );
    if (secretName !== undefined) {
      return refused(
        "secret-name",
        `${secretName.path} looks like a secret. Add it to .gitignore or remove it, then share again.`,
      );
    }
    const secretValue = yield* fileWithSecretValue(repository, threadId, from, commit);
    if (secretValue !== null) {
      return refused(
        "secret-value",
        `${secretValue} holds a value of one of this Thread's Secrets. Remove it, then share again.`,
      );
    }
    return { commit, tip, parent, changes, refusal: null } satisfies Checked;
  });

  const record = (
    actor: UserId,
    action:
      | "project.files.share"
      | "project.files.share.refused"
      | "project.files.undo"
      | "project.files.disable",
    projectId: ProjectId,
    detail: Record<string, string | number>,
  ) =>
    Option.match(audit, {
      onNone: () => Effect.void,
      onSome: (log) =>
        log
          .record({
            actor: AuditLog.userActor(actor),
            action,
            target: { kind: "project", id: projectId },
            detail,
          })
          .pipe(
            Effect.catch((cause) =>
              Effect.logWarning("A shared files action was not audited", { action, cause }),
            ),
          ),
    });

  const countsOf = (changes: SharedFilesChanges) => ({
    added: changes.added,
    changed: changes.changed,
    removed: changes.removed,
    bytes: changes.bytes,
  });

  const recordRefusal = (
    actor: UserId,
    threadId: ThreadId,
    projectId: ProjectId,
    checked: Checked,
  ) =>
    checked.refusal === null || checked.refusal.reason === "nothing-to-share"
      ? Effect.void
      : record(actor, "project.files.share.refused", projectId, {
          threadId,
          reason: checked.refusal.reason,
          ...countsOf(checked.changes),
        });

  /** The Thread's machine and its workspace there, online. */
  const workspaceOf = Effect.fn("SharedFiles.workspaceOf")(function* (
    thread: Effect.Success<ReturnType<typeof authorizeOwner>>,
    verb: string,
  ) {
    const environmentId = thread.activeEnvironmentId;
    const executor =
      environmentId == null ? undefined : yield* Effect.option(registry.get(environmentId));
    if (executor === undefined || Option.isNone(executor)) {
      return yield* fail(
        `The machine this Thread runs on is offline. ${verb} when it is back.`,
        "offline",
      );
    }
    const source = executor.value;
    const worktree = yield* EnvironmentExecutor.worktreeOn(registry, checkouts, source, thread);
    const cwd =
      worktree ?? Option.getOrUndefined(yield* source.workspace.paths.checkout(thread.projectId));
    if (cwd === undefined) {
      return yield* fail("This Thread has no files on its machine yet.", "nothing-to-share");
    }
    return { source, cwd };
  });

  const prepare: SharedFiles["Service"]["prepare"] = Effect.fn("SharedFiles.prepare")(function* (
    threadId,
    actor,
  ) {
    const thread = yield* authorizeShare(threadId, actor);
    const { source, cwd } = yield* workspaceOf(thread, "Share");
    const id = NodeCrypto.randomUUID();
    const ref = preparedRef(threadId, id);
    const { skipped } = yield* source.workspace.checkpoints.captureCheckpoint({
      cwd,
      checkpointRef: ref,
    });
    yield* source.workspace.hubRepository.push({
      cwd,
      projectId: thread.projectId,
      checkpointRefs: [ref],
    });
    const repository = yield* repositoryOf(thread.projectId);
    const commit = yield* commitOf(repository, ref);
    if (commit === null) return yield* fail("The Thread's files did not reach the Hub.");
    const checked = yield* check(repository, threadId, commit);
    yield* recordRefusal(actor, threadId, thread.projectId, checked);
    return {
      prepared: id,
      tip: checked.tip,
      changes: checked.changes,
      skippedFiles: (skipped?.files ?? []).map((file) => file.path),
      refusal: checked.refusal,
    } satisfies SharedFilesPrepared;
  }, Effect.mapError(asSharedFilesError));

  /** «Shared files with the Project» or «Pulled shared files», in the Thread's timeline. */
  const mark = Effect.fn("SharedFiles.mark")(function* (
    threadId: ThreadId,
    action: "shared" | "pulled",
    commit: string,
    changes: SharedFilesChanges,
  ) {
    const now = yield* DateTime.now;
    const id = TurnItemId.make(`turn-item:shared-files:${action}:${commit}:${threadId}`);
    const { runs } = yield* projections.getThreadRecords(threadId, ["runs"], {
      turnItemTypes: [],
    });
    const latestRun = runs.toSorted((a, b) => b.ordinal - a.ordinal)[0];
    const ordinal = yield* positions.allocate({
      threadId,
      turnItemId: id,
      runId: null,
      runOrdinal: latestRun?.ordinal ?? 0,
    });
    const thread = yield* projections.getThread(threadId);
    const item: OrchestrationV2TurnItem = {
      id,
      threadId,
      runId: null,
      nodeId: null,
      providerThreadId: null,
      providerTurnId: null,
      nativeItemRef: null,
      parentItemId: null,
      ordinal,
      status: "completed",
      title: action === "shared" ? "Shared files with the Project" : "Pulled shared files",
      startedAt: now,
      completedAt: now,
      updatedAt: now,
      type: "shared_files",
      action,
      commit,
      added: changes.added,
      changed: changes.changed,
      removed: changes.removed,
    };
    yield* eventSink.write({
      events: [
        {
          id: yield* ids.allocate.event({ threadId }),
          type: "turn-item.updated",
          threadId,
          providerInstanceId: thread.providerInstanceId,
          occurredAt: now,
          payload: item,
        },
      ],
    });
  });

  /** A timeline mark that fails leaves what was shared or pulled as it is. */
  const markLogged = (
    threadId: ThreadId,
    action: "shared" | "pulled",
    commit: string,
    changes: SharedFilesChanges,
  ) =>
    mark(threadId, action, commit, changes).pipe(
      Effect.catchCause((cause) =>
        Effect.logWarning("A shared files mark was not written", { threadId, action, cause }),
      ),
    );

  /** Moves the line from `tip` to `next` in one step, or says someone moved it first. */
  const advance = Effect.fn("SharedFiles.advance")(function* (
    repository: Repository,
    next: string,
    tip: string | null,
  ) {
    const moved = yield* Effect.result(
      repository.run(["update-ref", HubRepository.SHARED_LINE_REF, next, tip ?? "0".repeat(40)]),
    );
    if (moved._tag === "Failure") {
      return yield* fail(
        "Someone changed the shared files a moment ago. Look again, then try once more.",
        "stale",
      );
    }
  });

  const share: SharedFiles["Service"]["share"] = Effect.fn("SharedFiles.share")(function* (
    input,
    actor,
  ) {
    const thread = yield* authorizeShare(input.threadId, actor);
    if (!PREPARED_ID.test(input.prepared)) return yield* fail("Prepare the share first.");
    const repository = yield* repositoryOf(thread.projectId);
    const ref = preparedRef(input.threadId, input.prepared);
    const commit = yield* commitOf(repository, ref);
    if (commit === null) return yield* fail("Prepare the share first.");
    const checked = yield* check(repository, input.threadId, commit);
    if (checked.tip !== input.tip) {
      return yield* fail(
        "Someone changed the shared files since you looked. Look again, then share.",
        "stale",
      );
    }
    // Its refusal was recorded when it was prepared.
    if (checked.refusal !== null) {
      return yield* fail(checked.refusal.message, checked.refusal.reason);
    }
    const tree = (yield* repository.run(["rev-parse", `${commit}^{tree}`])).trim();
    const next = (yield* repository.run([
      "commit-tree",
      tree,
      ...(checked.parent === null ? [] : ["-p", checked.parent]),
      "-m",
      `Shared files\n\n${SHARED_BY}: ${actor}\n${FROM_THREAD}: ${input.threadId}`,
    ])).trim();
    yield* advance(repository, next, checked.tip);
    yield* repository.run(["update-ref", HubRepository.sharedBaseRef(input.threadId), next]);
    yield* repository.run(["update-ref", "-d", ref]);
    yield* record(actor, "project.files.share", thread.projectId, {
      threadId: input.threadId,
      commit: next,
      ...countsOf(checked.changes),
    });
    yield* markLogged(input.threadId, "shared", next, checked.changes);
    return { commit: next, changes: checked.changes };
  }, Effect.mapError(asSharedFilesError));

  const undo: SharedFiles["Service"]["undo"] = Effect.fn("SharedFiles.undo")(function* (
    input,
    actor,
  ) {
    yield* authorizeView(input.projectId, actor);
    const repository = yield* repositoryOf(input.projectId);
    const tip = yield* commitOf(repository, HubRepository.SHARED_LINE_REF);
    if (tip === null || tip !== input.commit) {
      return yield* fail("Only the latest change to the shared files can be undone.", "stale");
    }
    const by = yield* trailerOf(repository, tip, SHARED_BY);
    if (by !== actor && !(yield* isAdmin(input.projectId, actor))) {
      return yield* fail("Only who made this change, or an Admin, can undo it.");
    }
    const previous = yield* commitOf(repository, `${tip}^`);
    const tree =
      previous === null
        ? (yield* repository.run(["mktree"], { stdin: "" })).trim()
        : (yield* repository.run(["rev-parse", `${previous}^{tree}`])).trim();
    const next = (yield* repository.run([
      "commit-tree",
      tree,
      "-p",
      tip,
      "-m",
      `Undid shared files\n\n${SHARED_BY}: ${actor}\n${UNDOES}: ${tip}`,
    ])).trim();
    const { changes } = yield* changesBetween(repository, tip, next);
    yield* advance(repository, next, tip);
    yield* record(actor, "project.files.undo", input.projectId, {
      commit: next,
      revertedCommit: tip,
    });
    return { commit: next, changes };
  }, Effect.mapError(asSharedFilesError));

  const disable: SharedFiles["Service"]["disable"] = Effect.fn("SharedFiles.disable")(function* (
    projectId,
    actor,
  ) {
    yield* authorizeView(projectId, actor);
    if (!(yield* isAdmin(projectId, actor))) {
      return yield* fail("Only an Admin can turn off the Project's shared files.");
    }
    const repository = yield* repositoryOf(projectId);
    const tip = yield* commitOf(repository, HubRepository.SHARED_LINE_REF);
    if (tip === null) return;
    const bases = (yield* repository.run([
      "for-each-ref",
      "--format=delete %(refname)",
      HubRepository.SHARED_BASES_PREFIX,
    ])).trim();
    yield* repository.run(["update-ref", "--stdin"], {
      stdin: `delete ${HubRepository.SHARED_LINE_REF} ${tip}\n${bases.length === 0 ? "" : `${bases}\n`}`,
    });
    yield* record(actor, "project.files.disable", projectId, { commit: tip });
  }, Effect.mapError(asSharedFilesError));

  const history: SharedFiles["Service"]["history"] = Effect.fn("SharedFiles.history")(function* (
    projectId,
    viewer,
  ) {
    yield* authorizeView(projectId, viewer);
    const repository = yield* repositoryOf(projectId);
    const tip = yield* commitOf(repository, HubRepository.SHARED_LINE_REF);
    const admin = yield* isAdmin(projectId, viewer);
    if (tip === null) return { entries: [], canUndoLatest: false, canDisable: false };
    const log = yield* repository.run([
      "log",
      "--first-parent",
      `-n${HISTORY_SHOWN}`,
      `--format=%H%x1f%cI%x1f%(trailers:key=${SHARED_BY},valueonly,separator=)%x1f%(trailers:key=${FROM_THREAD},valueonly,separator=)%x1f%(trailers:key=${UNDOES},valueonly,separator=)%x1e`,
      tip,
    ]);
    const rows: Array<Omit<SharedFilesEntry, "userName">> = [];
    for (const record of log.split("\x1e")) {
      const [commit, at, by, thread, undoes] = record.replace(/^\n/u, "").split("\x1f");
      // The line starts on the Hub checkout's HEAD, which no one shared.
      if (commit === undefined || commit.length === 0 || !by) break;
      rows.push({
        commit,
        kind: undoes ? "undo" : "share",
        userId: UserId.make(by),
        threadId: thread ? (thread as ThreadId) : null,
        at: at ?? "",
        undoes: undoes || null,
      });
    }
    const seen = yield* visibility.visibleThreadIds(
      yield* visibility.of(viewer),
      rows.flatMap((row) => (row.threadId === null ? [] : [row.threadId])),
    );
    const entries = yield* Effect.forEach(rows, (row) =>
      nameOf(row.userId).pipe(
        Effect.map((userName) => ({
          ...row,
          userName,
          threadId: row.threadId !== null && seen.has(row.threadId) ? row.threadId : null,
        })),
      ),
    );
    return {
      entries,
      canUndoLatest: admin || entries[0]?.userId === viewer,
      canDisable: admin,
    };
  }, Effect.mapError(asSharedFilesError));

  const noChanges: SharedFilesChanges = { added: 0, changed: 0, removed: 0, bytes: 0, paths: [] };

  const pull: SharedFiles["Service"]["pull"] = Effect.fn("SharedFiles.pull")(function* (
    threadId,
    actor,
  ) {
    const thread = yield* authorizeOwner(threadId, actor);
    const repository = yield* repositoryOf(thread.projectId);
    const tip = yield* commitOf(repository, HubRepository.SHARED_LINE_REF);
    if (tip === null) {
      return yield* fail("The Project shares no files yet.", "nothing-to-share");
    }
    // The pull lays the merge over the workspace: a turn writing there meanwhile would be lost.
    const { runs } = yield* projections.getThreadRecords(threadId, ["runs"], {
      turnItemTypes: [],
    });
    if (runs.some((run) => BUSY_RUN.has(run.status))) {
      return yield* fail("Wait for this Thread's turn to end, then pull.", "running");
    }
    const { source, cwd } = yield* workspaceOf(thread, "Pull");
    const id = NodeCrypto.randomUUID();
    const prefix = `${HubRepository.threadRefPrefixes(threadId)[0]}pulls/${id}/`;
    // What the workspace held before: kept, so the pull can be undone by restoring it.
    const beforeRef = CheckpointRef.make(`${prefix}before`);
    yield* source.workspace.checkpoints.captureCheckpoint({ cwd, checkpointRef: beforeRef });
    yield* source.workspace.hubRepository.push({
      cwd,
      projectId: thread.projectId,
      checkpointRefs: [beforeRef],
    });
    const ours = yield* commitOf(repository, beforeRef);
    if (ours === null) return yield* fail("The Thread's files did not reach the Hub.");
    const upToDate = Effect.gen(function* () {
      yield* repository.run(["update-ref", HubRepository.sharedBaseRef(threadId), tip]);
      return { status: "up-to-date" as const, changes: noChanges, conflicts: [] };
    });
    // The base is the tip the Thread last shared, pulled or started from; else their history's.
    const recorded = yield* commitOf(repository, HubRepository.sharedBaseRef(threadId));
    const base =
      recorded !== null && (yield* repository.ask(["merge-base", "--is-ancestor", recorded, tip]))
        ? recorded
        : yield* repository.read(["merge-base", ours, tip]);
    if (base === tip || (yield* repository.ask(["merge-base", "--is-ancestor", tip, ours]))) {
      return yield* upToDate;
    }
    // The Thread's files on top of the base, so git merges from it (git 2.39 has no --merge-base).
    const side =
      base === null
        ? ours
        : (yield* repository.run([
            "commit-tree",
            `${ours}^{tree}`,
            "-p",
            base,
            "-m",
            "Thread",
          ])).trim();
    const merged = yield* vcs.run({
      operation: "SharedFiles.git",
      command: "git",
      cwd: repositories.root,
      args: [
        "--git-dir",
        repository.path,
        "merge-tree",
        "--write-tree",
        "--name-only",
        "--no-messages",
        "--allow-unrelated-histories",
        side,
        tip,
      ],
      allowNonZeroExit: true,
      maxOutputBytes: SHARED_FILES_MAX_BYTES,
    });
    if (merged.exitCode !== 0 && merged.exitCode !== 1) {
      return yield* fail(`The shared files could not be merged: ${merged.stderr.trim()}`);
    }
    const [tree = "", ...rest] = merged.stdout.split("\n");
    if (merged.exitCode === 1) {
      const conflicts = rest.filter((line) => line.length > 0);
      yield* repository.run(["update-ref", "-d", beforeRef]);
      return {
        status: "conflict" as const,
        changes: noChanges,
        conflicts: [...new Set(conflicts)].slice(0, PATHS_SHOWN),
      };
    }
    if (tree === (yield* repository.run(["rev-parse", `${ours}^{tree}`])).trim()) {
      return yield* upToDate;
    }
    const next = (yield* repository.run([
      "commit-tree",
      tree,
      "-p",
      ours,
      "-m",
      `Pulled shared files\n\n${SHARED_TIP}: ${tip}`,
    ])).trim();
    const { entries, changes } = yield* changesBetween(repository, ours, next);
    if (entries.length > SHARED_FILES_MAX_FILES || changes.bytes > SHARED_FILES_MAX_BYTES) {
      return yield* fail(
        `A pull changes at most ${SHARED_FILES_MAX_FILES.toLocaleString("en")} files and 256 MiB. This one changes ${entries.length.toLocaleString("en")} files, ${Math.ceil(changes.bytes / 1024 / 1024)} MiB. Start a new Thread instead: it starts from the shared files.`,
        "too-large",
      );
    }
    const afterRef = CheckpointRef.make(`${prefix}after`);
    yield* repository.run(["update-ref", afterRef, next]);
    yield* source.workspace.hubRepository.fetch({
      cwd,
      projectId: thread.projectId,
      checkpointRefs: [afterRef],
    });
    const restored = yield* source.workspace.checkpoints.restoreCheckpoint({
      cwd,
      checkpointRef: afterRef,
    });
    if (!restored) return yield* fail("The shared files did not reach the Thread's machine.");
    yield* repository.run(["update-ref", HubRepository.sharedBaseRef(threadId), tip]);
    yield* markLogged(threadId, "pulled", tip, changes);
    return { status: "pulled" as const, changes, conflicts: [] };
  }, Effect.mapError(asSharedFilesError));

  return SharedFiles.of({ prepare, share, undo, disable, history, pull });
});

export const layer = Layer.effect(SharedFiles, make);
