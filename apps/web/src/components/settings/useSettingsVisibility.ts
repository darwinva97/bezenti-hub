import { hasFeatureFlag } from "@t3tools/client-runtime/state/server";

import { isElectron } from "~/env";
import { usePrimaryActsForInstallation, usePrimarySessionState } from "~/environments/primary";
import { useEnvironments } from "~/state/environments";

import type { SettingsVisibilityContext } from "./settingsModals";
import { useSettingsSpace } from "./useSettingsSpace";

/** Any environment whose server enables secret providers; gates the Secrets page, nav and search. */
export function useHasSecretProvidersEnvironment() {
  const { environments } = useEnvironments();
  return environments.some((environment) =>
    hasFeatureFlag(environment.serverConfig, "secretProviders"),
  );
}

/** Who is looking at Settings, as the modals' visibility rules read it. */
export function useSettingsVisibility(): SettingsVisibilityContext {
  const isOwner = usePrimaryActsForInstallation();
  const { data } = usePrimarySessionState();
  // Until the session is read, it answers yes, as `usePrimaryActsForInstallation` does.
  const hasUser = data === null || !data.authenticated || data.userId !== undefined;
  // In a Space's modal, the Space it names; elsewhere, the current Space.
  const space = useSettingsSpace();
  const secretProviders = useHasSecretProvidersEnvironment();
  return {
    isOwner,
    isDesktop: isElectron,
    hasUser,
    space:
      space === null ? null : { kind: space.kind, isOwn: space.isOwn, canInvite: space.canInvite },
    secretProviders,
  };
}
