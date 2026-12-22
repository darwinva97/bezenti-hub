import {
  isSecretReference,
  type EnvironmentId,
  type SecretReference,
  type SettingsSecretValue,
} from "@t3tools/contracts";
import { readForgejoAccessServiceTokens } from "@t3tools/client-runtime/source-control-clients";
import { useState } from "react";

import { useEnvironmentSettings } from "../../hooks/useSettings";
import { serverEnvironment } from "../../state/server";
import { useAtomCommand } from "../../state/use-atom-command";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { Label } from "../ui/label";
import { SecretSourceInput, useSecretSources } from "./SecretSourceInput";

/** A Cloudflare Access service token per Forgejo host, for servers behind Access. */
export function ForgejoAccessSettings({
  environmentId,
  onSaved,
}: {
  readonly environmentId: EnvironmentId;
  readonly onSaved: () => void;
}) {
  const { accessClientIds, accessClientSecrets } = useEnvironmentSettings(
    environmentId,
    readForgejoAccessServiceTokens,
  );
  const updateSettings = useAtomCommand(serverEnvironment.updateSettings, {
    label: "save Cloudflare Access service token",
  });
  const secretSources = useSecretSources(environmentId);
  const [host, setHost] = useState("");
  const [pending, setPending] = useState<{
    readonly key: string;
    readonly clientId: string;
    readonly secret: string | SecretReference;
  } | null>(null);
  const [saving, setSaving] = useState(false);
  const normalizedHost = host.trim().toLowerCase();
  const savedId = accessClientIds[normalizedHost];
  const savedSecret = accessClientSecrets[normalizedHost];
  const sourceKey = JSON.stringify([normalizedHost, savedId ?? "", savedSecret ?? ""]);
  const draft =
    pending?.key === sourceKey
      ? pending
      : {
          key: sourceKey,
          clientId: savedId ?? "",
          secret: isSecretReference(savedSecret) ? savedSecret : "",
        };
  const clientId = draft.clientId.trim();
  const secret = typeof draft.secret === "string" ? draft.secret.trim() : draft.secret;
  // A saved secret stays when only the client id changes; its redaction marker keeps it.
  const secretReady = secret !== "" || savedSecret !== undefined;
  const savedHosts = Object.keys(accessClientIds);

  const save = async (
    ids: Readonly<Record<string, string>>,
    secrets: Readonly<Record<string, SettingsSecretValue>>,
  ) => {
    setSaving(true);
    const result = await updateSettings({
      environmentId,
      input: {
        patch: {
          sourceControlHosts: {
            forgejo: { accessClientIds: ids, accessClientSecrets: secrets },
          },
        },
      },
    });
    setSaving(false);
    if (result._tag === "Success") {
      setPending(null);
      onSaved();
    }
  };
  const otherIds = Object.fromEntries(
    Object.entries(accessClientIds).filter(([savedHost]) => savedHost !== normalizedHost),
  );

  return (
    <form
      className="grid gap-3"
      onSubmit={(event) => {
        event.preventDefault();
        if (!normalizedHost || !clientId || !secretReady) return;
        void save(
          { ...accessClientIds, [normalizedHost]: clientId },
          secret === ""
            ? accessClientSecrets
            : { ...accessClientSecrets, [normalizedHost]: secret },
        );
      }}
    >
      <fieldset disabled={saving} className="contents">
        <p className="max-w-2xl text-xs leading-relaxed text-muted-foreground">
          For a server behind Cloudflare Access, save a service token for its host. The server sends
          it only to that host, with the token saved above; the fj and gt logins are not used there.
        </p>
        <div className="grid gap-3 sm:grid-cols-[12rem_1fr_1fr]">
          <div className="grid gap-1.5">
            <Label htmlFor={`forgejo-access-host-${environmentId}`}>Host</Label>
            <Input
              id={`forgejo-access-host-${environmentId}`}
              autoComplete="off"
              size="sm"
              placeholder="forgejo.example.com"
              value={host}
              onChange={(event) => setHost(event.target.value)}
            />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor={`forgejo-access-id-${environmentId}`}>Client ID</Label>
            <Input
              id={`forgejo-access-id-${environmentId}`}
              autoComplete="off"
              size="sm"
              value={draft.clientId}
              onChange={(event) => setPending({ ...draft, clientId: event.target.value })}
            />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor={`forgejo-access-secret-${environmentId}`}>Client secret</Label>
            <SecretSourceInput
              id={`forgejo-access-secret-${environmentId}`}
              size="sm"
              aria-label="Cloudflare Access client secret"
              configured={savedSecret !== undefined && !isSecretReference(savedSecret)}
              value={draft.secret}
              sources={secretSources}
              onChange={(event) => setPending({ ...draft, secret: event.target.value })}
              onSecretChange={(next) => setPending({ ...draft, secret: next ?? "" })}
            />
          </div>
        </div>
        <div className="flex items-center justify-between gap-3">
          <p className="text-xs text-muted-foreground">
            {savedHosts.length === 0
              ? "No Cloudflare Access service token saved."
              : `Saved for ${savedHosts.join(", ")}.`}
          </p>
          <div className="flex shrink-0 gap-2">
            {savedId !== undefined ? (
              <Button
                size="xs"
                variant="outline"
                disabled={saving}
                onClick={() =>
                  void save(otherIds, { ...accessClientSecrets, [normalizedHost]: "" })
                }
              >
                Remove
              </Button>
            ) : null}
            <Button
              type="submit"
              size="xs"
              disabled={!normalizedHost || !clientId || !secretReady || saving}
            >
              Save
            </Button>
          </div>
        </div>
      </fieldset>
    </form>
  );
}
