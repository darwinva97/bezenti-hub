// oxlint-disable effecttsgo/node-builtin-import -- Effect has no incremental digest.
import * as HostProcess from "@t3tools/shared/HostProcess";
import { resolveCommandPath } from "@t3tools/shared/shell";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";
import * as Schema from "effect/Schema";
import * as Stream from "effect/Stream";
import { HttpClient, HttpClientRequest, HttpClientResponse } from "effect/http";
import { ChildProcess, ChildProcessSpawner } from "effect/process";
import * as NodeCrypto from "node:crypto";

import manifest from "../../sandbox-image/source-control-clis.json" with { type: "json" };
import * as ServerConfig from "../config.ts";

const MAX_DOWNLOAD_BYTES = 256 * 1024 * 1024;

export interface SourceControlCliRelease {
  readonly name: "gh" | "glab" | "gt";
  readonly version: string;
  readonly url: string;
  readonly sha256: string;
  /** The binary's path inside the `.tar.gz`, or null when the download is the binary itself. */
  readonly archiveMember: string | null;
}

/** The pinned releases for this CPU, from the manifest the images' script reads too. */
export function sourceControlCliReleases(
  platform: NodeJS.Platform,
  arch: string,
): ReadonlyArray<SourceControlCliRelease> {
  const debianArch = arch === "x64" ? "amd64" : arch === "arm64" ? "arm64" : null;
  if (platform !== "linux" || debianArch === null) return [];
  const suffix = debianArch === "amd64" ? "AMD64" : "ARM64";
  const gh = manifest.GH_VERSION;
  const glab = manifest.GLAB_VERSION;
  const gt = manifest.GT_VERSION;
  return [
    {
      name: "gh",
      version: gh,
      url: `https://github.com/cli/cli/releases/download/v${gh}/gh_${gh}_linux_${debianArch}.tar.gz`,
      sha256: manifest[`GH_SHA256_${suffix}`],
      archiveMember: `gh_${gh}_linux_${debianArch}/bin/gh`,
    },
    {
      name: "glab",
      version: glab,
      url: `https://gitlab.com/gitlab-org/cli/-/releases/v${glab}/downloads/glab_${glab}_linux_${debianArch}.tar.gz`,
      sha256: manifest[`GLAB_SHA256_${suffix}`],
      archiveMember: "bin/glab",
    },
    {
      // The Gitea CLI 2.x, which replaced the archived `tea`; Forgejo support uses it.
      name: "gt",
      version: gt,
      url: `https://gitea.com/gitea/cli/releases/download/v${gt}/gitea-cli-${gt}-linux-${debianArch}`,
      sha256: manifest[`GT_SHA256_${suffix}`],
      archiveMember: null,
    },
  ];
}

export class SourceControlCliInstallError extends Schema.TaggedError<SourceControlCliInstallError>()(
  "SourceControlCliInstallError",
  { cli: Schema.String, detail: Schema.String, cause: Schema.optional(Schema.Defect()) },
) {
  override get message() {
    return `Could not install ${this.cli}: ${this.detail}`;
  }
}

const isInstallError = Schema.is(SourceControlCliInstallError);

const versionDirectory = (path: Path.Path, baseDir: string, release: SourceControlCliRelease) =>
  path.join(baseDir, "tools", "source-control", release.name, release.version);

/**
 * Downloads one pinned CLI to `<baseDir>/tools/source-control/<cli>/<version>/<cli>`. The version
 * directory appears only after the sha256 matched, so a partial or tampered download leaves nothing.
 */
