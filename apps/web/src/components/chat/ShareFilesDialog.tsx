import { useAtomValue } from "@effect/atom-react";
import { isScratchProject } from "@t3tools/client-runtime/state/projects";
import {
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";
import type {
  ScopedThreadRef,
  SharedFilesPrepared,
  SharedFilesPullResult,
} from "@t3tools/contracts";
import { Atom } from "effect/reactivity";
import { useEffect, useState } from "react";

import { readHubEnvironments } from "~/environments/primary/useHubEnvironments";
import { appAtomRegistry } from "~/rpc/atomRegistry";
import { readThreadRolePermissions } from "~/state/currentSpace";
import { readProject, readThreadShell } from "~/state/entities";
import { projectEnvironment } from "~/state/projects";
import { environmentServerConfigsAtom } from "~/state/server";
import { useAtomCommand } from "~/state/use-atom-command";
import { Button } from "../ui/button";
import {
  Dialog,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogPanel,
  DialogPopup,
  DialogTitle,
} from "../ui/dialog";
import { Spinner } from "../ui/spinner";
import { toastManager } from "../ui/toast";

/** Which Thread has the share or the pull dialog open. */
const shareFilesDialogAtom = Atom.make<{
  readonly threadRef: ScopedThreadRef;
  readonly mode: "share" | "pull";
} | null>(null).pipe(Atom.keepAlive, Atom.withLabel("shared-files:dialog-thread"));

export function openShareFilesDialog(threadRef: ScopedThreadRef): void {
  appAtomRegistry.set(shareFilesDialogAtom, { threadRef, mode: "share" });
}

export function openPullSharedFilesDialog(threadRef: ScopedThreadRef): void {
  appAtomRegistry.set(shareFilesDialogAtom, { threadRef, mode: "pull" });
}

/** Its creator shares a Thread of a Project, on a Hub with Environments; the Hub checks the rest. */
export function canShareThreadFiles(threadRef: ScopedThreadRef): boolean {
  const thread = readThreadShell(threadRef);
  if (thread === null || readHubEnvironments().length === 0) return false;
  if (!readThreadRolePermissions(threadRef.environmentId, thread.source).canContinue) return false;
  const project = readProject({
    environmentId: threadRef.environmentId,
    projectId: thread.projectId,
  });
  const config = appAtomRegistry.get(environmentServerConfigsAtom).get(threadRef.environmentId);
  return project !== null && !isScratchProject(project, config?.scratchWorkspaceRoot ?? null);
}

export function ShareFilesDialogHost() {
  const open = useAtomValue(shareFilesDialogAtom);
  if (open === null) return null;
  const { threadRef, mode } = open;
  const Dialog = mode === "share" ? ShareFilesDialog : PullSharedFilesDialog;
  return (
    <Dialog
      key={`${mode}:${threadRef.environmentId}:${threadRef.threadId}`}
      threadRef={threadRef}
      onClose={() => appAtomRegistry.set(shareFilesDialogAtom, null)}
    />
  );
}

type State =
  | { readonly status: "preparing" }
  | { readonly status: "ready"; readonly prepared: SharedFilesPrepared }
  | { readonly status: "sharing"; readonly prepared: SharedFilesPrepared }
  | { readonly status: "failed"; readonly message: string };

const STATUS_LABELS: Record<string, string> = { A: "added", D: "removed" };

const messageOf = (failure: unknown, fallback: string) =>
  failure instanceof Error && failure.message.length > 0 ? failure.message : fallback;

const sizeLabel = (bytes: number) =>
  bytes < 1024 * 1024 ? `${Math.ceil(bytes / 1024)} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`;

function ShareFilesDialog({
  threadRef,
  onClose,
}: {
  readonly threadRef: ScopedThreadRef;
  readonly onClose: () => void;
}) {
  const prepare = useAtomCommand(projectEnvironment.sharedFilesPrepare, { reportFailure: false });
  const share = useAtomCommand(projectEnvironment.sharedFilesShare, { reportFailure: false });
  const [state, setState] = useState<State>({ status: "preparing" });

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- uploads the Thread's files from its machine once, as the dialog opens.
  useEffect(() => {
    let current = true;
    void prepare({
      environmentId: threadRef.environmentId,
      input: { threadId: threadRef.threadId },
    }).then((result) => {
      if (!current || isAtomCommandInterrupted(result)) return;
      setState(
        result._tag === "Success"
          ? { status: "ready", prepared: result.value }
          : {
              status: "failed",
              message: messageOf(
                squashAtomCommandFailure(result),
                "The Thread's files could not be read.",
              ),
            },
      );
    });
    return () => {
      current = false;
    };
  }, [prepare, threadRef]);

  const submit = async (prepared: SharedFilesPrepared) => {
    setState({ status: "sharing", prepared });
    const result = await share({
      environmentId: threadRef.environmentId,
      input: { threadId: threadRef.threadId, prepared: prepared.prepared, tip: prepared.tip },
    });
    if (isAtomCommandInterrupted(result)) return;
    if (result._tag === "Success") {
      toastManager.add({ type: "success", title: "Files shared with the Project" });
      onClose();
      return;
    }
    setState({
      status: "failed",
      message: messageOf(squashAtomCommandFailure(result), "The files could not be shared."),
    });
  };

  const prepared = state.status === "ready" || state.status === "sharing" ? state.prepared : null;
  const changes = prepared?.changes;
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && state.status !== "sharing") onClose();
      }}
    >
      <DialogPopup className="max-w-lg">
        <DialogHeader>
          <DialogTitle>Share files with the Project</DialogTitle>
          <DialogDescription>
            New Threads of this Project start from these files, for everyone in its Space and on any
            of its machines. Ignored files (such as .env and dependencies) stay here.
          </DialogDescription>
        </DialogHeader>
        <DialogPanel>
          <div className="flex flex-col gap-3 text-sm">
            {state.status === "preparing" ? (
              <p role="status" className="flex items-center gap-2">
                <Spinner /> Reading this Thread's files…
              </p>
            ) : null}
            {state.status === "failed" ? (
              <p role="alert" className="text-destructive">
                {state.message}
              </p>
            ) : null}
            {changes === undefined ? null : (
              <>
                <p role="status">
                  {changes.added} added, {changes.changed} changed, {changes.removed} removed (
                  {sizeLabel(changes.bytes)})
                </p>
                {changes.paths.length === 0 ? null : (
                  <ul
                    aria-label="Files that change"
                    className="max-h-48 overflow-y-auto font-mono text-xs"
                  >
                    {changes.paths.map((entry) => (
                      <li key={entry.path}>
                        {entry.path}{" "}
                        <span className="text-muted-foreground">
                          {STATUS_LABELS[entry.status] ?? "changed"}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
                {prepared === null || prepared.skippedFiles.length === 0 ? null : (
                  <p className="text-muted-foreground">
                    Left out for their size: {prepared.skippedFiles.join(", ")}
                  </p>
                )}
                {prepared?.refusal == null ? null : (
                  <p role="alert" className="text-destructive">
                    {prepared.refusal.message}
                  </p>
                )}
              </>
            )}
          </div>
        </DialogPanel>
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={state.status === "sharing"}>
            Cancel
          </Button>
          <Button
            onClick={() => prepared !== null && void submit(prepared)}
            disabled={state.status !== "ready" || prepared?.refusal != null}
          >
            {state.status === "sharing" ? <Spinner /> : null}
            Share
          </Button>
        </DialogFooter>
      </DialogPopup>
    </Dialog>
  );
}

type PullState =
  | { readonly status: "confirm" }
  | { readonly status: "pulling" }
  | { readonly status: "conflict"; readonly result: SharedFilesPullResult }
  | { readonly status: "failed"; readonly message: string };

const countsLabel = (result: SharedFilesPullResult) =>
  `${result.changes.added} added, ${result.changes.changed} changed, ${result.changes.removed} removed`;

function PullSharedFilesDialog({
  threadRef,
  onClose,
}: {
  readonly threadRef: ScopedThreadRef;
  readonly onClose: () => void;
}) {
  const pull = useAtomCommand(projectEnvironment.sharedFilesPull, { reportFailure: false });
  const [state, setState] = useState<PullState>({ status: "confirm" });

  const submit = async () => {
    setState({ status: "pulling" });
    const result = await pull({
      environmentId: threadRef.environmentId,
      input: { threadId: threadRef.threadId },
    });
    if (isAtomCommandInterrupted(result)) return;
    if (result._tag !== "Success") {
      setState({
        status: "failed",
        message: messageOf(
          squashAtomCommandFailure(result),
          "The shared files could not be pulled.",
        ),
      });
      return;
    }
    if (result.value.status === "conflict") {
      setState({ status: "conflict", result: result.value });
      return;
    }
    toastManager.add(
      result.value.status === "pulled"
        ? { type: "success", title: "Pulled shared files", description: countsLabel(result.value) }
        : { type: "info", title: "This Thread already has the shared files" },
    );
    onClose();
  };

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && state.status !== "pulling") onClose();
      }}
    >
      <DialogPopup className="max-w-lg">
        <DialogHeader>
          <DialogTitle>Pull shared files</DialogTitle>
          <DialogDescription>
            Merges the files shared with this Project into this Thread's workspace, keeping its own
            changes. Undoing this Thread's last turn restores the files from before the pull.
          </DialogDescription>
        </DialogHeader>
        <DialogPanel>
          <div className="flex flex-col gap-3 text-sm">
            {state.status === "failed" ? (
              <p role="alert" className="text-destructive">
                {state.message}
              </p>
            ) : null}
            {state.status === "conflict" ? (
              <>
                <p role="alert" className="text-destructive">
                  This Thread and the shared files both changed these files, so nothing was pulled.
                  Resolve them here and pull again, or start a new Thread: it starts from the shared
                  files.
                </p>
                <ul
                  aria-label="Files in conflict"
                  className="max-h-48 overflow-y-auto font-mono text-xs"
                >
                  {state.result.conflicts.map((path) => (
                    <li key={path}>{path}</li>
                  ))}
                </ul>
              </>
            ) : null}
          </div>
        </DialogPanel>
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={state.status === "pulling"}>
            {state.status === "conflict" ? "Close" : "Cancel"}
          </Button>
          {state.status === "conflict" ? null : (
            <Button onClick={() => void submit()} disabled={state.status === "pulling"}>
              {state.status === "pulling" ? <Spinner /> : null}
              Pull
            </Button>
          )}
        </DialogFooter>
      </DialogPopup>
    </Dialog>
  );
}
