/**
 * A joined machine follows its Hub's version: it installs it, builds its Sandbox image if it runs
 * Sandboxes, and hands the service over. The version comes from the Hub, the release from the
 * machine's own `T3CODE_RELEASE_BASE_URL`: a Hub can only ask for a newer version published there.
 */
import type { EnvironmentUpdateFailure } from "@t3tools/contracts";
import { CLI_RELEASE_SOURCE_ENV, cliReleaseSourceFromUrl } from "@t3tools/shared/cliRelease";
import * as HostProcess from "@t3tools/shared/HostProcess";
import * as Cause from "effect/Cause";
import * as Clock from "effect/Clock";
import * as Config from "effect/Config";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import * as Ref from "effect/Ref";
import { FetchHttpClient, HttpClient, HttpClientRequest } from "effect/http";

import packageJson from "../../package.json" with { type: "json" };
import { BOOT_SERVICE_UNIT_ENV, BOOT_SERVICE_UNIT_FILE } from "../cloud/bootService.ts";
import {
  ensurePinnedRuntimeInstalled,
  pinnedRuntimeCommand,
  PinnedRuntimeInstallError,
  whileInstallingRuntime,
} from "../cloud/pinnedRuntime.ts";
import { compareExactServiceVersions } from "../cloud/serviceProtocol.ts";
import * as ServerConfig from "../config.ts";
import * as ProcessRunner from "../processRunner.ts";
import * as SandboxImage from "../sandboxes/SandboxImage.ts";

/** `false` in the service's environment keeps a machine on the version it was given. */
export const AUTO_UPDATE_ENV = "T3CODE_AUTO_UPDATE";

/** A release version as CI writes it, such as `0.1.7-bezenti.68`: nothing a path or flag could hide in. */
const RELEASE_VERSION = /^\d+\.\d+\.\d+(-[0-9A-Za-z]+(\.[0-9A-Za-z]+)*)?$/u;

/** The version to move to, when the Hub runs a newer one than this machine. */
export const updateTargetOf = (input: {
  readonly ownVersion: string;
  readonly hubVersion: string | undefined;
}): string | undefined => {
  const { hubVersion, ownVersion } = input;
  if (hubVersion === undefined || !RELEASE_VERSION.test(hubVersion)) return undefined;
  if (!RELEASE_VERSION.test(ownVersion)) return undefined;
  return compareExactServiceVersions(hubVersion, ownVersion) > 0 ? hubVersion : undefined;
};

/** Why this machine does not update itself, or undefined when it does. */
export const autoUpdateRefusal = (input: {
  readonly sandboxed: boolean;
  readonly platform: string;
  readonly insideService: boolean;
  readonly hasReleaseSource: boolean;
  readonly setting: string | undefined;
}): string | undefined => {
  // A Sandbox's server is its host's image: the host updates and rebuilds it.
  if (input.sandboxed) return "it runs inside a Sandbox";
  if (input.setting?.trim().toLowerCase() === "false") return `${AUTO_UPDATE_ENV} is false`;
  if (input.platform !== "linux" || !input.insideService) {
    return "it does not run as the systemd boot service";
  }
  if (!input.hasReleaseSource) return `${CLI_RELEASE_SOURCE_ENV} is not set for the service`;
  return undefined;
};

const IMAGE_BUILD_TIMEOUT = Duration.minutes(45);

/**
 * Installs `targetVersion` and hands the service over to it. Succeeds once the handoff is asked:
 * the transient unit then stops this server and starts the new one.
 */
export const updateTo = (targetVersion: string) =>
  whileInstallingRuntime(targetVersion, installAndHandOver(targetVersion));

