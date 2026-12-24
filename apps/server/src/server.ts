import * as ProviderEventLoggers from "@t3tools/provider-core/server/ProviderEventLoggers";
import * as DatabaseMigrationProgress from "./persistence/DatabaseMigrationProgress.ts";
import * as AssetSigner from "./assets/AssetSigner.ts";
import * as WorkspacePreviewRevisions from "./assets/WorkspacePreviewRevisions.ts";
import * as DatabaseStorage from "./persistence/DatabaseStorage.ts";
import * as StorageCleanup from "./storageCleanup.ts";
import * as PullRequestSyncReactor from "./orchestration-v2/PullRequestSyncReactor.ts";
import * as PullRequestWatchReactor from "./orchestration-v2/PullRequestWatchReactor.ts";
import * as DelegatedTaskQuestionReactor from "./orchestration-v2/DelegatedTaskQuestionReactor.ts";
import * as MilestoneHub from "./milestones/MilestoneHub.ts";
import * as OrchestrationMilestones from "./milestones/OrchestrationMilestones.ts";
// Effect wraps this raw Node HTTP server after its startup and write-error guards attach.
// oxlint-disable effecttsgo/node-builtin-import
import * as NodeHttp from "node:http";

import * as NodeHttpServer from "@effect/platform-node/NodeHttpServer";
import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { EnvironmentHttpApi, type RepositoryIdentity } from "@t3tools/contracts";
import { isAgentMcpServerOff } from "@t3tools/shared/agentTools";
import * as FeatureFlags from "@t3tools/shared/FeatureFlags";
import * as HostProcess from "@t3tools/shared/HostProcess";
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as Ref from "effect/Ref";
import * as Layer from "effect/Layer";
import * as Stream from "effect/Stream";
import { FetchHttpClient, HttpRouter, HttpServer } from "effect/http";
import * as HttpApiBuilder from "effect/http-api/HttpApiBuilder";

