import {
  AgentToolsListError,
  AiAccountChoiceError,
  AiAccountError,
  GitCommandError,
  MakitaError,
  OrchestrationDispatchCommandError,
  SharedFilesError,
  ProjectMemoryError,
  type ThreadSetAiAccountInput,
  type UserId,
  authScopeResponse,
} from "@t3tools/contracts";
// oxlint-disable-next-line effecttsgo/node-builtin-import -- A synchronous digest inside the pure provider mapping.
import * as NodeCrypto from "node:crypto";
import * as FeatureFlags from "@t3tools/shared/FeatureFlags";
import * as HostProcess from "@t3tools/shared/HostProcess";
import * as HttpObservability from "@t3tools/shared/httpObservability";
import {
  KEYBINDINGS_DEFAULTS_DIGEST,
  extractKeybindingOverrides,
} from "@t3tools/shared/keybindings";
import * as Context from "effect/Context";
import * as NodeHttpServerRequest from "@effect/platform-node/NodeHttpServerRequest";
import * as SecureRandom from "effect/crypto/SecureRandom";
import * as AgentMcpServers from "./mcp/AgentMcpServers.ts";
import {
  threadGetsConfiguredServers,
  withoutConfiguredMcpServers,
} from "./mcp/configuredServerAccess.ts";
import { listAgentTools } from "./mcp/resolveAgentTools.ts";
import * as Orchestrator from "./orchestration-v2/Orchestrator.ts";
import { CanRememberProjectApproval } from "./orchestration-v2/CommandPolicy.ts";

import * as DateTime from "effect/DateTime";
import * as Duration from "effect/Duration";
import * as Base64 from "effect/encoding/Base64";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import * as Queue from "effect/Queue";
import * as Ref from "effect/Ref";
import * as Schema from "effect/Schema";
import type * as Scope from "effect/Scope";
import * as Stream from "effect/Stream";
import { rpcInitialItems } from "./rpcInitialItems.ts";
import { subscribeChatGptHandoff } from "./provider/CodexChatGptHandoff.ts";
import {
  AcpRegistryOperationError,
  CommandId,
  AuthAccessStreamError,
  type AuthAccessStreamEvent,
  AuthFilesystemWriteScope,
  AuthOrchestrationOperateScope,
  ProjectReadFileError,
  AuthTerminalOperateScope,
  AuthProvidersManageScope,
  AuthSettingsWriteScope,
  type AuthEnvironmentScope,
  ProviderDriverKind,
  type RpcScopeAuthorization,
  type ScheduledTaskListResult,
  WorkflowRequestError,
  AuthSessionId,
  type AgentSessionScanResult,
  type DiscoveredLocalServer,
  DeviceNotFoundError,
  type DeviceServiceState,
  type DiscoveredLocalServerList,
  ClientSurface,
  type ExecutionEnvironmentCapabilities,
  type ProjectCloneSnapshot,
  PreviewStopLocalServerError,
  SpaceActionDeniedError,
  type GitActionProgressEvent,
  type GitManagerServiceError,
  type GitRunStackedActionInput,
  type GitRunStackedActionResult,
  type HostPressure,
  type MessageId,
  type AcpRegistryDisableProviderInput,
  type AcpRegistryListProvidersInput,
  type AcpRegistrySetProviderInput,
  OrchestrationGetFullThreadDiffError,
  OrchestrationSearchThreadsError,
  OrchestrationV2SearchThreadError,
  type OrchestrationV2SearchThreadInput,
  type OrchestrationV2ThreadProjection,
  type OrchestrationV2GetArchivedShellSnapshotInput,
  OrchestrationGetTurnDiffError,
  ORCHESTRATION_V2_WS_METHODS,
  ORCHESTRATION_PROTOCOL_QUERY_PARAM,
  CLIENT_CAPABILITIES_QUERY_PARAM,
  HTTP_USAGE_LIMIT_SOURCES_CAPABILITY,
  SETTINGS_SECRET_REFERENCES_CAPABILITY,
  ORCHESTRATION_PROTOCOL_VERSION,
  PROVIDER_SEND_TURN_MAX_DIRECT_FILE_BYTES,
  OrchestrationV2DispatchCommandError,
  OrchestrationV2GetShellSnapshotError,
  OrchestrationV2CommandOutputError,
  OrchestrationV2GetThreadProjectionError,
  OrchestrationV2ThreadLaunchError,
  type ProjectMutation,
  ProjectMutationError,
  ProviderUploadFeedbackError,
  ProviderSetupError,
  type CompactServerConfig,
  type ResolvedKeybindingsConfig,
  SERVER_SETTINGS_DEFAULTS_DIGEST,
  type ServerConfigStreamEvent,
  type ServerDirectEndpoint,
  type ServerLifecycleStreamEvent,
  type IssueListInput,
  type ProjectId,
  type ServerProvider,
  type ServerSettings as ContractServerSettings,
  compactProviderModelCapabilities,
  diffServerSettingsWire,
  encodeSparseServerSettings,
  serverProviderCheckStamps,
  serverProviderDeltas,
  type UsageLimitSourceSnapshot,
  usageLimitSourceCheckStamps,
  AssetWorkspaceContextNotFoundError,
  AssetWorkspaceContextResolutionError,
  SOURCE_CONTROL_MEDIA_ASSET,
  ChatAttachmentId,
  PersistChatAttachmentsError,
  RpcClientId,
  EnvironmentAuthenticatedPrincipal,
  EnvironmentAuthorizationError,
  SecretRequestError,
  ThreadId,
  type TerminalMetadataStreamEvent,
  type PullRequestRef,
  PreviewEnvironmentUnavailableError,
  WS_METHODS,
  WsRpcGroup,
} from "@t3tools/contracts";
import {
  HttpRouter,
  HttpServerRequest,
  HttpServerRespondable,
  HttpServerResponse,
} from "effect/http";
import { RpcGroup, RpcSerialization, RpcServer } from "effect/rpc";

import * as CheckpointDiffQuery from "./checkpointing/CheckpointDiffQuery.ts";
import * as CheckpointStore from "./checkpointing/CheckpointStore.ts";
import * as NativeChildWorkQuery from "./orchestration-v2/NativeChildWorkQuery.ts";
import * as ServerConfig from "./config.ts";
import * as EnvironmentTheme from "./environmentTheme.ts";
import * as HomeWidgets from "./homeWidgets.ts";
import * as Keybindings from "./keybindings.ts";
import * as ExternalLauncher from "./process/externalLauncher.ts";
import * as ThreadManagementService from "./orchestration-v2/ThreadManagementService.ts";
import * as ThreadViewers from "./orchestration-v2/ThreadViewers.ts";
import * as CommandOutputHub from "./orchestration-v2/CommandOutputHub.ts";
import * as McpAppRequests from "./mcpApps/McpAppRequests.ts";
import * as McpSignIn from "./mcpApps/McpSignIn.ts";
import * as ProviderSessionManager from "./orchestration-v2/ProviderSessionManager.ts";
import * as ThreadLaunchService from "./orchestration-v2/ThreadLaunchService.ts";
import * as ThreadMessageIntake from "./orchestration-v2/ThreadMessageIntake.ts";
import * as DocumentText from "./provider/DocumentText.ts";
import * as ScheduledTasks from "./scheduledTasks/ScheduledTaskService.ts";
import * as Workflows from "./workflows/Workflows.ts";
import * as WorkflowRuntime from "./workflows/WorkflowRuntime.ts";
import * as SecretRequests from "./secrets/SecretRequests.ts";
import * as Vaults from "./vaults/Vaults.ts";
import * as SecretProviderScopes from "./vaults/SecretProviderScopes.ts";
import * as McpRegistry from "./spaceTools/McpRegistry.ts";
import * as SpaceTools from "./spaceTools/SpaceTools.ts";
import * as Grants from "./grants/Grants.ts";
import * as EffectiveVaults from "./vaults/EffectiveVaults.ts";
import * as FeedbackStore from "./feedback/FeedbackStore.ts";
import * as GuestShareService from "./guest/GuestShareService.ts";
import {
  loadOlderSettledThreadsPage,
  loadShellSnapshotParts,
} from "./orchestration-v2/ShellStream.ts";
import { ProjectionStoreThreadNotFoundError } from "./orchestration-v2/ProjectionStore.ts";
import {
  buildBoundedThreadProjection,
  THREAD_HISTORY_SNAPSHOT_ROW_LIMIT,
} from "./orchestration-v2/threadHistoryPaging.ts";
import {
  omitProjectionCheckpointFilesForWire,
  projectThreadProjectionForWire,
} from "./orchestration-v2/WireProjection.ts";
import * as ProjectStore from "./orchestration-v2/ProjectStore.ts";
import * as ThreadSearch from "./orchestration-v2/ThreadSearch.ts";
import * as OrchestrationEventStore from "./persistence/OrchestrationEventStore.ts";
import { userFacingDispatchErrorMessage } from "./orchestration-v2/UserFacingErrors.ts";
import * as ProviderRegistry from "./provider/ProviderRegistry.ts";
import * as SecretCheck from "./secrets/SecretCheck.ts";
import * as AcpRegistrySessions from "./provider/AcpRegistrySessions.ts";
import * as ProviderInstanceRegistry from "./provider/ProviderInstanceRegistry.ts";
import * as AcpRegistrySupport from "@t3tools/provider-acp-registry/server/AcpRegistrySupport";
import * as AcpRegistryRuntimeCoordinator from "@t3tools/provider-acp-registry/server/AcpRegistryRuntimeCoordinator";
import * as ProviderMaintenanceRunner from "./provider/providerMaintenanceRunner.ts";
import * as ProviderAuthService from "./provider/ProviderAuthService.ts";
import * as ProviderInstallation from "./provider/providerInstallation.ts";
import * as ServerLifecycleEvents from "./serverLifecycleEvents.ts";
import * as ServerRuntimeStartup from "./serverRuntimeStartup.ts";
import * as McpProviderSessions from "@t3tools/provider-core/server/McpProviderSessions";
import * as SecretResolver from "@t3tools/secret-provider-core/server/SecretResolver";
import * as ManagedProviders from "./policy/managedProviders.ts";
import * as ServerSettings from "./serverSettings.ts";
import { invalidateSettingsSecrets } from "./sourceControl/sourceControlHostSecrets.ts";
import * as DatabaseStorage from "./persistence/DatabaseStorage.ts";
import * as StorageCleanup from "./storageCleanup.ts";
import * as PreviewProfiles from "./preview/PreviewProfiles.ts";
import { withSocketHeartbeat } from "./socketHeartbeat.ts";
import * as ServerBrowser from "./preview/ServerBrowser.ts";
import * as HubPreviews from "./preview/HubPreviews.ts";
import * as DeviceService from "./device/DeviceService.ts";
import { remoteSshDeviceHosts } from "./device/localSshDeviceHost.ts";
import { issueAssetUrl } from "./assets/AssetAccess.ts";
import { issueThreadAssetUrl, issueWorkspaceDownloadUrl } from "./assets/ThreadAssets.ts";
import {
  attachmentRelativePath,
  chatAttachmentStableKey,
  createDeterministicAttachmentId,
} from "./attachmentStore.ts";
import { parseBase64DataUrl } from "./imageMime.ts";
import {
  deletePendingAttachment,
  forgetPendingUploader,
  issueAttachmentUploadUrl,
  pendingUploaderOf,
  rememberPendingUploader,
} from "./assets/AttachmentUpload.ts";
import * as EnvironmentExecutor from "./environment/EnvironmentExecutor.ts";
import * as ScheduledTaskVisibility from "./scheduledTasks/visibleScheduledTasks.ts";
import { climbsOrHome } from "./spaces/directoryRoots.ts";
import { withOutputWindow } from "./terminal/OutputProtocol.ts";
import * as WorkspaceFolders from "./workspace/WorkspaceFolders.ts";
import * as LayoutCommandApprovalWrites from "./workspace/LayoutCommandApprovalWrites.ts";
import * as TaskFolders from "./workspace/TaskFolders.ts";
import * as VcsStatusBroadcaster from "./vcs/VcsStatusBroadcaster.ts";
import * as VcsProvisioningService from "./vcs/VcsProvisioningService.ts";
import * as GitWorkflowService from "./git/GitWorkflowService.ts";
import { assertCheckoutIdle } from "./git/sharedCheckoutGuard.ts";
import { refreshPushedPullRequests } from "./git/refreshPushedPullRequests.ts";
import { linkCreatedPullRequest } from "./git/linkCreatedPullRequest.ts";
import * as ReviewService from "./review/ReviewService.ts";
import * as ProjectEnrichmentService from "./project/ProjectEnrichmentService.ts";
import * as ProjectService from "./project/ProjectService.ts";
import { threadWorkspaceRoot } from "./project/threadWorkspaceRoot.ts";
import * as ManagedProjectFolders from "./project/ManagedProjectFolders.ts";
import * as CloneDestination from "./project/cloneDestination.ts";
import * as CloneIntoSpace from "./project/cloneIntoSpace.ts";
import { projectCloneHooks } from "./project/projectCloneHooks.ts";
import * as DeviceAccess from "./device/deviceAccess.ts";
import * as ThreadWorkspaceService from "./project/ThreadWorkspaceService.ts";
import * as SharedFiles from "./checkpointing/SharedFiles.ts";
import * as ProjectMemory from "./project/ProjectMemory.ts";
import { mutateProjectWithClone } from "./project/ProjectMutation.ts";
import * as ProjectCloneTracker from "./project/ProjectCloneTracker.ts";
import * as RepositoryIdentityResolver from "./project/RepositoryIdentityResolver.ts";
import * as WorktreeSetupTracker from "./project/WorktreeSetupTracker.ts";
import * as ServerEnvironment from "./environment/ServerEnvironment.ts";
import * as DirectEndpoints from "./environment/DirectEndpoints.ts";
import * as RemoteOpenTargets from "./environment/RemoteOpenTargets.ts";
import * as ThreadWorkspace from "./environment/ThreadWorkspace.ts";
import * as DefectReporter from "./observability/DefectReporter.ts";
import * as EventLoopMonitor from "./observability/EventLoopMonitor.ts";
import * as BackgroundPolicy from "./background/BackgroundPolicy.ts";
import * as EnvironmentAuth from "./auth/EnvironmentAuth.ts";
import { requiredScopeForDeviceList, rpcAuthorizationError } from "./auth/RpcAuthorization.ts";
import * as RpcAuthorization from "./auth/RpcAuthorization.ts";
import { type AccessLost, untilAccessLost } from "./auth/RpcSpaceAccess.ts";
import * as CurrentPrincipal from "./auth/CurrentPrincipal.ts";
import * as SpaceDirectory from "./spaces/SpaceDirectory.ts";
import * as EnvironmentRegistry from "./environments/EnvironmentRegistry.ts";
import * as SpaceVisibility from "./spaces/SpaceVisibility.ts";
import { localWorkspaceTargets } from "./workspace/localWorkspaceTargets.ts";
import * as RpcInstrumentation from "./observability/RpcInstrumentation.ts";
import * as ProcessDiagnostics from "./diagnostics/ProcessDiagnostics.ts";
import * as ProcessResourceMonitor from "./diagnostics/ProcessResourceMonitor.ts";
import * as ResourceTelemetry from "./resourceTelemetry/ResourceTelemetry.ts";
import * as HostResources from "./resourceTelemetry/HostResources.ts";
import * as UsageService from "./usage/UsageService.ts";
import * as TraceDiagnostics from "./diagnostics/TraceDiagnostics.ts";
import * as TriageService from "./triage/TriageService.ts";
import * as PullRequestService from "./pullRequest/PullRequestService.ts";
import * as IssueService from "./issue/IssueService.ts";
import * as ThreadIssueService from "./orchestration-v2/ThreadIssueService.ts";
import * as IssueTrackerConnections from "./issue/IssueTrackerConnections.ts";
import * as PullRequestReviewGuideService from "./pullRequest/PullRequestReviewGuideService.ts";
import { listLinkedPullRequestThreads } from "./pullRequest/linkedThreads.ts";
import { pullRequestSyncKey } from "./pullRequest/pullRequestSyncKey.ts";
import * as SqlClient from "effect/sql/SqlClient";
import * as HealthEvents from "./observability/HealthEvents.ts";
import * as PullRequestSyncReactor from "./orchestration-v2/PullRequestSyncReactor.ts";
import * as SourceControlDiscovery from "./sourceControl/SourceControlDiscovery.ts";
import * as OtlpEndpointCheck from "./observability/OtlpEndpointCheck.ts";
import * as TextGenerators from "./textGeneration/TextGenerators.ts";
import * as SourceControlRepositoryService from "./sourceControl/SourceControlRepositoryService.ts";
import * as SourceControlSignIn from "./sourceControl/SourceControlSignIn.ts";
import * as AiAccountChoice from "./ai/AiAccountChoice.ts";
import * as AiAccounts from "./ai/AiAccounts.ts";
import * as AiGateway from "./ai/AiGateway.ts";
import * as AiUsage from "./ai/AiUsage.ts";
import { withHubAiAccountLimits } from "./usage/hubAiAccountLimits.ts";
import { withHubGatewayUsage } from "./usage/hubGatewayUsage.ts";
import * as AccessKeys from "./ai/AccessKeys.ts";
import * as MakitaAccount from "./makita/MakitaAccount.ts";
import * as GitHubIdentities from "./makita/GitHubIdentities.ts";
import * as MakitaActivity from "./makita/MakitaActivity.ts";
import * as MakitaConfigs from "./makita/MakitaConfigs.ts";
import * as MakitaTasks from "./makita/MakitaTasks.ts";
import * as MakitaRepoAdd from "./makita/MakitaRepoAdd.ts";
import * as MakitaPermissions from "./makita/MakitaPermissions.ts";
import * as AiGatewayKeys from "./ai/AiGatewayKeys.ts";
import * as SourceControlBuiltInDrivers from "./sourceControl/builtInDrivers.ts";
import * as SourceControlProviderRegistry from "./sourceControl/SourceControlProviderRegistry.ts";
import * as GitVcsDriver from "./vcs/GitVcsDriver.ts";
import * as VcsDriverRegistry from "./vcs/VcsDriverRegistry.ts";
import * as VcsProjectConfig from "./vcs/VcsProjectConfig.ts";
import * as PairingGrantStore from "./auth/PairingGrantStore.ts";
import * as SessionStore from "./auth/SessionStore.ts";
import { failEnvironmentAuthInvalid, failEnvironmentInternal } from "./auth/http.ts";
import { isDirectRouteRequest, isTailscalePeerRequest } from "./auth/utils.ts";
import * as SourceControlRateLimit from "@t3tools/source-control-core/server/SourceControlRateLimit";
import {
  parseSocketAckWindow,
  SOCKET_ACK_WINDOW_QUERY_PARAM,
  SOCKET_FRAME_PARTS_QUERY_PARAM,
  splitLargeSocketFrames,
} from "@t3tools/shared/socketFrameParts";
import {
  sameUsageLimitCommandCoverage,
  withUsageLimitsCommands,
} from "@t3tools/shared/usageLimits";
import * as AgentSessionScanner from "./project/AgentSessionScanner.ts";
import * as AgentSessionImporter from "./project/AgentSessionImporter.ts";
import * as UsageLimitSources from "./usage/UsageLimitSources.ts";
import { requestUrl } from "./requestUrl.ts";

import {
  resolveEditorConfig,
  resolveOpenDiscoveryForConfig,
  withLateConfigDiscovery,
} from "./wsConfigDiscovery.ts";
import {
  enrichProjectShells,
  subscribeOrchestrationV2Shell,
  subscribeOrchestrationV2Thread,
  withoutResumeCursor,
} from "./wsOrchestrationSubscriptions.ts";

const isProviderUploadFeedbackError = Schema.is(ProviderUploadFeedbackError);
const isAiAccountChoiceError = Schema.is(AiAccountChoiceError);
const isOrchestratorThreadAlreadyExistsError = Schema.is(
  Orchestrator.OrchestratorThreadAlreadyExistsError,
);

// A failed scan leaves no cwd snapshot, so a client without the machine catalog gets it
// as a pending snapshot, which it shows while it retries the scan.
function workspaceSnapshotOrCatalog(
  provider: ServerProvider,
  cwd: string,
  catalogOnDemand: boolean,
) {
  const snapshots = (provider.workspaceSnapshots ?? []).filter((snapshot) => snapshot.cwd === cwd);
  if (snapshots.length > 0 || !catalogOnDemand) return snapshots;
  return [
    {
      cwd,
      checkedAt: provider.checkedAt,
      slashCommands: provider.slashCommands,
      slashCommandsPending: true,
      skills: provider.skills,
    },
  ];
}

// What an on-demand catalog client keeps of the machine catalog: full entries come from the
// cwd snapshot it fetches, and skill names and labels keep skill links working without one.
function machineCatalogNames(provider: Pick<ServerProvider, "slashCommands" | "skills">) {
  return {
    slashCommands: provider.slashCommands.map(({ name }) => ({ name })),
    skills: provider.skills.map(({ description: _d, shortDescription: _s, ...skill }) => skill),
  };
}

// Stable across restarts, so a client's cached lists stay current until the catalog changes.
// It covers the full entries: a changed description or input hint must reach the client too.
const machineCatalogDigests = new WeakMap<
  ServerProvider["slashCommands"],
  WeakMap<ServerProvider["skills"], string>
>();
function machineCatalogDigest({
  slashCommands,
  skills,
}: Pick<ServerProvider, "slashCommands" | "skills">) {
  let bySkills = machineCatalogDigests.get(slashCommands);
  if (bySkills === undefined) {
    bySkills = new WeakMap();
    machineCatalogDigests.set(slashCommands, bySkills);
  }
  const cached = bySkills.get(skills);
  if (cached !== undefined) return cached;
  const digest = NodeCrypto.createHash("sha256")
    .update(JSON.stringify([slashCommands, skills]))
    .digest("hex")
    .slice(0, 16);
  bySkills.set(skills, digest);
  return digest;
}

// Names, or the digest that stands for them, still change the config when the machine catalog
// does, so the client refetches its cwd snapshot.
function withoutWorkspaceSnapshots(
  providers: ReadonlyArray<ServerProvider>,
  catalogsPerCwd: ReadonlySet<string> = new Set(),
  catalogDigests = false,
): ServerProvider[] {
  return providers.map(({ workspaceSnapshots: _workspaceSnapshots, ...provider }) => {
    if (!catalogsPerCwd.has(provider.instanceId)) return provider;
    return catalogDigests
      ? {
          ...provider,
          // Kept so clients can offer compaction before they load the catalog.
          slashCommands: provider.slashCommands
            .filter(({ name }) => name === "compact")
            .map(({ name }) => ({ name })),
          skills: [],
          catalogDigest: machineCatalogDigest(provider),
        }
      : { ...provider, ...machineCatalogNames(provider) };
  });
}

// A probe that finds nothing new still restamps `checkedAt`. Clients that opt into deltas without
// `checkStampDeltas` get that stamp only once the one they hold is this old, so a quiet provider
// costs a push per interval instead of one per probe.
const CHECKED_AT_ONLY_REFRESH_MS = 5 * 60_000;

const onlyCheckedAtChanged = (
  held: ReadonlyArray<ServerProvider>,
  next: ReadonlyArray<ServerProvider>,
) =>
  held.length === next.length &&
  next.every((provider, index) => {
    const base = held[index];
    if (base === undefined || base.instanceId !== provider.instanceId) return false;
    const elapsed = Date.parse(provider.checkedAt) - Date.parse(base.checkedAt);
    if (!(elapsed >= 0 && elapsed < CHECKED_AT_ONLY_REFRESH_MS)) {
      return false;
    }
    return (
      JSON.stringify({ ...base, checkedAt: "" }) === JSON.stringify({ ...provider, checkedAt: "" })
    );
  });

// Deltas are taken from the state this client last received, which a late snapshot replaces for providers.
const withConfigDeltas = (
  sentProviders: ReadonlyArray<ServerProvider>,
  options: {
    readonly providerStatusDeltas: boolean;
    readonly checkStampDeltas: boolean;
  },
) =>
  Stream.mapAccum(
    () => ({
      providers: sentProviders,
      usageLimitSources: undefined as ReadonlyArray<UsageLimitSourceSnapshot> | undefined,
    }),
    (
      state,
      event: ServerConfigStreamEvent,
    ): readonly [
      {
        readonly providers: ReadonlyArray<ServerProvider>;
        readonly usageLimitSources: ReadonlyArray<UsageLimitSourceSnapshot> | undefined;
      },
      ReadonlyArray<ServerConfigStreamEvent>,
    ] => {
      switch (event.type) {
        case "snapshot":
          return [{ ...state, providers: event.config.providers }, [event]];
        case "providerStatuses": {
          const { providers } = event.payload;
          if (
            options.checkStampDeltas &&
            sameProvidersIgnoringCheckedAt(state.providers, providers)
          ) {
            const stamps = serverProviderCheckStamps(state.providers, providers);
            return [
              { ...state, providers },
              stamps.length === 0
                ? []
                : [{ version: 1, type: "checkStampsUpdated", payload: { providers: stamps } }],
            ];
          }
          if (options.providerStatusDeltas) {
            if (!options.checkStampDeltas && onlyCheckedAtChanged(state.providers, providers)) {
              return [state, []];
            }
            return [
              { ...state, providers },
              [
                {
                  version: 1,
                  type: "providerStatusDeltas",
                  payload: { providers: serverProviderDeltas(state.providers, providers) },
                },
              ],
            ];
          }
          return [{ ...state, providers }, [event]];
        }
        case "usageLimitSourcesUpdated": {
          const { sources } = event.payload;
          if (
            options.checkStampDeltas &&
            state.usageLimitSources !== undefined &&
            sameUsageLimitSourcesIgnoringCheckedAt(state.usageLimitSources, sources)
          ) {
            const stamps = usageLimitSourceCheckStamps(state.usageLimitSources, sources);
            return [
              { ...state, usageLimitSources: sources },
              stamps.length === 0
                ? []
                : [
                    {
                      version: 1,
                      type: "checkStampsUpdated",
                      payload: { usageLimitSources: stamps },
                    },
                  ],
            ];
          }
          return [{ ...state, usageLimitSources: sources }, [event]];
        }
        default:
          return [state, [event]];
      }
    },
  );

const compactKeybindingsResult = <T extends { readonly keybindings: ResolvedKeybindingsConfig }>(
  result: T,
  input: {
    readonly overridesOnly?: boolean;
    readonly keybindingsDefaultsDigest?: string;
  },
) => {
  if (
    input.overridesOnly !== true ||
    input.keybindingsDefaultsDigest !== KEYBINDINGS_DEFAULTS_DIGEST
  ) {
    return result;
  }
  const extracted = extractKeybindingOverrides(result.keybindings);
  return extracted === result.keybindings
    ? result
    : { ...result, keybindings: extracted, overridesOnly: true as const };
};

