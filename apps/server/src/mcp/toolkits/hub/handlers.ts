import {
  isListedMachine,
  OrchestratorMcpFailure,
  type ThreadId,
  WS_METHODS,
} from "@t3tools/contracts";
import { environmentPressure } from "@t3tools/shared/machinePressure";
import * as Clock from "effect/Clock";
import * as SecureRandom from "effect/crypto/SecureRandom";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Ref from "effect/Ref";
import * as Stream from "effect/Stream";

import * as AuditLog from "../../../audit/AuditLog.ts";
import * as EnvironmentRegistry from "../../../environments/EnvironmentRegistry.ts";
import * as ThreadWorkspace from "../../../environment/ThreadWorkspace.ts";
import { threadWorkspaceRoot } from "../../../project/threadWorkspaceRoot.ts";
import * as SpaceDirectory from "../../../spaces/SpaceDirectory.ts";
import * as SecretMasker from "../../../vaults/SecretMasker.ts";
import * as McpCommandRuns from "../../McpCommandRuns.ts";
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

/**
 * Issue #35: nobody approves an outside client's steps one by one, so a level lets it do only
 * what that level does by itself. Files from Auto-accept edits; commands at Full access only.
 */
const FILE_WRITE_LEVELS = new Set(["auto-accept-edits", "auto", "full-access"]);
const COMMAND_LEVELS = new Set(["full-access"]);
const OUTPUT_LIMIT = 64 * 1024;
const DEFAULT_COMMAND_TIMEOUT_SECONDS = 120;

/** The command's terminal output, its last OUTPUT_LIMIT characters only. */
const outputBuffer = Effect.map(Ref.make({ text: "", truncated: false }), (ref) => ({
  append: (data: string) =>
    Ref.update(ref, ({ text, truncated }) => {
      const all = text + data;
      return all.length > OUTPUT_LIMIT
        ? { text: all.slice(-OUTPUT_LIMIT), truncated: true }
        : { text: all, truncated };
    }),
  read: Ref.get(ref),
}));

/** The command as the audit log keeps it: the Thread's secrets masked, and short. */
const auditedCommand = Effect.fn("mcp.hub.auditedCommand")(function* (
  threadId: ThreadId,
  command: string,
) {
  const masker = yield* SecretMasker.SecretMasker;
  return yield* masker.forThread(threadId).pipe(
    Effect.map((threadMasker) => threadMasker.maskDeep(command).slice(0, 500)),
    Effect.orElseSucceed(() => "[hidden]"),
  );
});

const requireClientLevel = Effect.fn("mcp.hub.requireClientLevel")(function* (
  levels: ReadonlySet<string>,
  what: string,
  needed: string,
) {
  const { client } = yield* McpInvocationContext.McpInvocationContext;
  if (client !== undefined && levels.has(client.access)) return client;
  return yield* new OrchestratorMcpFailure({
    code: "capability_denied",
    message: `${what} needs a client approved for ${needed}. Approve it again with that level.`,
  });
});

