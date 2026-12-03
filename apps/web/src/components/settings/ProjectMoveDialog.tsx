import {
  destinationEnvironments,
  moveProject,
  projectMovePlan,
} from "@t3tools/client-runtime/spaces/space-directory";
import { squashAtomCommandFailure } from "@t3tools/client-runtime/state/runtime";
import {
  CommandId,
  type EnvironmentId,
  type ProjectId,
  type ProjectMovePlan,
  type ProjectMovePlanThread,
  type ProjectMoveResult,
  type SpaceId,
  type SpaceSummary,
} from "@t3tools/contracts";
import * as Effect from "effect/Effect";
import { useState } from "react";

import { aiAccountFallbackName } from "@t3tools/client-runtime/ai-account-picker";
import { useHubEnvironments } from "../../environments/primary/useHubEnvironments";
import { PrimaryEnvironmentHttpClient } from "../../environments/primary/httpClient";
import { errorMessageOf } from "../../lib/errorMessage";
import { runPrimaryHttp } from "../../lib/runtime";
import { randomUUID } from "../../lib/utils";
import { threadEnvironment } from "../../state/threads";
import { useOrchestrationCommand } from "../../state/use-orchestration-command";
import { Button } from "../ui/button";
import { Checkbox } from "../ui/checkbox";
import {
  Dialog,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogPanel,
  DialogPopup,
  DialogTitle,
} from "../ui/dialog";
import { Select, SelectItem, SelectPopup, SelectTrigger, SelectValue } from "../ui/select";
import { Spinner } from "../ui/spinner";
import { toastManager } from "../ui/toast";

type Step =
  | { readonly status: "planning" }
  | { readonly status: "confirm"; readonly plan: ProjectMovePlan }
  | { readonly status: "moving"; readonly plan: ProjectMovePlan }
  | { readonly status: "moved"; readonly plan: ProjectMovePlan }
  | { readonly status: "moving-threads"; readonly plan: ProjectMovePlan }
  | {
      readonly status: "threads-moved";
      readonly plan: ProjectMovePlan;
      readonly failures: ReadonlyArray<string>;
    }
  | { readonly status: "failed"; readonly message: string; readonly plan?: ProjectMovePlan };

export type PlannedMove =
  | { readonly status: "planning" }
  | { readonly status: "ready"; readonly plan: ProjectMovePlan }
  | { readonly status: "failed"; readonly message: string };

/** The Hub refused the move because a Thread runs (409). */
const isConflict = (cause: unknown): boolean => {
  const tagOf = (value: unknown) =>
    typeof value === "object" && value !== null && "_tag" in value ? value._tag : undefined;
  return (
    tagOf(cause) === "EnvironmentHttpConflictError" ||
    tagOf((cause as { readonly cause?: unknown } | null)?.cause) === "EnvironmentHttpConflictError"
  );
};

/** Asks the Hub what moving the Project to `spaceId` would do, never failing. */
export const loadProjectMovePlan = (projectId: ProjectId, spaceId: SpaceId): Promise<PlannedMove> =>
  runPrimaryHttp(
    PrimaryEnvironmentHttpClient.pipe(
      Effect.flatMap((client) => projectMovePlan(client, { projectId, spaceId })),
    ),
  ).then(
    (plan): PlannedMove => ({ status: "ready", plan }),
    (cause): PlannedMove => ({
      status: "failed",
      message: errorMessageOf(cause, "Could not check the move."),
    }),
  );

/**
 * Moving a Project to another Space: before confirming, which Threads stop, which then need an
 * environment, and which stay on a personal machine (the mover's own can go along, issue #31);
 * after it, one action moves those to the environment chosen among the destination's.
 */
