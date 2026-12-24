import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, it } from "@effect/vitest";
import {
  EnvironmentId,
  ProviderDriverKind,
  ProviderInstanceId,
  type ProviderInstallState,
  type ServerSettings,
} from "@t3tools/contracts";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Stream from "effect/Stream";
import { TestClock } from "effect/testing";

import * as ServerConfig from "../config.ts";
import type { JoinedHubState } from "../environments/joinedHubState.ts";
import { ServerSettingsService } from "../serverSettings.ts";
import * as AntigravityInstallation from "./AntigravityInstallation.ts";
import { provideAntigravityOnJoinedMachine } from "./JoinedMachineProviders.ts";
import { enabledByDefaultOf } from "./providerDefaults.ts";

const joined: JoinedHubState = {
  hubUrl: "https://hub.example",
  hubEnvironmentId: EnvironmentId.make("hub"),
  environmentId: EnvironmentId.make("machine"),
  name: "Machine",
  joinedAt: "2026-01-01T00:00:00.000Z",
};
const antigravityId = ProviderInstanceId.make("antigravity");
const idle: ProviderInstallState = {
  driver: ProviderDriverKind.make("antigravity"),
  operationId: null,
  phase: "idle",
  downloadedBytes: 0,
  totalBytes: null,
  version: null,
  installedVersion: null,
  canRemove: false,
  message: null,
};

/** How many installs started at once, and after each half hour that followed. */
const installsOf = Effect.fn("installsOf")(function* (input: {
  readonly joinedHub?: JoinedHubState;
  readonly installed?: boolean;
  /** Whether a started install leaves Antigravity on the machine. */
  readonly installs?: boolean;
  readonly settings?: Partial<ServerSettings>;
}) {
  const config = yield* ServerConfig.ServerConfig;
  let present = input.installed === true;
  let started = 0;
  const missing = new AntigravityInstallation.AntigravityInstallationError({
    operation: "resolve",
    detail: "missing",
  });
  const installation = AntigravityInstallation.AntigravityInstallation.of({
    managedDirectory: "/unused",
    supported: true,
    resolve: () =>
      Effect.suspend(() =>
        present
          ? Effect.succeed({
              executablePath: "/bin/agy",
              source: "path" as const,
              version: "1.6.3",
              managedVersionDirectory: null,
            })
          : Effect.fail(missing),
      ),
    acquire: () => Effect.die("unused"),
    compatibility: () => Effect.undefined,
    resolveCompatiblePath: () => Effect.succeed(null),
    start: Effect.sync(() => {
      started += 1;
      present = input.installs !== false;
      return idle;
    }),
    cancel: () => Effect.succeed(idle),
    state: Effect.succeed(idle),
    changes: Stream.empty,
    latestVersion: Effect.succeed(null),
    latestVersionChanges: Stream.empty,
    checkForUpdate: Effect.void,
    fetchChannelVersion: Effect.succeed(null),
    invalidateUpdateCheck: Effect.void,
    remove: () => Effect.void,
  });
  return yield* Effect.gen(function* () {
    yield* provideAntigravityOnJoinedMachine;
    const counts: Array<number> = [];
    for (const wait of ["1 second", "30 minutes", "30 minutes"] as const) {
      yield* TestClock.adjust(wait);
      counts.push(started);
    }
    return counts;
  }).pipe(
    Effect.scoped,
    Effect.provideService(AntigravityInstallation.AntigravityInstallation, installation),
    Effect.provideService(ServerConfig.ServerConfig, { ...config, joinedHub: input.joinedHub }),
    Effect.provide(ServerSettingsService.layerTest(input.settings ?? {})),
  );
});

const layer = ServerConfig.layerTest(process.cwd(), { prefix: "t3-joined-providers-" }).pipe(
  Layer.provideMerge(NodeServices.layer),
);

it.layer(layer)("Antigravity on a joined machine", (it) => {
  it.effect("is installed once where the machine lacks it", () =>
    Effect.gen(function* () {
      assert.deepStrictEqual(yield* installsOf({ joinedHub: joined }), [1, 1, 1]);
    }),
  );

  it.effect("is tried again after an install that did not finish", () =>
    Effect.gen(function* () {
      assert.deepStrictEqual(yield* installsOf({ joinedHub: joined, installs: false }), [1, 2, 3]);
    }),
  );

  it.effect("is left alone where the machine has it, turned it off or names its own", () =>
    Effect.gen(function* () {
      const instance = (value: object) => ({
        providerInstances: {
          [antigravityId]: { driver: ProviderDriverKind.make("antigravity"), ...value },
        },
      });
      for (const input of [
        { installed: true },
        { settings: instance({ enabled: false }) },
        { settings: instance({ enabled: true, config: { binaryPath: "/opt/agy" } }) },
      ]) {
        assert.deepStrictEqual(yield* installsOf({ joinedHub: joined, ...input }), [0, 0, 0]);
      }
    }),
  );

  it.effect("is not installed by a Hub, a Sandbox or the host of a dedicated Sandbox", () =>
    Effect.gen(function* () {
      for (const input of [
        {},
        { joinedHub: { ...joined, sandboxed: true } },
        { joinedHub: { ...joined, mode: "dedicated" as const, spaceId: "space" } },
      ]) {
        assert.deepStrictEqual(yield* installsOf(input), [0, 0, 0]);
      }
    }),
  );
});

it("a joined machine turns Antigravity on by default; a Sandbox says so by its image", () => {
  assert.deepStrictEqual([...enabledByDefaultOf({}, undefined)], []);
  assert.deepStrictEqual([...enabledByDefaultOf({}, joined)], ["antigravity"]);
  assert.deepStrictEqual([...enabledByDefaultOf({}, { ...joined, sandboxed: true })], []);
  assert.deepStrictEqual(
    [...enabledByDefaultOf({ T3CODE_DEFAULT_PROVIDERS: "antigravity" }, joined)],
    ["antigravity"],
  );
});
