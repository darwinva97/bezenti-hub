import {
  isListedMachine,
  OrchestratorMcpFailure,
  type ThreadId,
  WS_METHODS,
} from "@t3tools/contracts";
import * as Effect from "effect/Effect";

import * as EnvironmentRegistry from "../../../environments/EnvironmentRegistry.ts";
import * as ThreadWorkspace from "../../../environment/ThreadWorkspace.ts";
import { threadWorkspaceRoot } from "../../../project/threadWorkspaceRoot.ts";
import * as SpaceDirectory from "../../../spaces/SpaceDirectory.ts";
import * as McpInvocationContext from "../../McpInvocationContext.ts";
import * as McpToolAccess from "../../McpToolAccess.ts";
import { visibilityOf } from "../../mcpVisibility.ts";
import { authorizeAsRpc } from "../../rpcAccess.ts";
import { hiddenThread, unavailable } from "../../threadAccess.ts";
import { HubToolkit } from "./tools.ts";

const NOT_FOUND = "Thread not found.";

/** A path inside the workspace: relative, without `..`; anything else is refused before any read. */
const workspacePath = (path: string | undefined) => {
  const trimmed = (path ?? "").trim();
  if (trimmed === "" || trimmed === ".") return Effect.succeed("");
  const segments = trimmed.split(/[\\/]+/);
  if (/^([\\/]|~|[A-Za-z]:)/.test(trimmed) || segments.includes(".."))
    return Effect.fail(
      new OrchestratorMcpFailure({
        code: "invalid_request",
        message: "Give a path relative to the thread's workspace, without `..`.",
      }),
    );
  return Effect.succeed(trimmed);
};

const refused = (error: { readonly message: string }) =>
  new OrchestratorMcpFailure({ code: "invalid_request", message: error.message });

/**
 * The Thread's own workspace, after the same check `projects.*` RPCs make for its User: a Thread
 * the caller may not see reads as missing.
 */
const workspaceOf = Effect.fn("mcp.hub.workspaceOf")(function* (
  method: string,
  threadId: ThreadId,
  payload: object,
) {
  const cwd = yield* threadWorkspaceRoot(threadId);
  if (cwd === undefined) return yield* hiddenThread(NOT_FOUND);
  yield* authorizeAsRpc(method, { ...payload, cwd, threadId }).pipe(
    Effect.mapError(() => hiddenThread(NOT_FOUND)),
  );
  const { userId } = yield* McpInvocationContext.McpInvocationContext;
  return { cwd, caller: { userId }, files: yield* ThreadWorkspace.ThreadWorkspace };
});

export const layer = McpToolAccess.toLayer(HubToolkit, {
  t3_space_list: McpToolAccess.reads(() =>
    Effect.gen(function* () {
      const scope = yield* McpInvocationContext.McpInvocationContext;
      if (scope.userId === undefined) return { spaces: [] };
      const visibility = yield* visibilityOf(scope);
      const view = yield* (yield* SpaceDirectory.SpaceDirectory)
        .view(scope.userId)
        .pipe(Effect.mapError(unavailable));
      return {
        spaces: view.spaces
          .filter((space) => visibility.all || visibility.spaceIds.includes(space.id))
          .map(({ id, name, kind, role }) => ({ id, name, kind, role })),
      };
    }),
  ),
  t3_environment_list: McpToolAccess.reads(() =>
    Effect.gen(function* () {
      const scope = yield* McpInvocationContext.McpInvocationContext;
      if (scope.userId === undefined) return { environments: [] };
      const listed = yield* (yield* EnvironmentRegistry.EnvironmentRegistry)
        .list(scope.userId)
        .pipe(Effect.mapError(unavailable));
      const limit = scope.spaceLimit;
      return {
        environments: listed
          .filter(isListedMachine)
          // A limited client sees the machines its Space's Threads may run on, never another's.
          .filter((machine) => limit === undefined || (machine.spaceId ?? limit) === limit)
          .map((machine) => ({
            id: machine.id,
            name: machine.name,
            kind: machine.kind,
            status: machine.status,
            spaceId: machine.spaceId ?? null,
            ...(machine.lent === undefined ? {} : { lentBy: machine.lent.lenderName }),
            runningThreadCount: machine.runningThreadCount,
          })),
      };
    }),
  ),
  t3_file_list: McpToolAccess.reads(({ threadId, path }) =>
    Effect.gen(function* () {
      const directoryPath = yield* workspacePath(path);
      const { cwd, caller, files } = yield* workspaceOf(WS_METHODS.projectsListEntries, threadId, {
        directoryPath,
      });
      return yield* files
        .listEntries({ cwd, directoryPath, threadId }, caller)
        .pipe(Effect.mapError(refused));
    }),
  ),
  t3_file_search: McpToolAccess.reads(({ threadId, query, in: where }) =>
    Effect.gen(function* () {
      if (where === "names") {
        const { cwd, caller, files } = yield* workspaceOf(
          WS_METHODS.projectsSearchEntries,
          threadId,
          { query, limit: 200 },
        );
        return yield* files
          .searchEntries({ cwd, query, limit: 200, threadId }, caller)
          .pipe(Effect.mapError(refused));
      }
      const { cwd, caller, files } = yield* workspaceOf(
        WS_METHODS.projectsSearchContents,
        threadId,
        { query, limit: 200 },
      );
      const found = yield* files
        .searchContents(
          {
            cwd,
            query,
            limit: 200,
            caseSensitive: false,
            wholeWord: false,
            useRegex: false,
            threadId,
          },
          caller,
        )
        .pipe(Effect.mapError(refused));
      return { matches: found.matches, truncated: found.truncated };
    }),
  ),
  t3_file_read: McpToolAccess.reads(({ threadId, path }) =>
    Effect.gen(function* () {
      const relativePath = yield* workspacePath(path);
      if (relativePath === "")
        return yield* new OrchestratorMcpFailure({
          code: "invalid_request",
          message: "Name a file in the thread's workspace.",
        });
      const { cwd, caller, files } = yield* workspaceOf(WS_METHODS.projectsReadFile, threadId, {
        relativePath,
      });
      const file = yield* files
        .readFile({ cwd, relativePath, threadId }, caller)
        .pipe(Effect.mapError(refused));
      return {
        path: file.relativePath,
        contents: file.contents,
        truncated: file.truncated,
        ...(file.masked === undefined ? {} : { masked: file.masked }),
      };
    }),
  ),
});