const installAndHandOver = Effect.fn("JoinedHub.updateTo")(function* (targetVersion: string) {
  const config = yield* ServerConfig.ServerConfig;
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const runner = yield* ProcessRunner.ProcessRunner;
  const httpClient = yield* HttpClient.HttpClient;
  const platform = yield* HostProcess.Platform;
  const arch = yield* HostProcess.Architecture;
  const releaseSource = cliReleaseSourceFromUrl(
    Option.getOrUndefined(yield* Config.String(CLI_RELEASE_SOURCE_ENV).pipe(Config.option)),
  );
  const runtime = yield* ensurePinnedRuntimeInstalled({
    baseDir: config.baseDir,
    version: targetVersion,
    fs,
    path,
    runner,
    httpClient,
    platform,
    arch,
    releaseSource,
    validate: (paths) =>
      runner
        .run({
          command: pinnedRuntimeCommand(paths).command,
          args: [...pinnedRuntimeCommand(paths).args, "--version"],
          timeout: Duration.seconds(30),
        })
        .pipe(
          Effect.mapError(
            (cause) =>
              new PinnedRuntimeInstallError({ step: "verifying the pinned t3 runtime", cause }),
          ),
          Effect.flatMap((result) =>
            result.code === 0 && /\bv(\S+)\s*$/u.exec(result.stdout)?.[1] === targetVersion
              ? Effect.void
              : Effect.fail(
                  new PinnedRuntimeInstallError({
                    step: "verifying the pinned t3 runtime",
                    exitCode: Number(result.code),
                  }),
                ),
          ),
        ),
  });
  const command = pinnedRuntimeCommand(runtime);
  // A machine that has this version's Sandbox image runs Sandboxes: the next version needs its
  // own before the service moves to it, or its Sandboxes are refused until someone builds it.
  const image = yield* SandboxImage.configuredSandboxImage;
  const runsSandboxes = yield* runner
    .run({ command: "podman", args: ["image", "exists", image], timeout: Duration.seconds(30) })
    .pipe(
      Effect.map((result) => result.code === 0),
      Effect.orElseSucceed(() => false),
    );
  if (runsSandboxes) {
    yield* Effect.logInfo("Building the Sandbox image of the Hub's version", { targetVersion });
    const built = yield* runner.run({
      command: command.command,
      args: [...command.args, "sandbox", "image", "build", "--base-dir", config.baseDir],
      timeout: IMAGE_BUILD_TIMEOUT,
      outputMode: "truncate",
    });
    if (built.code !== 0) {
      // The command ends by saying why on stderr; its stdout is the whole build's.
      return yield* new PinnedRuntimeInstallError({
        step: "building the Sandbox image of the new version",
        exitCode: Number(built.code),
        cause: SandboxImage.failureReasonOf(
          built.stderr.split("\n").filter((line) => !/^\s*ERROR\s*$/u.test(line)),
        ),
      });
    }
  }
  const logPath = path.join(config.logsDir, "boot-service.log");
  // Stopping the unit from inside it would kill this process before the start: a transient unit
  // runs the new version's own install from outside, as `t3 service install` does.
  const handed = yield* runner.run({
    command: "systemd-run",
    args: [
      "--user",
      "--collect",
      "--quiet",
      `--property=StandardOutput=append:${logPath}`,
      `--property=StandardError=append:${logPath}`,
      `--setenv=${BOOT_SERVICE_UNIT_ENV}=`,
      runtime.entryPath,
      "service",
      "install",
      "--base-dir",
      // systemd expands $VAR in arguments (not in the executable path).
      config.baseDir.replaceAll("$", () => "$$"),
    ],
    timeout: Duration.seconds(60),
  });
  if (handed.code !== 0) {
    return yield* new PinnedRuntimeInstallError({
      step: "handing the service to the new version",
      exitCode: Number(handed.code),
    });
  }
});

/** What `updateTo` needs from the machine it runs on, read once. */
export const readAutoUpdateRefusal = Effect.fn("JoinedHub.readAutoUpdateRefusal")(function* (
  sandboxed: boolean,
) {
  const read = (name: string) =>
    Config.String(name).pipe(
      Config.option,
      Effect.map(Option.getOrUndefined),
      Effect.orElseSucceed(() => undefined),
    );
  return autoUpdateRefusal({
    sandboxed,
    platform: yield* HostProcess.Platform,
    insideService: (yield* read(BOOT_SERVICE_UNIT_ENV)) === BOOT_SERVICE_UNIT_FILE,
    hasReleaseSource: cliReleaseSourceFromUrl(yield* read(CLI_RELEASE_SOURCE_ENV)) !== undefined,
    setting: yield* read(AUTO_UPDATE_ENV),
  });
});

export const ownVersion: string = packageJson.version;

/** How long a failed update to a version waits before that version is tried again. */
export const UPDATE_RETRY_AFTER_MS = 30 * 60_000;

/** Why an update failed, in one line for the Hub: the step, and the cause when it names one. */
export const updateFailureMessage = (error: unknown): string => {
  if (!(error instanceof Error)) return String(error);
  const { cause } = error;
  const why = cause instanceof Error ? cause.message : typeof cause === "string" ? cause : "";
  return why === "" ? error.message : `${error.message} ${why}`;
};

/** Tells the Hub at `hubUrl` why this machine could not update itself; a failure to is ignored. */
export const reportUpdateFailureAt =
  (hubUrl: string, credential: string) =>
  (failure: EnvironmentUpdateFailure): Effect.Effect<void> =>
    HttpClient.HttpClient.pipe(
      Effect.flatMap((client) =>
        HttpClientRequest.post(
          new URL("/api/environments/self/update-failure", hubUrl).toString(),
        ).pipe(
          HttpClientRequest.bearerToken(credential),
          HttpClientRequest.bodyJson(failure),
          Effect.flatMap((request) => client.execute(request)),
        ),
      ),
      Effect.timeout("10 seconds"),
      Effect.provide(FetchHttpClient.layer),
      Effect.asVoid,
      Effect.catchCause((cause) =>
        Effect.logDebug("Could not tell the Hub why this machine did not update", cause),
      ),
    );

