import type { SpaceSelection } from "@t3tools/client-runtime/spaces/space-selection";
import type { EnvironmentProject } from "@t3tools/client-runtime/state/shell";
import { scopeProjectRef } from "@t3tools/client-runtime/environment";
import type {
  EnvironmentId,
  HubEnvironmentSummary,
  ProjectId,
  ServerConfig,
  ServerProvider,
  SpaceId,
} from "@t3tools/contracts";

import {
  hubNewThreadPlacement,
  hubNewThreadProviders,
  hubThreadProviders,
  withHubAiAccounts,
} from "../features/threads/hub-thread-providers";
import { appAtomRegistry } from "./atom-registry";
import { useProject } from "./entities";
import {
  loadHubPlacementList,
  readHubEnvironments,
  useHubEnvironmentChoice,
  useHubPlacementList,
} from "./hubEnvironments";
import { useAiAccountPicker } from "./use-ai-account-picker";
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
  readonly chosenEnvironmentId?: EnvironmentId | undefined;
}): ReadonlyArray<ServerProvider> {
  return hubNewThreadProviders({
    providers: input.providers,
    environments: input.environments,
    spaceId: newThreadSpaceId(input.project, input.selection),
    preferredEnvironmentId: input.project?.preferredEnvironmentId ?? null,
    userId: input.selection?.view?.userId ?? null,
    sandboxesUnavailable: input.sandboxesUnavailable,
    chosenEnvironmentId: input.chosenEnvironmentId,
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
  chosenEnvironmentId?: EnvironmentId,
) => ServerConfig | null {
  const hub = useHubConnection();
  const placement = useHubPlacementList(active && hub !== null);
  const selections = useSpaceSelections();
  return (config, environmentId, project, chosenEnvironmentId) => {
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
        chosenEnvironmentId,
      }),
    };
  };
}

/** Where a new Thread on the Hub will run, and the machines the User may pick from. */
export interface NewThreadPlacement {
  readonly machines: ReadonlyArray<HubEnvironmentSummary>;
  /** The User's pick, else the Hub's default; null when it could run nowhere. */
  readonly placed: HubEnvironmentSummary | null;
  /** The machine the Hub would pick itself. */
  readonly defaultId: EnvironmentId | null;
  readonly chosen: boolean;
  readonly spaceId: SpaceId | null;
}

/**
 * Where a new Thread draft runs on the Hub, as web's `useDraftPlacement`: the machine the User
 * picked for the draft (`chooseHubEnvironment`), else the Hub's default. Null off the Hub.
 */
export function useNewThreadPlacement(input: {
  readonly environmentId: EnvironmentId | null;
  readonly project: NewThreadProject | null;
  readonly draftKey: string | null;
  readonly active: boolean;
}): NewThreadPlacement | null {
  const hub = useHubConnection();
  const onHub = input.environmentId !== null && hub?.environmentId === input.environmentId;
  const list = useHubPlacementList(onHub && input.active);
  const selections = useSpaceSelections();
  const chosenId = useHubEnvironmentChoice(input.draftKey);
  if (!onHub || input.environmentId === null) return null;
  const selection = selections.get(input.environmentId);
  const spaceId = newThreadSpaceId(input.project, selection);
  const decided = hubNewThreadPlacement({
    environments: list.environments,
    spaceId,
    preferredEnvironmentId: input.project?.preferredEnvironmentId ?? null,
    userId: selection?.view?.userId ?? null,
    sandboxesUnavailable: list.sandboxesUnavailable,
    chosenEnvironmentId: chosenId,
  });
  return {
    machines: decided.machines,
    placed: list.environments.find((machine) => machine.id === decided.placedId) ?? null,
    defaultId: decided.defaultId,
    chosen: chosenId !== undefined,
    spaceId: spaceId as SpaceId | null,
  };
}

/**
 * The new Thread's config as `useNewThreadConfigResolver` makes it, on the machine the User
 * picked for `draftKey` if any, and narrowed by the User's AI accounts there, as web does.
 */
export function useNewThreadServerConfig(input: {
  readonly config: ServerConfig | null;
  readonly environmentId: EnvironmentId | null;
  readonly project: NewThreadProject | null;
  readonly active: boolean;
  readonly draftKey?: string | null;
}): ServerConfig | null {
  const placement = useNewThreadPlacement({
    environmentId: input.environmentId,
    project: input.project,
    draftKey: input.draftKey ?? null,
    active: input.active,
  });
  const picker = useAiAccountPicker({
    environmentId: placement === null ? null : input.environmentId,
    spaceId: placement?.spaceId,
    threadEnvironmentId: placement?.placed?.id ?? null,
  });
  const config = useNewThreadConfigResolver(input.active)(
    input.config,
    input.environmentId,
    input.project,
    placement?.chosen === true ? placement.placed?.id : undefined,
  );
  if (placement === null || config === null) return config;
  return { ...config, providers: withHubAiAccounts(config.providers, picker) };
}

/**
 * The config of an existing Thread's environment, its providers those of the machine that runs
 * the Thread on the Hub (`hubThreadProviders`), narrowed by the User's AI accounts there;
 * elsewhere, the config.
 */
export function useThreadServerConfig(
  config: ServerConfig | null,
  thread:
    | (ThreadPlacement & {
        readonly environmentId: EnvironmentId;
        readonly projectId: ProjectId;
      })
    | null,
): ServerConfig | null {
  const hub = useHubConnection();
  const onHub = config !== null && thread !== null && hub?.environmentId === thread.environmentId;
  const placement = useHubPlacementList(onHub);
  const project = useProject(
    onHub && thread !== null ? scopeProjectRef(thread.environmentId, thread.projectId) : null,
  );
  const picker = useAiAccountPicker({
    environmentId: onHub && thread !== null ? thread.environmentId : null,
    spaceId: project?.spaceId ?? null,
    threadEnvironmentId: thread?.activeEnvironmentId ?? null,
  });
  if (!onHub || config === null || thread === null) return config;
  return {
    ...config,
    providers: withHubAiAccounts(
      hubThreadProviders({
        providers: config.providers,
        environments: placement.environments,
        activeEnvironmentId: thread.activeEnvironmentId,
      }),
      picker,
    ),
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
