import * as Schema from "effect/Schema";

import { ProjectId, ThreadId, UserId } from "./baseSchemas.ts";

/**
 * Issue #31, point 3: a Project's shared files, one line in the Hub repository that only the Hub
 * writes. A Thread's owner shares its files there; new Threads of the Project start from it. No
 * GitHub repository is needed. See `.scratch/project-files-across-spaces/design.md`.
 */

/** Why a share was refused; the audit log records the same word. */
export const SharedFilesRefusal = Schema.Literals([
  "stale",
  "secret-name",
  "secret-value",
  "too-large",
  "nothing-to-share",
  "offline",
  "no-project",
  "running",
]);
export type SharedFilesRefusal = typeof SharedFilesRefusal.Type;

export class SharedFilesError extends Schema.TaggedError<SharedFilesError>()("SharedFilesError", {
  message: Schema.String,
  refusal: Schema.optional(SharedFilesRefusal),
}) {}

export const SharedFilesThreadInput = Schema.Struct({ threadId: ThreadId });
export type SharedFilesThreadInput = typeof SharedFilesThreadInput.Type;

export const SharedFilesProjectInput = Schema.Struct({ projectId: ProjectId });
export type SharedFilesProjectInput = typeof SharedFilesProjectInput.Type;

/** How the Thread's files differ from what the Project shares now. */
export const SharedFilesChanges = Schema.Struct({
  added: Schema.Number,
  changed: Schema.Number,
  removed: Schema.Number,
  /** The size of the added and changed files. */
  bytes: Schema.Number,
  /** Up to 200 paths, for the dialog. */
  paths: Schema.Array(Schema.Struct({ path: Schema.String, status: Schema.String })),
});
export type SharedFilesChanges = typeof SharedFilesChanges.Type;

/**
 * A share ready to confirm: the Thread's files as uploaded now, checked. `refusal` says why it
 * cannot be shared; then `share` refuses too.
 */
export const SharedFilesPrepared = Schema.Struct({
  /** The upload to share, which `share` names back. */
  prepared: Schema.String,
  /** The line's commit it was checked against; null when the Project shares nothing yet. */
  tip: Schema.NullOr(Schema.String),
  changes: SharedFilesChanges,
  /** Untracked files the checkpoint left out for their size. */
  skippedFiles: Schema.Array(Schema.String),
  refusal: Schema.NullOr(Schema.Struct({ reason: SharedFilesRefusal, message: Schema.String })),
});
export type SharedFilesPrepared = typeof SharedFilesPrepared.Type;

export const SharedFilesShareInput = Schema.Struct({
  threadId: ThreadId,
  prepared: Schema.String,
  tip: Schema.NullOr(Schema.String),
});
export type SharedFilesShareInput = typeof SharedFilesShareInput.Type;

export const SharedFilesShareResult = Schema.Struct({
  commit: Schema.String,
  changes: SharedFilesChanges,
});
export type SharedFilesShareResult = typeof SharedFilesShareResult.Type;

export const SharedFilesUndoInput = Schema.Struct({
  projectId: ProjectId,
  /** The share to undo: only the line's latest one is. */
  commit: Schema.String,
});
export type SharedFilesUndoInput = typeof SharedFilesUndoInput.Type;

export const SharedFilesEntry = Schema.Struct({
  commit: Schema.String,
  kind: Schema.Literals(["share", "undo"]),
  userId: Schema.NullOr(UserId),
  userName: Schema.NullOr(Schema.String),
  /** The Thread it came from, for a share; only when the viewer sees it. */
  threadId: Schema.NullOr(ThreadId),
  at: Schema.String,
  /** The share an undo reverted. */
  undoes: Schema.NullOr(Schema.String),
});
export type SharedFilesEntry = typeof SharedFilesEntry.Type;

export const SharedFilesHistory = Schema.Struct({
  /** Newest first, at most 50. */
  entries: Schema.Array(SharedFilesEntry),
  /** Whether the viewer may undo the latest entry. */
  canUndoLatest: Schema.Boolean,
  /** Whether the viewer may turn the line off. */
  canDisable: Schema.Boolean,
});
export type SharedFilesHistory = typeof SharedFilesHistory.Type;

/**
 * A pull: the line's files merged into the Thread's workspace (issue #31, point 3b). `conflict`
 * wrote nothing and names the files both sides changed.
 */
export const SharedFilesPullResult = Schema.Struct({
  status: Schema.Literals(["pulled", "up-to-date", "conflict"]),
  /** How the Thread's files changed. */
  changes: SharedFilesChanges,
  /** Up to 200 files both the Thread and the line changed. */
  conflicts: Schema.Array(Schema.String),
});
export type SharedFilesPullResult = typeof SharedFilesPullResult.Type;

/** A single share's limits: the files that change, by count and by size. */
export const SHARED_FILES_MAX_FILES = 20_000;
export const SHARED_FILES_MAX_BYTES = 256 * 1024 * 1024;
