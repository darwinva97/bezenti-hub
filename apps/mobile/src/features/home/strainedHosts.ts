import { shownHostPressureKinds } from "@t3tools/client-runtime/host-pressure-dismissals";
import type { EnvironmentId, HostPressure, HostPressureKind } from "@t3tools/contracts";

export type StrainedHost = {
  readonly environmentId: EnvironmentId;
  readonly label: string;
  readonly pressure: HostPressure;
  /** Severe kinds this device has not hidden, most actionable first. */
  readonly kinds: ReadonlyArray<HostPressureKind>;
  readonly canForceStop: boolean;
};

/**
 * The machines to warn about. The usage and force stop cover every User's agents on the Hub
 * machine, so only its Owner is warned.
 */
export function strainedHosts(input: {
  readonly configs: ReadonlyMap<
    EnvironmentId,
    {
      readonly hostPressure?: HostPressure | undefined;
      readonly environment: {
        readonly label: string;
        readonly capabilities: { readonly threadForceStop?: boolean | undefined };
      };
    }
  >;
  readonly presentations: ReadonlyMap<
    EnvironmentId,
    { readonly connection: { readonly phase: string } }
  >;
  readonly selections: ReadonlyMap<
    EnvironmentId,
    { readonly view: { readonly isOwner?: boolean | undefined } | null }
  >;
  readonly dismissals: Parameters<typeof shownHostPressureKinds>[0];
  readonly now: number;
}): ReadonlyArray<StrainedHost> {
  return [...input.configs].flatMap(([environmentId, config]) => {
    if (input.selections.get(environmentId)?.view?.isOwner !== true) return [];
    const pressure = config.hostPressure;
    // A disconnected machine's last sample is stale, not a current warning.
    const connected = input.presentations.get(environmentId)?.connection.phase === "connected";
    if (!connected || pressure === undefined) return [];
    const kinds = shownHostPressureKinds(input.dismissals, { environmentId, pressure }, input.now);
    if (kinds.length === 0) return [];
    return [
      {
        environmentId,
        label: config.environment.label,
        pressure,
        kinds,
        canForceStop: config.environment.capabilities.threadForceStop === true,
      },
    ];
  });
}
