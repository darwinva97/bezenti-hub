import { expect, it } from "@effect/vitest";
import {
  type AuthMcpClientAccess,
  EnvironmentId,
  type HubEnvironmentSummary,
  ProjectId,
  SpaceId,
  type SpaceSummary,
  type TerminalAttachStreamEvent,
  type TerminalSessionSnapshot,
  ThreadId,
  UserId,
} from "@t3tools/contracts";
import * as SecureRandom from "effect/crypto/SecureRandom";
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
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
import * as SecretMasker from "../../../vaults/SecretMasker.ts";
import * as McpCommandRuns from "../../McpCommandRuns.ts";
import * as McpInvocationContext from "../../McpInvocationContext.ts";
import * as McpToolAccess from "../../McpToolAccess.ts";
import * as HubHandlers from "./handlers.ts";
import { HubToolkit } from "./tools.ts";

const userId = UserId.make("user:ana");
const SECRET = "s3cret-value";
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

/** The Hub machine nearly out of memory, sampled at the test clock's start. */
const hubResources: HubEnvironmentSummary["resources"] = {
  hostResources: {
    sampledAt: 0,
    cpuUtilization: 0.5,
    cpuCount: 4,
    availableMemoryBytes: 500_000_000,
    totalMemoryBytes: 16_000_000_000,
    loadAverage: 1,
  },
  disk: { totalBytes: 100_000_000_000, availableBytes: 50_000_000_000 },
};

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

interface RunOptions {
  /** What the command's shell shows when attached. */
  readonly shell?: Stream.Stream<TerminalAttachStreamEvent>;
  /** Runs while the calls are in flight, once the shell is attached. */
  readonly during?: Effect.Effect<void, never, McpCommandRuns.McpCommandRuns>;
}