// Runs outermost after discovery and provider deltas so internal comparisons stay uncompacted.
const withCompactServerConfigStream = (options: {
  readonly keybindingsOverridesOnly: boolean;
  readonly modelCapabilityProfiles: boolean;
  readonly sparseSettings: boolean;
}) =>
  Stream.mapAccum(
    (): ContractServerSettings | undefined => undefined,
    (
      lastSentSettings,
      event: ServerConfigStreamEvent,
    ): readonly [ContractServerSettings | undefined, ReadonlyArray<ServerConfigStreamEvent>] => {
      switch (event.type) {
        case "snapshot": {
          const nextSettings = event.config.settings;
          const extractedKeybindings = options.keybindingsOverridesOnly
            ? extractKeybindingOverrides(event.config.keybindings)
            : event.config.keybindings;
          const keybindingsCompacted =
            options.keybindingsOverridesOnly && extractedKeybindings !== event.config.keybindings;
          const compactedProviders = options.modelCapabilityProfiles
            ? compactProviderModelCapabilities(event.config.providers)
            : { providers: event.config.providers };
          if (
            !keybindingsCompacted &&
            compactedProviders.modelCapabilityProfiles === undefined &&
            !options.sparseSettings
          ) {
            return [nextSettings, [event]];
          }
          const { settings, ...restConfig } = event.config;
          const compactConfig: CompactServerConfig = {
            ...restConfig,
            keybindings: extractedKeybindings,
            ...(keybindingsCompacted ? { keybindingsOverridesOnly: true as const } : {}),
            providers: compactedProviders.providers,
            ...(options.sparseSettings
              ? { sparseSettings: encodeSparseServerSettings(settings) }
              : { settings }),
            ...(compactedProviders.modelCapabilityProfiles === undefined
              ? {}
              : { modelCapabilityProfiles: compactedProviders.modelCapabilityProfiles }),
          };
          return [nextSettings, [{ version: 1, type: "compactSnapshot", config: compactConfig }]];
        }
        case "keybindingsUpdated": {
          if (!options.keybindingsOverridesOnly) return [lastSentSettings, [event]];
          const extracted = extractKeybindingOverrides(event.payload.keybindings);
          if (extracted === event.payload.keybindings) {
            return [lastSentSettings, [event]];
          }
          return [
            lastSentSettings,
            [
              {
                version: 1,
                type: "keybindingsUpdated",
                payload: {
                  keybindings: extracted,
                  issues: event.payload.issues,
                  overridesOnly: true as const,
                },
              },
            ],
          ];
        }
        case "providerStatuses": {
          if (!options.modelCapabilityProfiles) return [lastSentSettings, [event]];
          const compacted = compactProviderModelCapabilities(event.payload.providers);
          return [
            lastSentSettings,
            [
              compacted.modelCapabilityProfiles === undefined
                ? event
                : {
                    version: 1,
                    type: "providerStatuses",
                    payload: {
                      providers: compacted.providers,
                      modelCapabilityProfiles: compacted.modelCapabilityProfiles,
                    },
                  },
            ],
          ];
        }
        case "providerStatusDeltas": {
          if (!options.modelCapabilityProfiles) return [lastSentSettings, [event]];
          const compacted = compactProviderModelCapabilities(event.payload.providers);
          return [
            lastSentSettings,
            [
              compacted.modelCapabilityProfiles === undefined
                ? event
                : {
                    version: 1,
                    type: "providerStatusDeltas",
                    payload: {
                      providers: compacted.providers,
                      modelCapabilityProfiles: compacted.modelCapabilityProfiles,
                    },
                  },
            ],
          ];
        }
        case "settingsUpdated": {
          const nextSettings = event.payload.settings;
          if (!options.sparseSettings || lastSentSettings === undefined) {
            return [nextSettings, [event]];
          }
          return [
            nextSettings,
            [
              {
                version: 1,
                type: "settingsPatched",
                payload: diffServerSettingsWire(lastSentSettings, nextSettings),
              },
            ],
          ];
        }
        default:
          return [lastSentSettings, [event]];
      }
    },
  );

function sameJsonValue(left: unknown, right: unknown, ignoreCheckedAt = false): boolean {
  if (Object.is(left, right)) return true;
  if (typeof left !== "object" || typeof right !== "object" || left === null || right === null) {
    return false;
  }
  if (Array.isArray(left) || Array.isArray(right)) {
    if (!Array.isArray(left) || !Array.isArray(right) || left.length !== right.length) {
      return false;
    }
    for (let index = 0; index < left.length; index += 1) {
      if (!sameJsonValue(left[index], right[index], ignoreCheckedAt)) return false;
    }
    return true;
  }
  const before = left as Record<string, unknown>;
  const after = right as Record<string, unknown>;
  for (const key of Object.keys(before)) {
    if (ignoreCheckedAt && key === "checkedAt") continue;
    if (
      !sameJsonValue(
        before[key],
        Object.hasOwn(after, key) ? after[key] : undefined,
        ignoreCheckedAt,
      )
    ) {
      return false;
    }
  }
  for (const key of Object.keys(after)) {
    if (ignoreCheckedAt && key === "checkedAt") continue;
    if (!Object.hasOwn(before, key) && after[key] !== undefined) {
      return false;
    }
  }
  return true;
}

function sameUsageLimitSourcesIgnoringCheckedAt(
  previous: ReadonlyArray<UsageLimitSourceSnapshot>,
  next: ReadonlyArray<UsageLimitSourceSnapshot>,
): boolean {
  return sameJsonValue(previous, next, true);
}

const PROVIDER_CHECKED_AT_ONLY_KEYS = new Set(["usageLimits", "versionAdvisory"]);

// Keep workspaceSnapshots[].checkedAt sensitive so legacy non-on-demand clients still observe rescans.
function sameProviderObjectIgnoringCheckedAt(
  left: object,
  right: object,
  nested: boolean,
): boolean {
  if (Object.is(left, right)) return true;
  const before = left as Record<string, unknown>;
  const after = right as Record<string, unknown>;
  const compareKey = (key: string): boolean => {
    if (key === "checkedAt") return true;
    const prevValue = Object.hasOwn(before, key) ? before[key] : undefined;
    const nextValue = Object.hasOwn(after, key) ? after[key] : undefined;
    if (Object.is(prevValue, nextValue)) return true;
    if (
      !nested &&
      PROVIDER_CHECKED_AT_ONLY_KEYS.has(key) &&
      typeof prevValue === "object" &&
      typeof nextValue === "object" &&
      prevValue !== null &&
      nextValue !== null &&
      !Array.isArray(prevValue) &&
      !Array.isArray(nextValue)
    ) {
      return sameProviderObjectIgnoringCheckedAt(prevValue, nextValue, true);
    }
    return sameJsonValue(prevValue, nextValue);
  };
  for (const key of Object.keys(before)) {
    if (!compareKey(key)) return false;
  }
  for (const key of Object.keys(after)) {
    if (!Object.hasOwn(before, key) && !compareKey(key)) return false;
  }
  return true;
}

export function sameProvidersIgnoringCheckedAt(
  previous: ReadonlyArray<ServerProvider>,
  next: ReadonlyArray<ServerProvider>,
): boolean {
  if (previous === next) return true;
  if (previous.length !== next.length) return false;
  for (let index = 0; index < previous.length; index += 1) {
    if (!sameProviderObjectIgnoringCheckedAt(previous[index]!, next[index]!, false)) {
      return false;
    }
  }
  return true;
}

const persistChatAttachments = Effect.fn("ws.assets.persistChatAttachments")(function* (input: {
  readonly threadId: ThreadId;
  readonly messageId: MessageId;
  readonly attachments: ReadonlyArray<{
    readonly type: "image";
    readonly name: string;
    readonly mimeType: string;
    readonly sizeBytes: number;
    readonly dataUrl: string;
  }>;
}) {
  const config = yield* ServerConfig.ServerConfig;
  const fileSystem = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  return yield* Effect.forEach(
    input.attachments.map((attachment, index) => ({ attachment, index })),
    Effect.fn("ws.assets.persistChatAttachment")(function* ({ attachment, index }) {
      const parsed = parseBase64DataUrl(attachment.dataUrl);
      if (parsed === null || parsed.mimeType !== attachment.mimeType.toLowerCase()) {
        return yield* new PersistChatAttachmentsError({
          message: `Attachment ${attachment.name} has an invalid image payload.`,
        });
      }
      const bytes = yield* Effect.fromResult(Base64.decode(parsed.base64)).pipe(
        Effect.mapError(
          (cause) =>
            new PersistChatAttachmentsError({
              message: `Attachment ${attachment.name} is not valid base64.`,
              cause,
            }),
        ),
      );
      if (bytes.byteLength !== attachment.sizeBytes) {
        return yield* new PersistChatAttachmentsError({
          message: `Attachment ${attachment.name} size does not match its payload.`,
        });
      }
      const rawId = createDeterministicAttachmentId(
        input.threadId,
        chatAttachmentStableKey(input.messageId, index, bytes),
      );
      if (rawId === null) {
        return yield* new PersistChatAttachmentsError({
          message: "Could not allocate an attachment identifier.",
        });
      }
      const persisted = {
        type: "image" as const,
        id: ChatAttachmentId.make(rawId),
        name: attachment.name,
        mimeType: attachment.mimeType,
        sizeBytes: attachment.sizeBytes,
      };
      yield* fileSystem
        .writeFile(path.join(config.attachmentsDir, attachmentRelativePath(persisted)!), bytes)
        .pipe(
          Effect.mapError(
            (cause) =>
              new PersistChatAttachmentsError({
                message: `Could not persist attachment ${attachment.name}.`,
                cause,
              }),
          ),
        );
      return persisted;
    }),
    { concurrency: 2 },
  );
});

const PROVIDER_STATUS_DEBOUNCE_MS = 200;

// Middleware added later wraps middleware added earlier, so instrumentation wraps authorization.
const ServerWsRpcGroup = WsRpcGroup.middleware(RpcInstrumentation.RpcInstrumentation);

type ServerWsRpc = RpcGroup.Rpcs<typeof ServerWsRpcGroup>;
const serverWsRpcs = Array.from(ServerWsRpcGroup.requests.values());

const pickServerWsRpcGroup = <const Tags extends ReadonlyArray<ServerWsRpc["_tag"]>>(
  tags: Tags,
) => {
  const tagSet = new Set<string>(tags);
  return RpcGroup.make(
    ...serverWsRpcs.filter((rpc): rpc is Extract<ServerWsRpc, { readonly _tag: Tags[number] }> =>
      tagSet.has(rpc._tag),
    ),
  );
};

const SERVER_CONFIG_WS_RPC_TAGS = [
  WS_METHODS.serverGetConfig,
  WS_METHODS.subscribeServerConfig,
  WS_METHODS.serverUpdateSettings,
  WS_METHODS.serverUpsertKeybinding,
  WS_METHODS.serverRemoveKeybinding,
  WS_METHODS.serverRefreshProviders,
] as const;
export const ServerConfigWsRpcGroup = pickServerWsRpcGroup(SERVER_CONFIG_WS_RPC_TAGS);

const SERVER_LIFECYCLE_TELEMETRY_WS_RPC_TAGS = [
  WS_METHODS.serverProbe,
  WS_METHODS.serverReportClientActivity,
  WS_METHODS.subscribeServerLifecycle,
  WS_METHODS.serverGetResourceTelemetryHistory,
  WS_METHODS.serverRetryResourceTelemetry,
  WS_METHODS.subscribeResourceTelemetry,
] as const;
export const ServerLifecycleAndTelemetryWsRpcGroup = pickServerWsRpcGroup(
  SERVER_LIFECYCLE_TELEMETRY_WS_RPC_TAGS,
);

const AUTH_ACCESS_WS_RPC_TAGS = [WS_METHODS.subscribeAuthAccess] as const;
export const AuthAccessWsRpcGroup = pickServerWsRpcGroup(AUTH_ACCESS_WS_RPC_TAGS);

const ORCHESTRATION_READ_WS_RPC_TAGS = [
  ORCHESTRATION_V2_WS_METHODS.getThreadFamily,
  ORCHESTRATION_V2_WS_METHODS.getThreadProjection,
  ORCHESTRATION_V2_WS_METHODS.subscribeShell,
  ORCHESTRATION_V2_WS_METHODS.subscribeThread,
  ORCHESTRATION_V2_WS_METHODS.subscribeCommandOutput,
] as const;
export const OrchestrationReadWsRpcGroup = pickServerWsRpcGroup(ORCHESTRATION_READ_WS_RPC_TAGS);

const ORCHESTRATION_DISPATCH_WS_RPC_TAGS = [ORCHESTRATION_V2_WS_METHODS.dispatchCommand] as const;
export const OrchestrationDispatchWsRpcGroup = pickServerWsRpcGroup(
  ORCHESTRATION_DISPATCH_WS_RPC_TAGS,
);

const VCS_STATUS_AND_WORKSPACE_WS_RPC_TAGS = [
  WS_METHODS.subscribeVcsStatus,
  WS_METHODS.reviewGetDiffPreview,
  WS_METHODS.projectsListEntries,
] as const;
export const VcsStatusAndWorkspaceWsRpcGroup = pickServerWsRpcGroup(
  VCS_STATUS_AND_WORKSPACE_WS_RPC_TAGS,
);

const TERMINAL_WS_RPC_TAGS = [
  WS_METHODS.terminalOpen,
  WS_METHODS.terminalAttach,
  WS_METHODS.terminalWrite,
  WS_METHODS.terminalResize,
  WS_METHODS.terminalClear,
  WS_METHODS.terminalClose,
  WS_METHODS.terminalObserve,
  WS_METHODS.subscribeTerminalMetadata,
] as const;
export const TerminalWsRpcGroup = pickServerWsRpcGroup(TERMINAL_WS_RPC_TAGS);

const EXTRACTED_WS_RPC_TAGS = new Set<string>([
  ...SERVER_CONFIG_WS_RPC_TAGS,
  ...SERVER_LIFECYCLE_TELEMETRY_WS_RPC_TAGS,
  ...AUTH_ACCESS_WS_RPC_TAGS,
  ...ORCHESTRATION_READ_WS_RPC_TAGS,
  ...ORCHESTRATION_DISPATCH_WS_RPC_TAGS,
  ...VCS_STATUS_AND_WORKSPACE_WS_RPC_TAGS,
  ...TERMINAL_WS_RPC_TAGS,
]);
type ExtractedWsRpcTag =
  | (typeof SERVER_CONFIG_WS_RPC_TAGS)[number]
  | (typeof SERVER_LIFECYCLE_TELEMETRY_WS_RPC_TAGS)[number]
  | (typeof AUTH_ACCESS_WS_RPC_TAGS)[number]
  | (typeof ORCHESTRATION_READ_WS_RPC_TAGS)[number]
  | (typeof ORCHESTRATION_DISPATCH_WS_RPC_TAGS)[number]
  | (typeof VCS_STATUS_AND_WORKSPACE_WS_RPC_TAGS)[number]
  | (typeof TERMINAL_WS_RPC_TAGS)[number];
type RemainingWsRpc = Exclude<ServerWsRpc, { readonly _tag: ExtractedWsRpcTag }>;

// RpcGroup.toLayer derives each handler's requirements by scanning every RPC in
// the group, so its type cost grows with handlers × RPCs. Register remaining
// handlers in disjoint groups to stay below TypeScript's instantiation limit.
const SPLIT_WS_RPC_PREFIXES = [
  "server",
  "pullRequests",
  "issues",
  "issueTrackers",
  "provider",
  "orchestration",
] as const;
type SplitWsRpc = Extract<
  RemainingWsRpc,
  { readonly _tag: `${(typeof SPLIT_WS_RPC_PREFIXES)[number]}.${string}` }
>;
// Hub: the Hub's own methods take the rest past that limit again, so they are a third group.
const HUB_WS_RPC_PREFIXES = [
  "makita",
  "vaults",
  "grants",
  "aiAccounts",
  "aiGateway",
  "aiGatewayKeys",
  "aiUsage",
  "accessKeys",
  "spaceTools",
  "secretProviders",
  "secrets",
  "sharedFiles",
  "githubIdentity",
  "device",
  "agentSessions",
  "workflows",
  "scheduledTasks",
  "mcpApps",
  "mcpGateway",
  "homeWidgets",
] as const;
type HubWsRpc = Extract<
  RemainingWsRpc,
  { readonly _tag: `${(typeof HUB_WS_RPC_PREFIXES)[number]}.${string}` }
>;
type OtherWsRpc = Exclude<RemainingWsRpc, SplitWsRpc | HubWsRpc>;
const isRemainingWsRpc = (rpc: ServerWsRpc): rpc is RemainingWsRpc =>
  !EXTRACTED_WS_RPC_TAGS.has(rpc._tag);
const isSplitWsRpc = (rpc: RemainingWsRpc): rpc is SplitWsRpc =>
  SPLIT_WS_RPC_PREFIXES.some((prefix) => rpc._tag.startsWith(`${prefix}.`));
const isHubWsRpc = (rpc: RemainingWsRpc): rpc is HubWsRpc =>
  HUB_WS_RPC_PREFIXES.some((prefix) => rpc._tag.startsWith(`${prefix}.`));
const isOtherWsRpc = (rpc: RemainingWsRpc): rpc is OtherWsRpc =>
  !isSplitWsRpc(rpc) && !isHubWsRpc(rpc);
const remainingWsRpcs = serverWsRpcs.filter(isRemainingWsRpc);
const SplitWsRpcGroup = RpcGroup.make(...remainingWsRpcs.filter(isSplitWsRpc));
const HubWsRpcGroup = RpcGroup.make(...remainingWsRpcs.filter(isHubWsRpc));
const OtherWsRpcGroup = RpcGroup.make(...remainingWsRpcs.filter(isOtherWsRpc));
const RemainingWsRpcGroup = RpcGroup.make(...remainingWsRpcs);

function toAuthAccessStreamEvent(
  change: PairingGrantStore.BootstrapCredentialChange | SessionStore.SessionCredentialChange,
  revision: number,
  currentSessionId: AuthSessionId,
): AuthAccessStreamEvent {
  switch (change.type) {
    case "pairingLinkUpserted":
      return {
        version: 1,
        revision,
        type: "pairingLinkUpserted",
        payload: { ...change.pairingLink, ...authScopeResponse(change.pairingLink.scopes) },
      };
    case "pairingLinkRemoved":
      return {
        version: 1,
        revision,
        type: "pairingLinkRemoved",
        payload: { id: change.id },
      };
    case "clientUpserted":
      return {
        version: 1,
        revision,
        type: "clientUpserted",
        payload: {
          ...change.clientSession,
          ...authScopeResponse(change.clientSession.scopes),
          current: change.clientSession.sessionId === currentSessionId,
        },
      };
    case "clientRemoved":
      return {
        version: 1,
        revision,
        type: "clientRemoved",
        payload: { sessionId: change.sessionId },
      };
  }
}

function hasCompatibleOrchestrationProtocol(url: URL): boolean {
  return (
    url.searchParams.get(ORCHESTRATION_PROTOCOL_QUERY_PARAM) ===
    String(ORCHESTRATION_PROTOCOL_VERSION)
  );
}

function readSettingsClient(url: URL) {
  const capabilities = url.searchParams.get(CLIENT_CAPABILITIES_QUERY_PARAM)?.split(",") ?? [];
  return {
    secretReferences: capabilities.includes(SETTINGS_SECRET_REFERENCES_CAPABILITY),
    httpUsageLimitSources: capabilities.includes(HTTP_USAGE_LIMIT_SOURCES_CAPABILITY),
  };
}

/**
 * Subscribes now; the returned effect completes when the socket must close: its session is
 * revoked or expires, or its User's Memberships change. Clients then reconnect and reload only
 * what they may still see.
 */
export const connectionEnds = Effect.fn("ws.connectionEnds")(function* (
  session: EnvironmentAuth.AuthenticatedSession,
) {
  const sessions = yield* SessionStore.SessionStore;
  const spaces = yield* SpaceDirectory.SpaceDirectory;
  const membershipChange =
    session.userId === undefined
      ? Effect.never
      : yield* spaces.nextMembershipChange(session.userId);
  return Effect.raceFirst(
    sessions.awaitInvalidation(session.sessionId, session.proofKeyThumbprint),
    membershipChange,
  );
});

// What this connection may see: every Project and Thread read filters by it.
const connectionAccess = Effect.gen(function* () {
  const principal = yield* EnvironmentAuthenticatedPrincipal;
  const viewer = yield* SpaceVisibility.CurrentViewer;
  const spaceVisibility = yield* SpaceVisibility.SpaceVisibility;
  const { visibility: currentVisibility } = viewer;
  // Streams on one Thread end, as if it were gone, once an access change hides it.
  const whileAllowed = <E2 = never>(
    method: string,
    payload: unknown,
    onLost: (lost: AccessLost) => Effect.Effect<void, E2> = () => Effect.void,
  ) => untilAccessLost(method, payload, viewer, spaceVisibility, principal.userId, onLost);
  // Terminals and previews are their Thread owner's, or the draft's User's: show only those.
  const withoutHiddenThreads = Effect.fn("ws.withoutHiddenThreads")(function* <A>(
    items: ReadonlyArray<A>,
    threadIdOf: (item: A) => string,
  ) {
    if (items.length === 0) return items;
    const workable = yield* spaceVisibility.workableThreadIds(
      yield* currentVisibility,
      principal.userId,
      items.map(threadIdOf),
    );
    return items.filter((item) => workable.has(threadIdOf(item)));
  });
  return {
    principal,
    viewer,
    spaceVisibility,
    currentVisibility,
    whileAllowed,
    withoutHiddenThreads,
    workspaceCaller: { userId: principal.userId },
  };
});

// Files, search, browse, terminals and previews of a Thread act on its Active environment.
const currentThreadWorkspace = Effect.serviceOption(ThreadWorkspace.ThreadWorkspace).pipe(
  // A host without Environments (some tests) answers every call on this machine.
  Effect.flatMap(Option.match({ onSome: Effect.succeed, onNone: () => ThreadWorkspace.make })),
);

// A project's layout command is its owner's code: only a session that may already run
// commands on the host has it run from a worktree request.
export const projectCommandsForScopes = (
  scopes: ReadonlyArray<AuthEnvironmentScope>,
): TaskFolders.ProjectCommands =>
  scopes.includes(AuthOrchestrationOperateScope) || scopes.includes(AuthTerminalOperateScope)
    ? "permitted"
    : "request-not-permitted";

export const resolveSearchThreadInput = Effect.fn("ws.orchestrationV2.resolveSearchThreadInput")(
  function* (input: OrchestrationV2SearchThreadInput) {
    if (input.skills !== undefined) return input;
    const threadManagement = yield* ThreadManagementService.ThreadManagementService;
    const projectService = yield* ProjectService.ProjectService;
    const providerRegistry = yield* ProviderRegistry.ProviderRegistry;
    const records = yield* threadManagement
      .getThreadRecords(input.threadId, [])
      .pipe(Effect.option);
    if (Option.isNone(records)) return input;
    const thread = records.value.thread;
    const cwd =
      thread.worktreePath ??
      Option.match(
        yield* projectService
          .getById(thread.projectId)
          .pipe(Effect.orElseSucceed(() => Option.none())),
        {
          onNone: () => null,
          onSome: (project) => project.workspaceRoot,
        },
      );
    const providers = yield* providerRegistry.getProviders;
    const targetInstanceId = input.providerInstanceId ?? thread.providerInstanceId;
    const provider = providers.find((candidate) => candidate.instanceId === targetInstanceId);
    if (provider === undefined) return input;
    const rawSkills =
      (cwd === null
        ? undefined
        : provider.workspaceSnapshots?.find((snapshot) => snapshot.cwd === cwd)?.skills) ??
      provider.skills;
    const skills = rawSkills.slice(0, 1_000).map((skill) => ({
      name: skill.name.slice(0, 200),
      ...(skill.displayName === undefined ? {} : { displayName: skill.displayName.slice(0, 200) }),
    }));
    return { ...input, skills };
  },
);

export const refreshGitStatus = (
  vcsStatusBroadcaster: Pick<VcsStatusBroadcaster.VcsStatusBroadcaster["Service"], "refreshStatus">,
  cwd: string,
) =>
  vcsStatusBroadcaster
    .refreshStatus(cwd)
    .pipe(Effect.ignoreCause({ log: true }), Effect.forkDetach, Effect.asVoid);

export const runGitStackedActionStream = (
  input: GitRunStackedActionInput,
  deps: {
    readonly gitWorkflow: Pick<
      GitWorkflowService.GitWorkflowService["Service"],
      "runStackedAction"
    >;
    readonly refreshStatus: (cwd: string) => Effect.Effect<void>;
    readonly beforeCheckout: Effect.Effect<void, GitManagerServiceError>;
    readonly onSuccess: (result: GitRunStackedActionResult) => Effect.Effect<void>;
  },
) =>
  Stream.callback<GitActionProgressEvent, GitManagerServiceError>((queue) =>
    deps.gitWorkflow
      .runStackedAction(input, {
        actionId: input.actionId,
        progressReporter: {
          publish: (event) => Queue.offer(queue, event).pipe(Effect.asVoid),
        },
        // Checked once the branch name is ready: preparing it can take a while.
        beforeCheckout: deps.beforeCheckout,
      })
      .pipe(
        Effect.tap(deps.onSuccess),
        // A branch or commit can land before a later step fails or the client stops the stream.
        Effect.ensuring(deps.refreshStatus(input.cwd)),
        Effect.andThen(Queue.end(queue)),
      ),
  );

