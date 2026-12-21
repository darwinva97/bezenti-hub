import { pendingGrantsOf } from "@t3tools/client-runtime/grants-view";
import type { SpaceSelection } from "@t3tools/client-runtime/spaces/space-selection";
import type { EnvironmentId, SpaceId } from "@t3tools/contracts";
import * as Arr from "effect/Array";
import * as Order from "effect/Order";

import { msg } from "gt-react-native";

import type { AppBarMenuItem } from "../../components/ui/AppBar.types";
import { m, type MessageResolver } from "../../i18n/messages";
import type { WorkspaceEnvironment } from "../../state/workspaceModel";

export interface HomeListFilterMenuEnvironment {
  readonly environmentId: EnvironmentId;
  readonly label: string;
}

/** A Hub's Spaces and the one new Projects and Threads go to there. */
export interface HomeListSpaceChoice {
  readonly environmentId: EnvironmentId;
  readonly environmentLabel: string;
  readonly spaces: ReadonlyArray<{
    readonly id: SpaceId;
    readonly name: string;
    /** Loans waiting for the viewer to decide there (Grants ticket 12); only where they decide. */
    readonly pendingGrants?: number;
  }>;
  readonly currentSpaceId: SpaceId | null;
  /** Any signed-in User may create an Organization there (ticket 18). */
  readonly canCreateOrganization?: boolean;
}

/**
 * A Hub's Space selector entry from its Space directory: each Space with the loans waiting there
 * for the viewer; null when the Hub lists no Space for them.
 */
export function spaceChoiceOf(
  hub: { readonly environmentId: EnvironmentId; readonly environmentLabel: string },
  selection: SpaceSelection | undefined,
): HomeListSpaceChoice | null {
  const view = selection?.view;
  if (view == null || view.spaces.length === 0) return null;
  const pending = pendingGrantsOf(view).bySpace;
  return {
    environmentId: hub.environmentId,
    environmentLabel: hub.environmentLabel,
    spaces: view.spaces.map((space) => {
      const waiting = pending.get(space.id);
      return waiting === undefined
        ? { id: space.id, name: space.name }
        : { id: space.id, name: space.name, pendingGrants: waiting };
    }),
    currentSpaceId: selection?.currentSpaceId ?? null,
    canCreateOrganization: view.canCreateOrganization,
  };
}

/** A Space as the selector names it: with «· 2 loans waiting» when loans wait for the viewer. */
export function spaceChoiceTitle(space: HomeListSpaceChoice["spaces"][number]): string {
  const waiting = space.pendingGrants ?? 0;
  return waiting > 0
    ? `${space.name} · ${waiting} ${waiting === 1 ? "loan" : "loans"} waiting`
    : space.name;
}

/** The Space switcher of one Hub, shown in the thread list header with the active Space's name. */
export interface ActiveSpaceMenu {
  readonly label: string;
  readonly accessibilityLabel: string;
  readonly actions: ReadonlyArray<{
    readonly id: string;
    readonly title: string;
    readonly state?: "on" | "off";
  }>;
}

const CREATE_ORGANIZATION_ACTION = "create";

/**
 * The active Space's name ("No Space" when none), and a menu of the Hub's Spaces to switch to.
 * With several Hubs each switcher names its Hub. Action ids carry indexes, since Space ids may
 * contain ":".
 */
export function activeSpaceMenu(choice: HomeListSpaceChoice, choiceCount: number): ActiveSpaceMenu {
  // As web: a Hub that names no current Space puts new work in its first one.
  const current =
    choice.spaces.find((space) => space.id === choice.currentSpaceId) ?? choice.spaces[0];
  return {
    label: current?.name ?? "No Space",
    accessibilityLabel:
      choiceCount > 1 ? `Switch Space · ${choice.environmentLabel}` : "Switch Space",
    actions: [
      ...choice.spaces.map((space, index) => ({
        id: `space:${index}`,
        title: spaceChoiceTitle(space),
        state: space.id === current?.id ? ("on" as const) : ("off" as const),
      })),
      ...(choice.canCreateOrganization === true
        ? [{ id: CREATE_ORGANIZATION_ACTION, title: "Create organization" }]
        : []),
    ],
  };
}

/** What an `activeSpaceMenu` action picks. */
export function activeSpacePick(
  choice: HomeListSpaceChoice,
  actionId: string,
): { readonly type: "space"; readonly spaceId: SpaceId } | { readonly type: "create" } | null {
  if (actionId === CREATE_ORGANIZATION_ACTION) return { type: "create" };
  const match = /^space:(\d+)$/u.exec(actionId);
  const space = match ? choice.spaces[Number(match[1])] : undefined;
  return space === undefined ? null : { type: "space", spaceId: space.id };
}

export function homeListFilterEnvironments(environments: ReadonlyArray<WorkspaceEnvironment>) {
  return Arr.sort(
    environments
      .filter((environment) => environment.isEnabled)
      .map((environment) => ({
        environmentId: environment.environmentId,
        label: environment.environmentLabel,
        connectionState: environment.connectionState,
      })),
    Order.mapInput(Order.String, (environment: { readonly label: string }) => environment.label),
  );
}

export interface HomeListFilterMenuProject {
  readonly key: string;
  readonly label: string;
}

export function buildHomeListFilterMenuItems(
  props: {
    readonly environments: ReadonlyArray<HomeListFilterMenuEnvironment>;
    readonly projects: ReadonlyArray<HomeListFilterMenuProject>;
    readonly selectedEnvironmentId: EnvironmentId | null;
    readonly selectedProjectKey: string | null;
    readonly onEnvironmentChange: (environmentId: EnvironmentId | null) => void;
    readonly onProjectChange: (projectKey: string | null) => void;
  },
  resolve: MessageResolver = m,
): AppBarMenuItem[] {
  const items: AppBarMenuItem[] = [
    {
      id: "environment",
      title: resolve(msg("Environment", { $context: "filter menu heading" })),
      items: [
        {
          id: "environment:all",
          title: resolve(msg("All environments")),
          subtitle: resolve(msg("Show threads from every environment")),
          selected: props.selectedEnvironmentId === null,
          onPress: () => props.onEnvironmentChange(null),
        },
        ...props.environments.map((environment) => ({
          id: `environment:${environment.environmentId}`,
          title: environment.label,
          selected: props.selectedEnvironmentId === environment.environmentId,
          onPress: () => props.onEnvironmentChange(environment.environmentId),
        })),
      ],
    },
  ];

  if (props.projects.length > 0) {
    items.push({
      id: "project",
      title: resolve(msg("Project", { $context: "filter menu heading" })),
      items: [
        {
          id: "project:all",
          title: resolve(msg("All projects")),
          subtitle: resolve(msg("Show threads from every project")),
          selected: props.selectedProjectKey === null,
          onPress: () => props.onProjectChange(null),
        },
        ...props.projects.map((project) => ({
          id: `project:${project.key}`,
          title: project.label,
          selected: props.selectedProjectKey === project.key,
          onPress: () => props.onProjectChange(project.key),
        })),
      ],
    });
  }

  return items;
}
