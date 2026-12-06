import {
  placeableEnvironments,
  previewDefaultEnvironment,
  providersOnEnvironment,
} from "@t3tools/client-runtime/environment/hub-environments";
import {
  type EnvironmentId,
  HUB_MACHINE_ENVIRONMENT_ID,
  type HubEnvironmentSummary,
  type ServerProvider,
  type UserId,
} from "@t3tools/contracts";

/**
 * The providers a Thread on a Hub can use on `machine`, as web's composer offers them. Without a
 * known machine the Hub machine's own install and sign-in state stand in, and they never gate the
 * choice: it runs no agents, and the Hub places or runs the Thread elsewhere.
 */
export function hubMachineProviders(
  providers: ReadonlyArray<ServerProvider>,
  machine: HubEnvironmentSummary | undefined,
): ReadonlyArray<ServerProvider> {
  // A Hub machine that runs Threads (development only) reports its own providers truly.
  if (machine?.kind === "hub") return providers;
  return providersOnEnvironment(providers, machine).map((provider) =>
    provider.enabled &&
    provider.availability !== "unavailable" &&
    (!provider.installed || provider.auth.status === "unauthenticated")
      ? { ...provider, installed: true, auth: { status: "unknown" } }
      : provider,
  );
}

/**
 * The providers of the machine an existing Thread on a Hub runs on: its Active environment, the
 * Hub machine when it names none, no machine when it was removed (null).
 */
export function hubThreadProviders(input: {
  readonly providers: ReadonlyArray<ServerProvider>;
  readonly environments: ReadonlyArray<HubEnvironmentSummary>;
  readonly activeEnvironmentId: EnvironmentId | null | undefined;
}): ReadonlyArray<ServerProvider> {
  const id =
    input.activeEnvironmentId === undefined
      ? HUB_MACHINE_ENVIRONMENT_ID
      : input.activeEnvironmentId;
  return hubMachineProviders(
    input.providers,
    input.environments.find((environment) => environment.id === id),
  );
}

/** The providers a new Thread on a Hub can choose from: those of the machine the Hub will place it on. */
export function hubNewThreadProviders(input: {
  readonly providers: ReadonlyArray<ServerProvider>;
  readonly environments: ReadonlyArray<HubEnvironmentSummary>;
  readonly spaceId: string | null;
  readonly preferredEnvironmentId: EnvironmentId | null;
  readonly userId: UserId | null;
  readonly sandboxesUnavailable: string | null;
}): ReadonlyArray<ServerProvider> {
  const placed = previewDefaultEnvironment({
    environments: placeableEnvironments(input.environments, input.spaceId),
    preferredEnvironmentId: input.preferredEnvironmentId,
    providerInstanceId: null,
    userId: input.userId,
    sandboxesUnavailable: input.sandboxesUnavailable,
  });
  return hubMachineProviders(
    input.providers,
    input.environments.find((environment) => environment.id === placed),
  );
}
