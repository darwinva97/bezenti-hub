import type { ServerSettings, ThreadId } from "@t3tools/contracts";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";

import type * as SpaceDirectory from "../spaces/SpaceDirectory.ts";

/**
 * Settings without the configured MCP servers, whose commands, addresses, variables and headers
 * are the Owner's, nor the approvals that name their tools.
 */
export const withoutConfiguredMcpServers = (settings: ServerSettings): ServerSettings => ({
  ...settings,
  mcpServers: {},
  codexMcpToolApprovals: [],
  projectSettingsOverrides: Object.fromEntries(
    Object.entries(settings.projectSettingsOverrides).map(
      ([projectId, { mcpServers: _, ...overrides }]) => [projectId, overrides],
    ),
  ),
});

/**
 * Whether the Thread gets the MCP servers configured in settings (environment, Project and
 * Thread): they run on the Hub machine with the Installation Owner's sign-ins, so only the
 * Owner's own Threads do. A Space's servers are `spaceTools`, for its Members. Unknown: no.
 */
export const threadGetsConfiguredServers = Effect.fn("mcp.threadGetsConfiguredServers")(
  function* (
    spaces: Option.Option<
      Pick<SpaceDirectory.SpaceDirectory["Service"], "threadOwner" | "viewableSpaces">
    >,
    threadId: ThreadId,
  ) {
    if (Option.isNone(spaces)) return false;
    const owner = yield* spaces.value.threadOwner(threadId);
    // `threadOwner` falls back to the Owner, so none for a stored Thread means no Owner exists yet.
    if (Option.isNone(owner)) return true;
    return (yield* spaces.value.viewableSpaces(owner.value)) === "all";
  },
  Effect.orElseSucceed(() => false),
);
