import { fetchRemoteEnvironmentDescriptor } from "@t3tools/client-runtime/environment";
import * as Effect from "effect/Effect";
import Storage from "expo-sqlite/kv-store";
import { useEffect, useSyncExternalStore } from "react";

import { APP_BUILD_VERSION, APP_DOWNLOAD_URL, isHubNewer } from "../lib/appUpdate";
import { runtime } from "../lib/runtime";
import { useEnvironmentServerConfig } from "./entities";
import { useHubConnection } from "./use-remote-environment-registry";

const DISMISSED_KEY = "t3code.app-update.dismissed";

// The Hub's version from its public descriptor, read once per Hub address, for while the
// connection's own config does not carry it.
const fetchedVersions = new Map<string, string | null>();
const listeners = new Set<() => void>();
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};
const notify = () => {
  for (const listener of listeners) listener();
};

async function readHubVersion(httpBaseUrl: string): Promise<void> {
  if (fetchedVersions.has(httpBaseUrl)) return;
  fetchedVersions.set(httpBaseUrl, null);
  const descriptor = await runtime.runPromise(
    fetchRemoteEnvironmentDescriptor({ httpBaseUrl }).pipe(Effect.orElseSucceed(() => null)),
  );
  if (descriptor === null) {
    // Unread: a later mount tries again.
    fetchedVersions.delete(httpBaseUrl);
    return;
  }
  fetchedVersions.set(httpBaseUrl, descriptor.serverVersion);
  notify();
}

let dismissedVersion: string | null = Storage.getItemSync(DISMISSED_KEY);
const readDismissed = () => dismissedVersion;

/**
 * A newer app than this one, when the Hub runs a later release than it was built from; null when
 * either version is unknown or they are equal. `dismissed`: the User closed the notice for it.
 */
export function useAppUpdate(): {
  readonly hubVersion: string;
  readonly downloadUrl: string | null;
  readonly dismissed: boolean;
  readonly dismiss: () => void;
} | null {
  const hub = useHubConnection();
  const config = useEnvironmentServerConfig(hub?.environmentId ?? null);
  const httpBaseUrl = hub?.httpBaseUrl ?? null;
  const readFetched = () =>
    httpBaseUrl === null ? null : (fetchedVersions.get(httpBaseUrl) ?? null);
  const fetched = useSyncExternalStore(subscribe, readFetched, readFetched);
  const dismissed = useSyncExternalStore(subscribe, readDismissed, readDismissed);
  const configVersion = config?.environment.serverVersion ?? null;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- reads the Hub's public descriptor over HTTP when its connection config does not give the version
  useEffect(() => {
    if (APP_BUILD_VERSION !== null && httpBaseUrl !== null && configVersion === null) {
      void readHubVersion(httpBaseUrl);
    }
  }, [httpBaseUrl, configVersion]);
  const hubVersion = configVersion ?? fetched;
  if (hubVersion === null || !isHubNewer(APP_BUILD_VERSION, hubVersion)) return null;
  return {
    hubVersion,
    downloadUrl: APP_DOWNLOAD_URL,
    dismissed: dismissed === hubVersion,
    dismiss: () => {
      dismissedVersion = hubVersion;
      Storage.setItemSync(DISMISSED_KEY, hubVersion);
      notify();
    },
  };
}
