import { describe, expect, it } from "vite-plus/test";
import { mSource, type Msg } from "gt-react";

import { findSettingsSection } from "./settingsModals";
import {
  filterAvailableSettingsSearchItems,
  getSettingsSearchTargetScope,
  isSettingsSearchScopeAvailable,
  searchSettings,
  SETTINGS_SEARCH_ITEMS,
  type SettingsSearchItem,
} from "./settingsSearch";

const ITEMS: ReadonlyArray<SettingsSearchItem> = [
  {
    id: "word-wrap",
    title: "Word wrap",
    modal: "user",
    section: "general",
    searchTerms: ["long lines in code previews"],
  },
  {
    id: "network-access",
    title: "Network access",
    modal: "user",
    section: "machines",
    searchTerms: ["remote pairing backend"],
  },
  {
    id: "providers",
    title: "Providers",
    modal: "platform",
    section: "hub-machine",
    subsection: "providers",
    searchTerms: ["claude codex agents"],
  },
  {
    id: "provider-updates",
    title: "Update checks",
    modal: "user",
    section: "general",
  },
  {
    id: "automatic-updates",
    title: "Automatic updates",
    modal: "user",
    section: "general",
  },
];

describe("searchSettings", () => {
  it("matches titles, sections, and remembered setting details", () => {
    expect(searchSettings("word", ITEMS).map((item) => item.id)).toEqual(["word-wrap"]);
    expect(searchSettings("network", ITEMS).map((item) => item.id)).toEqual(["network-access"]);
    expect(searchSettings("machines", ITEMS).map((item) => item.id)).toEqual(["network-access"]);
    expect(searchSettings("claude", ITEMS).map((item) => item.id)).toEqual(["providers"]);
    expect(searchSettings("long lines", ITEMS).map((item) => item.id)).toEqual(["word-wrap"]);
    const spanish = (message: string | Msg) =>
      message === "Word wrap" ? "Ajuste de línea" : mSource(message);
    expect(searchSettings("ajuste", ITEMS, spanish).map((item) => item.id)).toEqual(["word-wrap"]);
    for (const query of ["fallback", "fallback agent", "fallback model"]) {
      expect(searchSettings(query)[0]).toMatchObject({
        id: "fallback-model",
        modal: "platform",
        section: "hub-defaults",
        subsection: "threads",
        scope: "environment-defaults",
      });
    }
  });

  it("puts secret providers in Platform, in search only when an environment enables them", () => {
    expect(SETTINGS_SEARCH_ITEMS.find((item) => item.id === "secret-providers")).toMatchObject({
      modal: "platform",
      section: "secret-providers",
    });
    expect(findSettingsSection("platform", "secret-providers")).toBeDefined();
    for (const enabled of [false, true]) {
      const searchIds = searchSettings(
        "1password",
        filterAvailableSettingsSearchItems({
          hasEnvironment: true,
          hasProviderSettingsEnvironment: true,
          canManageLocalBackend: false,
          isWslSettingsRowVisible: false,
          hasThreadAutoSettlement: false,
          hasSecretProvidersEnvironment: enabled,
        }),
      ).map((item) => item.id);
      expect(searchIds.includes("secret-providers")).toBe(enabled);
    }
  });

  it("finds MCP servers only when an environment has servers or the Labs MCP gateway on", () => {
    for (const enabled of [false, true]) {
      const searchIds = searchSettings(
        "mcp servers",
        filterAvailableSettingsSearchItems({
          hasEnvironment: true,
          hasProviderSettingsEnvironment: true,
          canManageLocalBackend: false,
          isWslSettingsRowVisible: false,
          hasThreadAutoSettlement: false,
          hasMcpGatewayEnvironment: enabled,
        }),
      ).map((item) => item.id);
      expect(searchIds.includes("mcp-servers")).toBe(enabled);
    }
  });

  it("finds the Scheduled tasks page", () => {
    expect(searchSettings("scheduled tasks")[0]).toMatchObject({
      id: "scheduled-tasks",
      modal: "space",
      section: "scheduled-tasks",
    });
  });

  it("finds settings by the section heading they sit under", () => {
    const ids = (query: string) => searchSettings(query).map((item) => item.id);
    expect(ids("creation")).toEqual(
      expect.arrayContaining([
        "storage-worktrees-location",
        "worktree-submodules",
        "start-from-origin",
      ]),
    );
    expect(ids("confirmations")).toEqual(
      expect.arrayContaining(["unpin-confirmation", "terminal-close-confirmation"]),
    );
  });

  it("matches query words across fields and ranks the strongest result first", () => {
    expect(searchSettings("pairing remote", ITEMS).map((item) => item.id)).toEqual([
      "network-access",
    ]);
    expect(
      searchSettings("remote pairing")
        .slice(0, 2)
        .map((item) => item.id),
    ).toEqual(["network-access", "connections-environment"]);
  });

  it("hides settings whose controls are unavailable", () => {
    const available = filterAvailableSettingsSearchItems({
      hasEnvironment: false,
      hasProviderSettingsEnvironment: false,
      canManageLocalBackend: false,
      isWslSettingsRowVisible: false,
      hasThreadAutoSettlement: false,
    });

    const gatedIds = new Set<string>([
      "follow-change-request-templates",
      "git-fetch-interval",
      "network-access",
      "provider-health-check-interval",
      "source-control-writer-model",
      "review-guide-model",
      "review-guide-instructions",
      "source-control-writing-style",
      "tailscale-https",
      "wsl-backend",
      "auto-settle-inactive-threads",
      "auto-settle-merged-threads",
      "days-before-auto-settle",
    ]);
    expect(available.map((item) => item.id).filter((id) => gatedIds.has(id))).toEqual([]);
  });

  it("finds keybinding commands by label, command id, and default key", () => {
    expect(searchSettings("toggle sidebar")[0]?.id).toBe("keybinding-sidebar.toggle");
    expect(searchSettings("sidebar.toggle")[0]?.id).toBe("keybinding-sidebar.toggle");
    expect(searchSettings("mod+b")[0]?.id).toBe("keybinding-sidebar.toggle");
    expect(searchSettings("copy link")[0]).toMatchObject({
      id: "keybinding-thread.copyReference",
      modal: "user",
      section: "keybindings",
    });
  });

  it("opens Labs search results under All environments", () => {
    const labsItems = filterAvailableSettingsSearchItems({
      hasEnvironment: true,
      hasProviderSettingsEnvironment: true,
      canManageLocalBackend: true,
      isWslSettingsRowVisible: true,
      hasThreadAutoSettlement: true,
      hasPrimaryEnvironment: true,
      hasFastWorktreeCheckoutEnvironment: true,
      hasTextGeneratorsEnvironment: true,
      hasSecretProvidersEnvironment: true,
      hasMcpGatewayEnvironment: true,
    }).filter((item) => item.modal === "platform" && item.section === "labs");

    const blockedInAllScope = labsItems
      .filter(
        (item) =>
          !isSettingsSearchScopeAvailable(getSettingsSearchTargetScope(item.id)!.scope, "all"),
      )
      .map((item) => item.id);

    expect(blockedInAllScope).toEqual(["worktree-fast-checkout"]);
  });

  it("opens commit and pull request writing targets from project and checkout scopes", () => {
    for (const id of ["source-control-writing-style", "follow-change-request-templates"]) {
      const scope = getSettingsSearchTargetScope(id)!.scope;
      expect(isSettingsSearchScopeAvailable(scope, "project")).toBe(true);
      expect(isSettingsSearchScopeAvailable(scope, "checkout")).toBe(true);
    }
  });
});
