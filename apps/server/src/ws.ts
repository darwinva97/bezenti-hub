import {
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
// @effect-diagnostics-next-line nodeBuiltinImport:off -- A synchronous digest inside the pure provider mapping.
import * as NodeCrypto from "node:crypto";
import * as FeatureFlags from "@t3tools/shared/FeatureFlags";
import * as HostProcess from "@t3tools/shared/HostProcess";
import * as Context from "effect/Context";
import * as NodeHttpServerRequest from "@effect/platform-node/NodeHttpServerRequest";
import * as SecureRandom from "effect/crypto/SecureRandom";
import * as Orchestrator from "./orchestration-v2/Orchestrator.ts";

import * as DateTime from "effect/DateTime";
import * as Duration from "effect/Duration";
import * as Base64 from "effect/encoding/Base64";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import * as Queue from "effect/Queue";
import * as Ref from "effect/Ref";
import * as Schema from "effect/Schema";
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
  type AuthEnvironmentScope,
  ProviderDriverKind,
  type ScheduledTaskListResult,
  WorkflowRequestError,
  AuthSessionId,
  type AgentSessionScanResult,
  type DiscoveredLocalServer,
  DeviceNotFoundError,
  type DeviceServiceState,
  type DiscoveredLocalServerList,
  type ProjectCloneSnapshot,
  PreviewStopLocalServerError,
  SpaceActionDeniedError,
  type GitActionProgressEvent,
  type GitManagerServiceError,
  type MessageId,
  type AcpRegistryDeleteSessionInput,
  type AcpRegistryDisableProviderInput,
  type AcpRegistryListProvidersInput,
  type AcpRegistryListSessionsInput,
  type AcpRegistrySetProviderInput,
  OrchestrationGetFullThreadDiffError,
  OrchestrationSearchThreadsError,
  OrchestrationV2SearchThreadError,
  OrchestrationGetTurnDiffError,
  ORCHESTRATION_V2_WS_METHODS,
  ORCHESTRATION_PROTOCOL_QUERY_PARAM,
  CLIENT_CAPABILITIES_QUERY_PARAM,
  HTTP_USAGE_LIMIT_SOURCES_CAPABILITY,
  SETTINGS_SECRET_REFERENCES_CAPABILITY,
  ORCHESTRATION_PROTOCOL_VERSION,
  OrchestrationV2DispatchCommandError,
  OrchestrationV2GetShellSnapshotError,
  OrchestrationV2CommandOutputError,
  OrchestrationV2GetThreadProjectionError,
  OrchestrationV2ThreadLaunchError,
  type ProjectMutation,
  ProjectMutationError,
  ProviderUploadFeedbackError,
  ProviderSetupError,
  type ServerLifecycleStreamEvent,
  type ServerConfigStreamEvent,
  type IssueListInput,
  type ProjectId,
  type ServerProvider,
  serverProviderDeltas,
  AssetWorkspaceContextNotFoundError,
  AssetWorkspaceContextResolutionError,
  SOURCE_CONTROL_MEDIA_ASSET,
  ChatAttachmentId,
  PersistChatAttachmentsError,
  RpcClientId,
  EnvironmentAuthenticatedPrincipal,
  EnvironmentAuthorizationError,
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
import * as NativeChildWorkQuery from "./orchestration-v2/NativeChildWorkQuery.ts";
import * as ServerConfig from "./config.ts";
import * as EnvironmentTheme from "./environmentTheme.ts";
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
import {
  buildBoundedThreadProjection,
  THREAD_HISTORY_SNAPSHOT_ROW_LIMIT,
} from "./orchestration-v2/threadHistoryPaging.ts";
import { projectThreadProjectionForWire } from "./orchestration-v2/WireProjection.ts";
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
import * as ScratchThreadPromotion from "./project/ScratchThreadPromotion.ts";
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
import { RpcInstrumentation, rpcInstrumentationLayer } from "./observability/RpcInstrumentation.ts";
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
import * as SourceControlRateLimit from "@t3tools/source-control-core/server/SourceControlRateLimit";
import {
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

import { resolveOpenDiscoveryForConfig, withLateConfigDiscovery } from "./wsConfigDiscovery.ts";
import {
  enrichProjectShells,
  subscribeOrchestrationV2Shell,
  subscribeOrchestrationV2Thread,
  withoutResumeCursor,
} from "./wsOrchestrationSubscriptions.ts";

const isProviderUploadFeedbackError = Schema.is(ProviderUploadFeedbackError);
const isAiAccountChoiceError = Schema.is(AiAccountChoiceError);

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
const machineCatalogDigest = (provider: Pick<ServerProvider, "slashCommands" | "skills">) =>
  NodeCrypto.createHash("sha256")
    .update(JSON.stringify([provider.slashCommands, provider.skills]))
    .digest("hex")
    .slice(0, 16);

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
          slashCommands: [],
          skills: [],
          catalogDigest: machineCatalogDigest(provider),
        }
      : { ...provider, ...machineCatalogNames(provider) };
  });
}

// Deltas are taken from the list this client last received, which a late snapshot replaces.
const withProviderStatusDeltas = (sent: ReadonlyArray<ServerProvider>) =>
  Stream.mapAccum(
    () => sent,
    (
      previous,
      event: ServerConfigStreamEvent,
    ): readonly [ReadonlyArray<ServerProvider>, ReadonlyArray<ServerConfigStreamEvent>] => {
      if (event.type === "snapshot") return [event.config.providers, [event]];
      if (event.type !== "providerStatuses") return [previous, [event]];
      const { providers } = event.payload;
      return [
        providers,
        [
          {
            version: 1,
            type: "providerStatusDeltas",
            payload: { providers: serverProviderDeltas(previous, providers) },
          },
        ],
      ];
    },
  );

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
const ServerWsRpcGroup = WsRpcGroup.middleware(RpcInstrumentation);

