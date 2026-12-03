import { settingsSecretLiteral } from "@t3tools/contracts";
import type * as SourceControlHost from "@t3tools/source-control-core/server/SourceControlHost";
import * as Effect from "effect/Effect";
import * as Redacted from "effect/Redacted";

import { readForgejoAccessSettings } from "../shared/definition.ts";

/** A Cloudflare Access service token saved in Settings for one Forgejo host (#32 ticket 06). */
export interface AccessServiceToken {
  readonly clientId: string;
  /** None when the secret is missing or its secret provider could not be read. */
  readonly clientSecret: Redacted.Redacted<string> | undefined;
}

/**
 * The hosts behind Cloudflare Access, by their saved client id, read fresh so a changed secret
 * counts on the next call.
 */
export const readAccessServiceTokens = Effect.fn("ForgejoAccess.readServiceTokens")(function* (
  host: SourceControlHost.SourceControlHost["Service"],
) {
  const forgejoOf = (hosts: Readonly<Record<string, unknown>> | undefined) =>
    readForgejoAccessSettings(hosts?.forgejo);
  const none = forgejoOf(undefined);
  const { accessClientIds } = yield* host.settings.get.pipe(
    Effect.map((settings) => forgejoOf(settings.sourceControlHosts)),
    Effect.orElseSucceed(() => none),
  );
  const { accessClientSecrets } = yield* host.settings.getWithSecrets("forgejo").pipe(
    Effect.map((settings) => forgejoOf(settings.sourceControlHosts)),
    Effect.orElseSucceed(() => none),
  );
  const tokens = new Map<string, AccessServiceToken>();
  for (const [name, clientId] of Object.entries(accessClientIds)) {
    const secret = settingsSecretLiteral(accessClientSecrets[name]).trim();
    tokens.set(name, {
      clientId,
      clientSecret: secret === "" ? undefined : Redacted.make(secret),
    });
  }
  return tokens as ReadonlyMap<string, AccessServiceToken>;
});

export const accessHeaderLines = (token: {
  readonly clientId: string;
  readonly clientSecret: Redacted.Redacted<string>;
}) => [
  `CF-Access-Client-Id: ${token.clientId}`,
  `CF-Access-Client-Secret: ${Redacted.value(token.clientSecret)}`,
];
