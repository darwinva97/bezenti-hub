import {
  type AiAccountId,
  type AiAccountPickerResult,
  ProviderDriverKind,
  ProviderInstanceId,
  type ServerProvider,
} from "@t3tools/contracts";
import { describe, expect, it } from "vite-plus/test";

import {
  aiAccountPickerLabel,
  applyAiAccountsToProviders,
  modelFamilyOf,
  nameThreadAiAccount,
  resolveAiAccount,
} from "./aiAccountPicker.ts";

const claude: ServerProvider = {
  instanceId: ProviderInstanceId.make("claudeAgent"),
  driver: ProviderDriverKind.make("claudeAgent"),
  enabled: true,
  installed: true,
  version: "2.0.0",
  // The Hub machine has no Claude login of its own.
  status: "error",
  auth: { status: "unauthenticated" },
  message: "Claude is not authenticated.",
  setup: { canAuthenticate: true, canInstall: false },
  checkedAt: "2026-11-13T00:00:00.000Z",
  models: [
    {
      slug: "claude-sonnet-5-5",
      name: "Claude Sonnet 5.5",
      isCustom: false,
      capabilities: null,
    },
  ],
  slashCommands: [],
  skills: [],
};
const cursor: ServerProvider = {
  ...claude,
  instanceId: ProviderInstanceId.make("cursor"),
  driver: ProviderDriverKind.make("cursor"),
  models: [{ slug: "auto", name: "Auto", isCustom: false, capabilities: null }],
};

const codex: ServerProvider = {
  ...claude,
  instanceId: ProviderInstanceId.make("codex"),
  driver: ProviderDriverKind.make("codex"),
  models: [],
};
const pi: ServerProvider = {
  ...claude,
  instanceId: ProviderInstanceId.make("pi"),
  driver: ProviderDriverKind.make("pi"),
  models: [],
};

const acmeClaude = "acct-acme-claude" as AiAccountId;
const acmeGoogle = "acct-acme-google" as AiAccountId;
const picker: AiAccountPickerResult = {
  applies: true,
  spaceName: "Acme",
  accounts: [
    {
      id: acmeClaude,
      name: "Acme Claude",
      type: "subscription",
      provider: "claude",
      priority: 1,
      models: ["claude-sonnet-5-5"],
    },
    {
      id: acmeGoogle,
      name: "Acme Google",
      type: "subscription",
      provider: "antigravity",
      priority: 2,
      models: ["gemini-3-pro", "claude-sonnet-5-5"],
    },
  ],
};

describe("applyAiAccountsToProviders", () => {
  it("offers a gateway agent with an allowed account, whatever the machine's login says", () => {
    const [shown] = applyAiAccountsToProviders([claude], picker);
    expect(shown?.status).toBe("ready");
    expect(shown?.auth.status).toBe("authenticated");
    expect(shown?.setup).toBeUndefined();
    expect(shown?.message).toBeUndefined();
    // Claude Code lists Claude models only, whichever allowed account serves them.
    expect(shown?.models.map((model) => [model.slug, model.subProvider])).toEqual([
      ["claude-sonnet-5-5", undefined],
    ]);
  });

  it("offers Antigravity on its subscription, with the Gemini names its agent knows", () => {
    const antigravity: ServerProvider = {
      ...claude,
      instanceId: ProviderInstanceId.make("antigravity"),
      driver: ProviderDriverKind.make("antigravity"),
      models: [{ slug: "machine-model", name: "Machine", isCustom: false, capabilities: null }],
    };
    const google = {
      ...picker.accounts[1]!,
      models: ["gemini-4-neon-xhigh", "gemini-3-flash", "claude-sonnet-5-5-high"],
    };
    const shown = (accounts: AiAccountPickerResult["accounts"]) =>
      applyAiAccountsToProviders([antigravity], { ...picker, accounts })[0]!;
    expect(shown([google]).status).toBe("ready");
    expect(shown([google]).models.map((model) => model.slug)).toEqual(["gemini-4-neon-xhigh"]);
    // A Gemini key runs the agent's own catalog, beside the subscription's.
    const key = {
      ...google,
      id: acmeClaude,
      type: "direct",
      provider: "gemini",
      models: [],
    } as const;
    expect(shown([google, key]).models.map((model) => model.slug)).toEqual([
      "gemini-4-neon-xhigh",
      "machine-model",
    ]);
    // Another subscription does not run it.
    expect(shown([picker.accounts[0]!]).status).not.toBe("ready");
  });

  it("lists each family under its own agent, and the families without one under Codex", () => {
    const mixed: AiAccountPickerResult = {
      ...picker,
      accounts: [
        ...picker.accounts,
        {
          id: "acct-acme-chatgpt" as AiAccountId,
          name: "Acme ChatGPT",
          type: "subscription",
          provider: "codex",
          priority: 3,
          models: ["gpt-5.6-terra", "gpt-image-2.5", "text-embedding-4"],
        },
        {
          id: "acct-acme-deepseek" as AiAccountId,
          name: "Acme DeepSeek",
          type: "api-key",
          provider: "openai-compatible",
          priority: 4,
          models: ["deepseek-flash"],
        },
      ],
    };
    const [asClaude, asCodex, asPi] = applyAiAccountsToProviders([claude, codex, pi], mixed);
    expect(asClaude?.models.map((model) => model.slug)).toEqual(["claude-sonnet-5-5"]);
    // Image and embedding models are not for a conversation: no agent lists them.
    expect(asCodex?.models.map((model) => [model.slug, model.subProvider])).toEqual([
      ["gemini-3-pro", "Gemini"],
      ["gpt-5.6-terra", undefined],
      ["deepseek-flash", "DeepSeek"],
    ]);
    // An agent with no family of its own keeps every conversation model.
    expect(asPi?.models.map((model) => model.slug)).toEqual([
      "claude-sonnet-5-5",
      "gemini-3-pro",
      "gpt-5.6-terra",
      "deepseek-flash",
    ]);
  });

  it("does not offer an agent whose allowed accounts serve none of its models", () => {
    const onlyChatGpt: AiAccountPickerResult = {
      ...picker,
      accounts: [
        {
          id: "acct-acme-chatgpt" as AiAccountId,
          name: "Acme ChatGPT",
          type: "subscription",
          provider: "codex",
          priority: 1,
          models: ["gpt-5.6-terra"],
        },
      ],
    };
    const [shown] = applyAiAccountsToProviders([claude], onlyChatGpt);
    expect(shown?.status).toBe("error");
    expect(shown?.message).toBe("No AI account allowed for you in Acme serves Claude models.");
  });

  it("never offers a provider on the machine's login when no allowed account fits it", () => {
    const loggedIn = {
      ...cursor,
      status: "ready" as const,
      auth: { status: "authenticated" as const },
    };
    const [shown] = applyAiAccountsToProviders([loggedIn], picker);
    expect(shown?.status).toBe("error");
    expect(shown?.message).toBe("No AI account is allowed for you in Acme.");
  });

  it("keeps the agent's own models when the Hub could not read an account's catalog", () => {
    const unknown: AiAccountPickerResult = {
      ...picker,
      accounts: [{ ...picker.accounts[0]!, models: null }],
    };
    const [shown] = applyAiAccountsToProviders([claude], unknown);
    expect(shown?.status).toBe("ready");
    expect(shown?.models.map((model) => model.slug)).toEqual(["claude-sonnet-5-5"]);
    expect(
      resolveAiAccount({
        driver: "claudeAgent",
        model: "claude-sonnet-5-5",
        picker: unknown,
        preferred: undefined,
      })?.id,
    ).toBe(acmeClaude);
  });

  it("leaves the providers as the Hub reports them off AI accounts", () => {
    const off = { ...picker, applies: false };
    expect(applyAiAccountsToProviders([claude], off)).toEqual([claude]);
    expect(applyAiAccountsToProviders([claude], null)).toEqual([claude]);
  });
});

