import * as Schema from "effect/Schema";

import { ProjectId } from "./baseSchemas.ts";

/**
 * A Project's memory: notes the Hub keeps for every Thread of the Project, whichever machine,
 * agent or AI account runs it. People edit them in Project settings; an agent adds to them with
 * `t3_project_memory_append`. Each new agent session of the Project starts with them.
 */

/** The notes are sent with a session's first prompt, so they stay small. */
export const PROJECT_MEMORY_MAX_BYTES = 16_000;

/** Why a change was refused. */
export const ProjectMemoryRefusal = Schema.Literals(["stale", "too-large", "secret", "guest"]);
export type ProjectMemoryRefusal = typeof ProjectMemoryRefusal.Type;

export class ProjectMemoryError extends Schema.TaggedError<ProjectMemoryError>()(
  "ProjectMemoryError",
  {
    message: Schema.String,
    refusal: Schema.optional(ProjectMemoryRefusal),
  },
) {}

export const ProjectMemoryInput = Schema.Struct({ projectId: ProjectId });
export type ProjectMemoryInput = typeof ProjectMemoryInput.Type;

export const ProjectMemory = Schema.Struct({
  projectId: ProjectId,
  text: Schema.String,
  /** Counts the changes; 0 for a Project with no notes yet. A save names the one it edited. */
  revision: Schema.Number,
  updatedAt: Schema.NullOr(Schema.String),
  /** Who changed them last, when the viewer may know. */
  updatedByName: Schema.NullOr(Schema.String),
  /** Whether a person saved them or an agent added the last note. */
  updatedVia: Schema.NullOr(Schema.Literals(["user", "agent"])),
  /** Whether the viewer may change them: anyone in the Project's Space but a Guest. */
  canEdit: Schema.Boolean,
});
export type ProjectMemory = typeof ProjectMemory.Type;

export const ProjectMemoryPutInput = Schema.Struct({
  projectId: ProjectId,
  text: Schema.String,
  /** The revision the text was edited from; a newer one refuses the save as `stale`. */
  revision: Schema.Number,
});
export type ProjectMemoryPutInput = typeof ProjectMemoryPutInput.Type;