// RpcGroup.toLayer derives each handler's requirements by scanning every RPC in
// the group, so its type cost grows with handlers × RPCs. Near 200 methods that
// crosses TypeScript's instantiation limit and the layer's requirements degrade to
// `any`, so the handlers are registered as two disjoint, smaller groups.
type ServerWsRpc = RpcGroup.Rpcs<typeof ServerWsRpcGroup>;
const SPLIT_WS_RPC_PREFIXES = [
  "server",
  "pullRequests",
  "issues",
  "issueTrackers",
  "provider",
  "orchestration",
] as const;
type SplitWsRpc = Extract<
  ServerWsRpc,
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
] as const;
type HubWsRpc = Extract<
  ServerWsRpc,
  { readonly _tag: `${(typeof HUB_WS_RPC_PREFIXES)[number]}.${string}` }
>;
type OtherWsRpc = Exclude<ServerWsRpc, SplitWsRpc | HubWsRpc>;
const isSplitWsRpc = (rpc: ServerWsRpc): rpc is SplitWsRpc =>
  SPLIT_WS_RPC_PREFIXES.some((prefix) => rpc._tag.startsWith(`${prefix}.`));
const isHubWsRpc = (rpc: ServerWsRpc): rpc is HubWsRpc =>
  HUB_WS_RPC_PREFIXES.some((prefix) => rpc._tag.startsWith(`${prefix}.`));
const isOtherWsRpc = (rpc: ServerWsRpc): rpc is OtherWsRpc =>
  !isSplitWsRpc(rpc) && !isHubWsRpc(rpc);
const serverWsRpcs = Array.from(ServerWsRpcGroup.requests.values());
const SplitWsRpcGroup = RpcGroup.make(...serverWsRpcs.filter(isSplitWsRpc));
const HubWsRpcGroup = RpcGroup.make(...serverWsRpcs.filter(isHubWsRpc));
const OtherWsRpcGroup = RpcGroup.make(...serverWsRpcs.filter(isOtherWsRpc));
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

