import type { EnvironmentId } from "@t3tools/contracts";

import { useEnvironment } from "../../state/environments";

/** "direct" opens the thread here; "unavailable" is a thread on an environment this client lacks. */
export type WorkflowThreadOpen = "direct" | "unavailable";

/**
 * How this client opens an agent's thread on `environmentId` from a run on `viaEnvironmentId`:
 * on the run's environment or another this client saved, else not at all.
 */
export function useWorkflowThreadOpen(
  viaEnvironmentId: EnvironmentId,
  environmentId: EnvironmentId,
): { readonly open: WorkflowThreadOpen; readonly label: string | null } {
  const own = useEnvironment(environmentId);
  const open = environmentId === viaEnvironmentId || own !== null ? "direct" : "unavailable";
  return { open, label: own?.label ?? null };
}