export const layerServerConfigWsRpc = (options: {
  readonly settingsClient: ServerSettings.SettingsClient;
  /** Set for a socket from this machine or over Tailscale: its uploads may pass the usual cap. */
  readonly directFileAttachments?: ExecutionEnvironmentCapabilities["fileAttachments"] | undefined;
}) =>
  ServerConfigWsRpcGroup.toLayer(
    Effect.gen(function* () {
      const { settingsClient, directFileAttachments } = options;
      const { principal, currentVisibility, withoutHiddenThreads } = yield* connectionAccess;
      const secretProviderScopes = yield* SecretProviderScopes.SecretProviderScopes;
      const aiAccounts = yield* AiAccounts.AiAccounts;
      const checkpointStore = yield* CheckpointStore.CheckpointStore;
      const connectionScope = yield* Effect.scope;
      const keybindings = yield* Keybindings.Keybindings;
      const featureFlags = yield* FeatureFlags.FeatureFlags;
      const environmentTheme = yield* EnvironmentTheme.EnvironmentThemeService;
      const externalLauncher = yield* ExternalLauncher.ExternalLauncher;
      const remoteOpenTargets = yield* RemoteOpenTargets.RemoteOpenTargets;
      const directEndpoints = yield* DirectEndpoints.DirectEndpoints;
      const providerRegistry = yield* ProviderRegistry.ProviderRegistry;
      const providerInstances = yield* ProviderInstanceRegistry.ProviderInstanceRegistry;
      const usageLimitSources = yield* UsageLimitSources.UsageLimitSources;
      const mcpSessions = yield* McpProviderSessions.McpProviderSessions;
      const config = yield* ServerConfig.ServerConfig;
      const serverSettings = yield* ServerSettings.ServerSettingsService;
      const secretResolver = yield* SecretResolver.SecretResolver;
      const projectService = yield* ProjectService.ProjectService;
      const managedFolders = yield* ManagedProjectFolders.ManagedProjectFolders;
      const serverEnvironment = yield* ServerEnvironment.ServerEnvironment;
      const serverAuth = yield* EnvironmentAuth.EnvironmentAuth;
      const eventLoopMonitor = yield* EventLoopMonitor.EventLoopMonitor;
      const hostResources = yield* HostResources.HostResources;
      const deviceHostContext =
        yield* Effect.context<Effect.Services<ReturnType<typeof remoteSshDeviceHosts>>>();
      const canManageProviders = principal.scopes.has(AuthProvidersManageScope);
      // The machine's load is everyone's to see; whose agent causes it, only the Owner's and its
      // Thread owner's.
      const visibleHostPressure = Effect.fn("ws.visibleHostPressure")(function* (
        pressure: HostPressure,
      ) {
        if ((yield* currentVisibility).all) return pressure;
        const heaviestAgents = yield* withoutHiddenThreads(
          pressure.heaviestAgents.filter((agent) => agent.threadId !== null),
          (agent) => agent.threadId ?? "",
        );
        return { ...pressure, heaviestAgents };
      });
      const settingsForViewer = Effect.fn("ws.settingsForViewer")(function* (
        settings: ContractServerSettings,
      ) {
        const redacted = ServerSettings.redactServerSettingsForClient(settings, settingsClient);
        return (yield* currentVisibility).all ? redacted : withoutConfiguredMcpServers(redacted);
      });
      const withMcpFailures = (
        providers: ReadonlyArray<ServerProvider>,
        failures: Effect.Success<typeof mcpSessions.startupFailures>,
      ) =>
        failures.length === 0
          ? providers
          : providers.map((provider) => {
              const mcpStartupFailures = failures.flatMap(({ instanceId, ...failure }) =>
                instanceId === provider.instanceId ? [failure] : [],
              );
              return mcpStartupFailures.length === 0
                ? provider
                : { ...provider, mcpStartupFailures };
            });

      const loadServerConfig = Effect.fn("ws.loadServerConfig")(function* (loadOptions: {
        readonly usageLimitsCommand: boolean;
        readonly workspaceSnapshotsOnDemand: boolean;
        readonly deferOpenDiscovery: boolean;
        readonly omitKeybindings?: boolean;
        readonly catalogsPerCwd?: ReadonlySet<string>;
        readonly catalogDigests?: boolean;
        readonly directEndpoints?: Effect.Effect<ReadonlyArray<ServerDirectEndpoint>>;
      }) {
        const {
          keybindingsConfig,
          currentProviders,
          currentSettings,
          environment,
          auth,
          scratchWorkspaceRoot,
          lastEventLoopStall,
        } = yield* Effect.all(
          {
            keybindingsConfig: loadOptions.omitKeybindings
              ? Effect.succeed({ keybindings: [], issues: [] })
              : keybindings.loadConfigState,
            currentProviders: canManageProviders
              ? Effect.zipWith(
                  providerRegistry.getProviders,
                  mcpSessions.startupFailures,
                  withMcpFailures,
                )
              : providerRegistry.getProviders,
            currentSettings: serverSettings.getSettings,
            environment: serverEnvironment.getDescriptor,
            auth: serverAuth.getDescriptor(),
            scratchWorkspaceRoot: managedFolders.scratchRoot,
            lastEventLoopStall: eventLoopMonitor.latestNoticeableStall,
          },
          { concurrency: "unbounded" },
        );
        const commandProviders = loadOptions.usageLimitsCommand
          ? withUsageLimitsCommands(currentProviders, yield* usageLimitSources.current)
          : currentProviders;
        const providers = loadOptions.workspaceSnapshotsOnDemand
          ? withoutWorkspaceSnapshots(
              commandProviders,
              loadOptions.catalogsPerCwd,
              loadOptions.catalogDigests,
            )
          : commandProviders;
        const settings = yield* settingsForViewer(currentSettings);
        const discovery = yield* resolveOpenDiscoveryForConfig({
          editors: loadOptions.deferOpenDiscovery
            ? Effect.succeed([])
            : externalLauncher.resolveAvailableEditors(),
          fileManagerRevealKind: externalLauncher.resolveFileManagerRevealKind(),
          remoteOpenTargets: loadOptions.deferOpenDiscovery
            ? Effect.succeed([])
            : remoteOpenTargets.resolveTargets(),
          directEndpoints:
            loadOptions.directEndpoints ??
            (loadOptions.deferOpenDiscovery
              ? directEndpoints.resolveAvailable()
              : directEndpoints.resolve()),
        });

        return {
          environment:
            directFileAttachments && environment.capabilities.fileAttachments !== undefined
              ? {
                  ...environment,
                  capabilities: {
                    ...environment.capabilities,
                    fileAttachments: directFileAttachments,
                  },
                }
              : environment,
          auth,
          cwd: config.cwd,
          hostname: yield* HostProcess.Hostname,
          homeDirectory: yield* HostProcess.HomeDirectory,
          keybindingsConfigPath: config.keybindingsConfigPath,
          keybindings: keybindingsConfig.keybindings,
          issues: keybindingsConfig.issues,
          providers,
          ...discovery,
          observability: {
            logsDirectoryPath: config.logsDir,
            localTracingEnabled: true,
            browserTraceUpload: {
              gzip: true,
              sampleRoutineSpans:
                config.otlpTracesUrl === undefined && ServerConfig.sampleRoutineSpans(config),
            },
            ...(config.otlpTracesUrl !== undefined
              ? {
                  otlpTracesUrl: HttpObservability.redactConfiguredUrl(config.otlpTracesUrl),
                  otlpTracesSource: config.otlpTracesSource,
                  otlpTracesVariable: config.otlpTracesVariable,
                }
              : {}),
            otlpTracesEnabled: config.otlpTracesUrl !== undefined,
            ...(config.otlpMetricsUrl !== undefined
              ? {
                  otlpMetricsUrl: HttpObservability.redactConfiguredUrl(config.otlpMetricsUrl),
                  otlpMetricsSource: config.otlpMetricsSource,
                  otlpMetricsVariable: config.otlpMetricsVariable,
                }
              : {}),
            otlpMetricsEnabled: config.otlpMetricsUrl !== undefined,
            ...(config.otlpLogsUrl !== undefined
              ? {
                  otlpLogsUrl: HttpObservability.redactConfiguredUrl(config.otlpLogsUrl),
                  otlpLogsSource: config.otlpLogsSource,
                  otlpLogsVariable: config.otlpLogsVariable,
                }
              : {}),
            otlpLogsEnabled: config.otlpLogsUrl !== undefined,
          },
          settings,
          ...(serverSettings.managedPolicy === undefined
            ? {}
            : { managedPolicy: serverSettings.managedPolicy }),
          shellResumeCompletionMarker: true,
          shellThreadFamilies: true,
          threadLinkMetadata: true,
          shellOlderSettled: true,
          threadResumeCompletionMarker: true,
          threadSnapshotPagination: true,
          threadFind: true,
          threadFindProgressive: true,
          threadFindServerSkills: true,
          secretProviderSettings: true,
          secretReferences: true,
          secretRequestReferences: true,
          // `secrets.storePasted` is the Owner's, so nobody else's composer offers it.
          pastedSecretFiles: (yield* currentVisibility).all,
          featureFlags: {
            secretProviders: featureFlags.secretProviders,
          },
          ...Option.match(scratchWorkspaceRoot, {
            onNone: () => ({}),
            onSome: (root) => ({ scratchWorkspaceRoot: root }),
          }),
          newProjectsRoot: managedFolders.namedProjectsRoot,
          ...(lastEventLoopStall === undefined ? {} : { lastEventLoopStall }),
          serverTime: DateTime.formatIso(yield* DateTime.now),
        };
      });

      return ServerConfigWsRpcGroup.of({
        [WS_METHODS.serverGetConfig]: (_input) =>
          loadServerConfig({
            usageLimitsCommand: false,
            workspaceSnapshotsOnDemand: false,
            deferOpenDiscovery: false,
          }),
        [WS_METHODS.serverUpdateSettings]:
          /* Request instrumentation already owns the span; keep this helper in that context. */
          Effect.fnUntraced(function* ({
            patch,
            providerInstanceMutation,
            sparseResult,
            settingsDefaultsDigest,
          }) {
            const deviceHosts = patch.deviceHosts
              ? yield* remoteSshDeviceHosts(patch.deviceHosts).pipe(
                  Effect.provide(deviceHostContext),
                )
              : undefined;
            const nextPatch = { ...patch, ...(deviceHosts ? { deviceHosts } : {}) };
            // Vaults ticket 03: a change to the secret providers is audited (names, never values).
            const providersBefore =
              patch.secretProviders === undefined
                ? undefined
                : (yield* serverSettings.getSettings).secretProviders;
            const settings = yield* providerInstanceMutation === undefined
              ? serverSettings.updateSettings(nextPatch)
              : serverSettings.updateProviderInstance(providerInstanceMutation, nextPatch);
            if (providersBefore !== undefined) {
              yield* secretProviderScopes.recordProviderChanges(
                providersBefore,
                settings.secretProviders,
              );
            }
            const redacted = yield* settingsForViewer(settings);
            return sparseResult === true &&
              settingsDefaultsDigest === SERVER_SETTINGS_DEFAULTS_DIGEST
              ? { ...redacted, sparseWire: true as const }
              : redacted;
          }),
        [WS_METHODS.serverUpsertKeybinding]:
          /* Request instrumentation already owns the span; keep this helper in that context. */
          Effect.fnUntraced(function* (rule) {
            return compactKeybindingsResult(yield* keybindings.upsertKeybindingRule(rule), rule);
          }),
        [WS_METHODS.serverRemoveKeybinding]:
          /* Request instrumentation already owns the span; keep this helper in that context. */
          Effect.fnUntraced(function* (rule) {
            return compactKeybindingsResult(yield* keybindings.removeKeybindingRule(rule), rule);
          }),
        [WS_METHODS.serverRefreshProviders]:
          /* Request instrumentation already owns the span; keep this helper in that context. */
          Effect.fnUntraced(function* (input) {
            if (input.modelCatalogOnly === true) {
              yield* providerRegistry.refreshModelCatalog;
              return { providers: [] };
            }
            if (input.limitsOnly === true) {
              yield* Effect.all(
                [
                  input.instanceId === undefined ? usageLimitSources.refresh : Effect.void,
                  providerRegistry.refreshUsageLimits(input.instanceId, {
                    fresh: input.fresh === true,
                  }),
                ],
                { concurrency: "unbounded", discard: true },
              );
              return { providers: [] };
            }
            if (input.refreshModels) {
              yield* providerRegistry.invalidateModelCaches({
                instanceId: input.instanceId,
                cwd: input.cwd,
                fresh: input.fresh,
              });
            }
            if (input.reloadSecrets === true && input.instanceId === undefined) {
              yield* invalidateSettingsSecrets(secretResolver, serverSettings.getSettings);
            }
            // Composers refresh the workspace on open and while typing. Never block skill
            // discovery or accept a read-only session as intent to start a turn.
            if (
              input.workspaceSnapshotsOnDemand &&
              input.cwd &&
              input.instanceId &&
              !input.fresh &&
              principal.scopes.has(AuthOrchestrationOperateScope)
            ) {
              yield* Effect.forkIn(
                checkpointStore.prepareProjectCheckpoint(input.cwd),
                connectionScope,
              );
            }
            // Await refresh; RPC scope closure would interrupt a fork before the hub answered.
            if (input.instanceId === undefined) {
              yield* usageLimitSources.refresh;
            }
            let providers = yield* input.cwd !== undefined && input.instanceId !== undefined
              ? providerRegistry.refreshWorkspaceSnapshot({
                  instanceId: input.instanceId,
                  cwd: input.cwd,
                  scanCwd: yield* projectService.workspaceScanDirectory(input.cwd),
                  fresh: input.fresh === true,
                })
              : input.reloadSecrets === true
                ? providerRegistry.reloadSecretsAndRefresh(input.instanceId)
                : input.instanceId !== undefined
                  ? providerRegistry.refreshInstance(input.instanceId)
                  : providerRegistry.refresh();
            if (input.refreshModels) {
              const instances = yield* providerInstances.listInstances;
              for (const instance of instances) {
                if (
                  !instance.refreshModels ||
                  (input.instanceId !== undefined && input.instanceId !== instance.instanceId) ||
                  !providers.some(
                    (provider) =>
                      provider.instanceId === instance.instanceId &&
                      provider.enabled &&
                      provider.installed,
                  )
                )
                  continue;
                yield* instance.refreshModels().pipe(
                  Effect.mapError(
                    (error) =>
                      new ProviderSetupError({
                        instanceId: instance.instanceId,
                        operation: "refresh-models",
                        detail: error.detail,
                      }),
                  ),
                );
                providers = yield* providerRegistry.refreshInstance(instance.instanceId);
              }
            }
            const { instanceId, cwd } = input;
            if (input.omitProviders === true && (instanceId === undefined || cwd === undefined)) {
              return { providers: [] };
            }
            if (input.workspaceSnapshotsOnDemand !== true) return { providers };
            const commandProviders =
              input.usageLimitsCommand === true
                ? withUsageLimitsCommands(providers, yield* usageLimitSources.current)
                : providers;
            if (instanceId === undefined || cwd === undefined) {
              return { providers: withoutWorkspaceSnapshots(commandProviders) };
            }
            const catalogOnDemand =
              input.providerCatalogsOnDemand === true &&
              (yield* providerInstances.getInstance(instanceId))?.snapshotForCwd !== undefined;
            return {
              providers: commandProviders
                .filter((provider) => provider.instanceId === instanceId)
                .map((provider) => {
                  const catalog =
                    catalogOnDemand && input.machineCatalog === true
                      ? machineCatalogNames(provider)
                      : undefined;
                  return {
                    ...provider,
                    // Callers read only the cwd snapshot; the config stream carries the rest.
                    models: [],
                    slashCommands: catalog?.slashCommands ?? [],
                    skills: catalog?.skills ?? [],
                    ...(catalog === undefined
                      ? {}
                      : { catalogDigest: machineCatalogDigest(provider) }),
                    workspaceSnapshots: workspaceSnapshotOrCatalog(provider, cwd, catalogOnDemand),
                  };
                }),
            };
          }),
        [WS_METHODS.subscribeServerConfig]: (input) =>
          Stream.unwrap(
            Effect.gen(function* () {
              const omitKeybindings = input.omitKeybindings === true;
              const keybindingsOverridesOnly =
                !omitKeybindings &&
                input.keybindingsOverridesOnly === true &&
                input.keybindingsDefaultsDigest === KEYBINDINGS_DEFAULTS_DIGEST;
              const modelCapabilityProfiles = input.modelCapabilityProfiles === true;
              const sparseSettings =
                input.sparseSettings === true &&
                input.settingsDefaultsDigest === SERVER_SETTINGS_DEFAULTS_DIGEST;
              const usageLimitsCommand = input.usageLimitsCommand === true;
              const workspaceSnapshotsOnDemand = input.workspaceSnapshotsOnDemand === true;
              // Only providers that can scan a cwd answer the client's on-demand catalog fetch.
              // Read per update, since a replaced instance can change that.
              const currentCatalogsPerCwd =
                workspaceSnapshotsOnDemand && input.providerCatalogsOnDemand === true
                  ? providerInstances.listInstances.pipe(
                      Effect.map(
                        (instances) =>
                          new Set(
                            instances
                              .filter((instance) => instance.snapshotForCwd !== undefined)
                              .map((instance) => instance.instanceId),
                          ),
                      ),
                    )
                  : Effect.succeed(new Set<string>());
              const catalogDigests = input.providerCatalogDigests === true;
              // Buffer changes through discovery and the initial snapshot's send.
              const keybindingsChanges = omitKeybindings
                ? Stream.empty
                : yield* keybindings.subscribeChanges;
              const settingsChanges = yield* serverSettings.subscribeChanges;
              const remoteTargets = yield* Effect.forkScoped(remoteOpenTargets.resolveTargets(), {
                startImmediately: true,
              });
              const directDiscovery = yield* DirectEndpoints.startDiscovery(directEndpoints);
              const editorResult = yield* externalLauncher.resolveAvailableEditors().pipe(
                Effect.flatMap((editors) =>
                  resolveEditorConfig(editors, externalLauncher.resolveFileManagerRevealKind()),
                ),
                Effect.forkScoped({ startImmediately: true }),
              );
              const serverConfig = yield* loadServerConfig({
                usageLimitsCommand,
                workspaceSnapshotsOnDemand,
                deferOpenDiscovery: true,
                omitKeybindings,
                catalogsPerCwd: yield* currentCatalogsPerCwd,
                catalogDigests,
                directEndpoints: directDiscovery.initial,
              });
              const keybindingsUpdates = keybindingsChanges.pipe(
                Stream.map((event) => ({
                  version: 1 as const,
                  type: "keybindingsUpdated" as const,
                  payload: {
                    keybindings: event.keybindings,
                    issues: event.issues,
                  },
                })),
              );
              const providerStatuses = Stream.zipLatestWith(
                // Seed the changes-only stream so early source refreshes pair with current providers.
                Stream.concat(
                  Stream.fromEffect(providerRegistry.getProviders),
                  providerRegistry.streamChanges,
                ),
                usageLimitSources.streamChanges.pipe(
                  Stream.changesWith(
                    usageLimitsCommand ? sameUsageLimitCommandCoverage : () => true,
                  ),
                ),
                (providers, sources) =>
                  usageLimitsCommand ? withUsageLimitsCommands(providers, sources) : providers,
              ).pipe(
                (updates) =>
                  canManageProviders
                    ? Stream.zipLatestWith(
                        updates,
                        mcpSessions.startupFailureChanges,
                        withMcpFailures,
                      )
                    : updates,
                // Stripped before the de-dupe below, so snapshot-only changes send nothing.
                Stream.mapEffect((commandProviders) =>
                  workspaceSnapshotsOnDemand
                    ? currentCatalogsPerCwd.pipe(
                        Effect.map((catalogsPerCwd) =>
                          withoutWorkspaceSnapshots(
                            commandProviders,
                            catalogsPerCwd,
                            catalogDigests,
                          ),
                        ),
                      )
                    : Effect.succeed(commandProviders),
                ),
                // Compare initial paired values with the snapshot; blindly dropping them loses changes between snapshot and subscription.
                (updates) => Stream.concat(rpcInitialItems([serverConfig.providers]), updates),
                Stream.changesWith((previous, next) => sameJsonValue(previous, next)),
                Stream.drop(1),
                Stream.map((providers) => ({
                  version: 1 as const,
                  type: "providerStatuses" as const,
                  payload: { providers },
                })),
                Stream.debounce(Duration.millis(PROVIDER_STATUS_DEBOUNCE_MS)),
              );
              // Gate capability-specific events; older clients reject them and lose their config subscription.
              const environmentThemeUpdates =
                input.environmentThemes === true
                  ? environmentTheme.streamChanges.pipe(
                      Stream.map((themes) => ({
                        version: 1 as const,
                        type: "environmentThemesUpdated" as const,
                        payload: { themes },
                      })),
                    )
                  : Stream.empty;
              const usageLimitSourceUpdates =
                input.usageLimitSources === true
                  ? // The Hub's AI accounts' windows only for the Owner's session (ticket 16).
                    withHubAiAccountLimits(
                      usageLimitSources.streamChanges,
                      aiAccounts.ownerSubscriptionLimits,
                      principal.userId,
                    ).pipe(
                      Stream.map((sources) => ({
                        version: 1 as const,
                        type: "usageLimitSourcesUpdated" as const,
                        payload: { sources },
                      })),
                    )
                  : Stream.empty;
              const hostPressureUpdates =
                input.hostPressure === true
                  ? hostResources.pressure.pipe(
                      Stream.mapEffect(visibleHostPressure),
                      Stream.map((payload) => ({
                        version: 1 as const,
                        type: "hostPressureUpdated" as const,
                        payload,
                      })),
                    )
                  : Stream.empty;
              const settingsUpdates = settingsChanges.pipe(
                Stream.mapEffect(settingsForViewer),
                Stream.map((settings) => ({
                  version: 1 as const,
                  type: "settingsUpdated" as const,
                  payload: { settings },
                })),
              );

              const liveUpdates = Stream.merge(
                keybindingsUpdates,
                Stream.merge(
                  providerStatuses,
                  Stream.merge(
                    settingsUpdates,
                    Stream.merge(
                      environmentThemeUpdates,
                      Stream.merge(usageLimitSourceUpdates, hostPressureUpdates),
                    ),
                  ),
                ),
              );

              const editors = editorResult.pollUnsafe();
              const remoteResult = remoteTargets.pollUnsafe();
              const initialConfig = {
                ...serverConfig,
                ...(editors?._tag === "Success" ? editors.value : {}),
                ...(remoteResult?._tag === "Success"
                  ? { remoteOpenTargets: remoteResult.value }
                  : {}),
              };
              const updates = withLateConfigDiscovery(
                initialConfig,
                liveUpdates,
                {
                  // The snapshot may hold stale editors or targets from an expired cache; deliver its refresh.
                  resolveAvailableEditors: () => externalLauncher.resolveSettledAvailableEditors(),
                  resolveFileManagerRevealKind: () =>
                    externalLauncher.resolveSettledFileManagerRevealKind(),
                },
                { resolveTargets: () => remoteOpenTargets.resolveSettledTargets() },
                { resolve: () => directDiscovery.settled },
                serverEnvironment.getDescriptor.pipe(Effect.map((descriptor) => descriptor.label)),
                managedFolders.settledScratchRoot,
                { discoveryDeltas: input.discoveryDeltas === true },
              );
              const events = Stream.concat(
                rpcInitialItems([
                  { version: 1 as const, type: "snapshot" as const, config: initialConfig },
                ]),
                input.providerStatusDeltas === true || input.checkStampDeltas === true
                  ? updates.pipe(
                      withConfigDeltas(initialConfig.providers, {
                        providerStatusDeltas: input.providerStatusDeltas === true,
                        checkStampDeltas: input.checkStampDeltas === true,
                      }),
                    )
                  : updates,
              );
              return keybindingsOverridesOnly || modelCapabilityProfiles || sparseSettings
                ? events.pipe(
                    withCompactServerConfigStream({
                      keybindingsOverridesOnly,
                      modelCapabilityProfiles,
                      sparseSettings,
                    }),
                  )
                : events;
            }),
          ),
      });
    }),
  );

export const layerServerLifecycleAndTelemetryWsRpc = (currentSessionId: AuthSessionId) =>
  ServerLifecycleAndTelemetryWsRpcGroup.toLayer(
    Effect.gen(function* () {
      const lifecycleEvents = yield* ServerLifecycleEvents.ServerLifecycleEvents;
      const backgroundPolicy = yield* BackgroundPolicy.BackgroundPolicy;
      const resourceTelemetry = yield* ResourceTelemetry.ResourceTelemetry;
      const rpcClientIds = yield* Ref.make(new Set<RpcClientId>());
      yield* Effect.addFinalizer(() =>
        Ref.get(rpcClientIds).pipe(
          Effect.flatMap((clientIds) =>
            Effect.forEach(
              clientIds,
              (clientId) => backgroundPolicy.removeRpcClient(currentSessionId, clientId),
              { discard: true },
            ),
          ),
          Effect.ignore,
        ),
      );
      return ServerLifecycleAndTelemetryWsRpcGroup.of({
        [WS_METHODS.serverProbe]: (_input) =>
          Effect.map(DateTime.now, (now) => ({ serverTime: DateTime.formatIso(now) })),
        [WS_METHODS.serverGetResourceTelemetryHistory]: (input) =>
          resourceTelemetry.readHistory(input),
        [WS_METHODS.serverRetryResourceTelemetry]: (_input) => resourceTelemetry.retry,
        [WS_METHODS.serverReportClientActivity]: (input, metadata) =>
          Ref.update(rpcClientIds, (clientIds) => {
            const next = new Set(clientIds);
            next.add(RpcClientId.make(metadata.client.id));
            return next;
          }).pipe(
            Effect.andThen(
              backgroundPolicy.reportClientActivity(
                currentSessionId,
                RpcClientId.make(metadata.client.id),
                input,
              ),
            ),
          ),
        [WS_METHODS.subscribeServerLifecycle]: (_input) =>
          Stream.unwrap(
            Effect.gen(function* () {
              const liveBuffer = yield* Queue.unbounded<ServerLifecycleStreamEvent>();
              yield* Effect.forkScoped(
                lifecycleEvents.stream.pipe(
                  Stream.runForEach((event) => Queue.offer(liveBuffer, event)),
                ),
                { startImmediately: true },
              );
              const snapshot = yield* lifecycleEvents.snapshot;
              const snapshotEvents = Array.from(snapshot.events).toSorted(
                (left, right) => left.sequence - right.sequence,
              );
              const liveEvents = Stream.fromQueue(liveBuffer).pipe(
                Stream.filter((event) => event.sequence > snapshot.sequence),
              );
              return Stream.concat(rpcInitialItems(snapshotEvents), liveEvents);
            }),
          ),
        [WS_METHODS.subscribeResourceTelemetry]: (_input) =>
          Stream.unwrap(
            Effect.map(resourceTelemetry.subscribe, ({ latest, changes }) =>
              Stream.concat(Stream.make(latest), changes),
            ),
          ),
      });
    }),
  );

