import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, it } from "@effect/vitest";
import {
  CheckpointScopeId,
  NodeId,
  ProjectId,
  ProviderThreadId,
  RunId,
  ThreadId,
  type OrchestrationV2CheckpointScope,
  VcsProcessExitError,
  VcsProcessTimeoutError,
  VcsUnsupportedOperationError,
} from "@t3tools/contracts";
import * as DateTime from "effect/DateTime";
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Fiber from "effect/Fiber";
import * as Layer from "effect/Layer";
import * as Ref from "effect/Ref";
import * as TestClock from "effect/testing/TestClock";

import * as CheckpointStore from "../checkpointing/CheckpointStore.ts";
import * as HubRepository from "../checkpointing/HubRepository.ts";
import * as EnvironmentExecutor from "../environment/EnvironmentExecutor.ts";
import * as VcsDriverRegistry from "../vcs/VcsDriverRegistry.ts";
import * as VcsProcess from "../vcs/VcsProcess.ts";
import * as CheckpointService from "./CheckpointService.ts";
import * as IdAllocator from "@t3tools/provider-core/server/IdAllocator";

it.effect(
  "skips unsupported baseline and turn checkpoints without swallowing capture failures",
  () =>
    Effect.gen(function* () {
      const scope: OrchestrationV2CheckpointScope = {
        id: CheckpointScopeId.make("checkpoint-scope:capture-failure"),
        threadId: ThreadId.make("thread:capture-failure"),
        runId: RunId.make("run:capture-failure:1"),
        nodeId: NodeId.make("node:capture-failure:1"),
        parentScopeId: null,
        providerThreadId: ProviderThreadId.make("provider-thread:capture-failure"),
        kind: "root_run",
        ordinalWithinParent: 0,
        advancesAppRunCount: true,
        cwd: "/repo/ignored",
        createdAt: DateTime.makeUnsafe("2026-07-28T00:00:00.000Z"),
      };
      for (const captureError of [
        new VcsProcessTimeoutError({
          operation: "test.capture",
          command: "git",
          cwd: scope.cwd,
          timeoutMs: 30000,
        }),
        new VcsUnsupportedOperationError({
          operation: "test.capture",
          kind: "git",
          detail: "The workspace directory is ignored by its Git repository.",
        }),
      ]) {
        const layerTest = CheckpointService.layer.pipe(
          Layer.provide(
            Layer.mergeAll(
              IdAllocator.layer,
              Layer.mock(CheckpointStore.CheckpointStore)({
                isGitRepository: () => Effect.succeed(true),
                hasCheckpointRef: () => Effect.succeed(false),
                captureCheckpoint: () => Effect.fail(captureError),
              }),
            ),
          ),
          Layer.provideMerge(NodeCrypto.layer),
        );
        yield* Effect.gen(function* () {
          const checkpoints = yield* CheckpointService.CheckpointServiceV2;
          const baseline = yield* Effect.result(
            checkpoints.captureBaseline({ scope, ordinalWithinScope: 0 }),
          );
          const checkpoint = yield* checkpoints.capture({
            scope,
            ordinalWithinScope: 1,
            runId: scope.runId!,
            nodeId: scope.nodeId!,
            appRunOrdinal: 1,
            capturedAt: scope.createdAt,
          });

          assert.deepEqual(
            { baseline: baseline._tag, turn: checkpoint.status, files: checkpoint.files },
            captureError._tag === "VcsUnsupportedOperationError"
              ? { baseline: "Success", turn: "missing", files: [] }
              : { baseline: "Failure", turn: "error", files: [] },
          );
          if (baseline._tag === "Failure") {
            assert.strictEqual(baseline.failure.cause, captureError);
          } else {
            const materialized = yield* checkpoints.materializeBaselineCheckpoint({
              scope,
              ordinalWithinScope: 0,
              nodeId: scope.nodeId,
              capturedAt: scope.createdAt,
            });
            assert.strictEqual(materialized.status, "missing");
          }
        }).pipe(Effect.provide(layerTest));
      }
    }),
);

