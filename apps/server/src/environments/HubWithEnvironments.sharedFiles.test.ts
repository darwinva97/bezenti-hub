// oxlint-disable effecttsgo/node-builtin-import -- the tests read and write files on disk.
import * as NodeFSP from "node:fs/promises";

import { assert, describe, it } from "@effect/vitest";
import {
  CommandId,
  type EnvironmentId,
  ProjectId,
  ProviderInstanceId,
  type SpaceId,
  ThreadId,
  UserId,
} from "@t3tools/contracts";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";

import * as CommandActor from "../auth/CommandActor.ts";
import * as HubRepository from "../checkpointing/HubRepository.ts";
import * as SharedFiles from "../checkpointing/SharedFiles.ts";
import * as SharedFilesStart from "../checkpointing/SharedFilesStart.ts";
import * as EnvironmentExecutor from "../environment/EnvironmentExecutor.ts";
import * as ProjectionStore from "../orchestration-v2/ProjectionStore.ts";
import * as ThreadManagementService from "../orchestration-v2/ThreadManagementService.ts";
import * as VcsProcess from "../vcs/VcsProcess.ts";
import * as SpaceDirectory from "../spaces/SpaceDirectory.ts";
import * as SecretMasker from "../vaults/SecretMasker.ts";
import { memberWithPasskey } from "./environments.testkit.ts";
import {
  createOrganization,
  exists,
  git,
  idleAdapters,
  ownerIdOf,
  readText,
} from "./HubWithEnvironments.scenarios.testkit.ts";
import {
  makeHub,
  seedProject,
  type Hub,
  type TestEnvironment,
} from "./HubWithEnvironments.testkit.ts";

const INSTANCE = ProviderInstanceId.make("claudeAgent");

/** The Owner (an Admin of Acme), Grace (a Member), each with a personal machine, and a Project. */
const acmeWithTwoMachines = Effect.fn(function* () {
  const hub = yield* makeHub();
  const acme = yield* createOrganization(hub, "Acme");
  const grace = yield* memberWithPasskey(hub.server, hub.owner, {
    displayName: "Grace",
    spaceId: acme,
  });
  const laptop = yield* hub.join({ name: "Laptop", adapters: idleAdapters(INSTANCE) });
  const graces = yield* hub.join({
    as: { cookie: grace.cookie, authenticator: grace.authenticator },
    name: "Grace's machine",
    adapters: idleAdapters(INSTANCE),
  });
  const projectId = ProjectId.make("project:shared");
  yield* seedProject(hub.server, {
    projectId,
    title: "Shared",
    defaultModelSelection: null,
    spaceId: acme,
  });
  const owner = yield* ownerIdOf(hub);
  const repository = yield* hub
    .service(HubRepository.HubRepositories)
    .ensure({ projectId })
    .pipe(Effect.orDie);
  return {
    hub,
    acme,
    owner,
    grace: UserId.make(grace.userId),
    laptop,
    graces,
    projectId,
    repository,
    service: hub.service(SharedFiles.SharedFiles),
  };
});

/** A Thread of `actor`'s on the machine, as the Hub records it. */
const createThread = Effect.fn(function* (
  hub: Hub,
  input: {
    readonly actor: UserId;
    readonly machine: TestEnvironment;
    readonly threadId: string;
    readonly projectId: ProjectId;
    readonly spaceId: SpaceId;
  },
) {
  const threadId = ThreadId.make(input.threadId);
  yield* hub
    .service(ThreadManagementService.ThreadManagementService)
    .dispatch({
      type: "thread.create",
      createdBy: "user",
      creationSource: "web",
      commandId: CommandId.make(`command:${input.threadId}`),
      threadId,
      projectId: input.projectId,
      spaceId: input.spaceId,
      title: input.threadId,
      modelSelection: { instanceId: INSTANCE, model: "claude-sonnet-4-6" },
      runtimeMode: "full-access",
      interactionMode: "default",
      branch: null,
      worktreePath: null,
      activeEnvironmentId: input.machine.environmentId as EnvironmentId,
      ownerUserId: input.actor,
    } as never)
    .pipe(CommandActor.actAs(input.actor), Effect.orDie);
  return threadId;
});