/** How often a machine looks at the Hub's version again, after a first look shortly after start. */
export const HUB_VERSION_ASK_MS = 10 * 60_000;
export const HUB_VERSION_FIRST_ASK_MS = 30_000;

/**
 * Follows the version `askVersion` answers, shortly after start and then every
 * {@link HUB_VERSION_ASK_MS}: a failed update is tried again without waiting for a reconnection.
 */
export const followHubVersionOf = Effect.fn("JoinedHub.followHubVersionOf")(function* (input: {
  readonly askVersion: Effect.Effect<string | undefined>;
  readonly follow: (hubVersion: string) => Effect.Effect<void>;
}) {
  yield* Effect.sleep(HUB_VERSION_FIRST_ASK_MS);
  while (true) {
    const hubVersion = yield* input.askVersion;
    if (hubVersion !== undefined) yield* input.follow(hubVersion);
    yield* Effect.sleep(HUB_VERSION_ASK_MS);
  }
});

/**
 * Follows the Hub's version as `update` installs it: one attempt at a time, and a failed one is
 * tried again no sooner than {@link UPDATE_RETRY_AFTER_MS} later. With a `refusal`, it only says
 * so, once per version. `report` hears why this machine stays behind.
 */
export const makeFollowerWith = Effect.fn("JoinedHub.makeFollowerWith")(function* <E>(input: {
  readonly ownVersion: string;
  readonly refusal: string | undefined;
  readonly update: (targetVersion: string) => Effect.Effect<void, E>;
  readonly report?: (failure: EnvironmentUpdateFailure) => Effect.Effect<void>;
}) {
  const report = input.report ?? (() => Effect.void);
  const updating = yield* Ref.make<{ readonly version: string; readonly atMs: number } | null>(
    null,
  );
  // A build can outlast the retry window: the next attempt waits for this one's end.
  const running = yield* Ref.make(false);
  const refused = yield* Ref.make<string | undefined>(undefined);
  return Effect.fn("JoinedHub.followHubVersion")(function* (hubVersion: string | undefined) {
    const target = updateTargetOf({ ownVersion: input.ownVersion, hubVersion });
    if (target === undefined) return;
    if (input.refusal !== undefined) {
      if ((yield* Ref.getAndSet(refused, target)) !== target) {
        yield* Effect.logWarning(
          "The Hub runs a newer version and this machine does not update itself",
          { hubVersion: target, ownVersion: input.ownVersion, because: input.refusal },
        );
      }
      return yield* report({
        targetVersion: target,
        message: `This machine does not update itself: ${input.refusal}.`,
      });
    }
    if (yield* Ref.get(running)) return;
    const now = yield* Clock.currentTimeMillis;
    const last = yield* Ref.get(updating);
    if (last !== null && last.version === target && now - last.atMs < UPDATE_RETRY_AFTER_MS) {
      return;
    }
    yield* Ref.set(updating, { version: target, atMs: now });
    yield* Ref.set(running, true);
    yield* Effect.logInfo("Updating this machine to the Hub's version", {
      from: input.ownVersion,
      to: target,
    });
    yield* input.update(target).pipe(
      Effect.catchCause((cause) =>
        Effect.logWarning("Could not update this machine to the Hub's version", {
          to: target,
          cause,
        }).pipe(
          Effect.andThen(
            report({ targetVersion: target, message: updateFailureMessage(Cause.squash(cause)) }),
          ),
        ),
      ),
      Effect.ensuring(Ref.set(running, false)),
      Effect.forkDetach,
    );
  });
});

/** This machine's follower of the Hub's version: a Sandbox's server only says it does not. */
export const makeFollower = Effect.fn("JoinedHub.makeFollower")(function* (
  sandboxed: boolean,
  report?: (failure: EnvironmentUpdateFailure) => Effect.Effect<void>,
) {
  const refusal = yield* readAutoUpdateRefusal(sandboxed);
  const context = yield* Effect.context<
    | ServerConfig.ServerConfig
    | FileSystem.FileSystem
    | Path.Path
    | ProcessRunner.ProcessRunner
    | HttpClient.HttpClient
  >();
  return yield* makeFollowerWith({
    ownVersion,
    refusal,
    update: (targetVersion) => updateTo(targetVersion).pipe(Effect.provide(context)),
    // A Sandbox's host is the one that updates, and says so itself.
    ...(report === undefined || sandboxed ? {} : { report }),
  });
});