it.live("restores a checkpoint the workspace lacks from the Hub's repository of the Project", () =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const vcs = yield* VcsProcess.VcsProcess;
    const git = (cwd: string, ...args: ReadonlyArray<string>) =>
      vcs.run({ operation: "CheckpointService.test.git", command: "git", cwd, args });
    const cwd = yield* fs.makeTempDirectoryScoped({ prefix: "t3-checkpoint-machine-" });
    const hub = yield* fs.makeTempDirectoryScoped({ prefix: "t3-checkpoint-hub-" });
    yield* git(cwd, "init", "--initial-branch=main");
    yield* git(cwd, "config", "user.email", "machine@example.com");
    yield* git(cwd, "config", "user.name", "Machine");
    yield* fs.writeFileString(`${cwd}/notes.md`, "committed\n");
    yield* git(cwd, "add", "notes.md");
    yield* git(cwd, "commit", "-m", "Initial commit");
    yield* git(hub, "init", "--bare", "--quiet", hub);

    const projectId = ProjectId.make("project:restore");
    // The Hub machine's side of it: the repository is on this disk.
    const transfers = Layer.succeed(EnvironmentExecutor.HubRepositoryTransfers, {
      push: (input) =>
        HubRepository.pushRefs({ ...input, remote: { url: hub }, refs: input.checkpointRefs }).pipe(
          Effect.provideService(VcsProcess.VcsProcess, vcs),
        ),
      fetch: (input) =>
        HubRepository.fetchMissingRefs({
          ...input,
          remote: { url: hub },
          refs: input.checkpointRefs,
        }).pipe(Effect.provideService(VcsProcess.VcsProcess, vcs)),
      ensureScratch: () => Effect.void,
    });
    const scope: OrchestrationV2CheckpointScope = {
      id: CheckpointScopeId.make("checkpoint-scope:restore"),
      threadId: ThreadId.make("thread:restore"),
      runId: RunId.make("run:restore:1"),
      nodeId: NodeId.make("node:restore:1"),
      parentScopeId: null,
      providerThreadId: ProviderThreadId.make("provider-thread:restore"),
      kind: "root_run",
      ordinalWithinParent: 0,
      advancesAppRunCount: true,
      cwd,
      createdAt: DateTime.makeUnsafe("2026-07-28T00:00:00.000Z"),
    };
    yield* Effect.gen(function* () {
      const checkpoints = yield* CheckpointService.CheckpointServiceV2;
      const hubRepository = yield* EnvironmentExecutor.HubRepositoryTransfers;
      yield* fs.writeFileString(`${cwd}/notes.md`, "the turn's edit\n");
      const checkpoint = yield* checkpoints.capture({
        scope,
        ordinalWithinScope: 1,
        runId: scope.runId,
        nodeId: scope.nodeId,
        appRunOrdinal: 1,
        capturedAt: scope.createdAt,
      });
      assert.equal(checkpoint.uploadedToHub, false);
      yield* hubRepository.push({ cwd, projectId, checkpointRefs: [checkpoint.ref] });
      // This machine never had the ref (it moved here), and its files are something else.
      yield* git(cwd, "update-ref", "-d", checkpoint.ref);
      yield* fs.writeFileString(`${cwd}/notes.md`, "later\n");

      yield* checkpoints.restore({ scope, checkpoint, projectId });
      assert.equal(yield* fs.readFileString(`${cwd}/notes.md`), "the turn's edit\n");
    }).pipe(
      Effect.provide(
        CheckpointService.layer.pipe(
          Layer.provideMerge(transfers),
          Layer.provide(
            Layer.mergeAll(
              IdAllocator.layer,
              CheckpointStore.layer.pipe(
                Layer.provide(VcsDriverRegistry.layer),
                Layer.provide(VcsProcess.layer),
              ),
            ),
          ),
          Layer.provideMerge(NodeCrypto.layer),
        ),
      ),
    );
  }).pipe(
    Effect.scoped,
    Effect.provide(VcsProcess.layer.pipe(Layer.provideMerge(NodeServices.layer))),
  ),
);

