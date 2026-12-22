import {
  CommandId,
  OrchestrationDispatchCommandError,
  type SourceControlRepositoryError,
  type SpaceId,
  type UserId,
} from "@t3tools/contracts";
import * as Effect from "effect/Effect";

import type { ProjectCloneHooks } from "./ProjectCloneTracker.ts";
import type * as ProjectService from "./ProjectService.ts";

export interface ProjectCloneHookDeps {
  readonly projectService: ProjectService.ProjectService["Service"];
  readonly refreshGitStatus: (cwd: string) => Effect.Effect<void>;
  readonly verifyDestination: (
    destinationPath: string,
  ) => Effect.Effect<void, SourceControlRepositoryError>;
}

/**
 * What a clone into a new Project runs (WS `projectClone.start`; Makita ticket 21 too): the
 * Project made before git writes, then settled on its folder. With `target`, it is made in that
 * Space for that User, as ProjectService and the Space's rules decide; a folder another Project
 * holds then fails the clone instead of filling that Project, which may be another Space's.
 */
export const projectCloneHooks = (
  deps: ProjectCloneHookDeps,
  target?: { readonly spaceId: SpaceId; readonly actorUserId: UserId },
): ProjectCloneHooks => ({
  createProject: (project) =>
    deps.projectService
      .create({
        commandId: CommandId.make(`project-clone-create:${project.projectId}`),
        projectId: project.projectId,
        title: project.title,
        workspaceRoot: project.workspaceRoot,
        createWorkspaceRootIfMissing: true,
        ...(target === undefined
          ? {}
          : { spaceId: target.spaceId, actorUserId: target.actorUserId }),
      })
      .pipe(
        Effect.asVoid,
        Effect.mapError((cause) =>
          cause._tag === "ProjectConflictError" && target === undefined
            ? cause
            : new OrchestrationDispatchCommandError({
                message: "Failed to create clone project.",
                cause,
              }),
        ),
      ),
  onCloned: (clone) =>
    deps.projectService.finishClone(clone).pipe(
      Effect.flatMap((project) => deps.refreshGitStatus(project.workspaceRoot)),
      Effect.ignoreCause({ log: true }),
    ),
  verifyDestination: deps.verifyDestination,
});