export const layerAuthAccessWsRpc = AuthAccessWsRpcGroup.toLayer(
  Effect.gen(function* () {
    const principal = yield* EnvironmentAuthenticatedPrincipal;
    const serverAuth = yield* EnvironmentAuth.EnvironmentAuth;
    return AuthAccessWsRpcGroup.of({
      [WS_METHODS.subscribeAuthAccess]: (_input) =>
        Stream.unwrap(
          Effect.gen(function* () {
            // Each User sees their own sessions and links; the Owner sees everyone's.
            const access = yield* serverAuth
              .streamAccess(principal)
              .pipe(
                Effect.mapError((error) => new AuthAccessStreamError({ message: error.message })),
              );
            const revisionRef = yield* Ref.make(1);
            const liveEvents: Stream.Stream<AuthAccessStreamEvent, AuthAccessStreamError> =
              access.changes.pipe(
                Stream.mapError((error) => new AuthAccessStreamError({ message: error.message })),
                Stream.mapEffect((change) =>
                  Ref.updateAndGet(revisionRef, (revision) => revision + 1).pipe(
                    Effect.map((revision) =>
                      toAuthAccessStreamEvent(change, revision, principal.sessionId),
                    ),
                  ),
                ),
              );

            return Stream.concat(
              rpcInitialItems([
                {
                  version: 1 as const,
                  revision: 1,
                  type: "snapshot" as const,
                  payload: access.snapshot,
                },
              ]),
              liveEvents,
            );
          }),
        ),
    });
  }),
);

export const layerOrchestrationReadWsRpc = OrchestrationReadWsRpcGroup.toLayer(
  Effect.gen(function* () {
    const { viewer, currentVisibility, whileAllowed } = yield* connectionAccess;
    const sql = yield* SqlClient.SqlClient;
    const threadManagement = yield* ThreadManagementService.ThreadManagementService;
    const applicationEvents = yield* OrchestrationEventStore.OrchestrationEventStore;
    const threadViewers = yield* ThreadViewers.ThreadViewers;
    const providers = yield* ProviderRegistry.ProviderRegistry;
    const commandOutputHub = yield* CommandOutputHub.CommandOutputHub;
    // Rows the shell can omit, read with the same snapshot sequence the shell uses.
    const readOmittableShellRows = Effect.fn("ws.orchestrationV2.readOmittableShellRows")(
      function* (
        options: { readonly location: "active"; readonly familyOf: ThreadId },
        message: string,
      ) {
        const { threads, snapshotSequence } = yield* loadShellSnapshotParts({
          sql,
          readThreads: threadManagement.readShellSnapshot({
            ...options,
            spaceIds: SpaceVisibility.spaceFilter(yield* currentVisibility),
          }),
          listProjects: Effect.succeed([]),
          latestSequence: applicationEvents.latestApplicationSequence,
        }).pipe(
          Effect.mapError((cause) => new OrchestrationV2GetShellSnapshotError({ message, cause })),
        );
        return { snapshotSequence, threads: [...threads.threads, ...threads.archivedThreads] };
      },
    );
    return OrchestrationReadWsRpcGroup.of({
      [ORCHESTRATION_V2_WS_METHODS.getThreadFamily]: (input) =>
        readOmittableShellRows(
          { location: "active", familyOf: input.threadId },
          "Failed to load the thread family",
        ).pipe(
          Effect.map((family) => ({
            ...family,
            ...(input.compactShell === true ? { compactShell: true as const } : {}),
            ...(input.compactIds === true ? { idTable: true as const } : {}),
          })),
        ),
      [ORCHESTRATION_V2_WS_METHODS.getThreadProjection]: (input) => {
        const pruneOffWindowMessages = input.acceptPrunedOffWindowMessages === true;
        const omitCheckpointFiles = input.omitCheckpointFiles === true;
        const sliceProjection = (
          records: Pick<OrchestrationV2ThreadProjection, "thread"> &
            Partial<OrchestrationV2ThreadProjection>,
        ): OrchestrationV2ThreadProjection => {
          const requested = new Set(input.fields);
          const rawSubagents = requested.has("subagents") ? (records.subagents ?? []) : [];
          return {
            thread: records.thread,
            runs: requested.has("runs") ? (records.runs ?? []) : [],
            attempts: requested.has("attempts") ? (records.attempts ?? []) : [],
            nodes: requested.has("nodes") ? (records.nodes ?? []) : [],
            subagents:
              input.subagentId === undefined
                ? rawSubagents
                : rawSubagents.filter((subagent) => subagent.id === input.subagentId),
            providerSessions: requested.has("providerSessions")
              ? (records.providerSessions ?? [])
              : [],
            providerThreads: requested.has("providerThreads")
              ? (records.providerThreads ?? [])
              : [],
            providerTurns: requested.has("providerTurns") ? (records.providerTurns ?? []) : [],
            runtimeRequests: requested.has("runtimeRequests")
              ? (records.runtimeRequests ?? [])
              : [],
            messages: requested.has("messages") ? (records.messages ?? []) : [],
            plans: requested.has("plans") ? (records.plans ?? []) : [],
            turnItems: requested.has("turnItems") ? (records.turnItems ?? []) : [],
            checkpointScopes: requested.has("checkpointScopes")
              ? (records.checkpointScopes ?? [])
              : [],
            checkpoints: requested.has("checkpoints") ? (records.checkpoints ?? []) : [],
            contextHandoffs: requested.has("contextHandoffs")
              ? (records.contextHandoffs ?? [])
              : [],
            contextTransfers: requested.has("contextTransfers")
              ? (records.contextTransfers ?? [])
              : [],
            visibleTurnItems: [],
            updatedAt: records.thread.updatedAt,
          };
        };
        // Keep transcript-bearing slices behind the bounded snapshot window so callers cannot
        // materialize unbounded messages or turn items.
        const fields = input.fields;
        const canReadRecordSlice =
          fields !== undefined && !fields.includes("turnItems") && !fields.includes("messages");
        return Effect.annotateCurrentSpan({ "orchestration_v2.thread_id": input.threadId }).pipe(
          Effect.andThen(
            (canReadRecordSlice
              ? threadManagement
                  .getThreadRecords(
                    input.threadId,
                    fields,
                    input.subagentId !== undefined
                      ? { subagentIds: [input.subagentId] }
                      : undefined,
                  )
                  .pipe(
                    Effect.flatMap((records) => {
                      if (records.thread.deletedAt !== null) {
                        return Effect.fail(
                          new ProjectionStoreThreadNotFoundError({ threadId: input.threadId }),
                        );
                      }
                      const sliced = sliceProjection(records);
                      return Effect.succeed(
                        projectThreadProjectionForWire(
                          omitCheckpointFiles
                            ? omitProjectionCheckpointFilesForWire(sliced)
                            : sliced,
                        ),
                      );
                    }),
                  )
              : // Bound compatibility snapshots so pre-pagination clients cannot materialize unlimited transcripts.
                threadManagement
                  .getThreadSnapshotWindow(input.threadId, {
                    rowLimit: THREAD_HISTORY_SNAPSHOT_ROW_LIMIT,
                    pruneOffWindowMessages,
                  })
                  .pipe(
                    Effect.map((snapshot) => {
                      const projected = projectThreadProjectionForWire(snapshot.projection);
                      const bounded = buildBoundedThreadProjection({
                        projection: omitCheckpointFiles
                          ? omitProjectionCheckpointFilesForWire(projected)
                          : projected,
                        snapshotSequence: snapshot.snapshotSequence,
                        pruneOffWindowMessages,
                      }).projection;
                      return input.fields !== undefined ? sliceProjection(bounded) : bounded;
                    }),
                  )
            ).pipe(
              Effect.mapError(
                (cause) =>
                  new OrchestrationV2GetThreadProjectionError({
                    threadId: input.threadId,
                    message: `Failed to load orchestration V2 thread ${input.threadId}`,
                    cause,
                  }),
              ),
            ),
          ),
        );
      },
      // What the shell already sent may be hidden after an access change (a revoked
      // Installation permission), so the stream restarts: the old one ends before a fresh
      // authoritative snapshot, and its live tail, take over. Subscribed before the first round.
      [ORCHESTRATION_V2_WS_METHODS.subscribeShell]: (input) =>
        Stream.unwrap(
          Effect.map(viewer.subscribeAccessChanges, (changes) =>
            Stream.concat(
              Stream.succeed(input),
              Stream.as(changes, withoutResumeCursor(input)),
            ).pipe(
              Stream.switchMap((round) => Stream.unwrap(subscribeOrchestrationV2Shell(round))),
            ),
          ),
        ),
      [ORCHESTRATION_V2_WS_METHODS.subscribeThread]: (input) =>
        Stream.unwrap(
          Effect.annotateCurrentSpan({ "orchestration_v2.thread_id": input.threadId }).pipe(
            Effect.andThen(threadViewers.view(input.threadId)),
            Effect.andThen(subscribeOrchestrationV2Thread(input, providers.preloadAdapter)),
          ),
        ).pipe(
          whileAllowed(ORCHESTRATION_V2_WS_METHODS.subscribeThread, input, (lost) =>
            Effect.fail(
              new OrchestrationV2GetThreadProjectionError({
                threadId: input.threadId,
                message: lost.message,
              }),
            ),
          ),
        ),
      [ORCHESTRATION_V2_WS_METHODS.subscribeCommandOutput]: (input) =>
        Stream.unwrap(
          Effect.annotateCurrentSpan({ "orchestration_v2.thread_id": input.threadId }).pipe(
            Effect.as(commandOutputHub.subscribe(input)),
          ),
        ).pipe(
          whileAllowed(ORCHESTRATION_V2_WS_METHODS.subscribeCommandOutput, input, (lost) =>
            Effect.fail(
              new OrchestrationV2CommandOutputError({
                threadId: input.threadId,
                message: lost.message,
              }),
            ),
          ),
        ),
    });
  }),
);

export const layerOrchestrationDispatchWsRpc = OrchestrationDispatchWsRpcGroup.toLayer(
  Effect.gen(function* () {
    const principal = yield* EnvironmentAuthenticatedPrincipal;
    const intakeContext = yield* Effect.context<
      | ThreadManagementService.ThreadManagementService
      | ThreadLaunchService.ThreadLaunchService
      | FileSystem.FileSystem
      | ServerConfig.ServerConfig
      | ServerSettings.ServerSettingsService
      | DocumentText.DocumentText
    >();
    const threadLaunch = yield* ThreadLaunchService.ThreadLaunchService;
    const startup = yield* ServerRuntimeStartup.ServerRuntimeStartup;
    return OrchestrationDispatchWsRpcGroup.of({
      [ORCHESTRATION_V2_WS_METHODS.dispatchCommand]: (command) =>
        Effect.annotateCurrentSpan({
          "orchestration_v2.command_id": command.commandId,
          "orchestration_v2.command_type": command.type,
          "orchestration_v2.thread_id":
            command.type === "thread.fork" || command.type === "thread.merge_back"
              ? command.targetThreadId
              : command.type === "delegated_task.request" ||
                  command.type === "delegated_task.wake-policy" ||
                  command.type === "delegated_task.completion-delivery.acknowledge" ||
                  command.type === "delegated_task.completion-delivery.dispose" ||
                  command.type === "thread.created.record"
                ? command.parentThreadId
                : command.threadId,
          ...(command.type === "thread.fork" || command.type === "thread.merge_back"
            ? { "orchestration_v2.source_thread_id": command.sourceThreadId }
            : {}),
        }).pipe(
          Effect.andThen(
            startup
              .enqueueCommand(
                (command.type === "prepared-run.retry"
                  ? threadLaunch.retryPreparation(command)
                  : ThreadMessageIntake.dispatchCommand(
                      ThreadManagementService.withCreationProvenance(command, {
                        createdBy: "user",
                        creationSource:
                          ("creationSource" in command ? command.creationSource : undefined) ??
                          "web",
                        ...(principal.userId === undefined
                          ? {}
                          : { ownerUserId: principal.userId }),
                      }),
                      {
                        managesProviders: principal.scopes.has(AuthProvidersManageScope),
                      },
                    )
                ).pipe(
                  Effect.provide(intakeContext),
                  Effect.provideService(
                    CanRememberProjectApproval,
                    principal.scopes.has(AuthSettingsWriteScope),
                  ),
                ),
              )
              .pipe(
                Effect.map((result) => ({ sequence: result.sequence })),
                Effect.mapError((cause) => {
                  if (cause._tag === "EnvironmentAuthorizationError") return cause;
                  const detail =
                    SpaceDirectory.spaceRefusalMessage(cause) ??
                    userFacingDispatchErrorMessage(cause);
                  return new OrchestrationV2DispatchCommandError({
                    commandId: command.commandId,
                    commandType: command.type,
                    message: detail ?? "Failed to dispatch orchestration V2 command",
                    ...(detail === undefined ? {} : { detail }),
                    cause,
                  });
                }),
              ),
          ),
        ),
    });
  }),
);

export const layerVcsStatusAndWorkspaceWsRpc = VcsStatusAndWorkspaceWsRpcGroup.toLayer(
  Effect.gen(function* () {
    const { workspaceCaller } = yield* connectionAccess;
    const vcsStatusBroadcaster = yield* VcsStatusBroadcaster.VcsStatusBroadcaster;
    const review = yield* ReviewService.ReviewService;
    const threadWorkspace = yield* currentThreadWorkspace;
    return VcsStatusAndWorkspaceWsRpcGroup.of({
      [WS_METHODS.subscribeVcsStatus]: (input) => vcsStatusBroadcaster.streamStatus(input),
      [WS_METHODS.reviewGetDiffPreview]: (input) => review.getDiffPreview(input),
      [WS_METHODS.projectsListEntries]: (input) =>
        threadWorkspace.listEntries(input, workspaceCaller),
    });
  }),
);

export const layerTerminalWsRpc = TerminalWsRpcGroup.toLayer(
  Effect.gen(function* () {
    const { whileAllowed, withoutHiddenThreads, workspaceCaller } = yield* connectionAccess;
    const threadWorkspace = yield* currentThreadWorkspace;
    const { terminals: terminalManager } = yield* EnvironmentExecutor.hubMachineWorkspaceRpc;
    const random = yield* SecureRandom.SecureRandom;
    // RPC client ids are only unique within one socket; terminals share viewers across sockets.
    const terminalViewerPrefix = yield* random.uuidV4();
    const terminalViewerId = (metadata: { readonly client: { readonly id: number } }) =>
      `${terminalViewerPrefix}:${metadata.client.id}`;
    return TerminalWsRpcGroup.of({
      [WS_METHODS.terminalOpen]: (input) => threadWorkspace.terminalOpen(input, workspaceCaller),
      [WS_METHODS.terminalAttach]: (input, metadata) =>
        threadWorkspace
          .terminalAttach(input, terminalViewerId(metadata), workspaceCaller)
          .pipe(whileAllowed(WS_METHODS.terminalAttach, input)),
      [WS_METHODS.terminalWrite]: (input, metadata) =>
        threadWorkspace.terminalWrite(input, terminalViewerId(metadata), workspaceCaller),
      [WS_METHODS.terminalResize]: (input, metadata) =>
        threadWorkspace.terminalResize(input, terminalViewerId(metadata), workspaceCaller),
      [WS_METHODS.terminalClear]: (input) => threadWorkspace.terminalClear(input, workspaceCaller),
      [WS_METHODS.terminalClose]: (input) => threadWorkspace.terminalClose(input, workspaceCaller),
      [WS_METHODS.terminalObserve]: (input) =>
        threadWorkspace
          .terminalObserve(input, workspaceCaller)
          .pipe(whileAllowed(WS_METHODS.terminalObserve, input)),
      [WS_METHODS.subscribeTerminalMetadata]: (_input) =>
        Stream.callback<TerminalMetadataStreamEvent>((queue) =>
          Effect.acquireRelease(
            terminalManager.subscribeMetadata((event) => Queue.offer(queue, event)),
            (unsubscribe) => Effect.sync(unsubscribe),
          ),
        ).pipe(
          Stream.mapEffect((event): Effect.Effect<ReadonlyArray<TerminalMetadataStreamEvent>> =>
            event.type === "snapshot"
              ? withoutHiddenThreads(event.terminals, (terminal) => terminal.threadId).pipe(
                  Effect.map((terminals) => [{ ...event, terminals }]),
                )
              : withoutHiddenThreads([event], (item) =>
                  item.type === "upsert" ? item.terminal.threadId : item.threadId,
                ),
          ),
          Stream.flatMap((events) => Stream.fromIterable(events)),
        ),
    });
  }),
);

