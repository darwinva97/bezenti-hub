// oxlint-disable effecttsgo/node-builtin-import -- checks the build context's modes on disk.
import { assert, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as TestClock from "effect/testing/TestClock";
import * as NodeFS from "node:fs";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";

import { DEBIAN_PACKAGES } from "../preview/PreviewBrowserHost.ts";
import {
  cachedUntilAvailable,
  failureReasonOf,
  makeContextReadable,
  outdatedImageTags,
  SANDBOX_IMAGE_FILES,
  stagingEnvironment,
} from "./SandboxImage.ts";

it("installs every library T3's browser needs, as no one in a Sandbox can run its setup", () => {
  const containerfile = NodeFS.readFileSync(
    NodePath.join(import.meta.dirname, "../../sandbox-image/Containerfile"),
    "utf8",
  );
  const installed = new Set(containerfile.split(/[\s\\]+/u));
  const missing = DEBIAN_PACKAGES.filter((names) => !names.some((name) => installed.has(name)));
  assert.deepEqual(missing, []);
  assert.include(containerfile, "T3CODE_SERVER_BROWSER_SANDBOX=0");
});

it("installs the source control CLIs in the Sandbox and the Hub images, pinned by sha256", () => {
  const read = (path: string) =>
    NodeFS.readFileSync(NodePath.join(import.meta.dirname, "../../../..", path), "utf8");
  const script = read("apps/server/sandbox-image/source-control-clis.sh");
  for (const cli of ["gh", "glab", "gt"]) {
    assert.match(script, new RegExp(`install -m 0755 .*\\b${cli}\\b`, "u"));
  }
  assert.include(script, "sha256sum -c");
  // The pins live only in the manifest the server reads too, so the two cannot drift apart.
  const manifest = JSON.parse(read("apps/server/sandbox-image/source-control-clis.json"));
  assert.notMatch(script, /[0-9a-f]{64}|^[A-Z_]+=["']?\d/mu);
  for (const key of script.matchAll(/pin "?([A-Z0-9_]+)/gu)) {
    const name = key[1] ?? "";
    const keys = name.endsWith("_") ? [`${name}AMD64`, `${name}ARM64`] : [name];
    for (const entry of keys) assert.isString(manifest[entry], entry);
  }
  assert.include(SANDBOX_IMAGE_FILES, "source-control-clis.sh");
  assert.include(SANDBOX_IMAGE_FILES, "source-control-clis.json");
  for (const image of ["apps/server/sandbox-image/Containerfile", "bezenti/Dockerfile"]) {
    assert.match(
      read(image),
      /COPY \S*source-control-clis\.sh \S*source-control-clis\.json/u,
      image,
    );
    assert.match(read(image), /RUN sh \/tmp\/source-control-clis\.sh/u, image);
  }
});

it("stages with the registry's proxy, CA and package manager settings, never provider keys", () => {
  const staged = stagingEnvironment({
    HOME: "/home/ada",
    PATH: "/usr/bin",
    HTTPS_PROXY: "http://proxy.corp:3128",
    no_proxy: "localhost",
    NODE_EXTRA_CA_CERTS: "/etc/corp-ca.pem",
    SSL_CERT_FILE: "/etc/ssl/cert.pem",
    npm_config_registry: "https://npm.corp/",
    PNPM_HOME: "/home/ada/.pnpm",
    ANTHROPIC_API_KEY: "sk-ant-secret",
    GITHUB_TOKEN: "ghp_secret",
    NODE_OPTIONS: "--inspect",
  });
  assert.equal(staged.HTTPS_PROXY, "http://proxy.corp:3128");
  assert.equal(staged.no_proxy, "localhost");
  assert.equal(staged.NODE_EXTRA_CA_CERTS, "/etc/corp-ca.pem");
  assert.equal(staged.SSL_CERT_FILE, "/etc/ssl/cert.pem");
  assert.equal(staged.npm_config_registry, "https://npm.corp/");
  assert.equal(staged.PNPM_HOME, "/home/ada/.pnpm");
  assert.equal(staged.HOME, "/home/ada");
  assert.isUndefined(staged.ANTHROPIC_API_KEY);
  assert.isUndefined(staged.GITHUB_TOKEN);
  assert.isUndefined(staged.NODE_OPTIONS);
});

it.effect(
  "asks why it cannot build at most once per few seconds, and never again once it can",
  () =>
    Effect.gen(function* () {
      let checks = 0;
      let reason: string | null = "Rootless Podman is not available on the Hub.";
      const read = yield* cachedUntilAvailable(
        Effect.sync(() => {
          checks += 1;
          return reason;
        }),
        5_000,
      );
      // Polls that come together share one `podman info`.
      const answers = yield* Effect.all([read, read, read], { concurrency: "unbounded" });
      assert.deepEqual(answers, Array(3).fill("Rootless Podman is not available on the Hub."));
      assert.equal(checks, 1);
      // Podman set up meanwhile: seen once the answer is old enough.
      reason = null;
      assert.equal(yield* read, "Rootless Podman is not available on the Hub.");
      yield* TestClock.adjust("5 seconds");
      assert.isNull(yield* read);
      reason = "gone";
      yield* TestClock.adjust("1 hour");
      assert.isNull(yield* read);
      assert.equal(checks, 2);
    }),
);

it("makes the build context readable inside the image, whatever the umask it was made under", () => {
  const context = NodeFS.mkdtempSync(NodePath.join(NodeOS.tmpdir(), "t3-context-test-"));
  try {
    NodeFS.mkdirSync(NodePath.join(context, "extras/scripts"), { recursive: true });
    NodeFS.writeFileSync(NodePath.join(context, "extras/scripts/agent.ts"), "");
    NodeFS.writeFileSync(NodePath.join(context, "extras/scripts/run"), "");
    // As made under umask 077.
    NodeFS.chmodSync(NodePath.join(context, "extras/scripts/agent.ts"), 0o600);
    NodeFS.chmodSync(NodePath.join(context, "extras/scripts/run"), 0o700);
    NodeFS.chmodSync(NodePath.join(context, "extras/scripts"), 0o700);
    NodeFS.chmodSync(NodePath.join(context, "extras"), 0o700);
    makeContextReadable(context);
    const modeOf = (path: string) => NodeFS.statSync(NodePath.join(context, path)).mode & 0o777;
    assert.equal(modeOf("extras"), 0o755);
    assert.equal(modeOf("extras/scripts"), 0o755);
    assert.equal(modeOf("extras/scripts/agent.ts"), 0o644);
    assert.equal(modeOf("extras/scripts/run"), 0o755);
    // The context itself stays the Hub's alone.
    assert.equal(modeOf("."), 0o700);
  } finally {
    NodeFS.rmSync(context, { recursive: true, force: true });
  }
});

it("frees older versions' images, both tags, but not the running one's nor the newest before it", () => {
  const image = "localhost/t3code-sandbox:0.1.7-rc.123";
  const tagsOf = (version: string, time: string) => [
    `localhost/t3code-sandbox:${version}`,
    `localhost/t3code-sandbox:${version}-${time}`,
  ];
  const others = [
    "localhost/t3code-sandbox:mine",
    "localhost/other:0.1.7-rc.1",
    "<none>:<none>",
    "",
  ];
  const tags = [
    ...tagsOf("0.1.7-rc.123", "20261222061300"),
    ...tagsOf("0.1.7-rc.119", "20261221121657"),
    ...tagsOf("0.1.7-rc.98", "20261212100000"),
    ...tagsOf("0.1.7-rc.74", "20261204171948"),
    ...others,
  ];
  const input = { tags, image, ownVersion: "0.1.7-rc.123", runningVersion: "0.1.7-rc.74" };
  // Before a build: rc.98 goes; rc.74 runs, and rc.119 is the newest of the rest.
  assert.deepEqual(outdatedImageTags(input), tagsOf("0.1.7-rc.98", "20261212100000"));
  // After it, earlier builds' timed tags go too, and this build's stays.
  assert.deepEqual(outdatedImageTags({ ...input, builtTag: `${image}-20261223000000` }), [
    `${image}-20261222061300`,
    "localhost/t3code-sandbox:0.1.7-rc.119-20261221121657",
    ...tagsOf("0.1.7-rc.98", "20261212100000"),
    "localhost/t3code-sandbox:0.1.7-rc.74-20261204171948",
  ]);
});

it("says why a build failed: the command's own error, else its last line", () => {
  assert.equal(
    failureReasonOf(["STEP 14/22", "Error: creating layer: no space left on device", "", "done"]),
    "Error: creating layer: no space left on device",
  );
  assert.equal(failureReasonOf(["one", "two", " "]), "two");
  assert.isUndefined(failureReasonOf([]));
});
