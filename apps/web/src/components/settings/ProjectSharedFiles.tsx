import {
  type AtomCommandResult,
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";
import type { EnvironmentId, ProjectId, SharedFilesHistory } from "@t3tools/contracts";
import { useEffect, useState } from "react";

import { useHubEnvironments } from "~/environments/primary/useHubEnvironments";
import { projectEnvironment } from "~/state/projects";
import { useAtomCommand } from "~/state/use-atom-command";
import { Button } from "../ui/button";
import { toastManager } from "../ui/toast";
import { SettingsRow, SettingsSection } from "./settingsLayout";

type Loaded =
  | { readonly status: "loading" }
  | { readonly status: "ready"; readonly history: SharedFilesHistory }
  | { readonly status: "failed"; readonly message: string };

const messageOf = (failure: unknown, fallback: string) =>
  failure instanceof Error && failure.message.length > 0 ? failure.message : fallback;

/**
 * «Shared files» (issue #31): what the Project's Threads shared, newest first, with Undo for who
 * made the latest change or an Admin, and Turn off for an Admin.
 */
export function ProjectSharedFilesSettings({
  environmentId,
  projectId,
}: {
  readonly environmentId: EnvironmentId;
  readonly projectId: ProjectId;
}) {
  const hubEnvironments = useHubEnvironments();
  const loadHistory = useAtomCommand(projectEnvironment.sharedFilesHistory, {
    reportFailure: false,
  });
  const undo = useAtomCommand(projectEnvironment.sharedFilesUndo, { reportFailure: false });
  const disable = useAtomCommand(projectEnvironment.sharedFilesDisable, { reportFailure: false });
  const [loaded, setLoaded] = useState<Loaded>({ status: "loading" });
  const [busy, setBusy] = useState(false);

  const reload = () =>
    loadHistory({ environmentId, input: { projectId } }).then((result): Loaded | null =>
      isAtomCommandInterrupted(result)
        ? null
        : result._tag === "Success"
          ? { status: "ready", history: result.value }
          : {
              status: "failed",
              message: messageOf(squashAtomCommandFailure(result), "Could not read them."),
            },
    );

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- reads the Hub repository's history when the section opens.
  useEffect(() => {
    let current = true;
    void loadHistory({ environmentId, input: { projectId } }).then((result) => {
      if (!current || isAtomCommandInterrupted(result)) return;
      setLoaded(
        result._tag === "Success"
          ? { status: "ready", history: result.value }
          : {
              status: "failed",
              message: messageOf(squashAtomCommandFailure(result), "Could not read them."),
            },
      );
    });
    return () => {
      current = false;
    };
  }, [environmentId, loadHistory, projectId]);

  if (hubEnvironments.length === 0) return null;

  const act = async (run: () => Promise<AtomCommandResult<unknown, unknown>>, failure: string) => {
    setBusy(true);
    const result = await run();
    setBusy(false);
    if (result._tag === "Failure" && !isAtomCommandInterrupted(result)) {
      toastManager.add({
        type: "error",
        title: failure,
        description: messageOf(squashAtomCommandFailure(result), "An error occurred."),
      });
    }
    const next = await reload();
    if (next !== null) setLoaded(next);
  };

  const history = loaded.status === "ready" ? loaded.history : null;
  const latest = history?.entries[0];
  return (
    <SettingsSection title="Shared files">
      <SettingsRow
        title="Files shared with this Project"
        description={
          loaded.status === "failed"
            ? loaded.message
            : history === null
              ? "Loading…"
              : history.entries.length === 0
                ? "Nothing shared yet. A Thread's creator shares its files from the Thread's menu: Share files with Project…"
                : "New Threads of this Project start from the latest shared files, on any machine of its Space. Ignored files are never shared."
        }
        control={
          history === null || latest === undefined ? null : (
            <div className="flex gap-2">
              {history.canUndoLatest ? (
                <Button
                  size="sm"
                  variant="outline"
                  disabled={busy}
                  onClick={() =>
                    void act(
                      () => undo({ environmentId, input: { projectId, commit: latest.commit } }),
                      "Could not undo",
                    )
                  }
                >
                  Undo latest
                </Button>
              ) : null}
              {history.canDisable ? (
                <Button
                  size="sm"
                  variant="destructive-outline"
                  disabled={busy}
                  onClick={() =>
                    void act(
                      () => disable({ environmentId, input: { projectId } }),
                      "Could not turn off shared files",
                    )
                  }
                >
                  Turn off
                </Button>
              ) : null}
            </div>
          )
        }
      />
      {history === null || history.entries.length === 0 ? null : (
        <ul
          aria-label="Shared files history"
          className="flex flex-col gap-1 px-3 pb-3 text-sm sm:px-4"
        >
          {history.entries.map((entry) => (
            <li key={entry.commit}>
              <span className="font-medium">{entry.userName ?? "Someone"}</span>{" "}
              {entry.kind === "undo" ? "undid the previous change" : "shared files"}
              <span className="text-muted-foreground">
                {" "}
                · {new Date(entry.at).toLocaleString()}
              </span>
            </li>
          ))}
        </ul>
      )}
    </SettingsSection>
  );
}