import * as BackgroundPolicy from "./background/BackgroundPolicy.ts";
import * as HostPowerMonitor from "./background/HostPowerMonitor.ts";
import * as KeepAwake from "./background/KeepAwake.ts";
import * as ServerConfig from "./config.ts";
import packageJson from "../package.json" with { type: "json" };
import { withRootRequestSpans, withUntracedRequests } from "./http.ts";
import * as ServerHttp from "./http.ts";
import {
  exemptLongUploadsFromRequestTimeout,
  guardHttpResponseWriteErrors,
  keepIdleConnections,
  rejectRequestsUntilServing,
} from "./httpResponseErrorGuard.ts";
import { pointServicePathAtRuntime, resolveLauncherPath } from "./cloud/pinnedRuntime.ts";
import { claimLoopback, needsLoopbackClaim } from "./loopbackClaim.ts";
import { fixPath } from "./os-jank.ts";
import * as Ws from "./ws.ts";
import * as AgentScopeLive from "./process/agentScope.ts";
import * as ExternalLauncher from "./process/externalLauncher.ts";
import * as AsarSafeFileSystem from "./AsarSafeFileSystem.ts";
import * as ProcessLauncher from "./process/ProcessLauncher.ts";
import * as SpawnWorker from "./process/SpawnWorker.ts";
import * as NodePtyAdapter from "./terminal/NodePtyAdapter.ts";
import * as PullRequestHttp from "./pullRequest/http.ts";
import * as PreviewHttp from "./preview/http.ts";
import * as ThreadBrowser from "./preview/ThreadBrowser.ts";
import * as SpeechCleanupTagger from "./speech/cleanup/CleanupTagger.ts";
import * as SpeechModelStore from "./speech/SpeechModelStore.ts";
import * as LocalSpeechSynthesis from "./speech/LocalSpeechSynthesis.ts";
import * as MathSpeech from "./speech/MathSpeech.ts";
import * as SpeechAligner from "./speech/SpeechAligner.ts";
import * as SpeechService from "./speech/SpeechService.ts";
import * as CloudSpeech from "./speech/CloudSpeech.ts";
import { speechHttpApiLayer } from "./speech/http.ts";
import * as OpenRouterSignIn from "./speech/OpenRouterSignIn.ts";
import { speechStreamRouteLayer } from "./speech/stream.ts";
import * as SpeechSynthesisStreams from "./speech/synthesisStreams.ts";
import * as PullRequestProviderRegistry from "./pullRequest/PullRequestProviderRegistry.ts";
import * as PullRequestService from "./pullRequest/PullRequestService.ts";
import * as IssueService from "./issue/IssueService.ts";
import * as IssueTrackerConnections from "./issue/IssueTrackerConnections.ts";
import * as IssueTrackerBindings from "./persistence/IssueTrackerBindings.ts";
import * as IssueTrackerRegistry from "./issue/IssueTrackerRegistry.ts";
import * as SqlitePersistence from "./persistence/Sqlite.ts";
import * as PullRequestFilesViewed from "./persistence/PullRequestFilesViewed.ts";
import * as PullRequestReviewGuides from "./persistence/PullRequestReviewGuides.ts";
import * as PullRequestReviewGuideService from "./pullRequest/PullRequestReviewGuideService.ts";
import * as ServerLifecycleEvents from "./serverLifecycleEvents.ts";
import * as ModelManifest from "./provider/ModelManifest.ts";
import * as ResetCreditCoordinator from "./provider/resetCreditCoordinator.ts";
import * as EventNdjsonLogger from "./provider/EventNdjsonLogger.ts";
import * as ProviderLatestVersions from "@t3tools/provider-core/server/ProviderLatestVersions";
import * as McpProviderSessions from "@t3tools/provider-core/server/McpProviderSessions";
import * as OpenCodeRuntime from "@t3tools/provider-opencode/server/OpenCodeRuntime";
import * as OpenCodeServerLedger from "@t3tools/provider-opencode/server/OpenCodeServerLedger";
import * as ProviderHostLive from "./provider/ProviderHostLive.ts";
import * as ProviderAutoUpdate from "./provider/ProviderAutoUpdate.ts";
import * as ProviderMaintenanceRunner from "./provider/providerMaintenanceRunner.ts";
import * as DocumentText from "./provider/DocumentText.ts";
import * as AcpRegistrySupport from "@t3tools/provider-acp-registry/server/AcpRegistrySupport";
import * as CheckpointDiffQuery from "./checkpointing/CheckpointDiffQuery.ts";
import * as HubPackUploads from "./checkpointing/HubPackUploads.ts";
import * as HubRepositoryMaintenance from "./checkpointing/HubRepositoryMaintenance.ts";
import * as HubRepository from "./checkpointing/HubRepository.ts";
import * as NativeChildWorkQuery from "./orchestration-v2/NativeChildWorkQuery.ts";
import * as CheckpointStore from "./checkpointing/CheckpointStore.ts";
import * as SourceControlBuiltInDrivers from "./sourceControl/builtInDrivers.ts";
import * as SourceControlSignIn from "./sourceControl/SourceControlSignIn.ts";
import * as SourceControlClis from "./sourceControl/SourceControlClis.ts";
import * as JoinedMachineProviders from "./provider/JoinedMachineProviders.ts";
import { sourceControlDefinitions } from "./sourceControl/sourceControlDefinitions.ts";
import * as TextGeneration from "./textGeneration/TextGeneration.ts";
import * as SecretCheck from "./secrets/SecretCheck.ts";
import * as SecretResolver from "./secrets/SecretResolver.ts";
import * as DeliveredValues from "./vaults/DeliveredValues.ts";
import * as ProviderReads from "./vaults/ProviderReads.ts";
import * as SecretProviderScopes from "./vaults/SecretProviderScopes.ts";
import * as McpRegistry from "./spaceTools/McpRegistry.ts";
import * as SpaceTools from "./spaceTools/SpaceTools.ts";
import * as ProviderInstanceRegistryHydration from "./provider/ProviderInstanceRegistryHydration.ts";
import * as ProviderHostPathWatcher from "./provider/ProviderHostPathWatcher.ts";
import * as ProjectSettingsOverrideSweep from "./provider/ProjectSettingsOverrideSweep.ts";
import * as TerminalManager from "./terminal/Manager.ts";
import * as McpCommandRuns from "./mcp/McpCommandRuns.ts";
import * as McpHttpServer from "./mcp/McpHttpServer.ts";
import * as McpSessionRegistry from "./mcp/McpSessionRegistry.ts";
import * as ProjectMoveHooks from "./project/ProjectMoveHooks.ts";
import * as McpClientOAuth from "./mcp/McpClientOAuth.ts";
import * as McpGateway from "./mcp/McpGateway.ts";
import * as AgentMcpServers from "./mcp/AgentMcpServers.ts";
import * as McpServerIcons from "./mcp/McpServerIcons.ts";
import * as McpSignInNotices from "./mcp/McpSignInNotices.ts";
import * as McpGatewayHttp from "./mcp/McpGatewayHttp.ts";
import * as PreviewAutomationBroker from "./mcp/PreviewAutomationBroker.ts";
import * as DeviceService from "./device/DeviceService.ts";
import * as DeviceHubProxy from "./device/DeviceHubProxy.ts";
import * as PreviewManager from "./preview/Manager.ts";
import * as PortScanner from "./preview/PortScanner.ts";
import * as PreviewProfiles from "./preview/PreviewProfiles.ts";
import * as ThemeProposalSeal from "./mcp/toolkits/theme/themeProposalSeal.ts";
import * as PreviewTunnel from "./preview/PreviewTunnel.ts";
import * as ServerBrowser from "./preview/ServerBrowser.ts";
import * as PreviewAgentActivity from "./preview/PreviewAgentActivity.ts";
import * as DesktopBrowserChannel from "./preview/DesktopBrowserChannel.ts";
import * as ServerBrowserStream from "./preview/ServerBrowserStream.ts";
import * as HubPreviews from "./preview/HubPreviews.ts";
import * as HubPreviewRoute from "./preview/hubPreviewRoute.ts";
import * as PreviewBrowser from "./preview/PreviewBrowser.ts";
import * as ProcessRunner from "./processRunner.ts";
import * as GitManager from "./git/GitManager.ts";
import * as EnvironmentTheme from "./environmentTheme.ts";
import * as HomeWidgets from "./homeWidgets.ts";
import * as Keybindings from "./keybindings.ts";
import * as ServerRuntimeStartup from "./serverRuntimeStartup.ts";
import * as ServerOwnership from "./serverOwnership.ts";
import * as ServerSettings from "./serverSettings.ts";
import * as ManagedLimits from "./policy/managedLimits.ts";
import * as ManagedPolicy from "./policy/ManagedPolicy.ts";
import * as ProjectEnrichmentService from "./project/ProjectEnrichmentService.ts";
import * as NativeAppIconResolver from "./assets/NativeAppIconResolver.ts";
import * as AntigravityInstallation from "./provider/AntigravityInstallation.ts";
import * as ProviderInstallation from "./provider/providerInstallation.ts";
import * as VendorCliInstallation from "./provider/VendorCliInstallation.ts";
import * as CodexInstallation from "./provider/CodexInstallation.ts";
import * as ProviderInstallationGate from "./provider/ProviderInstallationGate.ts";
import * as ProviderInstanceRegistry from "./provider/ProviderInstanceRegistry.ts";
import * as ProviderRegistry from "./provider/ProviderRegistry.ts";
import * as ProviderUsageLimitsIngestion from "./provider/ProviderUsageLimitsIngestion.ts";
import * as UsageLimitSources from "./usage/UsageLimitSources.ts";
import * as ProjectFaviconResolver from "./project/ProjectFaviconResolver.ts";
import * as T3ProjectFileLoader from "./project/T3ProjectFileLoader.ts";
import * as RepositoryIdentityResolver from "./project/RepositoryIdentityResolver.ts";
import * as WorkspaceEntries from "./workspace/WorkspaceEntries.ts";
import * as WorkspaceFolders from "./workspace/WorkspaceFolders.ts";
import * as LayoutCommandApprovals from "./workspace/LayoutCommandApprovals.ts";
import * as LayoutCommandApprovalWrites from "./workspace/LayoutCommandApprovalWrites.ts";
import * as TaskFolders from "./workspace/TaskFolders.ts";
import * as TaskFolderStore from "./workspace/TaskFolderStore.ts";
import * as KnownWorkspaces from "./workspace/KnownWorkspaces.ts";
import * as WorkspaceFileSystem from "./workspace/WorkspaceFileSystem.ts";
import * as WorkspacePaths from "./workspace/WorkspacePaths.ts";
import * as GitVcsDriver from "./vcs/GitVcsDriver.ts";
import * as VcsAutomaticFetchInterval from "./vcs/VcsAutomaticFetchInterval.ts";
import * as VcsDriverRegistry from "./vcs/VcsDriverRegistry.ts";
import * as VcsProjectConfig from "./vcs/VcsProjectConfig.ts";
import * as VcsProcess from "./vcs/VcsProcess.ts";
import * as VcsProvisioningService from "./vcs/VcsProvisioningService.ts";
import * as VcsStatusBroadcaster from "./vcs/VcsStatusBroadcaster.ts";
import * as ProjectCloneTracker from "./project/ProjectCloneTracker.ts";
import * as GitWorkflowService from "./git/GitWorkflowService.ts";
import * as ReviewService from "./review/ReviewService.ts";
import * as SourceControlProviderRegistry from "./sourceControl/SourceControlProviderRegistry.ts";
import * as PullRequestReadCache from "./pullRequest/PullRequestReadCache.ts";
import * as SourceControlRateLimit from "@t3tools/source-control-core/server/SourceControlRateLimit";
import * as SourceControlRepositoryService from "./sourceControl/SourceControlRepositoryService.ts";
import * as WorktreeSetupTracker from "./project/WorktreeSetupTracker.ts";
import * as Observability from "./observability/Observability.ts";
import * as HeapSnapshot from "./observability/HeapSnapshot.ts";
import * as EventLoopMonitor from "./observability/EventLoopMonitor.ts";
import * as HubRunsAgents from "./environment/HubRunsAgents.ts";
import * as SandboxRuntimeFromConfig from "./sandboxes/sandboxRuntimeFromConfig.ts";
import * as ServerEnvironment from "./environment/ServerEnvironment.ts";
import * as DirectEndpoints from "./environment/DirectEndpoints.ts";
import * as RemoteOpenTargets from "./environment/RemoteOpenTargets.ts";
import * as ProjectCheckouts from "./environment/ProjectCheckouts.ts";
import * as ThreadWorkspace from "./environment/ThreadWorkspace.ts";
import * as SharedFiles from "./checkpointing/SharedFiles.ts";
import * as ProjectMemory from "./project/ProjectMemory.ts";
import * as JoinedWorkspaceRoots from "./workspace/JoinedWorkspaceRoots.ts";
import * as AuthHttp from "./auth/http.ts";
import * as AppSignInHttp from "./auth/appSignInHttp.ts";
import * as ReplayMarkers from "./auth/replayMarkers.ts";
import * as RetiredSecrets from "./auth/RetiredSecrets.ts";
import * as RetiredRemoteTasks from "./orchestration-v2/RetiredRemoteTasks.ts";
import * as ServerSecretStore from "./auth/ServerSecretStore.ts";
import * as CodexManagedTokenBroker from "./provider/CodexManagedTokenBroker.ts";
import * as WebhookRoute from "./scheduledTasks/webhookRoute.ts";
import * as McpOAuth from "./auth/McpOAuth.ts";
import * as McpOAuthHttp from "./auth/mcpOAuthHttp.ts";
import * as EnvironmentAuth from "./auth/EnvironmentAuth.ts";
import * as EnvironmentAuthPolicy from "./auth/EnvironmentAuthPolicy.ts";
import * as OwnerPresence from "./auth/OwnerPresence.ts";
import * as PublicHubUrl from "./environment/PublicHubUrl.ts";
import * as GuestHttp from "./guest/http.ts";
import * as ServiceLauncherClient from "./cloud/serviceLauncherClient.ts";
import { pruneRuntimesOnStart } from "./cloud/pinnedRuntime.ts";
import * as ProcessDiagnostics from "./diagnostics/ProcessDiagnostics.ts";
import * as HistoryReads from "./diagnostics/HistoryReads.ts";
import * as HostResources from "./resourceTelemetry/HostResources.ts";
import * as ProcessResourceMonitor from "./diagnostics/ProcessResourceMonitor.ts";
import * as TraceDiagnostics from "./diagnostics/TraceDiagnostics.ts";
import * as TriageService from "./triage/TriageService.ts";
import * as DesktopTelemetryReceiver from "./resourceTelemetry/DesktopTelemetryReceiver.ts";
import * as NativeTelemetryClient from "./resourceTelemetry/NativeTelemetryClient.ts";
import * as ResourceAttribution from "./resourceTelemetry/ResourceAttribution.ts";
import * as ResourceMonitorBinary from "./resourceTelemetry/ResourceMonitorBinary.ts";
import * as ProcessGroupMetrics from "./resourceTelemetry/ProcessGroupMetrics.ts";
import * as ResourceTelemetry from "./resourceTelemetry/ResourceTelemetry.ts";
import * as AntigravityUsage from "./provider/Drivers/AntigravityUsage.ts";
import * as MuseUsageHome from "@t3tools/provider-muse/server/MuseUsageHome";
import * as CursorAccountReader from "@t3tools/provider-cursor/server/CursorAccountReader";
import * as CursorUsageAccounts from "@t3tools/provider-cursor/server/CursorUsageAccounts";
import * as UsageService from "./usage/UsageService.ts";
import * as CodexUsageHistory from "./usage/CodexUsageHistory.ts";
import * as RuntimeLayer from "./orchestration-v2/runtimeLayer.ts";
import * as ThreadViewers from "./orchestration-v2/ThreadViewers.ts";
import * as WorkflowForge from "./workflows/WorkflowForge.ts";
import * as ProjectStore from "./orchestration-v2/ProjectStore.ts";
import * as ThreadSearch from "./orchestration-v2/ThreadSearch.ts";
import * as PendingSettleScripts from "./orchestration-v2/PendingSettleScripts.ts";
import * as ThreadSettlementService from "./orchestration-v2/ThreadSettlementService.ts";
import * as IdleCompactionService from "./orchestration-v2/IdleCompactionService.ts";
import { OrchestratorV2 } from "./orchestration-v2/Orchestrator.ts";
import * as BackgroundCompactionService from "./orchestration-v2/BackgroundCompactionService.ts";
import * as ThreadPullRequestService from "./orchestration-v2/ThreadPullRequestService.ts";
import * as ThreadIssueService from "./orchestration-v2/ThreadIssueService.ts";
import * as RunFinalizationService from "./orchestration-v2/RunFinalizationService.ts";
import * as ProjectionMaintenance from "./orchestration-v2/ProjectionMaintenance.ts";
import * as ProjectionStoreV2 from "./orchestration-v2/ProjectionStore.ts";
import * as IdAllocator from "@t3tools/provider-core/server/IdAllocator";
import { makePersistedServerRuntimeState } from "./serverRuntimeState.ts";
import {
  acceptsHubConnection,
  closeNonPrivateNetworkConnections,
  loopbackUrlHostForAddress,
} from "./startupAccess.ts";
import * as OrchestrationHttp from "./orchestration-v2/http.ts";
import * as ProjectHttp from "./project/http.ts";
import * as MembershipService from "./spaces/MembershipService.ts";
import * as InstallationUserService from "./spaces/InstallationUserService.ts";
import * as SpaceDirectory from "./spaces/SpaceDirectory.ts";
import * as SpaceVisibility from "./spaces/SpaceVisibility.ts";
import * as SpacesHttp from "./spaces/http.ts";
import * as InvitationService from "./spaces/InvitationService.ts";
import * as InvitationsHttp from "./spaces/invitationsHttp.ts";
import * as InstallationUsersHttp from "./spaces/installationUsersHttp.ts";
import * as AuditLog from "./audit/AuditLog.ts";
import * as AuditHttp from "./audit/http.ts";
import * as KeycloakClient from "./auth/KeycloakClient.ts";
import * as KeycloakSignIn from "./auth/KeycloakSignIn.ts";
import * as KeycloakSignInHttp from "./auth/keycloakSignInHttp.ts";
import * as SignInSettings from "./auth/SignInSettings.ts";
import * as SignInSettingsHttp from "./auth/signInSettingsHttp.ts";
import * as EnvironmentConnectRoute from "./environments/connectRoute.ts";
import * as EnvironmentGitRoute from "./environments/gitRoute.ts";
import * as EnvironmentRegistry from "./environments/EnvironmentRegistry.ts";
import * as HubEnvironmentsHttp from "./environments/http.ts";
import * as SshInstall from "./environments/sshInstall/SshInstall.ts";
import * as DedicatedHost from "./environments/DedicatedHost.ts";
import * as LentSandboxHost from "./environments/LentSandboxHost.ts";
import * as SandboxImage from "./sandboxes/SandboxImage.ts";
import * as SandboxImageHttp from "./sandboxes/http.ts";
import * as VaultsHttp from "./vaults/http.ts";
import * as Grants from "./grants/Grants.ts";
import * as GrantsHttp from "./grants/http.ts";
import * as Vaults from "./vaults/Vaults.ts";
import * as EffectiveVaults from "./vaults/EffectiveVaults.ts";
import * as SecretDelivery from "./vaults/SecretDelivery.ts";
import * as IdentityIssuer from "./identity/IdentityIssuer.ts";
import * as IdentityRefresher from "./identity/IdentityRefresher.ts";
import * as IdentityKeys from "./identity/IdentityKeys.ts";
import * as IdentityTokens from "./identity/IdentityTokens.ts";
import * as MachineSecretFiles from "./environment/MachineSecretFiles.ts";
import * as ThreadSecretFiles from "./secrets/ThreadSecretFiles.ts";
import * as SecretMasker from "./vaults/SecretMasker.ts";
import * as MasterKeyBackup from "./auth/MasterKeyBackup.ts";
import * as AiAccountChanges from "./ai/AiAccountChanges.ts";
import * as GrantCaps from "./ai/GrantCaps.ts";
import * as AiAccounts from "./ai/AiAccounts.ts";
import * as AiGateway from "./ai/AiGateway.ts";
import * as AiGatewayActivity from "./ai/AiGatewayActivity.ts";
import * as AiUsage from "./ai/AiUsage.ts";
import * as AiGatewayKeyRevocation from "./ai/AiGatewayKeyRevocation.ts";
import * as ProviderKeyMigration from "./ai/ProviderKeyMigration.ts";
import * as AccessKeys from "./ai/AccessKeys.ts";
import * as MakitaAccount from "./makita/MakitaAccount.ts";
import * as GitHubIdentities from "./makita/GitHubIdentities.ts";
import * as MakitaActivity from "./makita/MakitaActivity.ts";
import * as MakitaConfigs from "./makita/MakitaConfigs.ts";
import * as MakitaRepoAdd from "./makita/MakitaRepoAdd.ts";
import * as MakitaGitHub from "./makita/MakitaGitHub.ts";
import * as MakitaPermissions from "./makita/MakitaPermissions.ts";
import * as AiGatewayKeys from "./ai/AiGatewayKeys.ts";
import * as AiGatewayProxy from "./ai/AiGatewayProxy.ts";
import * as AiGatewayRoute from "./ai/AiGatewayRoute.ts";
import * as AiAccountChoice from "./ai/AiAccountChoice.ts";
import * as AiGatewaySessions from "./ai/AiGatewaySessions.ts";
import * as CliproxyReleases from "./ai/CliproxyReleases.ts";
import * as JoinedHub from "./environments/JoinedHub.ts";
import type { JoinedHubState } from "./environments/joinedHubState.ts";
import * as NetService from "@t3tools/shared/Net";
import { manageTailscaleServe } from "@t3tools/tailscale";
import * as ServerActivation from "./serverActivation.ts";

