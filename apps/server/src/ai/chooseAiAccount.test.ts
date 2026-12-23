/** Which accounts run Antigravity: its subscription through the gateway, or a direct Google key. */
import { assert, describe, it } from "@effect/vitest";
import { ProviderDriverKind } from "@t3tools/contracts";
import * as Effect from "effect/Effect";

import type { AllowedAiAccount } from "./AllowedAiAccounts.ts";
import { chooseAiAccount } from "./chooseAiAccount.ts";

const account = (id: string, type: string, provider: string) =>
  ({ id, type, provider }) as unknown as AllowedAiAccount;
const claude = account("claude", "subscription", "claude");
const google = account("google", "subscription", "antigravity");
const key = account("key", "direct", "gemini");

const choose = (allowed: ReadonlyArray<AllowedAiAccount>, model: string) =>
  chooseAiAccount({
    driver: ProviderDriverKind.make("antigravity"),
    allowed,
    chosen: undefined,
    model,
    modelsOf: () => Effect.succeedSome(["gemini-4-neon-high"]),
    atTheDoor: false,
  }).pipe(
    Effect.map((choice) => (choice._tag === "chosen" ? String(choice.account.id) : choice.reason)),
  );

describe("chooseAiAccount for Antigravity", () => {
  it.effect("takes the subscription for a model it serves, or for the agent's default", () =>
    Effect.gen(function* () {
      assert.equal(yield* choose([claude, google], "gemini-4-neon-high"), "google");
      assert.equal(yield* choose([claude, google], "antigravity-default"), "google");
    }),
  );

  it.effect("falls to a direct key for a model the subscription does not serve", () =>
    Effect.gen(function* () {
      assert.equal(yield* choose([google, key], "gemini-9-high"), "key");
      assert.equal(yield* choose([google], "gemini-9-high"), "model-not-served");
      assert.equal(yield* choose([claude], "gemini-4-neon-high"), "no-ai-account");
    }),
  );
});
