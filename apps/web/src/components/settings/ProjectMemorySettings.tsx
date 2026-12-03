import {
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";
import {
  type EnvironmentId,
  PROJECT_MEMORY_MAX_BYTES,
  type ProjectId,
  type ProjectMemory,
} from "@t3tools/contracts";
import { useEffect, useState } from "react";

import { useHubEnvironments } from "~/environments/primary/useHubEnvironments";
import { projectEnvironment } from "~/state/projects";
import { useAtomCommand } from "~/state/use-atom-command";
import { Button } from "../ui/button";
import { toastManager } from "../ui/toast";
import { SettingsRow, SettingsSection } from "./settingsLayout";

type Loaded =
  | { readonly status: "loading" }
  | { readonly status: "ready"; readonly memory: ProjectMemory }
  | { readonly status: "failed"; readonly message: string };

const messageOf = (failure: unknown, fallback: string) =>
  failure instanceof Error && failure.message.length > 0 ? failure.message : fallback;

const bytesOf = (text: string) => new TextEncoder().encode(text).length;

/**
 * «Memory»: the notes the Hub gives every agent session of this Project's Threads, on any
 * machine and with any AI account. Anyone in the Space but a Guest edits them; agents add notes.
 */
export function ProjectMemorySettings({
  environmentId,
  projectId,
}: {
  readonly environmentId: EnvironmentId;
  readonly projectId: ProjectId;
}) {
  const hubEnvironments = useHubEnvironments();
  const load = useAtomCommand(projectEnvironment.memoryGet, { reportFailure: false });
  const save = useAtomCommand(projectEnvironment.memoryPut, { reportFailure: false });
  const [loaded, setLoaded] = useState<Loaded>({ status: "loading" });
  const [draft, setDraft] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- reads the Hub's notes when the section opens.
  useEffect(() => {
    let current = true;
    void load({ environmentId, input: { projectId } }).then((result) => {
      if (!current || isAtomCommandInterrupted(result)) return;
      setLoaded(
        result._tag === "Success"
          ? { status: "ready", memory: result.value }
          : {
              status: "failed",
              message: messageOf(squashAtomCommandFailure(result), "Could not read them."),
            },
      );
    });
    return () => {
      current = false;
    };
  }, [environmentId, load, projectId]);

  if (hubEnvironments.length === 0) return null;

  const memory = loaded.status === "ready" ? loaded.memory : null;
  const text = draft ?? memory?.text ?? "";
  const changed = memory !== null && draft !== null && draft !== memory.text;
  const tooLarge = bytesOf(text) > PROJECT_MEMORY_MAX_BYTES;

  const onSave = async () => {
    if (memory === null) return;
    setBusy(true);
    const result = await save({
      environmentId,
      input: { projectId, text, revision: memory.revision },
    });
    setBusy(false);
    if (isAtomCommandInterrupted(result)) return;
    if (result._tag === "Success") {
      setLoaded({ status: "ready", memory: result.value });
      setDraft(null);
      return;
    }
    toastManager.add({
      type: "error",
      title: "Could not save the Project's memory",
      description: messageOf(squashAtomCommandFailure(result), "An error occurred."),
    });
  };

  const onReload = async () => {
    setBusy(true);
    const result = await load({ environmentId, input: { projectId } });
    setBusy(false);
    if (isAtomCommandInterrupted(result) || result._tag !== "Success") return;
    setLoaded({ status: "ready", memory: result.value });
    setDraft(null);
  };

  return (
    <SettingsSection title="Memory">
      <SettingsRow
        title="Notes every agent of this Project starts with"
        description={
          loaded.status === "failed"
            ? loaded.message
            : memory === null
              ? "Loading…"
              : memory.updatedAt === null
                ? "Rules and facts for this Project. Each new agent session of its Threads reads them first, on any machine and with any AI account. Agents can add notes; never put a secret here."
                : `Last changed ${new Date(memory.updatedAt).toLocaleString()}${
                    memory.updatedVia === "agent"
                      ? " by an agent"
                      : memory.updatedByName === null
                        ? ""
                        : ` by ${memory.updatedByName}`
                  }. Each new agent session of this Project reads these notes first.`
        }
        control={
          memory === null || !memory.canEdit ? null : (
            <div className="flex gap-2">
              <Button size="sm" variant="outline" disabled={busy} onClick={() => void onReload()}>
                Reload
              </Button>
              <Button
                size="sm"
                disabled={busy || !changed || tooLarge}
                onClick={() => void onSave()}
              >
                Save
              </Button>
            </div>
          )
        }
      />
      {memory === null ? null : (
        <div className="flex flex-col gap-1 px-3 pb-3 sm:px-4">
          <textarea
            aria-label="Project memory"
            className="min-h-48 w-full rounded-md border bg-background p-2 font-mono text-sm"
            readOnly={!memory.canEdit}
            disabled={busy}
            value={text}
            placeholder="- Commits carry no AI attribution.&#10;- Controllers hold no logic: they call the use case and the mapper."
            onChange={(event) => setDraft(event.target.value)}
          />
          <p className={tooLarge ? "text-destructive text-xs" : "text-muted-foreground text-xs"}>
            {bytesOf(text).toLocaleString()} of {PROJECT_MEMORY_MAX_BYTES.toLocaleString()} bytes
            {memory.canEdit ? "" : " · Guests read these notes but do not change them."}
          </p>
        </div>
      )}
    </SettingsSection>
  );
}
