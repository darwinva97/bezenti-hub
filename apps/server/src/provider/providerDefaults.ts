import type { JoinedHubState } from "../environments/joinedHubState.ts";

/** Whether this server runs a Hub's Threads on the machine itself, outside any Sandbox image. */
export const runsThreadsOnTheMachine = (joinedHub: JoinedHubState | undefined) =>
  joinedHub !== undefined && joinedHub.mode !== "dedicated" && joinedHub.sandboxed !== true;

/**
 * The providers this machine turns on unless its settings say otherwise (comma-separated drivers):
 * the Sandbox image names those it installs that are off by default elsewhere. A machine joined to
 * a Hub turns on Antigravity too, so its Threads find the same agents in and out of a Sandbox
 * (`provideAntigravityOnJoinedMachine` installs it).
 */
export const enabledByDefaultOf = (
  environment: NodeJS.ProcessEnv,
  joinedHub?: JoinedHubState | undefined,
): ReadonlySet<string> =>
  new Set([
    ...(environment.T3CODE_DEFAULT_PROVIDERS ?? "").split(",").filter((name) => name !== ""),
    ...(runsThreadsOnTheMachine(joinedHub) ? ["antigravity"] : []),
  ]);
