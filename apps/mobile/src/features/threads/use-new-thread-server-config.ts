import type { EnvironmentProject } from "@t3tools/client-runtime/state/shell";
import type { ServerConfig } from "@t3tools/contracts";

import { useHubPlacementList } from "../../state/hubEnvironments";
import { useSpaceSelections } from "../../state/spaces";
import { useHubConnection } from "../../state/use-remote-environment-registry";
import { hubNewThreadProviders } from "./hub-new-thread-providers";

/**
 * The project's environment config with the providers a new Thread there can use. On the Hub they
 * are the providers of the machine it will run on (`hubNewThreadProviders`); elsewhere, the config.
 */
export function useNewThreadServerConfig(input: {
  readonly config: ServerConfig | null;
  readonly project: EnvironmentProject | null;
  readonly active: boolean;
}): ServerConfig | null {
  const { config, project } = input;
  const hub = useHubConnection();
  const onHub = config !== null && project !== null && hub?.environmentId === project.environmentId;
  const placement = useHubPlacementList(onHub && input.active);
  const selections = useSpaceSelections();
  if (!onHub || config === null || project === null) return config;
  const view = selections.get(project.environmentId)?.view;
  // A Project from before Spaces is the Owner's Personal space's, as the Hub claims it.
  const spaceId = project.spaceId ?? (view?.isOwner === true ? view.personalSpaceId : null);
  return {
    ...config,
    providers: hubNewThreadProviders({
      providers: config.providers,
      environments: placement.environments,
      spaceId,
      preferredEnvironmentId: project.preferredEnvironmentId ?? null,
      userId: view?.userId ?? null,
      sandboxesUnavailable: placement.sandboxesUnavailable,
    }),
  };
}
