/**
 * Issue #31, point 3b (decision 4): a new Thread in a Project with shared files starts in its own
 * worktree made from the line's tip, on whatever machine it runs. The machine's checkout is never
 * touched. See `.scratch/project-files-across-spaces/design.md`.
 */
import { CheckpointRef, type ProjectId, type ThreadId } from "@t3tools/contracts";
import * as Effect from "effect/Effect";

import type * as EnvironmentExecutor from "../environment/EnvironmentExecutor.ts";
import type * as VcsProcess from "../vcs/VcsProcess.ts";
import * as HubRepository from "./HubRepository.ts";

/** Who the Hub's own commits on a shared line are by. */
export const HUB_IDENTITY = {
  GIT_AUTHOR_NAME: "T3 Hub",
  GIT_AUTHOR_EMAIL: "",
  GIT_COMMITTER_NAME: "T3 Hub",
  GIT_COMMITTER_EMAIL: "",
};

/** The Thread's ref of a commit that holds the line's files, with the line's tip as parent. */
export const startRefOf = (threadId: ThreadId) =>
  CheckpointRef.make(`${HubRepository.threadRefPrefixes(threadId)[0]}shared-start`);

/**
 * Makes the Thread's worktree from the shared files, on the machine it runs on, and records the
 * tip it started from as its base. Null when the Project shares nothing.
 */
export const startFromShared = Effect.fn("SharedFiles.startFromShared")(function* (
  deps: {
    readonly registry: EnvironmentExecutor.EnvironmentExecutorRegistry["Service"];
    readonly repositories: HubRepository.HubRepositories["Service"];
    readonly vcs: VcsProcess.VcsProcess["Service"];
  },
  input: { readonly threadId: ThreadId; readonly projectId: ProjectId },
) {
  const operation = "SharedFiles.startFromShared";
  const repository = yield* deps.repositories.ensure({ projectId: input.projectId });
  const git = (args: ReadonlyArray<string>) =>
    HubRepository.gitIn(deps.vcs, {
      operation,
      cwd: deps.repositories.root,
      args: ["--git-dir", repository, ...args],
      env: HUB_IDENTITY,
    }).pipe(Effect.map((output) => output.stdout.trim()));
  const tip = yield* HubRepository.gitRead(deps.vcs, {
    operation,
    cwd: deps.repositories.root,
    args: [
      "--git-dir",
      repository,
      "rev-parse",
      "--verify",
      "--quiet",
      `${HubRepository.SHARED_LINE_REF}^{commit}`,
    ],
  });
  if (tip === null) return null;
  // On the tip, with its files: the worktree starts at the tip and the checkpoint changes nothing.
  const start = yield* git([
    "commit-tree",
    `${tip}^{tree}`,
    "-p",
    tip,
    "-m",
    "Started from shared files",
  ]);
  const ref = startRefOf(input.threadId);
  yield* git(["update-ref", ref, start]);
  yield* git(["update-ref", HubRepository.sharedBaseRef(input.threadId), tip]);
  const executor = yield* deps.registry.forThread(input.threadId);
  const { checkout } = yield* executor.workspace.move.fetch({
    projectId: input.projectId,
    refs: [ref],
  });
  const prepared = yield* executor.workspace.move.prepare({
    checkout,
    projectId: input.projectId,
    threadId: input.threadId,
    ref,
    branch: null,
    knownWorktree: null,
    setAsidePrefix: `${HubRepository.threadRefPrefixes(input.threadId)[1]}shared-start/`,
    // The launch runs the Project's setup script in the worktree, as for any new worktree.
    setupScript: null,
  });
  return prepared.cwd;
});