/** A Thread of `actor`'s on the machine, working in the Project's checkout there. */
const threadOn = Effect.fn(function* (hub: Hub, input: Parameters<typeof createThread>[1]) {
  const threadId = yield* createThread(hub, input);
  const executor = yield* hub
    .service(EnvironmentExecutor.EnvironmentExecutorRegistry)
    .get(input.machine.environmentId)
    .pipe(Effect.orDie);
  const { checkout } = yield* executor.workspace.move
    .fetch({ projectId: input.projectId, refs: [] })
    .pipe(Effect.orDie);
  return { threadId, checkout };
});

const write = (path: string, contents: string) =>
  Effect.promise(() => NodeFSP.writeFile(path, contents));
const remove = (path: string) => Effect.promise(() => NodeFSP.rm(path, { force: true }));
const revOf = (repository: string, rev: string) =>
  git(repository, ["--git-dir", repository, "rev-parse", "--verify", "--quiet", rev]).pipe(
    Effect.map((output) => output.stdout.trim()),
  );
const auditOf = (hub: Hub) =>
  hub.server.sql<{ readonly action: string; readonly detail: string }>`
    SELECT action, detail_json AS detail FROM audit_log
    WHERE action LIKE 'project.files.%' ORDER BY audit_id
  `.pipe(Effect.orDie);
const sharedItemsOf = (hub: Hub, threadId: ThreadId) =>
  hub
    .service(ProjectionStore.ProjectionStoreV2)
    .getThreadRecords(threadId, ["turnItems"], { turnItemTypes: ["shared_files"] })
    .pipe(
      Effect.orDie,
      Effect.map(({ turnItems }) =>
        turnItems.flatMap((item) => (item.type === "shared_files" ? [item.action] : [])),
      ),
    );
const failureOf = <A, E>(exit: Exit.Exit<A, E>) => {
  assert.isTrue(Exit.isFailure(exit));
  return String(exit);
};