describe("aiAccountPickerLabel", () => {
  it("names a lent account with its lender (Grants 01)", () => {
    const account = {
      id: "acct-1" as AiAccountId,
      name: "Ana Claude",
      type: "api-key",
      provider: "claude",
      priority: 1,
      models: null,
    } as const;
    expect(aiAccountPickerLabel(account)).toBe("Ana Claude");
    expect(aiAccountPickerLabel({ ...account, lentBy: { grantId: "grant-1", name: "Ana" } })).toBe(
      "Ana Claude · from Ana",
    );
    // Grants 03: how much of its cap is used, or that it is reached.
    const use = (used: number) => ({
      used,
      amount: 2000,
      period: "day" as const,
      resetsAt: "2026-11-19T00:00:00.000Z",
    });
    expect(
      aiAccountPickerLabel({
        ...account,
        lentBy: { grantId: "grant-1", name: "Ana", caps: { tokens: use(800), requests: null } },
      }),
    ).toBe("Ana Claude · from Ana · 40% of daily cap");
    expect(
      aiAccountPickerLabel({
        ...account,
        lentBy: { grantId: "grant-1", name: "Ana", caps: { tokens: use(2100), requests: null } },
      }),
    ).toBe("Ana Claude · from Ana · cap reached");
  });
});

describe("resolveAiAccount", () => {
  it("defaults to the first allowed that serves the model, and keeps a fitting choice", () => {
    const base = { driver: "claudeAgent", picker, preferred: undefined };
    expect(resolveAiAccount({ ...base, model: "claude-sonnet-5-5" })?.id).toBe(acmeClaude);
    expect(resolveAiAccount({ ...base, model: "gemini-3-pro" })?.id).toBe(acmeGoogle);
    expect(
      resolveAiAccount({ ...base, model: "claude-sonnet-5-5", preferred: acmeGoogle })?.id,
    ).toBe(acmeGoogle);
    // An account that is not allowed here is never the answer.
    expect(
      resolveAiAccount({
        ...base,
        model: "claude-sonnet-5-5",
        preferred: "acct-globex" as AiAccountId,
      })?.id,
    ).toBe(acmeClaude);
    expect(resolveAiAccount({ ...base, driver: "cursor", model: "auto" })).toBeUndefined();
  });

  it("names model families", () => {
    expect(modelFamilyOf("gemini-3-pro")).toBe("Gemini");
    expect(modelFamilyOf("gpt-5.5")).toBe("OpenAI");
    expect(modelFamilyOf("mystery")).toBeUndefined();
  });
});

describe("nameThreadAiAccount", () => {
  it("names the account in use only from the viewer's own accounts", () => {
    const session = {
      id: acmeGoogle,
      provider: "antigravity" as const,
      model: "claude-sonnet-5-5",
    };
    expect(nameThreadAiAccount({ session, threadSelection: null, picker })?.name).toBe(
      "Acme Google",
    );
    // A viewer who may not use it sees its provider, never its name.
    expect(nameThreadAiAccount({ session, threadSelection: null, picker: null })?.name).toBe(
      "Antigravity account",
    );
  });

  it("shows the Thread's chosen account before any session runs", () => {
    expect(
      nameThreadAiAccount({
        session: null,
        threadSelection: {
          instanceId: ProviderInstanceId.make("claudeAgent"),
          model: "claude-sonnet-5-5",
          aiAccountId: acmeClaude,
        },
        picker,
      }),
    ).toEqual({
      id: acmeClaude,
      name: "Acme Claude",
      provider: "claude",
      model: "claude-sonnet-5-5",
    });
  });
});
