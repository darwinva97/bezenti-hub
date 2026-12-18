import { describe, expect, it } from "vitest";

import {
  callUrl,
  errorMessage,
  headersFor,
  modelsUrl,
  originPattern,
  parseAnswer,
  parseModelPage,
  toRequestBody,
} from "./provider.js";

const HUB = "https://hub.example.com/api/ai";

describe("provider wire", () => {
  it.each([
    ["anthropic", `${HUB}/anthropic`, `${HUB}/anthropic/v1/models?limit=1000`],
    ["anthropic", `${HUB}/anthropic/v1/`, `${HUB}/anthropic/v1/models?limit=1000`],
    ["openai", `${HUB}/openai/v1`, `${HUB}/openai/v1/models`],
  ])("lists %s models from %s", (shape, base, expected) => {
    expect(modelsUrl(shape, base)).toBe(expected);
  });

  it("follows Anthropic pages and calls each shape's endpoint", () => {
    expect(modelsUrl("anthropic", `${HUB}/anthropic`, "m-2")).toBe(
      `${HUB}/anthropic/v1/models?limit=1000&after_id=m-2`,
    );
    expect(
      parseModelPage("anthropic", {
        data: [{ id: "a" }, { id: "b" }],
        has_more: true,
        last_id: "b",
      }),
    ).toEqual({ ids: ["a", "b"], next: "b" });
    expect(parseModelPage("openai", { data: [{ id: "gpt" }], has_more: true })).toEqual({
      ids: ["gpt"],
      next: undefined,
    });
    expect(callUrl("anthropic", `${HUB}/anthropic`)).toBe(`${HUB}/anthropic/v1/messages`);
    expect(callUrl("openai", `${HUB}/openai/v1/`)).toBe(`${HUB}/openai/v1/chat/completions`);
  });

  it("sends the key only in its shape's header and asks only for the base's origin", () => {
    expect(headersFor("anthropic", "k")).toMatchObject({ "x-api-key": "k" });
    expect(headersFor("anthropic", "k")).not.toHaveProperty("authorization");
    expect(headersFor("openai", "k")).toMatchObject({ authorization: "Bearer k" });
    expect(headersFor("openai", "k")).not.toHaveProperty("x-api-key");
    expect(originPattern(`${HUB}/anthropic`)).toBe("https://hub.example.com/*");
    expect(originPattern("file:///etc")).toBeNull();
    expect(originPattern("not a url")).toBeNull();
  });

  it("reads the gateway's errors in either shape", () => {
    expect(
      errorMessage(401, {
        type: "error",
        error: { type: "authentication_error", message: "Revoked." },
      }),
    ).toBe("HTTP 401: Revoked.");
    expect(errorMessage(502, undefined)).toBe("HTTP 502");
  });

  const turns = [
    { role: "user", text: "Find the price" },
    { role: "assistant", text: "Reading.", calls: [{ id: "c1", name: "read_page", input: {} }] },
    { role: "tool", results: [{ id: "c1", output: "Title: Shop" }] },
  ];
  const tools = [{ name: "read_page", description: "Read.", parameters: { type: "object" } }];

  it("translates a tool conversation to Anthropic Messages and back", () => {
    const body = toRequestBody("anthropic", { model: "claude", system: "S", tools, turns });
    expect(body.system).toBe("S");
    expect(body.tools).toEqual([
      { name: "read_page", description: "Read.", input_schema: { type: "object" } },
    ]);
    expect(body.messages).toEqual([
      { role: "user", content: "Find the price" },
      {
        role: "assistant",
        content: [
          { type: "text", text: "Reading." },
          { type: "tool_use", id: "c1", name: "read_page", input: {} },
        ],
      },
      {
        role: "user",
        content: [{ type: "tool_result", tool_use_id: "c1", content: "Title: Shop" }],
      },
    ]);
    expect(
      parseAnswer("anthropic", {
        content: [
          { type: "text", text: "Clicking" },
          { type: "tool_use", id: "c2", name: "click", input: { index: 3 } },
        ],
      }),
    ).toEqual({
      role: "assistant",
      text: "Clicking",
      calls: [{ id: "c2", name: "click", input: { index: 3 } }],
    });
  });

  it("translates a tool conversation to OpenAI Chat Completions and back", () => {
    const body = toRequestBody("openai", { model: "gpt", system: "S", tools, turns });
    expect(body.tools[0]).toEqual({
      type: "function",
      function: { name: "read_page", description: "Read.", parameters: { type: "object" } },
    });
    expect(body.messages).toEqual([
      { role: "system", content: "S" },
      { role: "user", content: "Find the price" },
      {
        role: "assistant",
        content: "Reading.",
        tool_calls: [
          { id: "c1", type: "function", function: { name: "read_page", arguments: "{}" } },
        ],
      },
      { role: "tool", tool_call_id: "c1", content: "Title: Shop" },
    ]);
    expect(
      parseAnswer("openai", {
        choices: [
          {
            message: {
              content: null,
              tool_calls: [{ id: "c2", function: { name: "type", arguments: "not json" } }],
            },
          },
        ],
      }),
    ).toEqual({ role: "assistant", text: "", calls: [{ id: "c2", name: "type", input: {} }] });
  });
});
