import type { SpaceSelection } from "@t3tools/client-runtime/spaces/space-selection";
import type { EnvironmentProject } from "@t3tools/client-runtime/state/shell";
import type {
  EnvironmentId,
  HubEnvironmentSummary,
  ServerConfig,
  ServerProvider,
} from "@t3tools/contracts";

import {
  hubNewThreadProviders,
  hubThreadProviders,
} from "../features/threads/hub-thread-providers";
import { appAtomRegistry } from "./atom-registry";
import { loadHubPlacementList, readHubEnvironments, useHubPlacementList } from "./hubEnvironments";
import { environmentServerConfigsAtom } from "./server";
import { readSpaceSelection, useSpaceSelections } from "./spaces";
import { hubConnectionAtom, useHubConnection } from "./use-remote-environment-registry";

type NewThreadProject = Pick<EnvironmentProject, "spaceId" | "preferredEnvironmentId">;
type ThreadPlacement = { readonly activeEnvironmentId?: EnvironmentId | null | undefined };

/**
 * The Space a new Thread of the Project is claimed in: the Project's, or for one from before
 * Spaces the Owner's Personal space, as the Hub claims it. Without a Project, the current Space.
 */
function newThreadSpaceId(project: NewThreadProject | null, selection: SpaceSelection | undefined) {
  if (project === null) return selection?.currentSpaceId ?? null;
  const view = selection?.view;
  return project.spaceId ?? (view?.isOwner === true ? view.personalSpaceId : null);
}

function newThreadProvidersOnHub(input: {
  readonly providers: ReadonlyArray<ServerProvider>;
  readonly project: NewThreadProject | null;
  readonly selection: SpaceSelection | undefined;
  readonly environments: ReadonlyArray<HubEnvironmentSummary>;
  readonly sandboxesUnavailable: string | null;
}): ReadonlyArray<ServerProvider> {
  return hubNewThreadProviders({
    providers: input.providers,
    environments: input.environments,
    spaceId: newThreadSpaceId(input.project, input.selection),
    preferredEnvironmentId: input.project?.preferredEnvironmentId ?? null,
    userId: input.selection?.view?.userId ?? null,
    sandboxesUnavailable: input.sandboxesUnavailable,
  });
}

/**
 * Turns the config of the environment a new Thread is created in into one whose providers are
 * those the Thread can use: on the Hub, the machine's it will run on (`hubNewThreadProviders`);
 * elsewhere, the config. The Hub's machine list is kept fresh only while `active`.
 */
export function useNewThreadConfigResolver(
  active: boolean,
): (
  config: ServerConfig | null,
  environmentId: EnvironmentId | null,
  project: NewThreadProject | null,
) => ServerConfig | null {
  const hub = useHubConnection();
  const placement = useHubPlacementList(active && hub !== null);
  const selections = useSpaceSelections();
  return (config, environmentId, project) => {
    if (config === null || environmentId === null || hub?.environmentId !== environmentId) {
      return config;
    }
    return {
      ...config,
      providers: newThreadProvidersOnHub({
        providers: config.providers,
        project,
        selection: selections.get(environmentId),
        environments: placement.environments,
        sandboxesUnavailable: placement.sandboxesUnavailable,
      }),
    };
  };
}

/** The new Thread's config as `useNewThreadConfigResolver` makes it. */
export function useNewThreadServerConfig(input: {
  readonly config: ServerConfig | null;
  readonly environmentId: EnvironmentId | null;
  readonly project: NewThreadProject | null;
  readonly active: boolean;
}): ServerConfig | null {
  return useNewThreadConfigResolver(input.active)(input.config, input.environmentId, input.project);
}

/**
 * The config of an existing Thread's environment, its providers those of the machine that runs
 * the Thread on the Hub (`hubThreadProviders`); elsewhere, the config.
 */
export function useThreadServerConfig(
  config: ServerConfig | null,
  thread: (ThreadPlacement & { readonly environmentId: EnvironmentId }) | null,
): ServerConfig | null {
  const hub = useHubConnection();
  const onHub = config !== null && thread !== null && hub?.environmentId === thread.environmentId;
  const placement = useHubPlacementList(onHub);
  if (!onHub || config === null || thread === null) return config;
  return {
    ...config,
    providers: hubThreadProviders({
      providers: config.providers,
      environments: placement.environments,
      activeEnvironmentId: thread.activeEnvironmentId,
    }),
  };
}

/** As `useThreadServerConfig`, outside React, with the Hub's last machine list. */
export function readThreadServerConfig(
  config: ServerConfig,
  environmentId: EnvironmentId,
  thread: ThreadPlacement,
): ServerConfig {
  if (appAtomRegistry.get(hubConnectionAtom)?.environmentId !== environmentId) return config;
  return {
    ...config,
    providers: hubThreadProviders({
      providers: config.providers,
      environments: readHubEnvironments(),
      activeEnvironmentId: thread.activeEnvironmentId,
    }),
  };
}

/** As `useNewThreadServerConfig`'s providers, outside React, with the machine list read afresh. */
export async function loadNewThreadProviders(
  environmentId: EnvironmentId,
  project: NewThreadProject | null,
): Promise<ReadonlyArray<ServerProvider>> {
  const providers = appAtomRegistry.get(environmentServerConfigsAtom).get(environmentId)?.providers;
  if (providers === undefined) return [];
  if (appAtomRegistry.get(hubConnectionAtom)?.environmentId !== environmentId) return providers;
  const placement = await loadHubPlacementList();
  return newThreadProvidersOnHub({
    providers,
    project,
    selection: readSpaceSelection(environmentId),
    environments: placement.environments,
    sandboxesUnavailable: placement.sandboxesUnavailable,
  });
}