export function ProjectMoveDialog({
  projectId,
  projectTitle,
  destination,
  primaryEnvironmentId,
  planned,
  onClose,
}: {
  readonly projectId: ProjectId;
  readonly projectTitle: string;
  readonly destination: SpaceSummary;
  readonly primaryEnvironmentId: EnvironmentId;
  /** The plan, asked for by the action that opened the dialog (`loadProjectMovePlan`). */
  readonly planned: PlannedMove;
  readonly onClose: () => void;
}) {
  const environments = useHubEnvironments();
  const moveThread = useOrchestrationCommand(threadEnvironment.move, { reportFailure: false });
  // Until the mover acts, the dialog shows the plan as it arrives.
  const [acted, setStep] = useState<Step | null>(null);
  const step: Step =
    acted ??
    (planned.status === "ready"
      ? { status: "confirm", plan: planned.plan }
      : planned.status === "failed"
        ? { status: "failed", message: planned.message }
        : { status: "planning" });
  const targets = destinationEnvironments(environments, destination.id);
  const [chosenTargetId, setTargetId] = useState<EnvironmentId | null>(null);
  const target = targets.find((environment) => environment.id === chosenTargetId) ?? targets[0];
  // The mover's own Threads on a personal machine go along unless unchecked.
  const [leftBehind, setLeftBehind] = useState<ReadonlySet<string>>(new Set());
  const nameOf = (thread: ProjectMovePlanThread) =>
    environments.find((environment) => environment.id === thread.environmentId)?.name ??
    "a machine that does not serve it";
  const goingAlong = (plan: ProjectMovePlan) =>
    plan.personalMachine.filter((thread) => thread.mine && !leftBehind.has(thread.threadId));
  const toMove = (plan: ProjectMovePlan): ReadonlyArray<ProjectMovePlanThread> => [
    ...plan.needsEnvironment,
    ...goingAlong(plan),
  ];

  const confirm = async (plan: ProjectMovePlan) => {
    setStep({ status: "moving", plan });
    let released: ProjectMoveResult["released"];
    try {
      released = (
        await runPrimaryHttp(
          PrimaryEnvironmentHttpClient.pipe(
            Effect.flatMap((client) =>
              moveProject(client, {
                commandId: CommandId.make(`project-move:${randomUUID()}`),
                projectId,
                spaceId: destination.id,
                stopThreads: plan.running.length > 0,
              }),
            ),
          ),
        )
      ).released;
    } catch (cause) {
      // A Thread started running since the plan: show the plan as it is now, to confirm again.
      if (isConflict(cause)) {
        const fresh = await loadProjectMovePlan(projectId, destination.id);
        if (fresh.status === "ready") {
          setStep({ status: "confirm", plan: fresh.plan });
          return;
        }
      }
      setStep({ status: "failed", plan, message: errorMessageOf(cause, "Try again.") });
      return;
    }
    toastManager.add({ type: "success", title: `Moved to ${destination.name}` });
    // What the move actually released, not what the plan expected, and the mover's own Threads
    // they chose to bring along.
    const moved: ProjectMovePlan = {
      ...plan,
      running: [],
      needsEnvironment: released,
      personalMachine: goingAlong(plan),
    };
    if (toMove(moved).length === 0) {
      onClose();
      return;
    }
    setStep({ status: "moved", plan: moved });
  };

  const moveAll = async (plan: ProjectMovePlan) => {
    if (target === undefined) return;
    setStep({ status: "moving-threads", plan });
    const failures: Array<string> = [];
    for (const thread of toMove(plan)) {
      // The Project's move already stopped its turns; a later one is waited for, never cut.
      const result = await moveThread({
        environmentId: primaryEnvironmentId,
        input: { threadId: thread.threadId, targetEnvironmentId: target.id, ifRunning: "wait" },
      });
      if (result._tag === "Success") continue;
      const error = squashAtomCommandFailure(result);
      failures.push(
        `${thread.title}: ${error instanceof Error ? error.message : "it could not be moved."}`,
      );
    }
    setStep({ status: "threads-moved", plan, failures });
  };

  const plan = "plan" in step ? step.plan : undefined;
  const busy = step.status === "moving" || step.status === "moving-threads";
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !busy) onClose();
      }}
    >
      <DialogPopup className="max-w-lg">
        <DialogHeader>
          <DialogTitle>Move to {destination.name}</DialogTitle>
          <DialogDescription>
            {`"${projectTitle}" and its Threads move to ${destination.name}. Who can see it changes to ${destination.name}'s people, and it uses ${destination.name}'s vaults and AI accounts from now on.`}
          </DialogDescription>
        </DialogHeader>
        <DialogPanel>
          <div className="flex flex-col gap-4 text-sm">
            {step.status === "planning" ? <p role="status">Checking what changes…</p> : null}
            {plan !== undefined && (step.status === "confirm" || step.status === "moving") ? (
              <>
                {plan.running.length > 0 ? (
                  <section aria-label="Threads that stop">
                    <p className="font-medium">
                      {plan.running.length === 1
                        ? "1 running Thread stops:"
                        : `${plan.running.length} running Threads stop:`}
                    </p>
                    <ul className="mt-1 list-disc pl-5">
                      {plan.running.map((thread) => (
                        <li key={thread.threadId}>{thread.title}</li>
                      ))}
                    </ul>
                  </section>
                ) : null}
                {plan.needsEnvironment.length > 0 ? (
                  <section aria-label="Threads that change Environment">
                    <p className="font-medium">
                      {`These Threads run on machines that do not serve ${destination.name}; they will need an environment:`}
                    </p>
                    <ul className="mt-1 list-disc pl-5">
                      {plan.needsEnvironment.map((thread) => (
                        <li key={thread.threadId}>
                          {thread.title}{" "}
                          <span className="text-muted-foreground">({nameOf(thread)})</span>
                        </li>
                      ))}
                    </ul>
                    {target === undefined ? null : (
                      <p className="mt-1 text-muted-foreground">
                        After the move you can move them to one of its environments.
                      </p>
                    )}
                  </section>
                ) : null}
                {plan.personalMachine.length > 0 ? (
                  <section aria-label="Threads on a personal machine">
                    <p className="font-medium">
                      {`These Threads stay on a personal machine; others in ${destination.name} won't reach their files:`}
                    </p>
                    <ul className="mt-1 flex flex-col gap-1">
                      {plan.personalMachine.map((thread) =>
                        thread.mine ? (
                          <li key={thread.threadId}>
                            <label className="flex items-center gap-2">
                              <Checkbox
                                aria-label={`Move ${thread.title} too`}
                                checked={!leftBehind.has(thread.threadId)}
                                disabled={busy || target === undefined}
                                onCheckedChange={(checked) => {
                                  const next = new Set(leftBehind);
                                  if (checked === true) next.delete(thread.threadId);
                                  else next.add(thread.threadId);
                                  setLeftBehind(next);
                                }}
                              />
                              {thread.title}{" "}
                              <span className="text-muted-foreground">({nameOf(thread)})</span>
                            </label>
                          </li>
                        ) : (
                          <li key={thread.threadId} className="pl-6">
                            {thread.title}{" "}
                            <span className="text-muted-foreground">
                              {`(only ${thread.ownerName ?? "its owner"} can move it)`}
                            </span>
                          </li>
                        ),
                      )}
                    </ul>
                    {plan.personalMachine.some((thread) => thread.mine) ? (
                      <p className="mt-1 text-muted-foreground">
                        {target === undefined
                          ? `${destination.name} has no environment here to move them to.`
                          : "The checked ones move after the Project, with their last checkpoint."}
                      </p>
                    ) : null}
                  </section>
                ) : null}
                {plan.running.length === 0 &&
                plan.needsEnvironment.length === 0 &&
                plan.personalMachine.length === 0 ? (
                  <p>Every Thread keeps its Environment.</p>
                ) : null}
                {plan.vaultsLost.length > 0 ? (
                  <section aria-label="Vaults it loses">
                    <p className="font-medium">
                      {`Its Threads stop receiving the secrets of ${plan.vaultsLost.length === 1 ? "this group" : "these groups"}:`}
                    </p>
                    <ul className="mt-1 list-disc pl-5">
                      {plan.vaultsLost.map((vault) => (
                        <li key={vault.vaultId}>
                          {vault.name}
                          {vault.ownerName ? (
                            <span className="text-muted-foreground">{` (${vault.ownerName}'s vault)`}</span>
                          ) : null}
                        </li>
                      ))}
                    </ul>
                  </section>
                ) : null}
                {plan.aiAccountsLost.length > 0 ? (
                  <section aria-label="AI accounts it loses">
                    <p className="font-medium">
                      {`${destination.name} does not allow ${plan.aiAccountsLost.length === 1 ? "this AI account" : "these AI accounts"} for its Threads; they switch to the first one allowed there, or need one:`}
                    </p>
                    <ul className="mt-1 list-disc pl-5">
                      {plan.aiAccountsLost.map((account) => (
                        <li key={account.aiAccountId}>
                          {account.name ?? aiAccountFallbackName(account.provider)}{" "}
                          <span className="text-muted-foreground">
                            {account.threads === 1 ? "(1 Thread)" : `(${account.threads} Threads)`}
                          </span>
                        </li>
                      ))}
                    </ul>
                  </section>
                ) : null}
                <p>Open terminals of its Threads close.</p>
              </>
            ) : null}
            {plan !== undefined && (step.status === "moved" || step.status === "moving-threads") ? (
              <p role="status">
                {`Moved. ${toMove(plan).length === 1 ? "1 Thread goes" : `${toMove(plan).length} Threads go`} to an environment of ${destination.name}.`}
                {target === undefined
                  ? ` ${destination.name} has no environment here; move each one from its Thread.`
                  : ""}
              </p>
            ) : null}
            {targets.length > 0 &&
            plan !== undefined &&
            step.status !== "threads-moved" &&
            step.status !== "failed" &&
            toMove(plan).length > 0 ? (
              <label className="flex items-center gap-2">
                Move them to
                <Select
                  value={target?.id ?? ""}
                  disabled={busy}
                  onValueChange={(value) => {
                    if (value !== null) setTargetId(value as EnvironmentId);
                  }}
                >
                  <SelectTrigger aria-label="Environment to move them to" size="sm">
                    <SelectValue>{target?.name}</SelectValue>
                  </SelectTrigger>
                  <SelectPopup>
                    {targets.map((environment) => (
                      <SelectItem key={environment.id} value={environment.id}>
                        {environment.name}
                      </SelectItem>
                    ))}
                  </SelectPopup>
                </Select>
              </label>
            ) : null}
            {step.status === "threads-moved" ? (
              <div role="status">
                <p>
                  {step.failures.length === 0
                    ? `Moving ${toMove(step.plan).length === 1 ? "the Thread" : "the Threads"} to ${target?.name ?? destination.name}. Each Thread shows its move.`
                    : "Some Threads could not be moved:"}
                </p>
                {step.failures.length > 0 ? (
                  <ul className="mt-1 list-disc pl-5">
                    {step.failures.map((failure) => (
                      <li key={failure}>{failure}</li>
                    ))}
                  </ul>
                ) : null}
              </div>
            ) : null}
            {step.status === "failed" ? (
              <p role="alert" className="text-destructive">
                {step.message}
              </p>
            ) : null}
          </div>
        </DialogPanel>
        <DialogFooter>
          {step.status === "confirm" || step.status === "moving" ? (
            <>
              <Button variant="outline" onClick={onClose} disabled={busy}>
                Cancel
              </Button>
              <Button onClick={() => void confirm(step.plan)} disabled={busy}>
                {busy ? <Spinner /> : null}
                {step.plan.running.length > 0 ? "Stop Threads and move" : "Move"}
              </Button>
            </>
          ) : step.status === "moved" || step.status === "moving-threads" ? (
            <>
              <Button variant="outline" onClick={onClose} disabled={busy}>
                Later
              </Button>
              {target === undefined ? null : (
                <Button onClick={() => void moveAll(step.plan)} disabled={busy}>
                  {busy ? <Spinner /> : null}
                  {`Move to ${target.name}`}
                </Button>
              )}
            </>
          ) : (
            <Button variant="outline" onClick={onClose} disabled={busy}>
              Close
            </Button>
          )}
        </DialogFooter>
      </DialogPopup>
    </Dialog>
  );
}