describe("Hub con Environments: a Project's shared files, without GitHub", () => {
  it.live(
    "the owner shares a Thread's files; a Member's new checkout starts from them; stale shares, undo and turning off",
    () =>
      Effect.gen(function* () {
        const { hub, acme, owner, grace, laptop, graces, projectId, repository, service } =
          yield* acmeWithTwoMachines();
        const mine = yield* threadOn(hub, {
          actor: owner,
          machine: laptop,
          threadId: "thread:owner",
          projectId,
          spaceId: acme,
        });
        yield* write(`${mine.checkout}/notes.md`, "Written on the Laptop\n");
        yield* write(`${mine.checkout}/.gitignore`, "local.log\n");
        yield* write(`${mine.checkout}/local.log`, "only here\n");

        // Grace sees the Thread but it is not hers: she shares nothing of it.
        failureOf(yield* Effect.exit(service.prepare(mine.threadId, grace)));

        const prepared = yield* service.prepare(mine.threadId, owner).pipe(Effect.orDie);
        assert.isNull(prepared.refusal);
        assert.isNull(prepared.tip);
        assert.sameMembers(
          prepared.changes.paths.map((entry) => entry.path),
          [".gitignore", "notes.md"],
        );
        const shared = yield* service
          .share({ threadId: mine.threadId, prepared: prepared.prepared, tip: null }, owner)
          .pipe(Effect.orDie);
        assert.equal(yield* revOf(repository, HubRepository.SHARED_LINE_REF), shared.commit);

        // Grace's machine has no checkout yet: hers starts from the shared files, not the Hub's.
        const hers = yield* threadOn(hub, {
          actor: grace,
          machine: graces,
          threadId: "thread:grace",
          projectId,
          spaceId: acme,
        });
        assert.equal(yield* readText(`${hers.checkout}/notes.md`), "Written on the Laptop\n");
        assert.isFalse(yield* exists(`${hers.checkout}/local.log`));
        assert.equal(
          (yield* git(hers.checkout, ["rev-parse", "HEAD"])).stdout.trim(),
          shared.commit,
        );

        // Her Thread started from the line's tip: she shares on top of it.
        yield* write(`${hers.checkout}/grace.md`, "Grace's part\n");
        const fromGrace = yield* service.prepare(hers.threadId, grace).pipe(Effect.orDie);
        assert.isNull(fromGrace.refusal);
        assert.equal(fromGrace.tip, shared.commit);
        const graceShared = yield* service
          .share(
            { threadId: hers.threadId, prepared: fromGrace.prepared, tip: fromGrace.tip },
            grace,
          )
          .pipe(Effect.orDie);

        // The owner's Thread is behind: nothing of Grace's is overwritten.
        yield* write(`${mine.checkout}/notes.md`, "Changed again\n");
        const behind = yield* service.prepare(mine.threadId, owner).pipe(Effect.orDie);
        assert.equal(behind.refusal?.reason, "stale");
        assert.include(behind.refusal?.message ?? "", "Grace");
        failureOf(
          yield* Effect.exit(
            service.share(
              { threadId: mine.threadId, prepared: behind.prepared, tip: behind.tip },
              owner,
            ),
          ),
        );
        assert.equal(yield* revOf(repository, HubRepository.SHARED_LINE_REF), graceShared.commit);

        // A Member reads the history; only who made the latest change, or an Admin, undoes it.
        const seen = yield* service.history(projectId, grace).pipe(Effect.orDie);
        assert.deepEqual(
          seen.entries.map((entry) => [entry.kind, entry.userName]),
          [
            ["share", "Grace"],
            ["share", seen.entries[1]!.userName],
          ],
        );
        assert.isTrue(seen.canUndoLatest);
        assert.isFalse(seen.canDisable);
        failureOf(yield* Effect.exit(service.disable(projectId, grace)));

        // The Owner undoes Grace's share: the line's files are the owner's share again.
        const undone = yield* service
          .undo({ projectId, commit: graceShared.commit }, owner)
          .pipe(Effect.orDie);
        assert.equal(
          yield* revOf(repository, `${undone.commit}^{tree}`),
          yield* revOf(repository, `${shared.commit}^{tree}`),
        );
        // An older change is not undone: only the latest.
        failureOf(yield* Effect.exit(service.undo({ projectId, commit: shared.commit }, owner)));
        // Grace cannot undo the Owner's undo.
        failureOf(yield* Effect.exit(service.undo({ projectId, commit: undone.commit }, grace)));

        // A Guest shares nothing.
        yield* hub.server.sql`
          UPDATE space_memberships SET role = 'guest'
          WHERE space_id = ${acme} AND user_id = ${grace}
        `;
        yield* hub.service(SpaceDirectory.SpaceDirectory).changed;
        assert.include(
          failureOf(yield* Effect.exit(service.prepare(hers.threadId, grace))),
          "Guests",
        );

        // Turning it off removes the line; it is in the audit log, without file names.
        yield* service.disable(projectId, owner).pipe(Effect.orDie);
        assert.equal(yield* revOf(repository, HubRepository.SHARED_LINE_REF), "");
        assert.deepEqual((yield* service.history(projectId, owner).pipe(Effect.orDie)).entries, []);
        const audit = yield* auditOf(hub);
        assert.deepEqual(
          audit.map((row) => row.action),
          [
            "project.files.share",
            "project.files.share",
            "project.files.share.refused",
            "project.files.undo",
            "project.files.disable",
          ],
        );
        for (const row of audit) assert.notInclude(row.detail, "notes.md");
        assert.include(audit[2]!.detail, '"reason":"stale"');
      }).pipe(Effect.scoped),
  );

  it.live("never shares a secret: by its name, or a value of a Secret the Thread received", () =>
    Effect.gen(function* () {
      const { hub, acme, owner, laptop, projectId, repository, service } =
        yield* acmeWithTwoMachines();
      const mine = yield* threadOn(hub, {
        actor: owner,
        machine: laptop,
        threadId: "thread:secrets",
        projectId,
        spaceId: acme,
      });
      yield* write(`${mine.checkout}/.env`, "API_KEY=abc\n");
      yield* write(`${mine.checkout}/.env.example`, "API_KEY=\n");
      const byName = yield* service.prepare(mine.threadId, owner).pipe(Effect.orDie);
      assert.equal(byName.refusal?.reason, "secret-name");
      assert.include(byName.refusal?.message ?? "", ".env");
      assert.include(
        failureOf(
          yield* Effect.exit(
            service.share({ threadId: mine.threadId, prepared: byName.prepared, tip: null }, owner),
          ),
        ),
        ".gitignore",
      );

      // A value the Thread's processes received, in a file with an ordinary name.
      const value = "sk-live-0123456789abcdef";
      yield* hub
        .service(SecretMasker.SecretMasker)
        .remember(mine.threadId, [{ name: "DEPLOY_TOKEN", value, valueId: "value-shared" }]);
      yield* remove(`${mine.checkout}/.env`);
      yield* write(`${mine.checkout}/config.json`, `{ "token": "${value}" }\n`);
      const byValue = yield* service.prepare(mine.threadId, owner).pipe(Effect.orDie);
      assert.equal(byValue.refusal?.reason, "secret-value");
      assert.include(byValue.refusal?.message ?? "", "config.json");
      assert.notInclude(byValue.refusal?.message ?? "", value);

      // Without it, the rest is shared; the example file is no secret.
      yield* remove(`${mine.checkout}/config.json`);
      const clean = yield* service.prepare(mine.threadId, owner).pipe(Effect.orDie);
      assert.isNull(clean.refusal);
      yield* service
        .share({ threadId: mine.threadId, prepared: clean.prepared, tip: null }, owner)
        .pipe(Effect.orDie);
      assert.notEqual(yield* revOf(repository, HubRepository.SHARED_LINE_REF), "");
      const reasons = (yield* auditOf(hub))
        .filter((row) => row.action === "project.files.share.refused")
        .map((row) => JSON.parse(row.detail).reason);
      assert.deepEqual(reasons, ["secret-name", "secret-value"]);
      for (const row of yield* auditOf(hub)) assert.notInclude(row.detail, value);
    }).pipe(Effect.scoped),
  );
  it.live(
    "a Thread pulls the shared files into its workspace, keeping its own; a conflict writes nothing",
    () =>
      Effect.gen(function* () {
        const { hub, acme, owner, grace, laptop, graces, projectId, service } =
          yield* acmeWithTwoMachines();
        const mine = yield* threadOn(hub, {
          actor: owner,
          machine: laptop,
          threadId: "thread:owner",
          projectId,
          spaceId: acme,
        });
        // Grace's machine has its checkout before anything is shared.
        const hers = yield* threadOn(hub, {
          actor: grace,
          machine: graces,
          threadId: "thread:grace",
          projectId,
          spaceId: acme,
        });
        yield* write(`${hers.checkout}/grace.md`, "Grace's own\n");
        assert.include(
          failureOf(yield* Effect.exit(service.pull(hers.threadId, grace))),
          "shares no files",
        );

        yield* write(`${mine.checkout}/notes.md`, "Written on the Laptop\n");
        const prepared = yield* service.prepare(mine.threadId, owner).pipe(Effect.orDie);
        yield* service
          .share({ threadId: mine.threadId, prepared: prepared.prepared, tip: null }, owner)
          .pipe(Effect.orDie);

        // Only the Thread's owner pulls into it.
        failureOf(yield* Effect.exit(service.pull(mine.threadId, grace)));
        const pulled = yield* service.pull(hers.threadId, grace).pipe(Effect.orDie);
        assert.equal(pulled.status, "pulled");
        assert.equal(pulled.changes.added, 1);
        assert.equal(yield* readText(`${hers.checkout}/notes.md`), "Written on the Laptop\n");
        assert.equal(yield* readText(`${hers.checkout}/grace.md`), "Grace's own\n");
        assert.equal(
          (yield* service.pull(hers.threadId, grace).pipe(Effect.orDie)).status,
          "up-to-date",
        );

        // Pulled, she shares on top of the line.
        const fromGrace = yield* service.prepare(hers.threadId, grace).pipe(Effect.orDie);
        assert.isNull(fromGrace.refusal);
        yield* service
          .share(
            { threadId: hers.threadId, prepared: fromGrace.prepared, tip: fromGrace.tip },
            grace,
          )
          .pipe(Effect.orDie);

        // The owner is behind; his pull brings Grace's file and keeps his own change.
        yield* write(`${mine.checkout}/notes.md`, "The owner's change\n");
        assert.equal(
          (yield* service.prepare(mine.threadId, owner).pipe(Effect.orDie)).refusal?.reason,
          "stale",
        );
        const ownerPulled = yield* service.pull(mine.threadId, owner).pipe(Effect.orDie);
        assert.equal(ownerPulled.status, "pulled");
        assert.equal(yield* readText(`${mine.checkout}/grace.md`), "Grace's own\n");
        assert.equal(yield* readText(`${mine.checkout}/notes.md`), "The owner's change\n");
        const again = yield* service.prepare(mine.threadId, owner).pipe(Effect.orDie);
        assert.isNull(again.refusal);
        yield* service
          .share({ threadId: mine.threadId, prepared: again.prepared, tip: again.tip }, owner)
          .pipe(Effect.orDie);

        // Grace changed the same file: the pull names it and writes nothing.
        yield* write(`${hers.checkout}/notes.md`, "Grace's change\n");
        const conflicted = yield* service.pull(hers.threadId, grace).pipe(Effect.orDie);
        assert.equal(conflicted.status, "conflict");
        assert.deepEqual(conflicted.conflicts, ["notes.md"]);
        assert.equal(yield* readText(`${hers.checkout}/notes.md`), "Grace's change\n");

        // Each Thread's timeline says what it shared and pulled.
        assert.deepEqual(yield* sharedItemsOf(hub, hers.threadId), ["pulled", "shared"]);
        assert.deepEqual(yield* sharedItemsOf(hub, mine.threadId), ["shared", "pulled", "shared"]);
      }).pipe(Effect.scoped),
  );

  it.live(
    "a new Thread on a machine with a checkout starts in its own worktree from the shared files",
    () =>
      Effect.gen(function* () {
        const { hub, acme, owner, grace, laptop, graces, projectId, service } =
          yield* acmeWithTwoMachines();
        const deps = {
          registry: hub.service(EnvironmentExecutor.EnvironmentExecutorRegistry),
          repositories: hub.service(HubRepository.HubRepositories),
          vcs: hub.service(VcsProcess.VcsProcess),
        };
        const before = yield* threadOn(hub, {
          actor: grace,
          machine: graces,
          threadId: "thread:grace-before",
          projectId,
          spaceId: acme,
        });
        const first = yield* createThread(hub, {
          actor: grace,
          machine: graces,
          threadId: "thread:grace-unshared",
          projectId,
          spaceId: acme,
        });
        // Nothing shared: the Thread works where it always did.
        assert.isNull(
          yield* SharedFilesStart.startFromShared(deps, { threadId: first, projectId }).pipe(
            Effect.orDie,
          ),
        );

        const mine = yield* threadOn(hub, {
          actor: owner,
          machine: laptop,
          threadId: "thread:owner",
          projectId,
          spaceId: acme,
        });
        yield* write(`${mine.checkout}/notes.md`, "Written on the Laptop\n");
        const prepared = yield* service.prepare(mine.threadId, owner).pipe(Effect.orDie);
        yield* service
          .share({ threadId: mine.threadId, prepared: prepared.prepared, tip: null }, owner)
          .pipe(Effect.orDie);

        const fresh = yield* createThread(hub, {
          actor: grace,
          machine: graces,
          threadId: "thread:grace-new",
          projectId,
          spaceId: acme,
        });
        const worktree = yield* SharedFilesStart.startFromShared(deps, {
          threadId: fresh,
          projectId,
        }).pipe(Effect.orDie);
        assert.isNotNull(worktree);
        assert.notEqual(worktree, before.checkout);
        assert.equal(yield* readText(`${worktree}/notes.md`), "Written on the Laptop\n");
        // The machine's checkout is never touched.
        assert.isFalse(yield* exists(`${before.checkout}/notes.md`));

        // As ThreadLaunchService records it; then it shares on top of the line, no pull first.
        yield* hub
          .service(ThreadManagementService.ThreadManagementService)
          .dispatch({
            type: "thread.metadata.update",
            commandId: CommandId.make("command:grace-new:workspace"),
            threadId: fresh,
            branch: null,
            worktreePath: worktree,
          })
          .pipe(CommandActor.actAs(grace), Effect.orDie);
        yield* write(`${worktree}/grace.md`, "Grace's part\n");
        const fromNew = yield* service.prepare(fresh, grace).pipe(Effect.orDie);
        assert.isNull(fromNew.refusal);
        assert.deepEqual(
          fromNew.changes.paths.map((entry) => entry.path),
          ["grace.md"],
        );
      }).pipe(Effect.scoped),
  );
});
