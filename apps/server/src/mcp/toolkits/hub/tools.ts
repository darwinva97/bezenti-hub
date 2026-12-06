import {
  EnvironmentId,
  HubEnvironmentKind,
  HubEnvironmentStatus,
  OrchestratorMcpFailure,
  ProjectEntry,
  ProjectReadFileResult,
  ProjectSearchContentsResult,
  SpaceId,
  SpaceKind,
  SpaceRole,
  ThreadId,
} from "@t3tools/contracts";
import * as SecureRandom from "effect/crypto/SecureRandom";
import * as Schema from "effect/Schema";
import { Tool, Toolkit } from "effect/ai";

import * as AuditLog from "../../../audit/AuditLog.ts";
import * as EnvironmentRegistry from "../../../environments/EnvironmentRegistry.ts";
import * as ThreadWorkspace from "../../../environment/ThreadWorkspace.ts";
import * as ThreadManagementService from "../../../orchestration-v2/ThreadManagementService.ts";
import * as ProjectService from "../../../project/ProjectService.ts";
import * as SpaceDirectory from "../../../spaces/SpaceDirectory.ts";
import * as SecretMasker from "../../../vaults/SecretMasker.ts";
import * as McpCommandRuns from "../../McpCommandRuns.ts";
import * as McpInvocationContext from "../../McpInvocationContext.ts";

const shared = {
  failure: OrchestratorMcpFailure,
  failureMode: "return" as const,
  dependencies: [
    McpInvocationContext.McpInvocationContext,
    ThreadManagementService.ThreadManagementService,
    ProjectService.ProjectService,
    SpaceDirectory.SpaceDirectory,
    EnvironmentRegistry.EnvironmentRegistry,
    ThreadWorkspace.ThreadWorkspace,
    AuditLog.AuditLog,
    McpCommandRuns.McpCommandRuns,
    SecretMasker.SecretMasker,
    SecureRandom.SecureRandom,
  ],
};

/** Relative to the Thread's workspace; `..` and absolute paths are refused. */
const WorkspacePath = Schema.String.check(Schema.isMaxLength(1024));

const SpaceListTool = Tool.make("t3_space_list", {
  ...shared,
  description: "List the Spaces you work in, with your role.",
  success: Schema.Struct({
    spaces: Schema.Array(
      Schema.Struct({
        id: SpaceId,
        name: Schema.String,
        kind: SpaceKind,
        role: Schema.NullOr(SpaceRole),
      }),
    ),
  }),
})
  .annotate(Tool.Readonly, true)
  .annotate(Tool.Destructive, false);

const EnvironmentListTool = Tool.make("t3_environment_list", {
  ...shared,
  description:
    "List the machines your threads can run on, with status and load (`pressure` high or critical: short of memory, disk or CPU, so avoid it). `spaceId` null: not bound to a Space.",
  success: Schema.Struct({
    environments: Schema.Array(
      Schema.Struct({
        id: EnvironmentId,
        name: Schema.String,
        kind: HubEnvironmentKind,
        status: HubEnvironmentStatus,
        spaceId: Schema.NullOr(SpaceId),
        lentBy: Schema.optionalKey(Schema.NullOr(Schema.String)),
        runningThreadCount: Schema.Number,
        pressure: Schema.Literals(["none", "high", "critical", "unknown"]),
        load: Schema.NullOr(Schema.String),
      }),
    ),
  }),
})
  .annotate(Tool.Readonly, true)
  .annotate(Tool.Destructive, false);

const FileListTool = Tool.make("t3_file_list", {
  ...shared,
  description: "List a directory in a thread's workspace. `path` omitted: the workspace root.",
  parameters: Schema.Struct({ threadId: ThreadId, path: Schema.optional(WorkspacePath) }),
  success: Schema.Struct({ entries: Schema.Array(ProjectEntry), truncated: Schema.Boolean }),
})
  .annotate(Tool.Readonly, true)
  .annotate(Tool.Destructive, false);

const FileSearchTool = Tool.make("t3_file_search", {
  ...shared,
  description:
    "Search a thread's workspace: `names` matches file paths, `contents` matches lines (plain text).",
  parameters: Schema.Struct({
    threadId: ThreadId,
    query: Schema.String.check(Schema.isNonEmpty(), Schema.isMaxLength(256)),
    in: Schema.Literals(["names", "contents"]),
  }),
  success: Schema.Struct({
    entries: Schema.optionalKey(Schema.Array(ProjectEntry)),
    matches: Schema.optionalKey(ProjectSearchContentsResult.fields.matches),
    truncated: Schema.Boolean,
  }),
})
  .annotate(Tool.Readonly, true)
  .annotate(Tool.Destructive, false);

const FileReadTool = Tool.make("t3_file_read", {
  ...shared,
  description: "Read a text file in a thread's workspace. Secret values show as `[NAME]`.",
  parameters: Schema.Struct({ threadId: ThreadId, path: WorkspacePath }),
  success: Schema.Struct({
    path: Schema.String,
    contents: Schema.String,
    truncated: Schema.Boolean,
    masked: ProjectReadFileResult.fields.masked,
  }),
})
  .annotate(Tool.Readonly, true)
  .annotate(Tool.Destructive, false);

const FileWriteTool = Tool.make("t3_file_write", {
  ...shared,
  description:
    "Create or replace a text file in a thread's workspace. Needs a client approved for Auto-accept edits or more.",
  parameters: Schema.Struct({
    threadId: ThreadId,
    path: WorkspacePath,
    contents: Schema.String.check(Schema.isMaxLength(1_000_000)),
  }),
  success: Schema.Struct({ path: Schema.String }),
}).annotate(Tool.Destructive, true);

const CommandRunTool = Tool.make("t3_command_run", {
  ...shared,
  description:
    "Run a shell command in a thread's workspace, on its machine, as you; waits for it to end. Full access clients only. Output is the terminal's (last 64 KiB); secret values show as `[NAME]`.",
  parameters: Schema.Struct({
    threadId: ThreadId,
    command: Schema.String.check(Schema.isNonEmpty(), Schema.isMaxLength(8_000)),
    timeoutSeconds: Schema.optional(
      Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 600 })),
    ),
  }),
  success: Schema.Struct({
    outcome: Schema.Literals(["exited", "timed-out", "stopped", "revoked"]),
    exitCode: Schema.NullOr(Schema.Number),
    output: Schema.String,
    truncated: Schema.Boolean,
  }),
}).annotate(Tool.Destructive, true);

const CommandStopTool = Tool.make("t3_command_stop", {
  ...shared,
  description: "Stop the commands you are running in a thread.",
  parameters: Schema.Struct({ threadId: ThreadId }),
  success: Schema.Struct({ stopped: Schema.Number }),
}).annotate(Tool.Destructive, true);

/** Issue #35: an outside client's view of the Hub. Listed only to outside clients. */
export const HubToolkit = Toolkit.make(
  SpaceListTool,
  EnvironmentListTool,
  FileListTool,
  FileSearchTool,
  FileReadTool,
  FileWriteTool,
  CommandRunTool,
  CommandStopTool,
);
