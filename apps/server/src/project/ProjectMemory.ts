/**
 * A Project's memory: notes the Hub keeps per Project. People edit them in Project settings, an
 * agent adds to them through `t3_project_memory_append`, and ProviderTurnStartService puts them
 * in front of the first prompt of each new agent session, so they do not depend on the machine,
 * the agent or the AI account a Thread runs with.
 */
import {
  PROJECT_MEMORY_MAX_BYTES,
  type ProjectId,
  type ProjectMemory as ProjectMemoryView,
  ProjectMemoryError,
  type ProjectMemoryRefusal,
  type UserId,
} from "@t3tools/contracts";

import * as Context from "effect/Context";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import * as SqlClient from "effect/sql/SqlClient";

import * as AuditLog from "../audit/AuditLog.ts";
import * as SpaceDirectory from "../spaces/SpaceDirectory.ts";
import * as SpaceVisibility from "../spaces/SpaceVisibility.ts";

/** Values that are credentials by their shape; the notes reach every agent of the Project. */
const CREDENTIAL_SHAPES: ReadonlyArray<RegExp> = [
  /-----BEGIN [A-Z ]*PRIVATE KEY-----/u,
  /\bgh[pousr]_[A-Za-z0-9]{30,}/u,
  /\bgithub_pat_[A-Za-z0-9_]{30,}/u,
  /\bglpat-[A-Za-z0-9_-]{20,}/u,
  /\bsk-[A-Za-z0-9_-]{24,}/u,
  /\bxox[abprs]-[A-Za-z0-9-]{20,}/u,
  /\bAKIA[0-9A-Z]{16}\b/u,
  /\beyJ[A-Za-z0-9_-]{20,}\.eyJ[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{10,}/u,
];

export const holdsCredential = (text: string) =>
  CREDENTIAL_SHAPES.some((shape) => shape.test(text));

const byteLength = (text: string) => new TextEncoder().encode(text).length;

/** What an agent session reads before its first prompt; empty when the Project keeps no notes. */
export const deliveryBlock = (text: string) =>
  text.trim() === ""
    ? ""
    : `<project_memory>\nNotes this Project keeps for every Thread and agent. Follow them unless the user says otherwise. A durable rule or fact the user states, or a review reveals, is added with \`t3_project_memory_append\`; never a secret.\n\n${text.trim()}\n</project_memory>`;

const fail = (message: string, refusal?: ProjectMemoryRefusal) =>
  new ProjectMemoryError({ message, ...(refusal === undefined ? {} : { refusal }) });

const isProjectMemoryError = Schema.is(ProjectMemoryError);

const asProjectMemoryError = (error: unknown): ProjectMemoryError => {
  if (isProjectMemoryError(error)) return error;
  const message =
    typeof error === "object" && error !== null && "message" in error
      ? String((error as { readonly message: unknown }).message)
      : String(error);
  return fail(message);
};

interface Row {
  readonly body: string;
  readonly revision: number;
  readonly updatedAt: string;
  readonly updatedByName: string | null;
  readonly updatedVia: string;
}

export class ProjectMemory extends Context.Service<
  ProjectMemory,
  {
    readonly get: (
      projectId: ProjectId,
      viewer: UserId,
    ) => Effect.Effect<ProjectMemoryView, ProjectMemoryError>;
    /** Replaces the notes, if nobody changed them since `revision`. */
    readonly put: (
      input: { readonly projectId: ProjectId; readonly text: string; readonly revision: number },
      actor: UserId,
    ) => Effect.Effect<ProjectMemoryView, ProjectMemoryError>;
    /** Adds one note at the end, for the agent of a Thread that `actor` owns. */
    readonly append: (
      input: { readonly projectId: ProjectId; readonly note: string },
      actor: UserId,
    ) => Effect.Effect<ProjectMemoryView, ProjectMemoryError>;
    /** The block a new agent session of the Project starts with; empty with no notes. */
    readonly deliveryFor: (projectId: ProjectId) => Effect.Effect<string>;
  }
>()("t3/project/ProjectMemory") {}

export const make = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  const spaces = yield* SpaceDirectory.SpaceDirectory;
  const visibility = yield* SpaceVisibility.SpaceVisibility;
  const audit = yield* Effect.serviceOption(AuditLog.AuditLog);

  const read = (projectId: ProjectId) =>
    sql<Row>`
      SELECT m.body AS "body", m.revision AS "revision", m.updated_at AS "updatedAt",
        m.updated_via AS "updatedVia",
        (SELECT display_name FROM users WHERE user_id = m.updated_by_user_id) AS "updatedByName"
      FROM project_memory m
      WHERE m.project_id = ${projectId}
    `.pipe(Effect.map((rows) => rows[0]));

  /** Whoever sees the Project reads its notes; a hidden Project answers like a missing one. */
  const authorizeView = Effect.fn("ProjectMemory.authorizeView")(function* (
    projectId: ProjectId,
    viewer: UserId,
  ) {
    const seen = yield* visibility.visibleProjectIds(yield* visibility.of(viewer), [projectId]);
    if (!seen.has(projectId)) return yield* fail("Project not found.");
  });

  /** Anyone in the Project's Space changes its notes, except a Guest. */
  const mayEdit = Effect.fn("ProjectMemory.mayEdit")(function* (
    projectId: ProjectId,
    actor: UserId,
  ) {
    const space = yield* spaces.spaceOf({ kind: "project", id: projectId });
    if (Option.isNone(space)) return true;
    const principal = yield* spaces.principalOf(actor);
    return principal.roles.get(space.value.id) !== "guest";
  });

  const view = (
    projectId: ProjectId,
    row: Row | undefined,
    canEdit: boolean,
  ): ProjectMemoryView => ({
    projectId,
    text: row?.body ?? "",
    revision: row?.revision ?? 0,
    updatedAt: row?.updatedAt ?? null,
    updatedByName: row?.updatedByName ?? null,
    updatedVia: row === undefined ? null : row.updatedVia === "agent" ? "agent" : "user",
    canEdit,
  });

  const record = (
    actor: UserId,
    action: "project.memory.update" | "project.memory.append",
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
              Effect.logWarning("A project memory change was not audited", { action, cause }),
            ),
          ),
    });

  const checkText = Effect.fn("ProjectMemory.checkText")(function* (text: string) {
    if (byteLength(text) > PROJECT_MEMORY_MAX_BYTES) {
      return yield* fail(
        `A Project's memory holds at most ${PROJECT_MEMORY_MAX_BYTES.toLocaleString("en")} bytes. Shorten it, then save again.`,
        "too-large",
      );
    }
    if (holdsCredential(text)) {
      return yield* fail(
        "This looks like it holds a credential. Every agent of the Project reads these notes: put the value in a Vault and name it here instead.",
        "secret",
      );
    }
  });

  /** Writes `text` as the revision after `revision`; false when someone changed it meanwhile. */
  const write = Effect.fn("ProjectMemory.write")(function* (input: {
    readonly projectId: ProjectId;
    readonly text: string;
    readonly revision: number;
    readonly actor: UserId;
    readonly via: "user" | "agent";
  }) {
    const at = DateTime.formatIso(yield* DateTime.now);
    if (input.revision === 0) {
      const inserted = yield* sql<{ readonly revision: number }>`
        INSERT INTO project_memory
          (project_id, body, revision, updated_at, updated_by_user_id, updated_via)
        VALUES (${input.projectId}, ${input.text}, 1, ${at}, ${input.actor}, ${input.via})
        ON CONFLICT (project_id) DO NOTHING
        RETURNING revision AS "revision"
      `;
      return inserted.length > 0;
    }
    const updated = yield* sql<{ readonly revision: number }>`
      UPDATE project_memory
      SET body = ${input.text}, revision = revision + 1, updated_at = ${at},
        updated_by_user_id = ${input.actor}, updated_via = ${input.via}
      WHERE project_id = ${input.projectId} AND revision = ${input.revision}
      RETURNING revision AS "revision"
    `;
    return updated.length > 0;
  });

  const get = Effect.fn("ProjectMemory.get")(function* (projectId: ProjectId, viewer: UserId) {
    yield* authorizeView(projectId, viewer);
    return view(projectId, yield* read(projectId), yield* mayEdit(projectId, viewer));
  }, Effect.mapError(asProjectMemoryError));

  const authorizeEdit = Effect.fn("ProjectMemory.authorizeEdit")(function* (
    projectId: ProjectId,
    actor: UserId,
  ) {
    yield* authorizeView(projectId, actor);
    if (!(yield* mayEdit(projectId, actor))) {
      return yield* fail("Guests read a Project's memory but do not change it.", "guest");
    }
  });

  const put = Effect.fn("ProjectMemory.put")(function* (
    input: { readonly projectId: ProjectId; readonly text: string; readonly revision: number },
    actor: UserId,
  ) {
    yield* authorizeEdit(input.projectId, actor);
    const text = input.text.replace(/\r\n/gu, "\n").trim();
    yield* checkText(text);
    const written = yield* write({ ...input, text, actor, via: "user" });
    if (!written) {
      return yield* fail(
        "Someone changed these notes since you opened them. Reload, then make your change again.",
        "stale",
      );
    }
    yield* record(actor, "project.memory.update", input.projectId, {
      bytes: byteLength(text),
      revision: input.revision + 1,
    });
    return view(input.projectId, yield* read(input.projectId), true);
  }, Effect.mapError(asProjectMemoryError));

  const append = Effect.fn("ProjectMemory.append")(function* (
    input: { readonly projectId: ProjectId; readonly note: string },
    actor: UserId,
  ) {
    yield* authorizeEdit(input.projectId, actor);
    const note = input.note.replace(/\r\n/gu, "\n").trim();
    if (note === "") return yield* fail("The note is empty.");
    // Two agents may add at once: read, add, and try again when the other one won.
    for (let attempt = 0; attempt < 5; attempt++) {
      const row = yield* read(input.projectId);
      const before = row?.body ?? "";
      const text = before === "" ? `- ${note}` : `${before}\n- ${note}`;
      if (byteLength(text) > PROJECT_MEMORY_MAX_BYTES) {
        return yield* fail(
          `The Project's memory is full (${PROJECT_MEMORY_MAX_BYTES.toLocaleString("en")} bytes). Ask the user to shorten it in Project settings; do not drop the note silently.`,
          "too-large",
        );
      }
      yield* checkText(text);
      const written = yield* write({
        projectId: input.projectId,
        text,
        revision: row?.revision ?? 0,
        actor,
        via: "agent",
      });
      if (written) {
        yield* record(actor, "project.memory.append", input.projectId, {
          bytes: byteLength(note),
          revision: (row?.revision ?? 0) + 1,
        });
        return view(input.projectId, yield* read(input.projectId), true);
      }
    }
    return yield* fail("The notes kept changing. Try again.", "stale");
  }, Effect.mapError(asProjectMemoryError));

  const deliveryFor = (projectId: ProjectId) =>
    read(projectId).pipe(
      Effect.map((row) => deliveryBlock(row?.body ?? "")),
      Effect.catch((cause) =>
        Effect.logWarning("A Project's memory could not be read for a session", {
          projectId,
          cause,
        }).pipe(Effect.as("")),
      ),
    );

  return ProjectMemory.of({ get, put, append, deliveryFor });
});

export const layer = Layer.effect(ProjectMemory, make);
