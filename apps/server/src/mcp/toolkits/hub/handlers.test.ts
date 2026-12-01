import { expect, it } from "@effect/vitest";
import {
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
import * as Option from "effect/Option";
import * as Ref from "effect/Ref";
import * as Stream from "effect/Stream";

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
const hiddenThread = ThreadId.make("thread:hidden");

const space = (id: SpaceId, name: string): SpaceSummary => ({
  id,
  name,
  kind: "organization",
  role: "member",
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

const clientScope = (spaceLimit: SpaceId | undefined): McpInvocationContext.McpInvocationScope => ({
  environmentId: EnvironmentId.make("environment:hub"),
  requestNamespace: "client:session",
  thread: undefined,
  client: { sessionId: "session", label: "Claude Code", access: "read-only" },
  userId,
  ...(spaceLimit === undefined ? {} : { spaceLimit }),
  capabilities: new Set(["orchestration" as const]),
  issuedAt: 0,
});

const run = <A>(
  scope: McpInvocationContext.McpInvocationScope,
  use: (toolkit: Effect.Success<typeof HubToolkit>) => Effect.Effect<A, unknown, never>,
) =>
  Effect.gen(function* () {
    const reads = yield* Ref.make<ReadonlyArray<string>>([]);
    const dependencies = Layer.mergeAll(
      Layer.succeed(McpInvocationContext.McpInvocationContext, scope),
      Layer.mock(SpaceVisibility.SpaceVisibility)({
        of: () => Effect.succeed({ all: false, spaceIds: [teamA, teamB] }),
        visibleThreadIds: (_visibility, ids) =>
          Effect.succeed(new Set(ids.filter((id) => id === visibleThread))),
        hiddenThreadIds: (_visibility, ids) =>
          Effect.succeed(new Set(ids.filter((id) => id === hiddenThread))),
        hubThreadFolder: () => Effect.succeed(Option.none()),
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
      Layer.mock(ThreadWorkspace.ThreadWorkspace)({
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
      return yield* use(yield* HubToolkit);
    }).pipe(
      Effect.provide(
        McpToolAccess.HandlersLayer.layer(HubHandlers.layer).pipe(Layer.provideMerge(dependencies)),
      ),
    );
    return { result, reads: yield* Ref.get(reads) };
  });

const call = <Name extends Parameters<Effect.Success<typeof HubToolkit>["handle"]>[0]>(
  toolkit: Effect.Success<typeof HubToolkit>,
  name: Name,
  params: Parameters<Effect.Success<typeof HubToolkit>["handle"]>[1],
) =>
  toolkit.handle(name, params as never).pipe(
    Stream.unwrap,
    Stream.runCollect,
    Effect.map((chunks) => chunks.at(-1)?.result),
  );

it.effect("a client limited to one Space lists only it and the machines its Threads may use", () =>
  Effect.gen(function* () {
    const limited = yield* run(clientScope(teamA), (toolkit) =>
      Effect.all([call(toolkit, "t3_space_list", {}), call(toolkit, "t3_environment_list", {})]),
    );
    expect(limited.result[0]).toEqual({
      spaces: [{ id: teamA, name: "Team A", kind: "organization", role: "member" }],
    });
    expect(
      (limited.result[1] as { environments: ReadonlyArray<{ id: string }> }).environments.map(
        (environment) => environment.id,
      ),
    ).toEqual(["hub", "sandbox:a"]);

    const unlimited = yield* run(clientScope(undefined), (toolkit) =>
      call(toolkit, "t3_environment_list", {}),
    );
    expect(
      (unlimited.result as { environments: ReadonlyArray<{ id: string }> }).environments.map(
        (environment) => environment.id,
      ),
    ).toEqual(["hub", "sandbox:a", "sandbox:b"]);
  }),
);

it.effect("reads only a visible Thread's files, inside its workspace, masked", () =>
  Effect.gen(function* () {
    const { result, reads } = yield* run(clientScope(undefined), (toolkit) =>
      Effect.all([
        call(toolkit, "t3_file_read", { threadId: visibleThread, path: ".env" }),
        call(toolkit, "t3_file_read", { threadId: hiddenThread, path: ".env" }),
        call(toolkit, "t3_file_read", { threadId: visibleThread, path: "../other/.env" }),
        call(toolkit, "t3_file_read", { threadId: visibleThread, path: "/etc/passwd" }),
      ]),
    );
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