export const layerWsRpc = (
  serverBrowser: ServerBrowser.ServerBrowser["Service"],
  reportProfiles: ServerBrowser.ProfileReporter,
  settingsClient: ServerSettings.SettingsClient,
  /** Set for a socket from this machine or over Tailscale: its uploads may pass the usual cap. */
  directFileAttachments?: ExecutionEnvironmentCapabilities["fileAttachments"],
) =>
  Layer.mergeAll(
    layerServerConfigWsRpc({ settingsClient, directFileAttachments }),
    // One connection, one session: its activity is this session's.
    Layer.unwrap(
      Effect.map(EnvironmentAuthenticatedPrincipal, (principal) =>
        layerServerLifecycleAndTelemetryWsRpc(principal.sessionId),
      ),
    ),
    layerAuthAccessWsRpc,
    layerOrchestrationReadWsRpc,
    layerOrchestrationDispatchWsRpc,
    layerVcsStatusAndWorkspaceWsRpc,
    layerTerminalWsRpc,
    Layer.effectContext(
      Effect.gen(function* () {
        const {
          principal,
          spaceVisibility,
          currentVisibility,
          whileAllowed,
          withoutHiddenThreads,
          workspaceCaller,
        } = yield* connectionAccess;
        const currentSessionId = principal.sessionId;
        const currentSpaceIds = Effect.map(currentVisibility, SpaceVisibility.spaceFilter);
        const sql = yield* SqlClient.SqlClient;
        const threadManagement = yield* ThreadManagementService.ThreadManagementService;
        const intakeContext = yield* Effect.context<
          | ThreadManagementService.ThreadManagementService
          | ThreadLaunchService.ThreadLaunchService
          | FileSystem.FileSystem
          | ServerConfig.ServerConfig
          | ServerSettings.ServerSettingsService
          | DocumentText.DocumentText
        >();
        const applicationEvents = yield* OrchestrationEventStore.OrchestrationEventStore;
        const projectStore = yield* ProjectStore.ProjectStoreV2;
        const spaceDirectory = yield* SpaceDirectory.SpaceDirectory;
        const projectService = yield* ProjectService.ProjectService;
        const managedFolders = yield* ManagedProjectFolders.ManagedProjectFolders;
        // Which Project or folder a Thread works in; `threadWorkspace` below is its files and terminals.
        const threadWorkspaceService = yield* ThreadWorkspaceService.ThreadWorkspaceService;
        const threadSearch = yield* ThreadSearch.ThreadSearch;

        const providerSessionsV2 = yield* ProviderSessionManager.ProviderSessionManagerV2;
        const mcpAppRequests = yield* McpAppRequests.McpAppRequests;
        const mcpSignIn = yield* McpSignIn.McpSignIn;
        const agentMcpServers = yield* AgentMcpServers.AgentMcpServers;
        const threadLaunch = yield* ThreadLaunchService.ThreadLaunchService;
        const threadViewers = yield* ThreadViewers.ThreadViewers;
        const providerSessionManager = yield* ProviderSessionManager.ProviderSessionManagerV2;
        const scheduledTasks = yield* ScheduledTasks.ScheduledTaskService;
        const homeWidgets = yield* HomeWidgets.HomeWidgetService;
        const workflows = yield* Workflows.Workflows;
        const workflowDefinitions = yield* WorkflowRuntime.WorkflowDefinitions;
        // The service's messages are built from its own attributes, so they are safe to send.
        const toWorkflowRequestError = (error: Workflows.WorkflowError) =>
          new WorkflowRequestError({ message: error.message });
        const secretRequests = yield* SecretRequests.SecretRequests;
        const vaults = yield* Vaults.Vaults;
        const spaceTools = yield* SpaceTools.SpaceTools;
        const mcpRegistry = yield* McpRegistry.McpRegistry;
        const secretProviderScopes = yield* SecretProviderScopes.SecretProviderScopes;
        const grants = yield* Grants.Grants;
        const effectiveVaults = yield* EffectiveVaults.EffectiveVaults;
        const feedbackStore = yield* FeedbackStore.FeedbackStore;
        const guestShares = yield* GuestShareService.GuestShareService;
        const pullRequests = yield* PullRequestService.PullRequestService;
        const issues = yield* IssueService.IssueService;
        const threadIssues = yield* ThreadIssueService.ThreadIssueService;
        const issueTrackers = yield* IssueTrackerConnections.IssueTrackerConnections;
        const reviewGuides = yield* PullRequestReviewGuideService.PullRequestReviewGuideService;
        const pullRequestSync = yield* PullRequestSyncReactor.PullRequestSyncReactor;
        const deviceService = yield* DeviceService.DeviceService;
        const orchestrationEngine = yield* Orchestrator.OrchestratorV2;
        const random = yield* SecureRandom.SecureRandom;
        const serverCommandId = (tag: string) =>
          random.uuidV4().pipe(
            Effect.orDie,
            Effect.map((id) => CommandId.make(`server:${tag}:${id}`)),
          );
        const resolvePullRequestSyncKey = (reference: PullRequestRef) =>
          reference.host !== undefined && reference.repository.includes("/")
            ? Effect.succeed(pullRequestSyncKey(reference))
            : projectService.getShell(reference.projectId).pipe(
                Effect.map((project) =>
                  pullRequestSyncKey(reference, Option.getOrUndefined(project)?.repositoryIdentity),
                ),
                Effect.orElseSucceed(() => null),
              );
        const usage = yield* UsageService.UsageService;
        const usageLimitSources = yield* UsageLimitSources.UsageLimitSources;
        const worktreeSetupTracker = yield* WorktreeSetupTracker.WorktreeSetupTracker;
        const projectCloneTracker = yield* ProjectCloneTracker.ProjectCloneTracker;
        const repositoryIdentityResolver =
          yield* RepositoryIdentityResolver.RepositoryIdentityResolver;
        const projectEnrichment = yield* ProjectEnrichmentService.ProjectEnrichmentService;
        const agentSessionScanner = yield* AgentSessionScanner.AgentSessionScanner;
        const agentSessionImporter = yield* AgentSessionImporter.AgentSessionImporter;
        const checkpointDiffQuery = yield* CheckpointDiffQuery.CheckpointDiffQuery;
        const nativeChildWork = yield* NativeChildWorkQuery.NativeChildWorkQuery;
        const externalLauncher = yield* ExternalLauncher.ExternalLauncher;
        const gitWorkflow = yield* GitWorkflowService.GitWorkflowService;
        const review = yield* ReviewService.ReviewService;
        const vcsProvisioning = yield* VcsProvisioningService.VcsProvisioningService;
        const vcsStatusBroadcaster = yield* VcsStatusBroadcaster.VcsStatusBroadcaster;
        // What has no Thread (metadata, port discovery) acts on the Hub machine.
        const { files: workspaceFileSystem, ports: portDiscovery } =
          yield* EnvironmentExecutor.hubMachineWorkspaceRpc;
        // Files, search, browse, terminals and previews of a Thread act on its Active environment.
        const threadWorkspace = yield* currentThreadWorkspace;
        const sharedFiles = yield* Effect.serviceOption(SharedFiles.SharedFiles);
        const withSharedFiles = <A>(
          run: (
            service: SharedFiles.SharedFiles["Service"],
            userId: UserId,
          ) => Effect.Effect<A, SharedFilesError>,
        ) =>
          Option.isNone(sharedFiles) || principal.userId === undefined
            ? Effect.fail(new SharedFilesError({ message: "This server has no shared files." }))
            : run(sharedFiles.value, principal.userId);
        const projectMemory = yield* Effect.serviceOption(ProjectMemory.ProjectMemory);
        const withProjectMemory = <A>(
          run: (
            service: ProjectMemory.ProjectMemory["Service"],
            userId: UserId,
          ) => Effect.Effect<A, ProjectMemoryError>,
        ) =>
          Option.isNone(projectMemory) || principal.userId === undefined
            ? Effect.fail(
                new ProjectMemoryError({ message: "This server keeps no Project memory." }),
              )
            : run(projectMemory.value, principal.userId);
        const hubPreviews = yield* Effect.serviceOption(HubPreviews.HubPreviews);
        const providerRegistry = yield* ProviderRegistry.ProviderRegistry;
        const providerInstances = yield* ProviderInstanceRegistry.ProviderInstanceRegistry;
        const acpRegistryCatalog = yield* AcpRegistrySupport.AcpRegistryCatalog;
        const acpRegistryRuntimeCoordinator =
          yield* AcpRegistryRuntimeCoordinator.AcpRegistryRuntimeCoordinator;
        const acpRegistrySessions = yield* AcpRegistrySessions.AcpRegistrySessions;
        const providerMaintenanceRunner =
          yield* ProviderMaintenanceRunner.ProviderMaintenanceRunner;
        const providerAuth = yield* ProviderAuthService.ProviderAuthService;
        const providerInstallation = yield* ProviderInstallation.ProviderInstallation;
        const config = yield* ServerConfig.ServerConfig;
        const storageCleanup = yield* StorageCleanup.StorageCleanup;
        const databaseStorage = yield* DatabaseStorage.DatabaseStorage;
        const serverSettings = yield* ServerSettings.ServerSettingsService;
        const startup = yield* ServerRuntimeStartup.ServerRuntimeStartup;
        const workspaceFolders = yield* WorkspaceFolders.WorkspaceFolders;
        const taskFolders = yield* TaskFolders.TaskFolders;
        const layoutCommandApprovalWrites =
          yield* LayoutCommandApprovalWrites.LayoutCommandApprovalWrites;
        const serverAuth = yield* EnvironmentAuth.EnvironmentAuth;
        const sourceControlDiscovery = yield* SourceControlDiscovery.SourceControlDiscovery;
        const secretCheck = yield* SecretCheck.SecretCheck;
        const otlpEndpointCheck = yield* OtlpEndpointCheck.OtlpEndpointCheck;
        const textGenerators = yield* TextGenerators.TextGenerators;
        const sourceControlRepositories =
          yield* SourceControlRepositoryService.SourceControlRepositoryService;
        const sourceControlSignIn = yield* SourceControlSignIn.SourceControlSignIn;
        const aiGateway = yield* AiGateway.AiGateway;
        const aiAccounts = yield* AiAccounts.AiAccounts;
        const aiAccountChoice = yield* Effect.serviceOption(AiAccountChoice.AiAccountChoice);
        /**
         * Spec 4 ticket 08: `thread.setAiAccount` is a `thread.model-selection.set` (same provider
         * instance: the gateway routes the next request to it) or a `provider.switch` (another: the
         * context handoff), sent through the Thread door like any command; it decides nothing.
         */
        const setThreadAiAccount = Effect.fn("ws.setThreadAiAccount")(function* (
          input: ThreadSetAiAccountInput,
        ) {
          const refused = (cause: unknown) => {
            let current: unknown = cause;
            for (let depth = 0; depth < 4 && current !== undefined; depth += 1) {
              if (isAiAccountChoiceError(current)) return current;
              current = (current as { readonly cause?: unknown } | null)?.cause;
            }
            const message = SpaceDirectory.spaceRefusalMessage(cause);
            return new AiAccountError({
              reason: message === undefined ? "unavailable" : "forbidden",
              message: message ?? "Could not switch this Thread's AI account.",
            });
          };
          const projection = yield* threadManagement
            .getThreadRecords(input.threadId, [])
            .pipe(Effect.mapError(refused));
          const current = projection.thread.modelSelection;
          const instanceId = input.instanceId ?? current.instanceId;
          const model = input.model ?? current.model;
          const sameInstance = instanceId === current.instanceId;
          if (
            sameInstance &&
            current.aiAccountId === input.aiAccountId &&
            current.model === model
          ) {
            return { change: "unchanged" as const };
          }
          const modelSelection = {
            ...(sameInstance ? current : {}),
            instanceId,
            model,
            aiAccountId: input.aiAccountId,
          };
          const commandId = yield* serverCommandId("set-ai-account");
          yield* startup
            .enqueueCommand(
              threadManagement.dispatch(
                sameInstance
                  ? {
                      type: "thread.model-selection.set",
                      commandId,
                      threadId: input.threadId,
                      modelSelection,
                    }
                  : {
                      type: "provider.switch",
                      commandId,
                      threadId: input.threadId,
                      modelSelection,
                    },
              ),
            )
            .pipe(Effect.mapError(refused));
          return { change: sameInstance ? ("routing" as const) : ("handoff" as const) };
        });
        const aiUsage = yield* AiUsage.AiUsage;
        const withGatewayUsage = withHubGatewayUsage(usage, aiUsage);
        const aiGatewayKeys = yield* AiGatewayKeys.AiGatewayKeys;
        const accessKeys = yield* AccessKeys.AccessKeys;
        const makitaAccount = yield* MakitaAccount.MakitaAccount;
        const makitaPermissions = yield* MakitaPermissions.MakitaPermissions;
        const makitaConfigs = yield* MakitaConfigs.MakitaConfigs;
        const makitaTasks = yield* Effect.serviceOption(MakitaTasks.MakitaTasks);
        const makitaRepoAdd = yield* MakitaRepoAdd.MakitaRepoAdd;
        const makitaActivity = yield* MakitaActivity.MakitaActivity;
        const githubIdentities = yield* GitHubIdentities.GitHubIdentities;
        const withPullRequestViewer = pullRequests.withRoutingCredential;
        // The panel's reads for a pull request the user opened go out during a rate-limit pause.
        const openedPullRequestRead = Effect.provideService(
          SourceControlRateLimit.Interactive,
          true,
        );
        const processDiagnostics = yield* ProcessDiagnostics.ProcessDiagnostics;
        const triage = yield* TriageService.TriageService;
        const hostResources = yield* HostResources.HostResources;
        const processResourceMonitor = yield* ProcessResourceMonitor.ProcessResourceMonitor;
        // Webhook URLs start agents; expose them only to operate-scoped sessions while keeping tasks readable.
        const withVisibleWebhookUrls = (result: ScheduledTaskListResult): ScheduledTaskListResult =>
          principal.scopes.has(AuthOrchestrationOperateScope)
            ? result
            : {
                ...result,
                tasks: result.tasks.map(({ webhook: _webhook, ...task }) => task),
              };
        // A task names its Project and Thread and carries its prompt: show only visible ones.
        const visibleScheduledTasks = Effect.fn("ws.scheduledTasks.visible")(function* (
          result: ScheduledTaskListResult,
        ) {
          const tasks = yield* ScheduledTaskVisibility.visibleScheduledTasks(
            {
              visibility: yield* currentVisibility,
              userId: principal.userId,
              spaceVisibility: Effect.succeed(spaceVisibility),
            },
            result.tasks,
          );
          return { ...result, tasks };
        });
        // Ids of Threads this viewer may not see are dropped, so they answer like unknown ones.
        const visibleThreadIdsOf = Effect.fn("ws.visibleThreadIdsOf")(function* (
          threadIds: ReadonlyArray<ThreadId>,
        ) {
          const visibility = yield* currentVisibility;
          if (visibility.all || threadIds.length === 0) return threadIds;
          const visible = yield* spaceVisibility.visibleThreadIds(visibility, threadIds);
          return threadIds.filter((threadId) => visible.has(threadId));
        });
        // The Hub's listening servers: the Owner sees all; anyone else only those of Threads they
        // may work (a server no Thread started is the Hub's own, so not theirs to see or stop).
        const ownLocalServers = Effect.fn("ws.ownLocalServers")(function* (
          servers: ReadonlyArray<DiscoveredLocalServer>,
        ) {
          if ((yield* currentVisibility).all) return servers;
          const threadOf = (server: DiscoveredLocalServer) =>
            server.terminal?.threadId ?? server.agent?.threadId ?? null;
          const attributed = servers.filter((server) => threadOf(server) !== null);
          return yield* withoutHiddenThreads(attributed, (server) => threadOf(server)!);
        });

        // The Hub's devices as this connection's User sees them (`DeviceAccess`).
        const deviceViewer = Effect.map(currentVisibility, (visibility) => ({
          visibility,
          userId: principal.userId,
          spaceVisibility,
        }));
        const deviceStateForViewer = (state: DeviceServiceState) =>
          Effect.flatMap(deviceViewer, (viewer) => DeviceAccess.deviceStateFor(viewer, state));

        // Where this connection's User may clone (`CloneDestination`), read afresh each time.
        const requireCloneDestination = (
          destinationPath: string,
          options?: { readonly asProject?: boolean },
        ) =>
          currentVisibility.pipe(
            Effect.flatMap((visibility) =>
              CloneDestination.requireCloneDestination(
                { visibility, userId: principal.userId },
                destinationPath,
                {
                  spaceVisibility: Effect.succeed(spaceVisibility),
                  projectsRoot: Effect.succeed(managedFolders.namedProjectsRoot),
                },
                options,
              ),
            ),
          );
        // A clone in progress is its starter's (and the Owner's) to cancel or retry and to follow,
        // with those of Projects the User sees.
        const mayActOnClone = Effect.fn("ws.mayActOnClone")(function* (projectId: ProjectId) {
          if ((yield* currentVisibility).all) return true;
          const startedBy = yield* projectCloneTracker.startedBy;
          return startedBy.has(projectId) && startedBy.get(projectId) === principal.userId;
        });
        // A retry first clears the old checkout, so its folder is asked about again before that.
        const retryClone = Effect.fn("ws.retryClone")(function* (projectId: ProjectId) {
          const clone = yield* projectCloneTracker.get(projectId);
          if (clone === null) return false;
          yield* requireCloneDestination(clone.destinationPath);
          return yield* projectCloneTracker.retry(projectId);
        });
        const visibleClones = Effect.fn("ws.visibleClones")(function* (
          snapshots: ReadonlyArray<ProjectCloneSnapshot>,
        ) {
          const visibility = yield* currentVisibility;
          if (visibility.all || snapshots.length === 0) return snapshots;
          const startedBy = yield* projectCloneTracker.startedBy;
          const visible = yield* spaceVisibility.visibleProjectIds(
            visibility,
            snapshots.map((snapshot) => snapshot.projectId),
          );
          return snapshots.filter(
            (snapshot) =>
              visible.has(snapshot.projectId) ||
              (principal.userId !== undefined &&
                startedBy.get(snapshot.projectId) === principal.userId),
          );
        });

        // Provider sessions found on the Hub's disk: only those in a folder the User may read, and
        // none naming a Project they do not see.
        const readableAgentSessions = Effect.fn("ws.readableAgentSessions")(function* (
          result: AgentSessionScanResult,
        ) {
          const visibility = yield* currentVisibility;
          if (visibility.all) return result;
          const visibleProjects = yield* spaceVisibility.visibleProjectIds(
            visibility,
            result.candidates.flatMap((candidate) =>
              candidate.projectId === undefined ? [] : [candidate.projectId],
            ),
          );
          const readable = yield* Effect.forEach(result.candidates, (candidate) =>
            candidate.projectId !== undefined && !visibleProjects.has(candidate.projectId)
              ? Effect.succeed(false)
              : spaceVisibility.mayReadDirectory(visibility, candidate.path),
          );
          return {
            ...result,
            candidates: result.candidates.filter((_, index) => readable[index]),
          };
        });

        const projectCommands = projectCommandsForScopes([...principal.scopes]);
        const authorizeEffect = <A, E, R>(
          requiredScope: AuthEnvironmentScope,
          effect: Effect.Effect<A, E, R>,
        ): Effect.Effect<A, E | EnvironmentAuthorizationError, R> =>
          principal.scopes.has(requiredScope)
            ? effect
            : Effect.fail(rpcAuthorizationError(requiredScope));

        const listAcpRegistryProviders = Effect.fn("ws.acpRegistry.listProviders")(function* (
          input: AcpRegistryListProvidersInput,
        ) {
          const project = yield* acpRegistrySessions.project(input.projectId);
          const { instance, manager } = yield* acpRegistrySessions.sessionManager(input.instanceId);
          const snapshot = yield* instance.snapshot.getSnapshot;
          if (snapshot.configurableProviders !== true) {
            return yield* new AcpRegistryOperationError({
              reason: "providers_unsupported",
              message: "The ACP agent does not advertise provider configuration.",
            });
          }
          return yield* manager.listProviders(project.workspaceRoot);
        });

        const setAcpRegistryProvider = Effect.fn("ws.acpRegistry.setProvider")(function* (
          input: AcpRegistrySetProviderInput,
        ) {
          const project = yield* acpRegistrySessions.project(input.projectId);
          const { manager } = yield* acpRegistrySessions.sessionManager(input.instanceId);
          if (input.headers !== undefined && Object.keys(input.headers).length > 32) {
            return yield* new AcpRegistryOperationError({
              reason: "provider_configuration_failed",
              message: "ACP provider configuration accepts at most 32 headers.",
            });
          }
          const listed = yield* manager.listProviders(project.workspaceRoot);
          const provider = listed.providers.find(
            (candidate) => candidate.providerId === input.providerId,
          );
          if (provider === undefined || !provider.supported.includes(input.apiType)) {
            return yield* new AcpRegistryOperationError({
              reason: "provider_configuration_failed",
              message: `Provider ${input.providerId} does not support ${input.apiType}.`,
            });
          }
          yield* providerSessionManager.closeInstance(input.instanceId).pipe(
            Effect.mapError(
              (cause) =>
                new AcpRegistryOperationError({
                  reason: "provider_configuration_failed",
                  message: "Could not stop live sessions before updating the ACP provider.",
                  cause,
                }),
            ),
          );
          yield* manager.setProvider({
            cwd: project.workspaceRoot,
            providerId: input.providerId,
            apiType: input.apiType,
            baseUrl: input.baseUrl,
            ...(input.headers === undefined ? {} : { headers: input.headers }),
          });
          yield* providerRegistry.refreshInstance(input.instanceId);
          return { configured: true } as const;
        });

        const disableAcpRegistryProvider = Effect.fn("ws.acpRegistry.disableProvider")(function* (
          input: AcpRegistryDisableProviderInput,
        ) {
          const project = yield* acpRegistrySessions.project(input.projectId);
          const { manager } = yield* acpRegistrySessions.sessionManager(input.instanceId);
          const listed = yield* manager.listProviders(project.workspaceRoot);
          const provider = listed.providers.find(
            (candidate) => candidate.providerId === input.providerId,
          );
          if (provider === undefined || provider.required) {
            return yield* new AcpRegistryOperationError({
              reason: "provider_configuration_failed",
              message:
                provider === undefined
                  ? `Provider ${input.providerId} was not advertised by the ACP agent.`
                  : `Provider ${input.providerId} is required and cannot be disabled.`,
            });
          }
          yield* providerSessionManager.closeInstance(input.instanceId).pipe(
            Effect.mapError(
              (cause) =>
                new AcpRegistryOperationError({
                  reason: "provider_configuration_failed",
                  message: "Could not stop live sessions before disabling the ACP provider.",
                  cause,
                }),
            ),
          );
          yield* manager.disableProvider({
            cwd: project.workspaceRoot,
            providerId: input.providerId,
          });
          yield* providerRegistry.refreshInstance(input.instanceId);
          return { disabled: true } as const;
        });
        const refreshStatusForCwd = (cwd: string) => refreshGitStatus(vcsStatusBroadcaster, cwd);
        // What a clone into a new Project runs, whoever asks for it (here, or Makita ticket 21).
        const cloneHookDeps = {
          projectService,
          repositoryIdentityResolver,
          projectEnrichment,
          refreshGitStatus: refreshStatusForCwd,
          verifyDestination: (destinationPath: string) => requireCloneDestination(destinationPath),
        };
        // Makita ticket 21: a repository cloned as a new Project of a Space, for this session's
        // User, into a folder they may root a Project in, as projectClone.start would.
        const makitaCloner: MakitaRepoAdd.MakitaProjectCloner = (target) =>
          CloneIntoSpace.cloneIntoSpace(
            {
              tracker: projectCloneTracker,
              hooks: cloneHookDeps,
              projectsRoot: managedFolders.namedProjectsRoot,
              requireDestination: (destinationPath) =>
                requireCloneDestination(destinationPath, { asProject: true }),
            },
            target,
          ).pipe(
            Effect.mapError(
              (error) =>
                new MakitaError({
                  reason: "invalid",
                  message: CloneIntoSpace.cloneFailureMessage(error),
                }),
            ),
          );

        const getOrchestrationV2ArchivedShellSnapshot = Effect.fn(
          "ws.orchestrationV2.getArchivedShellSnapshot",
        )(
          function* (input: OrchestrationV2GetArchivedShellSnapshotInput) {
            const visibility = yield* currentVisibility;
            const { threads, projects, snapshotSequence } = yield* loadShellSnapshotParts({
              sql,
              readThreads: threadManagement.readShellSnapshot({
                location: "archive",
                spaceIds: SpaceVisibility.spaceFilter(visibility),
              }),
              listProjects: projectStore
                .listShells()
                .pipe(
                  Effect.map((all) =>
                    all.filter((project) => SpaceVisibility.seesProject(visibility, project)),
                  ),
                ),
              latestSequence: applicationEvents.latestApplicationSequence,
            });
            const enriched = yield* enrichProjectShells(projects);
            return {
              schemaVersion: threads.schemaVersion,
              snapshotSequence,
              projects: enriched.projects,
              threads: threads.archivedThreads,
              ...(input.compactShell === true ? { compactShell: true as const } : {}),
              ...(input.compactIds === true ? { idTable: true as const } : {}),
            } as const;
          },
          Effect.mapError(
            (cause) =>
              new OrchestrationV2GetShellSnapshotError({
                message: "Failed to load archived thread snapshot",
                cause,
              }),
          ),
        );

        // Pull Request listings that name no Project read every Project; narrow them to the visible
        // ones (the middleware already refused any it named that the viewer cannot see).
        const withVisibleProjectIds = Effect.fn("ws.pullRequests.withVisibleProjectIds")(function* <
          I extends {
            readonly projectId?: ProjectId | undefined;
            readonly projectIds?: ReadonlyArray<ProjectId> | undefined;
          },
        >(input: I) {
          const visibility = yield* currentVisibility;
          if (visibility.all || input.projectId !== undefined) return input;
          const visible = (yield* projectStore.listShells().pipe(Effect.orDie)).flatMap((project) =>
            SpaceVisibility.seesProject(visibility, project) ? [project.id] : [],
          );
          const projectIds =
            input.projectIds === undefined
              ? visible
              : input.projectIds.filter((projectId) => visible.includes(projectId));
          return { ...input, projectIds };
        });

        // Issues are read with the Hub's tracker credentials: a viewer who does not see every Space
        // gets nothing of the Projects it does not see (null: it sees them all).
        const requireOwnHubThread = Effect.fn("ws.secrets.requireOwnHubThread")(function* (
          threadId: ThreadId,
        ) {
          const work = yield* spaceVisibility.claimWork(
            yield* currentVisibility,
            principal.userId,
            threadId,
            { drafts: false },
          );
          const onHub = yield* spaceVisibility.hubThreadFolder(threadId);
          if (work !== "allowed" || Option.isNone(onHub)) {
            return yield* new SecretRequestError({ reason: "not_permitted" });
          }
        });
        const hiddenProjectIds = Effect.fn("ws.issues.hiddenProjectIds")(function* () {
          const visibility = yield* currentVisibility;
          if (visibility.all) return null;
          return (yield* projectStore.listShells().pipe(Effect.orDie)).flatMap((project) =>
            SpaceVisibility.seesProject(visibility, project) ? [] : [project.id],
          );
        });
        const withoutHiddenIssueProjects = Effect.fn("ws.issues.withoutHiddenProjects")(function* (
          input: IssueListInput,
        ) {
          if (input.projectId !== undefined) return input;
          const hidden = yield* hiddenProjectIds();
          if (hidden === null || hidden.length === 0) return input;
          return { ...input, excludeProjectIds: [...(input.excludeProjectIds ?? []), ...hidden] };
        });
        /** A tracker binding of a Project the viewer does not see is left out, as the Project is. */
        const withoutHiddenBindings = <B>(
          bindings: Readonly<Record<ProjectId, B>>,
          hidden: ReadonlySet<string>,
        ) =>
          Object.fromEntries(
            Object.entries(bindings).filter(([projectId]) => !hidden.has(projectId)),
          ) as Readonly<Record<ProjectId, B>>;

        const mutateProject = Effect.fn("ws.projects.mutate")(function* (
          mutation: ProjectMutation,
        ) {
          return yield* mutateProjectWithClone(
            projectService,
            projectCloneTracker,
            mutation,
            principal.userId,
          );
        });

        const handlers = RemainingWsRpcGroup.of({
          [WS_METHODS.issuesList]: (input) =>
            withoutHiddenIssueProjects(input).pipe(Effect.flatMap(issues.list)),
          [WS_METHODS.issuesSummaries]: (input) => issues.summaries(input),
          [WS_METHODS.issuesDetail]: (input) => issues.detail(input),
          [WS_METHODS.issuesComments]: (input) => issues.comments(input),
          [WS_METHODS.issuesTemplates]: (input) => issues.templates(input),
          [WS_METHODS.issuesCandidates]: (input) => issues.candidates(input),
          [WS_METHODS.issuesLinkedThreads]: (input) =>
            threadIssues.linkedThreads(input).pipe(
              Effect.flatMap(({ threads }) =>
                visibleThreadIdsOf(threads.map((thread) => thread.id)).pipe(
                  Effect.map((visible) => ({
                    threads: threads.filter((thread) => visible.includes(thread.id)),
                  })),
                ),
              ),
            ),
          [WS_METHODS.issuesCreate]: (input) => issues.create(input),
          [WS_METHODS.issuesComment]: (input) => issues.comment(input),
          [WS_METHODS.issuesUpdate]: (input) => issues.update(input),
          [WS_METHODS.issuesSetState]: (input) => issues.setState(input),
          [WS_METHODS.issuesReact]: (input) => issues.react(input),
          [WS_METHODS.issueTrackersList]: () =>
            Effect.all([issueTrackers.list, hiddenProjectIds()]).pipe(
              Effect.map(([list, hidden]) => {
                if (hidden === null || hidden.length === 0) return list;
                const hiddenIds = new Set<string>(hidden);
                return {
                  ...list,
                  bindings: withoutHiddenBindings(list.bindings, hiddenIds),
                  ...(list.accountBindings === undefined
                    ? {}
                    : { accountBindings: withoutHiddenBindings(list.accountBindings, hiddenIds) }),
                };
              }),
            ),
          [WS_METHODS.issueTrackersConnect]: (input) => issueTrackers.connect(input),
          [WS_METHODS.issueTrackersBindProject]: (input) => issueTrackers.bindProject(input),
          [ORCHESTRATION_V2_WS_METHODS.stopWorkflow]: (input) =>
            threadManagement.stopWorkflow(input),
          [ORCHESTRATION_V2_WS_METHODS.forceStopThread]: (input) =>
            threadManagement.forceStopThread(input),
          [ORCHESTRATION_V2_WS_METHODS.getWorkflowScript]: (input) =>
            threadManagement.getWorkflowScript(input),
          [ORCHESTRATION_V2_WS_METHODS.getNativeChildWork]: (input) =>
            nativeChildWork.getNativeChildWork(input),
          [ORCHESTRATION_V2_WS_METHODS.getTurnItem]: (input) =>
            threadManagement.getTurnItem(input).pipe(
              Effect.mapError(
                (cause) =>
                  new OrchestrationV2GetThreadProjectionError({
                    threadId: input.threadId,
                    message: "Failed to load turn item",
                    cause,
                  }),
              ),
            ),
          [ORCHESTRATION_V2_WS_METHODS.getTurnDiff]: (input) =>
            checkpointDiffQuery.getTurnDiff(input).pipe(
              Effect.mapError(
                (cause) =>
                  new OrchestrationGetTurnDiffError({
                    message: "Failed to load turn diff",
                    cause,
                  }),
              ),
            ),
          [ORCHESTRATION_V2_WS_METHODS.getFullThreadDiff]: (input) =>
            checkpointDiffQuery.getFullThreadDiff(input).pipe(
              Effect.mapError(
                (cause) =>
                  new OrchestrationGetFullThreadDiffError({
                    message: "Failed to load full thread diff",
                    cause,
                  }),
              ),
            ),
          [ORCHESTRATION_V2_WS_METHODS.searchThread]: (input) =>
            resolveSearchThreadInput(input).pipe(
              Effect.flatMap((resolved) => threadManagement.searchThread(resolved)),
              Effect.mapError((cause) => new OrchestrationV2SearchThreadError({ cause })),
            ),
          [ORCHESTRATION_V2_WS_METHODS.searchThreadStream]: (input) =>
            Stream.unwrap(
              resolveSearchThreadInput(input).pipe(
                Effect.map((resolved) => threadManagement.searchThreadStream(resolved)),
              ),
            ).pipe(Stream.mapError((cause) => new OrchestrationV2SearchThreadError({ cause }))),
          [ORCHESTRATION_V2_WS_METHODS.searchThreads]: (input) =>
            currentSpaceIds.pipe(
              Effect.flatMap((spaceIds) =>
                ThreadSearch.searchThreadsWithOlderSettledRows({
                  request: input,
                  spaceIds,
                  search: threadSearch.search,
                  searchOlderSettled: threadSearch.searchOlderSettled,
                  sql,
                  readThreads: (threadIds) =>
                    threadManagement.readShellSnapshot({ location: "active", threadIds, spaceIds }),
                  latestSequence: applicationEvents.latestApplicationSequence,
                }),
              ),
              Effect.mapError(
                (cause) =>
                  new OrchestrationSearchThreadsError({
                    message: "Failed to search threads",
                    cause,
                  }),
              ),
            ),
          [ORCHESTRATION_V2_WS_METHODS.getArchivedShellSnapshot]: (input) =>
            getOrchestrationV2ArchivedShellSnapshot(input),
          [ORCHESTRATION_V2_WS_METHODS.getThreadLinkMetadata]: (input) =>
            visibleThreadIdsOf(input.threadIds).pipe(
              Effect.flatMap((threadIds) => threadManagement.getThreadLinkMetadata(threadIds)),
              Effect.mapError(
                (cause) =>
                  new OrchestrationV2GetShellSnapshotError({
                    message: "Failed to load thread link metadata",
                    cause,
                  }),
              ),
            ),
          [ORCHESTRATION_V2_WS_METHODS.getThreadTitles]: (input) =>
            visibleThreadIdsOf(input.threadIds).pipe(
              Effect.flatMap((threadIds) => threadManagement.getThreadTitles(threadIds)),
              Effect.mapError(
                (cause) =>
                  new OrchestrationV2GetShellSnapshotError({
                    message: "Failed to load thread titles",
                    cause,
                  }),
              ),
            ),
          [ORCHESTRATION_V2_WS_METHODS.getOlderSettledThreads]: (input) =>
            currentSpaceIds.pipe(
              Effect.flatMap((spaceIds) =>
                loadOlderSettledThreadsPage({
                  sql,
                  listThreads: threadManagement.listOlderSettledThreads({ ...input, spaceIds }),
                  readThreads: (threadIds) =>
                    threadManagement.readShellSnapshot({ location: "active", threadIds, spaceIds }),
                  latestSequence: applicationEvents.latestApplicationSequence,
                }),
              ),
              Effect.map((page) => ({
                ...page,
                ...(input.compactShell === true ? { compactShell: true as const } : {}),
                ...(input.compactIds === true ? { idTable: true as const } : {}),
              })),
              Effect.mapError(
                (cause) =>
                  new OrchestrationV2GetShellSnapshotError({
                    message: "Failed to load older settled threads",
                    cause,
                  }),
              ),
            ),
          [ORCHESTRATION_V2_WS_METHODS.getWorktreeThreadIds]: (input) =>
            taskFolders.worktreeThreadIds(input.worktreePath).pipe(
              Effect.flatMap(visibleThreadIdsOf),
              Effect.map((threadIds) => ({ threadIds })),
              Effect.mapError(
                (cause) =>
                  new OrchestrationV2GetShellSnapshotError({
                    message: "Failed to load the worktree's threads",
                    cause,
                  }),
              ),
            ),
          [ORCHESTRATION_V2_WS_METHODS.launchThread]: (input) =>
            Effect.annotateCurrentSpan({
              "orchestration_v2.command_id": input.commandId,
              "orchestration_v2.project_id": input.projectId,
            }).pipe(
              Effect.andThen(
                startup
                  .enqueueCommand(
                    Effect.gen(function* () {
                      const projectCheckStartedAt =
                        input.workspaceStrategy.type === "worktree" &&
                        input.workspaceStrategy.baseRef === undefined
                          ? DateTime.formatIso(yield* DateTime.now)
                          : undefined;
                      const workspaceStrategy =
                        yield* threadLaunch.resolveClientWorkspaceStrategy(input);
                      yield* threadLaunch.checkWorktreeBase({
                        commandId: input.commandId,
                        projectId: input.projectId,
                        workspaceStrategy,
                        ...(input.environmentId === undefined
                          ? {}
                          : { activeEnvironmentId: input.environmentId }),
                      });
                      return yield* ThreadMessageIntake.launchThread({
                        ...(projectCheckStartedAt && { projectCheckStartedAt }),
                        commandId: input.commandId,
                        ...(principal.userId === undefined
                          ? {}
                          : { ownerUserId: principal.userId }),
                        ...(input.spaceId === undefined ? {} : { spaceId: input.spaceId }),
                        ...(input.threadId === undefined ? {} : { threadId: input.threadId }),
                        ...(input.reuseExistingThread === undefined
                          ? {}
                          : { reuseExistingThread: input.reuseExistingThread }),
                        projectId: input.projectId,
                        title: input.title,
                        ...(input.generateTitle === undefined
                          ? {}
                          : { generateTitle: input.generateTitle }),
                        modelSelection: input.modelSelection,
                        runtimeMode: input.runtimeMode,
                        interactionMode: input.interactionMode,
                        workspaceStrategy,
                        ...(input.environmentId === undefined
                          ? {}
                          : { activeEnvironmentId: input.environmentId }),
                        ...(input.group === undefined ? {} : { group: input.group }),
                        ...(input.initialMessage === undefined
                          ? {}
                          : {
                              initialMessage: {
                                ...(input.initialMessage.messageId === undefined
                                  ? {}
                                  : { messageId: input.initialMessage.messageId }),
                                text: input.initialMessage.text,
                                attachments: input.initialMessage.attachments,
                                ...(input.initialMessage.context === undefined
                                  ? {}
                                  : { context: input.initialMessage.context }),
                              },
                            }),
                        createdBy: "user",
                        creationSource: input.creationSource ?? "web",
                      });
                    }).pipe(Effect.provide(intakeContext)),
                  )
                  .pipe(
                    Effect.map((result) => ({
                      ...result,
                      projection: projectThreadProjectionForWire(result.projection),
                    })),
                    Effect.catchTags({
                      AttachmentClaimError: (cause) =>
                        new OrchestrationV2ThreadLaunchError({
                          commandId: input.commandId,
                          projectId: input.projectId,
                          message: cause.message,
                          cause,
                        }),
                      ThreadLaunchError: (cause) =>
                        new OrchestrationV2ThreadLaunchError({
                          commandId: input.commandId,
                          projectId: input.projectId,
                          message:
                            SpaceDirectory.spaceRefusalMessage(cause) ??
                            EnvironmentRegistry.environmentRefusalMessage(cause) ??
                            "Failed to launch thread",
                          cause,
                          ...(isOrchestratorThreadAlreadyExistsError(cause.cause)
                            ? { threadIdTaken: true as const }
                            : {}),
                        }),
                      ServerRuntimeStartupError: (cause) =>
                        new OrchestrationV2ThreadLaunchError({
                          commandId: input.commandId,
                          projectId: input.projectId,
                          message: "Failed to launch thread",
                          cause,
                        }),
                      ThreadManagementProviderInstanceDisabledError: (cause) =>
                        new OrchestrationV2ThreadLaunchError({
                          commandId: input.commandId,
                          projectId: input.projectId,
                          message: cause.message,
                          cause,
                        }),
                      ThreadLaunchBaseRefError: (cause) =>
                        new OrchestrationV2ThreadLaunchError({
                          commandId: input.commandId,
                          projectId: input.projectId,
                          message: cause.message,
                          cause,
                        }),
                      ThreadLaunchBaseRefRequiredError: (cause) =>
                        new OrchestrationV2ThreadLaunchError({
                          commandId: input.commandId,
                          projectId: input.projectId,
                          message: cause.message,
                          cause,
                        }),
                      ThreadLaunchBranchExistsError: (cause) =>
                        new OrchestrationV2ThreadLaunchError({
                          commandId: input.commandId,
                          projectId: input.projectId,
                          message: cause.message,
                          cause,
                        }),
                      ThreadLaunchBranchConflictError: (cause) =>
                        new OrchestrationV2ThreadLaunchError({
                          commandId: input.commandId,
                          projectId: input.projectId,
                          message: cause.message,
                          cause,
                        }),
                      ThreadLaunchNotRepositoryError: (cause) =>
                        new OrchestrationV2ThreadLaunchError({
                          commandId: input.commandId,
                          projectId: input.projectId,
                          message: cause.message,
                          cause,
                        }),
                      ThreadLaunchRepositoryUnusableError: (cause) =>
                        new OrchestrationV2ThreadLaunchError({
                          commandId: input.commandId,
                          projectId: input.projectId,
                          message: cause.message,
                          cause,
                        }),
                      TaskFolderError: (cause) =>
                        new OrchestrationV2ThreadLaunchError({
                          commandId: input.commandId,
                          projectId: input.projectId,
                          message: cause.message,
                          cause,
                        }),
                    }),
                  ),
              ),
            ),
          [ORCHESTRATION_V2_WS_METHODS.subscribePromptSuggestion]: (input) =>
            providerSessionManager
              .subscribePromptSuggestion(input.threadId)
              .pipe(whileAllowed(ORCHESTRATION_V2_WS_METHODS.subscribePromptSuggestion, input)),
          [WS_METHODS.workflowsSubscribe]: (input) =>
            input.changes === true ? workflows.watch : Workflows.wholeLists(workflows.watch),
          [WS_METHODS.workflowsCounts]: (_input) => workflows.counts,
          [WS_METHODS.workflowsGet]: (input) =>
            workflows.get(input.runId).pipe(Effect.mapError(toWorkflowRequestError)),
          [WS_METHODS.workflowsAbout]: (input) =>
            workflows.about(input).pipe(Effect.mapError(toWorkflowRequestError)),
          [WS_METHODS.workflowsAnswer]: (input) =>
            serverAuth
              .listClientSessions({
                sessionId: currentSessionId,
                ...(principal.userId === undefined ? {} : { userId: principal.userId }),
              })
              .pipe(
                Effect.map((sessions) =>
                  EnvironmentAuth.clientSessionLabel(
                    sessions.find((session) => session.current)?.client,
                  ),
                ),
                Effect.orElseSucceed(() => EnvironmentAuth.clientSessionLabel(undefined)),
                // The label names it to others; the session tells its own client the answer is its own.
                Effect.map((label) => ({ label, sessionId: currentSessionId })),
                Effect.flatMap((answeredBy) =>
                  workflows.answer(
                    input.runId,
                    input.name,
                    {
                      choice: input.choice,
                      ...(input.reason === undefined ? {} : { reason: input.reason }),
                    },
                    answeredBy,
                  ),
                ),
                Effect.mapError(toWorkflowRequestError),
              ),
          [WS_METHODS.workflowsResume]: (input) =>
            workflows.resume(input.runId).pipe(Effect.mapError(toWorkflowRequestError)),
          [WS_METHODS.workflowsCancel]: (input) =>
            workflows
              .cancel(input.runId, input.reason)
              .pipe(Effect.mapError(toWorkflowRequestError)),
          [WS_METHODS.workflowsGetDefinition]: (_input) => workflowDefinitions.read,
          [WS_METHODS.workflowsSaveDefinition]: (input) =>
            workflowDefinitions.save(input.name, input.source),
          [WS_METHODS.workflowsDeleteDefinition]: (input) => workflowDefinitions.remove(input.name),
          [WS_METHODS.scheduledTasksSubscribe]: (_input) =>
            scheduledTasks
              .subscribeList()
              .pipe(Stream.map(withVisibleWebhookUrls), Stream.mapEffect(visibleScheduledTasks)),
          [WS_METHODS.scheduledTasksUpsert]: (input) => scheduledTasks.upsert(input),
          [WS_METHODS.scheduledTasksSetEnabled]: (input) =>
            Effect.annotateCurrentSpan({ "scheduled_task.id": input.id }).pipe(
              Effect.andThen(scheduledTasks.setEnabled(input)),
            ),
          [WS_METHODS.scheduledTasksDelete]: (input) =>
            Effect.annotateCurrentSpan({ "scheduled_task.id": input.id }).pipe(
              Effect.andThen(scheduledTasks.delete(input)),
            ),
          [WS_METHODS.scheduledTasksRunNow]: (input) =>
            Effect.annotateCurrentSpan({ "scheduled_task.id": input.id }).pipe(
              Effect.andThen(scheduledTasks.runNow(input)),
            ),
          [WS_METHODS.scheduledTasksRotateWebhookToken]: (input) =>
            Effect.annotateCurrentSpan({ "scheduled_task.id": input.id }).pipe(
              Effect.andThen(scheduledTasks.rotateWebhookToken(input)),
            ),
          [WS_METHODS.guestShareCreate]: (input) =>
            Effect.annotateCurrentSpan({ "orchestration_v2.thread_id": input.threadId }).pipe(
              Effect.andThen(guestShares.create(input)),
            ),
          [WS_METHODS.secretsAnswerRequest]: (input) =>
            Effect.annotateCurrentSpan({ "orchestration_v2.thread_id": input.threadId }).pipe(
              Effect.andThen(secretRequests.answer(input)),
            ),
          [WS_METHODS.secretsStorePasted]: (input) =>
            Effect.annotateCurrentSpan({ "orchestration_v2.thread_id": input.threadId }).pipe(
              Effect.andThen(requireOwnHubThread(input.threadId)),
              Effect.andThen(random.uuidV4().pipe(Effect.orDie)),
              Effect.flatMap((requestKey) =>
                secretRequests.savePasted({
                  threadId: input.threadId,
                  requestNamespace: "composer",
                  requestKey,
                  value: input.value,
                }),
              ),
              Effect.map((file) => ({ file })),
            ),
          // The Vaults «Also save to Vault» offers: Vaults.saveTargets for whoever may answer.
          [WS_METHODS.secretsVaultTargets]: (input) =>
            Effect.annotateCurrentSpan({ "orchestration_v2.thread_id": input.threadId }).pipe(
              Effect.andThen(secretRequests.vaultTargets(input)),
            ),
          // Vaults: each decided by Vaults (AccessPolicy `vault.*`) for the connection's User.
          // None returns a Secret's value (owned-resources 01); Variables' to whoever may read them.
          [WS_METHODS.vaultsGroupsList]: (_input) => vaults.list,
          [WS_METHODS.vaultsGroupsCreate]: (input) => vaults.create(input),
          [WS_METHODS.vaultsGroupsUpdate]: (input) => vaults.update(input),
          [WS_METHODS.vaultsGroupsDelete]: (input) => vaults.remove(input),
          [WS_METHODS.vaultsEntriesList]: (input) => vaults.listEntries(input),
          [WS_METHODS.vaultsEntriesPut]: (input) => vaults.putEntry(input),
          [WS_METHODS.vaultsEntriesDelete]: (input) => vaults.deleteEntry(input),
          [WS_METHODS.vaultsUnlinkedNoticeDismiss]: (_input) => vaults.dismissUnlinked,
          // Spec 5 ticket 03: allowances (the Owner), defaults and Project choices (the Owner and
          // the Space's Admins), and a Thread's names for the caller. Names only, never values.
          [WS_METHODS.vaultsChoices]: (input) => vaults.choices(input),
          [WS_METHODS.vaultsSpaceDefaultsSet]: (input) => vaults.setSpaceDefaults(input),
          [WS_METHODS.vaultsProjectChoicesSet]: (input) => vaults.setProjectChoice(input),
          // A Variable's value only as Vaults lets the caller read it (owned-resources 05).
          [WS_METHODS.vaultsThreadEnvironment]: (input) =>
            effectiveVaults.threadEnvironment(input, { variableValue: vaults.variableValue }),
          // Vaults ticket 03: a Vault's usable Provider scopes (its editors); Secret providers'
          // scopes, «Test connection» and what a deletion breaks (the Owner, SecretProviderScopes).
          [WS_METHODS.vaultsProviderScopes]: (input) => vaults.providerScopes(input),
          // A Space's MCP servers and Skills, decided by SpaceTools (`spaceTool.*`).
          [WS_METHODS.spaceToolsList]: (input) => spaceTools.list(input),
          [WS_METHODS.spaceToolsMcpGet]: (input) => spaceTools.getMcp(input),
          [WS_METHODS.spaceToolsMcpPut]: (input) => spaceTools.putMcp(input),
          [WS_METHODS.spaceToolsMcpSearch]: (input) => mcpRegistry.search(input),
          [WS_METHODS.spaceToolsSkillGet]: (input) => spaceTools.getSkill(input),
          [WS_METHODS.spaceToolsSkillPut]: (input) => spaceTools.putSkill(input),
          [WS_METHODS.spaceToolsSetEnabled]: (input) => spaceTools.setEnabled(input),
          [WS_METHODS.spaceToolsDelete]: (input) => spaceTools.remove(input),
          [WS_METHODS.spaceToolsThreadStatus]: (input) => spaceTools.threadStatus(input),
          // Grants: each decided by Grants (AccessPolicy `grant.*`) for the connection's User.
          // Giving and accepting go over HTTP, which carries the strong factor a machine needs.
          [WS_METHODS.grantsListGiven]: (_input) => grants.listGiven,
          [WS_METHODS.grantsListReceived]: (input) => grants.listReceived(input),
          [WS_METHODS.grantsTargets]: (input) => grants.targets(input),
          [WS_METHODS.grantsReject]: (input) => grants.reject(input),
          [WS_METHODS.grantsCancel]: (input) => grants.cancel(input),
          [WS_METHODS.grantsEnd]: (input) => grants.end(input),
          [WS_METHODS.grantsSetLimits]: (input) => grants.setLimits(input),
          [WS_METHODS.grantsMigrationReviews]: (_input) => grants.migrationReviews,
          [WS_METHODS.grantsDismissMigrationReview]: (input) =>
            grants.dismissMigrationReview(input),
          // Grants ticket 06: lending links (AI accounts; applying one is accepting it).
          [WS_METHODS.grantsCreateOffer]: (input) => grants.createOffer(input),
          [WS_METHODS.grantsReadOffer]: (input) => grants.readOffer(input),
          [WS_METHODS.grantsVaultUsage]: (input) => grants.vaultUsage(input),
          [WS_METHODS.grantsClaimOffer]: (input) => grants.claimOffer(input),
          [WS_METHODS.secretProvidersTest]: (input) => secretProviderScopes.test(input),
          [WS_METHODS.secretProvidersImpact]: (input) => secretProviderScopes.impact(input),
          [WS_METHODS.secretProvidersScopesList]: (_input) => secretProviderScopes.list,
          [WS_METHODS.secretProvidersScopesPut]: (input) => secretProviderScopes.put(input),
          [WS_METHODS.secretProvidersScopesDelete]: (input) => secretProviderScopes.remove(input),
          [WS_METHODS.secretProvidersScopesAllow]: (input) => secretProviderScopes.allow(input),
          [WS_METHODS.agentFeedbackAnswerRequest]: (input) => feedbackStore.answer(input),
          [WS_METHODS.scheduledTasksListWebhookDeliveries]: (input) =>
            Effect.annotateCurrentSpan({ "scheduled_task.id": input.id }).pipe(
              Effect.andThen(scheduledTasks.listWebhookDeliveries(input)),
            ),
          [WS_METHODS.scheduledTasksGetWebhookDelivery]: (input) =>
            Effect.annotateCurrentSpan({ "scheduled_task.id": input.id }).pipe(
              Effect.andThen(scheduledTasks.getWebhookDelivery(input)),
            ),
          [WS_METHODS.homeWidgetsSubscribe]: (_input) => homeWidgets.subscribeList(),
          [WS_METHODS.homeWidgetsApplyEdits]: (input) =>
            Effect.annotateCurrentSpan({ "home_widget.id": input.id }).pipe(
              Effect.andThen(homeWidgets.applyEdits(input)),
            ),
          [WS_METHODS.homeWidgetsDelete]: (input) =>
            Effect.annotateCurrentSpan({ "home_widget.id": input.id }).pipe(
              Effect.andThen(homeWidgets.delete(input.id)),
            ),
          [WS_METHODS.serverSearchAcpRegistry]: (input) =>
            acpRegistryCatalog
              .search(input)
              .pipe(Effect.mapError(AcpRegistrySupport.toAcpRegistryOperationError)),
          [WS_METHODS.serverPrepareAcpRegistryAgent]: (input) =>
            Effect.annotateCurrentSpan({ "acp_registry.agent_id": input.agentId }).pipe(
              Effect.andThen(
                Effect.suspend(() => {
                  const blocked = ManagedProviders.disallowedDriverReason(
                    serverSettings.managedPolicy,
                    ProviderDriverKind.make("acpRegistry"),
                  );
                  return blocked === undefined
                    ? acpRegistryCatalog
                        .prepare(input)
                        .pipe(Effect.mapError(AcpRegistrySupport.toAcpRegistryOperationError))
                    : Effect.fail(
                        new AcpRegistryOperationError({
                          reason: "install_failed",
                          message: blocked,
                        }),
                      );
                }),
              ),
            ),
          [WS_METHODS.serverUninstallAcpRegistryManagedBinary]: (input) =>
            Effect.annotateCurrentSpan({ "acp_registry.agent_id": input.agentId }).pipe(
              Effect.andThen(
                acpRegistryCatalog
                  .uninstallManagedBinary(input)
                  .pipe(Effect.mapError(AcpRegistrySupport.toAcpRegistryOperationError)),
              ),
            ),
          [WS_METHODS.serverAcceptAcpRegistryUrlAuth]: (input) =>
            Effect.annotateCurrentSpan({ "provider.instance_id": input.instanceId }).pipe(
              Effect.andThen(
                acpRegistryRuntimeCoordinator
                  .acceptUrlAuthentication(input)
                  .pipe(Effect.map((accepted) => ({ accepted }))),
              ),
            ),
          [WS_METHODS.serverListAcpRegistrySessions]: (input) =>
            Effect.annotateCurrentSpan({
              "provider.instance_id": input.instanceId,
              "project.id": input.projectId,
            }).pipe(Effect.andThen(acpRegistrySessions.listSessions(input))),
          [WS_METHODS.serverImportAcpRegistrySession]: (input) =>
            Effect.annotateCurrentSpan({
              "provider.instance_id": input.instanceId,
              "project.id": input.projectId,
            }).pipe(Effect.andThen(acpRegistrySessions.importSession(input))),
          [WS_METHODS.serverDeleteAcpRegistrySession]: (input) =>
            Effect.annotateCurrentSpan({
              "provider.instance_id": input.instanceId,
              "project.id": input.projectId,
            }).pipe(Effect.andThen(acpRegistrySessions.deleteSession(input))),
          [WS_METHODS.serverListAcpRegistryProviders]: (input) =>
            Effect.annotateCurrentSpan({
              "provider.instance_id": input.instanceId,
              "project.id": input.projectId,
            }).pipe(Effect.andThen(listAcpRegistryProviders(input))),
          [WS_METHODS.serverSetAcpRegistryProvider]: (input) =>
            Effect.annotateCurrentSpan({
              "provider.instance_id": input.instanceId,
              "project.id": input.projectId,
            }).pipe(Effect.andThen(setAcpRegistryProvider(input))),
          [WS_METHODS.serverDisableAcpRegistryProvider]: (input) =>
            Effect.annotateCurrentSpan({
              "provider.instance_id": input.instanceId,
              "project.id": input.projectId,
            }).pipe(Effect.andThen(disableAcpRegistryProvider(input))),
          [WS_METHODS.serverLogoutAcpRegistry]: (input) =>
            Effect.annotateCurrentSpan({ "provider.instance_id": input.instanceId }).pipe(
              Effect.andThen(
                Effect.gen(function* () {
                  const { instance, manager } = yield* acpRegistrySessions.sessionManager(
                    input.instanceId,
                  );
                  const snapshot = yield* instance.snapshot.getSnapshot;
                  if (snapshot.auth.canLogout !== true) {
                    return yield* new AcpRegistryOperationError({
                      reason: "logout_unsupported",
                      message: "The ACP agent does not advertise logout.",
                    });
                  }
                  if (instance.auth) {
                    yield* providerAuth.logout(input).pipe(
                      Effect.mapError(
                        (cause) =>
                          new AcpRegistryOperationError({
                            reason: "logout_failed",
                            message: "Could not sign out of the ACP agent.",
                            cause,
                          }),
                      ),
                    );
                  } else {
                    yield* providerSessionManager.closeInstance(input.instanceId).pipe(
                      Effect.mapError(
                        (cause) =>
                          new AcpRegistryOperationError({
                            reason: "logout_failed",
                            message: "Could not stop live sessions before ACP logout.",
                            cause,
                          }),
                      ),
                    );
                    yield* manager.logout(config.cwd);
                  }
                  yield* providerRegistry.refreshInstance(input.instanceId);
                  return { loggedOut: true } as const;
                }),
              ),
            ),
          [WS_METHODS.serverGetProviderRuntimeModeLimits]: Effect.fnUntraced(function* (input) {
            return {
              limits: yield* providerRegistry.runtimeModeLimits({
                instanceId: input.instanceId,
                scanCwd: yield* projectService.workspaceScanDirectory(input.cwd),
              }),
            };
          }),
          [WS_METHODS.mcpAppsCallTool]: (input) => mcpAppRequests.callTool(input),
          [WS_METHODS.mcpAppsToolInfo]: (input) => mcpAppRequests.toolInfo(input),
          [WS_METHODS.mcpAppsUpdateModelContext]: (input) =>
            mcpAppRequests.updateModelContext(input),
          [WS_METHODS.toolsAgentMcpServers]: () => agentMcpServers.list,
          [WS_METHODS.toolsList]: Effect.fnUntraced(function* (input) {
            const thread =
              input.threadId === undefined
                ? undefined
                : (yield* threadManagement.getThreadRecords(input.threadId, []).pipe(
                    Effect.mapError(
                      (cause) =>
                        new AgentToolsListError({
                          message: `Couldn't read thread ${input.threadId}.`,
                          cause,
                        }),
                    ),
                  )).thread;
            const projectId = thread?.projectId ?? input.projectId ?? null;
            // Some providers (Claude) scan skills per folder: the thread's worktree or project root.
            const cwd =
              thread?.worktreePath ??
              (projectId === null
                ? undefined
                : Option.getOrUndefined(
                    Option.map(
                      yield* projectService
                        .getById(projectId)
                        .pipe(Effect.orElseSucceed(() => Option.none())),
                      (project) => project.workspaceRoot,
                    ),
                  ));
            if (cwd !== undefined) {
              const scanCwd = yield* projectService.workspaceScanDirectory(cwd);
              yield* Effect.forEach(
                (yield* providerRegistry.getProviders).filter((provider) => provider.enabled),
                (provider) =>
                  providerRegistry.refreshWorkspaceSnapshot({
                    instanceId: provider.instanceId,
                    cwd,
                    scanCwd,
                  }),
                { concurrency: "unbounded", discard: true },
              );
            }
            // Shown only to the Owner, and only where the Thread's sessions get them.
            const showsServers =
              (yield* currentVisibility).all &&
              (thread === undefined ||
                (yield* threadGetsConfiguredServers(Option.some(spaceDirectory), thread.id)));
            const settings = yield* serverSettings.getSettings;
            return listAgentTools({
              settings: showsServers ? settings : withoutConfiguredMcpServers(settings),
              projectId,
              overrides: thread?.toolOverrides,
              providers: yield* providerRegistry.getProviders,
              cwd,
            });
          }),
          [WS_METHODS.mcpAppsReadResource]: (input) => mcpAppRequests.readResource(input),
          [WS_METHODS.providerMcpSignInStart]: (input) => mcpSignIn.start(input),
          [WS_METHODS.providerMcpSignInComplete]: (input) => mcpSignIn.complete(input),
          [WS_METHODS.mcpGatewayServers]: (input) => mcpSignIn.gatewayServers(input),
          [WS_METHODS.mcpServerIcons]: () => mcpSignIn.serverIcons,
          [WS_METHODS.mcpGatewaySignInStart]: (input) => mcpSignIn.gatewaySignInStart(input),
          [WS_METHODS.mcpGatewaySignInComplete]: (input) => mcpSignIn.gatewaySignInComplete(input),
          [WS_METHODS.mcpGatewaySignOut]: (input) => mcpSignIn.gatewaySignOut(input),
          [WS_METHODS.providerUploadFeedback]:
            /* Request instrumentation already owns the span; keep this helper in that context. */
            Effect.fnUntraced(
              function* (input) {
                const projection = yield* threadManagement.getThreadRecords(input.threadId, [
                  "providerThreads",
                ]);
                const providerThread =
                  projection.providerThreads.find(
                    (candidate) => candidate.id === projection.thread.activeProviderThreadId,
                  ) ?? projection.providerThreads.at(-1);
                const providerSessionId = providerThread?.providerSessionId ?? null;
                if (providerThread === undefined || providerSessionId === null) {
                  return yield* new ProviderUploadFeedbackError({
                    threadId: input.threadId,
                    cause: "No provider session has run in this thread yet.",
                  });
                }
                const runtime = Option.getOrNull(yield* providerSessionsV2.get(providerSessionId));
                if (runtime === null) {
                  return yield* new ProviderUploadFeedbackError({
                    threadId: input.threadId,
                    cause: "The provider session is no longer running. Send a message first.",
                  });
                }
                if (runtime.uploadFeedback === undefined) {
                  return yield* new ProviderUploadFeedbackError({
                    threadId: input.threadId,
                    cause: `Provider '${runtime.driver}' does not support feedback uploads.`,
                  });
                }
                return yield* runtime.uploadFeedback({
                  providerThread,
                  ...(input.reason === undefined ? {} : { reason: input.reason }),
                });
              },
              (effect, input) =>
                effect.pipe(
                  Effect.mapError((cause) =>
                    isProviderUploadFeedbackError(cause)
                      ? cause
                      : new ProviderUploadFeedbackError({
                          threadId: input.threadId,
                          cause,
                        }),
                  ),
                ),
            ),
          [WS_METHODS.serverUpdateProvider]: (input) =>
            providerMaintenanceRunner.updateProvider(input),
          [WS_METHODS.providerConsumeResetCredit]:
            /* Request instrumentation already owns the span; keep this helper in that context. */
            Effect.fnUntraced(function* (input) {
              if ("sourceId" in input) return yield* usageLimitSources.consumeResetCredit(input);
              const instance = yield* providerInstances.getInstance(input.instanceId);
              if (instance === undefined || !instance.enabled) {
                return yield* new ProviderSetupError({
                  instanceId: input.instanceId,
                  operation: "consume-reset-credit",
                  detail: instance ? "This provider is disabled." : "Provider instance not found.",
                });
              }
              if (instance.consumeResetCredit === undefined) {
                return yield* new ProviderSetupError({
                  instanceId: input.instanceId,
                  operation: "consume-reset-credit",
                  detail: "This provider does not bank reset credits.",
                });
              }
              const outcome = yield* instance.consumeResetCredit(input.creditId).pipe(
                Effect.mapError(
                  (error) =>
                    new ProviderSetupError({
                      instanceId: input.instanceId,
                      operation: "consume-reset-credit",
                      detail: error.detail,
                      cause: error,
                    }),
                ),
              );
              return { outcome };
            }),
          [WS_METHODS.providerAuthStart]: (input) => providerAuth.start(input, currentSessionId),
          [WS_METHODS.providerAuthRespond]: (input) =>
            Effect.annotateCurrentSpan({ instanceId: input.instanceId }).pipe(
              Effect.andThen(providerAuth.respond(input, currentSessionId)),
            ),
          [WS_METHODS.providerAuthComplete]: (input) =>
            providerAuth.complete(input, currentSessionId),
          [WS_METHODS.chatGptReconnectProfile]: (input) => providerAuth.reconnectProfile(input),
          [WS_METHODS.chatGptImportProfile]: (input) => providerAuth.importProfile(input),
          [WS_METHODS.chatGptHandoffSubscribe]: (input) =>
            subscribeChatGptHandoff(input, currentSessionId),
          [WS_METHODS.providerAuthCancel]: (input) => providerAuth.cancel(input, currentSessionId),
          [WS_METHODS.providerAuthRemoveMethod]: (input) => providerAuth.removeMethod(input),
          [WS_METHODS.providerAuthLogout]: (input) => providerAuth.logout(input),
          [WS_METHODS.providerAuthSubscribe]: (input) =>
            providerAuth.subscribe(input, currentSessionId),
          [WS_METHODS.providerInstallStart]: (input) => providerInstallation.start(input),
          [WS_METHODS.providerInstallCancel]: (input) => providerInstallation.cancel(input),
          [WS_METHODS.providerInstallSubscribe]: (input) => providerInstallation.subscribe(input),
          [WS_METHODS.providerInstallRemove]: (input) => providerInstallation.remove(input),
          [WS_METHODS.serverRunStorageCleanup]: () => storageCleanup.runNow,
          [WS_METHODS.serverGetStorageCleanupReport]: () => storageCleanup.reports,
          [WS_METHODS.serverGetDatabaseStorage]: () => databaseStorage.status,
          [WS_METHODS.serverReclaimDatabaseSpace]: () => databaseStorage.requestReclaim,
          [WS_METHODS.serverDiscoverSourceControl]: (_input) => sourceControlDiscovery.discover,
          [WS_METHODS.serverCheckSecretSource]: (input) => secretCheck.check(input.source),
          [WS_METHODS.serverGetTraceDiagnostics]: (_input) =>
            TraceDiagnostics.readTraceDiagnostics({
              traceFilePath: config.serverTracePath,
              maxFiles: config.traceMaxFiles,
            }),
          [WS_METHODS.serverGetHealth]: (_input) =>
            HealthEvents.readStallLog(config.serverTracePath).pipe(
              Effect.flatMap((stallLog) => HealthEvents.readHealth(sql, stallLog)),
              Effect.orDie,
            ),
          [WS_METHODS.serverGetProcessDiagnostics]: (_input) => processDiagnostics.read,
          [WS_METHODS.serverGetHostResources]: (_input) => hostResources.read,
          [WS_METHODS.serverGetProcessResourceHistory]: (input) =>
            processResourceMonitor.readHistory(input),
          // Plus the Hub turns through the AI gateway the session may see (ticket 16).
          [WS_METHODS.serverGetUsageSummary]: (input) =>
            usage
              .readSummary(input)
              .pipe(Effect.flatMap((summary) => withGatewayUsage(summary, input))),
          [WS_METHODS.serverRefreshUsageRates]: (_input) => usage.refreshRates,
          [WS_METHODS.serverCheckOtlpEndpoint]: (input) => otlpEndpointCheck.check(input),
          [WS_METHODS.serverListTextGeneratorModels]: (input) => textGenerators.listModels(input),
          [WS_METHODS.serverPrepareTriage]: (input) => triage.prepare(input),
          [WS_METHODS.serverSignalProcess]: (input) => processDiagnostics.signal(input),
          [WS_METHODS.pullRequestsList]: (input) =>
            withVisibleProjectIds(input).pipe(Effect.flatMap(pullRequests.list)),
          [WS_METHODS.pullRequestsListStats]: (input) => pullRequests.listStats(input),
          [WS_METHODS.pullRequestsFilterOptions]: (input) =>
            withVisibleProjectIds(input).pipe(Effect.flatMap(pullRequests.filterOptions)),
          [WS_METHODS.pullRequestsRoutingIdentity]: (input) => pullRequests.routingIdentity(input),
          [WS_METHODS.pullRequestsRouting]: (input) => pullRequests.routing(input),
          [WS_METHODS.pullRequestsSummary]: (input) =>
            withPullRequestViewer(input, pullRequests.summary(input)),
          [WS_METHODS.pullRequestsStack]: (input) =>
            withPullRequestViewer(input, pullRequests.stack(input)),
          [WS_METHODS.pullRequestsLinkedThreads]: (input) =>
            resolvePullRequestSyncKey(input).pipe(
              Effect.flatMap((key) =>
                key === null
                  ? Effect.succeed({ threads: [] })
                  : currentSpaceIds.pipe(
                      Effect.flatMap((spaceIds) => listLinkedPullRequestThreads(key, spaceIds)),
                      Effect.provideService(SqlClient.SqlClient, sql),
                    ),
              ),
            ),
          [WS_METHODS.pullRequestsDetail]: (input) =>
            withPullRequestViewer(input, openedPullRequestRead(pullRequests.detail(input))),
          [WS_METHODS.pullRequestsArtifacts]: (input) =>
            withPullRequestViewer(input, pullRequests.artifacts(input)).pipe(
              Effect.map(({ items, hasNextPage }) => {
                const requested = input.html;
                if (requested) {
                  const report = items.find(
                    (item) =>
                      item.number === requested.number && item.updatedAt === requested.updatedAt,
                  );
                  return { items: [], hasNextPage, html: report?.html };
                }
                return {
                  items: items.map(
                    ({ number, name, author, commitSha, markdown, html, updatedAt }) => ({
                      number,
                      name,
                      author,
                      commitSha,
                      markdown,
                      htmlUpdatedAt: html === undefined ? undefined : updatedAt,
                    }),
                  ),
                  hasNextPage,
                };
              }),
            ),
          [WS_METHODS.pullRequestsPreview]: (input) =>
            withPullRequestViewer(input, pullRequests.preview(input)),
          [WS_METHODS.pullRequestsChecks]: (input) =>
            withPullRequestViewer(input, pullRequests.checks(input)),
          [WS_METHODS.pullRequestsActivity]: (input) =>
            withPullRequestViewer(input, openedPullRequestRead(pullRequests.activity(input))),
          [WS_METHODS.pullRequestsReviewGuide]: (input) =>
            withPullRequestViewer(input, reviewGuides.get(input)),
          [WS_METHODS.pullRequestsGenerateReviewGuide]: (input) =>
            withPullRequestViewer(input, reviewGuides.generate(input)),
          [WS_METHODS.pullRequestsThreadComments]: (input) =>
            withPullRequestViewer(input, pullRequests.threadComments(input)),
          [WS_METHODS.pullRequestsDiffFileContents]: (input) =>
            withPullRequestViewer(input, pullRequests.diffFileContents(input)),
          [WS_METHODS.pullRequestsFilesViewed]: (input) =>
            withPullRequestViewer(input, pullRequests.filesViewed(input)),
          [WS_METHODS.pullRequestsChangeBreakdown]: (input) =>
            withPullRequestViewer(input, pullRequests.changeBreakdown(input)),
          [WS_METHODS.pullRequestsSetFilesViewed]: (input) =>
            withPullRequestViewer(input, pullRequests.setFilesViewed(input)),
          [WS_METHODS.pullRequestsRunAction]: (input) =>
            withPullRequestViewer(input, pullRequests.runAction(input)).pipe(
              Effect.tap(() =>
                resolvePullRequestSyncKey(input).pipe(
                  Effect.flatMap((key) =>
                    key === null ? Effect.void : pullRequestSync.requestSync(key),
                  ),
                ),
              ),
            ),
          [WS_METHODS.pullRequestsUpdate]: (input) =>
            withPullRequestViewer(input, pullRequests.update(input)),
          [WS_METHODS.pullRequestsComment]: (input) =>
            withPullRequestViewer(input, pullRequests.comment(input)),
          [WS_METHODS.pullRequestsUpdateComment]: (input) =>
            withPullRequestViewer(input, pullRequests.updateComment(input)),
          [WS_METHODS.pullRequestsSubmitReview]: (input) =>
            withPullRequestViewer(input, pullRequests.submitReview(input)),
          [WS_METHODS.pullRequestsReplyToThread]: (input) =>
            withPullRequestViewer(input, pullRequests.replyToThread(input)),
          [WS_METHODS.pullRequestsSetThreadResolution]: (input) =>
            withPullRequestViewer(input, pullRequests.setThreadResolution(input)),
          [WS_METHODS.pullRequestsSetReaction]: (input) =>
            withPullRequestViewer(input, pullRequests.setReaction(input)),
          [WS_METHODS.pullRequestsReportState]: (input) => pullRequests.reportState(input),
          [WS_METHODS.pullRequestsInvalidate]: (input) =>
            pullRequests
              .invalidate(input, { notifyReaders: true })
              .pipe(
                Effect.andThen(
                  input.reference === undefined || input.filesViewedOnly === true
                    ? Effect.void
                    : resolvePullRequestSyncKey(input.reference).pipe(
                        Effect.flatMap((key) =>
                          key === null ? Effect.void : pullRequestSync.requestSync(key),
                        ),
                      ),
                ),
              ),
          [WS_METHODS.pullRequestsSubscribeRefreshes]: (input) =>
            input.scoped === true
              ? pullRequests.subscribeRefreshEvents
              : pullRequests.subscribeRefreshes,
          [WS_METHODS.pullRequestsSubscribeLinkedThreadRefreshes]: () =>
            pullRequests.subscribeLinkedThreadRefreshes,
          [WS_METHODS.pullRequestsReviewerCandidates]: (input) =>
            withPullRequestViewer(input, pullRequests.reviewerCandidates(input)),
          [WS_METHODS.pullRequestsRequestReviewers]: (input) =>
            withPullRequestViewer(input, pullRequests.requestReviewers(input)),
          [WS_METHODS.pullRequestsLabelCandidates]: (input) =>
            withPullRequestViewer(input, pullRequests.labelCandidates(input)),
          [WS_METHODS.pullRequestsSetLabels]: (input) =>
            withPullRequestViewer(input, pullRequests.setLabels(input)),
          [WS_METHODS.sourceControlLookupRepository]: (input) =>
            sourceControlRepositories.lookupRepository(input),
          [WS_METHODS.sourceControlCloneRepository]: (input) =>
            requireCloneDestination(input.destinationPath).pipe(
              Effect.andThen(sourceControlRepositories.cloneRepository(input)),
            ),
          [WS_METHODS.sourceControlSignInStart]: (input) => sourceControlSignIn.start(input),
          [WS_METHODS.sourceControlSignInWait]: (input) => sourceControlSignIn.wait(input),
          [WS_METHODS.sourceControlSignInCancel]: (input) => sourceControlSignIn.cancel(input),
          [WS_METHODS.sourceControlAppAccess]: (input) => sourceControlSignIn.access(input),
          [WS_METHODS.sourceControlStarred]: (input) => sourceControlSignIn.starred(input),
          [WS_METHODS.sourceControlStar]: (input) => sourceControlSignIn.star(input),
          [WS_METHODS.aiGatewayStatus]: () => aiGateway.changes,
          [WS_METHODS.aiGatewayCheckForUpdates]: () => aiGateway.checkForUpdates,
          [WS_METHODS.aiGatewayUpdate]: (input) => aiGateway.update(input.version),
          [WS_METHODS.aiGatewayRollback]: () => aiGateway.rollback,
          [WS_METHODS.aiGatewaySetEnabled]: (input) => aiGateway.setEnabled(input.enabled),
          // The list is AllowedAiAccounts' for the caller; every write is the Owner's (decided in
          // AiAccounts as AccessPolicy `aiAccount.manage`, and before it as an Installation RPC).
          // None returns a credential.
          [WS_METHODS.aiAccountsList]: () => aiAccounts.list,
          // Spec 4 ticket 08: what the session's User may pick in one Space (AllowedAiAccounts), and
          // a Thread's switch through the Thread door (`thread.continue`, AiAccountChoice).
          [WS_METHODS.aiAccountsPicker]: (input) =>
            Option.isNone(aiAccountChoice)
              ? Effect.succeed({ applies: false, spaceName: null, accounts: [] })
              : aiAccountChoice.value.picker(input),
          [WS_METHODS.threadSetAiAccount]: (input) => setThreadAiAccount(input),
          [WS_METHODS.aiAccountsCreate]: (input) => aiAccounts.create(input),
          [WS_METHODS.aiAccountsUpdate]: (input) => aiAccounts.update(input),
          [WS_METHODS.aiAccountsDelete]: (input) => aiAccounts.remove(input),
          [WS_METHODS.aiAccountsReorder]: (input) => aiAccounts.reorder(input),
          // Subscriptions (spec 4 ticket 03): a sign-in belongs to the session that started it.
          [WS_METHODS.aiAccountsLoginStart]: (input) =>
            aiAccounts.loginStart(input, principal.sessionId),
          [WS_METHODS.aiAccountsLoginComplete]: (input) =>
            aiAccounts.loginComplete(input, principal.sessionId),
          [WS_METHODS.aiAccountsImportVertex]: (input) => aiAccounts.importVertex(input),
          [WS_METHODS.aiAccountsImportCliproxy]: (input) => aiAccounts.importCliproxy(input),
          // Counts only; AiUsage.summary keeps each session to what it may see (spec 4 ticket 05).
          [WS_METHODS.aiUsageSummary]: (input) => aiUsage.summary(input),
          // A User's own local CLI keys; the Owner's list and revoke reach everyone's. Only the
          // person's session: AiGatewayKeys refuses an agent or a one-Space session (ticket 10).
          [WS_METHODS.aiGatewayKeysList]: () => aiGatewayKeys.listForSession,
          [WS_METHODS.aiGatewayKeysCreate]: (input) => aiGatewayKeys.createForSession(input),
          [WS_METHODS.aiGatewayKeysRevoke]: (input) => aiGatewayKeys.revokeForSession(input),
          // A Space's access keys, for whoever manages it; the Owner sees and revokes every one.
          // Only a person's session: AccessKeys refuses an agent or a one-Space session.
          [WS_METHODS.accessKeysList]: (input) => accessKeys.listForSession(input),
          [WS_METHODS.accessKeysCreate]: (input) => accessKeys.createForSession(input),
          [WS_METHODS.accessKeysRevoke]: (input) => accessKeys.revokeForSession(input),
          [WS_METHODS.accessKeysModelOptions]: (input) => accessKeys.modelOptionsForSession(input),
          [WS_METHODS.accessKeysUpdate]: (input) => accessKeys.updateForSession(input),
          // Makita's GitHub account and «Stop all Makita work»: the Owner's own session only.
          [WS_METHODS.makitaAccountGet]: (input) => makitaAccount.getForSession(input),
          [WS_METHODS.makitaAccountSet]: (input) => makitaAccount.setForSession(input),
          [WS_METHODS.makitaAccountPauseAll]: () => makitaAccount.pauseAllForSession,
          [WS_METHODS.makitaAccountResumeAll]: () => makitaAccount.resumeAllForSession,
          [WS_METHODS.makitaAccountSetTaskLimit]: (input) =>
            makitaAccount.setTaskLimitForSession(input),
          // «May use Makita» per User and Space: the Owner's own session only.
          [WS_METHODS.makitaPermissionsList]: () => makitaPermissions.listForSession,
          [WS_METHODS.makitaPermissionsGrant]: (input) => makitaPermissions.grantForSession(input),
          [WS_METHODS.makitaPermissionsRevoke]: (input) =>
            makitaPermissions.revokeForSession(input),
          // A Space's Makita configurations: a person's own session, by AccessPolicy `makita.*`.
          [WS_METHODS.makitaConfigsList]: (input) => makitaConfigs.listForSession(input),
          [WS_METHODS.makitaConfigsCreate]: (input) => makitaConfigs.createForSession(input),
          [WS_METHODS.makitaConfigsUpdate]: (input) =>
            makitaConfigs.updateForSession(input).pipe(
              // Its live tasks follow the AI account it names now.
              Effect.tap(() =>
                Option.match(makitaTasks, {
                  onNone: () => Effect.void,
                  onSome: (tasks) => tasks.moveTasksToConfiguration(input.configId),
                }),
              ),
            ),
          [WS_METHODS.makitaConfigsDelete]: (input) => makitaConfigs.removeForSession(input),
          [WS_METHODS.makitaConfigsPause]: (input) => makitaConfigs.pauseForSession(input),
          [WS_METHODS.makitaConfigsResume]: (input) => makitaConfigs.resumeForSession(input),
          [WS_METHODS.makitaConfigsLabels]: (input) => makitaConfigs.repoLabelsForSession(input),
          [WS_METHODS.makitaTasksStop]: (input) => makitaConfigs.stopTaskForSession(input),
          [WS_METHODS.makitaTasksApprove]: (input) => makitaConfigs.approveTaskForSession(input),
          // Ticket 21: a repository by name: `makita.use`, then `project.create` to clone it.
          [WS_METHODS.makitaReposAdd]: (input) => makitaRepoAdd.addForSession(input, makitaCloner),
          // What Makita does and spends, and the Makita tasks of the Threads one sees (ticket 07).
          [WS_METHODS.makitaActivity]: (input) => makitaActivity.activityForSession(input),
          [WS_METHODS.makitaThreads]: () => makitaActivity.threadsForSession,
          // The session's own linked GitHub account (Makita ticket 08).
          [WS_METHODS.githubIdentityGet]: () => githubIdentities.getForSession,
          [WS_METHODS.githubIdentityLinkCode]: (input) =>
            githubIdentities.linkCodeForSession(input),
          [WS_METHODS.githubIdentityUnlink]: (input) => githubIdentities.unlinkForSession(input),
          [WS_METHODS.projectCloneStart]: (input) =>
            requireCloneDestination(input.destinationPath, { asProject: true }).pipe(
              Effect.andThen(
                projectCloneTracker.start(
                  input,
                  projectCloneHooks(cloneHookDeps),
                  principal.userId,
                ),
              ),
            ),
          [WS_METHODS.projectsEnsureScratch]: () =>
            managedFolders.ensureScratchProject.pipe(
              Effect.mapError(
                (cause) => new OrchestrationDispatchCommandError({ message: cause.message, cause }),
              ),
            ),
          [WS_METHODS.projectsCreateNew]: (input) =>
            managedFolders
              .createNamedProject(input)
              .pipe(
                Effect.mapError(
                  (cause) =>
                    new OrchestrationDispatchCommandError({ message: cause.message, cause }),
                ),
              ),
          [WS_METHODS.sharedFilesPrepare]: (input) =>
            withSharedFiles((service, userId) => service.prepare(input.threadId, userId)),
          [WS_METHODS.sharedFilesShare]: (input) =>
            withSharedFiles((service, userId) => service.share(input, userId)),
          [WS_METHODS.sharedFilesHistory]: (input) =>
            withSharedFiles((service, userId) => service.history(input.projectId, userId)),
          [WS_METHODS.sharedFilesUndo]: (input) =>
            withSharedFiles((service, userId) => service.undo(input, userId)),
          [WS_METHODS.sharedFilesDisable]: (input) =>
            withSharedFiles((service, userId) => service.disable(input.projectId, userId)),
          [WS_METHODS.sharedFilesPull]: (input) =>
            withSharedFiles((service, userId) => service.pull(input.threadId, userId)),
          [WS_METHODS.projectMemoryGet]: (input) =>
            withProjectMemory((service, userId) => service.get(input.projectId, userId)),
          [WS_METHODS.projectMemoryPut]: (input) =>
            withProjectMemory((service, userId) => service.put(input, userId)),
          [WS_METHODS.projectsCreateFromThread]: (input) =>
            threadWorkspaceService
              .promote(input)
              .pipe(
                Effect.mapError(
                  (cause) =>
                    new OrchestrationDispatchCommandError({ message: cause.message, cause }),
                ),
              ),
          [WS_METHODS.threadsMoveWorkspace]: (input) =>
            threadWorkspaceService
              .moveWorkspace(input)
              .pipe(
                Effect.mapError(
                  (cause) =>
                    new OrchestrationDispatchCommandError({ message: cause.message, cause }),
                ),
              ),
          // Someone else's clone is answered like one that is not running.
          [WS_METHODS.projectCloneCancel]: (input) =>
            mayActOnClone(input.projectId).pipe(
              Effect.flatMap((allowed) =>
                allowed ? projectCloneTracker.cancel(input.projectId) : Effect.succeed(false),
              ),
              Effect.map((applied) => ({ applied })),
            ),
          [WS_METHODS.projectCloneRetry]: (input) =>
            mayActOnClone(input.projectId).pipe(
              Effect.flatMap((allowed) =>
                allowed ? retryClone(input.projectId) : Effect.succeed(false),
              ),
              Effect.map((applied) => ({ applied })),
            ),
          [WS_METHODS.subscribeProjectClones]: () =>
            projectCloneTracker.stream.pipe(Stream.mapEffect(visibleClones)),
          [WS_METHODS.sourceControlPublishRepository]: (input) =>
            sourceControlRepositories.publishRepository(input).pipe(
              // A failed push still leaves the new remote added.
              Effect.ensuring(
                repositoryIdentityResolver
                  .resolve(input.cwd, { refresh: true })
                  .pipe(Effect.ignore, Effect.andThen(refreshStatusForCwd(input.cwd))),
              ),
            ),
          [WS_METHODS.sourceControlPublishHost]: (input) =>
            sourceControlRepositories.publishHost(input),
          [WS_METHODS.projectsSearchEntries]: (input) =>
            threadWorkspace.searchEntries(input, workspaceCaller),
          [WS_METHODS.projectsSearchContents]: (input) =>
            threadWorkspace.searchContents(input, workspaceCaller),
          [WS_METHODS.projectsListIgnoredFiles]: (input) =>
            threadWorkspace.listIgnoredFiles(input, workspaceCaller),
          // Spec 5: a copy read is unmasked, so only a caller who may write files can ask for one.
          [WS_METHODS.projectsReadFile]: (input) =>
            input.forCopy === true && !principal.scopes.has(AuthFilesystemWriteScope)
              ? Effect.fail(
                  new ProjectReadFileError({
                    cwd: input.cwd,
                    relativePath: input.relativePath,
                    failure: "operation_failed",
                    message: "Copying files needs permission to write files.",
                  }),
                )
              : threadWorkspace.readFile(input, workspaceCaller),
          [WS_METHODS.projectsWriteFile]: (input) =>
            threadWorkspace.writeFile(input, workspaceCaller),
          [WS_METHODS.projectsMutate]: (mutation) =>
            startup.enqueueCommand(mutateProject(mutation)).pipe(
              Effect.mapError(
                (cause) =>
                  new ProjectMutationError({
                    commandId: mutation.commandId,
                    message:
                      cause._tag === "ProjectNotEmptyError" ||
                      cause._tag === "ProjectMoveBlockedError" ||
                      cause._tag === "SpaceAccessDeniedError" ||
                      cause._tag === "SpaceNotFoundError" ||
                      cause._tag === "ProjectInvalidError"
                        ? cause.message
                        : "Failed to mutate project.",
                    cause,
                  }),
              ),
            ),
          [WS_METHODS.shellOpenInEditor]: (input) => externalLauncher.launchEditor(input),
          // A User other than the Owner gets null for each path they may not read.
          [WS_METHODS.filesystemGetMetadata]: Effect.fnUntraced(function* (input) {
            const visibility = yield* SpaceVisibility.RequestVisibility;
            if (visibility.all) return yield* workspaceFileSystem.getMetadata(input);
            const readable = yield* Effect.forEach(input.paths, (path) => {
              const targets = localWorkspaceTargets(
                WS_METHODS.filesystemGetMetadata,
                { paths: [path] },
                ["paths"],
              );
              return targets === "refused"
                ? Effect.succeed(false)
                : Effect.map(
                    Effect.forEach(targets, (target) =>
                      spaceVisibility.mayReadDirectory(visibility, target),
                    ),
                    (allowed) => allowed.every(Boolean),
                  );
            });
            const kept = input.paths.filter((_, index) => readable[index]);
            const answered =
              kept.length === 0
                ? []
                : (yield* workspaceFileSystem.getMetadata({ ...input, paths: kept })).entries;
            let next = 0;
            return {
              entries: input.paths.map((_, index) =>
                readable[index] ? (answered[next++] ?? null) : null,
              ),
            };
          }),
          [WS_METHODS.filesystemBrowse]: (input) => threadWorkspace.browse(input, workspaceCaller),
          [WS_METHODS.attachmentsCreateUploadUrl]: (input) =>
            issueAttachmentUploadUrl(input).pipe(
              Effect.tap((issued) =>
                Effect.sync(() => rememberPendingUploader(issued.attachmentId, principal.userId)),
              ),
            ),
          // Only the User who asked for a pending upload deletes it; one this server did not issue
          // since it started is left to the sweep.
          [WS_METHODS.attachmentsDelete]: Effect.fnUntraced(function* (input) {
            const uploader = pendingUploaderOf(input.attachmentId);
            if (uploader === undefined) return;
            if (uploader.userId !== principal.userId) {
              return yield* new SpaceActionDeniedError({
                message: "Only the person who uploaded this attachment can remove it.",
              });
            }
            yield* deletePendingAttachment(input.attachmentId);
            forgetPendingUploader(input.attachmentId);
          }),
          [WS_METHODS.agentSessionsScan]: () =>
            agentSessionScanner.scan.pipe(Effect.flatMap(readableAgentSessions)),
          [WS_METHODS.workspaceListFolders]: (input) => workspaceFolders.list(input),
          [WS_METHODS.workspaceScanFolders]: (input) => workspaceFolders.scan(input),
          [WS_METHODS.workspaceTaskFolder]: (input) =>
            taskFolders.find(input.worktreePath).pipe(Effect.map((taskFolder) => ({ taskFolder }))),
          [WS_METHODS.workspaceAddTaskFolderRepository]: (input) =>
            taskFolders.addRepository(input),
          [WS_METHODS.workspaceLayoutCommands]: (input) =>
            taskFolders.layoutCommands(input.projectId),
          // The one place an approval is recorded: a person's client session, behind the scope.
          [WS_METHODS.workspaceApproveLayoutCommands]: (input) =>
            Effect.forEach(
              input.approvals,
              (approval) =>
                layoutCommandApprovalWrites.set({ projectId: input.projectId, ...approval }),
              { discard: true },
            ).pipe(Effect.andThen(taskFolders.layoutCommands(input.projectId))),
          [WS_METHODS.agentSessionsImport]: (input) =>
            agentSessionImporter.importRecentAgentThreads(input),
          [WS_METHODS.assetsCreateUrl]:
            /* Request instrumentation already owns the span; keep this helper in that context. */
            Effect.fnUntraced(function* (input) {
              const path = yield* Path.Path;
              if (
                input.resource._tag === "attachment" ||
                input.resource._tag === "native-app-icon" ||
                input.resource._tag === "environment-theme-background" ||
                input.resource._tag === "tool-output-image" ||
                input.resource._tag === SOURCE_CONTROL_MEDIA_ASSET
              ) {
                return yield* issueAssetUrl({ resource: input.resource, viewer: principal.userId });
              }
              if (input.resource._tag === "workspace-download") {
                return yield* issueWorkspaceDownloadUrl({
                  resource: input.resource,
                  viewer: principal.userId,
                  threadWorkspace,
                });
              }
              if (input.resource._tag === "draft-workspace-file") {
                return yield* issueAssetUrl({
                  resource: input.resource,
                  workspaceRoot: input.resource.cwd,
                  viewer: principal.userId,
                });
              }
              if (input.resource._tag === "project-favicon") {
                const project = yield* projectStore
                  .findActiveByWorkspaceRoot(input.resource.cwd)
                  .pipe(
                    Effect.mapError(
                      (cause) =>
                        new AssetWorkspaceContextResolutionError({
                          resource: input.resource,
                          cause,
                        }),
                    ),
                  );
                if (Option.isNone(project)) {
                  return yield* new AssetWorkspaceContextNotFoundError({
                    resource: input.resource,
                  });
                }
                // The icon the Project names is served only from a folder the User may read, judged
                // by where it leads (a link inside the Project included), as any host file is.
                const iconPath = project.value.faviconPath;
                const visibility = yield* currentVisibility;
                if (iconPath != null && !visibility.all) {
                  const leads = path.isAbsolute(iconPath)
                    ? iconPath
                    : path.join(project.value.workspaceRoot, iconPath);
                  if (
                    climbsOrHome(iconPath) ||
                    !(yield* spaceVisibility.mayReadDirectory(visibility, leads))
                  ) {
                    return yield* new AssetWorkspaceContextNotFoundError({
                      resource: input.resource,
                    });
                  }
                }
                // Clone projects precede their files; clients retry asset URLs after clone completion.
                const clone = yield* projectCloneTracker.get(project.value.projectId);
                return yield* issueAssetUrl({
                  resource: input.resource,
                  ...(project.value.faviconPath
                    ? { projectFaviconPath: project.value.faviconPath }
                    : {}),
                  ...(clone !== null && clone.destinationPath === project.value.workspaceRoot
                    ? { projectCheckout: clone.phase === "done" ? "cloned" : "pending" }
                    : {}),
                });
              }
              const resource = input.resource;
              const localWorkspaceRoot = Effect.gen(function* () {
                const thread = yield* threadManagement
                  .getThreadRecords(resource.threadId, [])
                  .pipe(
                    Effect.mapError(
                      (cause) => new AssetWorkspaceContextResolutionError({ resource, cause }),
                    ),
                  );
                const project = yield* projectService
                  .getById(thread.thread.projectId)
                  .pipe(
                    Effect.mapError(
                      (cause) => new AssetWorkspaceContextResolutionError({ resource, cause }),
                    ),
                  );
                if (Option.isNone(project)) {
                  return yield* new AssetWorkspaceContextNotFoundError({ resource });
                }
                return thread.thread.worktreePath ?? project.value.workspaceRoot;
              });
              return yield* issueThreadAssetUrl({
                resource,
                viewer: principal.userId,
                threadWorkspace,
                localWorkspaceRoot,
              });
            }),
          [WS_METHODS.assetsPersistChatAttachments]: (input) =>
            persistChatAttachments(input).pipe(Effect.map((attachments) => ({ attachments }))),
          [WS_METHODS.subscribeVcsBranch]: (input) =>
            vcsStatusBroadcaster.streamBranchStatus(input),
          [WS_METHODS.vcsRefreshBranch]: (input) =>
            vcsStatusBroadcaster.refreshBranchStatus(input).pipe(Effect.asVoid),
          [WS_METHODS.subscribeWorktreeSetup]: (input) =>
            worktreeSetupTracker
              .stream(input)
              .pipe(whileAllowed(WS_METHODS.subscribeWorktreeSetup, input)),
          [WS_METHODS.subscribeHtmlPreviewTheme]: (input) =>
            threadViewers
              .watchPreviewTheme(input.threadId, input.theme)
              .pipe(whileAllowed(WS_METHODS.subscribeHtmlPreviewTheme, input)),
          [WS_METHODS.worktreeSetupCancel]: (input) =>
            worktreeSetupTracker
              .cancel(input.threadId)
              .pipe(Effect.map((cancelled) => ({ cancelled }))),
          [WS_METHODS.vcsRefreshStatus]: (input) =>
            vcsStatusBroadcaster
              .refreshStatus(input.cwd, { localOnly: input.localOnly ?? false })
              .pipe(
                Effect.map((result) =>
                  input.omitResult === true
                    ? {
                        omitted: true as const,
                        ...(result.refsDigest === undefined
                          ? {}
                          : { refsDigest: result.refsDigest }),
                      }
                    : result,
                ),
              ),
          [WS_METHODS.vcsPull]: (input) =>
            gitWorkflow.pullCurrentBranch(input.cwd).pipe(
              Effect.matchCauseEffect({
                onFailure: (cause) => Effect.failCause(cause),
                onSuccess: (result) =>
                  refreshStatusForCwd(input.cwd).pipe(
                    Effect.ignore({ log: true }),
                    Effect.as(result),
                  ),
              }),
            ),
          [WS_METHODS.gitRunStackedAction]: (input) =>
            Stream.unwrap(
              Effect.context<Effect.Services<ReturnType<typeof assertCheckoutIdle>>>().pipe(
                Effect.map((services) =>
                  runGitStackedActionStream(input, {
                    gitWorkflow,
                    refreshStatus: refreshStatusForCwd,
                    beforeCheckout: assertCheckoutIdle(
                      "GitWorkflowService.runStackedAction",
                      input.cwd,
                    ).pipe(Effect.provide(services)),
                    onSuccess: (result) =>
                      (input.threadId === undefined
                        ? Effect.void
                        : linkCreatedPullRequest({
                            threadId: input.threadId,
                            cwd: input.cwd,
                            result,
                            commandId: serverCommandId("pr-created-link"),
                          }).pipe(
                            Effect.provideService(Orchestrator.OrchestratorV2, orchestrationEngine),
                            Effect.provideService(ProjectService.ProjectService, projectService),
                            Effect.provideService(
                              RepositoryIdentityResolver.RepositoryIdentityResolver,
                              repositoryIdentityResolver,
                            ),
                          )
                      ).pipe(
                        Effect.andThen(
                          refreshPushedPullRequests(input, result).pipe(
                            Effect.provideService(Orchestrator.OrchestratorV2, orchestrationEngine),
                            Effect.provideService(ProjectStore.ProjectStoreV2, projectStore),
                            Effect.provideService(
                              PullRequestService.PullRequestService,
                              pullRequests,
                            ),
                          ),
                        ),
                      ),
                  }),
                ),
              ),
            ),
          [WS_METHODS.gitResolvePullRequest]: (input) => gitWorkflow.resolvePullRequest(input),
          [WS_METHODS.gitPreparePullRequestThread]: (input) =>
            (input.mode === "local"
              ? assertCheckoutIdle("GitWorkflowService.preparePullRequestThread", input.cwd)
              : Effect.void
            ).pipe(
              Effect.andThen(gitWorkflow.preparePullRequestThread(input)),
              Effect.tap(() => refreshStatusForCwd(input.cwd)),
            ),
          [WS_METHODS.vcsListRefs]: (input) => gitWorkflow.listRefs(input),
          [WS_METHODS.vcsCreateWorktree]: (input) =>
            // A project that tracks repositories gets a task folder, as its new worktree threads do.
            taskFolders.createForProjectFolder(input, { projectCommands }).pipe(
              Effect.mapError(
                (cause) =>
                  new GitCommandError({
                    operation: "TaskFolders.create",
                    command: "git worktree add",
                    cwd: input.cwd,
                    detail: cause.detail,
                  }),
              ),
              Effect.filterOrElse(
                (created) => created !== null,
                () => gitWorkflow.createWorktree(input),
              ),
              Effect.tap(() => refreshStatusForCwd(input.cwd)),
            ),
          [WS_METHODS.vcsRemoveWorktree]: (input) =>
            taskFolders
              .removeWorktree({
                cwd: input.cwd,
                path: input.path,
                force: input.force === true,
                projectCommands,
              })
              .pipe(
                Effect.mapError((cause) =>
                  cause._tag === "TaskFolderError"
                    ? new GitCommandError({
                        operation: "TaskFolders.remove",
                        command: "git worktree remove",
                        cwd: input.cwd,
                        detail: cause.detail,
                      })
                    : cause,
                ),
                // No project-root refresh here: the client awaits vcs.refreshStatus right after, and a
                // second refresh would queue behind this one and reread an unchanged repository.
                // Subscribers of the removed checkout learn it is no longer a repository.
                Effect.tap(() =>
                  vcsStatusBroadcaster
                    .refreshLocalStatus(input.path)
                    .pipe(Effect.ignoreCause({ log: true }), Effect.forkDetach, Effect.asVoid),
                ),
              ),
          [WS_METHODS.vcsCreateRef]: (input) =>
            (input.switchRef
              ? assertCheckoutIdle("GitWorkflowService.createRef", input.cwd)
              : Effect.void
            ).pipe(
              Effect.andThen(gitWorkflow.createRef(input)),
              Effect.tap(() =>
                input.switchRef
                  ? vcsStatusBroadcaster.refreshAfterCheckout(input.cwd)
                  : refreshStatusForCwd(input.cwd),
              ),
            ),
          [WS_METHODS.vcsSwitchRef]: (input) =>
            assertCheckoutIdle("GitWorkflowService.switchRef", input.cwd).pipe(
              Effect.andThen(gitWorkflow.switchRef(input)),
              Effect.tap(() => vcsStatusBroadcaster.refreshAfterCheckout(input.cwd)),
            ),
          [WS_METHODS.vcsInit]: (input) =>
            vcsProvisioning
              .initRepository(input)
              .pipe(Effect.tap(() => refreshStatusForCwd(input.cwd))),
          [WS_METHODS.reviewGetBranchCommits]: (input) => review.getBranchCommits(input),
          [WS_METHODS.reviewGetDiffFileContents]: (input) => review.getDiffFileContents(input),
          [WS_METHODS.previewOpen]: (input) => threadWorkspace.previewOpen(input, workspaceCaller),
          [WS_METHODS.previewResize]: (input) =>
            threadWorkspace.previewResize(input, workspaceCaller),
          [WS_METHODS.previewAdjust]: (input) =>
            threadWorkspace.previewAdjust(input, workspaceCaller),
          [WS_METHODS.previewClose]: (input) =>
            threadWorkspace.previewClose(input, workspaceCaller),
          [WS_METHODS.previewList]: (input) =>
            Effect.zipWith(
              threadWorkspace.previewList(input, workspaceCaller),
              withoutHiddenThreads([input], (item) => item.threadId),
              (result, shown) => (shown.length === 0 ? { ...result, sessions: [] } : result),
            ),
          // Only the caller's own profiles; every User's is the Owner's separate action.
          [WS_METHODS.previewClearProfile]: (input) =>
            serverBrowser.clearProfile({
              userId: PreviewProfiles.profileUserOf(principal.userId),
              profileId: input.profileId,
            }),
          [WS_METHODS.previewClearAllProfiles]: () => serverBrowser.clearAllProfiles,
          [WS_METHODS.previewReportProfiles]: (input) => reportProfiles(input),
          [WS_METHODS.previewReportStatus]: (input) =>
            threadWorkspace.previewReportStatus(input, workspaceCaller),
          [WS_METHODS.subscribePreviewEvents]: (_input) =>
            threadWorkspace.previewEvents.pipe(
              Stream.mapEffect((event) => withoutHiddenThreads([event], (item) => item.threadId)),
              Stream.flatMap((events) => Stream.fromIterable(events)),
            ),
          [WS_METHODS.deviceConfigure]: (input) => deviceService.configure(input),
          [WS_METHODS.deviceTestHost]: (input) => deviceService.testHost(input),
          [WS_METHODS.deviceEasAccount]: (input) => deviceService.easAccount(input),
          [WS_METHODS.deviceSimlockIdentity]: (input) => deviceService.simlockIdentity(input),
          [WS_METHODS.deviceList]: (input) =>
            (input.inspectOnly && !input.updateTool
              ? deviceService.inspect
              : authorizeEffect(
                  requiredScopeForDeviceList(input),
                  input.updateTool
                    ? deviceService.updateTool(input.updateTool)
                    : input.retryHostId
                      ? deviceService.retryHost(input.retryHostId)
                      : deviceService.list,
                )
            ).pipe(Effect.flatMap(deviceStateForViewer)),
          [WS_METHODS.deviceOpen]: (input) =>
            threadWorkspaceRoot(input.threadId).pipe(
              Effect.flatMap((workspaceRoot) => deviceService.open(input, { workspaceRoot })),
            ),
          [WS_METHODS.deviceClose]: (input) => deviceService.close(input),
          [WS_METHODS.deviceShutdown]: (input) => deviceService.shutdown(input),
          // Another Space's device (one open only in its Threads) answers like a missing one.
          [WS_METHODS.deviceDetail]: Effect.fnUntraced(function* (input) {
            const allowed = yield* DeviceAccess.mayUseDevice(
              yield* deviceViewer,
              yield* deviceService.state,
              {
                hostId: input.hostId,
                deviceId: input.deviceId,
                threadId: undefined,
                control: false,
              },
            );
            if (!allowed) {
              return yield* new DeviceNotFoundError({
                hostId: input.hostId ?? "local",
                deviceId: input.deviceId,
              });
            }
            return yield* deviceService.detail(input);
          }),
          [WS_METHODS.deviceAction]: (input) => deviceService.action(input),
          [WS_METHODS.subscribeDeviceState]: (_input) =>
            DeviceService.stateStream(deviceService).pipe(Stream.mapEffect(deviceStateForViewer)),
          // Only a server listed for the User (see `ownLocalServers`) is theirs to stop.
          [WS_METHODS.previewStopLocalServer]: Effect.fnUntraced(function* (input) {
            if (!(yield* currentVisibility).all) {
              const own = yield* ownLocalServers(yield* portDiscovery.scan());
              if (!own.some((server) => server.pid === input.pid && server.port === input.port)) {
                return yield* new PreviewStopLocalServerError({ reason: "not-found" });
              }
            }
            return yield* portDiscovery.stopServer(input);
          }),
          [WS_METHODS.previewProxyUrl]: (input) =>
            Option.match(hubPreviews, {
              onNone: () =>
                Effect.fail(
                  new PreviewEnvironmentUnavailableError({
                    threadId: input.threadId,
                    reason: "outside_thread_workspace",
                  }),
                ),
              onSome: (previews) =>
                previews.address({
                  userId: principal.userId,
                  sessionId: principal.sessionId,
                  threadId: input.threadId,
                  port: input.port,
                }),
            }),
          [WS_METHODS.subscribeDiscoveredLocalServers]: (input) =>
            Stream.callback<DiscoveredLocalServerList>((queue) =>
              Effect.gen(function* () {
                const configuredUrls = input.configuredUrls ?? [];
                yield* portDiscovery.retain;
                const initial = yield* portDiscovery.scan(configuredUrls);
                const initialScannedAt = DateTime.formatIso(yield* DateTime.now);
                yield* Queue.offer(queue, {
                  servers: yield* ownLocalServers(initial),
                  scannedAt: initialScannedAt,
                  configuredUrlProbing: true,
                });
                yield* portDiscovery.subscribe(
                  { configuredUrls, initialSnapshot: initial },
                  (servers) =>
                    Effect.gen(function* () {
                      const scannedAt = DateTime.formatIso(yield* DateTime.now);
                      yield* Queue.offer(queue, {
                        servers: yield* ownLocalServers(servers),
                        scannedAt,
                        configuredUrlProbing: true,
                      });
                    }),
                );
              }),
            ),
        });
        const splitHandlers: Pick<typeof handlers, SplitWsRpc["_tag"]> = handlers;
        const hubHandlers: Pick<typeof handlers, HubWsRpc["_tag"]> = handlers;
        const otherHandlers: Pick<typeof handlers, OtherWsRpc["_tag"]> = handlers;
        return Context.merge(
          Context.merge(
            yield* SplitWsRpcGroup.toHandlers(splitHandlers),
            yield* HubWsRpcGroup.toHandlers(hubHandlers),
          ),
          yield* OtherWsRpcGroup.toHandlers(otherHandlers),
        );
      }),
    ),
  );

