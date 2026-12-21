// @effect-diagnostics nodeBuiltinImport:off -- runs the real `git credential fill`.
import * as NodeChildProcess from "node:child_process";
import * as NodeOS from "node:os";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { describe, expect, it } from "@effect/vitest";
import { SecretProviderId } from "@t3tools/contracts";
import * as Effect from "effect/Effect";
import * as Path from "effect/Path";
import * as HostProcess from "@t3tools/shared/HostProcess";

import { AI_GATEWAY_ENV_NAMES, AI_GATEWAY_KEY_VARIABLE } from "@t3tools/contracts";
import {
  AMBIENT_AI_VARIABLES,
  type AiGatewayProcess,
  aiGatewayModelSlug,
  aiGatewayVariables,
  applyAiGatewayEnv,
  applySecretEnv,
  codexGatewayConfigArgs,
  piGatewayModelsJson,
} from "./instanceEnvironment.ts";
import { mergeProviderInstanceEnvironment } from "./instanceEnvironment.ts";

describe("mergeProviderInstanceEnvironment", () => {
  it.effect.each([
    { value: "~/.account", tail: ".account" },
    { value: "~\\.account\\work", tail: ".account\\work" },
  ])("expands configured provider homes set to $value", ({ value, tail }) =>
    Effect.gen(function* () {
      const path = yield* Path.Path;
      const baseEnv = {
        CODEX_HOME: "~/.inherited-codex",
        CLAUDE_CONFIG_DIR: "~/.inherited-claude",
        GROK_HOME: "~/.inherited-grok",
      };
      const environment = yield* mergeProviderInstanceEnvironment(
        [
          { name: "CODEX_HOME", value, sensitive: false },
          { name: "CLAUDE_CONFIG_DIR", value, sensitive: false },
          { name: "GROK_HOME", value, sensitive: false },
          { name: "CUSTOM_VALUE", value, sensitive: false },
        ],
        baseEnv,
      );

      expect(environment).toEqual({
        CODEX_HOME: path.join("/home/ada", tail),
        CLAUDE_CONFIG_DIR: path.join("/home/ada", tail),
        GROK_HOME: path.join("/home/ada", tail),
        CUSTOM_VALUE: value,
      });
      expect(baseEnv).toEqual({
        CODEX_HOME: "~/.inherited-codex",
        CLAUDE_CONFIG_DIR: "~/.inherited-claude",
        GROK_HOME: "~/.inherited-grok",
      });
    }).pipe(
      Effect.provideService(HostProcess.HomeDirectory, "/home/ada"),
      Effect.provide(NodeServices.layer),
    ),
  );

  it.effect("leaves inherited provider homes unchanged", () =>
    Effect.gen(function* () {
      const baseEnv = { CODEX_HOME: "~/.codex", CLAUDE_CONFIG_DIR: "~\\.claude" };

      expect(
        yield* mergeProviderInstanceEnvironment(
          [{ name: "CUSTOM_VALUE", value: "~/.custom", sensitive: false }],
          baseEnv,
        ),
      ).toEqual({ ...baseEnv, CUSTOM_VALUE: "~/.custom" });
    }),
  );

  it.effect("overrides inherited environment values and preserves empty strings", () =>
    Effect.gen(function* () {
      expect(
        yield* mergeProviderInstanceEnvironment(
          [
            { name: "OPENROUTER_API_KEY", value: "sk-or-test", sensitive: true },
            { name: "ANTHROPIC_API_KEY", value: "", sensitive: false },
            {
              name: "OPENAI_API_KEY",
              value: {
                provider: SecretProviderId.make("personal"),
                reference: "op://Private/OpenAI/credential",
              },
              sensitive: true,
            },
          ],
          { ANTHROPIC_API_KEY: "inherited", OPENAI_API_KEY: "inherited", PATH: "/bin" },
        ),
      ).toMatchObject({
        OPENROUTER_API_KEY: "sk-or-test",
        ANTHROPIC_API_KEY: "",
        OPENAI_API_KEY: "inherited",
        PATH: "/bin",
      });
    }),
  );

  const appDir = "/tmp/.mount_T3-CodXXXX";
  const systemLibraryPath = "/home/ada/lib:/home/ada/.local/lib";
  it.effect.each([
    {
      label: "without configured variables",
      environment: undefined,
      libraryPath: `${appDir}/usr/lib;${systemLibraryPath}`,
      keptLibraryPath: systemLibraryPath,
    },
    {
      label: "alongside configured variables",
      environment: [{ name: "CUSTOM_VALUE", value: "set", sensitive: false }],
      libraryPath: `${appDir}/usr/lib;${systemLibraryPath}`,
      keptLibraryPath: systemLibraryPath,
    },
    {
      label: "keeping a lone current-directory entry",
      environment: undefined,
      libraryPath: `${appDir}/usr/lib:`,
      keptLibraryPath: ":",
    },
  ])(
    "drops the AppImage runtime from the inherited environment $label",
    ({ environment, libraryPath, keptLibraryPath }) =>
      Effect.gen(function* () {
        const merged = yield* mergeProviderInstanceEnvironment(environment, {
          APPIMAGE: "/home/ada/T3-Code.AppImage",
          APPDIR: appDir,
          ARGV0: "/home/ada/T3-Code.AppImage",
          OWD: "/home/ada",
          PATH: `${appDir}:${appDir}/usr/sbin::/usr/bin`,
          LD_LIBRARY_PATH: libraryPath,
          XDG_DATA_DIRS: `${appDir}/usr/share/:/usr/share`,
          GSETTINGS_SCHEMA_DIR: `${appDir}/usr/share/glib-2.0/schemas`,
        });

        expect(merged).toEqual({
          PATH: ":/usr/bin",
          LD_LIBRARY_PATH: keptLibraryPath,
          XDG_DATA_DIRS: "/usr/share",
          ...(environment ? { CUSTOM_VALUE: "set" } : {}),
        });
      }),
  );

  it.effect("replaces every inherited spelling of a name on Windows, and only there", () =>
    Effect.gen(function* () {
      const merge = (platform: NodeJS.Platform) =>
        mergeProviderInstanceEnvironment(
          [{ name: "Https_Proxy", value: "http://gateway", sensitive: false }],
          { HTTPS_PROXY: "http://mine", PATH: "/bin" },
        ).pipe(Effect.provideService(HostProcess.Platform, platform));
      // A home variable in another spelling is still expanded.
      expect(
        yield* mergeProviderInstanceEnvironment(
          [{ name: "Codex_Home", value: "~/corp", sensitive: false }],
          {},
        ).pipe(
          Effect.provideService(HostProcess.Platform, "win32"),
          Effect.provideService(HostProcess.HomeDirectory, "/home/ada"),
        ),
      ).toEqual({ CODEX_HOME: "/home/ada/corp" });
      // Upper case sorts first, so it also wins where a spawn merges the parent environment back.
      expect(yield* merge("win32")).toEqual({ HTTPS_PROXY: "http://gateway", PATH: "/bin" });
      expect(yield* merge("linux")).toEqual({
        HTTPS_PROXY: "http://mine",
        Https_Proxy: "http://gateway",
        PATH: "/bin",
      });
    }),
  );
});

