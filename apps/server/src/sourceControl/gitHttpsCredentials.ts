import type { SavedHostToken } from "@t3tools/source-control-core/server/hostTokens";
import { gitCredentialHelperEnv } from "@t3tools/shared/git";
import * as Redacted from "effect/Redacted";

const TOKEN_VARIABLE = "T3CODE_GIT_HTTPS_TOKEN";

/**
 * Environment for one `git` run that answers credential requests for the URL's host with its
 * saved Settings token. The token lives only in this process's environment; nothing touches disk.
 */
export function gitHttpsCredentialEnv(input: {
  readonly url: string;
  readonly tokens: ReadonlyMap<string, SavedHostToken>;
  readonly env: NodeJS.ProcessEnv;
  readonly platform: NodeJS.Platform;
}): NodeJS.ProcessEnv {
  const url = URL.parse(input.url);
  if (url?.protocol !== "https:") return {};
  const saved = input.tokens.get(url.host) ?? input.tokens.get(url.hostname);
  if (saved === undefined) return {};
  const config = gitCredentialHelperEnv(
    input.env,
    `https://${url.host}`,
    TOKEN_VARIABLE,
    input.platform,
  );
  if (Object.keys(config).length === 0) return {};
  return { ...config, [TOKEN_VARIABLE]: Redacted.value(saved.token) };
}
