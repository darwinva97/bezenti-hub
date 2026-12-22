import type { EnvironmentId } from "@t3tools/contracts";

import { environmentCatalog } from "../../connection/catalog";
import { signOutAndRemoveEnvironment, updateBearerConnection } from "../../connection/onboarding";
import { forgetSpaces } from "../../state/spaces";
import { useWorkspaceEnvironments } from "../../state/workspace";
import { useAtomCommand } from "../../state/use-atom-command";

export function useConnectionController() {
  const connectedEnvironments = useWorkspaceEnvironments();
  const updateBearer = useAtomCommand(updateBearerConnection, { reportFailure: false });
  // Removing a Hub also ends this device's session on it.
  const removeEnvironmentMutation = useAtomCommand(
    signOutAndRemoveEnvironment,
    "environment remove",
  );
  const setEnvironmentEnabledMutation = useAtomCommand(
    environmentCatalog.setEnabled,
    "environment toggle",
  );
  const setEnvironmentPinnedMutation = useAtomCommand(
    environmentCatalog.setPinned,
    "environment pin",
  );

  const removeEnvironment = (environmentId: EnvironmentId) => {
    forgetSpaces(environmentId);
    return removeEnvironmentMutation(environmentId);
  };
  const setEnvironmentEnabled = (environmentId: EnvironmentId, enabled: boolean) =>
    setEnvironmentEnabledMutation({ environmentId, enabled });
  const setEnvironmentPinned = (environmentId: EnvironmentId, pinned: boolean) =>
    setEnvironmentPinnedMutation({ environmentId, pinned });
  const updateEnvironment = (
    environmentId: EnvironmentId,
    updates: { readonly displayUrl: string },
  ) =>
    updateBearer({
      environmentId,
      httpBaseUrl: updates.displayUrl,
    });

  return {
    connectedEnvironments,
    removeEnvironment,
    setEnvironmentEnabled,
    setEnvironmentPinned,
    updateEnvironment,
  };
}
