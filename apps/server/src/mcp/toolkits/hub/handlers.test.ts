import { expect, it } from "@effect/vitest";
import {
  type AuthMcpClientAccess,
  EnvironmentId,
  type HubEnvironmentSummary,
  ProjectId,
  SpaceId,
  type SpaceSummary,
  ThreadId,
  UserId,
} from "@t3tools/contracts";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Ref from "effect/Ref";
import * as Stream from "effect/Stream";

import * as AuditLog from "../../../audit/AuditLog.ts";
import * as EnvironmentRegistry from "../../../environments/EnvironmentRegistry.ts";
import * as ThreadWorkspace from "../../../environment/ThreadWorkspace.ts";
import * as ThreadManagement from "../../../orchestration-v2/ThreadManagementService.ts";
import * as ProjectService from "../../../project/ProjectService.ts";
import * as SpaceDirectory from "../../../spaces/SpaceDirectory.ts";
import * as SpaceVisibility from "../../../spaces/SpaceVisibility.ts";
import * as McpInvocationContext from "../../McpInvocationContext.ts";
import * as McpToolAccess from "../../McpToolAccess.ts";
import * as HubHandlers from "./handlers.ts";
import { HubToolkit } from "./tools.ts";

const userId = UserId.make("user:ana");
const teamA = SpaceId.make("space:a");
const teamB = SpaceId.make("space:b");
const visibleThread = ThreadId.make("thread:visible");
const teamBThread = ThreadId.make("thread:team-b");
const hiddenThread = ThreadId.make("thread:hidden");
/** Each Thread's Space; the hidden one's is a Space Ana does not work in. */
const threadSpaces = new Map<string, SpaceId>([
  [visibleThread, teamA],
  [teamBThread, teamB],
  [hiddenThread, SpaceId.make("space:other")],
]);
const sees = (visibility: SpaceVisibility.Visibility) => (id: string) =>
  visibility.all || visibility.spaceIds.includes(threadSpaces.get(id)!);

const space = (id: SpaceId, name: string): SpaceSummary => ({
  id,
  name,
  kind: "organization",
  role: "member",
  isOwn: false,
  canCreateThreads: true,
  canInvite: false,
});
const machine = (
  id: string,
  spaceId: SpaceId | null,
  kind: HubEnvironmentSummary["kind"],
): HubEnvironmentSummary => ({
  id: EnvironmentId.make(id),
  name: id,
  kind,
  mode: kind === "sandbox" ? "sandbox" : "personal",
  ownerUserId: null,
  spaceId,
  status: "online",
  registeredAt: "2026-12-01T00:00:00.000Z",
  lastSeenAt: "2026-12-01T00:00:00.000Z",
  os: null,
  hostname: null,
  providers: [],
  resources: null,
  runningThreadCount: 0,
});

const clientScope = (
  spaceLimit: SpaceId | undefined,
  access: AuthMcpClientAccess = "read-only",
): McpInvocationContext.McpInvocationScope => ({
  environmentId: EnvironmentId.make("environment:hub"),
  requestNamespace: "client:session",
  thread: undefined,
  client: { sessionId: "session", label: "Claude Code", access },
  userId,
  ...(spaceLimit === undefined ? {} : { spaceLimit }),
  capabilities: new Set(["orchestration" as const]),
  issuedAt: 0,
});

type Call = readonly [name: string, params: object];

