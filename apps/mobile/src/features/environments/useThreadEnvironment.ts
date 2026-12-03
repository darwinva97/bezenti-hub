import { threadRuntimeIsActive } from "@t3tools/client-runtime/state/models";

import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/shell";
import {
  useActiveEnvironment,
  useHasJoinedEnvironments,
  useThreadFilesReach,
} from "../../state/hubEnvironments";
import { useSpaceSelections } from "../../state/spaces";
import {
  type ThreadEnvironmentPresentation,
  threadEnvironmentPresentation,
} from "./threadEnvironmentText";

/** Where `thread` runs and its machine's live status, for its row and header; null for no news. */
export function useThreadEnvironment(
  thread: Pick<
    EnvironmentThreadShell,
    "environmentId" | "activeEnvironmentId" | "spaceId" | "runtime"
  > | null,
): ThreadEnvironmentPresentation | null {
  const environment = useActiveEnvironment(
    thread === null ? undefined : thread.activeEnvironmentId,
  );
  const hasJoinedEnvironments = useHasJoinedEnvironments();
  const selections = useSpaceSelections();
  const viewerUserId =
    thread === null ? null : (selections.get(thread.environmentId)?.view?.userId ?? null);
  const filesReach = useThreadFilesReach({
    environmentId: thread === null ? null : thread.activeEnvironmentId,
    spaceId: thread?.spaceId,
    viewerUserId,
  });
  if (thread === null) return null;
  return threadEnvironmentPresentation({
    environment,
    hasJoinedEnvironments,
    turnUnderWay: threadRuntimeIsActive(thread.runtime),
    filesReach,
  });
}