// Escaped MCP handoff provenance can exceed find-my-way's 100-character segment default.
const HTTP_ROUTER_CONFIG = {
  maxParamLength: 512,
} as const;

// Skip Effect's default 20 s grace; WebSocket scope finalizers already close connections gracefully.
const HTTP_PREEMPTIVE_SHUTDOWN_GRACE_MS = 0;
const layerResourceAttribution = ResourceAttribution.layer;
const layerApplicationObservability = EventLoopMonitor.layer.pipe(
  Layer.provideMerge(Observability.layer),
  Layer.provideMerge(layerResourceAttribution),
);

// Share rotation state so driver loggers cannot race.
const layerProviderEventLoggers = Layer.effect(
  ProviderEventLoggers.ProviderEventLoggers,
  Effect.gen(function* () {
    const { providerEventLogPath } = yield* ServerConfig.ServerConfig;
    const attribution = yield* ResourceAttribution.ResourceAttribution;
    const store = yield* EventNdjsonLogger.makeEventNdjsonLogStore(providerEventLogPath, {
      attribution,
    }).pipe(
      Effect.catch((error) =>
        Effect.logWarning(error.message, { error }).pipe(
          Effect.annotateLogs({ scope: "provider-observability" }),
          Effect.as(undefined),
        ),
      ),
    );
    if (!store) return ProviderEventLoggers.NoOpProviderEventLoggers;
    yield* Effect.addFinalizer(() => store.close());
    return { native: store.logger("native"), canonical: store.logger("canonical") };
  }),
);

const layerPtyAdapter = NodePtyAdapter.layer;

const layerServerSettings = ServerSettings.layer.pipe(
  Layer.provide(ServerSecretStore.layer),
  Layer.provideMerge(ManagedPolicy.layer),
  Layer.provideMerge(SqlitePersistence.layerConfig),
);

const layerNativeTelemetry = NativeTelemetryClient.layer.pipe(
  Layer.provide(ResourceMonitorBinary.layer),
);
const layerDesktopTelemetryReceiver = DesktopTelemetryReceiver.layer.pipe(
  Layer.provideMerge(layerServerSettings),
);

// The launcher reads the receiver optionally, so the dependency has to be provided by hand.
const layerExternalLauncher = ExternalLauncher.layer.pipe(
  Layer.provide(layerDesktopTelemetryReceiver),
);

const layerResourceTelemetry = ResourceTelemetry.layer.pipe(
  Layer.provideMerge(layerNativeTelemetry),
  Layer.provideMerge(layerDesktopTelemetryReceiver),
);

const layerHostPowerMonitor = HostPowerMonitor.layer.pipe(
  Layer.provide(layerDesktopTelemetryReceiver),
);

const layerBackground = BackgroundPolicy.layer.pipe(
  Layer.provide(layerHostPowerMonitor),
  Layer.provideMerge(layerServerSettings),
);

const layerUsage = UsageService.layer.pipe(
  Layer.provide(
    Layer.mergeAll(
      AntigravityUsage.layer,
      MuseUsageHome.layer,
      CodexUsageHistory.layer,
      CursorUsageAccounts.layer.pipe(Layer.provide(CursorAccountReader.layer)),
    ).pipe(Layer.provide(ProviderHostLive.layer.pipe(Layer.provide(ServerSecretStore.layer)))),
  ),
  Layer.provide(layerServerSettings),
);

const layerResourceDiagnostics = Layer.mergeAll(
  HostResources.layer.pipe(Layer.provide(layerNativeTelemetry)),
  layerResourceTelemetry,
  ProcessDiagnostics.layer.pipe(Layer.provide(layerResourceTelemetry)),
  ProcessResourceMonitor.layer.pipe(Layer.provide(layerResourceTelemetry)),
  ProcessGroupMetrics.layer.pipe(Layer.provide(layerResourceTelemetry)),
);

// NodeServices and NodeHttpServer each output Node's own spawner and file system, so each is
// followed by these.
const layerSpawner = SpawnWorker.layerServer.pipe(Layer.provide(NodeServices.layer));
const layerFileSystem = AsarSafeFileSystem.layer.pipe(Layer.provide(NodeServices.layer));