export const layerWsRpc = (
  serverBrowser: ServerBrowser.ServerBrowser["Service"],
  reportProfiles: ServerBrowser.ProfileReporter,
  settingsClient: ServerSettings.SettingsClient,
) =>
  Layer.effectContext(
    Effect.gen(function* () {
      const principal = yield* EnvironmentAuthenticatedPrincipal;
      const currentSessionId = principal.sessionId;
      // What this connection may see; every Project and Thread read below filters by it.
      const viewer = yield* SpaceVisibility.CurrentViewer;
      const { visibility: currentVisibility } = viewer;
      // Streams on one Thread end, as if it were gone, once an access change hides it.
      const whileAllowed = <E2 = never>(
        method: string,
        payload: unknown,
        onLost: (lost: AccessLost) => Effect.Effect<void, E2> = () => Effect.void,
      ) => untilAccessLost(method, payload, viewer, spaceVisibility, principal.userId, onLost);
      const spaceVisibility = yield* SpaceVisibility.SpaceVisibility;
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
      const projectService = yield* ProjectService.ProjectService;
      const managedFolders = yield* ManagedProjectFolders.ManagedProjectFolders;
      const scratchThreadPromotion = yield* ScratchThreadPromotion.ScratchThreadPromotion;
      const eventLoopMonitor = yield* EventLoopMonitor.EventLoopMonitor;
      const threadSearch = yield* ThreadSearch.ThreadSearch;

      const providerSessionsV2 = yield* ProviderSessionManager.ProviderSessionManagerV2;
      const mcpAppRequests = yield* McpAppRequests.McpAppRequests;
      const mcpSignIn = yield* McpSignIn.McpSignIn;
      const threadLaunch = yield* ThreadLaunchService.ThreadLaunchService;
      const commandOutputHub = yield* CommandOutputHub.CommandOutputHub;
      const threadViewers = yield* ThreadViewers.ThreadViewers;
      const providerSessionManager = yield* ProviderSessionManager.ProviderSessionManagerV2;
      const scheduledTasks = yield* ScheduledTasks.ScheduledTaskService;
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
      const deviceHostContext =
        yield* Effect.context<Effect.Services<ReturnType<typeof remoteSshDeviceHosts>>>();
      const orchestrationEngine = yield* Orchestrator.OrchestratorV2;
      const random = yield* SecureRandom.SecureRandom;
      // RPC client ids are only unique within one socket; terminals share viewers across sockets.
      const terminalViewerPrefix = yield* random.uuidV4();
      const terminalViewerId = (metadata: { readonly client: { readonly id: number } }) =>
        `${terminalViewerPrefix}:${metadata.client.id}`;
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
      const keybindings = yield* Keybindings.Keybindings;
      const featureFlags = yield* FeatureFlags.FeatureFlags;
      const environmentTheme = yield* EnvironmentTheme.EnvironmentThemeService;
      const externalLauncher = yield* ExternalLauncher.ExternalLauncher;
      const remoteOpenTargets = yield* RemoteOpenTargets.RemoteOpenTargets;
      const directEndpoints = yield* DirectEndpoints.DirectEndpoints;
      const gitWorkflow = yield* GitWorkflowService.GitWorkflowService;
      const review = yield* ReviewService.ReviewService;
      const vcsProvisioning = yield* VcsProvisioningService.VcsProvisioningService;
      const vcsStatusBroadcaster = yield* VcsStatusBroadcaster.VcsStatusBroadcaster;
      // What has no Thread (metadata, port discovery) acts on the Hub machine.
      const {
        files: workspaceFileSystem,
        terminals: terminalManager,
        ports: portDiscovery,
      } = yield* EnvironmentExecutor.hubMachineWorkspaceRpc;
      // Files, search, browse, terminals and previews of a Thread act on its Active environment.
      const threadWorkspace = yield* Effect.serviceOption(ThreadWorkspace.ThreadWorkspace).pipe(
        // A host without Environments (some tests) answers every call on this machine.
        Effect.flatMap(
          Option.match({ onSome: Effect.succeed, onNone: () => ThreadWorkspace.make }),
        ),
      );
      const workspaceCaller = { userId: principal.userId };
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
          ? Effect.fail(new ProjectMemoryError({ message: "This server keeps no Project memory." }))
          : run(projectMemory.value, principal.userId);
      const hubPreviews = yield* Effect.serviceOption(HubPreviews.HubPreviews);
      const providerRegistry = yield* ProviderRegistry.ProviderRegistry;
      const providerInstances = yield* ProviderInstanceRegistry.ProviderInstanceRegistry;
      const acpRegistryCatalog = yield* AcpRegistrySupport.AcpRegistryCatalog;
      const acpRegistryRuntimeCoordinator =
        yield* AcpRegistryRuntimeCoordinator.AcpRegistryRuntimeCoordinator;
      const acpRegistrySessions = yield* AcpRegistrySessions.AcpRegistrySessions;
      const providerMaintenanceRunner = yield* ProviderMaintenanceRunner.ProviderMaintenanceRunner;
      const providerAuth = yield* ProviderAuthService.ProviderAuthService;
      const providerInstallation = yield* ProviderInstallation.ProviderInstallation;
      const config = yield* ServerConfig.ServerConfig;
      const lifecycleEvents = yield* ServerLifecycleEvents.ServerLifecycleEvents;
      const storageCleanup = yield* StorageCleanup.StorageCleanup;
      const databaseStorage = yield* DatabaseStorage.DatabaseStorage;
      const serverSettings = yield* ServerSettings.ServerSettingsService;
      const secretResolver = yield* SecretResolver.SecretResolver;
      const startup = yield* ServerRuntimeStartup.ServerRuntimeStartup;
      const workspaceFolders = yield* WorkspaceFolders.WorkspaceFolders;
      const taskFolders = yield* TaskFolders.TaskFolders;
      const layoutCommandApprovalWrites =
        yield* LayoutCommandApprovalWrites.LayoutCommandApprovalWrites;
      const serverEnvironment = yield* ServerEnvironment.ServerEnvironment;
      const backgroundPolicy = yield* BackgroundPolicy.BackgroundPolicy;
      const rpcClientIds = yield* Ref.make(new Set<RpcClientId>());
      yield* Effect.addFinalizer(() =>
        Ref.get(rpcClientIds).pipe(
          Effect.flatMap((clientIds) =>
            Effect.forEach(
              clientIds,
              (clientId) => backgroundPolicy.removeRpcClient(currentSessionId, clientId),
              {
                discard: true,
              },
            ),
          ),
          Effect.ignore,
        ),
      );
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
        if (sameInstance && current.aiAccountId === input.aiAccountId && current.model === model) {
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
                : { type: "provider.switch", commandId, threadId: input.threadId, modelSelection },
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
      const openedPullRequestRead = Effect.provideService(SourceControlRateLimit.Interactive, true);
      const processDiagnostics = yield* ProcessDiagnostics.ProcessDiagnostics;
      const triage = yield* TriageService.TriageService;
      const hostResources = yield* HostResources.HostResources;
      const processResourceMonitor = yield* ProcessResourceMonitor.ProcessResourceMonitor;
      const resourceTelemetry = yield* ResourceTelemetry.ResourceTelemetry;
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

      // A project's layout command is its owner's code: only a session that may already run
      // commands on the host has it run from a worktree request.
      const projectCommands: TaskFolders.ProjectCommands =
        principal.scopes.has(AuthOrchestrationOperateScope) ||
        principal.scopes.has(AuthTerminalOperateScope)
          ? "permitted"
          : "request-not-permitted";
      const authorizeEffect = <A, E, R>(
        requiredScope: AuthEnvironmentScope,
        effect: Effect.Effect<A, E, R>,
      ): Effect.Effect<A, E | EnvironmentAuthorizationError, R> =>
        principal.scopes.has(requiredScope)
          ? effect
          : Effect.fail(rpcAuthorizationError(requiredScope));

      const listAcpRegistrySessions = Effect.fn("ws.acpRegistry.listSessions")(function* (
        input: AcpRegistryListSessionsInput,
      ) {
        const project = yield* acpRegistrySessions.project(input.projectId);
        const { instance, manager } = yield* acpRegistrySessions.sessionManager(input.instanceId);
        // Only a probed agent advertises listing, so a read never installs or first-starts one.
        const snapshot = yield* instance.snapshot.getSnapshot;
        if (snapshot.nativeSessions?.canList !== true) {
          return yield* new AcpRegistryOperationError({
            reason: "session_list_unsupported",
            message: "The ACP agent does not advertise session listing.",
          });
        }
        const listed = yield* manager.listSessions({
          cwd: project.workspaceRoot,
          ...(input.cursor === undefined ? {} : { cursor: input.cursor }),
        });
        const sessions = yield* Effect.forEach(
          listed.sessions,
          (session) => {
            const idInput = {
              driver: instance.driverKind,
              instanceId: input.instanceId,
              sessionId: session.sessionId,
            };
            return acpRegistrySessions.findOwner(idInput).pipe(
              Effect.flatMap((owner) => {
                const threadId = owner ?? AcpRegistrySessions.importedThreadId(idInput);
                return threadManagement.getThreadShell(threadId).pipe(
                  Effect.map((thread) => ({
                    ...session,
                    importedThreadId: thread === null ? null : threadId,
                    ...(thread !== null &&
                    AgentSessionImporter.isNativeHistoryPending({
                      historyOrigin: thread.historyOrigin,
                      hasRun: thread.latestRunId !== null,
                    })
                      ? { nativeHistoryPending: true }
                      : {}),
                  })),
                  Effect.mapError(
                    (cause) =>
                      new AcpRegistryOperationError({
                        reason: "session_import_failed",
                        message: "Could not inspect existing imported ACP sessions.",
                        cause,
                      }),
                  ),
                );
              }),
            );
          },
          { concurrency: 16 },
        );
        return { ...listed, sessions };
      });

      const deleteAcpRegistrySession = Effect.fn("ws.acpRegistry.deleteSession")(function* (
        input: AcpRegistryDeleteSessionInput,
      ) {
        return yield* acpRegistryRuntimeCoordinator.withSessionMutation(
          Effect.gen(function* () {
            const project = yield* acpRegistrySessions.project(input.projectId);
            const { instance, manager } = yield* acpRegistrySessions.sessionManager(
              input.instanceId,
            );
            const snapshot = yield* instance.snapshot.getSnapshot;
            if (snapshot.nativeSessions?.canDelete !== true) {
              return yield* new AcpRegistryOperationError({
                reason: "session_delete_unsupported",
                message: "The ACP agent does not advertise session deletion.",
              });
            }
            const idInput = {
              driver: instance.driverKind,
              instanceId: input.instanceId,
              sessionId: input.sessionId,
            };
            const threadId =
              (yield* acpRegistrySessions.findOwner(idInput)) ??
              AcpRegistrySessions.importedThreadId(idInput);
            const importedThread = yield* threadManagement.getThreadShell(threadId).pipe(
              Effect.mapError(
                (cause) =>
                  new AcpRegistryOperationError({
                    reason: "session_delete_failed",
                    message: "Could not inspect the imported ACP session mapping.",
                    cause,
                  }),
              ),
            );
            if (importedThread !== null) {
              return yield* new AcpRegistryOperationError({
                reason: "session_delete_failed",
                message: "Delete the imported T3 thread before deleting its native ACP session.",
              });
            }
            yield* manager.deleteSession({
              cwd: project.workspaceRoot,
              sessionId: input.sessionId,
            });
            return { deleted: true } as const;
          }),
        );
      });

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
      const loadServerConfig = Effect.fn("ws.loadServerConfig")(function* (options: {
        readonly usageLimitsCommand: boolean;
        readonly workspaceSnapshotsOnDemand: boolean;
        readonly deferNetworkDiscovery: boolean;
        readonly catalogsPerCwd?: ReadonlySet<string>;
        readonly catalogDigests?: boolean;
      }) {
        const keybindingsConfig = yield* keybindings.loadConfigState;
        const currentProviders = yield* providerRegistry.getProviders;
        const commandProviders = options.usageLimitsCommand
          ? withUsageLimitsCommands(currentProviders, yield* usageLimitSources.current)
          : currentProviders;
        const providers = options.workspaceSnapshotsOnDemand
          ? withoutWorkspaceSnapshots(
              commandProviders,
              options.catalogsPerCwd,
              options.catalogDigests,
            )
          : commandProviders;
        const settings = ServerSettings.redactServerSettingsForClient(
          yield* serverSettings.getSettings,
          settingsClient,
        );
        const environment = yield* serverEnvironment.getDescriptor;
        const auth = yield* serverAuth.getDescriptor();
        const scratchWorkspaceRoot = yield* managedFolders.scratchRoot;
        const lastEventLoopStall = yield* eventLoopMonitor.latestNoticeableStall;
        const discovery = yield* resolveOpenDiscoveryForConfig({
          editors: externalLauncher.resolveAvailableEditors(),
          fileManagerRevealKind: externalLauncher.resolveFileManagerRevealKind(),
          remoteOpenTargets: options.deferNetworkDiscovery
            ? Effect.succeed([])
            : remoteOpenTargets.resolveTargets(),
          directEndpoints: options.deferNetworkDiscovery
            ? directEndpoints.resolveAvailable()
            : directEndpoints.resolve(),
        });

        return {
          environment,
          auth,
          cwd: config.cwd,
          hostname: yield* HostProcess.Hostname,
          keybindingsConfigPath: config.keybindingsConfigPath,
          keybindings: keybindingsConfig.keybindings,
          issues: keybindingsConfig.issues,
          providers,
          ...discovery,
          observability: {
            logsDirectoryPath: config.logsDir,
            localTracingEnabled: true,
            ...(config.otlpTracesUrl !== undefined
              ? {
                  otlpTracesUrl: config.otlpTracesUrl,
                  otlpTracesSource: config.otlpTracesSource,
                  otlpTracesVariable: config.otlpTracesVariable,
                }
              : {}),
            otlpTracesEnabled: config.otlpTracesUrl !== undefined,
            ...(config.otlpMetricsUrl !== undefined
              ? {
                  otlpMetricsUrl: config.otlpMetricsUrl,
                  otlpMetricsSource: config.otlpMetricsSource,
                  otlpMetricsVariable: config.otlpMetricsVariable,
                }
              : {}),
            otlpMetricsEnabled: config.otlpMetricsUrl !== undefined,
            ...(config.otlpLogsUrl !== undefined
              ? {
                  otlpLogsUrl: config.otlpLogsUrl,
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
          secretProviderSettings: true,
          secretReferences: true,
          secretRequestReferences: true,
          featureFlags: {
            secretProviders: featureFlags.secretProviders,
            tanstackSource: featureFlags.tanstackSource,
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

      const refreshGitStatus = (cwd: string) =>
        vcsStatusBroadcaster
          .refreshStatus(cwd)
          .pipe(Effect.ignoreCause({ log: true }), Effect.forkDetach, Effect.asVoid);
      // What a clone into a new Project runs, whoever asks for it (here, or Makita ticket 21).
      const cloneHookDeps = {
        projectService,
        repositoryIdentityResolver,
        projectEnrichment,
        refreshGitStatus,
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

      const getOrchestrationV2ArchivedShellSnapshot = Effect.gen(function* () {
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
        return {
          schemaVersion: threads.schemaVersion,
          snapshotSequence,
          projects,
          threads: threads.archivedThreads,
        } as const;
      }).pipe(
        Effect.flatMap((snapshot) =>
          enrichProjectShells(snapshot.projects).pipe(
            Effect.map(({ projects }) => ({ ...snapshot, projects })),
          ),
        ),
        Effect.mapError(
          (cause) =>
            new OrchestrationV2GetShellSnapshotError({
              message: "Failed to load archived thread snapshot",
              cause,
            }),
        ),
      );

      // Rows the shell can omit, read with the same snapshot sequence the shell uses.
      const readOmittableShellRows = Effect.fn("ws.orchestrationV2.readOmittableShellRows")(
        function* (
          options: { readonly familyOf: ThreadId } | { readonly worktreePath: string },
          message: string,
        ) {
          const spaceIds = yield* currentSpaceIds;
          const { threads, snapshotSequence } = yield* loadShellSnapshotParts({
            sql,
            readThreads: threadManagement.readShellSnapshot({
              location: "active",
              spaceIds,
              ...options,
            }),
            listProjects: Effect.succeed([]),
            latestSequence: applicationEvents.latestApplicationSequence,
          }).pipe(
            Effect.mapError(
              (cause) => new OrchestrationV2GetShellSnapshotError({ message, cause }),
            ),
          );
          return { snapshotSequence, threads: threads.threads };
        },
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

      const mutateProject = Effect.fn("ws.projects.mutate")(function* (mutation: ProjectMutation) {
        return yield* mutateProjectWithClone(
          projectService,
          projectCloneTracker,
          mutation,
          principal.userId,
        );
      });

      const handlers = ServerWsRpcGroup.of({
        [WS_METHODS.issuesList]: (input) =>
          withoutHiddenIssueProjects(input).pipe(Effect.flatMap(issues.list)),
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
                            "creationSource" in command ? command.creationSource : "web",
                          ...(principal.userId === undefined
                            ? {}
                            : { ownerUserId: principal.userId }),
                        }),
                        {
                          managesProviders: principal.scopes.has(AuthProvidersManageScope),
                        },
                      )
                  ).pipe(Effect.provide(intakeContext)),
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
        [ORCHESTRATION_V2_WS_METHODS.stopWorkflow]: (input) => threadManagement.stopWorkflow(input),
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
          threadManagement
            .searchThread(input)
            .pipe(Effect.mapError((cause) => new OrchestrationV2SearchThreadError({ cause }))),
        [ORCHESTRATION_V2_WS_METHODS.searchThreadStream]: (input) =>
          threadManagement
            .searchThreadStream(input)
            .pipe(Stream.mapError((cause) => new OrchestrationV2SearchThreadError({ cause }))),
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
        [ORCHESTRATION_V2_WS_METHODS.getArchivedShellSnapshot]: (_input) =>
          getOrchestrationV2ArchivedShellSnapshot,
        [ORCHESTRATION_V2_WS_METHODS.getThreadFamily]: (input) =>
          readOmittableShellRows({ familyOf: input.threadId }, "Failed to load the thread family"),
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
            Effect.mapError(
              (cause) =>
                new OrchestrationV2GetShellSnapshotError({
                  message: "Failed to load older settled threads",
                  cause,
                }),
            ),
          ),
        [ORCHESTRATION_V2_WS_METHODS.getWorktreeThreadIds]: (input) =>
          readOmittableShellRows(
            { worktreePath: input.worktreePath },
            "Failed to load the worktree's threads",
          ).pipe(Effect.map(({ threads }) => ({ threadIds: threads.map((thread) => thread.id) }))),
        [ORCHESTRATION_V2_WS_METHODS.getThreadProjection]: (input) =>
          Effect.annotateCurrentSpan({ "orchestration_v2.thread_id": input.threadId }).pipe(
            Effect.andThen(
              // Bound compatibility snapshots so pre-pagination clients cannot materialize unlimited transcripts.
              threadManagement
                .getThreadSnapshotWindow(input.threadId, {
                  rowLimit: THREAD_HISTORY_SNAPSHOT_ROW_LIMIT,
                })
                .pipe(
                  Effect.map(
                    (snapshot) =>
                      buildBoundedThreadProjection({
                        projection: projectThreadProjectionForWire(snapshot.projection),
                        snapshotSequence: snapshot.snapshotSequence,
                      }).projection,
                  ),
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
          ),
        [ORCHESTRATION_V2_WS_METHODS.launchThread]: (input) =>
          Effect.annotateCurrentSpan({
            "orchestration_v2.command_id": input.commandId,
            "orchestration_v2.project_id": input.projectId,
          }).pipe(
            Effect.andThen(
              startup
                .enqueueCommand(
                  threadLaunch
                    .checkWorktreeBase({
                      commandId: input.commandId,
                      projectId: input.projectId,
                      workspaceStrategy: input.workspaceStrategy,
                      ...(input.environmentId === undefined
                        ? {}
                        : { activeEnvironmentId: input.environmentId }),
                    })
                    .pipe(
                      Effect.andThen(
                        ThreadMessageIntake.launchThread({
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
                          workspaceStrategy: input.workspaceStrategy,
                          ...(input.environmentId === undefined
                            ? {}
                            : { activeEnvironmentId: input.environmentId }),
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
                        }),
                      ),
                      Effect.provide(intakeContext),
                    ),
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
              Effect.andThen(subscribeOrchestrationV2Thread(input)),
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
          workflows.cancel(input.runId, input.reason).pipe(Effect.mapError(toWorkflowRequestError)),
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
        [WS_METHODS.grantsDismissMigrationReview]: (input) => grants.dismissMigrationReview(input),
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
        [WS_METHODS.serverProbe]: (_input) =>
          Effect.map(DateTime.now, (now) => ({ serverTime: DateTime.formatIso(now) })),
        [WS_METHODS.serverGetConfig]: (_input) =>
          loadServerConfig({
            usageLimitsCommand: false,
            workspaceSnapshotsOnDemand: false,
            deferNetworkDiscovery: false,
          }),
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
                      new AcpRegistryOperationError({ reason: "install_failed", message: blocked }),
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
          }).pipe(Effect.andThen(listAcpRegistrySessions(input))),
        [WS_METHODS.serverImportAcpRegistrySession]: (input) =>
          Effect.annotateCurrentSpan({
            "provider.instance_id": input.instanceId,
            "project.id": input.projectId,
          }).pipe(Effect.andThen(acpRegistrySessions.importSession(input))),
        [WS_METHODS.serverDeleteAcpRegistrySession]: (input) =>
          Effect.annotateCurrentSpan({
            "provider.instance_id": input.instanceId,
            "project.id": input.projectId,
          }).pipe(Effect.andThen(deleteAcpRegistrySession(input))),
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
        [WS_METHODS.serverRefreshProviders]:
          /* Request instrumentation already owns the span; keep this helper in that context. */
          Effect.fnUntraced(function* (input) {
            if (input.modelCatalogOnly === true) {
              yield* providerRegistry.refreshModelCatalog;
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
        [WS_METHODS.mcpAppsUpdateModelContext]: (input) => mcpAppRequests.updateModelContext(input),
        [WS_METHODS.mcpAppsReadResource]: (input) => mcpAppRequests.readResource(input),
        [WS_METHODS.providerMcpSignInStart]: (input) => mcpSignIn.start(input),
        [WS_METHODS.providerMcpSignInComplete]: (input) => mcpSignIn.complete(input),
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
        [WS_METHODS.serverUpsertKeybinding]:
          /* Request instrumentation already owns the span; keep this helper in that context. */
          Effect.fnUntraced(function* (rule) {
            return yield* keybindings.upsertKeybindingRule(rule);
          }),
        [WS_METHODS.serverRemoveKeybinding]:
          /* Request instrumentation already owns the span; keep this helper in that context. */
          Effect.fnUntraced(function* (rule) {
            return yield* keybindings.removeKeybindingRule(rule);
          }),
        [WS_METHODS.serverRunStorageCleanup]: () => storageCleanup.runNow,
        [WS_METHODS.serverGetStorageCleanupReport]: () => storageCleanup.reports,
        [WS_METHODS.serverGetDatabaseStorage]: () => databaseStorage.status,
        [WS_METHODS.serverReclaimDatabaseSpace]: () => databaseStorage.requestReclaim,
        [WS_METHODS.serverUpdateSettings]:
          /* Request instrumentation already owns the span; keep this helper in that context. */
          Effect.fnUntraced(function* ({ patch, providerInstanceMutation }) {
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
            return ServerSettings.redactServerSettingsForClient(settings, settingsClient);
          }),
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
        [WS_METHODS.serverGetResourceTelemetryHistory]: (input) =>
          resourceTelemetry.readHistory(input),
        // Plus the Hub turns through the AI gateway the session may see (ticket 16).
        [WS_METHODS.serverGetUsageSummary]: (input) =>
          usage
            .readSummary(input)
            .pipe(Effect.flatMap((summary) => withGatewayUsage(summary, input))),
        [WS_METHODS.serverRefreshUsageRates]: (_input) => usage.refreshRates,
        [WS_METHODS.serverRetryResourceTelemetry]: (_input) => resourceTelemetry.retry,
        [WS_METHODS.serverCheckOtlpEndpoint]: (input) => otlpEndpointCheck.check(input),
        [WS_METHODS.serverListTextGeneratorModels]: (input) => textGenerators.listModels(input),
        [WS_METHODS.serverPrepareTriage]: (input) => triage.prepare(input),
        [WS_METHODS.serverSignalProcess]: (input) => processDiagnostics.signal(input),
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
        [WS_METHODS.pullRequestsSubscribeRefreshes]: () => pullRequests.subscribeRefreshes,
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
        [WS_METHODS.makitaPermissionsRevoke]: (input) => makitaPermissions.revokeForSession(input),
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
        [WS_METHODS.githubIdentityLinkCode]: (input) => githubIdentities.linkCodeForSession(input),
        [WS_METHODS.githubIdentityUnlink]: (input) => githubIdentities.unlinkForSession(input),
        [WS_METHODS.projectCloneStart]: (input) =>
          requireCloneDestination(input.destinationPath, { asProject: true }).pipe(
            Effect.andThen(
              projectCloneTracker.start(input, projectCloneHooks(cloneHookDeps), principal.userId),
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
                (cause) => new OrchestrationDispatchCommandError({ message: cause.message, cause }),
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
          scratchThreadPromotion
            .promote(input)
            .pipe(
              Effect.mapError(
                (cause) => new OrchestrationDispatchCommandError({ message: cause.message, cause }),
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
                .pipe(Effect.andThen(refreshGitStatus(input.cwd))),
            ),
          ),
        [WS_METHODS.projectsSearchEntries]: (input) =>
          threadWorkspace.searchEntries(input, workspaceCaller),
        [WS_METHODS.projectsSearchContents]: (input) =>
          threadWorkspace.searchContents(input, workspaceCaller),
        [WS_METHODS.projectsListEntries]: (input) =>
          threadWorkspace.listEntries(input, workspaceCaller),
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
        [WS_METHODS.workspaceAddTaskFolderRepository]: (input) => taskFolders.addRepository(input),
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
        [WS_METHODS.subscribeVcsBranch]: (input) => vcsStatusBroadcaster.streamBranchStatus(input),
        [WS_METHODS.vcsRefreshBranch]: (input) =>
          vcsStatusBroadcaster.refreshBranchStatus(input).pipe(Effect.asVoid),
        [WS_METHODS.subscribeVcsStatus]: (input) => vcsStatusBroadcaster.streamStatus(input),
        [WS_METHODS.subscribeWorktreeSetup]: (input) =>
          worktreeSetupTracker
            .stream(input.threadId)
            .pipe(whileAllowed(WS_METHODS.subscribeWorktreeSetup, input)),
        [WS_METHODS.worktreeSetupCancel]: (input) =>
          worktreeSetupTracker
            .cancel(input.threadId)
            .pipe(Effect.map((cancelled) => ({ cancelled }))),
        [WS_METHODS.vcsRefreshStatus]: (input) =>
          vcsStatusBroadcaster.refreshStatus(input.cwd, { localOnly: input.localOnly ?? false }),
        [WS_METHODS.vcsPull]: (input) =>
          gitWorkflow.pullCurrentBranch(input.cwd).pipe(
            Effect.matchCauseEffect({
              onFailure: (cause) => Effect.failCause(cause),
              onSuccess: (result) =>
                refreshGitStatus(input.cwd).pipe(Effect.ignore({ log: true }), Effect.as(result)),
            }),
          ),
        [WS_METHODS.gitRunStackedAction]: (input) =>
          Stream.callback<GitActionProgressEvent, GitManagerServiceError>((queue) =>
            gitWorkflow
              .runStackedAction(input, {
                actionId: input.actionId,
                progressReporter: {
                  publish: (event) => Queue.offer(queue, event).pipe(Effect.asVoid),
                },
              })
              .pipe(
                Effect.matchCauseEffect({
                  // Earlier steps (branch, commit) may have landed before the failing one.
                  onFailure: (cause) =>
                    refreshGitStatus(input.cwd).pipe(Effect.andThen(Queue.failCause(queue, cause))),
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
                      Effect.andThen(refreshGitStatus(input.cwd)),
                      Effect.andThen(Queue.end(queue).pipe(Effect.asVoid)),
                    ),
                }),
              ),
          ),
        [WS_METHODS.gitResolvePullRequest]: (input) => gitWorkflow.resolvePullRequest(input),
        [WS_METHODS.gitPreparePullRequestThread]: (input) =>
          (input.mode === "local"
            ? assertCheckoutIdle("GitWorkflowService.preparePullRequestThread", input.cwd)
            : Effect.void
          ).pipe(
            Effect.andThen(gitWorkflow.preparePullRequestThread(input)),
            Effect.tap(() => refreshGitStatus(input.cwd)),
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
            Effect.tap(() => refreshGitStatus(input.cwd)),
          ),
        [WS_METHODS.vcsRemoveWorktree]: (input) =>
          // A thread's worktree may be a task folder: its repositories' worktrees go with it.
          taskFolders
            .removeIfTaskFolder({ path: input.path, force: input.force === true, projectCommands })
            .pipe(
              Effect.mapError(
                (cause) =>
                  new GitCommandError({
                    operation: "TaskFolders.remove",
                    command: "git worktree remove",
                    cwd: input.cwd,
                    detail: cause.detail,
                  }),
              ),
              Effect.flatMap((removed) =>
                removed ? Effect.void : gitWorkflow.removeWorktree(input),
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
                : refreshGitStatus(input.cwd),
            ),
          ),
        [WS_METHODS.vcsSwitchRef]: (input) =>
          assertCheckoutIdle("GitWorkflowService.switchRef", input.cwd).pipe(
            Effect.andThen(gitWorkflow.switchRef(input)),
            Effect.tap(() => vcsStatusBroadcaster.refreshAfterCheckout(input.cwd)),
          ),
        [WS_METHODS.vcsInit]: (input) =>
          vcsProvisioning.initRepository(input).pipe(Effect.tap(() => refreshGitStatus(input.cwd))),
        [WS_METHODS.reviewGetBranchCommits]: (input) => review.getBranchCommits(input),
        [WS_METHODS.reviewGetDiffPreview]: (input) => review.getDiffPreview(input),
        [WS_METHODS.reviewGetDiffFileContents]: (input) => review.getDiffFileContents(input),
        [WS_METHODS.terminalOpen]: (input) => threadWorkspace.terminalOpen(input, workspaceCaller),
        [WS_METHODS.terminalAttach]: (input, metadata) =>
          threadWorkspace
            .terminalAttach(input, terminalViewerId(metadata), workspaceCaller)
            .pipe(whileAllowed(WS_METHODS.terminalAttach, input)),
        [WS_METHODS.terminalWrite]: (input) =>
          threadWorkspace.terminalWrite(input, workspaceCaller),
        [WS_METHODS.terminalResize]: (input, metadata) =>
          threadWorkspace.terminalResize(input, terminalViewerId(metadata), workspaceCaller),
        [WS_METHODS.terminalClear]: (input) =>
          threadWorkspace.terminalClear(input, workspaceCaller),
        [WS_METHODS.terminalClose]: (input) =>
          threadWorkspace.terminalClose(input, workspaceCaller),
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
        [WS_METHODS.previewOpen]: (input) => threadWorkspace.previewOpen(input, workspaceCaller),
        [WS_METHODS.previewResize]: (input) =>
          threadWorkspace.previewResize(input, workspaceCaller),
        [WS_METHODS.previewAdjust]: (input) =>
          threadWorkspace.previewAdjust(input, workspaceCaller),
        [WS_METHODS.previewClose]: (input) => threadWorkspace.previewClose(input, workspaceCaller),
        [WS_METHODS.previewList]: (input) =>
          threadWorkspace
            .previewList(input, workspaceCaller)
            .pipe(
              Effect.flatMap((result) =>
                withoutHiddenThreads([input], (item) => item.threadId).pipe(
                  Effect.map((shown) =>
                    shown.length === 0 ? { ...result, sessions: [] } : result,
                  ),
                ),
              ),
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
        [WS_METHODS.subscribeServerConfig]: (input) =>
          Stream.unwrap(
            Effect.gen(function* () {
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
              const keybindingsChanges = yield* keybindings.subscribeChanges;
              const settingsChanges = yield* serverSettings.subscribeChanges;
              const remoteTargets = yield* Effect.forkScoped(remoteOpenTargets.resolveTargets(), {
                startImmediately: true,
              });
              const directResult = yield* Effect.forkScoped(
                directEndpoints
                  .resolve()
                  .pipe(Effect.catchCause(() => directEndpoints.resolveAvailable())),
                { startImmediately: true },
              );
              const config = yield* loadServerConfig({
                usageLimitsCommand,
                workspaceSnapshotsOnDemand,
                deferNetworkDiscovery: true,
                catalogsPerCwd: yield* currentCatalogsPerCwd,
                catalogDigests,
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
                (updates) => Stream.concat(rpcInitialItems([config.providers]), updates),
                Stream.changesWith(
                  (previous, next) => JSON.stringify(previous) === JSON.stringify(next),
                ),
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
              const settingsUpdates = settingsChanges.pipe(
                Stream.map((settings) =>
                  ServerSettings.redactServerSettingsForClient(settings, settingsClient),
                ),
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
                    Stream.merge(environmentThemeUpdates, usageLimitSourceUpdates),
                  ),
                ),
              );

              const remoteResult = yield* Effect.sync(() => remoteTargets.pollUnsafe());
              const initialConfig =
                remoteResult?._tag === "Success"
                  ? { ...config, remoteOpenTargets: remoteResult.value }
                  : config;
              const updates = withLateConfigDiscovery(
                initialConfig,
                liveUpdates,
                externalLauncher,
                {
                  resolveTargets: () => Fiber.join(remoteTargets),
                },
                { resolve: () => Fiber.join(directResult) },
              );
              return Stream.concat(
                rpcInitialItems([
                  { version: 1 as const, type: "snapshot" as const, config: initialConfig },
                ]),
                input.providerStatusDeltas === true
                  ? updates.pipe(withProviderStatusDeltas(initialConfig.providers))
                  : updates,
              );
            }),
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
                        toAuthAccessStreamEvent(change, revision, currentSessionId),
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
        [WS_METHODS.subscribeResourceTelemetry]: (_input) =>
          Stream.unwrap(
            Effect.map(resourceTelemetry.subscribe, ({ latest, changes }) =>
              Stream.concat(Stream.make(latest), changes),
            ),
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
  );

// Default socket-level Defect frames end every pending client request.
export const WS_RPC_SERVER_OPTIONS = {
  disableTracing: true,
  disableFatalDefects: true,
} as const;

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
    return HttpRouter.add(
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
            ),
          ),
          Effect.catchIf(EnvironmentAuth.isServerAuthInternalError, (error) =>
            failEnvironmentInternal("internal_error", error),
          ),
        );
        // Desktop bootstrap sessions connect to their own backend, including same-machine WSL.
        if (session.subject === "desktop-bootstrap") {
          delete NodeHttpServerRequest.toIncomingMessage(request).headers[
            "sec-websocket-extensions"
          ];
        }
        // Subscribed before the connection reads what it may see, so no Membership change between
        // the two is missed.
        const ends = yield* connectionEnds(session);
        // A client reports its own User's profiles, never another's.
        const reportProfiles = yield* serverBrowser.profileReporter(
          PreviewProfiles.profileUserOf(session.userId),
        );
        const rpcWebSocketHttpEffect = yield* Effect.gen(function* () {
          const { protocol, httpEffect } = yield* RpcServer.makeProtocolWithHttpEffectWebsocket;
          yield* RpcServer.make(ServerWsRpcGroup, WS_RPC_SERVER_OPTIONS).pipe(
            Effect.provideService(RpcServer.Protocol, withOutputWindow(protocol)),
            Effect.provide(Layer.merge(RpcAuthorization.layer, rpcInstrumentationLayer)),
            Effect.forkScoped,
          );
          return httpEffect;
        }).pipe(
          Effect.provide(
            layerWsRpc(serverBrowser, reportProfiles, readSettingsClient(url.value)).pipe(
              Layer.provideMerge(RpcSerialization.layerJson),
              // What the connection may see, resolved once and refreshed on a Membership change.
              Layer.provideMerge(SpaceVisibility.layerCurrentViewer),
              // One principal per connection, read by the authorization middleware and the handlers.
              Layer.provideMerge(CurrentPrincipal.layer(session)),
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
        );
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
  }),
);
