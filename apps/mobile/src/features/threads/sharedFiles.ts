import {
  isAtomCommandInterrupted,
  runAtomCommand,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/shell";
import { AuthOrchestrationOperateScope, type SharedFilesChanges } from "@t3tools/contracts";
import type * as Cause from "effect/Cause";
import * as Haptics from "expo-haptics";

import * as Dialog from "../../components/ui/Dialog";
import { appAtomRegistry } from "../../state/atom-registry";
import { environmentProjects, projectEnvironment } from "../../state/projects";
import { readEnvironmentScope } from "../../state/session";

/** Issue #31: a Thread of a Project, on a Hub with Environments, that its viewer continues. */
export function canShareThreadFiles(
  thread: EnvironmentThreadShell,
  input: { readonly canContinue: boolean; readonly hubEnvironmentCount: number },
): boolean {
  if (!input.canContinue || input.hubEnvironmentCount === 0) return false;
  const project = appAtomRegistry.get(
    environmentProjects.projectAtom({
      environmentId: thread.environmentId,
      projectId: thread.projectId,
    }),
  );
  return project != null && project.isScratch !== true;
}

const countsOf = (changes: SharedFilesChanges) =>
  `${changes.added} added, ${changes.changed} changed, ${changes.removed} removed`;

const failureMessage = (result: { readonly cause: Cause.Cause<unknown> }, fallback: string) => {
  const error = squashAtomCommandFailure(result);
  return error instanceof Error && error.message.length > 0 ? error.message : fallback;
};

const allowed = (thread: EnvironmentThreadShell, title: string) => {
  if (readEnvironmentScope(thread.environmentId, AuthOrchestrationOperateScope)) return true;
  Dialog.alert(title, "This connection cannot change threads.");
  return false;
};

/** Reads the Thread's files, shows what would change, and shares them once confirmed. */
export async function shareThreadFiles(thread: EnvironmentThreadShell): Promise<void> {
  const title = "Could not share files";
  if (!allowed(thread, title)) return;
  void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
  const target = { environmentId: thread.environmentId };
  const prepared = await runAtomCommand(
    appAtomRegistry,
    projectEnvironment.sharedFilesPrepare,
    { ...target, input: { threadId: thread.id } },
    { reportFailure: false },
  );
  if (isAtomCommandInterrupted(prepared)) return;
  if (prepared._tag === "Failure") {
    Dialog.alert(title, failureMessage(prepared, "The Thread's files could not be read."));
    return;
  }
  const { refusal, changes } = prepared.value;
  if (refusal !== null) {
    Dialog.alert(title, refusal.message);
    return;
  }
  Dialog.confirm({
    title: "Share files with the Project",
    message: `${countsOf(changes)}. New Threads of this Project start from these files, for everyone in its Space. Ignored files (such as .env) stay here.`,
    confirmText: "Share",
    onConfirm: () => {
      void runAtomCommand(
        appAtomRegistry,
        projectEnvironment.sharedFilesShare,
        {
          ...target,
          input: {
            threadId: thread.id,
            prepared: prepared.value.prepared,
            tip: prepared.value.tip,
          },
        },
        { reportFailure: false },
      ).then((shared) => {
        if (shared._tag === "Failure" && !isAtomCommandInterrupted(shared)) {
          Dialog.alert(title, failureMessage(shared, "Try again."));
        }
      });
    },
  });
}

/** Merges the Project's shared files into the Thread's workspace once confirmed. */
export function pullSharedFiles(thread: EnvironmentThreadShell): void {
  const title = "Could not pull shared files";
  if (!allowed(thread, title)) return;
  Dialog.confirm({
    title: "Pull shared files",
    message:
      "Merges the files shared with this Project into this Thread's workspace, keeping its own changes.",
    confirmText: "Pull",
    onConfirm: () => {
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
      void runAtomCommand(
        appAtomRegistry,
        projectEnvironment.sharedFilesPull,
        { environmentId: thread.environmentId, input: { threadId: thread.id } },
        { reportFailure: false },
      ).then((pulled) => {
        if (isAtomCommandInterrupted(pulled)) return;
        if (pulled._tag === "Failure") {
          Dialog.alert(title, failureMessage(pulled, "Try again."));
          return;
        }
        const result = pulled.value;
        if (result.status === "conflict") {
          Dialog.alert(
            "Nothing was pulled",
            `This Thread and the shared files both changed ${result.conflicts.join(", ")}. Resolve them and pull again, or start a new Thread: it starts from the shared files.`,
          );
        } else if (result.status === "up-to-date") {
          Dialog.alert("Up to date", "This Thread already has the shared files.");
        } else {
          Dialog.alert("Pulled shared files", `${countsOf(result.changes)}.`);
        }
      });
    },
  });
}