const layerHttpServer = Layer.unwrap(
  Effect.gen(function* () {
    const config = yield* ServerConfig.ServerConfig;
    const migrationProgress = yield* DatabaseMigrationProgress.DatabaseMigrationProgress;
    // Before binding: a host the policy does not allow must never listen, not even briefly.
    const policy = yield* ManagedPolicy.ManagedPolicy;
    const bindHost = yield* ManagedLimits.checkServerReachability(policy, {
      authPolicy: EnvironmentAuthPolicy.resolveServerAuthPolicy(config),
      host: config.host,
      tailscaleServeEnabled: config.tailscaleServeEnabled,
      privateNetworkOnly: config.privateNetworkOnly,
    });
    yield* ManagedLimits.closeTailscaleServeTo(policy, { host: bindHost, port: config.port });
    const ownerPresence = yield* OwnerPresence.OwnerPresence;
    const runSync = Effect.runSyncWith(yield* Effect.context<never>());
    let httpServer: NodeHttp.Server | undefined;
    const layerListen = NodeHttpServer.layer(
      () => {
        const server = rejectRequestsUntilServing(
          exemptLongUploadsFromRequestTimeout(
            keepIdleConnections(guardHttpResponseWriteErrors(NodeHttp.createServer())),
          ),
          () => Ref.getUnsafe(migrationProgress.current),
        );
        if (config.privateNetworkOnly) {
          runSync(
            closeNonPrivateNetworkConnections(server, (socket) =>
              acceptsHubConnection(socket, { ownerExists: ownerPresence.exists() }),
            ),
          );
        }
        httpServer = server;
        return server;
      },
      {
        host: bindHost,
        port: config.port,
        gracefulShutdownTimeout: HTTP_PREEMPTIVE_SHUTDOWN_GRACE_MS,
        // Context takeover stays enabled (ws default) so the compression
        // window is shared across frames — that also makes small frames cheap
        // to compress, so no size threshold is set (ws only honors
        // `threshold` when context takeover is disabled).
        websocket: { perMessageDeflate: true },
      },
    );
    const layerServe = needsLoopbackClaim(yield* HostProcess.Platform, bindHost)
      ? Layer.effectDiscard(Effect.suspend(() => claimLoopback(httpServer!))).pipe(
          Layer.provideMerge(layerListen),
        )
      : layerListen;
    return layerServe.pipe(Layer.merge(layerSpawner), Layer.merge(layerFileSystem));
  }),
).pipe(
  Layer.provide(ManagedPolicy.layer),
  // NodeHttpServer.layer also outputs NodeServices, whose spawner would shadow the wrapped one.
  (layer) => ProcessLauncher.layerServer.pipe(Layer.provideMerge(layer)),
);

const layerPlatformServices = DocumentText.layer.pipe(
  Layer.provideMerge(ProcessLauncher.layerServer),
  Layer.provideMerge(
    Layer.mergeAll(NodeServices.layer, NodeCrypto.layer, layerSpawner, layerFileSystem),
  ),
);

const layerPersistence = Layer.empty.pipe(Layer.provideMerge(SqlitePersistence.layerConfig));

const layerVcsDriverRegistry = VcsDriverRegistry.layer.pipe(Layer.provide(VcsProjectConfig.layer));

const layerSourceControlProviderRegistry = SourceControlProviderRegistry.layer.pipe(
  Layer.provideMerge(SourceControlBuiltInDrivers.layer),
  Layer.provideMerge(GitVcsDriver.layer),
  Layer.provideMerge(layerVcsDriverRegistry),
);

const layerRepositoryIdentityResolver = Layer.effect(
  RepositoryIdentityResolver.RepositoryIdentityResolver,
  Effect.gen(function* () {
    const registry = yield* SourceControlProviderRegistry.SourceControlProviderRegistry;
    return yield* RepositoryIdentityResolver.make({
      refine: Effect.fn(function* (identity: RepositoryIdentity) {
        const claimed = identity.provider !== undefined && identity.provider !== "unknown";
        for (const { kind } of sourceControlDefinitions.definitions) {
          // A host refines only identities it claimed or no host did, so others stay unloaded.
          if (claimed && kind !== identity.provider) continue;
          const provider = yield* registry.get(kind);
          if (provider.refineRepositoryIdentity === undefined) continue;
          const refined = yield* provider.refineRepositoryIdentity({
            identity,
            resolveContext: (input) =>
              registry.resolveHandle(input).pipe(Effect.map((handle) => handle.context)),
          });
          if (refined !== identity) return refined;
        }
        return identity;
      }),
    });
  }),
).pipe(Layer.provide(layerSourceControlProviderRegistry), Layer.provide(ProcessRunner.layer));

const layerPullRequestService = PullRequestService.layer.pipe(
  Layer.provide(PullRequestProviderRegistry.layer),
  Layer.provide(PullRequestFilesViewed.layer),
  Layer.provide(PullRequestReadCache.layer),
  Layer.provide(layerSourceControlProviderRegistry),
  Layer.provide(SourceControlRateLimit.layer),
);

// Both read the one registry, so a standalone tracker connected in Settings is the same
// instance the listing reads through.
const layerIssueService = Layer.merge(IssueService.layer, IssueTrackerConnections.layer).pipe(
  Layer.provide(Layer.merge(IssueTrackerRegistry.layer, IssueTrackerBindings.layer)),
);

// One instance serves MCP link calls and refreshes snapshots on thread events.
const layerThreadIssueService = ThreadIssueService.layer;

const layerGitManager = GitManager.layer.pipe(
  Layer.provide(Layer.merge(ProjectionStoreV2.layer, ProjectStore.layer)),
  Layer.provide(layerPullRequestService.pipe(Layer.provide(RuntimeLayer.layerProjectService))),
  Layer.provideMerge(RuntimeLayer.layerProjectSetupScriptRunner),
  Layer.provideMerge(WorktreeSetupTracker.layer),
  Layer.provideMerge(GitVcsDriver.layer),
  Layer.provideMerge(layerSourceControlProviderRegistry),
  Layer.provideMerge(TextGeneration.layer.pipe(Layer.provide(layerSourceControlProviderRegistry))),
);

const layerGit = Layer.empty.pipe(
  Layer.provideMerge(layerGitManager),
  Layer.provideMerge(GitVcsDriver.layer),
);

const layerGitWorkflow = GitWorkflowService.layer.pipe(
  Layer.provideMerge(layerVcsDriverRegistry),
  Layer.provideMerge(layerGit),
);

const layerSourceControlRepositoryService = SourceControlRepositoryService.layer.pipe(
  Layer.provideMerge(GitVcsDriver.layer),
  Layer.provideMerge(layerSourceControlProviderRegistry),
);

const layerProjectCloneTracker = ProjectCloneTracker.layer.pipe(
  Layer.provide(layerSourceControlRepositoryService),
);

const layerKnownWorkspaces = KnownWorkspaces.layer.pipe(
  Layer.provide(ProjectStore.layer),
  Layer.provide(GitVcsDriver.layer),
);

const layerReview = ReviewService.layer.pipe(
  Layer.provideMerge(layerKnownWorkspaces),
  Layer.provideMerge(GitVcsDriver.layer),
  Layer.provideMerge(layerVcsDriverRegistry),
);

const layerVcs = Layer.empty.pipe(
  Layer.provideMerge(VcsProjectConfig.layer),
  Layer.provideMerge(layerVcsDriverRegistry),
  Layer.provideMerge(VcsProvisioningService.layer.pipe(Layer.provide(layerVcsDriverRegistry))),
  Layer.provideMerge(layerGitWorkflow),
  Layer.provideMerge(layerReview),
  Layer.provideMerge(layerSourceControlRepositoryService),
  Layer.provideMerge(
    SourceControlSignIn.layer.pipe(Layer.provide(layerSourceControlProviderRegistry)),
  ),
  Layer.provideMerge(layerProjectCloneTracker),
  Layer.provideMerge(
    VcsStatusBroadcaster.layer.pipe(
      Layer.provide(layerGitWorkflow),
      // The orchestration runtime also consumes the broadcaster (run
      // finalization), so the policy cannot read the store from the runtime's
      // output.
      Layer.provide(
        VcsStatusBroadcaster.layerAutoPullPolicy.pipe(Layer.provide(ProjectStore.layer)),
      ),
    ),
  ),
);

const layerCheckpointStore = CheckpointStore.layer.pipe(Layer.provide(layerVcsDriverRegistry));

const layerPortScanner = PortScanner.layer.pipe(
  Layer.provide(ProcessRunner.layer),
  Layer.provide(layerBackground),
);

const layerTerminal = TerminalManager.layer(
  ProviderInstanceRegistryHydration.deriveProviderInstanceConfigMap,
).pipe(
  Layer.provide(layerPtyAdapter),
  Layer.provide(layerPortScanner),
  Layer.provide(layerNativeTelemetry),
);

const layerPreview = Layer.empty.pipe(
  Layer.provideMerge(PreviewTunnel.layer),
  Layer.provideMerge(PreviewManager.layer),
  Layer.provideMerge(layerPortScanner),
);

const layerDevice = DeviceService.layer.pipe(
  Layer.provide(layerServerSettings),
  Layer.provide(ProcessRunner.layer),
  Layer.provide(NetService.layer),
);

const layerWorkspaceEntries = WorkspaceEntries.layer.pipe(Layer.provide(WorkspacePaths.layer));

const layerWorkspaceFileSystem = WorkspaceFileSystem.layer.pipe(
  Layer.provide(WorkspacePaths.layer),
  Layer.provide(layerWorkspaceEntries),
  Layer.provide(layerKnownWorkspaces),
);

const layerWorkspace = Layer.mergeAll(
  WorkspacePaths.layer,
  layerWorkspaceEntries,
  layerWorkspaceFileSystem,
  WorkspaceFolders.layer.pipe(
    Layer.provide(Layer.mergeAll(ProjectStore.layer, TaskFolderStore.layer, GitVcsDriver.layer)),
  ),
);

const layerProjectFaviconResolver = ProjectFaviconResolver.layer.pipe(
  Layer.provide(WorkspacePaths.layer),
  Layer.provide(T3ProjectFileLoader.layer),
);

const layerServerEnvironment = ServerEnvironment.layer.pipe(
  Layer.provide(ServerSecretStore.layer),
  Layer.provide(layerServerSettings),
);

/** A Thread's masker and the sets it reads: one instance, shared by everything that masks. */
const layerSecretMasking = SecretMasker.layer.pipe(Layer.provideMerge(EffectiveVaults.layer));