it.live("records what a checkpoint left out and keeps it out of the turn's files", () =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const vcs = yield* VcsProcess.VcsProcess;
    const git = (cwd: string, ...args: ReadonlyArray<string>) =>
      vcs.run({ operation: "CheckpointService.test.git", command: "git", cwd, args });
    const cwd = yield* fs.makeTempDirectoryScoped({ prefix: "t3-checkpoint-skipped-" });
    yield* git(cwd, "init", "--initial-branch=main");
    yield* git(cwd, "config", "user.email", "machine@example.com");
    yield* git(cwd, "config", "user.name", "Machine");
    yield* fs.writeFileString(`${cwd}/notes.md`, "committed\n");
    yield* git(cwd, "add", "notes.md");
    yield* git(cwd, "commit", "-m", "Initial commit");
    yield* fs.writeFileString(`${cwd}/clip.mp4`, "small for now");
    const scope: OrchestrationV2CheckpointScope = {
      id: CheckpointScopeId.make("checkpoint-scope:skipped"),
      threadId: ThreadId.make("thread:skipped"),
      runId: RunId.make("run:skipped:1"),
      nodeId: NodeId.make("node:skipped:1"),
      parentScopeId: null,
      providerThreadId: ProviderThreadId.make("provider-thread:skipped"),
      kind: "root_run",
      ordinalWithinParent: 0,
      advancesAppRunCount: true,
      cwd,
      createdAt: DateTime.makeUnsafe("2026-11-18T00:00:00.000Z"),
    };
    yield* Effect.gen(function* () {
      const checkpoints = yield* CheckpointService.CheckpointServiceV2;
      yield* checkpoints.captureBaseline({ scope, ordinalWithinScope: 0 });
      yield* fs.writeFileString(`${cwd}/notes.md`, "the turn's edit\n");
      yield* fs.truncate(`${cwd}/clip.mp4`, 51 * 1024 * 1024);
      yield* fs.makeDirectory(`${cwd}/node_modules/pkg`, { recursive: true });
      yield* fs.writeFileString(`${cwd}/node_modules/pkg/index.js`, "x\n");
      const checkpoint = yield* checkpoints.capture({
        scope,
        ordinalWithinScope: 1,
        runId: scope.runId,
        nodeId: scope.nodeId,
        appRunOrdinal: 1,
        capturedAt: scope.createdAt,
      });
      assert.deepEqual(
        checkpoint.files.map((file) => file.path),
        ["notes.md"],
      );
      assert.deepEqual(checkpoint.skipped, {
        maxFileBytes: 50 * 1024 * 1024,
        files: [{ path: "clip.mp4", sizeBytes: 51 * 1024 * 1024 }],
        fileCount: 1,
        folders: ["node_modules/"],
        folderCount: 1,
      });
    }).pipe(
      Effect.provide(
        CheckpointService.layer.pipe(
          Layer.provide(
            Layer.mergeAll(
              IdAllocator.layer,
              CheckpointStore.layer.pipe(
                Layer.provide(VcsDriverRegistry.layer),
                Layer.provide(VcsProcess.layer),
              ),
            ),
          ),
          Layer.provideMerge(NodeCrypto.layer),
        ),
      ),
    );
  }).pipe(
    Effect.scoped,
    Effect.provide(VcsProcess.layer.pipe(Layer.provideMerge(NodeServices.layer))),
  ),
);

