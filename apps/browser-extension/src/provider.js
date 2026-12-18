/**
 * The two wire shapes the agent speaks (Anthropic Messages, OpenAI Chat Completions), pure apart
 * from `fetch`. The key goes in its shape's header only, never in the address.
 */

/** @typedef {"anthropic" | "openai"} Shape */

/** The base without trailing slashes; an Anthropic base also without its `/v1`. */
export function normalizeBase(shape, base) {
  const trimmed = base.trim().replace(/\/+$/u, "");
  return shape === "anthropic" ? trimmed.replace(/\/v1$/u, "") : trimmed;
}

/** The origin pattern the extension asks host permission for, or null for a bad URL. */
export function originPattern(base) {
  try {
    const url = new URL(base);
    if (url.protocol !== "https:" && url.protocol !== "http:") return null;
    return `${url.origin}/*`;
  } catch {
    return null;
  }
}

export function headersFor(shape, key) {
  return shape === "anthropic"
    ? {
        "content-type": "application/json",
        "x-api-key": key,
        "anthropic-version": "2023-06-01",
        "anthropic-dangerous-direct-browser-access": "true",
      }
    : { "content-type": "application/json", authorization: `Bearer ${key}` };
}

export function modelsUrl(shape, base, afterId) {
  const root = normalizeBase(shape, base);
  if (shape === "openai") return `${root}/models`;
  const query = new URLSearchParams({ limit: "1000" });
  if (afterId !== undefined) query.set("after_id", afterId);
  return `${root}/v1/models?${query}`;
}

export function callUrl(shape, base) {
  const root = normalizeBase(shape, base);
  return shape === "anthropic" ? `${root}/v1/messages` : `${root}/chat/completions`;
}

/** One page of a model list: its ids, and where the next page starts (Anthropic only). */
export function parseModelPage(shape, body) {
  const data = Array.isArray(body?.data) ? body.data : [];
  const ids = data.map((model) => model?.id).filter((id) => typeof id === "string");
  const next = shape === "anthropic" && body?.has_more === true ? body?.last_id : undefined;
  return { ids, next: typeof next === "string" ? next : undefined };
}

/** The message an error body carries in either shape, else the HTTP status. */
export function errorMessage(status, body) {
  const message = body?.error?.message;
  return typeof message === "string" && message.length > 0
    ? `HTTP ${status}: ${message}`
    : `HTTP ${status}`;
}

async function request(url, init) {
  const response = await fetch(url, { ...init, credentials: "omit" });
  const body = await response.json().catch(() => undefined);
  if (!response.ok) throw new Error(errorMessage(response.status, body));
  return body;
}

export async function listModels({ shape, baseUrl, apiKey }) {
  const ids = [];
  let after;
  for (let page = 0; page < 20; page += 1) {
    const body = await request(modelsUrl(shape, baseUrl, after), {
      headers: headersFor(shape, apiKey),
    });
    const parsed = parseModelPage(shape, body);
    ids.push(...parsed.ids);
    if (parsed.next === undefined) break;
    after = parsed.next;
  }
  return [...new Set(ids)];
}

/**
 * A conversation kept in one neutral form: `{ role: "user", text }`,
 * `{ role: "assistant", text, calls: [{ id, name, input }] }` and
 * `{ role: "tool", results: [{ id, output }] }`.
 */
export function toRequestBody(shape, { model, system, tools, turns }) {
  if (shape === "anthropic") {
    return {
      model,
      max_tokens: 4096,
      system,
      tools: tools.map((tool) => ({
        name: tool.name,
        description: tool.description,
        input_schema: tool.parameters,
      })),
      messages: turns.map((turn) => {
        if (turn.role === "user") return { role: "user", content: turn.text };
        if (turn.role === "tool") {
          return {
            role: "user",
            content: turn.results.map((result) => ({
              type: "tool_result",
              tool_use_id: result.id,
              content: result.output,
            })),
          };
        }
        return {
          role: "assistant",
          content: [
            ...(turn.text ? [{ type: "text", text: turn.text }] : []),
            ...turn.calls.map((call) => ({
              type: "tool_use",
              id: call.id,
              name: call.name,
              input: call.input,
            })),
          ],
        };
      }),
    };
  }
  return {
    model,
    tools: tools.map((tool) => ({
      type: "function",
      function: { name: tool.name, description: tool.description, parameters: tool.parameters },
    })),
    messages: [
      { role: "system", content: system },
      ...turns.flatMap((turn) => {
        if (turn.role === "user") return [{ role: "user", content: turn.text }];
        if (turn.role === "tool") {
          return turn.results.map((result) => ({
            role: "tool",
            tool_call_id: result.id,
            content: result.output,
          }));
        }
        return [
          {
            role: "assistant",
            content: turn.text || null,
            ...(turn.calls.length > 0
              ? {
                  tool_calls: turn.calls.map((call) => ({
                    id: call.id,
                    type: "function",
                    function: { name: call.name, arguments: JSON.stringify(call.input) },
                  })),
                }
              : {}),
          },
        ];
      }),
    ],
  };
}

function parseArguments(text) {
  try {
    const value = JSON.parse(text);
    return value !== null && typeof value === "object" ? value : {};
  } catch {
    return {};
  }
}

/** The assistant turn an answer holds, in the neutral form. */
export function parseAnswer(shape, body) {
  if (shape === "anthropic") {
    const blocks = Array.isArray(body?.content) ? body.content : [];
    return {
      role: "assistant",
      text: blocks
        .filter((block) => block?.type === "text")
        .map((block) => block.text)
        .join("\n"),
      calls: blocks
        .filter((block) => block?.type === "tool_use")
        .map((block) => ({ id: block.id, name: block.name, input: block.input ?? {} })),
    };
  }
  const message = body?.choices?.[0]?.message ?? {};
  const calls = Array.isArray(message.tool_calls) ? message.tool_calls : [];
  return {
    role: "assistant",
    text: typeof message.content === "string" ? message.content : "",
    calls: calls.map((call) => ({
      id: call.id,
      name: call.function?.name,
      input: parseArguments(call.function?.arguments ?? "{}"),
    })),
  };
}

export async function complete(settings, conversation, signal) {
  const body = await request(callUrl(settings.shape, settings.baseUrl), {
    method: "POST",
    headers: headersFor(settings.shape, settings.apiKey),
    body: JSON.stringify(toRequestBody(settings.shape, { model: settings.model, ...conversation })),
    signal,
  });
  return parseAnswer(settings.shape, body);
}