/** The Hub as an OIDC issuer for its Threads and itself (ADR 0009): one key set, one cache. */
const layerIdentity = IdentityTokens.layer.pipe(
  Layer.provideMerge(IdentityKeys.layer),
  Layer.provideMerge(IdentityIssuer.layer),
  Layer.provide(AuditLog.layer),
);

/** Provider entries' reads, one instance: with the Hub's identity for `hub_identity` sign-ins. */
const layerProviderReads = ProviderReads.layer.pipe(Layer.provide(layerIdentity));

const layerAuth = Layer.mergeAll(
  InvitationService.layer,
  MembershipService.layer,
  InstallationUserService.layer,
  SpaceVisibility.layer,
  AuditLog.layer,
  // Vaults: their start checks the database against the master key and sweeps orphaned values.
  Vaults.layer.pipe(
    Layer.provide(AuditLog.layer),
    Layer.provide(layerProviderReads),
    Layer.provide(layerIdentity),
  ),
  // What a Thread's turns, terminals and scripts receive (spec 5 ticket 03), delivered as
  // environment variables by SecretDelivery (ticket 04), whose values SecretMasker shows as
  // `[NAME]` in everything the Hub stores or sends (ticket 05). Provider entries are read by
  // ProviderReads (one instance, one cache: the same layer).
  SecretDelivery.layer.pipe(
    Layer.provideMerge(layerSecretMasking),
    Layer.provide(layerProviderReads),
    Layer.provide(layerIdentity),
  ),
  // Workload identity (Vaults ticket 07): the issuer, its sealed signing keys and the tokens.
  layerIdentity,
  // Secret providers' scopes and «Test connection» (Vaults ticket 03), over the same reads.
  SecretProviderScopes.layer.pipe(Layer.provide(layerProviderReads), Layer.provide(AuditLog.layer)),
  // The Owner's sign-in settings and the Keycloak realm they name (Keycloak sign-in, ticket 01):
  // its own fetch, which never follows a redirect. Sign-in and linking through it (ticket 02).
  // Admission (ticket 03) accepts Invitations through InvitationService: the same instance,
  // so a link's back-off is one.
  KeycloakSignIn.layer.pipe(
    Layer.provide(InvitationService.layer),
    // Group mappings (ticket 05) apply through MembershipService, in the sign-in's transaction.
    Layer.provide(MembershipService.layer),
    Layer.provideMerge(SignInSettings.layer.pipe(Layer.provide(AuditLog.layer))),
    Layer.provideMerge(KeycloakClient.layerLive),
    Layer.provide(AuditLog.layer),
  ),
  // The Sandboxes' base image: built on this Hub, one build at a time.
  SandboxImage.layer,
  // CLIProxyAPI, run by the Hub on loopback (`T3CODE_AI_GATEWAY`), and the AI accounts it gets
  // at every start (spec 4 ticket 02); the gateway layer's keys and what it did (ticket 04); the
  // gateway of each provider session (ticket 06), under the orchestration that opens them.
  // The AI account of each Thread's selection, at every door (spec 4 ticket 08).
  AiAccountChoice.layer.pipe(
    Layer.provideMerge(
      AiGatewaySessions.layer.pipe(
        // Ticket 07: a direct credential is masked by the Thread's one masker (the same layer, so
        // one instance) before its process starts.
        Layer.provide(layerSecretMasking),
        Layer.provideMerge(AiGatewayProxy.layer),
        Layer.provideMerge(AiGatewayKeys.layer),
        // A Space's access keys (access-keys ticket 01), checked by AiGatewayKeys.authorize.
        Layer.provideMerge(AccessKeys.layer),
        // Makita (Makita ticket 01): the bot's GitHub account, with its own GitHub client that
        // alone reads the sealed token (never Source Control's credential).
        Layer.provideMerge(
          Layer.mergeAll(
            MakitaAccount.layer,
            MakitaPermissions.layer,
            MakitaConfigs.layer,
            // A repository added by name (Makita ticket 21); WS hands it the Hub's clone path.
            MakitaRepoAdd.layer,
            // What Makita does and spends (Makita ticket 07): reads the usage log below.
            MakitaActivity.layer,
            // Each User's linked GitHub account (Makita ticket 08).
            GitHubIdentities.layer,
          ).pipe(
            Layer.provideMerge(MakitaGitHub.layer),
            Layer.provide(FetchHttpClient.layer),
            // Ticket 10: the base fetched and the branch pushed with git, in the Hub's repository.
            Layer.provide(VcsProcess.layer),
            // A configuration's repositories come from each Project's checkout (git remote).
            Layer.provide(ProcessRunner.layer),
            // Ticket 15: «Where it works» reads the machines dedicated to a Space. The same
            // registry as below (memoized); without it a configuration sees no machine at all.
            Layer.provide(EnvironmentRegistry.layerFromConfig),
          ),
        ),
        // The usage log: counts what the gateway layer ends, off its path (spec 4 ticket 05).
        Layer.provideMerge(AiUsage.layer),
        Layer.provideMerge(AiGatewayActivity.layer),
        Layer.provideMerge(
          AiAccounts.layer.pipe(
            Layer.provideMerge(
              AiGateway.layerFromConfig.pipe(Layer.provide(CliproxyReleases.layer)),
            ),
          ),
        ),
        Layer.provide(AuditLog.layer),
      ),
    ),
  ),
  // Sandboxes only with a runtime that runs them (`T3CODE_SANDBOX_RUNTIME`, or rootless Podman);
  // the Owner's SSH installs register machines with it.
  // Grants open and close a lent machine's Sandboxes in the registry (Grants ticket 08).
  // A loan that ends signals AiAccountChanges (shared with AiAccounts) for AiSessionReach.
  Layer.mergeAll(
    SshInstall.layer,
    Grants.layer.pipe(
      Layer.provide(AuditLog.layer),
      Layer.provide(AiAccountChanges.layer),
      // The same layers as the gateway's (memoized): a loan shows the caps the gateway applies.
      Layer.provide(GrantCaps.layer.pipe(Layer.provide(AiGatewayActivity.layer))),
    ),
  ).pipe(Layer.provideMerge(EnvironmentRegistry.layerFromConfig)),
).pipe(
  Layer.provideMerge(EnvironmentAuth.layer.pipe(Layer.provideMerge(SpaceDirectory.layer))),
  Layer.provideMerge(layerPersistence),
  Layer.provide(layerServerEnvironment),
  Layer.provide(ServerSecretStore.layer),
);

const layerTaskFolders = TaskFolders.layer.pipe(
  Layer.provide(
    Layer.mergeAll(
      TaskFolderStore.layer,
      LayoutCommandApprovals.layer,
      ManagedPolicy.layer,
      ProjectStore.layer,
      ProjectionStoreV2.layer,
      VcsProcess.layer,
    ),
  ),
  Layer.provide(layerGitWorkflow),
);

const layerOrchestrationV2Runtime = RuntimeLayer.layerProduction.pipe(
  Layer.provide(
    WorkflowForge.layer.pipe(
      Layer.provide(layerIssueService),
      Layer.provide(layerPullRequestService),
      Layer.provide(RuntimeLayer.layerProjectService),
    ),
  ),
  Layer.provide(UsageLimitSources.layerResetFallback),
  Layer.provide(layerTaskFolders),
  Layer.provide(layerCheckpointStore),
  // Each Project's checkpoints on the Hub: uploads, diffs and `/api/git` read the same folder.
  // Large uploads in parts (a proxy in front of the Hub refuses large request bodies).
  Layer.provideMerge(
    HubPackUploads.layer.pipe(
      Layer.provideMerge(HubRepositoryMaintenance.layer),
      Layer.provideMerge(HubRepository.layer),
    ),
  ),
  Layer.provide(layerGitWorkflow),
  Layer.provide(
    RunFinalizationService.layerObserver.pipe(
      Layer.provide(ProjectionStoreV2.layer),
      Layer.provide(layerPullRequestService),
      Layer.provide(RuntimeLayer.layerProjectService),
    ),
  ),
);

const layerOrchestrationApplication = Layer.merge(
  CheckpointDiffQuery.layer,
  NativeChildWorkQuery.layer,
).pipe(
  // Diffs read checkpoints through the Hub machine's executor, like the rest of the orchestration.
  Layer.provide(RuntimeLayer.layerCheckpointStoreProvided),
  Layer.provideMerge(layerCheckpointStore),
  Layer.provideMerge(layerOrchestrationV2Runtime),
);

const layerThreadSettlementWorker = Layer.effectDiscard(
  ThreadSettlementService.make.pipe(Effect.flatMap((service) => service.start())),
).pipe(Layer.provide(layerPullRequestService), Layer.provide(ProjectionStoreV2.layer));

const layerIdleCompactionWorker = Layer.effectDiscard(
  IdleCompactionService.make.pipe(Effect.flatMap((service) => service.start())),
).pipe(Layer.provide(ProjectionStoreV2.layer));

const layerBackgroundCompactionWorker = Layer.effectDiscard(
  Effect.gen(function* () {
    const orchestrator = yield* OrchestratorV2;
    const service = yield* BackgroundCompactionService.make;
    yield* service.start(orchestrator.streamDomainEvents);
  }),
).pipe(Layer.provide(ProjectionStoreV2.layer));

const layerThreadPullRequestWorker = Layer.effectDiscard(
  ThreadPullRequestService.make.pipe(Effect.flatMap((service) => service.start())),
).pipe(Layer.provide(layerPullRequestService));

