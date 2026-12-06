import {
  environmentUnavailableReason,
  placeableEnvironments,
  previewDefaultEnvironment,
  providersOnEnvironment,
} from "@t3tools/client-runtime/environment/hub-environments";
import { applyAiAccountsToProviders } from "@t3tools/client-runtime/ai-account-picker";
import {
  type AiAccountPickerResult,
  type EnvironmentId,
  HUB_MACHINE_ENVIRONMENT_ID,
  type EnvironmentMachineKind,
  type HubEnvironmentSummary,
  type ProviderInstanceId,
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

/**
 * Where a new Thread on a Hub runs, as web's `useDraftPlacement` decides it: the machine the User
 * picked, else the Hub's default among the machines the User may use for the Space.
 */
export function hubNewThreadPlacement(input: {
  readonly environments: ReadonlyArray<HubEnvironmentSummary>;
  readonly spaceId: string | null;
  readonly preferredEnvironmentId: EnvironmentId | null;
  readonly userId: UserId | null;
  readonly sandboxesUnavailable: string | null;
  readonly chosenEnvironmentId?: EnvironmentId | undefined;
}): {
  readonly machines: ReadonlyArray<HubEnvironmentSummary>;
  readonly defaultId: EnvironmentId | null;
  readonly placedId: EnvironmentId | null;
} {
  const machines = placeableEnvironments(input.environments, input.spaceId);
  const defaultId = previewDefaultEnvironment({
    environments: machines,
    preferredEnvironmentId: input.preferredEnvironmentId,
    providerInstanceId: null,
    userId: input.userId,
    sandboxesUnavailable: input.sandboxesUnavailable,
  });
  return { machines, defaultId, placedId: input.chosenEnvironmentId ?? defaultId };
}

/** The providers a new Thread on a Hub can choose from: those of the machine it will run on. */
export function hubNewThreadProviders(
  input: Parameters<typeof hubNewThreadPlacement>[0] & {
    readonly providers: ReadonlyArray<ServerProvider>;
  },
): ReadonlyArray<ServerProvider> {
  const placed = hubNewThreadPlacement(input).placedId;
  return hubMachineProviders(
    input.providers,
    input.environments.find((environment) => environment.id === placed),
  );
}

/**
 * The providers narrowed by the User's AI accounts (`applyAiAccountsToProviders`), with a provider
 * no allowed account serves marked signed out, so the mobile model pickers leave it out.
 */
export function withHubAiAccounts(
  providers: ReadonlyArray<ServerProvider>,
  picker: AiAccountPickerResult | null,
): ReadonlyArray<ServerProvider> {
  const applied = applyAiAccountsToProviders(providers, picker);
  return applied.map((provider, index) =>
    // Only a refusal leaves a decided provider's sign-in unknown; an allowed one is authenticated.
    provider !== providers[index] && provider.auth.status === "unknown"
      ? { ...provider, auth: { status: "unauthenticated" } }
      : provider,
  );
}

/** The icon of a Hub machine: a joined computer, else a server (a Sandbox, the Hub machine). */
export function hubMachineKind(machine: HubEnvironmentSummary | null): EnvironmentMachineKind {
  return machine?.kind === "external" ? "desktop" : "server";
}

/**
 * The machines a new Thread may be sent to, as web's «Run on Environment» lists them: one that
 * can't take it says why and can't be picked. Empty when there is no choice: one machine that
 * the Hub would pick anyway.
 */
export function hubMachineRows(input: {
  readonly machines: ReadonlyArray<HubEnvironmentSummary>;
  readonly defaultId: EnvironmentId | null;
  readonly placedId: EnvironmentId | null;
  readonly providerInstanceId: ProviderInstanceId | null;
}): ReadonlyArray<{
  readonly id: EnvironmentId;
  readonly title: string;
  readonly subtitle: string | undefined;
  readonly disabled: boolean;
  readonly selected: boolean;
  readonly kind: EnvironmentMachineKind;
}> {
  if (input.machines.length === 0 || (input.machines.length < 2 && input.defaultId !== null)) {
    return [];
  }
  return input.machines.map((machine) => {
    const reason = environmentUnavailableReason(machine, input.providerInstanceId);
    return {
      id: machine.id,
      title: machine.name,
      subtitle: reason ?? (machine.id === input.defaultId ? "Default" : undefined),
      disabled: reason !== null,
      selected: machine.id === input.placedId,
      kind: hubMachineKind(machine),
    };
  });
}

type NewThreadPlacementView = {
  readonly placed: HubEnvironmentSummary | null;
  readonly machines: ReadonlyArray<HubEnvironmentSummary>;
  readonly defaultId: EnvironmentId | null;
};

/** The machine that will run a new Thread on a Hub: picked, else the Hub's default; null: unknown. */
export function newThreadMachine(
  placement: NewThreadPlacementView | null,
): HubEnvironmentSummary | null {
  if (placement === null) return null;
  return (
    placement.placed ??
    placement.machines.find((candidate) => candidate.id === placement.defaultId) ??
    null
  );
}

/**
 * The name the new-thread screen's «on …» control gives on a Hub: the machine that will run the
 * Thread (`newThreadMachine`); the Hub's own name only while that machine is unknown.
 */
export function newThreadMachineLabel(
  placement: NewThreadPlacementView | null,
  hubLabel: string,
): string {
  return newThreadMachine(placement)?.name ?? hubLabel;
}