/** Each call's last result, in order, with every ThreadWorkspace read it made. */
const run = (
  scope: McpInvocationContext.McpInvocationScope,
  calls: ReadonlyArray<Call>,
  options: RunOptions = {},
) =>
  Effect.gen(function* () {
    const attached = yield* Deferred.make<void>();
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
        mayUseDirectory: () => Effect.succeed(true),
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
            { ...machine("hub", null, "hub"), resources: hubResources },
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
      McpCommandRuns.layerTest,
      Layer.mock(SecureRandom.SecureRandom)({ uuidV4: () => Effect.succeed("run-1") }),
      Layer.mock(SecretMasker.SecretMasker)({
        forThread: () =>
          Effect.succeed({
            maskDeep: <A>(value: A) =>
              (typeof value === "string" ? value.replaceAll(SECRET, "[API_TOKEN]") : value) as A,
          } as SecretMasker.ThreadMasker),
      }),
      Layer.mock(ThreadWorkspace.ThreadWorkspace)({
        terminalOpen: (input) =>
          Ref.update(reads, (all) => [...all, `shell:open:${input.cwd}`]).pipe(
            Effect.as({} as TerminalSessionSnapshot),
          ),
        terminalWrite: (input) =>
          Ref.update(reads, (all) => [...all, `shell:type:${JSON.stringify(input.data)}`]),
        terminalAttach: () =>
          Stream.concat(
            Stream.fromEffect(Deferred.succeed(attached, undefined)).pipe(Stream.drain),
            options.shell ?? Stream.empty,
          ),
        terminalClose: (input) =>
          Ref.update(reads, (all) => [...all, `shell:close:${input.endSession === true}`]),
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
      const answers = yield* Effect.forEach(calls, ([name, params]) =>
        toolkit.handle(name as never, params as never).pipe(
          Stream.unwrap,
          Stream.runCollect,
          Effect.map((chunks): unknown => chunks.at(-1)?.result),
        ),
      ).pipe(Effect.forkChild);
      if (options.during !== undefined) {
        // A call that fails before its shell is attached ends the wait too.
        yield* Effect.raceFirst(Deferred.await(attached), Fiber.await(answers));
        yield* options.during;
      }
      return yield* Fiber.join(answers);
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

it.effect("lists each machine's load, so an agent can avoid a saturated one", () =>
  Effect.gen(function* () {
    const { result } = yield* run(clientScope(undefined), [["t3_environment_list", {}]]);
    const listed = (
      result[0] as {
        environments: ReadonlyArray<{ id: string; pressure: string; load: string | null }>;
      }
    ).environments.map(({ id, pressure, load }) => ({ id, pressure, load }));
    expect(listed).toEqual([
      {
        id: "hub",
        pressure: "critical",
        load: "memory 15.5 of 16.0 GB used (critical), disk 50.0 GB free of 100.0 GB, cpu load 1.0 on 4 cores",
      },
      // No reading: unknown, never fine.
      { id: "sandbox:a", pressure: "unknown", load: null },
      { id: "sandbox:b", pressure: "unknown", load: null },
    ]);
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

const snapshot = (history: string): TerminalAttachStreamEvent => ({
  type: "snapshot",
  snapshot: { history, status: "running", exitCode: null } as TerminalSessionSnapshot,
});
const exited = (exitCode: number): TerminalAttachStreamEvent => ({
  type: "exited",
  threadId: visibleThread,
  terminalId: "mcp",
  exitCode,
  exitSignal: null,
});

it.effect("runs commands only at Full access, in its own shell it closes, audited masked", () =>
  Effect.gen(function* () {
    const command: Call = [
      "t3_command_run",
      { threadId: visibleThread, command: `deploy --token ${SECRET}` },
    ];
    for (const access of ["read-only", "approval-required", "auto-accept-edits", "auto"] as const) {
      const refused = yield* run(clientScope(undefined, access), [
        command,
        ["t3_command_stop", { threadId: visibleThread }],
      ]);
      expect(refused.result, access).toEqual([
        expect.objectContaining({
          code: "capability_denied",
          // A read-only client is refused every change before the level is named.
          message: expect.stringContaining(access === "read-only" ? "read-only" : "Full access"),
        }),
        expect.objectContaining({ code: "capability_denied" }),
      ]);
      expect(refused.reads, access).toEqual([]);
    }

    const ran = yield* run(clientScope(undefined, "full-access"), [command], {
      shell: Stream.make(
        snapshot("$ deploy --token [API_TOKEN]\r\n"),
        { type: "output", threadId: visibleThread, terminalId: "mcp", data: "done\r\n" },
        exited(3),
      ),
    });
    expect(ran.result[0]).toEqual({
      outcome: "exited",
      exitCode: 3,
      output: "$ deploy --token [API_TOKEN]\r\ndone\r\n",
      truncated: false,
    });
    expect(ran.reads).toEqual([
      "shell:open:/work/app",
      `shell:type:${JSON.stringify(`deploy --token ${SECRET}\nexit\n`)}`,
      "shell:close:true",
      'audit:mcpClient.commandRun:{"client":"Claude Code","sessionId":"session","command":"deploy --token [API_TOKEN]","outcome":"exited","exitCode":3}',
    ]);

    // Someone else's Thread, and one outside the client's Space, never get a shell.
    const elsewhere = yield* run(clientScope(teamA, "full-access"), [
      ["t3_command_run", { threadId: teamBThread, command: "ls" }],
    ]);
    expect(elsewhere.result[0]).toMatchObject({ code: "thread_not_found" });
    const notTheirs = yield* run(clientScope(undefined, "full-access"), [
      ["t3_command_run", { threadId: teamBThread, command: "ls" }],
    ]);
    expect(notTheirs.result[0]).toMatchObject({ code: "capability_denied" });
    expect([...elsewhere.reads, ...notTheirs.reads]).toEqual([]);
  }),
);

it.effect("revoking the client, or stopping, ends a running command and closes its shell", () =>
  Effect.gen(function* () {
    const running = {
      shell: Stream.concat(Stream.make(snapshot("$ sleep 600\r\n")), Stream.never),
    };
    const revoked = yield* run(
      clientScope(undefined, "full-access"),
      [["t3_command_run", { threadId: visibleThread, command: "sleep 600" }]],
      {
        ...running,
        during: Effect.gen(function* () {
          yield* (yield* McpCommandRuns.McpCommandRuns).revoke("session");
        }),
      },
    );
    expect(revoked.result[0]).toMatchObject({ outcome: "revoked", exitCode: null });
    expect(revoked.reads).toContain("shell:close:true");

    const stopped = yield* run(
      clientScope(undefined, "full-access"),
      [["t3_command_run", { threadId: visibleThread, command: "sleep 600" }]],
      {
        ...running,
        during: Effect.gen(function* () {
          yield* (yield* McpCommandRuns.McpCommandRuns).stop({
            sessionId: "session",
            threadId: visibleThread,
          });
        }),
      },
    );
    expect(stopped.result[0]).toMatchObject({ outcome: "stopped", output: "$ sleep 600\r\n" });
    expect(stopped.reads).toContain("shell:close:true");
  }),
);
