import {
  AuthDiagnosticsReadScope,
  AuthEnvironmentMaintainScope,
  AuthProvidersManageScope,
  AuthSettingsWriteScope,
  type AuthEnvironmentScope,
  type AuthSessionState,
} from "./auth.ts";
import { WS_METHODS } from "./rpc.ts";

/**
 * Scopes over the Installation as a whole: its settings and keybindings, its providers, its
 * processes, logs and usage. Only the Owner's sessions keep them; a Member's session is read
 * without them, whatever it was issued with.
 */
export const AuthInstallationScopes = [
  AuthSettingsWriteScope,
  AuthProvidersManageScope,
  AuthEnvironmentMaintainScope,
  AuthDiagnosticsReadScope,
] as const satisfies ReadonlyArray<AuthEnvironmentScope>;

const installationScopes = new Set<AuthEnvironmentScope>(AuthInstallationScopes);

/** `scopes` without the Installation's own: what a session of a User who is not the Owner holds. */
export const withoutInstallationScopes = <S extends AuthEnvironmentScope>(
  scopes: ReadonlyArray<S>,
): ReadonlyArray<S> => scopes.filter((scope) => !installationScopes.has(scope));

/**
 * RPCs on the Installation as a whole, which only its Owner calls (the server refuses everyone
 * else, `installation` in RpcSpaceAccess): settings, keybindings, providers and their sign-ins,
 * processes, logs, traces, usage, storage, device hosts and the Hub's source-control sign-in.
 */