const layerProviderInstallationRefresh = Layer.effectDiscard(
  Effect.gen(function* () {
    const antigravity = yield* AntigravityInstallation.AntigravityInstallation;
    const codex = yield* CodexInstallation.CodexInstallation;
    const instances = yield* ProviderInstanceRegistry.ProviderInstanceRegistry;
    const providers = yield* ProviderRegistry.ProviderRegistry;
    yield* Stream.merge(
      antigravity.changes.pipe(
        Stream.changesWith((a, b) => a.installedVersion === b.installedVersion),
        Stream.drop(1),
      ),
      codex.changes.pipe(
        Stream.changesWith((a, b) => a.installedVersion === b.installedVersion),
        Stream.drop(1),
      ),
    ).pipe(
      Stream.runForEach((state) =>
        instances.listInstances.pipe(
          Effect.flatMap((entries) =>
            Effect.forEach(
              entries.filter((instance) => instance.driverKind === state.driver),
              (instance) => providers.refreshInstance(instance.instanceId),
              { discard: true },
            ),
          ),
        ),
      ),
      Effect.forkScoped,
    );
  }),
);

// The desktop app and the background service start the server again after it exits.
const layerServerRestart = Layer.effect(
  DatabaseStorage.ServerRestart,
  Effect.gen(function* () {
    const config = yield* ServerConfig.ServerConfig;
    const launcher = yield* ServiceLauncherClient.ServiceLauncherClient;
    // As in runServerCommand, only the desktop app passes a bootstrap token; `serve --mode desktop` by hand has no supervisor.
    const desktopLaunched = config.mode === "desktop" && config.desktopBootstrapToken !== undefined;
    if (!desktopLaunched && !launcher.managed) return null;
    // Stop as a SIGTERM would: runMain's listener interrupts the server, so its shutdown path runs.
    return Effect.sync(() => void process.emit("SIGTERM"));
  }),
);

const layerRuntimeCoreDependenciesBase = Layer.mergeAll(
  // Reads the executor registry, the Environments table and the workspace services below.
  ThreadWorkspace.layer.pipe(
    Layer.provide(Layer.mergeAll(ProjectionStoreV2.layer, ProjectCheckouts.layer)),
  ),
  // Issue #31: a Project's shared files, in its Hub repository.
  SharedFiles.layer.pipe(
    Layer.provide(
      Layer.mergeAll(
        ProjectionStoreV2.layer,
        ProjectCheckouts.layer,
        RuntimeLayer.layerTimelineWriters,
      ),
    ),
  ),
  // Dev servers on a Thread's machine, at an address on the Hub (`/preview/<token>/`).
  HubPreviews.layer,
  ProviderHostPathWatcher.layer.pipe(Layer.provide(layerDesktopTelemetryReceiver)),
  layerThreadSettlementWorker,
  layerIdleCompactionWorker,
  StorageCleanup.layer.pipe(Layer.provide(ProjectionStoreV2.layer)),
  DatabaseStorage.layer.pipe(
    Layer.provide(ProjectionMaintenance.layer),
    Layer.provide(layerServerRestart),
  ),
  layerThreadPullRequestWorker,
  KeepAwake.layer,
  Layer.effectDiscard(
    Effect.gen(function* () {
      const service = yield* PullRequestSyncReactor.PullRequestSyncReactor;
      yield* service.start();
    }),
  ).pipe(
    Layer.provideMerge(PullRequestSyncReactor.layer),
    Layer.provide(layerPullRequestService),
    Layer.provide(ProjectionStoreV2.layer),
  ),
  Layer.effectDiscard(
    Effect.gen(function* () {
      const service = yield* PullRequestWatchReactor.PullRequestWatchReactor;
      yield* service.start();
    }),
  ).pipe(
    Layer.provide(PullRequestWatchReactor.layer),
    Layer.provide(layerPullRequestService),
    Layer.provide(ProjectionStoreV2.layer),
  ),
  Layer.effectDiscard(
    Effect.gen(function* () {
      const service = yield* DelegatedTaskQuestionReactor.DelegatedTaskQuestionReactor;
      yield* service.start();
    }),
  ).pipe(Layer.provide(DelegatedTaskQuestionReactor.layer), Layer.provide(ProjectionStoreV2.layer)),
  Layer.effectDiscard(
    Effect.gen(function* () {
      yield* (yield* OrchestrationMilestones.OrchestrationMilestones).start();
    }),
  ).pipe(Layer.provide(OrchestrationMilestones.layer), Layer.provide(ProjectionStoreV2.layer)),
  ProviderUsageLimitsIngestion.layer,
  // Gateway keys revoked as their sessions and Threads end (spec 4 ticket 04).
  AiGatewayKeyRevocation.layer,
  // Values read from Secret providers go with the Thread that received them (Vaults ticket 02).
  DeliveredValues.layer,
  // Provider keys become AI accounts where AI accounts are in use; settings refuse new ones there
  // (spec 4 ticket 09).
  ProviderKeyMigration.layer,
  layerProviderInstallationRefresh,
  // gh, glab and tea on a joined machine that lacks them (#32 ticket 02).
  Layer.effectDiscard(SourceControlClis.provideOnJoinedMachine),
  // Antigravity on a joined machine that lacks it, as the Sandbox image has it.
  Layer.effectDiscard(JoinedMachineProviders.provideAntigravityOnJoinedMachine),
  ProviderInstallation.layer,
  ReplayMarkers.layer,
  Layer.effectDiscard(ProjectSettingsOverrideSweep.sweep),
  Layer.effectDiscard(RetiredSecrets.removeRetiredSecrets),
  // Tasks that ran over removed Peer Links: settled, so their parents wake.
  Layer.effectDiscard(RetiredRemoteTasks.settleRetiredRemoteTasks),
  Layer.effectDiscard(
    Effect.gen(function* () {
      const settings = yield* ServerSettings.ServerSettingsService;
      const sessions = yield* McpProviderSessions.McpProviderSessions;
      // A removed or disabled server won't start again to report recovery.
      const changes = yield* settings.subscribeChanges;
      let previous = yield* settings.getSettings.pipe(Effect.orElseSucceed(() => undefined));
      yield* changes.pipe(
        Stream.runForEach((current) => {
          const before = previous;
          previous = current;
          return sessions.clearStartupFailures(({ name, definedBy, projectId }) => {
            if (definedBy === "agent") return isAgentMcpServerOff(current, name);
            if (before === undefined) return false;
            const config = (value: typeof current) =>
              projectId === null
                ? value.mcpServers[name]
                : value.projectSettingsOverrides[projectId]?.mcpServers?.[name];
            return JSON.stringify(config(before)) !== JSON.stringify(config(current));
          });
        }),
        Effect.forkScoped,
      );
    }),
  ),
).pipe(
  Layer.provideMerge(layerOrchestrationApplication),
  // One hub, which the feeders above and the workflow store inside the runtime publish to.
  Layer.provideMerge(MilestoneHub.layer),
  Layer.provideMerge(Layer.merge(layerTaskFolders, LayoutCommandApprovalWrites.layer)),
  Layer.provideMerge(RuntimeLayer.layerEventInfrastructure),
  // Settlement registers queued settle scripts in PendingSettleScripts; storage cleanup reads them.
  Layer.provideMerge(
    Layer.mergeAll(ProjectStore.layer, ThreadSearch.layer, PendingSettleScripts.layer),
  ),
  Layer.provideMerge(SecretCheck.layer),
  Layer.provideMerge(SecretResolver.layer),
  // Above the settings it writes when a theme is applied.
  Layer.provideMerge(Layer.merge(EnvironmentTheme.layer, HomeWidgets.layer)),
  Layer.provideMerge(layerServerSettings),
  Layer.provideMerge(layerSourceControlProviderRegistry),
  Layer.provideMerge(layerGit),
  Layer.provideMerge(layerVcs),
  Layer.provideMerge(Layer.mergeAll(layerTerminal, layerPreview, layerDevice)),
  Layer.provideMerge(HistoryReads.layer.pipe(Layer.provideMerge(layerPersistence))),
  Layer.provideMerge(Layer.mergeAll(Keybindings.layer, UsageLimitSources.layer)),
  Layer.provideMerge(ProviderRegistry.layer),
  Layer.provideMerge(
    ProviderInstanceRegistryHydration.layer.pipe(
      Layer.provide(SqlitePersistence.layerConfig),
      Layer.provide(layerNativeTelemetry),
    ),
  ),
  // One gate for the server, below hydration so the Claude adapter sees it: layers memoize by
  // reference, so the runtime layer shares it.
  Layer.provideMerge(ProviderInstallationGate.layer),
  // Provider hydration builds the Claude runner, which reports agents to the same scanner the
  // terminal and preview layers share.
  Layer.provideMerge(layerPortScanner),
  Layer.provideMerge(
    Layer.mergeAll(
      AntigravityInstallation.AntigravityInstallation.layer.pipe(
        Layer.provide(layerServerSettings),
      ),
      CodexInstallation.CodexInstallation.layer,
      VendorCliInstallation.layer,
    ),
  ),
);