/** Each call's last result, in order, with every ThreadWorkspace read it made. */
const run = (scope: McpInvocationContext.McpInvocationScope, calls: ReadonlyArray<Call>) =>
  Effect.gen(function* () {
    const reads = yield* Ref.make<ReadonlyArray<string>>([]);
    const dependencies = Layer.mergeAll(
      Layer.succeed(McpInvocationContext.McpInvocationContext, scope),
      Layer.mock(SpaceVisibility.SpaceVisibility)({
        of: () => Effect.succeed({ all: false, spaceIds: [teamA, teamB] }),
        visibleThreadIds: (visibility, ids) =>
          Effect.succeed(new Set(ids.filter(sees(visibility)))),
        hiddenThreadIds: (visibility, ids) =>
          Effect.succeed(new Set(ids.filter((id) => !sees(visibility)(id)))),
        hubThreadFolder: () => Effect.succeedNone,
        // Team B's Thread is someone else's: Ana reads it, only its creator works it.
        claimWork: (visibility, _userId, threadId) =>
          Effect.succeed(
            !sees(visibility)(threadId)
              ? "hidden"
              : threadId === teamBThread
                ? "not-yours"
                : "allowed",
          ),
      }),
      Layer.mock(SpaceDirectory.SpaceDirectory)({
        view: () =>
          Effect.succeed({
            userId,
            spaces: [space(teamA, "Team A"), space(teamB, "Team B")],
            personalSpaceId: teamA,
            canCreateOrganization: false,
          }),
      }),
      Layer.mock(EnvironmentRegistry.EnvironmentRegistry)({
        hubId: EnvironmentId.make("hub"),
        hubRunsAgents: true,
        sandboxesUnavailable: null,
        sandboxesTurnedOff: false,
        list: () =>
          Effect.succeed([
            machine("hub", null, "hub"),
            machine("sandbox:a", teamA, "sandbox"),
            machine("sandbox:b", teamB, "sandbox"),
          ]),
      }),
      Layer.mock(ThreadManagement.ThreadManagementService)({
        getThreadShell: (threadId) =>
          Effect.succeed({
            id: threadId,
            projectId: ProjectId.make("project:app"),
            worktreePath: "/work/app",
          } as never),
      }),
      Layer.mock(ProjectService.ProjectService)({}),
      Layer.mock(AuditLog.AuditLog)({
        record: (entry) =>
          Ref.update(reads, (all) => [
            ...all,
            `audit:${entry.action}:${JSON.stringify(entry.detail)}`,
          ]),
      }),
      Layer.mock(ThreadWorkspace.ThreadWorkspace)({
        listEntries: (input) =>
          Ref.update(reads, (all) => [...all, `list:${input.threadId}`]).pipe(
            Effect.as({ entries: [], truncated: false }),
          ),
        searchEntries: (input) =>
          Ref.update(reads, (all) => [...all, `names:${input.threadId}`]).pipe(
            Effect.as({ entries: [], truncated: false }),
          ),
        searchContents: (input) =>
          Ref.update(reads, (all) => [...all, `contents:${input.threadId}`]).pipe(
            Effect.as({ matches: [], truncated: false }),
          ),
        writeFile: (input) =>
          Ref.update(reads, (all) => [...all, `write:${input.relativePath}`]).pipe(
            Effect.as({ relativePath: input.relativePath }),
          ),
        readFile: (input) =>
          Ref.update(reads, (all) => [...all, input.relativePath]).pipe(
            Effect.as({
              relativePath: input.relativePath,
              contents: "TOKEN=[API_TOKEN]",
              byteLength: 17,
              truncated: false,
              masked: true,
            }),
          ),
      }),
    );
    const result = yield* Effect.gen(function* () {
      const toolkit = yield* HubToolkit;
      return yield* Effect.forEach(calls, ([name, params]) =>
        toolkit.handle(name as never, params as never).pipe(
          Stream.unwrap,
          Stream.runCollect,
          Effect.map((chunks): unknown => chunks.at(-1)?.result),
        ),
      );
    }).pipe(
      Effect.provide(
        McpToolAccess.HandlersLayer.layer(HubHandlers.layer).pipe(Layer.provideMerge(dependencies)),
      ),
    );
    return { result, reads: yield* Ref.get(reads) };
  });

it.effect("a client limited to one Space lists only it and the machines its Threads may use", () =>
  Effect.gen(function* () {
    const limited = yield* run(clientScope(teamA), [
      ["t3_space_list", {}],
      ["t3_environment_list", {}],
    ]);
    expect(limited.result[0]).toEqual({
      spaces: [{ id: teamA, name: "Team A", kind: "organization", role: "member" }],
    });
    expect(
      (limited.result[1] as { environments: ReadonlyArray<{ id: string }> }).environments.map(
        (environment) => environment.id,
      ),
    ).toEqual(["hub", "sandbox:a"]);

    const unlimited = yield* run(clientScope(undefined), [["t3_environment_list", {}]]);
    expect(
      (unlimited.result[0] as { environments: ReadonlyArray<{ id: string }> }).environments.map(
        (environment) => environment.id,
      ),
    ).toEqual(["hub", "sandbox:a", "sandbox:b"]);
  }),
);

