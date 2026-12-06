import {
  type AiAccountId,
  type AiAccountPickerResult,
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
import {
  hubMachineRows,
  hubNewThreadPlacement,
  hubNewThreadProviders,
  hubThreadProviders,
  newThreadMachineLabel,
  withHubAiAccounts,
} from "./hub-thread-providers";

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

describe("the machine a new Thread on a Hub runs on", () => {
  const laptop = machine({ id: EnvironmentId.make("env-laptop"), name: "Laptop" });
  const offline = machine({
    id: EnvironmentId.make("env-offline"),
    name: "Old desktop",
    status: "offline",
  });
  const decide = (chosenEnvironmentId?: EnvironmentId) =>
    hubNewThreadPlacement({
      environments: [laptop, offline],
      spaceId: null,
      preferredEnvironmentId: laptop.id,
      userId: null,
      sandboxesUnavailable: null,
      chosenEnvironmentId,
    });

  it("is the Hub's default until the User picks one, and then the pick", () => {
    expect(decide().placedId).toBe(laptop.id);
    expect(decide(offline.id)).toMatchObject({ defaultId: laptop.id, placedId: offline.id });
  });

  it("offers the providers of the picked machine", () => {
    const withClaude = { ...laptop, providers: dedicated.providers };
    const offered = hubNewThreadProviders({
      providers,
      environments: [withClaude, dedicated],
      spaceId: null,
      preferredEnvironmentId: null,
      userId: null,
      sandboxesUnavailable: null,
      chosenEnvironmentId: withClaude.id,
    });
    expect(offeredModels(offered)).toEqual(["claudeAgent:claudeAgent-model"]);
  });

  it("lists the machines to pick from, one that can't take the Thread saying why", () => {
    const { machines, defaultId } = decide();
    expect(
      hubMachineRows({ machines, defaultId, placedId: laptop.id, providerInstanceId: null }),
    ).toEqual([
      {
        id: laptop.id,
        title: "Laptop",
        subtitle: "Default",
        disabled: false,
        selected: true,
        kind: "desktop",
      },
      {
        id: offline.id,
        title: "Old desktop",
        subtitle: "Offline",
        disabled: true,
        selected: false,
        kind: "desktop",
      },
    ]);
  });

  it("names the machine that will run the Thread, the Hub only while it is unknown", () => {
    const placement = (chosenEnvironmentId?: EnvironmentId) => {
      const decided = decide(chosenEnvironmentId);
      const placed = [laptop, offline].find((m) => m.id === decided.placedId) ?? null;
      return { ...decided, placed };
    };
    expect(newThreadMachineLabel(placement(), "Hub")).toBe("Laptop");
    expect(newThreadMachineLabel(placement(offline.id), "Hub")).toBe("Old desktop");
    expect(newThreadMachineLabel({ placed: null, machines: [], defaultId: null }, "Hub")).toBe(
      "Hub",
    );
    expect(newThreadMachineLabel(null, "Hub")).toBe("Hub");
  });

  it("offers no choice for a single machine the Hub would pick anyway", () => {
    expect(
      hubMachineRows({
        machines: [laptop],
        defaultId: laptop.id,
        placedId: laptop.id,
        providerInstanceId: null,
      }),
    ).toEqual([]);
  });
});

describe("withHubAiAccounts", () => {
  const claude = hubProvider("claudeAgent", { installed: true, auth: { status: "unknown" } });
  const codex = hubProvider("codex", { installed: true, auth: { status: "unknown" } });
  const picker = (accounts: AiAccountPickerResult["accounts"]): AiAccountPickerResult => ({
    applies: true,
    spaceName: "Team",
    accounts,
  });
  const claudeAccount = {
    id: "acct-team-claude" as AiAccountId,
    name: "Team Claude",
    type: "subscription",
    provider: "claude",
    priority: 1,
    models: ["claudeAgent-model"],
  } as const;

  it("leaves out a provider no AI account allowed in the Space serves", () => {
    const offered = withHubAiAccounts([claude, codex], picker([claudeAccount]));
    expect(offeredModels(offered)).toEqual(["claudeAgent:claudeAgent-model"]);
  });

  it("keeps the providers as they are while the accounts are unknown or do not apply", () => {
    expect(withHubAiAccounts([claude, codex], null)).toEqual([claude, codex]);
    const off = { ...picker([]), applies: false };
    expect(offeredModels(withHubAiAccounts([claude, codex], off))).toEqual([
      "claudeAgent:claudeAgent-model",
      "codex:codex-model",
    ]);
  });
});