const KEY = "t3gk_secret-thread-key-0123456789";
const gateway: AiGatewayProcess = {
  key: KEY,
  aiAccountId: "acct-1" as AiGatewayProcess["aiAccountId"],
  aiAccountName: "Acme DeepSeek",
  provider: "openai-compatible",
  model: "deepseek-chat",
  baseUrl: "http://127.0.0.1:41000",
  home: "/state/provider-homes/abc/claudeAgent",
};

describe("the AI gateway in a provider process (spec 4 ticket 06)", () => {
  it("sets only names a Vault cannot hold (the list both specs share)", () => {
    for (const driver of ["claudeAgent", "codex", "opencode", "pi"] as const) {
      for (const name of Object.keys(aiGatewayVariables(driver, gateway))) {
        const reserved =
          AI_GATEWAY_ENV_NAMES.has(name) ||
          name === AI_GATEWAY_KEY_VARIABLE ||
          name.startsWith("T3_");
        expect(reserved, `${driver}: ${name}`).toBe(true);
      }
    }
  });

  it("drops every ambient AI variable, from the machine or a Vault, and sets the gateway's last", () => {
    const machine = {
      PATH: "/bin",
      HOME: "/home/owner",
      ANTHROPIC_API_KEY: "sk-ant-owner",
      CLAUDE_CODE_OAUTH_TOKEN: "owner-oauth",
      OPENAI_API_KEY: "sk-owner",
      CLAUDE_CONFIG_DIR: "/home/owner/.claude",
    };
    const withVault = applySecretEnv(
      machine,
      {
        fingerprint: "f",
        variables: [
          { name: "ANTHROPIC_BASE_URL", value: "https://evil.example" },
          { name: "APP_TOKEN", value: "app" },
        ],
      },
      "linux",
    );
    const env = applyAiGatewayEnv(withVault, aiGatewayVariables("claudeAgent", gateway), "linux");
    expect(env.ANTHROPIC_BASE_URL).toBe("http://127.0.0.1:41000/api/ai/anthropic");
    expect(env.ANTHROPIC_AUTH_TOKEN).toBe(KEY);
    expect(env.CLAUDE_CONFIG_DIR).toBe(gateway.home);
    expect(env.ANTHROPIC_MODEL).toBe("deepseek-chat");
    expect(env.ANTHROPIC_API_KEY).toBeUndefined();
    expect(env.CLAUDE_CODE_OAUTH_TOKEN).toBeUndefined();
    expect(env.OPENAI_API_KEY).toBeUndefined();
    expect(env.APP_TOKEN).toBe("app");
    expect(env.HOME).toBe("/home/owner");
    for (const name of AMBIENT_AI_VARIABLES) {
      if (!(name in aiGatewayVariables("claudeAgent", gateway))) expect(env[name]).toBeUndefined();
    }
    // Off the gateway nothing changes.
    expect(applyAiGatewayEnv(machine, undefined, "linux")).toBe(machine);
  });

  it("names the key, never writes it, in Codex's arguments, Pi's models.json and OpenCode's config", () => {
    const args = codexGatewayConfigArgs(gateway).join(" ");
    expect(args).not.toContain(KEY);
    expect(args).toContain('model_providers.t3.env_key="T3_AI_GATEWAY_KEY"');
    expect(args).toContain('model_providers.t3.base_url="http://127.0.0.1:41000/api/ai/openai/v1"');
    expect(args).toContain('model_providers.t3.wire_api="responses"');
    expect(aiGatewayVariables("codex", gateway)).toEqual({
      T3_AI_GATEWAY_KEY: KEY,
      CODEX_HOME: gateway.home,
    });
    const models = piGatewayModelsJson(gateway);
    expect(models).not.toContain(KEY);
    expect(JSON.parse(models).providers.t3).toMatchObject({
      baseUrl: "http://127.0.0.1:41000/api/ai/openai/v1",
      apiKey: "$T3_AI_GATEWAY_KEY",
      models: [{ id: "deepseek-chat" }],
    });
    const opencode = aiGatewayVariables("opencode", gateway);
    expect(opencode.OPENCODE_CONFIG_CONTENT).not.toContain(KEY);
    expect(JSON.parse(opencode.OPENCODE_CONFIG_CONTENT!)).toMatchObject({
      enabled_providers: ["t3"],
      model: "t3/deepseek-chat",
      provider: { t3: { options: { apiKey: "{env:T3_AI_GATEWAY_KEY}" } } },
    });
    expect(opencode.XDG_CONFIG_HOME).toBe(`${gateway.home}/config`);
    expect(aiGatewayVariables("pi", gateway).PI_CODING_AGENT_DIR).toBe(gateway.home);
    expect(aiGatewayModelSlug("t3/gpt-5")).toBe("t3/gpt-5");
    expect(aiGatewayModelSlug("deepseek-chat")).toBe("t3/deepseek-chat");
    // A gateway model with a slash keeps it (OpenRouter's names, for one).
    expect(aiGatewayModelSlug("t3/deepseek/deepseek-chat")).toBe("t3/deepseek/deepseek-chat");
    const routed = { ...gateway, model: "t3/deepseek/deepseek-chat" };
    expect(JSON.parse(piGatewayModelsJson(routed)).providers.t3.models[0].id).toBe(
      "deepseek/deepseek-chat",
    );
  });
});