export const installSourceControlCli = Effect.fn("SourceControlClis.install")(
  function* (baseDir: string, release: SourceControlCliRelease) {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const http = yield* HttpClient.HttpClient;
    const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
    const fail = (detail: string, cause?: unknown) =>
      new SourceControlCliInstallError({
        cli: release.name,
        detail,
        ...(cause === undefined ? {} : { cause }),
      });
    const destination = versionDirectory(path, baseDir, release);
    if (yield* fs.exists(path.join(destination, release.name))) return destination;

    const cliDirectory = path.dirname(destination);
    yield* fs.makeDirectory(cliDirectory, { recursive: true });
    const staging = yield* fs.makeTempDirectoryScoped({
      directory: cliDirectory,
      prefix: ".install-",
    });
    const download = path.join(staging, "download");
    const hash = NodeCrypto.createHash("sha256");
    let bytes = 0;
    const response = yield* http
      .execute(HttpClientRequest.get(release.url))
      .pipe(Effect.flatMap(HttpClientResponse.filterStatusOk));
    yield* response.stream.pipe(
      Stream.tap((chunk) => {
        bytes += chunk.byteLength;
        if (bytes > MAX_DOWNLOAD_BYTES)
          return Effect.fail(fail("the download is larger than any release"));
        hash.update(chunk);
        return Effect.void;
      }),
      Stream.run(fs.sink(download, { flag: "wx", mode: 0o600 })),
      Effect.timeout("15 minutes"),
    );
    if (hash.digest("hex") !== release.sha256)
      return yield* fail("the download failed its SHA-256 check. Nothing was installed.");

    const output = path.join(staging, "out");
    yield* fs.makeDirectory(output);
    const binary = path.join(output, release.name);
    if (release.archiveMember === null) {
      yield* fs.rename(download, binary);
    } else {
      const extracted = path.join(staging, "extract");
      yield* fs.makeDirectory(extracted);
      const child = yield* spawner.spawn(
        ChildProcess.make("tar", [
          "-xzf",
          download,
          "-C",
          extracted,
          "--no-same-owner",
          release.archiveMember,
        ]),
      );
      const [, , exitCode] = yield* Effect.all(
        [child.stdout.pipe(Stream.runDrain), child.stderr.pipe(Stream.runDrain), child.exitCode],
        { concurrency: "unbounded" },
      );
      if (exitCode !== 0) return yield* fail("could not unpack the verified archive");
      yield* fs.rename(path.join(extracted, release.archiveMember), binary);
    }
    yield* fs.chmod(binary, 0o755);
    yield* fs.rename(output, destination);

    // Earlier pins of this CLI are no longer on PATH.
    for (const entry of yield* fs.readDirectory(cliDirectory)) {
      if (entry !== release.version && !entry.startsWith("."))
        yield* fs.remove(path.join(cliDirectory, entry), { recursive: true }).pipe(Effect.ignore);
    }
    return destination;
  },
  Effect.scoped,
  (effect, _baseDir, release) =>
    effect.pipe(
      Effect.mapError((cause) =>
        isInstallError(cause)
          ? cause
          : new SourceControlCliInstallError({
              cli: release.name,
              detail: "the download or unpacking failed",
              cause,
            }),
      ),
    ),
);

/**
 * On a joined machine, appends the managed CLI directories to the server's PATH (which discovery
 * and agent processes inherit, after the machine's own entries) and installs, in the background,
 * each pinned CLI the machine does not already have.
 */
export const provideOnJoinedMachine = Effect.gen(function* () {
  const config = yield* ServerConfig.ServerConfig;
  if (config.joinedHub === undefined) return;
  const path = yield* Path.Path;
  const env = yield* HostProcess.Environment;
  const releases = sourceControlCliReleases(
    yield* HostProcess.Platform,
    yield* HostProcess.Architecture,
  );
  const missing: Array<SourceControlCliRelease> = [];
  for (const release of releases) {
    if ((yield* resolveCommandPath(release.name)) === null) missing.push(release);
  }
  const entries = releases.map((release) => versionDirectory(path, config.baseDir, release));
  const current = (env.PATH ?? "").split(":").filter((entry) => entry.length > 0);
  env.PATH = [...current, ...entries.filter((entry) => !current.includes(entry))].join(":");

  yield* Effect.forEach(
    missing,
    (release) =>
      installSourceControlCli(config.baseDir, release).pipe(
        Effect.tap((directory) =>
          Effect.logInfo(`Installed ${release.name} ${release.version} in ${directory}`),
        ),
        Effect.catch((error) => Effect.logWarning(error.message)),
      ),
    { discard: true },
  ).pipe(Effect.forkScoped);
});
