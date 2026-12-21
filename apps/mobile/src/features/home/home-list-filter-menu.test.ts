import type { SpaceSelection } from "@t3tools/client-runtime/spaces/space-selection";
import { EnvironmentId, SpaceId } from "@t3tools/contracts";
import { describe, expect, it } from "vite-plus/test";

import type { WorkspaceEnvironment } from "../../state/workspaceModel";
import {
  activeSpaceMenu,
  activeSpacePick,
  buildHomeListFilterMenuItems,
  homeListFilterEnvironments,
  spaceChoiceOf,
} from "./home-list-filter-menu";

const hub = { environmentId: EnvironmentId.make("hub"), environmentLabel: "Hub" };
const acme = SpaceId.make("space-acme");
const personal = SpaceId.make("space-personal");

const selection = (pending: { readonly acme?: number; readonly personal?: number }) =>
  ({
    view: {
      spaces: [
        {
          id: acme,
          kind: "organization",
          name: "Acme",
          ...(pending.acme === undefined ? {} : { pendingGrants: pending.acme }),
        },
        {
          id: personal,
          kind: "personal",
          name: "Personal",
          ...(pending.personal === undefined ? {} : { pendingGrants: pending.personal }),
        },
      ],
      canCreateOrganization: false,
    },
    currentSpaceId: acme,
    loadFailed: false,
  }) as unknown as SpaceSelection;

const spaceTitles = (choice: ReturnType<typeof spaceChoiceOf>) =>
  choice === null ? [] : activeSpaceMenu(choice, 1).actions.map((action) => action.title);

describe("the Space selector on mobile", () => {
  it("shows beside each Space the loans waiting there for the viewer", () => {
    expect(spaceTitles(spaceChoiceOf(hub, selection({ acme: 2, personal: 1 })))).toEqual([
      "Acme · 2 loans waiting",
      "Personal · 1 loan waiting",
    ]);
  });

  it("shows no count where the directory gives none (the viewer does not decide there)", () => {
    expect(spaceTitles(spaceChoiceOf(hub, selection({ personal: 0 })))).toEqual([
      "Acme",
      "Personal",
    ]);
  });

  it("lists nothing for a Hub without a directory", () => {
    expect(spaceChoiceOf(hub, undefined)).toBeNull();
  });
});

describe("the active Space in the thread list header", () => {
  const choice = spaceChoiceOf(hub, selection({}))!;

  it("names the active Space and marks it in the menu", () => {
    const menu = activeSpaceMenu(choice, 1);
    expect(menu.label).toBe("Acme");
    expect(menu.accessibilityLabel).toBe("Switch Space");
    expect(menu.actions.map((action) => action.state)).toEqual(["on", "off"]);
  });

  it("names the Hub when several Hubs each have their own Space", () => {
    expect(activeSpaceMenu(choice, 2).accessibilityLabel).toBe("Switch Space · Hub");
  });

  it("falls back to the first Space when the Hub names none, as web does", () => {
    expect(activeSpaceMenu({ ...choice, currentSpaceId: null }, 1).label).toBe("Acme");
  });

  it("switches to the picked Space, and offers Create organization only where allowed", () => {
    expect(activeSpacePick(choice, "space:1")).toEqual({ type: "space", spaceId: personal });
    expect(activeSpacePick(choice, "space:9")).toBeNull();
    expect(activeSpaceMenu(choice, 1).actions.some((a) => a.id === "create")).toBe(false);
    const creator = { ...choice, canCreateOrganization: true };
    expect(activeSpaceMenu(creator, 1).actions.at(-1)?.title).toBe("Create organization");
    expect(activeSpacePick(creator, "create")).toEqual({ type: "create" });
  });

  it("leaves the thread filter to Environment and Project", () => {
    const items = buildHomeListFilterMenuItems({
      environments: [],
      projects: [{ key: "p", label: "Project P" }],
      selectedEnvironmentId: null,
      selectedProjectKey: null,
      onEnvironmentChange: () => undefined,
      onProjectChange: () => undefined,
    });
    expect(items.map((item) => item.title)).toEqual(["Environment", "Project"]);
  });
});

function environment(
  environmentId: string,
  environmentLabel: string,
  isEnabled: boolean,
): WorkspaceEnvironment {
  return {
    environmentId: EnvironmentId.make(environmentId),
    environmentLabel,
    displayUrl: "",
    isEnabled,
    connectionState: isEnabled ? "connected" : "available",
    connectionError: null,
    connectionErrorTraceId: null,
  };
}

it("offers only switched-on environments, sorted by label", () => {
  expect(
    homeListFilterEnvironments([
      environment("env-studio", "Studio", true),
      environment("env-laptop", "Laptop", false),
      environment("env-desk", "Desk", true),
    ]),
  ).toEqual([
    { environmentId: "env-desk", label: "Desk", connectionState: "connected" },
    { environmentId: "env-studio", label: "Studio", connectionState: "connected" },
  ]);
});