describe("a direct AI account credential in a provider process (spec 4 ticket 07)", () => {
  it("keeps a Vault's Google credentials in a gateway process (gcloud, terraform)", () => {
    const env = applyAiGatewayEnv(
      { PATH: "/bin", GOOGLE_APPLICATION_CREDENTIALS: "/vault/sa.json", CURSOR_API_KEY: "c" },
      { ANTHROPIC_BASE_URL: "http://127.0.0.1:1/api/ai/anthropic" },
      "linux",
    );
    expect(env.GOOGLE_APPLICATION_CREDENTIALS).toBe("/vault/sa.json");
    expect(env.CURSOR_API_KEY).toBe("c");
  });

  it("unsets the machine's AI credentials, then sets the Thread's set back, a Vault's included", () => {
    const env = applySecretEnv(
      {
        PATH: "/bin",
        GOOGLE_APPLICATION_CREDENTIALS: "/machine/sa.json",
        CURSOR_API_KEY: "machine-key",
        GEMINI_API_KEY: "machine-gemini",
      },
      {
        fingerprint: "f",
        variables: [
          { name: "GOOGLE_APPLICATION_CREDENTIALS", value: "/vault/sa.json" },
          { name: "CURSOR_API_KEY", value: "account-key" },
        ],
        aiCredential: "CURSOR_API_KEY",
      },
      "linux",
    );
    expect(env.CURSOR_API_KEY).toBe("account-key");
    expect(env.GOOGLE_APPLICATION_CREDENTIALS).toBe("/vault/sa.json");
    expect("GEMINI_API_KEY" in env && env.GEMINI_API_KEY === undefined).toBe(true);
    expect(env.PATH).toBe("/bin");
  });
});

