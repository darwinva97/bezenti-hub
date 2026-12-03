// @effect-diagnostics nodeBuiltinImport:off - the fixture archive is built with the system tar.
import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";
import { HttpClient, HttpClientRequest, HttpClientResponse } from "effect/http";
import * as NodeChildProcess from "node:child_process";
import * as NodeCrypto from "node:crypto";

import manifest from "../../sandbox-image/source-control-clis.json" with { type: "json" };
import * as SourceControlClis from "./SourceControlClis.ts";

const serving = (body: Uint8Array) =>
  Layer.succeed(
    HttpClient.HttpClient,
    HttpClient.make((request) =>
      Effect.succeed(
        HttpClientResponse.fromWeb(
          HttpClientRequest.get(request.url),
          new Response(new Uint8Array(body)),
        ),
      ),
    ),
  );
const sha256 = (bytes: Uint8Array) => NodeCrypto.createHash("sha256").update(bytes).digest("hex");
const tea = (sha: string): SourceControlClis.SourceControlCliRelease => ({
  name: "tea",
  version: "0.16.0",
  url: "https://example.invalid/tea",
  sha256: sha,
  archiveMember: null,
});

it("pins every CLI from the manifest the images' script reads", () => {
  const releases = SourceControlClis.sourceControlCliReleases("linux", "arm64");
  assert.deepStrictEqual(
    releases.map((release) => [release.name, release.version, release.sha256]),
    [
      ["gh", manifest.GH_VERSION, manifest.GH_SHA256_ARM64],
      ["glab", manifest.GLAB_VERSION, manifest.GLAB_SHA256_ARM64],
      ["tea", manifest.TEA_VERSION, manifest.TEA_SHA256_ARM64],
    ],
  );
  assert.strictEqual(
    SourceControlClis.sourceControlCliReleases("linux", "x64")[2]?.sha256,
    manifest.TEA_SHA256_AMD64,
  );
  assert.deepStrictEqual(SourceControlClis.sourceControlCliReleases("darwin", "arm64"), []);
});

it.effect("leaves nothing installed when the download fails its sha256", () =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const baseDir = yield* fs.makeTempDirectoryScoped();
    const release = tea(sha256(new TextEncoder().encode("the real release")));
    const error = yield* SourceControlClis.installSourceControlCli(baseDir, release).pipe(
      Effect.provide(serving(new TextEncoder().encode("something else"))),
      Effect.flip,
    );
    assert.strictEqual(error._tag, "SourceControlCliInstallError");
    assert.include(error.detail, "SHA-256");
    assert.deepStrictEqual(
      yield* fs.readDirectory(path.join(baseDir, "tools", "source-control", "tea")),
      [],
    );
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.effect("installs the verified binary from its archive and drops earlier pins", () =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const baseDir = yield* fs.makeTempDirectoryScoped();
    const fixture = yield* fs.makeTempDirectoryScoped();
    yield* fs.makeDirectory(path.join(fixture, "bin"));
    yield* fs.writeFileString(path.join(fixture, "bin", "glab"), "#!/bin/sh\necho glab\n");
    NodeChildProcess.execFileSync("tar", ["-czf", "glab.tar.gz", "bin/glab"], { cwd: fixture });
    const archive = yield* fs.readFile(path.join(fixture, "glab.tar.gz"));
    const cliDirectory = path.join(baseDir, "tools", "source-control", "glab");
    yield* fs.makeDirectory(path.join(cliDirectory, "1.0.0"), { recursive: true });

    const directory = yield* SourceControlClis.installSourceControlCli(baseDir, {
      name: "glab",
      version: "1.133.0",
      url: "https://example.invalid/glab.tar.gz",
      sha256: sha256(archive),
      archiveMember: "bin/glab",
    }).pipe(Effect.provide(serving(archive)));

    assert.strictEqual(directory, path.join(cliDirectory, "1.133.0"));
    const info = yield* fs.stat(path.join(directory, "glab"));
    assert.strictEqual(info.mode & 0o777, 0o755);
    assert.deepStrictEqual(yield* fs.readDirectory(cliDirectory), ["1.133.0"]);
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);