const layerRuntimeCoreDependencies = layerRuntimeCoreDependenciesBase.pipe(
  Layer.provideMerge(layerPtyAdapter),
  Layer.provideMerge(AcpRegistrySupport.layerFromHost.pipe(Layer.provide(ProviderHostLive.layer))),
  Layer.provideMerge(
    Layer.mergeAll(
      layerProviderEventLoggers,
      ModelManifest.layerModelCatalog.pipe(Layer.provideMerge(ModelManifest.layer)),
      ResetCreditCoordinator.layer,
      ProviderLatestVersions.layer,
      McpProviderSessions.layer,
    ),
  ),
  Layer.provideMerge(
    OpenCodeRuntime.layer.pipe(
      Layer.provide(
        Layer.unwrap(
          Effect.gen(function* () {
            const config = yield* ServerConfig.ServerConfig;
            return OpenCodeServerLedger.layer({ stateDir: config.stateDir });
          }),
        ),
      ),
    ),
  ),
  Layer.provideMerge(layerWorkspace),
  // A joined machine knows only the workspace roots its Hub names in running calls; its agent
  // (routes) and KnownWorkspaces (above) share this one.
  Layer.provideMerge(JoinedWorkspaceRoots.layer),
  Layer.provideMerge(ProjectEnrichmentService.layer),
  Layer.provideMerge(Layer.mergeAll(NativeAppIconResolver.layer, layerProjectFaviconResolver)),
  Layer.provideMerge(layerRepositoryIdentityResolver),
  Layer.provideMerge(CodexManagedTokenBroker.layer),
  Layer.provideMerge(layerServerEnvironment),
  // A Space's MCP servers and Skills, over the one Vaults instance of layerAuth.
  Layer.provideMerge(McpRegistry.layer),
  Layer.provideMerge(SpaceTools.layer),
  // A Project's memory, read by its settings, its agents' tools and each new agent session.
  Layer.provideMerge(ProjectMemory.layer),
  Layer.provideMerge(layerAuth),
  Layer.provideMerge(Layer.mergeAll(AssetSigner.layer, WorkspacePreviewRevisions.layer)),
  // Before any Thread is projected: a theme proposal's CSS reaches clients only under this seal.
  Layer.provideMerge(ThemeProposalSeal.layerInstallKey),
  Layer.provideMerge(ServerSecretStore.layer),
);

const layerRuntimeDependencies = layerRuntimeCoreDependencies.pipe(
  Layer.provideMerge(layerUsage),
  Layer.provideMerge(layerBackground),
  // The same layer the event sink uses; memoized, subscriptions and batch ranking share it.
  Layer.provideMerge(ThreadViewers.layer),
  Layer.provideMerge(layerResourceDiagnostics),
  Layer.provideMerge(TraceDiagnostics.layer),
  Layer.provideMerge(TriageService.layer.pipe(Layer.provide(GitVcsDriver.layer))),
  Layer.provideMerge(layerExternalLauncher),
  Layer.provideMerge(RemoteOpenTargets.layer.pipe(Layer.provide(ProcessRunner.layer))),
  Layer.provideMerge(DirectEndpoints.layer.pipe(Layer.provide(layerServerEnvironment))),
  Layer.provideMerge(ServerLifecycleEvents.layer),
  // GitVcsDriver.layer is memoized and some of its build sites live outside this file, so the
  // fetch interval goes in context here, before the first build captures it.
  Layer.provideMerge(VcsAutomaticFetchInterval.layer.pipe(Layer.provide(layerServerSettings))),
  Layer.provide(NetService.layer),
);

const layerCommandReadiness = HttpRouter.middleware(
  (httpEffect) =>
    Effect.flatMap(ServerRuntimeStartup.ServerRuntimeStartup, (startup) =>
      startup.awaitCommandReady.pipe(Effect.orDie, Effect.andThen(httpEffect)),
    ),
  { global: true },
);

// The Hub machine is this process: its providers and resources are read live, not reported.
const layerHubMachineSnapshot = Layer.effect(
  EnvironmentRegistry.HubMachineSnapshot,
  Effect.gen(function* () {
    const providers = yield* ProviderRegistry.ProviderRegistry;
    const hostResources = yield* HostResources.HostResources;
    const config = yield* ServerConfig.ServerConfig;
    return {
      providers: providers.getProviders.pipe(
        Effect.map((list) => list.map(JoinedHub.toProviderSummary)),
      ),
      resources: Effect.all({
        hostResources: hostResources.read,
        disk: JoinedHub.readDiskSpace(config.baseDir),
      }),
    };
  }),
);

// Joined mode serves `/health` and nothing else: no client, sign-in or user WebSocket. A dedicated
// machine runs no work itself: its Sandbox's server is the one connected to the Hub. A personal
// machine (not a server inside a Sandbox) also hosts the Sandboxes of the Spaces it is lent to.
const layerJoinedRoutes = (joined: JoinedHubState) =>
  JoinedHub.layerHealthRoute.pipe(
    Layer.provide(
      joined.mode === "dedicated"
        ? DedicatedHost.layer(joined)
        : joined.sandboxed === true
          ? JoinedHub.layer(joined)
          : Layer.merge(JoinedHub.layer(joined), LentSandboxHost.layer(joined)),
    ),
  );

const layerMakeRoutes = Layer.mergeAll(
  Layer.mergeAll(
    HttpApiBuilder.layer(EnvironmentHttpApi)
      .pipe(
        Layer.provide(AuthHttp.layer),
        Layer.provide(AppSignInHttp.layer),
        Layer.provide(KeycloakSignInHttp.layerApi),
        Layer.provide(McpOAuthHttp.layer.pipe(Layer.provide(McpOAuth.layer))),
        Layer.provide(OrchestrationHttp.layer),
        Layer.provide(PullRequestHttp.layer),
        Layer.provide(PreviewHttp.layer.pipe(Layer.provide(ThreadBrowser.layer))),
        Layer.provide(ProjectHttp.layer),
        Layer.provide(SpacesHttp.layer),
        Layer.provide(InvitationsHttp.layer),
        Layer.provide(InvitationsHttp.layerPlatform),
        Layer.provide(InstallationUsersHttp.layer),
        Layer.provide(AuditHttp.layer),
      )
      .pipe(
        Layer.provide(SignInSettingsHttp.layer),
        Layer.provide(HubEnvironmentsHttp.layer),
        Layer.provide(SandboxImageHttp.layer),
        Layer.provide(VaultsHttp.layer.pipe(Layer.provide(MasterKeyBackup.layer))),
        Layer.provide(GrantsHttp.layer),
        Layer.provide(speechHttpApiLayer),
        Layer.provide(ServerHttp.layerServerEnvironmentHttpApi),
        Layer.provide(WebhookRoute.layer),
        Layer.provide(AuthHttp.layerAuthenticatedAuth),
        Layer.provide(ServerHttp.layerApiBodyLimit),
      ),
    ServerHttp.layerOtlpTracesProxyRoute,
    // Where Keycloak sends the browser back (Keycloak sign-in, ticket 02), and where it posts
    // its back-channel logout tokens (ticket 07).
    KeycloakSignInHttp.layerCallbackRoute,
    KeycloakSignInHttp.layerBackchannelLogoutRoute,
    ServerHttp.layerDesktopReadinessProofRoute,
    ServerHttp.layerAssetRoute,
    ServerHttp.layerAttachmentUploadRoute,
    GuestHttp.layer,
    DeviceHubProxy.layer,
    ServerBrowserStream.routeLayer,
    HubPreviewRoute.routeLayer,
    PreviewTunnel.routeLayer,
    ServerHttp.layerStaticAndDevRoute,
    // The issuer's public documents (Vaults ticket 07), the static handler's while unused.
    ServerHttp.layerIdentityRoutes,
    Ws.layer,
    EnvironmentConnectRoute.layer,
    EnvironmentGitRoute.layer,
    // `/api/ai/*`: gateway keys only, AllowedAiAccounts on every request (spec 4 ticket 04).
    AiGatewayRoute.layer,
    speechStreamRouteLayer,
    SpeechSynthesisStreams.speechSynthesisAudioRouteLayer,
  ),
  McpGatewayHttp.layer.pipe(
    Layer.provide(
      Layer.mergeAll(
        ProjectionStoreV2.layer,
        McpSignInNotices.layer.pipe(
          Layer.provide(
            Layer.mergeAll(ProjectionStoreV2.layer, RuntimeLayer.layerEventSink, IdAllocator.layer),
          ),
        ),
      ),
    ),
  ),
  McpHttpServer.layer.pipe(
    // The same executor-backed registry the orchestration uses, by layer memoization.
    Layer.provide(RuntimeLayer.layerProviderAdaptersProvided),
    Layer.provide(McpOAuth.layerMcpClientAuthenticator),
    // Issue #35: outside clients' commands, stopped when their session is revoked.
    Layer.provide(McpCommandRuns.layer),
    Layer.provide(ProjectionStoreV2.layer),
  ),
  // Shares the WebSocket's ProviderMaintenanceRunner, so its updates queue behind manual ones.
  ProviderAutoUpdate.layer,
).pipe(
  Layer.provide(
    PullRequestReviewGuideService.layer.pipe(Layer.provide(PullRequestReviewGuides.layer)),
  ),
  // Share the service so HTTP/WS clients single-flight reads and invalidate each other's cached patches.
  Layer.provide(layerPullRequestService),
  Layer.provide(layerThreadIssueService),
  Layer.provide(layerIssueService),
  // The same activity instance RunExecutionService reports to, by layer memoization.
  Layer.provide(
    ServerBrowser.layer.pipe(
      Layer.provide(
        Layer.mergeAll(
          DesktopBrowserChannel.layer,
          PreviewAgentActivity.layer,
          // Whose each tab's profile is: the one rule for every door to the server browser.
          PreviewProfiles.layer,
        ),
      ),
    ),
  ),
  Layer.provide(PreviewBrowser.layer),
  // Grouped because `.pipe` is only typed up to 20 steps.
  Layer.provide(
    SpeechSynthesisStreams.layer.pipe(
      Layer.provideMerge(
        Layer.mergeAll(
          SpeechService.layer.pipe(
            Layer.provide(layerServerSettings),
            Layer.provide(SpeechCleanupTagger.layer),
          ),
          SpeechAligner.layer.pipe(Layer.provideMerge(LocalSpeechSynthesis.layer)),
          MathSpeech.layer,
        ).pipe(Layer.provide(SpeechModelStore.layer)),
      ),
    ),
  ),
  Layer.provide(
    OpenRouterSignIn.layer.pipe(
      Layer.provideMerge(CloudSpeech.layer.pipe(Layer.provide(SecretResolver.layer))),
    ),
  ),
  Layer.provide(layerServerSettings),
  Layer.provide(PreviewAutomationBroker.layer),
  Layer.provide(layerHubMachineSnapshot),
  Layer.provide(ProviderMaintenanceRunner.layer),
  Layer.provide(layerCommandReadiness),
  Layer.provide(ServerHttp.layerBrowserApiCors),
  Layer.provide(ServerHttp.layerHttpCompression),
  // Inside client admission (the forwarded Host it resolves), outside every other middleware and
  // route: a request to a preview origin never reaches the Hub (CORS, sign-in, API, files).
  Layer.provide(HubPreviewRoute.previewOriginLayer),
  Layer.provide(ServerHttp.layerClientConnection),
);

