/**
 * Codex's own tools on the gateway: image generation and web search go to the Thread's account, for
 * a Thread's key only. And the names an Antigravity account gives Gemini's models.
 */
import { assert, describe, it } from "@effect/vitest";
import * as Effect from "effect/Effect";

import { acmeSetup, call, hub, platform, posix, PROMPT } from "./AiGatewayRoute.testkit.ts";
import { antigravityModelOf } from "./gatewayShapes.ts";

it.live.skipIf(!posix || platform === undefined)(
  "serves Codex's image and search calls to a Thread, on its account",
  () =>
    Effect.gen(function* () {
      const setup = yield* hub;
      yield* acmeSetup(setup);
      const codex = yield* setup.account("Acme Codex", "codex", { spaceIds: [setup.acmeId] });
      const { key } = yield* setup.thread(setup.people.member, setup.acmeId);
      for (const path of ["images/generations", "images/edits", "alpha/search"]) {
        const response = yield* call(setup, `/api/ai/openai/v1/${path}`, {
          key,
          body: { model: "gpt-5.5", prompt: PROMPT },
        });
        assert.equal(response.status, 200, path);
        assert.equal(setup.upstream().at(-1)!.path, `/v1/${path}`);
        assert.equal(setup.upstream().at(-1)!.model, `acct-${codex}/gpt-5.5`);
      }
      const other = yield* call(setup, "/api/ai/openai/v1/images/variations", {
        key,
        body: { model: "gpt-5.5" },
      });
      assert.equal(other.status, 404);
    }).pipe(Effect.scoped),
);

it.live.skipIf(!posix || platform === undefined)(
  "asks an Antigravity account for the model it lists for the thinking level",
  () =>
    Effect.gen(function* () {
      const setup = yield* hub;
      yield* acmeSetup(setup);
      const google = yield* setup.account(
        "Acme Google",
        "openai-compatible",
        { spaceIds: [setup.acmeId] },
        { baseUrl: "https://google.example/v1", models: ["gemini-4-neon-high"] },
      );
      // The fake signs nobody in: an account with those models, as an Antigravity one.
      yield* setup.server.sql`
        UPDATE ai_accounts SET provider = 'antigravity' WHERE account_id = ${google}`;
      const { key } = yield* setup.thread(setup.people.member, setup.acmeId);
      const response = yield* call(
        setup,
        "/api/ai/gemini/v1beta/models/gemini-4-neon:streamGenerateContent?alt=sse",
        {
          key,
          body: {
            contents: [{ role: "user", parts: [{ text: PROMPT }] }],
            generationConfig: { thinkingConfig: { thinkingLevel: "HIGH" } },
          },
        },
      );
      assert.equal(response.status, 200);
      assert.equal(setup.upstream().at(-1)!.model, `acct-${google}/gemini-4-neon-high`);
    }).pipe(Effect.scoped),
);

describe("antigravityModelOf", () => {
  const models = new Set(["gemini-4-neon-xhigh", "gemini-3.8-flash-high", "gemini-3.8-flash-low"]);
  const at = (thinkingLevel: string) => ({
    generationConfig: { thinkingConfig: { thinkingLevel } },
  });

  it("names the level asked for, else the nearest one the account lists", () => {
    assert.equal(antigravityModelOf(models, "gemini-3.8-flash", at("LOW")), "gemini-3.8-flash-low");
    assert.equal(antigravityModelOf(models, "gemini-3.8-flash", {}), "gemini-3.8-flash-high");
    assert.equal(antigravityModelOf(models, "gemini-4-neon", at("MEDIUM")), "gemini-4-neon-xhigh");
  });

  it("leaves a listed name, and one the account does not have, as they are", () => {
    assert.equal(antigravityModelOf(models, "gemini-4-neon-xhigh", {}), "gemini-4-neon-xhigh");
    assert.equal(antigravityModelOf(models, "gemini-9", at("HIGH")), "gemini-9");
  });
});