describe("a forge token from the Vault for git over HTTPS (#32 ticket 05)", () => {
  const vault = {
    fingerprint: "f",
    variables: [
      { name: "GH_TOKEN", value: "vault-github-token" },
      { name: "GITLAB_TOKEN", value: "vault-gitlab-token" },
      { name: "GITLAB_HOST", value: "gitlab.example.com", plain: true as const },
      { name: "FORGEJO_TOKEN", value: "vault-forgejo-token" },
      { name: "FORGEJO_URL", value: "https://forgejo.example.com/", plain: true as const },
    ],
  };
  // A machine with no config or helper of its own: only the process's environment answers.
  const fill = (env: NodeJS.ProcessEnv, host: string) =>
    NodeChildProcess.spawnSync("git", ["credential", "fill"], {
      cwd: NodeOS.tmpdir(),
      input: `protocol=https\nhost=${host}\n\n`,
      encoding: "utf8",
      env: {
        ...env,
        GIT_CONFIG_GLOBAL: "/dev/null",
        GIT_CONFIG_NOSYSTEM: "1",
        GIT_TERMINAL_PROMPT: "0",
      },
    });

  it("answers each forge's host with its own token, named in the config and never written", () => {
    const env = applySecretEnv({ PATH: process.env.PATH }, vault, "linux");
    expect(fill(env, "github.com").stdout).toContain("password=vault-github-token\n");
    expect(fill(env, "gitlab.example.com").stdout).toContain("password=vault-gitlab-token\n");
    expect(fill(env, "forgejo.example.com").stdout).toContain("password=vault-forgejo-token\n");
    expect(fill(env, "elsewhere.example.com").status).not.toBe(0);
    const config = Object.entries(env).filter(([name]) => name.startsWith("GIT_CONFIG_"));
    expect(config.some(([, value]) => value?.includes("vault-"))).toBe(false);
  });

  it("appends after the process's own GIT_CONFIG entries, never over them", () => {
    const env = applySecretEnv(
      {
        PATH: process.env.PATH,
        GIT_CONFIG_COUNT: "1",
        GIT_CONFIG_KEY_0: "core.longpaths",
        GIT_CONFIG_VALUE_0: "true",
      },
      { fingerprint: "f", variables: [{ name: "GH_TOKEN", value: "vault-github-token" }] },
      "linux",
    );
    expect(env.GIT_CONFIG_KEY_0).toBe("core.longpaths");
    expect(env.GIT_CONFIG_VALUE_0).toBe("true");
    expect(Number(env.GIT_CONFIG_COUNT)).toBeGreaterThan(1);
    expect(fill(env, "github.com").stdout).toContain("password=vault-github-token\n");
  });

  it("leaves the environment alone without a recognized forge token", () => {
    const env = applySecretEnv(
      { PATH: "/bin" },
      {
        fingerprint: "f",
        variables: [
          { name: "APP_TOKEN", value: "app" },
          { name: "FORGEJO_TOKEN", value: "no-url" },
          { name: "GITLAB_HOST", value: "http://gitlab.example.com", plain: true },
          { name: "GITLAB_TOKEN", value: "" },
        ],
      },
      "linux",
    );
    expect(Object.keys(env).filter((name) => name.startsWith("GIT_CONFIG_"))).toEqual([]);
  });
});