const layerMakeServer = Layer.unwrap(
  Effect.gen(function* () {
    const config = yield* ServerConfig.ServerConfig;
    // Before anything opens the database: one server per T3 home.
    const ownership = yield* ServerOwnership.acquireServerOwnership(config.serverRuntimeStatePath);
    const activation = yield* Deferred.make<void>();
    const awaitActivation = Deferred.await(activation);
    const layerActivation = Layer.succeed(ServerActivation.ServerActivation, awaitActivation);
    const runtimeStateParked = yield* Deferred.make<void>();
    const tailscaleParked = yield* Deferred.make<void>();
    const tailscaleServePublished = yield* Deferred.make<boolean>();
    const routesReady = yield* Deferred.make<void>();
    const layerLauncher = ServiceLauncherClient.layer;

    // fixPath rewrites PATH, so pin the launcher the shell chose before it does.
    const invokedAs = (yield* resolveLauncherPath) ?? (yield* HostProcess.InvokedAs);
    // Before fixPath: its login shell probe inherits PATH.
    yield* pointServicePathAtRuntime(config.baseDir, packageJson.version);
    yield* fixPath({ shellEnvironmentPrepared: config.shellEnvironmentPrepared });
    // Whether this machine runs agents in process: a Hub only in development, a joined machine always.
    const hubRunsAgents = yield* SandboxRuntimeFromConfig.hubRunsAgentsFromConfig;

    const layerHttpListening = Layer.effectDiscard(
      Effect.gen(function* () {
        yield* HttpServer.HttpServer;
        const startup = yield* ServerRuntimeStartup.ServerRuntimeStartup;
        yield* startup.markHttpListening;
      }),
    );
    const layerDesktopReadySignal = Layer.effectDiscard(
      Effect.gen(function* () {
        const startup = yield* ServerRuntimeStartup.ServerRuntimeStartup;
        const receiver = yield* DesktopTelemetryReceiver.DesktopTelemetryReceiver;
        yield* startup.awaitCommandReady.pipe(
          Effect.andThen(receiver.announceServerReady),
          Effect.ignore,
          Effect.forkScoped,
        );
      }),
    );
    const layerRuntimeState = Layer.effectDiscard(
      Effect.gen(function* () {
        yield* Deferred.succeed(runtimeStateParked, undefined).pipe(Effect.orDie);
        yield* awaitActivation;
        const server = yield* HttpServer.HttpServer;
        const address = server.address;
        if (typeof address === "string" || !("port" in address)) {
          return;
        }

        const launcher = yield* ServiceLauncherClient.ServiceLauncherClient;
        yield* pruneRuntimesOnStart({ baseDir: config.baseDir, managed: launcher.managed }).pipe(
          Effect.ignore,
          Effect.forkScoped,
        );
        const state = yield* makePersistedServerRuntimeState({
          config,
          port: address.port,
          serviceManaged: launcher.managed,
          managedPolicy: yield* ManagedPolicy.loadedPolicy(yield* ManagedPolicy.ManagedPolicy),
        });
        yield* ownership
          .publish(state)
          .pipe(
            Effect.catchCause((cause) =>
              Effect.logWarning("Failed to persist server runtime state", { cause }),
            ),
          );
      }),
    );
    const layerTailscaleServe = config.tailscaleServeEnabled
      ? Layer.effectDiscard(
          Effect.gen(function* () {
            yield* Deferred.succeed(tailscaleParked, undefined).pipe(Effect.orDie);
            yield* awaitActivation;
            yield* Effect.gen(function* () {
              const server = yield* HttpServer.HttpServer;
              const address = server.address;
              if (typeof address === "string" || !("port" in address)) {
                return false;
              }
              return yield* manageTailscaleServe({
                localPort: address.port,
                servePort: config.tailscaleServePort,
                localHost: loopbackUrlHostForAddress(address),
              });
            }).pipe(
              Effect.onExit((exit) =>
                Deferred.succeed(tailscaleServePublished, Exit.isSuccess(exit) && exit.value),
              ),
            );
          }),
        ).pipe(Layer.provide(NetService.layer))
      : Layer.empty;
    const layerRuntimeServices = ServerRuntimeStartup.layerWithOptions({
      activate: Deferred.succeed(activation, undefined).pipe(Effect.asVoid),
      abort: (error) => Deferred.die(activation, error).pipe(Effect.asVoid),
      awaitTailscaleServePublished: Deferred.await(tailscaleServePublished),
      awaitAuxiliaryParked: Effect.all(
        [
          Deferred.await(runtimeStateParked),
          Deferred.await(routesReady),
          ...(config.tailscaleServeEnabled ? [Deferred.await(tailscaleParked)] : []),
        ],
        { concurrency: "unbounded" },
      ).pipe(Effect.asVoid),
    }).pipe(Layer.provideMerge(layerRuntimeDependencies), Layer.provide(layerLauncher));

    const layerHubRoutes = layerMakeRoutes.pipe(Layer.provide(layerLauncher));
    // Joined mode serves fewer routes over services the runtime below also provides (its agent
    // uses the executor registry and MCP sessions the Hub's routes reach only internally), so the
    // two branches cannot unify; nothing reads the routes layer's own outputs.
    const layerModeRoutes =
      config.joinedHub === undefined
        ? layerHubRoutes
        : (layerJoinedRoutes(config.joinedHub) as unknown as typeof layerHubRoutes);
    const layerRoutes = HttpRouter.serve(layerModeRoutes, {
      disableLogger: !config.logWebSocketEvents,
      routerConfig: HTTP_ROUTER_CONFIG,
    }).pipe(
      withUntracedRequests,
      withRootRequestSpans,
      Layer.tap(() => Deferred.succeed(routesReady, undefined).pipe(Effect.orDie)),
    );
    const layerServerApplication = Layer.mergeAll(
      // Discard unused forks before runtime shutdown closes the provider connections.
      layerBackgroundCompactionWorker,
      layerRoutes,
      layerHttpListening,
      layerDesktopReadySignal,
      layerRuntimeState.pipe(Layer.provide(layerLauncher)),
      HeapSnapshot.layer,
      // Workload identity files refreshed where they are held (Vaults ticket 07).
      IdentityRefresher.layer,
    );

    // Two pipes because `.pipe` is only typed up to 20 steps.
    const layerServerWithRuntime = layerServerApplication.pipe(
      Layer.provideMerge(layerRuntimeServices),
      // Serve and session recovery can shut down together while the HTTP listener still owns its port.
      Layer.merge(layerTailscaleServe),
      // One gateway for the sessions that route through it and the /mcp/up route that serves them.
      Layer.provideMerge(
        McpGateway.layer.pipe(
          Layer.provideMerge(McpClientOAuth.layer.pipe(Layer.provide(ServerSecretStore.layer))),
        ),
      ),
      Layer.provideMerge(AgentMcpServers.layer.pipe(Layer.provide(layerServerSettings))),
      Layer.provideMerge(McpServerIcons.layer),
      Layer.provideMerge(McpSessionRegistry.layer.pipe(Layer.provide(layerServerEnvironment))),
    );
    return layerServerWithRuntime.pipe(
      Layer.provide(layerActivation),
      Layer.provideMerge(layerHttpServer),
      // One cell: EnvironmentAuth turns it on, the listener above reads it per connection.
      Layer.provideMerge(OwnerPresence.layer),
      // One per server: the Project service moves a Project, the orchestration stops its Threads.
      Layer.provideMerge(ProjectMoveHooks.layer),
      // Guest and MCP thread links get their address from T3CODE_PUBLIC_URL.
      Layer.provideMerge(PublicHubUrl.layer),
      Layer.provide(DatabaseMigrationProgress.layer),
      Layer.provide(layerApplicationObservability),
      Layer.provideMerge(FetchHttpClient.layer),
      Layer.provide(VcsProcess.layer),
      // Contract 14: this machine's Secret files in memory, and where each machine writes its own.
      Layer.provideMerge(MachineSecretFiles.layer),
      Layer.provideMerge(ThreadSecretFiles.layer),
      Layer.provideMerge(AgentScopeLive.layer),
      Layer.provideMerge(layerPlatformServices),
      // Read by the Hub machine's executor, text generation, placement and workspace calls.
      Layer.provideMerge(Layer.succeed(HubRunsAgents.HubRunsAgents, hubRunsAgents)),
      Layer.provideMerge(FeatureFlags.layer),
      Layer.provide(Layer.succeed(HostProcess.InvokedAs, invokedAs)),
    );
  }),
).pipe(Layer.provide(ProcessRunner.layer));

export const runServer = Layer.launch(
  // For the layers above whose spawner requirement is not met by one of them.
  layerMakeServer.pipe(
    Layer.provide(ProcessLauncher.layerServer.pipe(Layer.provide(layerSpawner))),
  ),
);
