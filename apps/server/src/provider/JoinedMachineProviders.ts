import {
  defaultInstanceIdForDriver,
  ProviderDriverKind,
  resolveProviderInstanceEnabled,
  type AntigravitySettings,
} from "@t3tools/contracts";
import * as HostProcess from "@t3tools/shared/HostProcess";
import { withVendorCliInstallPath } from "@t3tools/provider-core/server/instanceEnvironment";
import * as Effect from "effect/Effect";
import * as Schedule from "effect/Schedule";

import * as ServerConfig from "../config.ts";
import * as Settings from "../serverSettings.ts";
import * as AntigravityInstallation from "./AntigravityInstallation.ts";
import { deriveProviderInstanceConfigMap } from "./ProviderInstanceRegistryHydration.ts";
import { enabledByDefaultOf, runsThreadsOnTheMachine } from "./providerDefaults.ts";

const ANTIGRAVITY = ProviderDriverKind.make("antigravity");
const RETRY_EVERY = "30 minutes";

/**
 * Installs Antigravity (on by default there, `enabledByDefaultOf`) where a joined machine has no
 * `agy`, trying again later without a network. One turned off or with its own path is left alone.
 */
export const provideAntigravityOnJoinedMachine = Effect.gen(function* () {
  const config = yield* ServerConfig.ServerConfig;
  if (!runsThreadsOnTheMachine(config.joinedHub)) return;
  const installation = yield* AntigravityInstallation.AntigravityInstallation;
  if (!installation.supported) return;
  const settings = yield* Settings.ServerSettingsService;
  const environment = yield* HostProcess.Environment;

  /** Whether there is nothing left to do. */
  const settled = Effect.gen(function* () {
    const instance = deriveProviderInstanceConfigMap(
      yield* settings.getSettings,
      enabledByDefaultOf(environment, config.joinedHub),
    )[defaultInstanceIdForDriver(ANTIGRAVITY)];
    if (instance === undefined || !resolveProviderInstanceEnabled(instance)) return true;
    const { binaryPath } = (instance.config ?? {}) as Partial<AntigravitySettings>;
    if (binaryPath !== undefined && binaryPath.trim() !== "") return true;
    const found = yield* installation
      .resolve(undefined, yield* withVendorCliInstallPath(environment))
      .pipe(
        Effect.as(true),
        Effect.orElseSucceed(() => false),
      );
    if (found) return true;
    // Starts in the background, or joins an install already running.
    yield* installation.start;
    return false;
  }).pipe(
    Effect.catch((error) =>
      Effect.logWarning(`Could not install Antigravity: ${error.message}`).pipe(Effect.as(false)),
    ),
  );

  yield* settled.pipe(
    Effect.repeat({ schedule: Schedule.spaced(RETRY_EVERY), while: (done) => !done }),
    Effect.forkScoped,
  );
});