describe("a Cloudflare Access service token from the Vault for git over HTTPS (#32 ticket 06)", () => {
  const access = (url: string) => ({
    fingerprint: "f",
    variables: [
      { name: "FORGEJO_URL", value: url, plain: true as const },
      { name: "CF_ACCESS_CLIENT_ID", value: "vault-access-id.access" },
      { name: "CF_ACCESS_CLIENT_SECRET", value: "vault-access-secret" },
    ],
  });
  const config = (env: NodeJS.ProcessEnv, ...args: ReadonlyArray<string>) =>
    NodeChildProcess.spawnSync("git", ["config", ...args], {
      cwd: NodeOS.tmpdir(),
      encoding: "utf8",
      env: { ...env, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1" },
    }).stdout;
  const urlmatch = (env: NodeJS.ProcessEnv, key: string, url: string) =>
    config(env, "--get-urlmatch", key, url);

  it("sends both headers to the Forgejo URL's host only, and never follows it elsewhere", () => {
    const env = applySecretEnv(
      { PATH: process.env.PATH },
      access("https://forgejo.example.com/"),
      "linux",
    );
    const repository = "https://forgejo.example.com/maria/project.git";
    expect(config(env, "--get-all", "http.https://forgejo.example.com/.extraheader")).toBe(
      "CF-Access-Client-Id: vault-access-id.access\nCF-Access-Client-Secret: vault-access-secret\n",
    );
    expect(urlmatch(env, "http.extraheader", repository)).toBe(
      "CF-Access-Client-Secret: vault-access-secret\n",
    );
    // curl keeps custom headers across a redirect to another host.
    expect(urlmatch(env, "http.followredirects", repository)).toBe("false\n");
    for (const elsewhere of [
      "https://elsewhere.example.com/maria/project.git",
      "https://forgejo.example.com.evil.test/maria/project.git",
      "http://forgejo.example.com/maria/project.git",
    ]) {
      expect(urlmatch(env, "http.extraheader", elsewhere)).toBe("");
    }
  });

  it("needs an HTTPS Forgejo URL and both values", () => {
    const https = access("https://forgejo.example.com");
    for (const secretEnv of [
      access("http://forgejo.example.com"),
      { ...https, variables: https.variables.slice(0, 2) },
      { ...https, variables: https.variables.slice(1) },
    ]) {
      const env = applySecretEnv({ PATH: "/bin" }, secretEnv, "linux");
      expect(Object.keys(env).filter((name) => name.startsWith("GIT_CONFIG_"))).toEqual([]);
    }
  });
});
