import {
  EnvironmentId,
  HUB_MACHINE_ENVIRONMENT_ID,
  type HubEnvironmentSummary,
  ProviderInstanceId,
  type ServerConfig,
  type ServerProvider,
  SpaceId,
} from "@t3tools/contracts";
import { describe, expect, it } from "vite-plus/test";

import { buildModelOptions } from "../../lib/modelOptions";
import { hubNewThreadProviders, hubThreadProviders } from "./hub-thread-providers";

// What a Hub reports for its own machine, where no agent CLI is installed.
const hubProvider = (instanceId: string, overrides: Partial<ServerProvider> = {}) =>
  ({
    instanceId: ProviderInstanceId.make(instanceId),
    driver: instanceId,
    enabled: true,
    installed: false,
    version: null,
    status: "error",
    auth: { status: "unknown" },
    checkedAt: "2026-12-01T00:00:00.000Z",
    message: "Not found on PATH.",
    models: [{ slug: `${instanceId}-model`, name: `${instanceId} model`, isCustom: false }],
    slashCommands: [],
    skills: [],
    ...overrides,
  }) as unknown as ServerProvider;

const machine = (
  overrides: Partial<HubEnvironmentSummary> & Pick<HubEnvironmentSummary, "id" | "name">,
): HubEnvironmentSummary => ({
  kind: "external",
  mode: "personal",
  ownerUserId: null,
  status: "online",
  registeredAt: "2026-11-01T00:00:00.000Z",
  lastSeenAt: null,
  os: null,
  hostname: null,
  providers: [],
  resources: null,
  runningThreadCount: 0,
  ...overrides,
});

const spaceId = SpaceId.make("space-team");
const dedicated = machine({
  id: EnvironmentId.make("env-dedicated"),
  name: "Team box",
  mode: "dedicated",
  spaceId,
  providers: [
    { instanceId: ProviderInstanceId.make("claudeAgent"), enabled: true, installed: true },
  ],
} as never);
const providers = [
  hubProvider("claudeAgent"),
  hubProvider("codex", { auth: { status: "unauthenticated" } }),
  hubProvider("cursor", { enabled: false }),
];

const offeredModels = (offered: ReadonlyArray<ServerProvider>) =>
  buildModelOptions({ providers: offered } as unknown as ServerConfig, null, undefined, null).map(
    (option) => option.key,
  );

const place = (input: Partial<Parameters<typeof hubNewThreadProviders>[0]>) =>
  hubNewThreadProviders({
    providers,
    environments: [],
    spaceId,
    preferredEnvironmentId: null,
    userId: null,
    sandboxesUnavailable: null,
    ...input,
  });

describe("hubNewThreadProviders", () => {
  it("offers the Hub's enabled providers when it runs no agents and nothing places the Thread", () => {
    expect(offeredModels(providers)).toEqual([]);
    expect(offeredModels(place({}))).toEqual([
      "claudeAgent:claudeAgent-model",
      "codex:codex-model",
    ]);
  });

  it("offers only what the machine the Thread will run on has", () => {
    const offered = place({
      environments: [dedicated],
      preferredEnvironmentId: dedicated.id,
    });
    expect(offeredModels(offered)).toEqual(["claudeAgent:claudeAgent-model"]);
    expect(offered.find((provider) => provider.instanceId === "codex")?.unavailableReason).toBe(
      "Not installed on Team box.",
    );
  });

  it("keeps the Hub machine's own state while it runs Threads", () => {
    const hub = machine({ id: HUB_MACHINE_ENVIRONMENT_ID, name: "Hub machine", kind: "hub" });
    expect(place({ environments: [hub] })).toBe(providers);
  });
});

describe("hubThreadProviders", () => {
  const hub = machine({ id: HUB_MACHINE_ENVIRONMENT_ID, name: "Hub machine", kind: "hub" });
  const running = (activeEnvironmentId: EnvironmentId | null | undefined) =>
    offeredModels(
      hubThreadProviders({ providers, environments: [hub, dedicated], activeEnvironmentId }),
    );

  it("offers what the machine running the Thread has", () => {
    expect(running(dedicated.id)).toEqual(["claudeAgent:claudeAgent-model"]);
  });

  it("does not gate on the Hub machine's own state when the machine is unknown or removed", () => {
    expect(running(EnvironmentId.make("env-gone"))).toEqual([
      "claudeAgent:claudeAgent-model",
      "codex:codex-model",
    ]);
    expect(running(null)).toEqual(["claudeAgent:claudeAgent-model", "codex:codex-model"]);
  });

  it("reads a Thread that names no machine as running on the Hub machine", () => {
    expect(running(undefined)).toEqual([]);
  });
});
