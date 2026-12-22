import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, it } from "@effect/vitest";
import { EnvironmentId, ProviderDriverKind, ProviderInstanceId } from "@t3tools/contracts";
import * as McpProviderSessions from "@t3tools/provider-core/server/McpProviderSessions";
import * as ProviderEventLoggers from "@t3tools/provider-core/server/ProviderEventLoggers";
import * as ProviderLatestVersions from "@t3tools/provider-core/server/ProviderLatestVersions";
import {
  hubFlagsOf,
  type LazyProviderAdapterOptions,
} from "@t3tools/provider-core/server/lazyAdapter";
import * as OpenCodeRuntime from "@t3tools/provider-opencode/server/OpenCodeRuntime";
import * as OpenCodeServerLedger from "@t3tools/provider-opencode/server/OpenCodeServerLedger";
import * as HostProcess from "@t3tools/shared/HostProcess";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as PlatformError from "effect/PlatformError";
import type * as Scope from "effect/Scope";
import { HttpClient, HttpClientResponse } from "effect/http";
import { ChildProcessSpawner } from "effect/process";
import { vi } from "vite-plus/test";

import * as ServerSecretStore from "../auth/ServerSecretStore.ts";
import * as BackgroundPolicy from "../background/BackgroundPolicy.ts";
import * as ServerConfig from "../config.ts";
import * as ServerEnvironment from "../environment/ServerEnvironment.ts";
import * as SqlitePersistence from "../persistence/Sqlite.ts";
import * as PortScanner from "../preview/PortScanner.ts";
import * as ServerSettings from "../serverSettings.ts";
import * as AntigravityInstallation from "./AntigravityInstallation.ts";
import { BUILT_IN_DRIVERS } from "./builtInDrivers.ts";
import * as CodexInstallation from "./CodexInstallation.ts";
import * as CodexManagedTokenBroker from "./CodexManagedTokenBroker.ts";
import * as ModelManifest from "./ModelManifest.ts";
import * as ProviderInstallationGate from "./ProviderInstallationGate.ts";
import * as ProviderInstanceRegistry from "./ProviderInstanceRegistry.ts";
import * as ProviderInstanceRegistryHydration from "./ProviderInstanceRegistryHydration.ts";
import * as ResetCreditCoordinator from "./resetCreditCoordinator.ts";

interface Built {
  readonly options: LazyProviderAdapterOptions<unknown, Error, never>;
  readonly context: Context.Context<Scope.Scope>;
}
const built: Array<Built> = vi.hoisted(() => []);

vi.mock("@t3tools/provider-core/server/lazyAdapter", async (importOriginal) => {
  const original =
    await importOriginal<typeof import("@t3tools/provider-core/server/lazyAdapter")>();
  return {
    ...original,
    makeLazyProviderAdapter: (options: Built["options"]) =>
      Effect.contextWith((context: Context.Context<Scope.Scope>) => {
        built.push({ options, context });
        return original.makeLazyProviderAdapter(options);
      }),
  };
});

// Every instance is off and nothing can start: only what the adapters declare is read.
const instances = {
  ...Object.fromEntries(
    BUILT_IN_DRIVERS.map(({ driverKind }) => [
      ProviderInstanceId.make(driverKind),
      { driver: driverKind, enabled: false },
    ]),
  ),
  acpRegistry: {
    driver: ProviderDriverKind.make("acpRegistry"),
    enabled: false,
    config: { agentId: "gemini" },
  },
  devin: {
    driver: ProviderDriverKind.make("acpRegistry"),
    enabled: false,
    config: { agentId: "devin" },
  },
  opencodeShared: {
    driver: ProviderDriverKind.make("opencode"),
    enabled: false,
    config: { serverUrl: "http://127.0.0.1:1" },
  },
};

const layer = ProviderInstanceRegistryHydration.layer.pipe(
  Layer.provide(
    Layer.mergeAll(
      PortScanner.layerTest,
      ProviderInstallationGate.layer,
      SqlitePersistence.layerMemory,
    ),
  ),
  Layer.provideMerge(
    Layer.mergeAll(
      AntigravityInstallation.AntigravityInstallation.layer,
      CodexInstallation.CodexInstallation.layer,
      Layer.mock(CodexManagedTokenBroker.CodexManagedTokenBroker)({}),
      Layer.succeed(ServerEnvironment.ServerEnvironmentIdentity, {
        getEnvironmentId: Effect.succeed(
          EnvironmentId.make("00000000-0000-4000-8000-000000000001"),
        ),
      }),
    ),
  ),
  Layer.provideMerge(ServerSettings.layerTest({ providerInstances: instances })),
  Layer.provideMerge(ServerSecretStore.layer),
  Layer.provideMerge(ServerConfig.layerTest(process.cwd(), { prefix: "t3-lazy-hub-flags-" })),
  Layer.provideMerge(
    Layer.mergeAll(
      Layer.succeed(
        HttpClient.HttpClient,
        HttpClient.make((request) =>
          Effect.succeed(HttpClientResponse.fromWeb(request, Response.json({}))),
        ),
      ),
      Layer.succeed(
        ProviderEventLoggers.ProviderEventLoggers,
        ProviderEventLoggers.NoOpProviderEventLoggers,
      ),
      McpProviderSessions.layer,
      ModelManifest.layerTest,
      ResetCreditCoordinator.layerTest,
      Layer.mock(BackgroundPolicy.BackgroundPolicy)({}),
    ),
  ),
  Layer.provideMerge(ProviderLatestVersions.layer),
  Layer.provideMerge(OpenCodeRuntime.layer.pipe(Layer.provide(OpenCodeServerLedger.layerTest))),
  Layer.provideMerge(
    Layer.succeed(
      ChildProcessSpawner.ChildProcessSpawner,
      ChildProcessSpawner.make(() =>
        Effect.fail(
          PlatformError.systemError({
            _tag: "PermissionDenied",
            module: "ChildProcess",
            method: "spawn",
            description: "This test starts no CLI.",
          }),
        ),
      ),
    ),
  ),
  Layer.provideMerge(
    Layer.mergeAll(
      Layer.succeed(HostProcess.Environment, {}),
      Layer.effect(
        HostProcess.HomeDirectory,
        Effect.flatMap(FileSystem.FileSystem, (fs) => fs.makeTempDirectoryScoped()),
      ),
    ),
  ),
  Layer.provideMerge(Layer.mergeAll(NodeServices.layer, NodeCrypto.layer)),
);

it.effect("a lazy adapter declares the Hub flags of the adapter it loads", () =>
  Effect.gen(function* () {
    const registry = yield* ProviderInstanceRegistry.ProviderInstanceRegistry;
    const kinds = new Set((yield* registry.listInstances).map((instance) => instance.driverKind));
    assert.sameMembers(
      [...kinds],
      BUILT_IN_DRIVERS.map((driver) => driver.driverKind),
      "a driver was not built",
    );
    for (const { options, context } of built) {
      const loaded = yield* Effect.promise(options.loadModule).pipe(
        Effect.flatMap(options.create),
        Effect.provide(context),
      );
      assert.deepEqual(
        options.hubFlags,
        hubFlagsOf(loaded),
        `${options.driver} (${options.instanceId})`,
      );
    }
    assert.includeMembers(
      built.map(({ options }) => String(options.instanceId)),
      ["claudeAgent", "codex", "devin", "opencode", "opencodeShared"],
    );
  }).pipe(Effect.provide(layer), Effect.scoped),
);
