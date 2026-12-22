import * as Dialog from "../components/ui/Dialog";
import { errorDisplayMessage } from "@t3tools/client-runtime/errors";
import { useAtomValue } from "@effect/atom-react";
import type { EnvironmentId } from "@t3tools/contracts";
import * as Cause from "effect/Cause";
import { getMessages, useMessages, msg, type M } from "gt-react-native";
import { AsyncResult, Atom } from "effect/reactivity";
import { runAtomCommand } from "@t3tools/client-runtime/state/runtime";

import { useConnectionController } from "../features/connection/useConnectionController";
import { useRetryEnvironment } from "../features/connection/useRetryEnvironment";
import { environmentPresentations } from "./presentation";
import { useWorkspaceConnectionState, useWorkspaceEnvironments } from "./workspace";
import type { SavedRemoteConnection } from "../lib/connection";
import { appAtomRegistry } from "./atom-registry";
import type { ConnectedEnvironmentSummary, EnvironmentRuntimeState } from "./remote-runtime-types";
import { environmentSession } from "./session";
import { environmentCatalog } from "../connection/catalog";
import {
  createRemoteEnvironmentProjectionAtoms,
  createSavedEnvironmentLabelsAtom,
} from "./remote-environment-projections";
import { serverEnvironment } from "./server";
import {
  connectAppSignIn as connectAppSignInCommand,
  connectPairingUrl as connectPairingUrlCommand,
} from "../connection/onboarding";
import { signInToHubInBrowser } from "../features/connection/hubSignIn";
import { hubState } from "../connection/singleHub";

type PendingConnectionError = string | { readonly resolve: (m: M) => string } | null;
const pendingConnectionErrorAtom = Atom.make<PendingConnectionError>(null).pipe(
  Atom.keepAlive,
  Atom.withLabel("mobile:pending-connection-error"),
);

export function setPendingConnectionError(message: PendingConnectionError): void {
  appAtomRegistry.set(pendingConnectionErrorAtom, message);
}

export interface PairingOutcome {
  readonly ok: boolean;
  /** Shown beside the pairing form; null when the failure got its own dialog. */
  readonly error: string | null;
}

/**
 * Pairs with the Hub behind a pairing link and saves it. Only a development build's dev link and
 * the showcase capture pair; people sign in to their Hub in the browser.
 */
export async function pairEnvironment(
  pairingUrl: string,
  expectedEnvironmentId?: EnvironmentId,
): Promise<PairingOutcome> {
  const m = await getMessages();
  const result = await runAtomCommand(
    appAtomRegistry,
    connectPairingUrlCommand,
    { pairingUrl, ...(expectedEnvironmentId === undefined ? {} : { expectedEnvironmentId }) },
    { reportFailure: false },
  );
  if (AsyncResult.isSuccess(result)) return { ok: true, error: null };
  return pairingFailure(
    Cause.squash(result.cause),
    m(msg("Failed to pair with the environment.")),
    m,
  );
}

function pairingFailure(error: unknown, fallback: string, m: M): PairingOutcome {
  const message = errorDisplayMessage(error, m) ?? fallback;
  if (
    error !== null &&
    typeof error === "object" &&
    "reason" in error &&
    error.reason === "unsupported"
  ) {
    Dialog.alert(m(msg("Client not supported")), message);
    return { ok: false, error: null };
  }
  return { ok: false, error: message };
}

/**
 * Adds a Hub by its address: signs in in the system browser, then saves the Hub with the session
 * the one-time code exchanges for. A cancelled sign-in is not an error.
 */
export async function signInToHub(
  hubAddress: string,
  expectedEnvironmentId?: EnvironmentId,
): Promise<PairingOutcome & { readonly cancelled?: boolean }> {
  const m = await getMessages();
  let outcome: Awaited<ReturnType<typeof signInToHubInBrowser>>;
  try {
    outcome = await signInToHubInBrowser(hubAddress);
  } catch (error) {
    return pairingFailure(error, m(msg("Could not open the Hub's sign-in.")), m);
  }
  if (outcome._tag === "cancelled") return { ok: false, error: null, cancelled: true };
  const result = await runAtomCommand(
    appAtomRegistry,
    connectAppSignInCommand,
    {
      hubUrl: outcome.hubUrl,
      code: outcome.code,
      codeVerifier: outcome.codeVerifier,
      redirectUri: outcome.redirectUri,
      ...(expectedEnvironmentId === undefined ? {} : { expectedEnvironmentId }),
    },
    { reportFailure: false },
  );
  return AsyncResult.isSuccess(result)
    ? { ok: true, error: null }
    : pairingFailure(Cause.squash(result.cause), m(msg("Could not add the Hub.")), m);
}

const remoteEnvironmentProjections = createRemoteEnvironmentProjectionAtoms({
  presentationAtom: environmentPresentations.presentationAtom,
  preparedConnectionAtom: environmentSession.preparedConnectionValueAtom,
  serverConfigAtom: serverEnvironment.configValueAtom,
});

export const environmentConnectedAtom = Atom.family((environmentId: EnvironmentId) =>
  Atom.make(
    (get) =>
      get(remoteEnvironmentProjections.runtimeStateAtom(environmentId))?.connectionState ===
      "connected",
  ).pipe(Atom.withLabel(`mobile:environment-connected:${environmentId}`)),
);