export const INSTALLATION_RPC_METHODS = [
  WS_METHODS.serverUpdateSettings,
  WS_METHODS.serverUpsertKeybinding,
  WS_METHODS.serverRemoveKeybinding,
  WS_METHODS.serverRunStorageCleanup,
  WS_METHODS.serverGetStorageCleanupReport,
  WS_METHODS.serverGetDatabaseStorage,
  // Compacts the Installation's database and restarts the server.
  WS_METHODS.serverReclaimDatabaseSpace,
  WS_METHODS.serverGetTraceDiagnostics,
  WS_METHODS.serverGetHealth,
  WS_METHODS.serverGetProcessDiagnostics,
  WS_METHODS.serverSignalProcess,
  WS_METHODS.serverGetProcessResourceHistory,
  WS_METHODS.serverGetResourceTelemetryHistory,
  WS_METHODS.serverRetryResourceTelemetry,
  WS_METHODS.subscribeResourceTelemetry,
  WS_METHODS.serverCheckOtlpEndpoint,
  // A settings secret's source, read with the Installation's providers.
  WS_METHODS.serverCheckSecretSource,
  // Spends the Installation's stored text-generation key.
  WS_METHODS.serverListTextGeneratorModels,
  WS_METHODS.serverPrepareTriage,
  WS_METHODS.serverGetUsageSummary,
  WS_METHODS.serverRefreshUsageRates,
  WS_METHODS.serverUpdateProvider,
  WS_METHODS.providerConsumeResetCredit,
  WS_METHODS.providerAuthStart,
  WS_METHODS.providerAuthComplete,
  WS_METHODS.providerAuthRespond,
  WS_METHODS.providerAuthCancel,
  WS_METHODS.providerAuthRemoveMethod,
  WS_METHODS.providerAuthLogout,
  WS_METHODS.providerAuthSubscribe,
  WS_METHODS.chatGptReconnectProfile,
  WS_METHODS.chatGptImportProfile,
  WS_METHODS.chatGptHandoffSubscribe,
  // Every User's preview browser profiles; each User clears only their own (`previewClearProfile`).
  WS_METHODS.previewClearAllProfiles,
  WS_METHODS.providerInstallStart,
  WS_METHODS.providerInstallCancel,
  WS_METHODS.providerInstallSubscribe,
  WS_METHODS.providerInstallRemove,
  WS_METHODS.serverSearchAcpRegistry,
  WS_METHODS.serverPrepareAcpRegistryAgent,
  WS_METHODS.serverUninstallAcpRegistryManagedBinary,
  WS_METHODS.serverAcceptAcpRegistryUrlAuth,
  WS_METHODS.serverLogoutAcpRegistry,
  // An ACP agent's model provider, secrets included, on the Installation's provider instance;
  // the Project only says where the agent runs.
  WS_METHODS.serverSetAcpRegistryProvider,
  WS_METHODS.serverDisableAcpRegistryProvider,
  WS_METHODS.deviceConfigure,
  WS_METHODS.deviceTestHost,
  WS_METHODS.deviceEasAccount,
  WS_METHODS.deviceSimlockIdentity,
  WS_METHODS.deviceShutdown,
  WS_METHODS.deviceAction,
  // Signing in replaces the Hub's own credential; starring acts as its account.
  WS_METHODS.sourceControlSignInStart,
  WS_METHODS.sourceControlSignInWait,
  WS_METHODS.sourceControlSignInCancel,
  WS_METHODS.sourceControlStar,
  // The Hub's AI gateway: what it runs, and which release.
  WS_METHODS.aiGatewayStatus,
  WS_METHODS.aiGatewayCheckForUpdates,
  WS_METHODS.aiGatewayUpdate,
  WS_METHODS.aiGatewayRollback,
  WS_METHODS.aiGatewaySetEnabled,
  // Allowing the Owner's own AI accounts to Spaces and Users (owned-resources 08: every other
  // `aiAccounts.*` write is its account owner's, decided by AiAccounts).
  // Secret providers' scopes, «Test connection» and what deleting one breaks (Vaults ticket 03):
  // the Owner's, as the providers themselves (`server.updateSettings`).
  WS_METHODS.secretProvidersTest,
  WS_METHODS.secretProvidersImpact,
  WS_METHODS.secretProvidersScopesList,
  WS_METHODS.secretProvidersScopesPut,
  WS_METHODS.secretProvidersScopesDelete,
  WS_METHODS.secretProvidersScopesAllow,
  // An issue tracker's credential is the Hub's, as its source-control sign-in; every Project bound
  // to it reads and writes issues with it.
  WS_METHODS.issueTrackersConnect,
  // Workflows (upstream v0.1.11+): definitions are files in the Hub's own home and runs reach across
  // Spaces and Users, so the whole feature is the Owner's until it is kept to a Space.
  WS_METHODS.workflowsSubscribe,
  WS_METHODS.workflowsCounts,
  WS_METHODS.workflowsGet,
  WS_METHODS.workflowsAbout,
  WS_METHODS.workflowsAnswer,
  WS_METHODS.workflowsResume,
  WS_METHODS.workflowsCancel,
  WS_METHODS.workflowsGetDefinition,
  WS_METHODS.workflowsSaveDefinition,
  WS_METHODS.workflowsDeleteDefinition,
  // Approving a Project's worktree layout commands lets them run on the Hub machine for everyone
  // who makes a worktree there.
  WS_METHODS.workspaceApproveLayoutCommands,
] as const;
export type InstallationRpcMethod = (typeof INSTALLATION_RPC_METHODS)[number];

const installationRpcMethods = new Set<string>(INSTALLATION_RPC_METHODS);

export const isInstallationRpcMethod = (method: string): method is InstallationRpcMethod =>
  installationRpcMethods.has(method);

export const INSTALLATION_OWNER_ONLY_MESSAGE = "Only the Owner of this Hub can do that.";

/**
 * Whether the session may act on the Installation as a whole: its User is the Owner, or it has
 * no User (no Owner exists yet, or an environment without accounts).
 */
export const sessionActsForInstallation = (
  session: Pick<AuthSessionState, "authenticated" | "userId" | "isOwner">,
): boolean => session.authenticated && (session.userId === undefined || session.isOwner === true);
