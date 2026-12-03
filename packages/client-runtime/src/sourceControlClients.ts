import {
  builtInSourceControlDefinitions,
  readForgejoAccessSettings,
} from "@t3tools/source-control-definitions/registry";
import {
  HostCredentialSettings,
  readSourceControlHostSettings,
  type SourceControlAppSignIn,
  type SourceControlDefinition,
} from "@t3tools/source-control-core/shared/definition";
import type {
  ServerSettings,
  SourceControlAppAccessInput,
  SourceControlCredentialSource,
  SourceControlProviderDiscoveryItem,
} from "@t3tools/contracts";
import { parseGitRemoteRepository } from "@t3tools/shared/git";
import * as Option from "effect/Option";

export {
  isMonochromeSourceControlIcon,
  UNKNOWN_SOURCE_CONTROL_CLIENT,
  type ChangeRequestLink,
  type ChangeRequestTerminology,
  type HostAccountChoice,
  type HostCredentialSettings,
  type ParsedChangeRequestUrl,
  type ReferenceAutolink,
  type SourceControlAppSignIn,
  type SourceControlDefinition,
  type SourceControlHostCredentials,
  type SourceControlIcon,
} from "@t3tools/source-control-core/shared/definition";

export const sourceControlClients = builtInSourceControlDefinitions;

/** The saved per-hostname accounts and tokens of a host whose definition has `credentials`. */
export function readHostCredentialSettings(
  settings: Pick<ServerSettings, "sourceControlHosts">,
  kind: string,
): HostCredentialSettings {
  return readSourceControlHostSettings(HostCredentialSettings, settings.sourceControlHosts[kind]);
}

/** Forgejo's Cloudflare Access service tokens saved per hostname (#32 ticket 06). */
export function readForgejoAccessServiceTokens(
  settings: Pick<ServerSettings, "sourceControlHosts">,
) {
  return readForgejoAccessSettings(settings.sourceControlHosts.forgejo);
}

/** A host's change request term where it opens a sentence: "Merge request merged". */
export function capitalizeTerm(term: string): string {
  return term.charAt(0).toUpperCase() + term.slice(1);
}

/** The repository a remote names, when its host has an app sign-in that could reach it. */
export function appSignInTargetForRemote(remoteUrl: string): {
  readonly definition: SourceControlDefinition;
  readonly appSignIn: SourceControlAppSignIn;
  readonly input: SourceControlAppAccessInput;
} | null {
  const parsed = parseGitRemoteRepository(remoteUrl);
  const provider = sourceControlClients.recognizeRemote(remoteUrl);
  const definition = provider ? sourceControlClients.find(provider.kind) : undefined;
  const appSignIn = definition?.credentials?.appSignIn;
  if (parsed === null || definition === undefined || appSignIn === undefined) return null;
  if (!appSignIn.hosts.includes(parsed.host)) return null;
  // The parser lowercases; keep the remote's own casing for display when it names the same path.
  const asWritten = remoteUrl
    .trim()
    .replace(/\.git\/?$/i, "")
    .split(/[/:]/)
    .slice(-2)
    .join("/");
  const repository = asWritten.toLowerCase() === parsed.path ? asWritten : parsed.path;
  return {
    definition,
    appSignIn,
    input: { provider: definition.kind, host: parsed.host, repository },
  };
}

const CREDENTIAL_SOURCE_LABELS: Record<SourceControlCredentialSource, string> = {
  settings: "token saved in Settings",
  "secret-provider": "token from a secret provider",
  "environment-variable": "token from the server environment",
  "cli-login": "CLI login",
  none: "no credential",
};

export function sourceControlCredentialSourceLabel(
  source: SourceControlCredentialSource | undefined,
): string | null {
  return source === undefined ? null : CREDENTIAL_SOURCE_LABELS[source];
}

/** One line for a provider's row: whether it is usable, which CLI, its credential's source, and why not. */
export function sourceControlProviderStatusLine(item: SourceControlProviderDiscoveryItem): string {
  if (item.status !== "available") return "Not installed";
  const { auth } = item;
  const status =
    auth.status === "authenticated"
      ? "Authenticated"
      : auth.status === "unauthenticated"
        ? "Not authenticated"
        : "Status unknown";
  const source = sourceControlCredentialSourceLabel(auth.credentialSource);
  const cli = [Option.getOrNull(item.version), item.executablePath && `at ${item.executablePath}`]
    .filter(Boolean)
    .join(" ");
  return [status, source && `Credential: ${source}`, cli, Option.getOrNull(auth.detail)]
    .filter(Boolean)
    .join(" · ");
}
