import type { SavedHostToken } from "@t3tools/source-control-core/server/hostTokens";
import * as Redacted from "effect/Redacted";

import { gitConfigEnv } from "../vcs/VcsProcess.ts";

const TOKEN_VARIABLE = "T3CODE_GIT_HTTPS_TOKEN";
// GitHub, GitLab and Forgejo accept a token as the password under any non-empty username.
const HELPER = `!f() { test "$1" = get && printf 'username=x-access-token\\npassword=%s\\n' "$${TOKEN_VARIABLE}"; }; f`;

/**
 * Environment for one `git` run that answers credential requests for the URL's host with its
 * saved Settings token. The token lives only in this process's environment; nothing touches disk.
 * The empty helper first drops the machine's helpers for that host so the saved token wins.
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
  const key = `credential.https://${url.host}.helper`;
  const reset = gitConfigEnv(input.env, key, "", input.platform);
  const helper = gitConfigEnv({ ...input.env, ...reset }, key, HELPER, input.platform);
  if (Object.keys(reset).length === 0 || Object.keys(helper).length === 0) return {};
  return { ...reset, ...helper, [TOKEN_VARIABLE]: Redacted.value(saved.token) };
}