const isClientSurface = Schema.is(ClientSurface);
/** Which client opened the socket, as it says; it only labels the connection's traces. */
const readClientSurface = (url: URL) => {
  const surface = url.searchParams.get("clientSurface");
  return isClientSurface(surface) ? surface : undefined;
};

// Default socket-level Defect frames end every pending client request.
export const WS_RPC_SERVER_OPTIONS = {
  disableTracing: true,
  disableFatalDefects: true,
} as const;

export interface WsConnectionContext {
  readonly session: EnvironmentAuth.AuthenticatedSession;
  readonly settingsClient: ServerSettings.SettingsClient;
  readonly directFileAttachments?: ExecutionEnvironmentCapabilities["fileAttachments"] | undefined;
  readonly middleware: Layer.Layer<
    RpcScopeAuthorization | RpcInstrumentation.RpcInstrumentation,
    never,
    | EnvironmentAuthenticatedPrincipal
    | SpaceVisibility.CurrentViewer
    | SpaceVisibility.SpaceVisibility
  >;
}

export const makeWsRoute = <E, R>(
  startRpcServer: (
    connection: WsConnectionContext,
  ) => Effect.Effect<
    unknown,
    E,
    | R
    | RpcServer.Protocol
    | RpcSerialization.RpcSerialization
    | Scope.Scope
    | EnvironmentAuthenticatedPrincipal
    | SpaceVisibility.CurrentViewer
  >,
) =>
  HttpRouter.add(
    "GET",
    "/ws",
    Effect.gen(function* () {
      const request = yield* HttpServerRequest.HttpServerRequest;
      const url = requestUrl(request);
      if (Option.isNone(url) || !hasCompatibleOrchestrationProtocol(url.value)) {
        return HttpServerResponse.jsonUnsafe(
          {
            code: "orchestration_protocol_incompatible",
            message: `Update this client to one that supports orchestration protocol ${ORCHESTRATION_PROTOCOL_VERSION}.`,
            orchestrationProtocolVersion: ORCHESTRATION_PROTOCOL_VERSION,
          },
          { status: 426 },
        );
      }
      const serverAuth = yield* EnvironmentAuth.EnvironmentAuth;
      const sessions = yield* SessionStore.SessionStore;
      const session = yield* serverAuth.authenticateWebSocketUpgrade(request, "rpc").pipe(
        Effect.catchIf(EnvironmentAuth.isServerAuthCredentialError, (error) =>
          failEnvironmentAuthInvalid(
            EnvironmentAuth.serverAuthCredentialReason(error),
            EnvironmentAuth.serverAuthDpopFailureReason(error),
            EnvironmentAuth.serverAuthCredentialFailureReason(error),
          ),
        ),
        Effect.catchIf(EnvironmentAuth.isServerAuthInternalError, (error) =>
          failEnvironmentInternal("internal_error", error),
        ),
      );
      // Desktop bootstrap sessions connect to their own backend, including same-machine WSL.
      if (session.subject === "desktop-bootstrap") {
        delete NodeHttpServerRequest.toIncomingMessage(request).headers["sec-websocket-extensions"];
      }
      // Subscribed before the connection reads what it may see, so no Membership change between
      // the two is missed.
      const ends = yield* connectionEnds(session);
      const ackWindow = parseSocketAckWindow(
        url.value.searchParams.get(SOCKET_ACK_WINDOW_QUERY_PARAM),
      );
      const middleware = Layer.merge(
        RpcAuthorization.layer,
        RpcInstrumentation.makeRpcInstrumentationLayer({
          userAgent: request.headers["user-agent"],
          surface: readClientSurface(url.value),
        }),
      );
      const connection: WsConnectionContext = {
        session,
        settingsClient: readSettingsClient(url.value),
        directFileAttachments: isDirectRouteRequest(request)
          ? {
              maxUploadBytes: PROVIDER_SEND_TURN_MAX_DIRECT_FILE_BYTES,
              ...(isTailscalePeerRequest(request) ? { tailscalePeer: true as const } : {}),
            }
          : undefined,
        middleware,
      };
      const rpcWebSocketHttpEffect = yield* Effect.gen(function* () {
        const { protocol, httpEffect } = yield* RpcServer.makeProtocolWithHttpEffectWebsocket;
        yield* startRpcServer(connection).pipe(
          Effect.provide(
            // What the connection may see, resolved once and refreshed on a Membership change.
            SpaceVisibility.layerCurrentViewer.pipe(
              // One principal per connection, read by the authorization middleware and the handlers.
              Layer.provideMerge(CurrentPrincipal.layer(session)),
            ),
          ),
          Effect.provideService(RpcServer.Protocol, withOutputWindow(protocol, { ackWindow })),
          Effect.forkScoped,
        );
        return httpEffect;
      }).pipe(Effect.provide(RpcSerialization.layerJson));
      const splitFrames = url.value.searchParams.has(SOCKET_FRAME_PARTS_QUERY_PARAM);
      const framedRpcWebSocketHttpEffect = rpcWebSocketHttpEffect.pipe(
        Effect.provideService(
          HttpServerRequest.HttpServerRequest,
          // The RPC server upgrades the request itself, so its socket is
          // wrapped through the request it reads.
          Object.create(request, {
            upgrade: {
              value: Effect.map(request.upgrade, (socket) =>
                withSocketHeartbeat(splitFrames ? splitLargeSocketFrames(socket) : socket),
              ),
            },
          }),
        ),
      );
      return yield* Effect.acquireUseRelease(
        sessions.markConnected(session.sessionId),
        () =>
          Effect.raceFirst(
            framedRpcWebSocketHttpEffect,
            ends.pipe(
              Effect.as(HttpServerResponse.empty()),
              Effect.catchTags({
                SessionCredentialVerificationError: (error) =>
                  failEnvironmentInternal("internal_error", error),
              }),
            ),
          ),
        () => sessions.markDisconnected(session.sessionId),
      );
    }).pipe(
      Effect.catchTags({
        EnvironmentAuthInvalidError: HttpServerRespondable.toResponse,
        EnvironmentInternalError: HttpServerRespondable.toResponse,
      }),
    ),
  );

