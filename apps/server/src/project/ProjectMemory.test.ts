/**
 * A Project's memory: whoever sees the Project reads it, anyone in its Space but a Guest changes
 * it, an agent's note is added at the end, and a new agent session gets it as one block.
 */
import { PROJECT_MEMORY_MAX_BYTES, ProjectId, SpaceId, UserId } from "@t3tools/contracts";
import { assert, it } from "@effect/vitest";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";

import {
  addMember,
  bootstrapOwner,
  joinOrganization,
  makeAuthenticator,
  serveAuthHttp,
} from "../auth/UserAuth.testkit.ts";
import * as SpaceDirectory from "../spaces/SpaceDirectory.ts";
import * as ProjectMemory from "./ProjectMemory.ts";

const hub = Effect.gen(function* () {
  const server = yield* serveAuthHttp;
  const { created } = yield* bootstrapOwner(server, yield* makeAuthenticator());
  const made = yield* server.request("/api/spaces/organizations", {
    body: { name: "Acme" },
    cookie: created.cookie ?? "",
  });
  const acmeId = SpaceId.make(made.body.id as string);
  const person = Effect.fn(function* (id: string, role?: "member" | "guest") {
    yield* addMember(server, { id, displayName: id });
    if (role !== undefined) yield* joinOrganization(server, acmeId, id, role);
    return UserId.make(id);
  });
  const member = yield* person("grace", "member");
  const guest = yield* person("hedy", "guest");
  const outsider = yield* person("linus");
  yield* Context.get(server.services, SpaceDirectory.SpaceDirectory).membershipsChanged([
    member,
    guest,
    outsider,
  ]);
  const projectId = ProjectId.make("project-acme");
  const at = "2026-12-01T00:00:00.000Z";
  yield* server.sql`
    INSERT INTO projection_projects (project_id, title, workspace_root, scripts_json, created_at,
      updated_at, space_id, owner_user_id)
    VALUES (${projectId}, 'Acme app', '/work/acme', '[]', ${at}, ${at}, ${acmeId}, ${member})
  `;
  const memory = yield* ProjectMemory.make.pipe(Effect.provide(server.services));
  const audited = server.sql<{ readonly action: string; readonly detail: string }>`
    SELECT action, detail_json AS detail FROM audit_log
    WHERE action LIKE 'project.memory.%' ORDER BY rowid
  `;
  return { server, memory, projectId, member, guest, outsider, audited };
});

const refusalOf = <A, R>(effect: Effect.Effect<A, { readonly refusal?: string | undefined }, R>) =>
  Effect.map(Effect.flip(effect), (error) => error.refusal);

it.effect("a member saves the notes; an outsider finds no Project and a Guest only reads", () =>
  Effect.gen(function* () {
    const h = yield* hub;
    const empty = yield* h.memory.get(h.projectId, h.member);
    assert.deepEqual([empty.text, empty.revision, empty.canEdit], ["", 0, true]);

    const saved = yield* h.memory.put(
      { projectId: h.projectId, text: "- Controllers hold no logic.\r\n", revision: 0 },
      h.member,
    );
    assert.deepEqual(
      [saved.text, saved.revision, saved.updatedVia],
      ["- Controllers hold no logic.", 1, "user"],
    );
    assert.strictEqual(saved.updatedByName, "grace");

    const asGuest = yield* h.memory.get(h.projectId, h.guest);
    assert.deepEqual([asGuest.text, asGuest.canEdit], ["- Controllers hold no logic.", false]);
    assert.strictEqual(
      yield* refusalOf(
        h.memory.put({ projectId: h.projectId, text: "mine", revision: 1 }, h.guest),
      ),
      "guest",
    );
    const hidden = yield* Effect.flip(h.memory.get(h.projectId, h.outsider));
    assert.strictEqual(hidden.message, "Project not found.");
    assert.deepEqual(
      (yield* h.audited).map((row) => row.action),
      ["project.memory.update"],
    );
  }),
);

it.effect("a save from an older revision is refused, and nothing is overwritten", () =>
  Effect.gen(function* () {
    const h = yield* hub;
    yield* h.memory.put({ projectId: h.projectId, text: "first", revision: 0 }, h.member);
    yield* h.memory.put({ projectId: h.projectId, text: "second", revision: 1 }, h.member);
    assert.strictEqual(
      yield* refusalOf(
        h.memory.put({ projectId: h.projectId, text: "late", revision: 1 }, h.member),
      ),
      "stale",
    );
    assert.strictEqual(
      yield* refusalOf(
        h.memory.put({ projectId: h.projectId, text: "again", revision: 0 }, h.member),
      ),
      "stale",
    );
    assert.strictEqual((yield* h.memory.get(h.projectId, h.member)).text, "second");
  }),
);

it.effect("an agent's note is added at the end, and a new session reads the block", () =>
  Effect.gen(function* () {
    const h = yield* hub;
    assert.strictEqual(yield* h.memory.deliveryFor(h.projectId), "");
    yield* h.memory.append(
      { projectId: h.projectId, note: "No reply on GitHub unasked." },
      h.member,
    );
    const after = yield* h.memory.append(
      { projectId: h.projectId, note: " Run the full gate before a push. " },
      h.member,
    );
    assert.strictEqual(
      after.text,
      "- No reply on GitHub unasked.\n- Run the full gate before a push.",
    );
    assert.deepEqual([after.revision, after.updatedVia], [2, "agent"]);
    const block = yield* h.memory.deliveryFor(h.projectId);
    assert.isTrue(block.startsWith("<project_memory>\n"));
    assert.isTrue(block.includes("- Run the full gate before a push.\n</project_memory>"));
    assert.strictEqual(
      yield* refusalOf(h.memory.append({ projectId: h.projectId, note: "x" }, h.guest)),
      "guest",
    );
    const audited = yield* h.audited;
    assert.deepEqual(
      audited.map((row) => row.action),
      ["project.memory.append", "project.memory.append"],
    );
    // The audit log keeps sizes, never the note.
    assert.isFalse(audited.some((row) => row.detail.includes("GitHub")));
  }),
);

it.effect("a credential and an oversized text are refused", () =>
  Effect.gen(function* () {
    const h = yield* hub;
    const token = `ghp_${"a1B2".repeat(10)}`;
    assert.strictEqual(
      yield* refusalOf(
        h.memory.put({ projectId: h.projectId, text: `token: ${token}`, revision: 0 }, h.member),
      ),
      "secret",
    );
    assert.strictEqual(
      yield* refusalOf(h.memory.append({ projectId: h.projectId, note: token }, h.member)),
      "secret",
    );
    assert.strictEqual(
      yield* refusalOf(
        h.memory.put(
          { projectId: h.projectId, text: "x".repeat(PROJECT_MEMORY_MAX_BYTES + 1), revision: 0 },
          h.member,
        ),
      ),
      "too-large",
    );
    assert.strictEqual((yield* h.memory.get(h.projectId, h.member)).revision, 0);
  }),
);
