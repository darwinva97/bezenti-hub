import { isSecretReference, settingsSecretLiteral } from "@t3tools/contracts";
import * as Effect from "effect/Effect";
import * as Redacted from "effect/Redacted";

import { HostCredentialSettings, readSourceControlHostSettings } from "../shared/definition.ts";
import type * as SourceControlHost from "./SourceControlHost.ts";

export interface SavedHostToken {
  readonly token: Redacted.Redacted<string>;
  readonly credentialSource: "settings" | "secret-provider";
}

/**
 * The tokens saved per host in Settings for one host kind, read fresh so a changed secret provider
 * reference counts after a refresh. Unreadable settings read as none saved.
 */
export const readSavedHostTokens = Effect.fn("SourceControlHost.readSavedHostTokens")(function* (
  host: SourceControlHost.SourceControlHost["Service"],
  kind: string,
) {
  const tokensOf = (hosts: Readonly<Record<string, unknown>> | undefined) =>
    readSourceControlHostSettings(HostCredentialSettings, hosts?.[kind]).tokens;
  const resolved = yield* host.settings.getWithSecrets(kind).pipe(
    Effect.map((settings) => tokensOf(settings.sourceControlHosts)),
    Effect.orElseSucceed(() => ({})),
  );
  const saved = yield* host.settings.get.pipe(
    Effect.map((settings) => tokensOf(settings.sourceControlHosts)),
    Effect.orElseSucceed(() => ({}) as ReturnType<typeof tokensOf>),
  );
  const tokens = new Map<string, SavedHostToken>();
  for (const [name, value] of Object.entries(resolved)) {
    const token = settingsSecretLiteral(value).trim();
    if (token === "") continue;
    tokens.set(name, {
      token: Redacted.make(token),
      credentialSource: isSecretReference(saved[name]) ? "secret-provider" : "settings",
    });
  }
  return tokens as ReadonlyMap<string, SavedHostToken>;
});