export const layer = Layer.unwrap(
  Effect.gen(function* () {
    const serverBrowser = yield* ServerBrowser.ServerBrowser;
    const providerMaintenanceRunner = yield* ProviderMaintenanceRunner.ProviderMaintenanceRunner;
    const pullRequests = yield* PullRequestService.PullRequestService;
    const issues = yield* IssueService.IssueService;
    const threadIssues = yield* ThreadIssueService.ThreadIssueService;
    const issueTrackers = yield* IssueTrackerConnections.IssueTrackerConnections;
    const reviewGuides = yield* PullRequestReviewGuideService.PullRequestReviewGuideService;
    const sql = yield* SqlClient.SqlClient;
    return makeWsRoute((connection) =>
      RpcServer.make(ServerWsRpcGroup, WS_RPC_SERVER_OPTIONS).pipe(
        Effect.provide(
          Layer.merge(
            connection.middleware,
            Layer.unwrap(
              // A client reports its own User's profiles, never another's.
              Effect.map(
                serverBrowser.profileReporter(
                  PreviewProfiles.profileUserOf(connection.session.userId),
                ),
                (reportProfiles) =>
                  layerWsRpc(
                    serverBrowser,
                    reportProfiles,
                    connection.settingsClient,
                    connection.directFileAttachments,
                  ),
              ),
            ).pipe(
              // Handler-context reporters see only request defects, not server-wide defects.
              Layer.provide(DefectReporter.layer),
              Layer.provide(AcpRegistrySessions.layer),
              Layer.provide(Layer.succeed(SqlClient.SqlClient, sql)),
              // Installs outlive the connection that started them and lock across clients.
              Layer.provide(
                Layer.succeed(
                  ProviderMaintenanceRunner.ProviderMaintenanceRunner,
                  providerMaintenanceRunner,
                ),
              ),
              // Share server-lifetime PR caches so WS mutations invalidate every client's HTTP diffs.
              Layer.provide(Layer.succeed(PullRequestService.PullRequestService, pullRequests)),
              Layer.provide(Layer.succeed(IssueService.IssueService, issues)),
              Layer.provide(Layer.succeed(ThreadIssueService.ThreadIssueService, threadIssues)),
              Layer.provide(
                Layer.succeed(IssueTrackerConnections.IssueTrackerConnections, issueTrackers),
              ),
              Layer.provide(OtlpEndpointCheck.layer),
              Layer.provide(
                Layer.succeed(
                  PullRequestReviewGuideService.PullRequestReviewGuideService,
                  reviewGuides,
                ),
              ),
              Layer.provide(
                SourceControlDiscovery.layer.pipe(
                  Layer.provide(
                    SourceControlProviderRegistry.layer.pipe(
                      Layer.provide(SourceControlBuiltInDrivers.layer),
                      Layer.provideMerge(GitVcsDriver.layer),
                      Layer.provide(
                        VcsDriverRegistry.layer.pipe(Layer.provide(VcsProjectConfig.layer)),
                      ),
                    ),
                  ),
                ),
              ),
            ),
          ),
        ),
      ),
    );
  }),
);
