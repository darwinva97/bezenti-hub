import { assert, it } from "@effect/vitest";
import { ProjectId, SpaceId, UserId } from "@t3tools/contracts";
import * as Effect from "effect/Effect";

import { type ProjectCloneHookDeps, projectCloneHooks } from "./projectCloneHooks.ts";
import { ProjectConflictError } from "./ProjectService.ts";

/** What `ProjectService.create` was asked for. */
const recording = () => {
  const created: Array<Record<string, unknown>> = [];
  const deps = {
    projectService: {
      create: (input: Record<string, unknown>) =>
        Effect.sync(() => {
          created.push(input);
          return {} as never;
        }),
    },
    refreshGitStatus: () => Effect.void,
    verifyDestination: () => Effect.void,
  } as unknown as ProjectCloneHookDeps;
  return { created, deps };
};

const project = {
  projectId: ProjectId.make("cloned-1"),
  title: "widgets",
  workspaceRoot: "/hub/projects/widgets",
  createdAt: "2026-11-25T00:00:00.000Z",
};

it.effect(
  "makes a cloned Project for the session's User, or (Makita ticket 21) in the named Space for the named User",
  () =>
    Effect.gen(function* () {
      const session = recording();
      yield* projectCloneHooks(session.deps).createProject(project);
      assert.equal(session.created.length, 1);
      assert.notProperty(session.created[0], "spaceId");
      assert.notProperty(session.created[0], "actorUserId");
      assert.include(session.created[0], {
        projectId: project.projectId,
        workspaceRoot: project.workspaceRoot,
        createWorkspaceRootIfMissing: true,
      });

      const makita = recording();
      yield* projectCloneHooks(makita.deps, {
        spaceId: SpaceId.make("org-acme"),
        actorUserId: UserId.make("grace"),
      }).createProject(project);
      assert.include(makita.created[0], { spaceId: "org-acme", actorUserId: "grace" });
    }),
);

it.effect(
  "reports a folder another Project holds only to a clone that names no Space, so a clone never fills another Space's Project",
  () =>
    Effect.gen(function* () {
      const deps = {
        ...recording().deps,
        projectService: {
          create: () =>
            Effect.fail(
              new ProjectConflictError({
                projectId: project.projectId,
                workspaceRoot: project.workspaceRoot,
                conflictingProjectId: ProjectId.make("held-1"),
              }),
            ),
        },
      } as unknown as ProjectCloneHookDeps;
      const session = yield* projectCloneHooks(deps).createProject(project).pipe(Effect.flip);
      assert.equal(session._tag, "ProjectConflictError");
      const named = yield* projectCloneHooks(deps, {
        spaceId: SpaceId.make("org-acme"),
        actorUserId: UserId.make("grace"),
      })
        .createProject(project)
        .pipe(Effect.flip);
      assert.equal(named._tag, "OrchestrationDispatchCommandError");
    }),
);

it.effect("settles a cloned Project on the subdirectory asked for and refreshes its status", () =>
  Effect.gen(function* () {
    const finished: Array<unknown> = [];
    const refreshed: string[] = [];
    const deps = {
      ...recording().deps,
      projectService: {
        finishClone: (clone: { readonly workspaceRoot: string }) =>
          Effect.sync(() => {
            finished.push(clone);
            return { workspaceRoot: `${clone.workspaceRoot}/app` };
          }),
      },
      refreshGitStatus: (cwd: string) => Effect.sync(() => void refreshed.push(cwd)),
    } as unknown as ProjectCloneHookDeps;
    const clone = {
      projectId: project.projectId,
      workspaceRoot: project.workspaceRoot,
      subdirectory: "app",
    };
    yield* projectCloneHooks(deps).onCloned(clone);
    assert.deepEqual(finished, [clone]);
    assert.deepEqual(refreshed, ["/hub/projects/widgets/app"]);
  }),
);