it.effect(
  "bounds a slow baseline snapshot but waits for an in-flight capture of the same ref",
  () =>
    Effect.gen(function* () {
      const scope: OrchestrationV2CheckpointScope = {
        id: CheckpointScopeId.make("checkpoint-scope:slow-baseline"),
        threadId: ThreadId.make("thread:slow-baseline"),
        runId: RunId.make("run:slow-baseline:1"),
        nodeId: NodeId.make("node:slow-baseline:1"),
        parentScopeId: null,
        providerThreadId: ProviderThreadId.make("provider-thread:slow-baseline"),
        kind: "root_run",
        ordinalWithinParent: 0,
        advancesAppRunCount: true,
        cwd: "/repo/slow",
        createdAt: DateTime.makeUnsafe("2026-07-28T00:00:00.000Z"),
      };
      const refs = yield* Ref.make<ReadonlySet<string>>(new Set());
      const snapshots = yield* Ref.make(0);
      const firstSnapshotStarted = yield* Deferred.make<void>();
      const layerTest = CheckpointService.layer.pipe(
        Layer.provide(
          Layer.mergeAll(
            IdAllocator.layer,
            Layer.mock(CheckpointStore.CheckpointStore)({
              isGitRepository: () => Effect.succeed(true),
              hasCheckpointRef: ({ checkpointRef }) =>
                Ref.get(refs).pipe(Effect.map((current) => current.has(checkpointRef))),
              captureCheckpoint: ({ checkpointRef }) =>
                Effect.gen(function* () {
                  yield* Ref.update(snapshots, (count) => count + 1);
                  yield* Deferred.succeed(firstSnapshotStarted, undefined);
                  yield* Effect.sleep("10 seconds");
                  yield* Ref.update(refs, (current) => new Set([...current, checkpointRef]));
                  return undefined;
                }),
            }),
          ),
        ),
        Layer.provideMerge(NodeCrypto.layer),
      );

      yield* Effect.gen(function* () {
        const checkpoints = yield* CheckpointService.CheckpointServiceV2;
        // A stopped run's post-turn capture writes the next run's baseline ref while holding the lock.
        const postTurn = yield* checkpoints
          .capture({
            scope,
            ordinalWithinScope: 1,
            runId: scope.runId!,
            nodeId: scope.nodeId!,
            appRunOrdinal: 1,
            capturedAt: scope.createdAt,
          })
          .pipe(Effect.forkChild);
        yield* Deferred.await(firstSnapshotStarted);
        const waitingBaseline = yield* checkpoints
          .captureBaseline({ scope, ordinalWithinScope: 1 })
          .pipe(Effect.result, Effect.forkChild);
        yield* TestClock.adjust("10 seconds");
        assert.strictEqual((yield* Fiber.join(postTurn)).status, "ready");
        assert.strictEqual((yield* Fiber.join(waitingBaseline))._tag, "Success");

        const slowBaseline = yield* checkpoints
          .captureBaseline({ scope, ordinalWithinScope: 2 })
          .pipe(Effect.result, Effect.forkChild);
        yield* TestClock.adjust("5 seconds");
        assert.strictEqual((yield* Fiber.join(slowBaseline))._tag, "Failure");
        assert.strictEqual(yield* Ref.get(snapshots), 2);
        assert.strictEqual((yield* Ref.get(refs)).size, 1);
      }).pipe(Effect.provide(layerTest));
    }),
);

it.effect("records a repository probe failure as an error checkpoint, not a missing one", () =>
  Effect.gen(function* () {
    const scope: OrchestrationV2CheckpointScope = {
      id: CheckpointScopeId.make("checkpoint-scope:probe-failure"),
      threadId: ThreadId.make("thread:probe-failure"),
      runId: RunId.make("run:probe-failure:1"),
      nodeId: NodeId.make("node:probe-failure:1"),
      parentScopeId: null,
      providerThreadId: ProviderThreadId.make("provider-thread:probe-failure"),
      kind: "root_run",
      ordinalWithinParent: 0,
      advancesAppRunCount: true,
      cwd: "/repo/bad-config",
      createdAt: DateTime.makeUnsafe("2026-07-28T00:00:00.000Z"),
    };
    const layerTest = CheckpointService.layer.pipe(
      Layer.provide(
        Layer.mergeAll(
          IdAllocator.layer,
          Layer.mock(CheckpointStore.CheckpointStore)({
            isGitRepository: () =>
              Effect.fail(
                new VcsProcessExitError({
                  operation: "GitVcsDriver.detectRepository",
                  command: "git",
                  cwd: scope.cwd,
                  exitCode: 128,
                  detail: "fatal: bad config line 1 in file .git/config",
                }),
              ),
          }),
        ),
      ),
      Layer.provideMerge(NodeCrypto.layer),
    );

    const statuses = yield* Effect.gen(function* () {
      const checkpoints = yield* CheckpointService.CheckpointServiceV2;
      const baseline = yield* checkpoints.materializeBaselineCheckpoint({
        scope,
        ordinalWithinScope: 0,
        nodeId: scope.nodeId,
        capturedAt: scope.createdAt,
      });
      const turn = yield* checkpoints.capture({
        scope,
        ordinalWithinScope: 1,
        runId: scope.runId!,
        nodeId: scope.nodeId!,
        appRunOrdinal: 1,
        capturedAt: scope.createdAt,
      });
      return { baseline: baseline.status, turn: turn.status };
    }).pipe(Effect.provide(layerTest));

    assert.deepEqual(statuses, { baseline: "error", turn: "error" });
  }),
);