const EMPTY_SAVED_CONNECTION_ATOM = Atom.make<SavedRemoteConnection | null>(null).pipe(
  Atom.withLabel("mobile:saved-connection:empty"),
);

const EMPTY_RUNTIME_STATE_ATOM = Atom.make<EnvironmentRuntimeState | null>(null).pipe(
  Atom.withLabel("mobile:environment-runtime-state:empty"),
);

export const savedEnvironmentLabelsAtom = createSavedEnvironmentLabelsAtom(
  environmentCatalog.catalogValueAtom,
);

export function useSavedEnvironmentLabels(): ReadonlyMap<EnvironmentId, string> {
  return useAtomValue(savedEnvironmentLabelsAtom);
}

export const savedConnectionsByIdAtom = Atom.make((get) => {
  const catalog = get(environmentCatalog.catalogValueAtom);
  return Object.fromEntries(
    [...catalog.entries.keys()].flatMap((environmentId) => {
      const connection = get(remoteEnvironmentProjections.savedConnectionAtom(environmentId));
      return connection === null ? [] : [[environmentId, connection]];
    }),
  ) as Record<EnvironmentId, SavedRemoteConnection>;
}).pipe(Atom.withLabel("mobile:saved-connections-by-id"));

/**
 * The Hub this phone connects: its one connection. Older saved connections stay saved but are
 * not listed, so the catalog holds at most this one.
 */
const storedHubIdAtom = Atom.make((get) => {
  get.addFinalizer(hubState.subscribe(() => get.setSelf(hubState.get().hub)));
  return hubState.get().hub;
}).pipe(Atom.withLabel("mobile:stored-hub-id"));

export const hubConnectionAtom = Atom.make((get) => {
  const hub = get(storedHubIdAtom);
  return hub === null ? null : (get(savedConnectionsByIdAtom)[hub] ?? null);
}).pipe(Atom.withLabel("mobile:hub-connection"));

export function useHubConnection(): SavedRemoteConnection | null {
  return useAtomValue(hubConnectionAtom);
}

export function useSavedRemoteConnections() {
  const catalog = useAtomValue(environmentCatalog.catalogValueAtom);
  const savedConnectionsById = useAtomValue(savedConnectionsByIdAtom);

  return {
    isLoadingSavedConnection: !catalog.isReady,
    savedConnectionsById,
  };
}

export function useSavedRemoteConnection(
  environmentId: EnvironmentId | null,
): SavedRemoteConnection | null {
  return useAtomValue(
    environmentId === null
      ? EMPTY_SAVED_CONNECTION_ATOM
      : remoteEnvironmentProjections.savedConnectionAtom(environmentId),
  );
}

export function useRemoteEnvironmentRuntime(
  environmentId: EnvironmentId | null,
): EnvironmentRuntimeState | null {
  return useAtomValue(
    environmentId === null
      ? EMPTY_RUNTIME_STATE_ATOM
      : remoteEnvironmentProjections.runtimeStateAtom(environmentId),
  );
}

export function useRemoteConnectionStatus() {
  const state = useWorkspaceConnectionState();
  const connectedEnvironments: ReadonlyArray<ConnectedEnvironmentSummary> =
    useWorkspaceEnvironments();
  const pending = useAtomValue(pendingConnectionErrorAtom);
  const m = useMessages();
  const pendingConnectionError = typeof pending === "string" ? pending : pending?.resolve(m);

  return {
    connectedEnvironments,
    connectionState: state.connectionState,
    connectionError: pendingConnectionError ?? state.connectionError,
  };
}

export function useRemoteConnections() {
  const m = useMessages();
  const controller = useConnectionController();
  const { connectedEnvironments, connectionError, connectionState } = useRemoteConnectionStatus();

  const onReconnectEnvironment = useRetryEnvironment();
  const onSetEnvironmentEnabled = (environmentId: EnvironmentId, enabled: boolean) =>
    controller.setEnvironmentEnabled(environmentId, enabled);
  const onSetEnvironmentPinned = (environmentId: EnvironmentId, pinned: boolean) =>
    controller.setEnvironmentPinned(environmentId, pinned);
  const onUpdateEnvironment = (
    environmentId: EnvironmentId,
    updates: { readonly displayUrl: string },
  ) => controller.updateEnvironment(environmentId, updates);

  const onRemoveEnvironmentPress = (environmentId: EnvironmentId) => {
    const environment = connectedEnvironments.find(
      (candidate) => candidate.environmentId === environmentId,
    );
    if (!environment) {
      return;
    }
    const remove = {
      text: m(msg("Remove")),
      style: "destructive",
      onPress: () => {
        void controller.removeEnvironment(environmentId);
      },
    } as const;
    Dialog.alert(
      m(msg("Remove from this device?")),
      m(
        msg`Sign out of ${{ name: environment.environmentLabel }} and forget its cached threads on this device. Switch it off instead to keep it saved.`,
      ),
      [{ text: m(msg("Cancel")), style: "cancel" }, remove],
    );
  };

  return {
    connectionState,
    connectionError,
    connectedEnvironments,
    connectedEnvironmentCount: connectedEnvironments.length,
    onReconnectEnvironment,
    onSetEnvironmentEnabled,
    onSetEnvironmentPinned,
    onUpdateEnvironment,
    onRemoveEnvironmentPress,
  };
}