/** The Thread's workspace for a change: hidden reads as missing, read-only says so. */
const workspaceToChange = Effect.fn("mcp.hub.workspaceToChange")(function* (
  method: string,
  threadId: ThreadId,
  payload: object,
) {
  const target = yield* workspaceOf(WS_METHODS.projectsListEntries, threadId, {});
  yield* authorizeAsRpc(method, { ...payload, cwd: target.cwd, threadId });
  return target;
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
      const nowMs = yield* Clock.currentTimeMillis;
      return {
        environments: listed
          .filter(isListedMachine)
          // A limited client sees the machines its Space's Threads may run on, never another's.
          .filter((machine) => limit === undefined || (machine.spaceId ?? limit) === limit)
          .map((machine) => {
            const pressure = environmentPressure(machine, nowMs);
            return {
              id: machine.id,
              name: machine.name,
              kind: machine.kind,
              status: machine.status,
              spaceId: machine.spaceId ?? null,
              ...(machine.lent === undefined ? {} : { lentBy: machine.lent.lenderName }),
              runningThreadCount: machine.runningThreadCount,
              pressure: pressure.level,
              load: pressure.load,
            };
          }),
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
  t3_file_write: McpToolAccess.writes(({ threadId, path, contents }) =>
    Effect.gen(function* () {
      const client = yield* requireClientLevel(
        FILE_WRITE_LEVELS,
        "Writing files",
        "Auto-accept edits or more",
      );
      const relativePath = yield* workspacePath(path);
      if (relativePath === "")
        return yield* new OrchestratorMcpFailure({
          code: "invalid_request",
          message: "Name a file in the thread's workspace.",
        });
      const { cwd, caller, files } = yield* workspaceToChange(
        WS_METHODS.projectsWriteFile,
        threadId,
        { relativePath, contents },
      );
      const written = yield* files
        .writeFile({ cwd, relativePath, contents, threadId }, caller)
        .pipe(Effect.mapError(refused));
      yield* (yield* AuditLog.AuditLog)
        .record({
          actor:
            caller.userId === undefined ? { source: "system" } : AuditLog.userActor(caller.userId),
          action: "mcpClient.fileWrite",
          target: { kind: "thread", id: threadId },
          detail: {
            client: client.label,
            sessionId: client.sessionId,
            path: written.relativePath,
            bytes: Buffer.byteLength(contents),
          },
        })
        .pipe(Effect.mapError(unavailable));
      return { path: written.relativePath };
    }),
  ),
  t3_command_run: McpToolAccess.writes(({ threadId, command, timeoutSeconds }) =>
    Effect.gen(function* () {
      const client = yield* requireClientLevel(COMMAND_LEVELS, "Running commands", "Full access");
      const random = yield* SecureRandom.SecureRandom;
      const terminalId = `mcp-${yield* random.uuidV4().pipe(Effect.orDie)}`;
      const { cwd, caller, files } = yield* workspaceToChange(WS_METHODS.terminalOpen, threadId, {
        terminalId,
      });
      const terminal = { threadId, terminalId };
      const output = yield* outputBuffer;
      const couldNotRun = (error: { readonly message: string }) =>
        new OrchestratorMcpFailure({
          code: "invalid_request",
          message: `The command could not run on the thread's machine: ${error.message}`,
        });
      // Its own shell, which `exit` ends with the command's status; closed however it ends.
      const execute = Effect.gen(function* () {
        yield* files.terminalOpen({ ...terminal, cwd, cols: 200, rows: 50 }, caller);
        yield* files.terminalWrite({ ...terminal, data: `${command}\nexit\n` }, undefined, caller);
        let exitCode: number | null = null;
        yield* files.terminalAttach(terminal, `mcp:${client.sessionId}`, caller).pipe(
          Stream.takeUntil((event) => {
            if (event.type === "snapshot") {
              exitCode = event.snapshot.exitCode;
              return event.snapshot.status === "exited" || event.snapshot.status === "error";
            }
            if (event.type === "exited") exitCode = event.exitCode;
            return event.type === "exited" || event.type === "closed" || event.type === "error";
          }),
          Stream.runForEach((event) =>
            event.type === "snapshot"
              ? output.append(event.snapshot.history)
              : event.type === "output"
                ? output.append(event.data)
                : Effect.void,
          ),
        );
        return exitCode;
      }).pipe(
        Effect.mapError(couldNotRun),
        Effect.ensuring(
          files
            .terminalClose({ ...terminal, deleteHistory: true, endSession: true }, caller)
            .pipe(Effect.ignore),
        ),
      );
      const ended = yield* (yield* McpCommandRuns.McpCommandRuns).track(
        { sessionId: client.sessionId, threadId },
        execute.pipe(
          Effect.timeoutOption(Duration.seconds(timeoutSeconds ?? DEFAULT_COMMAND_TIMEOUT_SECONDS)),
        ),
      );
      const result =
        ended._tag !== "done"
          ? { outcome: ended._tag, exitCode: null }
          : Option.match(ended.value, {
              onNone: () => ({ outcome: "timed-out" as const, exitCode: null }),
              onSome: (exitCode) => ({ outcome: "exited" as const, exitCode }),
            });
      yield* (yield* AuditLog.AuditLog)
        .record({
          actor:
            caller.userId === undefined ? { source: "system" } : AuditLog.userActor(caller.userId),
          action: "mcpClient.commandRun",
          target: { kind: "thread", id: threadId },
          detail: {
            client: client.label,
            sessionId: client.sessionId,
            command: yield* auditedCommand(threadId, command),
            outcome: result.outcome,
            exitCode: result.exitCode,
          },
        })
        .pipe(Effect.mapError(unavailable));
      const { text, truncated } = yield* output.read;
      return { ...result, output: text, truncated };
    }),
  ),
  t3_command_stop: McpToolAccess.writes(({ threadId }) =>
    Effect.gen(function* () {
      const client = yield* requireClientLevel(COMMAND_LEVELS, "Running commands", "Full access");
      return {
        stopped: yield* (yield* McpCommandRuns.McpCommandRuns).stop({
          sessionId: client.sessionId,
          threadId,
        }),
      };
    }),
  ),
});
