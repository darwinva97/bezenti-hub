import {
  placeableEnvironments,
  previewDefaultEnvironment,
  providersOnEnvironment,
} from "@t3tools/client-runtime/environment/hub-environments";
import type {
  EnvironmentId,
  HubEnvironmentSummary,
  ServerProvider,
  UserId,
} from "@t3tools/contracts";

/**
 * The providers a new Thread on a Hub can choose from, as web's composer offers them: those of the
 * machine the Hub will place it on. Elsewhere the Hub machine's own install and sign-in state stand
 * in, and they never gate the choice: it runs no agents and the Hub places the Thread on send.
 */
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
  const machine = input.environments.find((environment) => environment.id === placed);
  // A Hub machine that runs Threads (development only) reports its own providers truly.
  if (machine?.kind === "hub") return input.providers;
  return providersOnEnvironment(input.providers, machine).map((provider) =>
    provider.enabled &&
    provider.availability !== "unavailable" &&
    (!provider.installed || provider.auth.status === "unauthenticated")
      ? { ...provider, installed: true, auth: { status: "unknown" } }
      : provider,
  );
}