it.effect("reads only a visible Thread's files, inside its workspace, masked", () =>
  Effect.gen(function* () {
    const { result, reads } = yield* run(clientScope(undefined), [
      ["t3_file_read", { threadId: visibleThread, path: ".env" }],
      ["t3_file_read", { threadId: hiddenThread, path: ".env" }],
      ["t3_file_read", { threadId: visibleThread, path: "../other/.env" }],
      ["t3_file_read", { threadId: visibleThread, path: "/etc/passwd" }],
    ]);
    expect(result[0]).toEqual({
      path: ".env",
      contents: "TOKEN=[API_TOKEN]",
      truncated: false,
      masked: true,
    });
    expect(result[1]).toMatchObject({ code: "thread_not_found", message: "Thread not found." });
    expect(result[2]).toMatchObject({ code: "invalid_request" });
    expect(result[3]).toMatchObject({ code: "invalid_request" });
    expect(reads).toEqual([".env"]);
  }),
);

it.effect("a client limited to one Space reaches no file of another Space's Thread", () =>
  Effect.gen(function* () {
    const calls: ReadonlyArray<Call> = [
      ["t3_file_list", { threadId: teamBThread }],
      ["t3_file_search", { threadId: teamBThread, query: "TODO", in: "names" }],
      ["t3_file_search", { threadId: teamBThread, query: "TODO", in: "contents" }],
      ["t3_file_read", { threadId: teamBThread, path: "README.md" }],
    ];
    const limited = yield* run(clientScope(teamA), calls);
    for (const answer of limited.result) {
      expect(answer).toMatchObject({ code: "thread_not_found", message: "Thread not found." });
    }
    expect(limited.reads).toEqual([]);

    // Without the limit, the same User reads the same Thread.
    const unlimited = yield* run(clientScope(undefined), calls);
    expect(unlimited.reads).toEqual([
      `list:${teamBThread}`,
      `names:${teamBThread}`,
      `contents:${teamBThread}`,
      "README.md",
    ]);
  }),
);

it.effect(
  "writes files only from Auto-accept edits, only in a Thread it may work in, audited",
  () =>
    Effect.gen(function* () {
      const write = (threadId: ThreadId): Call => [
        "t3_file_write",
        { threadId, path: "src/app.ts", contents: "ok" },
      ];
      for (const access of ["read-only", "approval-required"] as const) {
        const refused = yield* run(clientScope(undefined, access), [write(visibleThread)]);
        expect(refused.result[0], access).toMatchObject({ code: "capability_denied" });
        expect(refused.reads, access).toEqual([]);
      }
      const supervised = yield* run(clientScope(undefined, "approval-required"), [
        write(visibleThread),
      ]);
      expect((supervised.result[0] as { message: string }).message).toContain(
        "Auto-accept edits or more",
      );

      const editor = yield* run(clientScope(teamA, "auto-accept-edits"), [
        write(visibleThread),
        write(teamBThread),
        ["t3_file_write", { threadId: visibleThread, path: "../escape.ts", contents: "no" }],
      ]);
      expect(editor.result).toEqual([
        { path: "src/app.ts" },
        expect.objectContaining({ code: "thread_not_found" }),
        expect.objectContaining({ code: "invalid_request" }),
      ]);
      const notTheirs = yield* run(clientScope(undefined, "full-access"), [write(teamBThread)]);
      expect(notTheirs.result[0]).toMatchObject({
        code: "capability_denied",
        message: expect.stringContaining("Only the person who started this Thread"),
      });
      expect(notTheirs.reads).toEqual([]);
      expect(editor.reads).toEqual([
        "write:src/app.ts",
        'audit:mcpClient.fileWrite:{"client":"Claude Code","sessionId":"session","path":"src/app.ts","bytes":2}',
      ]);
    }),
);
