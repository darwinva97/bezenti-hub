import * as NodeHttpServer from "@effect/platform-node/NodeHttpServer";
// oxlint-disable-next-line effecttsgo/node-builtin-import -- Bind an isolated WebSocket negotiation fixture.
import * as NodeHttp from "node:http";
import * as McpProviderSessions from "@t3tools/provider-core/server/McpProviderSessions";
import * as FeatureFlags from "@t3tools/shared/FeatureFlags";
import * as Deferred from "effect/Deferred";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as Cause from "effect/Cause";
import * as Fiber from "effect/Fiber";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as PubSub from "effect/PubSub";
import * as Queue from "effect/Queue";
import * as Schema from "effect/Schema";
import * as Stream from "effect/Stream";
import * as TestClock from "effect/testing/TestClock";
import * as Context from "effect/Context";
import * as RpcTest from "effect/rpc/RpcTest";
import * as SqlClient from "effect/sql/SqlClient";
import * as Statement from "effect/sql/Statement";
import * as SecretResolver from "@t3tools/secret-provider-core/server/SecretResolver";
import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
import * as NodeServices from "@effect/platform-node/NodeServices";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";
import * as Result from "effect/Result";
import * as AcpRegistryRuntimeCoordinator from "@t3tools/provider-acp-registry/server/AcpRegistryRuntimeCoordinator";
import * as AcpRegistrySupport from "@t3tools/provider-acp-registry/server/AcpRegistrySupport";
import * as ProviderLatestVersions from "@t3tools/provider-core/server/ProviderLatestVersions";
import { WebSocket } from "@effect/platform-node/NodeWS";
import {
  defaultProviderContinuationIdentity,
  type ProviderInstance,
} from "@t3tools/provider-core/server/driver";
import { makeManualOnlyProviderMaintenanceCapabilities } from "@t3tools/provider-core/server/maintenanceResolver";
import { fromRunner } from "@t3tools/provider-core/server/textGenerationOperations";
import { assert, it, describe } from "@effect/vitest";
import {
  AuthEnvironmentScope,
  AuthOrchestrationReadScope,
  AuthSettingsWriteScope,
  AuthSessionId,
  CALM_HOST_PRESSURE,
  CheckpointId,
  CheckpointRef,
  CheckpointScopeId,
  NodeId,
  ORCHESTRATION_PROTOCOL_VERSION,
  ORCHESTRATION_PROTOCOL_QUERY_PARAM,
  ORCHESTRATION_V2_WS_METHODS,
  OrchestrationV2ThreadFamily,
  EnvironmentId,
  EventId,
  GitManagerError,
  MessageId,
  ProjectId,
  ThreadId,
  TurnItemId,
  ProviderDriverKind,
  ProviderInstanceId,
  ProviderSessionId,
  RunId,
  WS_METHODS,
  WsRpcGroup,
  WsServerRefreshProvidersRpc,
  WsSubscribeServerConfigRpc,
  isListedThreadLineage,
  OrchestrationV2ThreadStreamItem,
  SERVER_SETTINGS_DEFAULTS_DIGEST,
  ServerConfigStreamEvent,
  ServerSettingsUpdateResult,
  applyServerProviderDeltas,
  applyServerSettingsWirePatch,
  expandCompactServerConfig,
  expandProviderModelCapabilities,
  type OrchestrationV2AppThread,
  type OrchestrationV2Checkpoint,
  type OrchestrationV2CheckpointScope,
  type OrchestrationV2DomainEvent,
  type OrchestrationV2ProviderSession,
  type OrchestrationV2ShellSnapshot,
  type OrchestrationV2StoredEvent,
  type OrchestrationV2Subagent,
  type OrchestrationV2ThreadProjection,
  type OrchestrationV2ThreadShell,
  type OrchestrationProjectShell,
  type ProviderOptionDescriptor,
  type ServerProvider,
  UsageLimitSourceId,
  type UsageLimitSourceSnapshot,
  AuthInstallationScopes,
  SourceControlProviderKind,
  SourceControlRepositoryError,
  AuthOrchestrationOperateScope,
  AuthStandardClientScopes,
  INSTALLATION_OWNER_ONLY_MESSAGE,
  AuthFilesystemReadScope,
  AuthFilesystemWriteScope,
  AuthTerminalReadScope,
  GuestShareId,
  SpaceId,
  type OrchestrationV2ShellStreamItem,
  AuthProvidersManageScope,
  type ManagedPolicySummary,
  type WorkflowRun,
  type WorkflowStep,
  CommandId,
  EnvironmentAuthenticatedPrincipal,
  AuthSourceControlWriteScope,
  AuthTerminalOperateScope,
  type OrchestrationV2Command,
  UserId,
  mcpClientScopes,
} from "@t3tools/contracts";
import {
  DEFAULT_RESOLVED_KEYBINDINGS,
  KEYBINDINGS_DEFAULTS_DIGEST,
  mergeWithDefaultKeybindings,
} from "@t3tools/shared/keybindings";
import { FetchHttpClient, Headers, HttpRouter, HttpServer } from "effect/http";
import { type Rpc, RpcGroup, RpcMessage, RpcSerialization, RpcServer } from "effect/rpc";
import { USAGE_LIMITS_COMMAND } from "@t3tools/shared/usageLimits";
import { SOCKET_FRAME_PARTS_QUERY_PARAM } from "@t3tools/shared/socketFrameParts";

import {
  applyShellStreamEvents,
  mergeShellSnapshotProjects,
} from "../../../packages/client-runtime/src/state/shellReducer.ts";
import {
  applyThreadStreamItem,
  initialThreadStreamState,
} from "../../../packages/client-runtime/src/state/threadStream.ts";
import { makeMcpTestBaseLayer } from "../testkit/McpToolkitSupport.ts";
import * as ProviderTurnStartFixtures from "../testkit/ProviderTurnStartFixtures.ts";
import * as AccessKeys from "./ai/AccessKeys.ts";
import * as AiAccounts from "./ai/AiAccounts.ts";
import * as AiGateway from "./ai/AiGateway.ts";
import * as AiGatewayKeys from "./ai/AiGatewayKeys.ts";
import * as AiUsage from "./ai/AiUsage.ts";
import * as AssetSigner from "./assets/AssetSigner.ts";
import * as WorkspacePreviewRevisions from "./assets/WorkspacePreviewRevisions.ts";
import * as CommandActor from "./auth/CommandActor.ts";
import * as CurrentPrincipal from "./auth/CurrentPrincipal.ts";
import * as EnvironmentAuth from "./auth/EnvironmentAuth.ts";
import * as PairingGrantStore from "./auth/PairingGrantStore.ts";
import * as RpcAuthorization from "./auth/RpcAuthorization.ts";
import { untilAccessLost } from "./auth/RpcSpaceAccess.ts";
import * as ServerSecretStore from "./auth/ServerSecretStore.ts";
import * as SessionStore from "./auth/SessionStore.ts";
import {
  addMember,
  bootstrapOwner,
  isSignedIn,
  joinOrganization,
  makeAuthenticator,
  serveAuthHttp,
} from "./auth/UserAuth.testkit.ts";
import * as BackgroundPolicy from "./background/BackgroundPolicy.ts";
import * as CheckpointDiffQuery from "./checkpointing/CheckpointDiffQuery.ts";
import * as CheckpointStore from "./checkpointing/CheckpointStore.ts";
import * as ServerConfigModule from "./config.ts";
import * as DeviceService from "./device/DeviceService.ts";
import * as ProcessDiagnostics from "./diagnostics/ProcessDiagnostics.ts";
import * as ProcessResourceMonitor from "./diagnostics/ProcessResourceMonitor.ts";
import * as TraceDiagnostics from "./diagnostics/TraceDiagnostics.ts";
import * as DirectEndpoints from "./environment/DirectEndpoints.ts";
import * as RemoteOpenTargets from "./environment/RemoteOpenTargets.ts";
import * as ServerEnvironment from "./environment/ServerEnvironment.ts";
import * as EnvironmentTheme from "./environmentTheme.ts";
import * as FeedbackStore from "./feedback/FeedbackStore.ts";
import * as GitWorkflowService from "./git/GitWorkflowService.ts";
import * as Grants from "./grants/Grants.ts";
import * as GuestShareService from "./guest/GuestShareService.ts";
import * as HomeWidgets from "./homeWidgets.ts";
import * as IssueService from "./issue/IssueService.ts";
import * as IssueTrackerConnections from "./issue/IssueTrackerConnections.ts";
import * as Keybindings from "./keybindings.ts";
import * as GitHubIdentities from "./makita/GitHubIdentities.ts";
import * as MakitaAccount from "./makita/MakitaAccount.ts";
import * as MakitaActivity from "./makita/MakitaActivity.ts";
import * as MakitaConfigs from "./makita/MakitaConfigs.ts";
import * as MakitaPermissions from "./makita/MakitaPermissions.ts";
import * as MakitaRepoAdd from "./makita/MakitaRepoAdd.ts";
import * as AgentMcpServers from "./mcp/AgentMcpServers.ts";
import * as McpInvocationContext from "./mcp/McpInvocationContext.ts";
import * as McpSessionRegistryTestkit from "./mcp/McpSessionRegistry.testkit.ts";
import * as PreviewAutomationBroker from "./mcp/PreviewAutomationBroker.ts";
import { visibleShells } from "./mcp/mcpVisibility.ts";
import { threadNotFound } from "./mcp/threadAccess.ts";
import * as McpAppRequests from "./mcpApps/McpAppRequests.ts";
import * as McpSignIn from "./mcpApps/McpSignIn.ts";
import * as EventLoopMonitor from "./observability/EventLoopMonitor.ts";
import * as OtlpEndpointCheck from "./observability/OtlpEndpointCheck.ts";
import * as RpcInstrumentation from "./observability/RpcInstrumentation.ts";
import { CodexProviderCapabilities } from "./orchestration-v2/Adapters/CodexAdapterSupport.ts";
import * as CommandOutputHub from "./orchestration-v2/CommandOutputHub.ts";
import * as EventSink from "./orchestration-v2/EventSink.ts";
import * as NativeChildWorkQuery from "./orchestration-v2/NativeChildWorkQuery.ts";
import * as Orchestrator from "./orchestration-v2/Orchestrator.ts";
import * as ProjectStore from "./orchestration-v2/ProjectStore.ts";
import * as ProviderSessionManager from "./orchestration-v2/ProviderSessionManager.ts";
import * as PullRequestSyncReactor from "./orchestration-v2/PullRequestSyncReactor.ts";
import { projectIdentitiesDigest } from "./orchestration-v2/ShellStream.ts";
import * as ThreadIssueService from "./orchestration-v2/ThreadIssueService.ts";
import * as ProjectionStore from "./orchestration-v2/ProjectionStore.ts";
import * as ThreadLaunchService from "./orchestration-v2/ThreadLaunchService.ts";
import * as ThreadManagement from "./orchestration-v2/ThreadManagementService.ts";
import * as ThreadSearch from "./orchestration-v2/ThreadSearch.ts";
import * as ThreadViewers from "./orchestration-v2/ThreadViewers.ts";
import * as RuntimeLayer from "./orchestration-v2/runtimeLayer.ts";
import * as DatabaseStorage from "./persistence/DatabaseStorage.ts";
import * as OrchestrationEventStore from "./persistence/OrchestrationEventStore.ts";
import * as SqlitePersistence from "./persistence/Sqlite.ts";
import * as ManagedPolicy from "./policy/ManagedPolicy.ts";
import * as PreviewManager from "./preview/Manager.ts";
import * as PortScanner from "./preview/PortScanner.ts";
import * as ServerBrowser from "./preview/ServerBrowser.ts";
import * as ExternalLauncher from "./process/externalLauncher.ts";
import * as AgentSessionImporter from "./project/AgentSessionImporter.ts";
import * as AgentSessionScanner from "./project/AgentSessionScanner.ts";
import * as ManagedProjectFolders from "./project/ManagedProjectFolders.ts";
import * as ProjectCloneTracker from "./project/ProjectCloneTracker.ts";
import * as ProjectEnrichment from "./project/ProjectEnrichmentService.ts";
import * as ProjectFaviconResolver from "./project/ProjectFaviconResolver.ts";
import * as ProjectService from "./project/ProjectService.ts";
import * as ProjectSetupScriptRunner from "./project/ProjectSetupScriptRunner.ts";
import * as RepositoryIdentityResolver from "./project/RepositoryIdentityResolver.ts";
import * as ThreadWorkspaceService from "./project/ThreadWorkspaceService.ts";
import * as WorktreeSetupTracker from "./project/WorktreeSetupTracker.ts";
import { CLONE_DESTINATION_REFUSED } from "./project/cloneDestination.ts";
import * as AcpRegistrySessions from "./provider/AcpRegistrySessions.ts";
import * as AntigravityInstallation from "./provider/AntigravityInstallation.ts";
import * as CodexInstallation from "./provider/CodexInstallation.ts";
import * as DocumentText from "./provider/DocumentText.ts";
import * as ModelManifest from "./provider/ModelManifest.ts";
import * as ProviderAuthService from "./provider/ProviderAuthService.ts";
import * as ProviderInstanceRegistry from "./provider/ProviderInstanceRegistry.ts";
import * as ProviderRegistry from "./provider/ProviderRegistry.ts";
import * as ProviderInstallation from "./provider/providerInstallation.ts";
import * as ProviderMaintenanceRunner from "./provider/providerMaintenanceRunner.ts";
import * as PullRequestReviewGuideService from "./pullRequest/PullRequestReviewGuideService.ts";
import * as PullRequestService from "./pullRequest/PullRequestService.ts";
import * as HostResources from "./resourceTelemetry/HostResources.ts";
import * as ResourceTelemetry from "./resourceTelemetry/ResourceTelemetry.ts";
import * as ReviewService from "./review/ReviewService.ts";
import * as ScheduledTasks from "./scheduledTasks/ScheduledTaskService.ts";
import * as SecretCheck from "./secrets/SecretCheck.ts";
import * as SecretRequests from "./secrets/SecretRequests.ts";
import * as SecretResolverLive from "./secrets/SecretResolver.ts";
import * as ServerLifecycleEvents from "./serverLifecycleEvents.ts";
import * as ServerRuntimeStartup from "./serverRuntimeStartup.ts";
import * as ServerSettings from "./serverSettings.ts";
import * as SourceControlBuiltInDrivers from "./sourceControl/builtInDrivers.ts";
import * as SourceControlDiscovery from "./sourceControl/SourceControlDiscovery.ts";
import * as SourceControlProviderRegistry from "./sourceControl/SourceControlProviderRegistry.ts";
import * as SourceControlRepositoryService from "./sourceControl/SourceControlRepositoryService.ts";
import * as SourceControlSignIn from "./sourceControl/SourceControlSignIn.ts";
import * as McpRegistry from "./spaceTools/McpRegistry.ts";
import * as SpaceTools from "./spaceTools/SpaceTools.ts";
import * as SpaceDirectory from "./spaces/SpaceDirectory.ts";
import { layerSeesEverything } from "./spaces/SpaceVisibility.testkit.ts";
import * as SpaceVisibility from "./spaces/SpaceVisibility.ts";
import {
  PROJECT_FOLDER_CHANGE_REFUSED,
  PROJECT_FOLDER_REFUSED,
  projectsRootOf,
  THREAD_WORKTREE_REFUSED,
} from "./spaces/directoryRoots.ts";
import * as StorageCleanup from "./storageCleanup.ts";
import * as TerminalManager from "./terminal/Manager.ts";
import * as TextGenerators from "./textGeneration/TextGenerators.ts";
import * as TriageService from "./triage/TriageService.ts";
import * as UsageLimitSources from "./usage/UsageLimitSources.ts";
import * as UsageService from "./usage/UsageService.ts";
import * as EffectiveVaults from "./vaults/EffectiveVaults.ts";
import * as SecretProviderScopes from "./vaults/SecretProviderScopes.ts";
import * as Vaults from "./vaults/Vaults.ts";
import * as VcsProvisioningService from "./vcs/VcsProvisioningService.ts";
import * as VcsStatusBroadcaster from "./vcs/VcsStatusBroadcaster.ts";
import * as WorkflowRuntime from "./workflows/WorkflowRuntime.ts";
import * as Workflows from "./workflows/Workflows.ts";
import * as LayoutCommandApprovalWrites from "./workspace/LayoutCommandApprovalWrites.ts";
import * as TaskFolders from "./workspace/TaskFolders.ts";
import * as WorkspaceEntries from "./workspace/WorkspaceEntries.ts";
import * as WorkspaceFileSystem from "./workspace/WorkspaceFileSystem.ts";
import * as WorkspaceFolders from "./workspace/WorkspaceFolders.ts";
import * as WorkspacePaths from "./workspace/WorkspacePaths.ts";
import * as Ws from "./ws.ts";
import {
  sameProvidersIgnoringCheckedAt,
  WS_RPC_SERVER_OPTIONS,
  connectionEnds,
  layerWsRpc,
} from "./ws.ts";
import {
  subscribeOrchestrationV2Shell,
  subscribeOrchestrationV2Thread,
} from "./wsOrchestrationSubscriptions.ts";

it("sameProvidersIgnoringCheckedAt ignores volatile check stamps but catches real and legacy snapshot changes", () => {
  const base: ServerProvider = {
    instanceId: ProviderInstanceId.make("codex"),
    driver: ProviderDriverKind.make("codex"),
    enabled: true,
    installed: true,
    version: "1.0.0",
    status: "ready",
    auth: { status: "authenticated" },
    checkedAt: "2026-10-25T00:00:00.000Z",
    models: [{ slug: "gpt", name: "GPT", isCustom: false, capabilities: null }],
    slashCommands: [],
    skills: [],
    usageLimits: {
      checkedAt: "2026-10-25T00:00:00.000Z",
      windows: [{ id: "session", kind: "session", label: "Session", usedPercent: 25 }],
    },
    versionAdvisory: {
      status: "current",
      currentVersion: "1.0.0",
      latestVersion: "1.0.0",
      updateCommand: null,
      canUpdate: false,
      checkedAt: null,
      message: null,
    },
    workspaceSnapshots: [
      { cwd: "/repo", checkedAt: "2026-10-25T00:00:00.000Z", slashCommands: [], skills: [] },
    ],
  };

  assert.isTrue(
    sameProvidersIgnoringCheckedAt(
      [base],
      [
        {
          ...base,
          checkedAt: "2026-10-25T00:05:00.000Z",
          usageLimits: { ...base.usageLimits!, checkedAt: "2026-10-25T00:05:00.000Z" },
          versionAdvisory: {
            ...base.versionAdvisory!,
            checkedAt: "2026-10-25T00:05:00.000Z",
          },
        },
      ],
    ),
  );
  assert.isFalse(sameProvidersIgnoringCheckedAt([base], [{ ...base, status: "warning" }]));
  assert.isFalse(
    sameProvidersIgnoringCheckedAt(
      [base],
      [
        {
          ...base,
          usageLimits: {
            ...base.usageLimits!,
            windows: [{ id: "session", kind: "session", label: "Session", usedPercent: 30 }],
          },
        },
      ],
    ),
  );
  assert.isFalse(
    sameProvidersIgnoringCheckedAt(
      [base],
      [{ ...base, versionAdvisory: { ...base.versionAdvisory!, latestVersion: "1.1.0" } }],
    ),
  );
  assert.isFalse(
    sameProvidersIgnoringCheckedAt(
      [base],
      [
        {
          ...base,
          workspaceSnapshots: [
            { cwd: "/repo", checkedAt: "2026-10-25T00:05:00.000Z", slashCommands: [], skills: [] },
          ],
        },
      ],
    ),
  );
});

const TEST_DEFAULT_ISO = "2026-10-27T00:00:00.000Z";

const TEST_DEFAULT_DATE = DateTime.makeUnsafe(TEST_DEFAULT_ISO);

const makeTestThreadShell = (
  overrides: Partial<OrchestrationV2ThreadShell> & { readonly id: ThreadId },
): OrchestrationV2ThreadShell => {
  const instanceId = overrides.providerInstanceId ?? ProviderInstanceId.make("codex");
  return {
    createdBy: "user",
    creationSource: "web",
    projectId: ProjectId.make("project:test"),
    title: overrides.id,
    providerInstanceId: instanceId,
    modelSelection: { instanceId, model: "default" },
    runtimeMode: "approval-required",
    interactionMode: "default",
    branch: null,
    worktreePath: null,
    lineage: { parentThreadId: null, relationshipToParent: null, rootThreadId: overrides.id },
    forkedFrom: null,
    activeProviderThreadId: null,
    latestRunId: null,
    activeRunId: null,
    status: "completed",
    pendingRuntimeRequest: null,
    latestVisibleMessage: null,
    latestUserMessageAt: null,
    hasActionableProposedPlan: false,
    pendingBackgroundTasks: [],
    providerInstanceHistory: [],
    itemCount: 0,
    visibleItemCount: 0,
    createdAt: TEST_DEFAULT_DATE,
    updatedAt: TEST_DEFAULT_DATE,
    archivedAt: null,
    settledOverride: null,
    settledAt: null,
    deletedAt: null,
    ...overrides,
  };
};

const makeTestProjectShell = (
  overrides: Partial<OrchestrationProjectShell> & { readonly id: ProjectId },
): OrchestrationProjectShell => ({
  title: overrides.id,
  workspaceRoot: `/tmp/${overrides.id}`,
  defaultModelSelection: null,
  scripts: [],
  createdAt: TEST_DEFAULT_ISO,
  updatedAt: TEST_DEFAULT_ISO,
  ...overrides,
});

const makeEmptyThreadProjection = (
  thread: OrchestrationV2AppThread,
): OrchestrationV2ThreadProjection => ({
  thread,
  runs: [],
  attempts: [],
  nodes: [],
  messages: [],
  turnItems: [],
  visibleTurnItems: [],
  checkpointScopes: [],
  checkpoints: [],
  plans: [],
  subagents: [],
  runtimeRequests: [],
  contextHandoffs: [],
  contextTransfers: [],
  providerSessions: [],
  providerThreads: [],
  providerTurns: [],
  updatedAt: thread.updatedAt,
});

const makeTestServerProvider = (overrides: Partial<ServerProvider> = {}): ServerProvider => ({
  instanceId: ProviderInstanceId.make("codex"),
  driver: ProviderDriverKind.make("codex"),
  enabled: true,
  installed: true,
  version: "1.0.0",
  status: "ready",
  auth: { status: "authenticated" },
  checkedAt: TEST_DEFAULT_ISO,
  models: [],
  slashCommands: [],
  skills: [],
  ...overrides,
});

const makeTestProviderInstance = (overrides: Partial<ProviderInstance> = {}): ProviderInstance => {
  const instanceId = overrides.instanceId ?? ProviderInstanceId.make("codex");
  const driverKind = overrides.driverKind ?? ProviderDriverKind.make("codex");
  const provider = makeTestServerProvider({ instanceId, driver: driverKind });
  return {
    instanceId,
    driverKind,
    continuationIdentity: defaultProviderContinuationIdentity({ driverKind, instanceId }),
    displayName: undefined,
    enabled: true,
    snapshot: {
      resolveMaintenance: () =>
        Effect.succeed(
          makeManualOnlyProviderMaintenanceCapabilities({
            provider: driverKind,
            packageName: null,
          }),
        ),
      getSnapshot: Effect.succeed(provider),
      refresh: Effect.succeed(provider),
      streamChanges: Stream.empty,
      applyUsageLimits: () => Effect.void,
    },
    orchestrationAdapter: {
      instanceId,
      driver: driverKind,
      getCapabilities: () => Effect.succeed(CodexProviderCapabilities),
      planSelectionTransition: () => Effect.succeed({ type: "apply_on_next_turn" }),
      openSession: () => Effect.die("openSession is not exercised by ws tests"),
    },
    textGeneration: fromRunner("ws-test", () =>
      Effect.die("textGeneration is not exercised by ws tests"),
    ),
    ...overrides,
  };
};

const makeTestAppThread = (
  overrides: Partial<OrchestrationV2AppThread> & { readonly id: ThreadId },
): OrchestrationV2AppThread => {
  const instanceId = overrides.providerInstanceId ?? ProviderInstanceId.make("codex");
  return {
    createdBy: "user",
    creationSource: "web",
    projectId: ProjectId.make("project:test"),
    title: overrides.id,
    providerInstanceId: instanceId,
    modelSelection: { instanceId, model: "default" },
    runtimeMode: "approval-required",
    interactionMode: "default",
    branch: null,
    worktreePath: null,
    activeProviderThreadId: null,
    lineage: { parentThreadId: null, relationshipToParent: null, rootThreadId: overrides.id },
    forkedFrom: null,
    createdAt: TEST_DEFAULT_DATE,
    updatedAt: TEST_DEFAULT_DATE,
    archivedAt: null,
    deletedAt: null,
    settledOverride: null,
    settledAt: null,
    lastVisitedAt: null,
    ...overrides,
  };
};

const pickWsRpcs = <
  const Tags extends ReadonlyArray<keyof typeof RpcAuthorization.RPC_REQUIRED_SCOPES>,
>(
  tags: Tags,
) =>
  WsRpcGroup.omit(
    ...[...WsRpcGroup.requests.keys()].filter(
      (tag): tag is Exclude<keyof typeof RpcAuthorization.RPC_REQUIRED_SCOPES, Tags[number]> =>
        !(tags as ReadonlyArray<string>).includes(tag),
    ),
  );

const overrideService = <Id, S extends object>(
  tag: Context.Service<Id, S>,
  overrides: Partial<S>,
) =>
  Layer.effect(
    tag,
    Effect.map(tag, (base) => tag.of({ ...base, ...overrides })),
  );

const provideServiceOverride =
  <Id, S extends object>(tag: Context.Service<Id, S>, overrides: Partial<S>) =>
  <A, E, R>(effect: Effect.Effect<A, E, R>) =>
    Effect.flatMap(tag, (base) =>
      Effect.provideService(effect, tag, tag.of({ ...base, ...overrides })),
    );

const layerTestPrincipal = (id: string, scopes: ReadonlyArray<AuthEnvironmentScope> = []) =>
  CurrentPrincipal.layer({
    sessionId: AuthSessionId.make(id),
    subject: id,
    method: "browser-session-cookie",
    scopes: [...scopes],
  });

const layerTestRpcAuthorization = (scopes: ReadonlyArray<AuthEnvironmentScope>) =>
  RpcAuthorization.layer.pipe(Layer.provide(layerTestPrincipal("rpc-test", scopes)));

const makeServerConfigRpcLayer = (id: string, scopes: ReadonlyArray<AuthEnvironmentScope> = []) =>
  Ws.layerServerConfigWsRpc({ settingsClient: { secretReferences: true } }).pipe(
    Layer.provide(layerTestPrincipal(id, scopes)),
  );

const makeLayerConfigSources = () => {
  const base = ServerEnvironment.layerIdentity.pipe(
    Layer.provideMerge(makeMcpTestBaseLayer({ prefix: "t3-ws-config-" })),
  );
  const platform = Layer.mergeAll(
    layerSeesEverything,
    Layer.mock(AiAccounts.AiAccounts)({ ownerSubscriptionLimits: Effect.succeed(null) }),
    Layer.mock(SecretProviderScopes.SecretProviderScopes)({}),
    FeatureFlags.layer,
    McpProviderSessions.layer,
    EventLoopMonitor.layer,
    Keybindings.layer,
    EnvironmentTheme.layer,
    ProviderInstanceRegistry.layerEmpty,
    ExternalLauncher.layer,
    SessionStore.layer,
    PairingGrantStore.layer,
    Layer.succeed(
      HostResources.HostResources,
      HostResources.HostResources.of({
        read: Effect.succeed({
          sampledAt: 0,
          cpuUtilization: null,
          cpuCount: 1,
          availableMemoryBytes: 0,
          totalMemoryBytes: 0,
          diskFreeBytes: null,
          diskTotalBytes: null,
        }),
        pressure: Stream.never,
        readPressure: Effect.succeed(CALM_HOST_PRESSURE),
      }),
    ),
    Layer.succeed(
      UsageLimitSources.UsageLimitSources,
      UsageLimitSources.UsageLimitSources.of({
        current: Effect.succeed([]),
        streamChanges: Stream.make([]),
        refresh: Effect.void,
        consumeResetCredit: () => Effect.succeed({ outcome: "noCredit" as const }),
      }),
    ),
    Layer.succeed(
      RemoteOpenTargets.RemoteOpenTargets,
      RemoteOpenTargets.RemoteOpenTargets.of({
        resolveTargets: () => Effect.succeed([]),
        resolveSettledTargets: () => Effect.succeed([]),
      }),
    ),
    Layer.succeed(
      DirectEndpoints.DirectEndpoints,
      DirectEndpoints.DirectEndpoints.of({
        resolveAvailable: () => Effect.succeed([]),
        resolve: () => Effect.succeed([]),
      }),
    ),
  ).pipe(Layer.provideMerge(base));
  return Layer.mergeAll(
    SecretResolverLive.layer,
    EnvironmentAuth.layer,
    overrideService(ExternalLauncher.ExternalLauncher, {
      resolveAvailableEditors: () => Effect.succeed([]),
      resolveSettledAvailableEditors: () => Effect.succeed([]),
      resolveFileManagerRevealKind: () => Effect.undefined,
      resolveSettledFileManagerRevealKind: () => Effect.undefined,
    }),
    overrideService(ManagedProjectFolders.ManagedProjectFolders, {
      scratchRoot: Effect.succeedNone,
      settledScratchRoot: Effect.succeedNone,
      namedProjectsRoot: process.cwd(),
    }),
  ).pipe(Layer.provideMerge(platform));
};

const layerConfigSources = makeLayerConfigSources();

const layerServerConfigRpcServices = (id: string) =>
  Layer.mergeAll(
    Layer.succeed(
      ServerEnvironment.ServerEnvironment,
      ServerEnvironment.ServerEnvironment.of({
        getEnvironmentId: Effect.succeed(EnvironmentId.make(id)),
        getDescriptor: Effect.succeed({
          environmentId: EnvironmentId.make(id),
          label: id,
          platform: { os: "linux", arch: "x64" },
          serverVersion: "1.0.0",
          capabilities: { repositoryIdentity: false },
        }),
      }),
    ),
    overrideService(EnvironmentAuth.EnvironmentAuth, {
      getDescriptor: () =>
        Effect.succeed({
          policy: "loopback-browser",
          bootstrapMethods: [],
          sessionMethods: ["browser-session-cookie"],
          sessionCookieName: `${id}-session`,
        }),
    }),
  );

// Tests not about Spaces read as the Owner.
const ReplayTestLayer = Layer.mergeAll(
  OrchestrationEventStore.layer,
  ThreadViewers.layer,
  CommandOutputHub.layer,
  layerSeesEverything,
).pipe(Layer.provideMerge(makeMcpTestBaseLayer({ prefix: "t3-ws-replay-" })));

const resumeSkipsUnknownTypes = (scope: "thread" | "shell") =>
  Effect.gen(function* () {
    const store = yield* OrchestrationEventStore.OrchestrationEventStore;
    const sql = yield* SqlClient.SqlClient;
    const now = "2026-01-05T00:00:00.000Z";
    const threadId = ThreadId.make("thread:replay");
    const projectId = ProjectId.make("project:replay");
    const project = makeTestProjectShell({
      id: projectId,
      title: "Replay",
      workspaceRoot: "/tmp/replay",
      createdAt: now,
      updatedAt: now,
    });
    const insert = (version: number, unknown = false) => sql<{ sequence: number }>`
        INSERT INTO orchestration_events (
          event_id, aggregate_kind, stream_id, stream_version, event_type,
          occurred_at, actor_kind, payload_json, metadata_json, application_event_version
        ) VALUES (
          ${`replay:${version}`}, ${scope === "thread" ? "thread" : "project"},
          ${scope === "thread" ? threadId : projectId}, ${version},
          ${unknown ? "future.event" : scope === "thread" ? "provider-session.detached" : "project.meta-updated"},
          ${now}, 'server', ${JSON.stringify(
            scope === "thread"
              ? { providerSessionId: "session:replay", detachedAt: now }
              : { projectId, updatedAt: now },
          )}, '{}', 2
        ) RETURNING sequence
      `;
    const [before] = yield* insert(0);
    yield* insert(1, true);
    const [after] = yield* insert(2);
    const [highWater] = yield* insert(3, true);
    const updates = yield* PubSub.unbounded<ProjectEnrichment.ProjectEnrichmentChange>();
    let liveSequence = 0;
    const consume = <A extends { readonly kind: string; readonly sequence?: number }, E, R>(
      stream: Stream.Stream<A, E, R>,
    ) =>
      stream.pipe(
        Stream.tap((item) =>
          Effect.gen(function* () {
            if (item.kind !== "synchronized") return;
            const [live] = yield* insert(4);
            liveSequence = live!.sequence;
            const events = yield* store
              .readApplicationEvents({
                afterSequence: highWater!.sequence,
                throughSequence: liveSequence,
              })
              .pipe(Stream.runCollect);
            yield* store.publishCommitted(events);
          }),
        ),
        Stream.takeUntil((item) => item.sequence === liveSequence),
        Stream.map((item) => ({
          kind: item.kind as string,
          sequence: item.sequence,
          throughSequence: "throughSequence" in item ? item.throughSequence : undefined,
        })),
        Stream.runCollect,
      );
    const subscription = Effect.gen(function* () {
      return scope === "thread"
        ? yield* subscribeOrchestrationV2Thread({
            threadId,
            afterSequence: before!.sequence,
            requestCompletionMarker: true,
          }).pipe(Effect.flatMap(consume))
        : yield* subscribeOrchestrationV2Shell({
            afterSequence: before!.sequence,
            requestCompletionMarker: true,
          }).pipe(Effect.flatMap(consume));
    });
    const items = yield* subscription.pipe(
      provideServiceOverride(ThreadManagement.ThreadManagementService, {
        ensureLegacyTranscript: () => Effect.void,
        getShellSnapshot: () => Effect.die("shell resume must not load a full snapshot"),
        listActiveSubagentThreadIds: () => Effect.succeed([]),
        streamStoredEventsFrom: (input) => {
          assert.equal(input?.afterSequence, highWater!.sequence);
          return store.streamApplicationEvents({ afterSequence: input?.afterSequence ?? 0 }).pipe(
            Stream.filter((event): event is OrchestrationV2StoredEvent => "event" in event),
            Stream.orDie,
          );
        },
      }),
      provideServiceOverride(ProjectStore.ProjectStoreV2, {
        listShells: () => Effect.succeed([]),
      }),
      provideServiceOverride(ProjectService.ProjectService, {
        getShell: () => Effect.succeedSome(project),
      }),
      provideServiceOverride(ProjectEnrichment.ProjectEnrichmentService, {
        subscribeChanges: PubSub.subscribe(updates),
      }),
    );
    assert.deepEqual(
      items.map((item) => item.kind),
      scope === "thread"
        ? ["event", "synchronized", "event"]
        : ["project.updated", "synchronized", "project.updated"],
    );
    assert.deepEqual(
      items.flatMap((item) => (item.sequence === undefined ? [] : [item.sequence])),
      [after!.sequence, liveSequence],
    );
    assert.equal(
      items.find((item) => item.kind === "synchronized")?.throughSequence,
      scope === "shell" ? highWater!.sequence : undefined,
    );
  }).pipe(Effect.scoped, Effect.provide(ReplayTestLayer));

it.effect("thread resume skips unknown types, synchronizes, and receives the live tail", () =>
  resumeSkipsUnknownTypes("thread"),
);

// Shell updates batch through `Stream.groupedWithin`, whose window needs real time to close.
it.live("shell resume skips unknown types, synchronizes, and receives the live tail", () =>
  resumeSkipsUnknownTypes("shell"),
);

it.effect("coalesces streaming replay before synchronization and the live tail", () =>
  Effect.gen(function* () {
    const store = yield* OrchestrationEventStore.OrchestrationEventStore;
    const sql = yield* SqlClient.SqlClient;
    const threadId = ThreadId.make("thread:streaming-replay");
    const now = "2026-10-27T00:00:00.000Z";
    const insert = (version: number, text: string, streaming: boolean) => sql<{
      sequence: number;
    }>`
      INSERT INTO orchestration_events (
        event_id, aggregate_kind, stream_id, stream_version, event_type,
        occurred_at, actor_kind, payload_json, metadata_json, application_event_version
      ) VALUES (
        ${`streaming-replay:${version}`}, 'thread', ${threadId}, ${version}, 'message.updated',
        ${now}, 'server', ${JSON.stringify({
          createdBy: "agent",
          creationSource: "web",
          id: "message:streaming-replay",
          threadId,
          runId: null,
          nodeId: null,
          role: "assistant",
          text,
          attachments: [],
          streaming,
          createdAt: now,
          updatedAt: now,
        })}, '{}', 2
      ) RETURNING sequence
    `;
    yield* insert(0, "H", true);
    yield* insert(1, "He", true);
    const [latest] = yield* insert(2, "Hello", true);
    const [completed] = yield* insert(3, "Hello!", false);
    const items = yield* subscribeOrchestrationV2Thread({
      threadId,
      afterSequence: 0,
      requestCompletionMarker: true,
    }).pipe(
      Effect.flatMap(Stream.runCollect),
      provideServiceOverride(ThreadManagement.ThreadManagementService, {
        ensureLegacyTranscript: () => Effect.void,
        streamStoredEventsFrom: () =>
          Stream.unwrap(
            insert(4, "Next", false).pipe(
              Effect.map(() =>
                store.readAgentEvents({ threadId, afterSequence: completed!.sequence }),
              ),
            ),
          ).pipe(Stream.orDie),
      }),
    );
    assert.deepEqual(
      items.map((item) =>
        item.kind === "event"
          ? [item.sequence, item.event.type === "message.updated" ? item.event.payload.text : null]
          : [item.kind],
      ),
      [
        [latest!.sequence, "Hello"],
        [completed!.sequence, "Hello!"],
        ["synchronized"],
        [completed!.sequence + 1, "Next"],
      ],
    );
  }).pipe(Effect.scoped, Effect.provide(ReplayTestLayer)),
);

it.effect("shell groups read distinct threads once and keep each event's own sequence", () =>
  Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient;
    const now = "2026-10-27T00:00:00.000Z";
    const insert = (aggregateKind: "thread" | "project", streamId: string, version: number) =>
      sql<{ sequence: number }>`
      INSERT INTO orchestration_events (
        event_id, aggregate_kind, stream_id, stream_version, event_type,
        occurred_at, actor_kind, payload_json, metadata_json, application_event_version
      ) VALUES (
        ${`shell-group:${streamId}:${version}`}, ${aggregateKind}, ${streamId}, ${version},
        ${aggregateKind === "thread" ? "provider-session.detached" : "project.meta-updated"},
        ${now}, 'server', ${JSON.stringify(
          aggregateKind === "thread"
            ? { providerSessionId: "session:shell-group", detachedAt: now }
            : { projectId: streamId, updatedAt: now },
        )}, '{}', 2
      ) RETURNING sequence
    `.pipe(Effect.map(([row]) => row!.sequence));
    const archivedDate = DateTime.makeUnsafe(now);
    const shell = (id: string, archivedAt: DateTime.Utc | null = null) =>
      makeTestThreadShell({ id: ThreadId.make(id), archivedAt });
    const project = makeTestProjectShell({ id: ProjectId.make("project:group") });

    const after = yield* insert("project", "project:before", 0);
    yield* insert("thread", "thread:active", 0);
    const archived = yield* insert("thread", "thread:archived", 0);
    const projectUpdated = yield* insert("project", project.id, 0);
    const active = yield* insert("thread", "thread:active", 1);
    const missing = yield* insert("thread", "thread:missing", 0);

    const shellReads: Array<ReadonlyArray<string> | undefined> = [];
    let batchFails = false;
    const collect = (afterSequence: number) =>
      subscribeOrchestrationV2Shell({ afterSequence, requestCompletionMarker: true }).pipe(
        Effect.flatMap((stream) =>
          stream.pipe(
            Stream.takeUntil((item) => item.kind === "synchronized"),
            Stream.runCollect,
          ),
        ),
        provideServiceOverride(ThreadManagement.ThreadManagementService, {
          listActiveSubagentThreadIds: () => Effect.succeed([]),
          getShellSnapshot: (options) =>
            Effect.suspend(() => {
              shellReads.push(options?.threadIds);
              return batchFails
                ? Effect.fail(
                    new Orchestrator.OrchestratorProjectionError({
                      threadId: ThreadId.make("thread:shell"),
                      cause: "batch failed",
                    }),
                  )
                : Effect.succeed({
                    schemaVersion: 1,
                    snapshotSequence: Number.MAX_SAFE_INTEGER,
                    threads: [shell("thread:active")],
                    archivedThreads: [shell("thread:archived", archivedDate)],
                  });
            }),
          getThreadShell: (threadId) =>
            Effect.sync(() => {
              shellReads.push([`scalar:${threadId}`]);
              return threadId === "thread:missing"
                ? null
                : shell(threadId, threadId === "thread:archived" ? archivedDate : null);
            }),
        }),
        provideServiceOverride(ProjectStore.ProjectStoreV2, {
          listShells: () => Effect.succeed([]),
        }),
        provideServiceOverride(ProjectService.ProjectService, {
          getShell: () => Effect.succeedSome(project),
        }),
        (effect) =>
          PubSub.unbounded<ProjectEnrichment.ProjectEnrichmentChange>().pipe(
            Effect.flatMap((changes) =>
              effect.pipe(
                provideServiceOverride(ProjectEnrichment.ProjectEnrichmentService, {
                  subscribeChanges: PubSub.subscribe(changes),
                }),
              ),
            ),
          ),
      );

    const collectSummary = (afterSequence: number) =>
      collect(afterSequence).pipe(
        Effect.map((items) =>
          items.flatMap((item): ReadonlyArray<ReadonlyArray<string | number>> =>
            item.kind === "thread.updated"
              ? [[item.kind, item.sequence, item.thread.id]]
              : item.kind === "thread.removed"
                ? [[item.kind, item.sequence, item.threadId]]
                : item.kind === "project.updated"
                  ? [[item.kind, item.sequence, item.project.id]]
                  : [],
          ),
        ),
      );
    const expectedGroup = [
      ["thread.removed", archived, "thread:archived"],
      ["project.updated", projectUpdated, project.id],
      ["thread.updated", active, "thread:active"],
      ["thread.removed", missing, "thread:missing"],
    ];

    assert.deepEqual(yield* collectSummary(after), expectedGroup);
    assert.deepEqual(shellReads, [["thread:archived", "thread:active", "thread:missing"]]);

    shellReads.length = 0;
    assert.deepEqual(yield* collectSummary(active), [
      ["thread.removed", missing, "thread:missing"],
    ]);
    assert.deepEqual(shellReads, [["scalar:thread:missing"]]);

    shellReads.length = 0;
    batchFails = true;
    assert.deepEqual(yield* collectSummary(after), expectedGroup);
    assert.deepEqual(shellReads, [
      ["thread:archived", "thread:active", "thread:missing"],
      ["scalar:thread:archived"],
      ["scalar:thread:active"],
      ["scalar:thread:missing"],
    ]);

    // Past the event replay's cap, the published-event log replays one row per changed key.
    let longGapHead = 0;
    for (let version = 2; version < 1_200; version++) {
      longGapHead = yield* insert("thread", "thread:active", version);
    }
    const store = yield* OrchestrationEventStore.OrchestrationEventStore;
    yield* store.publishCommitted(
      yield* store
        .readApplicationEvents({ afterSequence: 0, throughSequence: longGapHead })
        .pipe(Stream.runCollect),
    );
    shellReads.length = 0;
    batchFails = false;
    const longGapItems = Array.from(yield* collect(after));
    assert.deepEqual(
      longGapItems.flatMap((item): ReadonlyArray<ReadonlyArray<string | number>> =>
        item.kind === "thread.updated"
          ? [[item.kind, item.sequence, item.thread.id]]
          : item.kind === "thread.removed"
            ? [[item.kind, item.sequence, item.threadId]]
            : item.kind === "project.updated"
              ? [[item.kind, item.sequence, item.project.id]]
              : [],
      ),
      [
        ["thread.removed", archived, "thread:archived"],
        ["project.updated", projectUpdated, project.id],
        ["thread.removed", missing, "thread:missing"],
        ["thread.updated", longGapHead, "thread:active"],
      ],
    );
    assert.deepEqual(longGapItems.at(-1), { kind: "synchronized", throughSequence: longGapHead });
    assert.deepEqual(shellReads, [["thread:archived", "thread:missing", "thread:active"]]);
  }).pipe(Effect.scoped, Effect.provide(ReplayTestLayer)),
);

it.effect(
  "shell replay certifies highWater on synchronized so filtered gaps do not force a reload",
  () =>
    Effect.gen(function* () {
      const store = yield* OrchestrationEventStore.OrchestrationEventStore;
      const sql = yield* SqlClient.SqlClient;
      const now = "2026-10-27T00:00:00.000Z";
      const subagentId = ThreadId.make("thread:filtered-subagent");
      const projectId = ProjectId.make("project:filtered-replay");
      const project = makeTestProjectShell({
        id: projectId,
        title: "Filtered",
        workspaceRoot: "/tmp/filtered",
        createdAt: now,
        updatedAt: now,
      });
      let nextVersion = 0;
      const insertProject = (sequence?: number) =>
        sequence === undefined
          ? sql<{ sequence: number }>`
              INSERT INTO orchestration_events (
                event_id, aggregate_kind, stream_id, stream_version, event_type,
                occurred_at, actor_kind, payload_json, metadata_json, application_event_version
              ) VALUES (
                ${`filtered-replay:project:${nextVersion}`}, 'project', ${projectId}, ${nextVersion++},
                'project.meta-updated', ${now}, 'server',
                ${JSON.stringify({ projectId, updatedAt: now })}, '{}', 2
              ) RETURNING sequence
            `.pipe(Effect.map(([row]) => row!.sequence))
          : sql<{ sequence: number }>`
              INSERT INTO orchestration_events (
                sequence, event_id, aggregate_kind, stream_id, stream_version, event_type,
                occurred_at, actor_kind, payload_json, metadata_json, application_event_version
              ) VALUES (
                ${sequence}, ${`filtered-replay:project:${nextVersion}`}, 'project', ${projectId}, ${nextVersion++},
                'project.meta-updated', ${now}, 'server',
                ${JSON.stringify({ projectId, updatedAt: now })}, '{}', 2
              ) RETURNING sequence
            `.pipe(Effect.map(([row]) => row!.sequence));
      const insertFilteredSubagentMessages = (count: number) =>
        sql.withTransaction(
          Effect.gen(function* () {
            let last = 0;
            for (let index = 0; index < count; index++) {
              const version = nextVersion++;
              const [row] = yield* sql<{ sequence: number }>`
                INSERT INTO orchestration_events (
                  event_id, aggregate_kind, stream_id, stream_version, event_type,
                  occurred_at, actor_kind, payload_json, metadata_json, application_event_version
                ) VALUES (
                  ${`filtered-replay:subagent:${version}`}, 'thread', ${subagentId}, ${version},
                  'message.updated', ${now}, 'server', ${JSON.stringify({
                    createdBy: "agent",
                    creationSource: "web",
                    id: `message:filtered:${version}`,
                    threadId: subagentId,
                    runId: null,
                    nodeId: null,
                    role: "assistant",
                    text: "delta",
                    attachments: [],
                    streaming: true,
                    createdAt: now,
                    updatedAt: now,
                  })}, '{}', 2
                ) RETURNING sequence
              `;
              last = row!.sequence;
            }
            return last;
          }),
        );

      const baseline = yield* insertProject(10_000);
      assert.equal(baseline, 10_000);
      const afterFiltered = yield* insertFilteredSubagentMessages(900);
      assert.equal(afterFiltered, 10_900);

      const runShell = (
        input: Parameters<typeof subscribeOrchestrationV2Shell>[0],
        eventStore: OrchestrationEventStore.OrchestrationEventStore["Service"] = {
          ...store,
          streamProjectedApplicationEvents: () => Stream.empty,
        },
      ) =>
        subscribeOrchestrationV2Shell(input).pipe(
          Effect.flatMap(Stream.runCollect),
          Effect.provideService(OrchestrationEventStore.OrchestrationEventStore, eventStore),
          provideServiceOverride(ThreadManagement.ThreadManagementService, {
            listActiveSubagentThreadIds: () => Effect.succeed([subagentId]),
            listActiveShellIndex: () => Effect.succeed([]),
            readShellSnapshot: () =>
              Effect.succeed(
                Effect.succeed({
                  schemaVersion: 2,
                  snapshotSequence: afterFiltered,
                  threads: [],
                  archivedThreads: [],
                }),
              ),
          }),
          provideServiceOverride(ProjectStore.ProjectStoreV2, {
            listShells: () => Effect.succeed([]),
          }),
          provideServiceOverride(ProjectService.ProjectService, {
            getShell: () => Effect.succeedSome(project),
          }),
          (effect) =>
            PubSub.unbounded<ProjectEnrichment.ProjectEnrichmentChange>().pipe(
              Effect.tap(PubSub.shutdown),
              Effect.flatMap((changes) =>
                effect.pipe(
                  provideServiceOverride(ProjectEnrichment.ProjectEnrichmentService, {
                    subscribeChanges: PubSub.subscribe(changes),
                  }),
                ),
              ),
            ),
        );

      // 1. 900 filtered subagent events emit only a verified synchronized marker at 10,900.
      const firstResume = Array.from(
        yield* runShell({
          afterSequence: baseline,
          httpSnapshotFallback: true,
          requestCompletionMarker: true,
        }),
      );
      assert.deepEqual(firstResume, [{ kind: "synchronized", throughSequence: 10_900 }]);

      // Idle resume at highWater omits throughSequence.
      const idleResume = Array.from(
        yield* runShell({
          afterSequence: afterFiltered,
          httpSnapshotFallback: true,
          requestCompletionMarker: true,
        }),
      );
      assert.deepEqual(idleResume, [{ kind: "synchronized" }]);

      // Full snapshot omits throughSequence on synchronized (snapshot already carries snapshotSequence).
      const fullSnapshot = Array.from(
        yield* runShell({
          requestCompletionMarker: true,
        }),
      );
      assert.deepEqual(
        fullSnapshot.map((item) => (item.kind === "synchronized" ? item : { kind: item.kind })),
        [{ kind: "snapshot" }, { kind: "synchronized" }],
      );

      // Old client omitting requestCompletionMarker receives no synchronized marker.
      const legacyClient = Array.from(
        yield* runShell({
          afterSequence: baseline,
          httpSnapshotFallback: true,
        }),
      );
      assert.deepEqual(legacyClient, []);

      // 2. 101 more events push the gap from baseline to 1,001 (> 1,000), including one visible delta.
      const visible = yield* insertProject();
      const afterSecondGap = yield* insertFilteredSubagentMessages(100);
      assert.equal(afterSecondGap, 11_001);

      // Resuming from the certified 10,900 delivers the visible delta strictly before synchronized(11,001).
      const secondResume = Array.from(
        yield* runShell({
          afterSequence: afterFiltered,
          httpSnapshotFallback: true,
          requestCompletionMarker: true,
        }),
      );
      assert.deepEqual(
        secondResume.map((item) =>
          item.kind === "project.updated" ? { kind: item.kind, sequence: item.sequence } : item,
        ),
        [
          { kind: "project.updated", sequence: visible },
          { kind: "synchronized", throughSequence: 11_001 },
        ],
      );

      // Without the advanced cursor, baseline (10,000) would now be refused with snapshot-required.
      const staleResume = Array.from(
        yield* runShell({
          afterSequence: baseline,
          httpSnapshotFallback: true,
          requestCompletionMarker: true,
        }),
      );
      assert.deepEqual(staleResume, [{ kind: "snapshot-required" }]);

      // 3. A mid-replay projection failure fails the stream and never emits synchronized.
      const runFailingReplay = (afterSequence: number) =>
        Effect.gen(function* () {
          const emittedBeforeFailure: Array<unknown> = [];
          const exit = yield* subscribeOrchestrationV2Shell({
            afterSequence,
            httpSnapshotFallback: true,
            requestCompletionMarker: true,
          }).pipe(
            Effect.flatMap((stream) =>
              stream.pipe(
                Stream.tap((item) =>
                  Effect.sync(() => {
                    emittedBeforeFailure.push(item);
                  }),
                ),
                Stream.runDrain,
              ),
            ),
            Effect.provideService(OrchestrationEventStore.OrchestrationEventStore, {
              ...store,
              streamProjectedApplicationEvents: () => Stream.empty,
            }),
            provideServiceOverride(ThreadManagement.ThreadManagementService, {
              listActiveSubagentThreadIds: () => Effect.succeed([subagentId]),
            }),
            provideServiceOverride(ProjectStore.ProjectStoreV2, {
              listShells: () => Effect.succeed([]),
            }),
            provideServiceOverride(ProjectService.ProjectService, {
              getShell: () =>
                Effect.fail(
                  new ProjectService.ProjectOperationError({
                    operation: "read-project",
                    cause: "project read failed",
                  }),
                ),
            }),
            (effect) =>
              PubSub.unbounded<ProjectEnrichment.ProjectEnrichmentChange>().pipe(
                Effect.flatMap((changes) =>
                  effect.pipe(
                    provideServiceOverride(ProjectEnrichment.ProjectEnrichmentService, {
                      subscribeChanges: PubSub.subscribe(changes),
                    }),
                  ),
                ),
              ),
            Effect.exit,
          );
          assert.isTrue(Exit.isFailure(exit));
          assert.deepEqual(emittedBeforeFailure, []);
        });
      yield* runFailingReplay(afterFiltered);

      // 4. Changed-key replay (> 1,000 events in ShellChangeLog) certifies throughSequence on
      //    both visible+filtered and all-filtered/empty replays, and never on failed or evicted resumes.
      const publishRange = (fromExclusive: number, throughInclusive: number) =>
        store
          .readApplicationEvents({
            afterSequence: fromExclusive,
            throughSequence: throughInclusive,
          })
          .pipe(Stream.runCollect, Effect.flatMap(store.publishCommitted));
      yield* publishRange(baseline - 1, afterSecondGap);

      const changesWithVisible = Array.from(
        yield* runShell({
          afterSequence: baseline,
          httpSnapshotFallback: true,
          requestCompletionMarker: true,
        }),
      );
      assert.deepEqual(
        changesWithVisible.map((item) =>
          item.kind === "project.updated" ? { kind: item.kind, sequence: item.sequence } : item,
        ),
        [
          { kind: "project.updated", sequence: visible },
          { kind: "synchronized", throughSequence: afterSecondGap },
        ],
      );

      // Changed-key replay mid-projection failure never emits synchronized.
      yield* runFailingReplay(baseline);

      // Purely filtered > 1,000-event changed-key replay emits only synchronized(throughSequence).
      const afterLongFiltered = yield* insertFilteredSubagentMessages(1_050);
      yield* publishRange(afterSecondGap, afterLongFiltered);
      const changesAllFiltered = Array.from(
        yield* runShell({
          afterSequence: afterSecondGap,
          httpSnapshotFallback: true,
          requestCompletionMarker: true,
        }),
      );
      assert.deepEqual(changesAllFiltered, [
        { kind: "synchronized", throughSequence: afterLongFiltered },
      ]);

      // Oversize event replay falls back to verified changed-key replay when covered, or refuses when not.
      const oversizeStore: OrchestrationEventStore.OrchestrationEventStore["Service"] = {
        ...store,
        streamProjectedApplicationEvents: () => Stream.empty,
        getReplayStats: () => Effect.succeed({ eventCount: 1, rawPayloadBytes: 9 * 1024 * 1024 }),
      };
      const oversizeCovered = Array.from(
        yield* runShell(
          {
            afterSequence: afterSecondGap,
            httpSnapshotFallback: true,
            requestCompletionMarker: true,
          },
          oversizeStore,
        ),
      );
      assert.deepEqual(oversizeCovered, [
        { kind: "synchronized", throughSequence: afterLongFiltered },
      ]);

      // Evicting the cursor from ShellChangeLog (> 50 distinct keys) forces snapshot-required or an
      // authoritative snapshot without throughSequence.
      const evictedHead = yield* sql.withTransaction(
        Effect.gen(function* () {
          let last = afterLongFiltered;
          for (let index = 0; index < 51; index++) {
            const evictProjectId = ProjectId.make(`project:evict:${index}`);
            const version = nextVersion++;
            const [row] = yield* sql<{ sequence: number }>`
              INSERT INTO orchestration_events (
                event_id, aggregate_kind, stream_id, stream_version, event_type,
                occurred_at, actor_kind, payload_json, metadata_json, application_event_version
              ) VALUES (
                ${`filtered-replay:evict:${version}`}, 'project', ${evictProjectId}, 0,
                'project.meta-updated', ${now}, 'server',
                ${JSON.stringify({ projectId: evictProjectId, updatedAt: now })}, '{}', 2
              ) RETURNING sequence
            `;
            last = row!.sequence;
          }
          return last;
        }),
      );
      yield* publishRange(afterLongFiltered, evictedHead);
      const evictedRefused = Array.from(
        yield* runShell({
          afterSequence: baseline,
          httpSnapshotFallback: true,
          requestCompletionMarker: true,
        }),
      );
      assert.deepEqual(evictedRefused, [{ kind: "snapshot-required" }]);
      const evictedSnapshot = Array.from(
        yield* runShell({
          afterSequence: baseline,
          requestCompletionMarker: true,
        }),
      );
      assert.deepEqual(
        evictedSnapshot.map((item) => (item.kind === "synchronized" ? item : { kind: item.kind })),
        [{ kind: "snapshot" }, { kind: "synchronized" }],
      );
      const oversizeEvicted = Array.from(
        yield* runShell(
          {
            afterSequence: afterLongFiltered,
            httpSnapshotFallback: true,
            requestCompletionMarker: true,
          },
          oversizeStore,
        ),
      );
      assert.deepEqual(oversizeEvicted, [{ kind: "snapshot-required" }]);
    }).pipe(Effect.scoped, Effect.provide(ReplayTestLayer)),
);

// Shell updates batch through `Stream.groupedWithin`, whose window needs real time to close.
it.live.each(["events", "changes", "live", "live-compact-deltas"] as const)(
  "a nested child that wakes after filtered events reaches its root on the client (%s)",
  (mode) =>
    Effect.gen(function* () {
      const compactDeltas = mode === "live-compact-deltas";
      const isLiveWake = mode === "live" || compactDeltas;
      const store = yield* OrchestrationEventStore.OrchestrationEventStore;
      const sql = yield* SqlClient.SqlClient;
      const now = "2026-12-05T00:00:00.000Z";
      const versions = new Map<string, number>();
      const insert = (threadId: ThreadId, transcript = false) => {
        const version = versions.get(threadId) ?? 0;
        versions.set(threadId, version + 1);
        return sql<{ sequence: number }>`
          INSERT INTO orchestration_events (
            event_id, aggregate_kind, stream_id, stream_version, event_type,
            occurred_at, actor_kind, payload_json, metadata_json, application_event_version
          ) VALUES (
            ${`wake:${threadId}:${version}`}, 'thread', ${threadId}, ${version},
            ${transcript ? "message.updated" : "provider-session.detached"}, ${now}, 'server',
            ${JSON.stringify(
              transcript
                ? {
                    createdBy: "agent",
                    creationSource: "web",
                    id: `message:wake:${version}`,
                    threadId,
                    runId: null,
                    nodeId: null,
                    role: "assistant",
                    text: "Working",
                    attachments: [],
                    streaming: true,
                    createdAt: now,
                    updatedAt: now,
                  }
                : { providerSessionId: "session:wake", detachedAt: now },
            )}, '{}', 2
          ) RETURNING sequence
        `.pipe(Effect.map(([row]) => row!.sequence));
      };
      const publish = (afterSequence: number) =>
        Effect.gen(function* () {
          yield* store.publishCommitted(
            yield* store
              .readApplicationEvents({
                afterSequence,
                throughSequence: yield* store.latestApplicationSequence,
              })
              .pipe(Stream.runCollect),
          );
        });
      const shell = (id: string, parent: string | null, title: string | null = null) =>
        makeTestThreadShell({
          id: ThreadId.make(id),
          projectId: ProjectId.make("project:wake"),
          title: title ?? id,
          archivedAt: null,
          settledOverride: null,
          settledAt: null,
          pinnedAt: null,
          snoozedUntil: null,
          lineage: {
            parentThreadId: parent === null ? null : ThreadId.make(parent),
            relationshipToParent: parent === null ? null : "subagent",
            rootThreadId: ThreadId.make("thread:root"),
          },
          status: "completed",
          activityRunStatus: title === null ? null : "running",
          pendingRuntimeRequest: null,
          pendingBackgroundTasks: [],
        });
      const root = shell("thread:root", null);
      const middle = shell("thread:middle", "thread:root");
      let child = shell("thread:child", "thread:middle");
      const rows = () => [root, middle, child];
      const work = (title: string) =>
        Effect.suspend(() => {
          child = shell("thread:child", "thread:middle", title);
          return insert(child.id);
        });

      // The client holds a trimmed snapshot: the dormant middle and child are left out.
      const cursor = yield* insert(root.id);
      const filtered = mode === "changes" ? 1_100 : 10;
      for (let index = 0; index < filtered; index++) yield* insert(child.id, true);
      let wake = isLiveWake ? 0 : yield* work("Working");
      const highWater = yield* store.latestApplicationSequence;
      // Leave the log cold in the stored-event case, as after a server restart.
      if (mode !== "events") yield* publish(0);

      let again = 0;
      const items = yield* subscribeOrchestrationV2Shell({
        afterSequence: cursor,
        requestCompletionMarker: true,
        omitIdleSubagents: true,
        omitOlderSettled: true,
        ...(compactDeltas ? { compactShell: true, compactIds: true, acceptShellDeltas: true } : {}),
      }).pipe(
        Effect.flatMap((stream) =>
          stream.pipe(
            Stream.tap((item) =>
              Effect.gen(function* () {
                if (isLiveWake && item.kind === "synchronized") {
                  wake = yield* work("Working");
                  yield* publish(highWater);
                } else if (
                  again === 0 &&
                  wake > 0 &&
                  (item.kind === "snapshot" || ("sequence" in item && item.sequence >= wake))
                ) {
                  // The child works on, so the chain the client now holds is enough.
                  const before = yield* store.latestApplicationSequence;
                  again = yield* work("Still working");
                  yield* publish(before);
                }
              }),
            ),
            Stream.takeUntil((item) => "sequence" in item && item.sequence === again),
            Stream.runCollect,
          ),
        ),
        provideServiceOverride(ThreadManagement.ThreadManagementService, {
          listActiveSubagentThreadIds: () => Effect.succeed([middle.id, child.id]),
          getThreadShell: (threadId) =>
            Effect.sync(() => rows().find((row) => row.id === threadId) ?? null),
          getShellSnapshot: (options) =>
            Effect.sync(() => ({
              schemaVersion: 1,
              snapshotSequence: 0,
              threads: rows().filter((row) => options?.threadIds?.includes(row.id) ?? true),
              archivedThreads: [],
            })),
          listActiveShellIndex: () =>
            Effect.sync(() =>
              rows().map((row) => ({
                ...row,
                mayBeLive: row.activityRunStatus !== null,
                hasRemoteTasks: false,
              })),
            ),
          readShellSnapshot: (options) =>
            Effect.succeed(
              Effect.sync(() => ({
                schemaVersion: 1,
                snapshotSequence: 0,
                threads: rows().filter((row) => options?.threadIds?.includes(row.id) ?? true),
                archivedThreads: [],
              })),
            ),
        }),
        provideServiceOverride(ProjectStore.ProjectStoreV2, {
          listShells: () => Effect.succeed([]),
        }),
        (effect) =>
          PubSub.unbounded<ProjectEnrichment.ProjectEnrichmentChange>().pipe(
            Effect.flatMap((changes) =>
              effect.pipe(
                provideServiceOverride(ProjectEnrichment.ProjectEnrichmentService, {
                  subscribeChanges: PubSub.subscribe(changes),
                }),
              ),
            ),
          ),
      );

      // The client's reducer commits a cursor after each item, and the completion marker moves it
      // past the filtered events it certifies.
      let held: OrchestrationV2ShellSnapshot = {
        schemaVersion: 1,
        snapshotSequence: cursor,
        projects: [],
        threads: [root],
        archivedThreads: [],
      };
      for (const item of items) {
        if (item.kind === "snapshot") {
          held = mergeShellSnapshotProjects(held, item.snapshot);
        } else if (item.kind === "synchronized" && item.throughSequence !== undefined) {
          held = {
            ...held,
            snapshotSequence: Math.max(held.snapshotSequence, item.throughSequence),
          };
        } else if ("sequence" in item) {
          held = applyShellStreamEvents(held, [item]);
        }
      }
      const byId = new Map(held.threads.map((thread) => [thread.id, thread] as const));
      let listed = byId.get(child.id);
      while (listed?.lineage.parentThreadId != null && !isListedThreadLineage(listed.lineage)) {
        listed = byId.get(listed.lineage.parentThreadId);
      }
      assert.equal(listed?.id, root.id);
      assert.equal(byId.get(child.id)?.title, "Still working");
      // One snapshot carries the chain; the child's next update goes out alone.
      const kinds = items.map((item) =>
        item.kind === "thread.updated"
          ? `${item.thread.id}@${item.sequence}`
          : item.kind === "thread.patched"
            ? `patch:${item.threadId}@${item.sequence}`
            : item.kind,
      );
      assert.deepEqual(
        kinds,
        compactDeltas
          ? ["synchronized", "snapshot", `patch:${child.id}@${again}`]
          : isLiveWake
            ? ["synchronized", "snapshot", `${child.id}@${again}`]
            : ["snapshot", "synchronized", `${child.id}@${again}`],
      );
      if (compactDeltas) {
        const syncItem = items[0];
        const snapItem = items[1];
        const patchItem = items[2];
        assert.deepEqual(syncItem, { kind: "synchronized", throughSequence: highWater });
        assert.isTrue(
          snapItem?.kind === "snapshot" &&
            snapItem.compactShell === true &&
            snapItem.idTable === true,
        );
        assert.deepEqual(patchItem, {
          kind: "thread.patched",
          sequence: again,
          location: "active",
          threadId: child.id,
          patch: { title: "Still working" },
        });
      }
    }).pipe(Effect.scoped, Effect.provide(ReplayTestLayer)),
);

it.effect("shares each live event item across subscribers and dedupes bodies per subscriber", () =>
  Effect.gen(function* () {
    const threadId = ThreadId.make("thread:shared-live");
    const messageId = MessageId.make("message:shared-live");
    const at = DateTime.makeUnsafe("2026-10-31T00:00:00.000Z");
    const owner = { threadId, runId: null, nodeId: null, createdAt: at, updatedAt: at };
    // DateTime memoizes its formatted parts, so only the plain records are frozen.
    const freeze = <A>(value: A): A => {
      if (typeof value === "object" && value !== null && !DateTime.isDateTime(value)) {
        for (const child of Object.values(value)) freeze(child);
        Object.freeze(value);
      }
      return value;
    };
    let serializedEvents = 0;
    const rawLive: ReadonlyArray<OrchestrationV2StoredEvent> = [
      {
        sequence: 1,
        commandId: null,
        event: {
          id: EventId.make("event:shared-live:message"),
          type: "message.updated",
          threadId,
          occurredAt: at,
          payload: {
            ...owner,
            id: messageId,
            role: "assistant",
            text: "Done",
            attachments: [],
            streaming: false,
            createdBy: "agent",
            creationSource: "provider",
          },
        },
      },
      {
        sequence: 2,
        commandId: null,
        event: {
          id: EventId.make("event:shared-live:reply"),
          type: "turn-item.updated",
          threadId,
          occurredAt: at,
          payload: {
            ...owner,
            id: TurnItemId.make("item:shared-live:reply"),
            type: "assistant_message",
            providerThreadId: null,
            providerTurnId: null,
            nativeItemRef: null,
            parentItemId: null,
            ordinal: 1,
            title: null,
            status: "completed",
            messageId,
            text: "Done",
            streaming: false,
            startedAt: at,
            completedAt: at,
          },
        },
      },
    ];
    for (const entry of rawLive) {
      Object.defineProperty(entry.event, "toJSON", {
        value() {
          serializedEvents += 1;
          return { ...entry.event };
        },
      });
    }
    const live = freeze(rawLive);
    // The EventSink hands every subscriber the same projected objects.
    const subscribe = (acceptDedupedBodies: boolean) =>
      subscribeOrchestrationV2Thread({ threadId, afterSequence: 0, acceptDedupedBodies }).pipe(
        Effect.flatMap(Stream.runCollect),
        Effect.map((items) => Array.from(items)),
        provideServiceOverride(ThreadManagement.ThreadManagementService, {
          ensureLegacyTranscript: () => Effect.void,
          streamStoredEventsFrom: () => Stream.fromIterable(live),
        }),
      );
    const [deduped, first, second] = yield* Effect.forEach([true, false, false], subscribe);

    assert.lengthOf(first!, live.length);
    first!.forEach((item, index) => {
      assert.strictEqual(item, second![index]);
      assert.strictEqual(item.kind === "event" && item.event, live[index]!.event);
    });
    assert.strictEqual(deduped![0], first![0]);
    const reply = deduped![1];
    assert.deepInclude(reply?.kind === "event" ? reply.event.payload : undefined, {
      text: "",
      textOmitted: true,
    });
    // The live buffer sizes each shared item once, not once per subscriber.
    assert.equal(serializedEvents, live.length);
  }).pipe(Effect.scoped, Effect.provide(ReplayTestLayer)),
);

it.effect("shell enrichment loads only projects at refreshed workspace roots", () =>
  Effect.gen(function* () {
    const projects = yield* ProjectStore.make;
    const changes = yield* PubSub.unbounded<ProjectEnrichment.ProjectEnrichmentChange>();
    const at = "2026-10-27T00:00:00.000Z";
    const workspaceRoot = "/tmp/enrichment-refresh";
    const seenSpace = SpaceId.make("space:enrichment:seen");
    const hiddenSpace = SpaceId.make("space:enrichment:hidden");
    const ids = Array.from({ length: 64 }, (_, index) =>
      ProjectId.make(`project:enrichment:${index}`),
    );
    for (const [index, projectId] of ids.entries()) {
      yield* projects.apply({
        sequence: index + 1,
        eventId: EventId.make(`event:${projectId}`),
        aggregateKind: "project",
        aggregateId: projectId,
        occurredAt: at,
        commandId: null,
        causationEventId: null,
        correlationId: null,
        metadata: {},
        type: "project.created",
        payload: {
          projectId,
          title: projectId,
          // Three Projects share the refreshed root; the viewer cannot see the third one's Space.
          workspaceRoot: index < 3 ? workspaceRoot : `${workspaceRoot}/${index}`,
          spaceId: index === 2 ? hiddenSpace : seenSpace,
          defaultModelSelection: null,
          scripts: [],
          createdAt: at,
          updatedAt: at,
        },
      });
    }

    const rowsRead: Array<number> = [];
    const unresolved = {
      repositoryIdentity: null,
      faviconPath: null,
      repositoryIdentityResolved: false,
    };
    const stream = yield* subscribeOrchestrationV2Shell({
      afterSequence: 0,
      requestCompletionMarker: true,
    }).pipe(
      provideServiceOverride(ThreadManagement.ThreadManagementService, {
        listActiveSubagentThreadIds: () => Effect.succeed([]),
      }),
      Effect.provideService(ProjectStore.ProjectStoreV2, {
        ...projects,
        listShells: (options) =>
          projects
            .listShells(options)
            .pipe(Effect.tap((rows) => Effect.sync(() => rowsRead.push(rows.length)))),
      }),
      provideServiceOverride(ProjectEnrichment.ProjectEnrichmentService, {
        subscribeChanges: PubSub.subscribe(changes),
        getAvailable: () => Effect.succeed(unresolved),
      }),
      Effect.provideService(
        SpaceVisibility.CurrentViewer,
        SpaceVisibility.CurrentViewer.of({
          visibility: Effect.succeed({ all: false, spaceIds: [seenSpace] }),
          subscribeAccessChanges: Effect.succeed(Stream.empty),
          lostAccessSince: () => Effect.succeed(false),
        }),
      ),
    );
    const [refresh] = yield* stream.pipe(
      Stream.tap((item) =>
        item.kind === "synchronized"
          ? PubSub.publish(changes, {
              workspaceRoot,
              repositoryIdentityResolved: true,
              enrichment: { ...unresolved, repositoryIdentityResolved: true },
            }).pipe(Effect.andThen(TestClock.adjust("25 millis")))
          : Effect.void,
      ),
      Stream.filter((item) => item.kind === "snapshot"),
      Stream.take(1),
      Stream.runCollect,
    );
    assert.isDefined(refresh);
    assert.deepEqual(
      refresh.snapshot.projects.map((project) => project.id),
      ids.slice(0, 2),
    );
    assert.deepEqual(refresh.resolvedRepositoryIdentityRoots, [workspaceRoot]);
    assert.deepEqual(rowsRead, [64, 3], "startup and refresh project rows read");
  }).pipe(Effect.scoped, Effect.provide(ReplayTestLayer)),
);

it.live.each([
  { subject: "desktop-bootstrap", extensions: "", framed: false },
  { subject: "desktop-bootstrap", extensions: "", framed: true },
  { subject: "one-time-token", extensions: "permessage-deflate", framed: false },
])(
  "negotiates compression for $subject sessions (framed=$framed)",
  ({ subject, extensions, framed }) =>
    Effect.gen(function* () {
      const services = Layer.mergeAll(
        overrideService(EnvironmentAuth.EnvironmentAuth, {
          authenticateWebSocketUpgrade: () =>
            Effect.succeed({
              sessionId: AuthSessionId.make("compression-test"),
              subject,
              method: "bearer-access-token",
              scopes: [],
            }),
        }),
        overrideService(SessionStore.SessionStore, {
          markConnected: () => Effect.void,
          markDisconnected: () => Effect.void,
          awaitInvalidation: () => Effect.never,
        }),
        Layer.mock(SpaceDirectory.SpaceDirectory)({}),
        layerSeesEverything,
      ).pipe(Layer.provide(Layer.fresh(layerConfigSources)));
      const route = Ws.makeWsRoute(() => RpcServer.make(RpcGroup.make(), WS_RPC_SERVER_OPTIONS));
      const context = yield* Layer.build(
        HttpRouter.serve(route, { disableListenLog: true }).pipe(
          Layer.provideMerge(
            NodeHttpServer.layer(NodeHttp.createServer, {
              host: "127.0.0.1",
              port: 0,
              websocket: { perMessageDeflate: true },
            }),
          ),
          Layer.provide(services),
        ),
      );
      const server = Context.get(context, HttpServer.HttpServer);
      const origin = HttpServer.formatAddress(server.address).replace(/^http/, "ws");
      const socket = yield* Effect.acquireRelease(
        Effect.sync(
          () =>
            new WebSocket(
              `${origin}/ws?${ORCHESTRATION_PROTOCOL_QUERY_PARAM}=${ORCHESTRATION_PROTOCOL_VERSION}${framed ? `&${SOCKET_FRAME_PARTS_QUERY_PARAM}=1` : ""}`,
              {
                origin: "t3code://app",
              },
            ),
        ),
        (socket) => Effect.sync(() => socket.terminate()),
      );
      yield* Effect.promise(
        () =>
          new Promise<void>((resolve, reject) => {
            socket.once("open", resolve);
            socket.once("error", reject);
          }),
      );
      assert.equal(socket.extensions, extensions);
    }).pipe(Effect.scoped),
);

it.effect.each([
  "pending",
  "cached",
  "omit-keybindings",
  "expired-editors",
  "expired-targets",
  "direct-pending",
  "direct-cached",
  "direct-settled",
  "direct-reversed-completion",
  "direct-failed",
  "direct-interrupted",
] as const)(
  "%s endpoint discovery preserves initial config and updates through discovery and ACK",
  (discovery) =>
    Effect.gen(function* () {
      const keybindings = yield* Keybindings.Keybindings;
      const settings = yield* ServerSettings.ServerSettingsService;
      const keybindingsSubscribed = yield* Deferred.make<void>();
      const settingsSubscribed = yield* Deferred.make<void>();
      const keybindingsChanges = keybindings.subscribeChanges.pipe(
        Effect.tap(() => Deferred.succeed(keybindingsSubscribed, undefined)),
      );
      const settingsChanges = settings.subscribeChanges.pipe(
        Effect.tap(() => Deferred.succeed(settingsSubscribed, undefined)),
      );
      const initialKeybindings = (yield* keybindings.getSnapshot).keybindings;
      const discoveryStarted = yield* Deferred.make<void>();
      const finishDiscovery = yield* Deferred.make<void>();
      const remoteDiscoveryStarted = yield* Deferred.make<void>();
      const finishRemoteDiscovery = yield* Deferred.make<void>();
      const targets = [{ kind: "mdns" as const, host: "test.local" }];
      const omitKeybindings = discovery === "omit-keybindings";
      const direct = discovery.startsWith("direct-");
      const bound = [{ kind: "lan" as const, httpBaseUrl: "http://192.168.1.10:3773/" }];
      const fresherBound = [
        ...bound,
        { kind: "lan" as const, httpBaseUrl: "http://192.168.1.20:3773/" },
      ];
      const tailnet = { kind: "tailnet" as const, httpBaseUrl: "https://test.ts.net/" };
      const endpoints = [...bound, tailnet];
      const mergedEndpoints = [...fresherBound, tailnet];
      const directStarted = yield* Deferred.make<void>();
      const finishDirect = yield* Deferred.make<void>();
      const directStopped = yield* Deferred.make<void>();
      const availableStarted = yield* Deferred.make<void>();
      const finishAvailable = yield* Deferred.make<void>();
      let resolveAvailableCalls = 0;
      const responses = yield* Queue.unbounded<ServerConfigStreamEvent>();
      const configRpcServices = Layer.mergeAll(
        layerServerConfigRpcServices("config-test"),
        overrideService(ExternalLauncher.ExternalLauncher, {
          // An expired cache answers stale at once; only the settled read sees its refresh.
          resolveAvailableEditors: () =>
            Deferred.succeed(discoveryStarted, undefined).pipe(
              Effect.andThen(
                discovery === "expired-editors" ? Effect.void : Deferred.await(finishDiscovery),
              ),
              Effect.as(discovery === "expired-editors" ? [] : (["file-manager"] as const)),
            ),
          resolveSettledAvailableEditors: () =>
            Deferred.await(finishDiscovery).pipe(Effect.as(["file-manager"] as const)),
          resolveFileManagerRevealKind: () => Effect.succeed("file-explorer"),
          resolveSettledFileManagerRevealKind: () => Effect.succeed("file-explorer"),
        }),
        Layer.succeed(
          RemoteOpenTargets.RemoteOpenTargets,
          RemoteOpenTargets.RemoteOpenTargets.of({
            resolveTargets: () =>
              Deferred.succeed(remoteDiscoveryStarted, undefined).pipe(
                Effect.andThen(
                  discovery === "cached" || direct || discovery === "expired-targets"
                    ? Effect.void
                    : Deferred.await(finishRemoteDiscovery),
                ),
                Effect.as(discovery === "expired-targets" ? [] : targets),
              ),
            resolveSettledTargets: () =>
              (discovery === "cached" || direct
                ? Effect.void
                : Deferred.await(finishRemoteDiscovery)
              ).pipe(Effect.as(targets)),
          }),
        ),
        Layer.succeed(
          DirectEndpoints.DirectEndpoints,
          DirectEndpoints.DirectEndpoints.of({
            resolveAvailable: () =>
              Effect.suspend(() => {
                resolveAvailableCalls += 1;
                return discovery === "direct-reversed-completion"
                  ? Deferred.succeed(availableStarted, undefined).pipe(
                      Effect.andThen(Deferred.await(finishAvailable)),
                      Effect.as(bound),
                    )
                  : Effect.succeed(discovery === "direct-cached" ? endpoints : bound);
              }),
            resolve: () =>
              direct
                ? Deferred.succeed(directStarted, undefined).pipe(
                    Effect.andThen(
                      discovery === "direct-cached" || discovery === "direct-settled"
                        ? Effect.void
                        : discovery === "direct-reversed-completion"
                          ? Deferred.await(availableStarted)
                          : Deferred.await(finishDirect),
                    ),
                    Effect.andThen(
                      discovery === "direct-failed"
                        ? Effect.die("probe failed")
                        : Effect.succeed(
                            discovery === "direct-reversed-completion"
                              ? mergedEndpoints
                              : endpoints,
                          ),
                    ),
                    Effect.tap(() =>
                      discovery === "direct-reversed-completion"
                        ? Deferred.succeed(finishAvailable, undefined)
                        : Effect.void,
                    ),
                    Effect.onExit(() => Deferred.succeed(directStopped, undefined)),
                  )
                : Effect.succeed(bound),
          }),
        ),
        // Signal subscription on either accessor so the test also fails, rather
        // than hangs, against a handler that subscribes after the snapshot.
        Layer.succeed(Keybindings.Keybindings, {
          ...keybindings,
          streamChanges: Stream.unwrap(keybindingsChanges),
          subscribeChanges: keybindingsChanges,
        }),
        Layer.succeed(ServerSettings.ServerSettingsService, {
          ...settings,
          streamChanges: Stream.unwrap(settingsChanges),
          subscribeChanges: settingsChanges,
        }),
      );
      const server = yield* RpcServer.makeNoSerialization(
        RpcGroup.make(WsSubscribeServerConfigRpc),
        {
          ...WS_RPC_SERVER_OPTIONS,
          onFromServer: (response) =>
            response._tag === "Chunk"
              ? Effect.forEach(response.values, (event) => Queue.offer(responses, event), {
                  discard: true,
                })
              : Effect.void,
        },
      ).pipe(
        Effect.provide(
          makeServerConfigRpcLayer("config-test").pipe(Layer.provide(configRpcServices)),
        ),
      );
      const requestId = RpcMessage.RequestId("config");
      const acknowledge = server.write(0, { _tag: "Ack", requestId });
      yield* server.write(0, {
        _tag: "Request",
        id: requestId,
        tag: WS_METHODS.subscribeServerConfig,
        payload: omitKeybindings ? { omitKeybindings: true } : {},
        headers: Headers.empty,
      });
      yield* Deferred.await(discoveryStarted);
      assert.isTrue(yield* Deferred.isDone(remoteDiscoveryStarted));

      const snapshot = yield* Queue.take(responses);
      assert.equal(snapshot.type, "snapshot");
      if (snapshot.type !== "snapshot") return yield* Effect.die("Missing initial snapshot");
      assert.deepEqual(snapshot.config.availableEditors, []);
      assert.deepEqual(
        snapshot.config.remoteOpenTargets,
        discovery === "cached" || direct ? targets : [],
      );
      assert.deepEqual(
        snapshot.config.directEndpoints,
        discovery === "direct-reversed-completion"
          ? mergedEndpoints
          : discovery === "direct-cached" || discovery === "direct-settled"
            ? endpoints
            : bound,
      );
      if (discovery === "direct-settled") {
        assert.equal(resolveAvailableCalls, 0);
      }
      assert.isFalse(snapshot.config.settings.defaultAutoPull);
      assert.deepEqual(snapshot.config.keybindings, omitKeybindings ? [] : initialKeybindings);
      const duringDiscovery = yield* settings.updateSettings({ defaultAutoPull: true });
      const duringAck = yield* keybindings.upsertKeybindingRule({
        key: "mod+alt+y",
        command: "terminal.toggle",
      });
      yield* acknowledge;
      if (!omitKeybindings) yield* Deferred.await(keybindingsSubscribed);
      yield* Deferred.await(settingsSubscribed);

      // Later updates expose a dropped buffered event as a value mismatch, not a timeout.
      const latestSettings = yield* settings.updateSettings({ enableProviderUpdateChecks: false });
      const latestKeybindings = yield* keybindings.upsertKeybindingRule({
        key: "mod+alt+z",
        command: "terminal.split",
      });
      const expectedSettings = [duringDiscovery, latestSettings].map((value) =>
        ServerSettings.redactServerSettingsForClient(value, { secretReferences: true }),
      );
      const expectedKeybindings = omitKeybindings
        ? []
        : [duringAck.keybindings, latestKeybindings.keybindings];
      // The two sources can interleave, but each must retain its own publication order.
      const expectedUpdateCount = expectedSettings.length + expectedKeybindings.length;
      for (let i = 0; i < expectedUpdateCount; i++) {
        const event = yield* Queue.take(responses);
        if (event.type === "settingsUpdated") {
          assert.deepEqual(event.payload.settings, expectedSettings.shift());
        } else {
          assert.equal(event.type, "keybindingsUpdated");
          if (event.type !== "keybindingsUpdated")
            return yield* Effect.die("Unexpected config event");
          assert.deepEqual(event.payload.keybindings, expectedKeybindings.shift());
          assert.deepEqual(event.payload.issues, []);
        }
        yield* acknowledge;
      }
      assert.isEmpty(expectedSettings);
      assert.isEmpty(expectedKeybindings);
      if (discovery === "pending" || discovery === "expired-targets") {
        yield* Deferred.await(remoteDiscoveryStarted);
        yield* Deferred.succeed(finishRemoteDiscovery, undefined);
        const resolved = yield* Queue.take(responses);
        assert.equal(resolved.type, "snapshot");
        if (resolved.type !== "snapshot") return yield* Effect.die("Missing remote targets");
        assert.deepEqual(resolved.config.remoteOpenTargets, targets);
        assert.deepEqual(
          resolved.config.settings,
          ServerSettings.redactServerSettingsForClient(latestSettings, { secretReferences: true }),
        );
        assert.deepEqual(resolved.config.keybindings, latestKeybindings.keybindings);
        yield* acknowledge;
      }
      if (direct) {
        yield* Deferred.await(directStarted);
        if (discovery === "direct-pending") {
          yield* Deferred.succeed(finishDirect, undefined);
          const resolved = yield* Queue.take(responses);
          assert.equal(resolved.type, "snapshot");
          if (resolved.type !== "snapshot") return yield* Effect.die("Missing direct endpoints");
          assert.deepEqual(resolved.config.directEndpoints, endpoints);
          assert.deepEqual(
            resolved.config.settings,
            ServerSettings.redactServerSettingsForClient(latestSettings, {
              secretReferences: true,
            }),
          );
          assert.deepEqual(resolved.config.keybindings, latestKeybindings.keybindings);
          yield* acknowledge;
        } else if (discovery === "direct-failed") {
          yield* Deferred.succeed(finishDirect, undefined);
          yield* Deferred.await(directStopped);
          yield* settings.updateSettings({ defaultAutoPull: false });
          const event = yield* Queue.take(responses);
          assert.equal(event.type, "settingsUpdated");
          yield* acknowledge;
        }
      }
      yield* Deferred.succeed(finishDiscovery, undefined);
      const resolvedEditors = yield* Queue.take(responses);
      assert.equal(resolvedEditors.type, "snapshot");
      if (resolvedEditors.type !== "snapshot") return yield* Effect.die("Missing editors");
      assert.deepEqual(resolvedEditors.config.availableEditors, ["file-manager"]);
      assert.equal(resolvedEditors.config.shellRevealInFileManagerKind, "file-explorer");
      assert.deepEqual(
        resolvedEditors.config.keybindings,
        omitKeybindings ? [] : latestKeybindings.keybindings,
      );
      yield* acknowledge;
      yield* server.write(0, { _tag: "Interrupt", requestId, interruptors: [] });
      if (direct) yield* Deferred.await(directStopped);
    }).pipe(Effect.provide(Layer.fresh(layerConfigSources))),
);

it.effect(
  "subscribeServerConfig with discoveryDeltas emits compact discoveryUpdated events and delivers late scratch-root recovery",
  () =>
    Effect.gen(function* () {
      const finishEditors = yield* Deferred.make<void>();
      const finishRemote = yield* Deferred.make<void>();
      const finishDirect = yield* Deferred.make<void>();
      const finishScratch = yield* Deferred.make<void>();
      const targets = [{ kind: "mdns" as const, host: "test.local" }];
      const bound = [{ kind: "lan" as const, httpBaseUrl: "http://192.168.1.10:3773/" }];
      const endpoints = [
        ...bound,
        { kind: "tailnet" as const, httpBaseUrl: "https://test.ts.net/" },
      ];
      const responses = yield* Queue.unbounded<ServerConfigStreamEvent>();
      const configRpcServices = Layer.mergeAll(
        layerServerConfigRpcServices("config-delta-test"),
        overrideService(ExternalLauncher.ExternalLauncher, {
          resolveAvailableEditors: () =>
            Deferred.await(finishEditors).pipe(Effect.as(["file-manager"] as const)),
          resolveSettledAvailableEditors: () =>
            Deferred.await(finishEditors).pipe(Effect.as(["file-manager"] as const)),
          resolveFileManagerRevealKind: () => Effect.succeed("file-explorer"),
          resolveSettledFileManagerRevealKind: () => Effect.succeed("file-explorer"),
        }),
        Layer.succeed(
          RemoteOpenTargets.RemoteOpenTargets,
          RemoteOpenTargets.RemoteOpenTargets.of({
            resolveTargets: () => Deferred.await(finishRemote).pipe(Effect.as(targets)),
            resolveSettledTargets: () => Deferred.await(finishRemote).pipe(Effect.as(targets)),
          }),
        ),
        Layer.succeed(
          DirectEndpoints.DirectEndpoints,
          DirectEndpoints.DirectEndpoints.of({
            resolveAvailable: () => Effect.succeed(bound),
            resolve: () => Deferred.await(finishDirect).pipe(Effect.as(endpoints)),
          }),
        ),
        overrideService(ManagedProjectFolders.ManagedProjectFolders, {
          scratchRoot: Effect.succeedNone,
          settledScratchRoot: Deferred.await(finishScratch).pipe(
            Effect.as(Option.some("/t3/scratch")),
          ),
          namedProjectsRoot: process.cwd(),
        }),
      );
      const server = yield* RpcServer.makeNoSerialization(
        RpcGroup.make(WsSubscribeServerConfigRpc),
        {
          ...WS_RPC_SERVER_OPTIONS,
          onFromServer: (response) =>
            response._tag === "Chunk"
              ? Effect.forEach(response.values, (event) => Queue.offer(responses, event), {
                  discard: true,
                })
              : Effect.void,
        },
      ).pipe(
        Effect.provide(
          makeServerConfigRpcLayer("config-delta-test").pipe(Layer.provide(configRpcServices)),
        ),
      );
      const requestId = RpcMessage.RequestId("config-delta");
      const acknowledge = server.write(0, { _tag: "Ack", requestId });
      yield* server.write(0, {
        _tag: "Request",
        id: requestId,
        tag: WS_METHODS.subscribeServerConfig,
        payload: { discoveryDeltas: true },
        headers: Headers.empty,
      });

      const snapshot = yield* Queue.take(responses);
      assert.equal(snapshot.type, "snapshot");
      if (snapshot.type !== "snapshot") return yield* Effect.die("Missing initial snapshot");
      assert.isUndefined(snapshot.config.scratchWorkspaceRoot);
      const snapshotBytes = JSON.stringify(snapshot).length;
      yield* acknowledge;

      yield* Deferred.succeed(finishRemote, undefined);
      const remoteEvent = yield* Queue.take(responses);
      assert.deepEqual(remoteEvent, {
        version: 1,
        type: "discoveryUpdated",
        payload: { remoteOpenTargets: targets },
      });
      yield* acknowledge;

      yield* Deferred.succeed(finishDirect, undefined);
      const directEvent = yield* Queue.take(responses);
      assert.deepEqual(directEvent, {
        version: 1,
        type: "discoveryUpdated",
        payload: { directEndpoints: endpoints },
      });
      yield* acknowledge;

      yield* Deferred.succeed(finishEditors, undefined);
      const editorsEvent = yield* Queue.take(responses);
      assert.deepEqual(editorsEvent, {
        version: 1,
        type: "discoveryUpdated",
        payload: {
          availableEditors: ["file-manager"],
          shellRevealInFileManager: true,
          shellRevealInFileManagerKind: "file-explorer",
        },
      });
      yield* acknowledge;

      const deltaBytes = JSON.stringify([remoteEvent, directEvent, editorsEvent]).length;
      assert.isBelow(deltaBytes, snapshotBytes * 0.25);

      yield* Deferred.succeed(finishScratch, undefined);
      const recovered = yield* Queue.take(responses);
      if (recovered.type !== "snapshot") return yield* Effect.die("Expected a config snapshot");
      assert.equal(recovered.config.scratchWorkspaceRoot, "/t3/scratch");
      yield* acknowledge;

      yield* server.write(0, { _tag: "Interrupt", requestId, interruptors: [] });
    }).pipe(Effect.provide(Layer.fresh(layerConfigSources))),
);

it.effect("on-demand clients get provider config without workspace snapshots", () =>
  Effect.gen(function* () {
    const instanceId = ProviderInstanceId.make("claudeAgent");
    const snapshotFor = (cwd: string, checkedAt: string) => ({
      cwd,
      checkedAt,
      slashCommands: [{ name: `${cwd.slice(1)}-command` }],
      skills: [],
    });
    const provider: ServerProvider = {
      instanceId,
      driver: ProviderDriverKind.make("claudeAgent"),
      enabled: true,
      installed: true,
      version: "1.0.0",
      status: "ready",
      auth: { status: "authenticated" },
      checkedAt: "2026-10-25T00:00:00.000Z",
      models: [],
      slashCommands: [{ name: "machine-command", description: "A machine command" }],
      skills: [
        {
          name: "machine-skill",
          description: "Machine skill",
          path: "/skills/machine-skill",
          enabled: true,
        },
      ],
      workspaceSnapshots: [
        snapshotFor("/a", "2026-10-25T00:00:00.000Z"),
        snapshotFor("/b", "2026-10-25T00:00:00.000Z"),
      ],
    };
    let scansCwd = true;
    let registryProviders: ReadonlyArray<ServerProvider> = [provider];
    const providerChanges = yield* Queue.unbounded<ReadonlyArray<ServerProvider>>();
    const pulled = yield* Queue.unbounded<void>();
    const responses = yield* Queue.unbounded<unknown>();
    const makeOnDemandInstance = () =>
      makeTestProviderInstance({
        instanceId,
        driverKind: ProviderDriverKind.make("claudeAgent"),
        ...(scansCwd
          ? { snapshotForCwd: () => Effect.die("snapshotForCwd is not called in this test") }
          : {}),
      });
    const configRpcServices = Layer.mergeAll(
      layerServerConfigRpcServices("config-test"),
      overrideService(ProviderRegistry.ProviderRegistry, {
        getProviders: Effect.sync(() => registryProviders),
        streamChanges: Stream.fromQueue(providerChanges).pipe(
          Stream.tap(() => Queue.offer(pulled, undefined)),
        ),
        refresh: () => Effect.sync(() => registryProviders),
        refreshWorkspaceSnapshot: () => Effect.sync(() => registryProviders),
      }),
      overrideService(ProjectService.ProjectService, {
        workspaceScanDirectory: (cwd) => Effect.succeed(cwd),
      }),
      overrideService(ProviderInstanceRegistry.ProviderInstanceRegistry, {
        listInstances: Effect.sync(() => [makeOnDemandInstance()]),
        getInstance: () => Effect.sync(() => makeOnDemandInstance()),
      }),
      Layer.succeed(
        UsageLimitSources.UsageLimitSources,
        UsageLimitSources.UsageLimitSources.of({
          current: Effect.succeed([]),
          streamChanges: Stream.make([]),
          refresh: Effect.void,
          consumeResetCredit: () => Effect.succeed({ outcome: "noCredit" as const }),
        }),
      ),
    );
    const server = yield* RpcServer.makeNoSerialization(
      RpcGroup.make(WsSubscribeServerConfigRpc, WsServerRefreshProvidersRpc),
      {
        ...WS_RPC_SERVER_OPTIONS,
        onFromServer: (response) =>
          response._tag === "Chunk"
            ? Effect.forEach(response.values, (value) => Queue.offer(responses, value), {
                discard: true,
              })
            : response._tag === "Exit" && response.exit._tag === "Success"
              ? Queue.offer(responses, response.exit.value)
              : Effect.void,
      },
    ).pipe(
      Effect.provide(
        makeServerConfigRpcLayer("config-test").pipe(Layer.provide(configRpcServices)),
      ),
    );
    const configRequest = RpcMessage.RequestId("config");
    yield* server.write(0, {
      _tag: "Request",
      id: configRequest,
      tag: WS_METHODS.subscribeServerConfig,
      payload: { workspaceSnapshotsOnDemand: true, providerCatalogsOnDemand: true },
      headers: Headers.empty,
    });
    const snapshot = (yield* Queue.take(responses)) as ServerConfigStreamEvent;
    if (snapshot.type !== "snapshot") return yield* Effect.die("Missing initial snapshot");
    assert.isUndefined(snapshot.config.providers[0]?.workspaceSnapshots);
    // The cwd snapshot the client fetches carries the catalog, so only command names are sent.
    assert.deepEqual(snapshot.config.providers[0]?.slashCommands, [{ name: "machine-command" }]);
    assert.deepEqual(snapshot.config.providers[0]?.skills, [
      { name: "machine-skill", path: "/skills/machine-skill", enabled: true },
    ]);
    yield* server.write(0, { _tag: "Ack", requestId: configRequest });

    // A rescan that only touches a snapshot sends nothing; the next real change does.
    yield* Queue.offer(providerChanges, [
      { ...provider, workspaceSnapshots: [snapshotFor("/a", "2026-10-25T00:05:00.000Z")] },
    ]);
    yield* Queue.take(pulled);
    yield* TestClock.adjust("1 second");
    // Late /usage-limits discovery still reaches the client, so it refetches its cwd snapshot.
    yield* Queue.offer(providerChanges, [
      {
        ...provider,
        status: "warning",
        slashCommands: [...provider.slashCommands, USAGE_LIMITS_COMMAND],
      },
    ]);
    yield* Queue.take(pulled);
    yield* TestClock.adjust("1 second");
    const update = (yield* Queue.take(responses)) as ServerConfigStreamEvent;
    if (update.type !== "providerStatuses") return yield* Effect.die("Expected provider update");
    assert.equal(update.payload.providers[0]?.status, "warning");
    assert.isUndefined(update.payload.providers[0]?.workspaceSnapshots);
    assert.deepEqual(update.payload.providers[0]?.slashCommands, [
      { name: "machine-command" },
      { name: USAGE_LIMITS_COMMAND.name },
    ]);
    yield* server.write(0, { _tag: "Ack", requestId: configRequest });
    // A replacement that cannot scan a cwd sends its full machine catalog.
    scansCwd = false;
    yield* Queue.offer(providerChanges, [{ ...provider, status: "warning" }]);
    yield* Queue.take(pulled);
    yield* TestClock.adjust("1 second");
    const replaced = (yield* Queue.take(responses)) as ServerConfigStreamEvent;
    if (replaced.type !== "providerStatuses") return yield* Effect.die("Expected provider update");
    assert.deepEqual(replaced.payload.providers[0]?.slashCommands, provider.slashCommands);
    assert.deepEqual(replaced.payload.providers[0]?.skills, provider.skills);

    yield* server.write(0, {
      _tag: "Request",
      id: RpcMessage.RequestId("refresh"),
      tag: WS_METHODS.serverRefreshProviders,
      payload: { instanceId, cwd: "/b", workspaceSnapshotsOnDemand: true },
      headers: Headers.empty,
    });
    const refreshed = (yield* Queue.take(responses)) as {
      readonly providers: ReadonlyArray<ServerProvider>;
    };
    assert.deepEqual(
      refreshed.providers.map((entry) => [entry.workspaceSnapshots, entry.slashCommands]),
      [[[snapshotFor("/b", "2026-10-25T00:00:00.000Z")], []]],
    );
    // A failed scan still gives a client without the machine catalog its commands.
    scansCwd = true;
    yield* server.write(0, {
      _tag: "Request",
      id: RpcMessage.RequestId("refresh-failed-scan"),
      tag: WS_METHODS.serverRefreshProviders,
      payload: {
        instanceId,
        cwd: "/c",
        workspaceSnapshotsOnDemand: true,
        providerCatalogsOnDemand: true,
      },
      headers: Headers.empty,
    });
    const fallback = (yield* Queue.take(responses)) as {
      readonly providers: ReadonlyArray<ServerProvider>;
    };
    assert.deepEqual(fallback.providers[0]?.workspaceSnapshots, [
      {
        cwd: "/c",
        checkedAt: provider.checkedAt,
        slashCommands: provider.slashCommands,
        slashCommandsPending: true,
        skills: provider.skills,
      },
    ]);
    yield* server.write(0, { _tag: "Interrupt", requestId: configRequest, interruptors: [] });

    // A client that takes digests and deltas, against a catalog of over 200 KB.
    const heavy: ServerProvider = {
      ...provider,
      slashCommands: [
        ...Array.from({ length: 250 }, (_, index) => ({
          name: `command-${index}`,
          description: "d".repeat(400),
        })),
        { name: "compact", description: "Compact the conversation" },
      ],
      skills: Array.from({ length: 200 }, (_, index) => ({
        name: `skill-${index}`,
        description: "d".repeat(500),
        path: `/home/user/.claude/skills/skill-${index}/SKILL.md`,
        enabled: true,
      })),
    };
    registryProviders = [heavy];
    const lightRequest = RpcMessage.RequestId("light-config");
    yield* server.write(0, {
      _tag: "Request",
      id: lightRequest,
      tag: WS_METHODS.subscribeServerConfig,
      payload: {
        workspaceSnapshotsOnDemand: true,
        providerCatalogsOnDemand: true,
        providerCatalogDigests: true,
        providerStatusDeltas: true,
      },
      headers: Headers.empty,
    });
    const light = (yield* Queue.take(responses)) as ServerConfigStreamEvent;
    if (light.type !== "snapshot") return yield* Effect.die("Missing light snapshot");
    const digest = light.config.providers[0]?.catalogDigest;
    assert.isString(digest);
    assert.deepEqual(
      [light.config.providers[0]?.slashCommands, light.config.providers[0]?.skills],
      [[{ name: "compact" }], []],
    );
    // Budget for the first config a phone decodes: the catalog stays out of it.
    assert.isBelow(JSON.stringify(light.config.providers).length, 1024);
    yield* server.write(0, { _tag: "Ack", requestId: lightRequest });

    // A probe that only restamps checkedAt sends nothing: the next push is the 00:10 one below.
    yield* Queue.offer(providerChanges, [{ ...heavy, checkedAt: "2026-10-25T00:01:00.000Z" }]);
    yield* Queue.take(pulled);
    yield* TestClock.adjust("1 second");

    // A health check sends the provider without the lists the client already holds.
    yield* Queue.offer(providerChanges, [{ ...heavy, checkedAt: "2026-10-25T00:10:00.000Z" }]);
    yield* Queue.take(pulled);
    yield* TestClock.adjust("1 second");
    const delta = (yield* Queue.take(responses)) as ServerConfigStreamEvent;
    if (delta.type !== "providerStatusDeltas") return yield* Effect.die("Expected provider deltas");
    assert.deepEqual(
      delta.payload.providers.map((entry) => [
        entry.checkedAt,
        entry.catalogDigest,
        entry.models,
        entry.slashCommands,
        entry.skills,
      ]),
      [["2026-10-25T00:10:00.000Z", digest, undefined, undefined, undefined]],
    );
    yield* server.write(0, { _tag: "Ack", requestId: lightRequest });

    // A backward checkedAt change is emitted immediately instead of being suppressed.
    yield* Queue.offer(providerChanges, [{ ...heavy, checkedAt: "2026-10-25T00:09:00.000Z" }]);
    yield* Queue.take(pulled);
    yield* TestClock.adjust("1 second");
    const backward = (yield* Queue.take(responses)) as ServerConfigStreamEvent;
    if (backward.type !== "providerStatusDeltas") {
      return yield* Effect.die("Expected provider deltas");
    }
    assert.equal(backward.payload.providers[0]?.checkedAt, "2026-10-25T00:09:00.000Z");
    yield* server.write(0, { _tag: "Ack", requestId: lightRequest });

    // A changed description changes the digest, so the client loads the lists again.
    yield* Queue.offer(providerChanges, [
      {
        ...heavy,
        checkedAt: "2026-10-25T00:20:00.000Z",
        skills: heavy.skills.map((skill, index) =>
          index === 0 ? { ...skill, description: "changed" } : skill,
        ),
      },
    ]);
    yield* Queue.take(pulled);
    yield* TestClock.adjust("1 second");
    const redescribed = (yield* Queue.take(responses)) as ServerConfigStreamEvent;
    if (redescribed.type !== "providerStatusDeltas") {
      return yield* Effect.die("Expected provider deltas");
    }
    assert.notEqual(redescribed.payload.providers[0]?.catalogDigest, digest);
    yield* server.write(0, { _tag: "Ack", requestId: lightRequest });

    // A caller that only waits for a machine refresh gets no provider list back.
    yield* server.write(0, {
      _tag: "Request",
      id: RpcMessage.RequestId("refresh-omitted"),
      tag: WS_METHODS.serverRefreshProviders,
      payload: { workspaceSnapshotsOnDemand: true, omitProviders: true },
      headers: Headers.empty,
    });
    assert.deepEqual(yield* Queue.take(responses), { providers: [] });

    // The cwd snapshot brings the lists the digest stands for, under the same digest.
    yield* server.write(0, {
      _tag: "Request",
      id: RpcMessage.RequestId("refresh-machine-catalog"),
      tag: WS_METHODS.serverRefreshProviders,
      payload: {
        instanceId,
        cwd: "/b",
        workspaceSnapshotsOnDemand: true,
        providerCatalogsOnDemand: true,
        omitProviders: true,
        machineCatalog: true,
      },
      headers: Headers.empty,
    });
    const loaded = (yield* Queue.take(responses)) as {
      readonly providers: ReadonlyArray<ServerProvider>;
    };
    assert.equal(loaded.providers[0]?.catalogDigest, digest);
    assert.deepEqual(loaded.providers[0]?.slashCommands[0], { name: "command-0" });
    assert.deepEqual(loaded.providers[0]?.skills[0], {
      name: "skill-0",
      path: "/home/user/.claude/skills/skill-0/SKILL.md",
      enabled: true,
    });
    assert.lengthOf(loaded.providers[0]?.workspaceSnapshots ?? [], 1);
    yield* server.write(0, { _tag: "Interrupt", requestId: lightRequest, interruptors: [] });

    // A client that never reads keybindings and takes capability profiles gets neither the
    // keybindings nor the repeated option descriptors; an older client's snapshot is unchanged.
    const effort = {
      id: "effort",
      label: "Effort",
      type: "select" as const,
      options: [{ id: "low", label: "Low" }],
    };
    const withModels: ServerProvider = {
      ...provider,
      models: ["a", "b", "c"].map((slug) => ({
        slug,
        name: slug,
        isCustom: false,
        capabilities: { optionDescriptors: [effort] },
      })),
    };
    registryProviders = [withModels];
    const snapshotWith = (id: string, payload: object) =>
      Effect.gen(function* () {
        const requestId = RpcMessage.RequestId(id);
        yield* server.write(0, {
          _tag: "Request",
          id: requestId,
          tag: WS_METHODS.subscribeServerConfig,
          payload,
          headers: Headers.empty,
        });
        const event = (yield* Queue.take(responses)) as ServerConfigStreamEvent;
        if (event.type !== "snapshot" && event.type !== "compactSnapshot") {
          return yield* Effect.die("Missing snapshot");
        }
        yield* server.write(0, { _tag: "Interrupt", requestId, interruptors: [] });
        return event;
      });
    const legacy = yield* snapshotWith("legacy-config", { workspaceSnapshotsOnDemand: true });
    const slim = yield* snapshotWith("slim-config", {
      workspaceSnapshotsOnDemand: true,
      omitKeybindings: true,
      modelCapabilityProfiles: true,
    });
    assert.equal(legacy.type, "snapshot");
    assert.isAbove(legacy.config.keybindings.length, 0);
    assert.deepEqual(
      legacy.config.providers[0]?.models.map((model) => model.capabilities),
      [0, 1, 2].map(() => ({ optionDescriptors: [effort] })),
    );
    if (slim.type !== "compactSnapshot") return yield* Effect.die("Expected a compact snapshot");
    assert.deepEqual([slim.config.keybindings, slim.config.issues], [[], []]);
    assert.deepEqual(slim.config.modelCapabilityProfiles, { p0: [effort] });
    assert.deepEqual(
      slim.config.providers[0]?.models.map((model) => model.capabilities),
      [0, 1, 2].map(() => ({ optionProfileId: "p0" })),
    );
  }).pipe(Effect.provide(Layer.fresh(layerConfigSources))),
);

it.effect(
  "subscribeServerConfig with checkStampDeltas emits compact checkStampsUpdated deltas without resending catalogs",
  () =>
    Effect.gen(function* () {
      const instanceId = ProviderInstanceId.make("claudeAgent");
      const hubId = UsageLimitSourceId.make("hub");
      const initialProvider: ServerProvider = {
        instanceId,
        driver: ProviderDriverKind.make("claudeAgent"),
        enabled: true,
        installed: true,
        version: "1.0.0",
        status: "ready",
        auth: { status: "authenticated" },
        checkedAt: "2026-10-25T00:00:00.000Z",
        models: Array.from({ length: 40 }, (_, index) => ({
          slug: `model-${index}`,
          name: `Model ${index}`,
          isCustom: false,
          capabilities: null,
        })),
        slashCommands: Array.from({ length: 80 }, (_, index) => ({
          name: `command-${index}`,
          description: "d".repeat(200),
        })),
        skills: Array.from({ length: 60 }, (_, index) => ({
          name: `skill-${index}`,
          description: "s".repeat(200),
          path: `/home/user/.claude/skills/skill-${index}/SKILL.md`,
          enabled: true,
        })),
        usageLimits: {
          checkedAt: "2026-10-25T00:00:00.000Z",
          windows: [{ id: "session", kind: "session", label: "Session", usedPercent: 10 }],
        },
        versionAdvisory: {
          status: "current",
          currentVersion: "1.0.0",
          latestVersion: "1.0.0",
          updateCommand: null,
          canUpdate: false,
          checkedAt: "2026-10-25T00:00:00.000Z",
          message: null,
        },
      };
      const initialSource: UsageLimitSourceSnapshot = {
        id: hubId,
        kind: "cliproxy",
        label: "Team Hub",
        origin: "http://hub.test:8317",
        endpoint: "http://hub.test:8317",
        checkedAt: "2026-10-25T00:00:00.000Z",
        accounts: [
          {
            id: "acc-1",
            driver: ProviderDriverKind.make("codex"),
            email: "first@example.com",
            plan: "Pro",
            models: Array.from({ length: 50 }, (_, index) => `gpt-model-${index}`),
            usageLimits: {
              checkedAt: "2026-10-25T00:00:00.000Z",
              windows: [{ id: "weekly", kind: "weekly", label: "Weekly", usedPercent: 35 }],
            },
          },
          {
            id: "acc-2",
            driver: ProviderDriverKind.make("claudeAgent"),
            email: "second@example.com",
            plan: "Max",
            models: Array.from({ length: 50 }, (_, index) => `claude-model-${index}`),
            usageLimits: {
              checkedAt: "2026-10-25T00:00:00.000Z",
              windows: [{ id: "weekly", kind: "weekly", label: "Weekly", usedPercent: 50 }],
            },
          },
        ],
      };

      const providerChanges = yield* Queue.unbounded<ReadonlyArray<ServerProvider>>();
      const providerPulled = yield* Queue.unbounded<void>();
      const sourceChanges = yield* PubSub.unbounded<ReadonlyArray<UsageLimitSourceSnapshot>>();
      const responses = yield* Queue.unbounded<ServerConfigStreamEvent>();
      const configRpcServices = Layer.mergeAll(
        layerServerConfigRpcServices("check-stamp-delta-test"),
        overrideService(ProviderRegistry.ProviderRegistry, {
          getProviders: Effect.succeed([initialProvider]),
          streamChanges: Stream.fromQueue(providerChanges).pipe(
            Stream.tap(() => Queue.offer(providerPulled, undefined)),
          ),
        }),
        overrideService(ProviderInstanceRegistry.ProviderInstanceRegistry, {
          listInstances: Effect.succeed([
            makeTestProviderInstance({
              instanceId,
              driverKind: ProviderDriverKind.make("claudeAgent"),
              snapshotForCwd: () => Effect.die("snapshotForCwd is not called in this test"),
            }),
          ]),
        }),
        Layer.succeed(
          UsageLimitSources.UsageLimitSources,
          UsageLimitSources.UsageLimitSources.of({
            current: Effect.succeed([initialSource]),
            streamChanges: Stream.unwrap(
              Effect.map(PubSub.subscribe(sourceChanges), (subscription) =>
                Stream.concat(Stream.make([initialSource]), Stream.fromSubscription(subscription)),
              ),
            ),
            refresh: Effect.void,
            consumeResetCredit: () => Effect.succeed({ outcome: "noCredit" as const }),
          }),
        ),
      );

      const server = yield* RpcServer.makeNoSerialization(
        RpcGroup.make(WsSubscribeServerConfigRpc),
        {
          ...WS_RPC_SERVER_OPTIONS,
          onFromServer: (response) =>
            response._tag === "Chunk"
              ? Effect.forEach(response.values, (event) => Queue.offer(responses, event), {
                  discard: true,
                })
              : Effect.void,
        },
      ).pipe(
        Effect.provide(
          makeServerConfigRpcLayer("check-stamp-delta-test").pipe(Layer.provide(configRpcServices)),
        ),
      );

      const requestId = RpcMessage.RequestId("check-stamps");
      const ack = server.write(0, { _tag: "Ack", requestId });
      yield* server.write(0, {
        _tag: "Request",
        id: requestId,
        tag: WS_METHODS.subscribeServerConfig,
        payload: {
          workspaceSnapshotsOnDemand: true,
          providerCatalogsOnDemand: true,
          providerCatalogDigests: true,
          providerStatusDeltas: true,
          usageLimitSources: true,
          discoveryDeltas: true,
          checkStampDeltas: true,
        },
        headers: Headers.empty,
      });

      const snapshot = yield* Queue.take(responses);
      assert.equal(snapshot.type, "snapshot");
      yield* ack;
      const initialSourcesEvent = yield* Queue.take(responses);
      assert.equal(initialSourcesEvent.type, "usageLimitSourcesUpdated");
      const fullSourceEventBytes = JSON.stringify(initialSourcesEvent).length;
      yield* ack;

      // 1. Provider health tick with only checkedAt changes sends a tiny checkStampsUpdated delta.
      yield* Queue.offer(providerChanges, [
        {
          ...initialProvider,
          checkedAt: "2026-10-25T00:05:00.000Z",
          usageLimits: {
            ...initialProvider.usageLimits!,
            checkedAt: "2026-10-25T00:05:00.000Z",
          },
        },
      ]);
      yield* Queue.take(providerPulled);
      yield* TestClock.adjust("1 second");
      const providerStampEvent = yield* Queue.take(responses);
      assert.deepEqual(providerStampEvent, {
        version: 1,
        type: "checkStampsUpdated",
        payload: {
          providers: [
            {
              instanceId,
              checkedAt: "2026-10-25T00:05:00.000Z",
              usageLimitsCheckedAt: "2026-10-25T00:05:00.000Z",
            },
          ],
        },
      });
      assert.isBelow(JSON.stringify(providerStampEvent).length, 256);
      yield* ack;

      // 2. Hub poll where acc-1 succeeded and acc-2 kept its last good reading sends only acc-1's stamp.
      yield* PubSub.publish(sourceChanges, [
        {
          ...initialSource,
          checkedAt: "2026-10-25T00:05:00.000Z",
          accounts: [
            {
              ...initialSource.accounts[0]!,
              usageLimits: {
                ...initialSource.accounts[0]!.usageLimits,
                checkedAt: "2026-10-25T00:05:00.000Z",
              },
            },
            initialSource.accounts[1]!,
          ],
        },
      ]);
      const sourceStampEvent = yield* Queue.take(responses);
      assert.deepEqual(sourceStampEvent, {
        version: 1,
        type: "checkStampsUpdated",
        payload: {
          usageLimitSources: [
            {
              id: hubId,
              checkedAt: "2026-10-25T00:05:00.000Z",
              accounts: [{ index: 0, id: "acc-1", checkedAt: "2026-10-25T00:05:00.000Z" }],
            },
          ],
        },
      });
      assert.isBelow(JSON.stringify(sourceStampEvent).length, fullSourceEventBytes * 0.2);
      yield* ack;

      // 3. A real quota change still delivers providerStatusDeltas (still omitting unchanged catalogs).
      yield* Queue.offer(providerChanges, [
        {
          ...initialProvider,
          checkedAt: "2026-10-25T00:10:00.000Z",
          usageLimits: {
            checkedAt: "2026-10-25T00:10:00.000Z",
            windows: [{ id: "session", kind: "session", label: "Session", usedPercent: 25 }],
          },
        },
      ]);
      yield* Queue.take(providerPulled);
      yield* TestClock.adjust("1 second");
      const realProviderDelta = yield* Queue.take(responses);
      assert.equal(realProviderDelta.type, "providerStatusDeltas");
      if (realProviderDelta.type === "providerStatusDeltas") {
        assert.equal(realProviderDelta.payload.providers[0]?.models, undefined);
        assert.equal(realProviderDelta.payload.providers[0]?.slashCommands, undefined);
        assert.equal(realProviderDelta.payload.providers[0]?.skills, undefined);
        assert.equal(
          realProviderDelta.payload.providers[0]?.usageLimits?.windows[0]?.usedPercent,
          25,
        );
      }
      yield* ack;

      // 4. A real hub balance change still delivers usageLimitSourcesUpdated.
      yield* PubSub.publish(sourceChanges, [
        {
          ...initialSource,
          checkedAt: "2026-10-25T00:10:00.000Z",
          accounts: [
            {
              ...initialSource.accounts[0]!,
              usageLimits: {
                checkedAt: "2026-10-25T00:10:00.000Z",
                windows: [{ id: "weekly", kind: "weekly", label: "Weekly", usedPercent: 48 }],
              },
            },
            initialSource.accounts[1]!,
          ],
        },
      ]);
      const realSourceUpdate = yield* Queue.take(responses);
      assert.equal(realSourceUpdate.type, "usageLimitSourcesUpdated");

      yield* server.write(0, { _tag: "Interrupt", requestId, interruptors: [] });
    }).pipe(Effect.provide(Layer.fresh(layerConfigSources))),
);

it.effect("a git action that fails partway still refreshes the repository status", () =>
  Effect.gen(function* () {
    const failure = new GitManagerError({ operation: "test", cwd: "/repo", detail: "push failed" });
    const refreshFailure = new GitManagerError({
      operation: "refresh",
      cwd: "/repo",
      detail: "refresh failed",
    });
    const refreshed = yield* Deferred.make<string>();
    const exit = yield* Ws.runGitStackedActionStream(
      { actionId: "action", cwd: "/repo", action: "commit_push" },
      {
        gitWorkflow: { runStackedAction: () => Effect.fail(failure) },
        refreshStatus: (cwd) =>
          Ws.refreshGitStatus(
            {
              refreshStatus: (refreshCwd) =>
                Deferred.succeed(refreshed, refreshCwd).pipe(
                  Effect.andThen(Effect.fail(refreshFailure)),
                ),
            },
            cwd,
          ),
        beforeCheckout: Effect.void,
        onSuccess: () => Effect.void,
      },
    ).pipe(Stream.runDrain, Effect.exit);
    assert.deepEqual(Exit.isFailure(exit) ? Cause.squash(exit.cause) : exit, failure);
    assert.equal(yield* Deferred.await(refreshed), "/repo");
  }),
);

it.effect("stopping a Git stream interrupts the push and refreshes after cleanup", () =>
  Effect.gen(function* () {
    const pushing = yield* Deferred.make<void>();
    const events: string[] = [];
    const push = Deferred.succeed(pushing, undefined).pipe(
      Effect.andThen(Effect.never),
      Effect.onInterrupt(() => Effect.sync(() => events.push("interrupted"))),
    );
    const fiber = yield* Ws.runGitStackedActionStream(
      { actionId: "action", cwd: "/repo", action: "commit_push" },
      {
        gitWorkflow: { runStackedAction: () => push },
        refreshStatus: (cwd) => Effect.sync(() => void events.push(cwd)),
        beforeCheckout: Effect.void,
        onSuccess: () => Effect.sync(() => void events.push("success")),
      },
    ).pipe(Stream.runDrain, Effect.forkChild);
    yield* Deferred.await(pushing);
    yield* Fiber.interrupt(fiber);
    assert.deepEqual(events, ["interrupted", "/repo"]);
  }),
);

// Pruned history cannot be replayed: a cursor below the boundary must resync from a snapshot,
// or, for a shell client that loads it over HTTP, be told to without the server building one.
it.effect.each([
  { scope: "thread", httpSnapshotFallback: false },
  { scope: "shell", httpSnapshotFallback: false },
  { scope: "shell", httpSnapshotFallback: true },
] as const)(
  "$scope resume from a cursor below the pruned boundary (HTTP fallback: $httpSnapshotFallback)",
  ({ scope, httpSnapshotFallback }) =>
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      const now = "2026-10-13T00:00:00.000Z";
      const threadId = ThreadId.make("thread:pruned");
      const insert = (version: number) => sql<{ sequence: number }>`
        INSERT INTO orchestration_events (
          event_id, aggregate_kind, stream_id, stream_version, event_type,
          occurred_at, actor_kind, payload_json, metadata_json, application_event_version
        ) VALUES (
          ${`pruned:${version}`}, 'thread', ${threadId}, ${version}, 'provider-session.detached',
          ${now}, 'server', ${JSON.stringify({ providerSessionId: "session:pruned", detachedAt: now })},
          '{}', 2
        ) RETURNING sequence
      `;
      const [first] = yield* insert(0);
      const [second] = yield* insert(1);
      yield* insert(2);
      yield* sql`
        INSERT INTO orchestration_v2_projection_metadata (
          projection_name, schema_version, last_sequence, updated_at
        ) VALUES (${OrchestrationEventStore.EVENT_LOG_PRUNED_THROUGH}, 2, ${second!.sequence}, ${now})
      `;
      const subscription = Effect.gen(function* () {
        const items: ReadonlyArray<unknown> =
          scope === "thread"
            ? yield* Stream.runCollect(
                yield* subscribeOrchestrationV2Thread({ threadId, afterSequence: first!.sequence }),
              )
            : yield* Stream.runCollect(
                yield* subscribeOrchestrationV2Shell({
                  afterSequence: first!.sequence,
                  ...(httpSnapshotFallback ? { httpSnapshotFallback: true as const } : {}),
                }),
              );
        return items;
      });
      const exit = yield* subscription.pipe(
        provideServiceOverride(ThreadManagement.ThreadManagementService, {
          ensureLegacyTranscript: () => Effect.void,
          getThreadSnapshot: () => Effect.die("snapshot"),
          listActiveShellIndex: () => Effect.die("snapshot"),
          readShellSnapshot: () => Effect.die("snapshot"),
          listActiveSubagentThreadIds: () => Effect.die("replay"),
        }),
        provideServiceOverride(ProjectStore.ProjectStoreV2, {
          listShells: () => Effect.succeed([]),
        }),
        (effect) =>
          PubSub.unbounded<ProjectEnrichment.ProjectEnrichmentChange>().pipe(
            Effect.flatMap((changes) =>
              effect.pipe(
                provideServiceOverride(ProjectEnrichment.ProjectEnrichmentService, {
                  subscribeChanges: PubSub.subscribe(changes),
                }),
              ),
            ),
          ),
        Effect.exit,
      );
      assert.deepEqual(
        Exit.isFailure(exit) ? Cause.squash(exit.cause) : Array.from(exit.value),
        httpSnapshotFallback ? [{ kind: "snapshot-required" }] : "snapshot",
      );
    }).pipe(Effect.scoped, Effect.provide(ReplayTestLayer)),
);

it.effect("thread resume replays a deleted thread's deletion and nothing recorded before it", () =>
  Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient;
    const now = "2026-10-13T00:00:00.000Z";
    const threadId = ThreadId.make("thread:deleted-resume");
    const insert = (version: number, type: string, payload: object) => sql`
      INSERT INTO orchestration_events (
        event_id, aggregate_kind, stream_id, stream_version, event_type,
        occurred_at, actor_kind, payload_json, metadata_json, application_event_version
      ) VALUES (
        ${`deleted-resume:${version}`}, 'thread', ${threadId}, ${version}, ${type},
        ${now}, 'server', ${JSON.stringify(payload)}, '{}', 2
      )
    `;
    const detached = { providerSessionId: "session:deleted-resume", detachedAt: now };
    yield* insert(0, "provider-session.detached", detached);
    yield* insert(1, "provider-session.detached", detached);
    yield* insert(2, "thread.deleted", {
      createdBy: "user",
      creationSource: "web",
      id: threadId,
      projectId: "project:deleted-resume",
      title: "Deleted",
      providerInstanceId: "codex",
      modelSelection: { instanceId: "codex", model: "default" },
      runtimeMode: "approval-required",
      interactionMode: "default",
      branch: null,
      worktreePath: null,
      activeProviderThreadId: null,
      lineage: { parentThreadId: null, relationshipToParent: null, rootThreadId: threadId },
      forkedFrom: null,
      createdAt: now,
      updatedAt: now,
      archivedAt: null,
      deletedAt: now,
      settledOverride: null,
      settledAt: null,
      lastVisitedAt: null,
    });

    const items = yield* subscribeOrchestrationV2Thread({ threadId, afterSequence: 0 }).pipe(
      Effect.flatMap(Stream.runCollect),
      provideServiceOverride(ThreadManagement.ThreadManagementService, {
        ensureLegacyTranscript: () => Effect.void,
        streamStoredEventsFrom: () => Stream.empty,
      }),
    );
    assert.deepEqual(
      Array.from(items).map((item) => item.kind === "event" && item.event.type),
      ["thread.deleted"],
    );
  }).pipe(Effect.scoped, Effect.provide(ReplayTestLayer)),
);

it.effect("subscribeOrchestrationV2Thread emits text-deltas only when opted in", () =>
  Effect.gen(function* () {
    const now = DateTime.makeUnsafe("2026-10-13T00:00:00.000Z");
    const later = DateTime.makeUnsafe("2026-10-13T00:00:01.000Z");
    const threadId = ThreadId.make("thread:text-deltas-opt-in");
    const messageId = MessageId.make("message:text-deltas");
    const itemId = TurnItemId.make("item:text-deltas");
    const stored = (
      sequence: number,
      event: Omit<OrchestrationV2DomainEvent, "id" | "threadId">,
    ): OrchestrationV2StoredEvent => ({
      sequence,
      commandId: null,
      event: {
        id: EventId.make(`delta:${sequence}`),
        threadId,
        ...event,
      } as OrchestrationV2DomainEvent,
    });
    const makeMessage = (text: string, streaming: boolean, updatedAt: DateTime.Utc) => ({
      id: messageId,
      threadId,
      runId: null,
      nodeId: null,
      role: "assistant" as const,
      text,
      attachments: [],
      streaming,
      createdBy: "agent" as const,
      creationSource: "provider" as const,
      createdAt: now,
      updatedAt,
    });
    const makeReplyItem = (text: string, streaming: boolean, updatedAt: DateTime.Utc) => ({
      id: itemId,
      type: "assistant_message" as const,
      threadId,
      runId: null,
      nodeId: null,
      providerThreadId: null,
      providerTurnId: null,
      nativeItemRef: null,
      parentItemId: null,
      ordinal: 1,
      status: streaming ? ("running" as const) : ("completed" as const),
      title: null,
      startedAt: now,
      completedAt: streaming ? null : updatedAt,
      updatedAt,
      messageId,
      text,
      streaming,
    });
    const makeToolItem = (id: string, ordinal: number) => ({
      id: TurnItemId.make(id),
      type: "command_execution" as const,
      threadId,
      runId: null,
      nodeId: null,
      providerThreadId: null,
      providerTurnId: null,
      nativeItemRef: null,
      parentItemId: null,
      ordinal,
      status: "completed" as const,
      title: "Check",
      input: "pwd",
      exitCode: 0,
      startedAt: now,
      completedAt: now,
      updatedAt: now,
    });
    const liveEvents: ReadonlyArray<OrchestrationV2StoredEvent> = [
      stored(1, {
        type: "message.updated",
        occurredAt: now,
        payload: makeMessage("Hel", true, now),
      }),
      stored(2, {
        type: "turn-item.updated",
        occurredAt: now,
        payload: makeReplyItem("Hel", true, now),
      }),
      // Non-coalescible completed tool flushes each streaming pair immediately without timers.
      stored(3, {
        type: "turn-item.updated",
        occurredAt: now,
        payload: makeToolItem("item:tool-1", 2),
      }),
      stored(4, {
        type: "message.updated",
        occurredAt: later,
        payload: makeMessage("Hello", true, later),
      }),
      stored(5, {
        type: "turn-item.updated",
        occurredAt: later,
        payload: makeReplyItem("Hello", true, later),
      }),
      stored(6, {
        type: "turn-item.updated",
        occurredAt: later,
        payload: makeToolItem("item:tool-2", 3),
      }),
      stored(7, {
        type: "message.updated",
        occurredAt: later,
        payload: makeMessage("Hello!", false, later),
      }),
      stored(8, {
        type: "turn-item.updated",
        occurredAt: later,
        payload: makeReplyItem("Hello!", false, later),
      }),
    ];
    const collect = (acceptTextDeltas: boolean) =>
      subscribeOrchestrationV2Thread({
        threadId,
        afterSequence: 0,
        acceptDedupedBodies: true,
        ...(acceptTextDeltas ? { acceptTextDeltas: true } : {}),
      }).pipe(
        Effect.flatMap(Stream.runCollect),
        Effect.map((items) => Array.from(items)),
        provideServiceOverride(ThreadManagement.ThreadManagementService, {
          ensureLegacyTranscript: () => Effect.void,
          streamStoredEventsFrom: () => Stream.fromIterable(liveEvents),
        }),
      );

    const legacyItems = yield* collect(false);
    const deltaItems = yield* collect(true);

    assert.deepEqual(
      legacyItems.map((item) => [item.kind, "sequence" in item ? item.sequence : null]),
      liveEvents.map((event) => ["event" as const, event.sequence]),
    );
    assert.deepEqual(
      deltaItems.map((item) => [item.kind, "sequence" in item ? item.sequence : null]),
      [
        ["event", 1],
        ["event", 2],
        ["event", 3],
        ["text-delta", 5],
        ["event", 6],
        ["text-delta", 8],
      ],
    );
    assert.deepEqual(deltaItems[3], {
      kind: "text-delta",
      sequence: 5,
      target: "message",
      id: messageId,
      mirrorItemId: itemId,
      offset: 3,
      chunk: "lo",
      occurredAt: later,
    });
    assert.deepEqual(deltaItems[5], {
      kind: "text-delta",
      sequence: 8,
      target: "message",
      id: messageId,
      mirrorItemId: itemId,
      offset: 5,
      chunk: "!",
      occurredAt: later,
      done: true,
    });
  }).pipe(Effect.scoped, Effect.provide(ReplayTestLayer)),
);

it.effect(
  "settled reasoning keeps its final chunk as a delta before compaction, live and on replay",
  () =>
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      const now = DateTime.makeUnsafe("2026-10-13T00:00:00.000Z");
      const later = DateTime.makeUnsafe("2026-10-13T00:00:01.000Z");
      const threadId = ThreadId.make("thread:reasoning-compact-delta");
      const itemId = TurnItemId.make("item:reasoning-compact-delta");
      // Longer than the compaction threshold, so the settled body would become a preview.
      const streamedText = "Reasoning step that keeps going. ".repeat(10);
      const reasoning = (text: string, streaming: boolean, updatedAt: DateTime.Utc) => ({
        id: itemId,
        type: "reasoning" as const,
        threadId,
        runId: null,
        nodeId: null,
        providerThreadId: null,
        providerTurnId: null,
        nativeItemRef: null,
        parentItemId: null,
        ordinal: 1,
        status: streaming ? ("running" as const) : ("completed" as const),
        title: null,
        startedAt: now,
        completedAt: streaming ? null : updatedAt,
        updatedAt,
        text,
        streaming,
      });
      const events = [
        { occurredAt: now, payload: reasoning(streamedText, true, now) },
        { occurredAt: later, payload: reasoning(`${streamedText}Final tail.`, false, later) },
      ];
      const subscribe = (live: ReadonlyArray<OrchestrationV2StoredEvent>) =>
        subscribeOrchestrationV2Thread({
          threadId,
          afterSequence: 0,
          acceptDedupedBodies: true,
          acceptTextDeltas: true,
          acceptCompactItemBodies: true,
        }).pipe(
          Effect.flatMap(Stream.runCollect),
          Effect.map((items) => Array.from(items)),
          provideServiceOverride(ThreadManagement.ThreadManagementService, {
            ensureLegacyTranscript: () => Effect.void,
            streamStoredEventsFrom: () => Stream.fromIterable(live),
          }),
        );
      const finalDelta = (sequence: number) => ({
        kind: "text-delta" as const,
        sequence,
        target: "turn-item" as const,
        id: itemId,
        offset: streamedText.length,
        chunk: "Final tail.",
        occurredAt: later,
        done: true as const,
      });

      const liveItems = yield* subscribe(
        events.map((event, index) => ({
          sequence: index + 1,
          commandId: null,
          event: {
            id: EventId.make(`reasoning-delta:${index}`),
            threadId,
            type: "turn-item.updated" as const,
            ...event,
          },
        })),
      );
      assert.deepEqual(liveItems.at(-1), finalDelta(2));

      let lastSequence = 0;
      for (const [version, event] of events.entries()) {
        const [row] = yield* sql<{ sequence: number }>`
        INSERT INTO orchestration_events (
          event_id, aggregate_kind, stream_id, stream_version, event_type,
          occurred_at, actor_kind, payload_json, metadata_json, application_event_version
        ) VALUES (
          ${`reasoning-replay:${version}`}, 'thread', ${threadId}, ${version}, 'turn-item.updated',
          ${DateTime.formatIso(event.occurredAt)}, 'server',
          ${JSON.stringify(event.payload)}, '{}', 2
        ) RETURNING sequence
      `;
        lastSequence = row!.sequence;
      }
      const replayItems = yield* subscribe([]);
      assert.deepEqual(replayItems.at(-1), finalDelta(lastSequence));
    }).pipe(Effect.scoped, Effect.provide(ReplayTestLayer)),
);

it.effect(
  "mid-turn socket drop and afterSequence resume with text-deltas matches legacy projection",
  () =>
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      const t0 = DateTime.makeUnsafe("2026-10-13T00:00:00.000Z");
      const t1 = DateTime.makeUnsafe("2026-10-13T00:00:01.000Z");
      const t2 = DateTime.makeUnsafe("2026-10-13T00:00:02.000Z");
      const t3 = DateTime.makeUnsafe("2026-10-13T00:00:03.000Z");
      const t4 = DateTime.makeUnsafe("2026-10-13T00:00:04.000Z");
      const threadId = ThreadId.make("thread:text-deltas-resume");
      const projectId = ProjectId.make("project:text-deltas-resume");
      const messageId = MessageId.make("message:text-deltas-resume");
      const itemId = TurnItemId.make("item:text-deltas-resume");
      const makeMessage = (text: string, streaming: boolean, updatedAt: DateTime.Utc) => ({
        id: messageId,
        threadId,
        runId: null,
        nodeId: null,
        role: "assistant" as const,
        text,
        attachments: [],
        streaming,
        createdBy: "agent" as const,
        creationSource: "provider" as const,
        createdAt: t0,
        updatedAt,
      });
      const makeReplyItem = (text: string, streaming: boolean, updatedAt: DateTime.Utc) => ({
        id: itemId,
        type: "assistant_message" as const,
        threadId,
        runId: null,
        nodeId: null,
        providerThreadId: null,
        providerTurnId: null,
        nativeItemRef: null,
        parentItemId: null,
        ordinal: 1,
        status: streaming ? ("running" as const) : ("completed" as const),
        title: null,
        startedAt: t0,
        completedAt: streaming ? null : updatedAt,
        updatedAt,
        messageId,
        text,
        streaming,
      });
      const makeToolItem = (id: string, ordinal: number, updatedAt: DateTime.Utc) => ({
        id: TurnItemId.make(id),
        type: "command_execution" as const,
        threadId,
        runId: null,
        nodeId: null,
        providerThreadId: null,
        providerTurnId: null,
        nativeItemRef: null,
        parentItemId: null,
        ordinal,
        status: "completed" as const,
        title: `Check ${ordinal}`,
        input: "pwd",
        exitCode: 0,
        startedAt: updatedAt,
        completedAt: updatedAt,
        updatedAt,
      });

      let streamVersion = 0;
      const persistEvent = (
        event:
          | {
              readonly type: "message.updated";
              readonly occurredAt: DateTime.Utc;
              readonly payload: ReturnType<typeof makeMessage>;
            }
          | {
              readonly type: "turn-item.updated";
              readonly occurredAt: DateTime.Utc;
              readonly payload: ReturnType<typeof makeReplyItem> | ReturnType<typeof makeToolItem>;
            },
      ) =>
        Effect.gen(function* () {
          const version = streamVersion++;
          const eventId = EventId.make(`resume-delta:${version}`);
          const [row] = yield* sql<{ sequence: number }>`
            INSERT INTO orchestration_events (
              event_id, aggregate_kind, stream_id, stream_version, event_type,
              occurred_at, actor_kind, payload_json, metadata_json, application_event_version
            ) VALUES (
              ${eventId}, 'thread', ${threadId}, ${version}, ${event.type},
              ${DateTime.formatIso(event.occurredAt)}, 'server',
              ${JSON.stringify(event.payload)}, '{}', 2
            ) RETURNING sequence
          `;
          return row!.sequence;
        });

      // Pre-drop turn: seq 1-3 already persisted, seq 4-5 arrive live as a fused text-delta before drop.
      yield* persistEvent({
        type: "message.updated",
        occurredAt: t0,
        payload: makeMessage("Hel", true, t0),
      });
      yield* persistEvent({
        type: "turn-item.updated",
        occurredAt: t0,
        payload: makeReplyItem("Hel", true, t0),
      });
      const initialHighWater = yield* persistEvent({
        type: "turn-item.updated",
        occurredAt: t0,
        payload: makeToolItem("item:resume-tool-1", 2, t0),
      });
      const preDropLive: ReadonlyArray<OrchestrationV2StoredEvent> = [
        {
          sequence: initialHighWater + 1,
          commandId: null,
          event: {
            id: EventId.make("resume-delta:3"),
            threadId,
            type: "message.updated",
            occurredAt: t1,
            payload: makeMessage("Hello", true, t1),
          },
        },
        {
          sequence: initialHighWater + 2,
          commandId: null,
          event: {
            id: EventId.make("resume-delta:4"),
            threadId,
            type: "turn-item.updated",
            occurredAt: t1,
            payload: makeReplyItem("Hello", true, t1),
          },
        },
      ];

      const provideLiveTailService = (
        events: ReadonlyArray<OrchestrationV2StoredEvent>,
        onAfterSequence?: (afterSequence: number | undefined) => void,
      ) =>
        provideServiceOverride(ThreadManagement.ThreadManagementService, {
          ensureLegacyTranscript: () => Effect.void,
          streamStoredEventsFrom: (input) => {
            onAfterSequence?.(input?.afterSequence);
            const afterSequence = input?.afterSequence ?? 0;
            return Stream.fromIterable(events.filter((event) => event.sequence > afterSequence));
          },
        });

      let preDropTailAfterSequence: number | undefined;
      const preDropItems = yield* subscribeOrchestrationV2Thread({
        threadId,
        afterSequence: 0,
        requestCompletionMarker: true,
        acceptDedupedBodies: true,
        acceptTextDeltas: true,
      }).pipe(
        Effect.flatMap(Stream.runCollect),
        Effect.map((items) => Array.from(items)),
        provideLiveTailService(preDropLive, (afterSequence) => {
          preDropTailAfterSequence = afterSequence;
        }),
      );
      assert.equal(preDropTailAfterSequence, initialHighWater);

      // Persist the two pre-drop live events plus missed mid-turn events recorded while disconnected.
      yield* persistEvent({
        type: "message.updated",
        occurredAt: t1,
        payload: makeMessage("Hello", true, t1),
      });
      const dropSequence = yield* persistEvent({
        type: "turn-item.updated",
        occurredAt: t1,
        payload: makeReplyItem("Hello", true, t1),
      });
      assert.equal(dropSequence, initialHighWater + 2);
      yield* persistEvent({
        type: "message.updated",
        occurredAt: t2,
        payload: makeMessage("Hello, ", true, t2),
      });
      yield* persistEvent({
        type: "turn-item.updated",
        occurredAt: t2,
        payload: makeReplyItem("Hello, ", true, t2),
      });
      yield* persistEvent({
        type: "turn-item.updated",
        occurredAt: t2,
        payload: makeToolItem("item:resume-tool-2", 3, t2),
      });
      yield* persistEvent({
        type: "message.updated",
        occurredAt: t3,
        payload: makeMessage("Hello, world", true, t3),
      });
      yield* persistEvent({
        type: "turn-item.updated",
        occurredAt: t3,
        payload: makeReplyItem("Hello, world", true, t3),
      });
      const replayEndSequence = yield* persistEvent({
        type: "turn-item.updated",
        occurredAt: t3,
        payload: makeToolItem("item:resume-tool-3", 4, t3),
      });

      // Live tail events arriving after resume completes the turn.
      const liveTail: ReadonlyArray<OrchestrationV2StoredEvent> = [
        {
          sequence: replayEndSequence + 1,
          commandId: null,
          event: {
            id: EventId.make("resume-delta:live-msg"),
            threadId,
            type: "message.updated",
            occurredAt: t4,
            payload: makeMessage("Hello, world!", false, t4),
          },
        },
        {
          sequence: replayEndSequence + 2,
          commandId: null,
          event: {
            id: EventId.make("resume-delta:live-item"),
            threadId,
            type: "turn-item.updated",
            occurredAt: t4,
            payload: makeReplyItem("Hello, world!", false, t4),
          },
        },
      ];

      let resumedTailAfterSequence: number | undefined;
      const resumedItems = yield* subscribeOrchestrationV2Thread({
        threadId,
        afterSequence: dropSequence,
        requestCompletionMarker: true,
        acceptDedupedBodies: true,
        acceptTextDeltas: true,
      }).pipe(
        Effect.flatMap(Stream.runCollect),
        Effect.map((items) => Array.from(items)),
        provideLiveTailService(liveTail, (afterSequence) => {
          resumedTailAfterSequence = afterSequence;
        }),
      );
      assert.equal(resumedTailAfterSequence, replayEndSequence);

      // Unbroken legacy non-delta stream over the exact same sequence of events.
      let legacyTailAfterSequence: number | undefined;
      const legacyItems = yield* subscribeOrchestrationV2Thread({
        threadId,
        afterSequence: 0,
        requestCompletionMarker: true,
        acceptDedupedBodies: true,
      }).pipe(
        Effect.flatMap(Stream.runCollect),
        Effect.map((items) => Array.from(items)),
        provideLiveTailService(liveTail, (afterSequence) => {
          legacyTailAfterSequence = afterSequence;
        }),
      );
      assert.equal(legacyTailAfterSequence, replayEndSequence);

      const codec = Schema.toCodecJson(OrchestrationV2ThreadStreamItem);
      const wireRoundTrip = (items: ReadonlyArray<OrchestrationV2ThreadStreamItem>) =>
        items.map((item) =>
          Schema.decodeSync(codec)(JSON.parse(JSON.stringify(Schema.encodeSync(codec)(item)))),
        );

      const initialProjection = makeEmptyThreadProjection(
        makeTestAppThread({
          id: threadId,
          projectId,
          title: "Resume delta test",
          createdAt: t0,
          updatedAt: t0,
        }),
      );
      const seed = applyThreadStreamItem(initialThreadStreamState, {
        kind: "snapshot",
        snapshotSequence: 0,
        projection: initialProjection,
      });

      const afterDrop = wireRoundTrip(preDropItems).reduce(applyThreadStreamItem, seed);
      const preDropSyncIndex = preDropItems.findIndex((item) => item.kind === "synchronized");
      assert.isAbove(preDropSyncIndex, 0);
      assert.equal(afterDrop.sequence, dropSequence);
      assert.isTrue(
        preDropItems
          .slice(preDropSyncIndex + 1)
          .some((item) => item.kind === "text-delta" && item.sequence === dropSequence),
      );

      const afterResume = wireRoundTrip(resumedItems).reduce(applyThreadStreamItem, afterDrop);
      const legacyFinal = wireRoundTrip(legacyItems).reduce(applyThreadStreamItem, seed);

      assert.isTrue(legacyItems.every((item) => item.kind !== "text-delta"));
      const syncIndex = resumedItems.findIndex((item) => item.kind === "synchronized");
      assert.isAbove(syncIndex, 0);
      assert.isTrue(resumedItems.slice(0, syncIndex).some((item) => item.kind === "text-delta"));
      assert.isTrue(
        resumedItems
          .slice(syncIndex + 1)
          .some((item) => item.kind === "text-delta" && item.target === "message" && item.done),
      );
      assert.equal(afterResume.sequence, replayEndSequence + 2);
      assert.deepEqual(afterResume.projection, legacyFinal.projection);
    }).pipe(Effect.scoped, Effect.provide(ReplayTestLayer)),
);

// A prune pass can delete replayed rows after the boundary check; the read must not be trusted.
it.effect.each(["thread", "shell"] as const)(
  "%s resume loads a snapshot when pruning advances during the replay read",
  (scope) =>
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      const now = "2026-10-13T00:00:00.000Z";
      const threadId = ThreadId.make("thread:prune-race");
      const insert = (version: number) => sql<{ sequence: number }>`
        INSERT INTO orchestration_events (
          event_id, aggregate_kind, stream_id, stream_version, event_type,
          occurred_at, actor_kind, payload_json, metadata_json, application_event_version
        ) VALUES (
          ${`prune-race:${version}`}, 'thread', ${threadId}, ${version}, 'provider-session.detached',
          ${now}, 'server', ${JSON.stringify({ providerSessionId: "session:race", detachedAt: now })},
          '{}', 2
        ) RETURNING sequence
      `;
      const [first] = yield* insert(0);
      const [second] = yield* insert(1);
      yield* insert(2);

      const readStarted = yield* Deferred.make<void>();
      const releaseRead = yield* Deferred.make<void>();
      let gated = false;
      const gateReplayRead: Statement.Transformer = (statement) => {
        const [query] = statement.compile();
        // The paged replay read (readApplicationRows), not the stats or high-water queries.
        if (!gated && /^\s*SELECT\s+sequence,\s+event_id,/.test(query)) {
          gated = true;
          return Deferred.succeed(readStarted, undefined).pipe(
            Effect.andThen(Deferred.await(releaseRead)),
            Effect.as(statement),
          );
        }
        return Effect.succeed(statement);
      };
      const subscription = Effect.gen(function* () {
        const stream =
          scope === "thread"
            ? yield* subscribeOrchestrationV2Thread({ threadId, afterSequence: first!.sequence })
            : yield* subscribeOrchestrationV2Shell({
                afterSequence: first!.sequence,
                requestCompletionMarker: true,
              });
        return stream;
      }).pipe(
        Effect.provideService(Statement.CurrentTransformer, gateReplayRead),
        provideServiceOverride(ThreadManagement.ThreadManagementService, {
          ensureLegacyTranscript: () => Effect.void,
          getThreadSnapshot: () => Effect.die("snapshot"),
          listActiveShellIndex: () => Effect.die("snapshot"),
          readShellSnapshot: () => Effect.die("snapshot"),
          listActiveSubagentThreadIds: () => Effect.succeed([]),
        }),
        provideServiceOverride(ProjectStore.ProjectStoreV2, {
          listShells: () => Effect.succeed([]),
        }),
        (effect) =>
          PubSub.unbounded<ProjectEnrichment.ProjectEnrichmentChange>().pipe(
            Effect.flatMap((changes) =>
              effect.pipe(
                provideServiceOverride(ProjectEnrichment.ProjectEnrichmentService, {
                  subscribeChanges: PubSub.subscribe(changes),
                }),
              ),
            ),
          ),
        Effect.exit,
        Effect.forkChild,
      );
      const fiber = yield* subscription;
      yield* Deferred.await(readStarted);
      // A pass publishes its boundary, then deletes the rows it covers.
      yield* sql`
        INSERT INTO orchestration_v2_projection_metadata (
          projection_name, schema_version, last_sequence, updated_at
        ) VALUES (${OrchestrationEventStore.EVENT_LOG_PRUNED_THROUGH}, 2, ${second!.sequence}, ${now})
      `;
      yield* sql`DELETE FROM orchestration_events WHERE sequence = ${second!.sequence}`;
      yield* Deferred.succeed(releaseRead, undefined);
      const exit = yield* Fiber.join(fiber);
      assert.deepEqual(Exit.isFailure(exit) ? Cause.squash(exit.cause) : exit, "snapshot");
    }).pipe(Effect.scoped, Effect.provide(ReplayTestLayer)),
);

// A cursor at the high-water missed nothing, even below the boundary; resuming must not resend
// a snapshot. The shell cases are a client that just loaded the HTTP snapshot of a pruned
// database: it gets the marker, and the project identities only when it does not name them.
it.effect.each([
  { scope: "thread", knowsIdentities: false, isRepository: true, kinds: [] },
  {
    scope: "shell",
    knowsIdentities: false,
    isRepository: true,
    kinds: ["snapshot", "synchronized"],
  },
  { scope: "shell", knowsIdentities: true, isRepository: true, kinds: ["synchronized"] },
  // The client keeps a cached identity over an absent one, so "resolved to none" still goes out.
  {
    scope: "shell",
    knowsIdentities: true,
    isRepository: false,
    kinds: ["snapshot", "synchronized"],
  },
] as const)(
  "$scope resume at its own high-water below the pruned boundary skips the snapshot (knows identities: $knowsIdentities, repository: $isRepository)",
  ({ scope, knowsIdentities, isRepository, kinds }) =>
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      const now = "2026-10-13T00:00:00.000Z";
      const threadId = ThreadId.make("thread:idle");
      const [last] = yield* sql<{ sequence: number }>`
        INSERT INTO orchestration_events (
          event_id, aggregate_kind, stream_id, stream_version, event_type,
          occurred_at, actor_kind, payload_json, metadata_json, application_event_version
        ) VALUES (
          'idle:0', 'thread', ${threadId}, 0, 'provider-session.detached',
          ${now}, 'server', ${JSON.stringify({ providerSessionId: "session:idle", detachedAt: now })},
          '{}', 2
        ) RETURNING sequence
      `;
      yield* sql`
        INSERT INTO orchestration_v2_projection_metadata (
          projection_name, schema_version, last_sequence, updated_at
        ) VALUES (${OrchestrationEventStore.EVENT_LOG_PRUNED_THROUGH}, 2, ${last!.sequence + 10}, ${now})
      `;
      const identity = isRepository
        ? ({
            canonicalKey: "github.com/t3/idle",
            locator: {
              source: "git-remote",
              remoteName: "origin",
              remoteUrl: "git@github.com:t3/idle",
            },
          } as const)
        : null;
      const project = makeTestProjectShell({
        id: ProjectId.make("project:idle"),
        title: "Idle",
        workspaceRoot: "/tmp/idle",
        createdAt: now,
        updatedAt: now,
      });
      const subscription = Effect.gen(function* () {
        if (scope === "thread") {
          return yield* subscribeOrchestrationV2Thread({
            threadId,
            afterSequence: last!.sequence,
          }).pipe(Effect.as([]));
        }
        const events = yield* OrchestrationEventStore.OrchestrationEventStore;
        const stream = yield* subscribeOrchestrationV2Shell({
          afterSequence: last!.sequence,
          requestCompletionMarker: true,
          ...(knowsIdentities
            ? {
                knownProjectIdentities: projectIdentitiesDigest([
                  { ...project, repositoryIdentity: identity },
                ]),
              }
            : {}),
        }).pipe(
          Effect.provideService(OrchestrationEventStore.OrchestrationEventStore, {
            ...events,
            readApplicationEvents: () => Stream.die("A cursor at the head has no events to replay"),
          }),
        );
        return yield* stream.pipe(
          Stream.takeUntil((item) => item.kind === "synchronized"),
          Stream.map((item) => item.kind),
          Stream.runCollect,
        );
      });
      const exit = yield* subscription.pipe(
        provideServiceOverride(ThreadManagement.ThreadManagementService, {
          ensureLegacyTranscript: () => Effect.void,
          getThreadSnapshot: () => Effect.die("snapshot"),
          listActiveShellIndex: () => Effect.die("snapshot"),
          readShellSnapshot: () => Effect.die("snapshot"),
          listActiveSubagentThreadIds: () => Effect.succeed([]),
          streamStoredEventsFrom: () => Stream.empty,
        }),
        provideServiceOverride(ProjectStore.ProjectStoreV2, {
          listShells: () => Effect.succeed([project]),
        }),
        (effect) =>
          PubSub.unbounded<ProjectEnrichment.ProjectEnrichmentChange>().pipe(
            Effect.flatMap((changes) =>
              effect.pipe(
                provideServiceOverride(ProjectEnrichment.ProjectEnrichmentService, {
                  subscribeChanges: PubSub.subscribe(changes),
                  getAvailable: () =>
                    Effect.succeed({
                      repositoryIdentity: identity,
                      faviconPath: null,
                      repositoryIdentityResolved: true,
                    }),
                }),
              ),
            ),
          ),
        Effect.exit,
      );
      // A snapshot load dies with "snapshot", so success means the resume replayed nothing.
      assert.deepEqual(
        Exit.isFailure(exit) ? Cause.squash(exit.cause) : Array.from(exit.value),
        kinds,
      );
    }).pipe(Effect.scoped, Effect.provide(ReplayTestLayer)),
);

const decodeWireThreadFamily = Schema.decodeUnknownEffect(
  Schema.toCodecJson(OrchestrationV2ThreadFamily),
);

const seedOmittableShellThread = Effect.fn("test.seedOmittableShellThread")(function* (input: {
  readonly id: ThreadId;
  readonly projectId: ProjectId;
  readonly instanceId: ProviderInstanceId;
  readonly parentThreadId?: ThreadId | null;
  readonly rootThreadId?: ThreadId;
  readonly worktreePath?: string | null;
  readonly archived?: boolean;
  readonly deleted?: boolean;
}) {
  const sink = yield* EventSink.EventSinkV2;
  const now = DateTime.makeUnsafe("2026-10-23T00:00:00.000Z");
  const parentThreadId = input.parentThreadId ?? null;
  const baseThread = makeTestAppThread({
    id: input.id,
    projectId: input.projectId,
    title: `Thread ${input.id}`,
    providerInstanceId: input.instanceId,
    modelSelection: { instanceId: input.instanceId, model: "gpt-5.4" },
    runtimeMode: "full-access",
    worktreePath: input.worktreePath ?? null,
    lineage: {
      parentThreadId,
      relationshipToParent: parentThreadId === null ? null : "subagent",
      rootThreadId: input.rootThreadId ?? input.id,
    },
    createdAt: now,
    updatedAt: now,
  });
  const events: Array<OrchestrationV2DomainEvent> = [
    {
      id: EventId.make(`${input.id}:created`),
      type: "thread.created",
      threadId: input.id,
      occurredAt: now,
      payload: baseThread,
    },
  ];
  if (input.archived === true) {
    events.push({
      id: EventId.make(`${input.id}:archived`),
      type: "thread.archived",
      threadId: input.id,
      occurredAt: now,
      payload: { ...baseThread, archivedAt: now },
    });
  }
  if (input.deleted === true) {
    events.push({
      id: EventId.make(`${input.id}:deleted`),
      type: "thread.deleted",
      threadId: input.id,
      occurredAt: now,
      payload: { ...baseThread, deletedAt: now },
    });
  }
  yield* sink.write({ events });
});

// Serves getThreadFamily through RpcServer JSON wire serialization against real SQLite stores.
const makeOmittableShellWireCaller = Effect.fn("test.makeOmittableShellWireCaller")(function* () {
  const scopes = [AuthOrchestrationReadScope];
  const responses = yield* Queue.unbounded<RpcMessage.FromServerEncoded>();
  const receive = yield* Deferred.make<Parameters<RpcServer.Protocol["Service"]["run"]>[0]>();
  const protocol = yield* RpcServer.Protocol.make((write) =>
    Effect.gen(function* () {
      yield* Deferred.succeed(receive, write);
      const serialization = yield* RpcSerialization.RpcSerialization;
      return {
        disconnects: yield* Queue.unbounded<number>(),
        send: (_clientId, response) => Queue.offer(responses, response),
        end: () => Effect.void,
        clientIds: Effect.succeed(new Set([0])),
        initialMessage: Effect.succeedNone,
        supportsAck: true,
        supportsTransferables: false,
        supportsSpanPropagation: false,
        supportsNotifications: true,
        codecFor: serialization.codecFor,
      };
    }),
  ).pipe(Effect.provide(RpcSerialization.layerJson));

  yield* RpcServer.make(Ws.OrchestrationReadWsRpcGroup, WS_RPC_SERVER_OPTIONS).pipe(
    Effect.provide(
      Layer.mergeAll(
        Ws.layerOrchestrationReadWsRpc.pipe(
          Layer.provide(layerTestPrincipal("thread-family-test", scopes)),
        ),
        layerTestRpcAuthorization(scopes),
        RpcInstrumentation.makeRpcInstrumentationLayer({
          userAgent: undefined,
          surface: undefined,
        }),
      ),
    ),
    Effect.provideService(RpcServer.Protocol, protocol),
    Effect.forkScoped,
  );

  const write = yield* Deferred.await(receive);
  let nextRequestId = 1;
  return Effect.fn("test.callOmittableShellWire")(function* (
    tag: typeof ORCHESTRATION_V2_WS_METHODS.getThreadFamily,
    payload: unknown,
  ) {
    const id = String(nextRequestId++);
    yield* write(0, { _tag: "Request", id, tag, payload, headers: [] });
    const response = yield* Queue.take(responses);
    assert.strictEqual(response._tag, "Exit");
    if (response._tag !== "Exit") throw new Error(`Unexpected RPC response: ${response._tag}`);
    assert.strictEqual(response.exit._tag, "Success");
    if (response.exit._tag !== "Success") {
      throw new Error(`RPC ${tag} failed: ${JSON.stringify(response.exit)}`);
    }
    return response.exit.value;
  });
});

it.effect(
  "getThreadFamily with compactShell and compactIds encodes active family threads compactly and excludes archived ones",
  () =>
    Effect.gen(function* () {
      const projectId = ProjectId.make("project:family-compact");
      const instanceId = ProviderInstanceId.make("codex-family-instance");
      const rootId = ThreadId.make("thread:family-root");
      const activeChildId = ThreadId.make("thread:family-active-child");
      const archivedChildId = ThreadId.make("thread:family-archived-child");
      const unrelatedId = ThreadId.make("thread:unrelated-root");

      yield* seedOmittableShellThread({ id: rootId, projectId, instanceId });
      yield* seedOmittableShellThread({
        id: activeChildId,
        projectId,
        instanceId,
        parentThreadId: rootId,
        rootThreadId: rootId,
      });
      yield* seedOmittableShellThread({
        id: archivedChildId,
        projectId,
        instanceId,
        parentThreadId: rootId,
        rootThreadId: rootId,
        archived: true,
      });
      yield* seedOmittableShellThread({ id: unrelatedId, projectId, instanceId });

      const call = yield* makeOmittableShellWireCaller();
      const plainWire = (yield* call(ORCHESTRATION_V2_WS_METHODS.getThreadFamily, {
        threadId: rootId,
      })) as Record<string, unknown>;
      const compactWire = (yield* call(ORCHESTRATION_V2_WS_METHODS.getThreadFamily, {
        threadId: activeChildId,
        compactShell: true,
        compactIds: true,
      })) as Record<string, unknown>;

      assert.isUndefined(plainWire.compactShell);
      assert.isUndefined(plainWire.ids);
      assert.strictEqual(compactWire.compactShell, true);
      assert.isTrue(Array.isArray(compactWire.ids));
      const ids = compactWire.ids as ReadonlyArray<string>;
      assert.isTrue(ids.includes(projectId));
      assert.isTrue(ids.includes(rootId));
      assert.isTrue(ids.includes(instanceId));
      assert.isTrue(ids.includes("gpt-5.4"));
      const compactRows = compactWire.threads as ReadonlyArray<Record<string, unknown>>;
      assert.strictEqual(compactRows.length, 2);
      for (const row of compactRows) {
        assert.isFalse("runtimeMode" in row);
        assert.isFalse("interactionMode" in row);
        assert.isFalse("providerInstanceId" in row);
        assert.isFalse("archivedAt" in row);
        assert.strictEqual(typeof row.projectId, "number");
      }
      assert.isBelow(JSON.stringify(compactWire).length, JSON.stringify(plainWire).length);

      const plainDecoded = yield* decodeWireThreadFamily(plainWire);
      const compactDecoded = yield* decodeWireThreadFamily(compactWire);
      assert.deepEqual(compactDecoded, plainDecoded);
      assert.deepEqual(
        compactDecoded.threads.map((thread) => thread.id).toSorted(),
        [activeChildId, rootId].toSorted(),
      );
    }).pipe(Effect.provide(Layer.fresh(ReplayTestLayer)), Effect.scoped),
);

const serverConfigEventJsonCodec = Schema.toCodecJson(ServerConfigStreamEvent);

const encodeServerConfigEventJson = Schema.encodeSync(serverConfigEventJsonCodec);

const decodeServerConfigEventJson = Schema.decodeUnknownSync(serverConfigEventJsonCodec);

const serverSettingsUpdateResultJsonCodec = Schema.toCodecJson(ServerSettingsUpdateResult);

const encodeServerSettingsUpdateResultJson = Schema.encodeSync(serverSettingsUpdateResultJsonCodec);

const decodeServerSettingsUpdateResultJson = Schema.decodeUnknownSync(
  serverSettingsUpdateResultJsonCodec,
);

const compactConfigRpcs = pickWsRpcs([
  WS_METHODS.subscribeServerConfig,
  WS_METHODS.serverUpdateSettings,
  WS_METHODS.serverUpsertKeybinding,
]);

type CompactConfigRpcError = Rpc.ErrorExit<RpcGroup.Rpcs<typeof compactConfigRpcs>>;

type CompactConfigRpcSuccess = Rpc.SuccessExit<RpcGroup.Rpcs<typeof compactConfigRpcs>>;

const takeSettingsUpdateReply = (
  unaryReplies: Queue.Queue<readonly [string, CompactConfigRpcSuccess], CompactConfigRpcError>,
) =>
  Queue.take(unaryReplies).pipe(
    Effect.flatMap(([, value]) =>
      value === undefined || "keybindings" in value
        ? Effect.die("Expected serverUpdateSettings reply")
        : Effect.succeed(value),
    ),
  );

const takeKeybindingReply = (
  unaryReplies: Queue.Queue<readonly [string, CompactConfigRpcSuccess], CompactConfigRpcError>,
) =>
  Queue.take(unaryReplies).pipe(
    Effect.flatMap(([, value]) =>
      value !== undefined && "keybindings" in value
        ? Effect.succeed(value)
        : Effect.die("Expected keybinding mutation reply"),
    ),
  );

const makeCompactConfigResponseHandler =
  (
    streamQueues: ReadonlyMap<
      RpcMessage.RequestId,
      Queue.Queue<ServerConfigStreamEvent, CompactConfigRpcError>
    >,
    unaryReplies: Queue.Queue<readonly [string, CompactConfigRpcSuccess], CompactConfigRpcError>,
  ) =>
  (
    response: RpcMessage.FromServer<RpcGroup.Rpcs<typeof compactConfigRpcs>>,
  ): Effect.Effect<void> => {
    if (response._tag === "Chunk") {
      const target = streamQueues.get(response.requestId);
      return target
        ? Effect.forEach(
            response.values,
            (event) => Queue.offer(target, event as ServerConfigStreamEvent),
            { discard: true },
          )
        : Effect.void;
    }
    if (response._tag === "Exit") {
      const streamTarget = streamQueues.get(response.requestId);
      if (streamTarget) {
        return response.exit._tag === "Failure"
          ? Queue.failCause(streamTarget, response.exit.cause).pipe(Effect.asVoid)
          : Queue.failCause(
              streamTarget,
              Cause.die(`Subscription ${String(response.requestId)} ended unexpectedly`),
            ).pipe(Effect.asVoid);
      }
      return response.exit._tag === "Success"
        ? Queue.offer(unaryReplies, [String(response.requestId), response.exit.value]).pipe(
            Effect.asVoid,
          )
        : Queue.failCause(unaryReplies, response.exit.cause).pipe(Effect.asVoid);
    }
    if (response._tag === "Defect") {
      const cause = Cause.die(response.defect);
      return Effect.forEach(streamQueues.values(), (queue) => Queue.failCause(queue, cause), {
        discard: true,
      }).pipe(Effect.andThen(Queue.failCause(unaryReplies, cause)), Effect.asVoid);
    }
    return Effect.void;
  };

it.effect(
  "compact ServerConfig cuts bootstrap and settings-edit RX bytes while keeping exact parity with legacy clients",
  () =>
    Effect.gen(function* () {
      const keybindings = yield* Keybindings.Keybindings;
      yield* keybindings.syncDefaultKeybindingsOnStartup;

      const claudeOptions: ReadonlyArray<ProviderOptionDescriptor> = [
        {
          id: "effort",
          label: "Effort",
          type: "select",
          currentValue: "high",
          description: "Controls reasoning depth and response latency.",
          options: [
            { id: "low", label: "Low" },
            { id: "medium", label: "Medium" },
            { id: "high", label: "High", isDefault: true },
            { id: "max", label: "Max" },
          ],
        },
        {
          id: "fastMode",
          label: "Fast mode",
          type: "boolean",
          currentValue: false,
          description: "Use lower-latency routing when available.",
        },
        {
          id: "contextWindow",
          label: "Context window",
          type: "select",
          currentValue: "200k",
          options: [
            { id: "200k", label: "200K", isDefault: true },
            { id: "1m", label: "1M" },
          ],
        },
      ];
      const codexOptions: ReadonlyArray<ProviderOptionDescriptor> = [
        {
          id: "reasoningEffort",
          label: "Reasoning effort",
          type: "select",
          currentValue: "medium",
          description: "Controls Codex reasoning token budget.",
          options: [
            { id: "low", label: "Low" },
            { id: "medium", label: "Medium", isDefault: true },
            { id: "high", label: "High" },
            { id: "xhigh", label: "Extra high" },
          ],
        },
        {
          id: "serviceTier",
          label: "Service tier",
          type: "select",
          currentValue: "default",
          options: [
            { id: "default", label: "Default", isDefault: true },
            { id: "fast", label: "Fast" },
          ],
        },
      ];
      const antigravityOptions: ReadonlyArray<ProviderOptionDescriptor> = [
        {
          id: "thought_level",
          label: "Thinking level",
          type: "select",
          currentValue: "medium",
          description: "Controls thinking budget for Antigravity models.",
          options: [
            { id: "minimal", label: "Minimal" },
            { id: "low", label: "Low" },
            { id: "medium", label: "Medium", isDefault: true },
            { id: "high", label: "High" },
          ],
        },
      ];

      const makeProvider = (
        instanceId: string,
        driver: string,
        count: number,
        optionDescriptors: ReadonlyArray<ProviderOptionDescriptor>,
        checkedAt = "2026-11-01T00:00:00.000Z",
      ): ServerProvider => ({
        instanceId: ProviderInstanceId.make(instanceId),
        driver: ProviderDriverKind.make(driver),
        enabled: true,
        installed: true,
        version: "1.0.0",
        status: "ready",
        auth: { status: "authenticated" },
        checkedAt,
        models: Array.from({ length: count }, (_, index) => ({
          slug: `${driver}-model-${index}`,
          name: `${driver} Model ${index}`,
          isCustom: false,
          capabilities: { optionDescriptors },
        })),
        slashCommands: [],
        skills: [],
      });

      const initialProviders: ReadonlyArray<ServerProvider> = [
        makeProvider("claudeAgent", "claudeAgent", 10, claudeOptions),
        makeProvider("codex", "codex", 8, codexOptions),
        makeProvider("antigravity", "antigravity", 8, antigravityOptions),
      ];
      let currentProviders = initialProviders;
      const providerChanges = yield* PubSub.unbounded<ReadonlyArray<ServerProvider>>();
      const providerSubscribed = yield* Queue.unbounded<void>();
      const providerPulled = yield* Queue.unbounded<void>();
      const legacyEvents = yield* Queue.unbounded<ServerConfigStreamEvent, CompactConfigRpcError>();
      const compactEvents = yield* Queue.unbounded<
        ServerConfigStreamEvent,
        CompactConfigRpcError
      >();
      const unaryReplies = yield* Queue.unbounded<
        readonly [string, CompactConfigRpcSuccess],
        CompactConfigRpcError
      >();
      const legacyRequestId = RpcMessage.RequestId("legacy-config");
      const compactRequestId = RpcMessage.RequestId("compact-config");
      const streamQueues = new Map([
        [legacyRequestId, legacyEvents],
        [compactRequestId, compactEvents],
      ]);
      const scopes = [AuthOrchestrationReadScope, AuthSettingsWriteScope];
      const services = Layer.mergeAll(
        layerServerConfigRpcServices("compact-config-test"),
        overrideService(ProviderRegistry.ProviderRegistry, {
          getProviders: Effect.sync(() => currentProviders),
          streamChanges: Stream.unwrap(
            PubSub.subscribe(providerChanges).pipe(
              Effect.tap(() => Queue.offer(providerSubscribed, undefined)),
              Effect.map((subscription) =>
                Stream.fromSubscription(subscription).pipe(
                  Stream.tap(() => Queue.offer(providerPulled, undefined)),
                ),
              ),
            ),
          ),
        }),
      );
      const server = yield* RpcServer.makeNoSerialization(compactConfigRpcs, {
        ...WS_RPC_SERVER_OPTIONS,
        onFromServer: makeCompactConfigResponseHandler(streamQueues, unaryReplies),
      }).pipe(
        Effect.provide(
          makeServerConfigRpcLayer("compact-test", scopes).pipe(
            Layer.provide(services),
            Layer.merge(layerTestRpcAuthorization(scopes)),
          ),
        ),
      );

      yield* server.write(0, {
        _tag: "Request",
        id: legacyRequestId,
        tag: WS_METHODS.subscribeServerConfig,
        payload: {},
        headers: Headers.empty,
      });
      yield* server.write(0, {
        _tag: "Request",
        id: compactRequestId,
        tag: WS_METHODS.subscribeServerConfig,
        payload: {
          keybindingsOverridesOnly: true,
          keybindingsDefaultsDigest: KEYBINDINGS_DEFAULTS_DIGEST,
          modelCapabilityProfiles: true,
          sparseSettings: true,
          settingsDefaultsDigest: SERVER_SETTINGS_DEFAULTS_DIGEST,
          providerStatusDeltas: true,
        },
        headers: Headers.empty,
      });

      const legacyBootstrap = yield* Queue.take(legacyEvents);
      const compactBootstrap = yield* Queue.take(compactEvents);
      assert.equal(legacyBootstrap.type, "snapshot");
      assert.equal(compactBootstrap.type, "compactSnapshot");
      if (legacyBootstrap.type !== "snapshot" || compactBootstrap.type !== "compactSnapshot") {
        return yield* Effect.die("Missing initial bootstrap snapshots");
      }

      const legacyBootstrapWire = JSON.stringify(encodeServerConfigEventJson(legacyBootstrap));
      const compactBootstrapWire = JSON.stringify(encodeServerConfigEventJson(compactBootstrap));
      const decodedCompactBootstrap = decodeServerConfigEventJson(JSON.parse(compactBootstrapWire));
      assert.equal(decodedCompactBootstrap.type, "compactSnapshot");
      if (decodedCompactBootstrap.type !== "compactSnapshot") {
        return yield* Effect.die("Expected compactSnapshot after wire round-trip");
      }
      assert.deepEqual(decodedCompactBootstrap.config.keybindings, []);
      assert.equal(decodedCompactBootstrap.config.keybindingsOverridesOnly, true);
      assert.equal(
        Object.keys(decodedCompactBootstrap.config.modelCapabilityProfiles ?? {}).length,
        3,
      );
      assert.isDefined(decodedCompactBootstrap.config.sparseSettings);
      assert.equal(decodedCompactBootstrap.config.sparseSettings?.idleCompaction, "onReturn");
      assert.isAtMost(Object.keys(decodedCompactBootstrap.config.sparseSettings ?? {}).length, 3);

      const expandedBootstrap = {
        ...expandCompactServerConfig(decodedCompactBootstrap.config),
        keybindings: mergeWithDefaultKeybindings(decodedCompactBootstrap.config.keybindings),
      };
      const { serverTime: _expandedServerTime, ...expandedWithoutTime } = expandedBootstrap;
      const { serverTime: _legacyServerTime, ...legacyWithoutTime } = legacyBootstrap.config;
      assert.deepEqual(expandedWithoutTime, legacyWithoutTime);
      assert.isAtMost(
        Buffer.byteLength(compactBootstrapWire),
        Buffer.byteLength(legacyBootstrapWire) * 0.3,
      );

      yield* server.write(0, { _tag: "Ack", requestId: legacyRequestId });
      yield* server.write(0, { _tag: "Ack", requestId: compactRequestId });

      yield* server.write(0, {
        _tag: "Request",
        id: RpcMessage.RequestId("update-legacy"),
        tag: WS_METHODS.serverUpdateSettings,
        payload: { patch: { defaultAutoPull: true } },
        headers: Headers.empty,
      });
      const legacyReplyValue = yield* takeSettingsUpdateReply(unaryReplies);
      const legacySettingsEvent = yield* Queue.take(legacyEvents);
      const compactSettingsEvent = yield* Queue.take(compactEvents);
      yield* server.write(0, { _tag: "Ack", requestId: legacyRequestId });
      yield* server.write(0, { _tag: "Ack", requestId: compactRequestId });

      yield* server.write(0, {
        _tag: "Request",
        id: RpcMessage.RequestId("update-compact"),
        tag: WS_METHODS.serverUpdateSettings,
        payload: {
          patch: { enableProviderUpdateChecks: false },
          sparseResult: true,
          settingsDefaultsDigest: SERVER_SETTINGS_DEFAULTS_DIGEST,
        },
        headers: Headers.empty,
      });
      const compactReplyValue = yield* takeSettingsUpdateReply(unaryReplies);
      const legacySettingsEvent2 = yield* Queue.take(legacyEvents);
      const compactSettingsEvent2 = yield* Queue.take(compactEvents);
      yield* server.write(0, { _tag: "Ack", requestId: legacyRequestId });
      yield* server.write(0, { _tag: "Ack", requestId: compactRequestId });

      assert.equal(legacySettingsEvent.type, "settingsUpdated");
      assert.equal(compactSettingsEvent.type, "settingsPatched");
      assert.equal(legacySettingsEvent2.type, "settingsUpdated");
      assert.equal(compactSettingsEvent2.type, "settingsPatched");
      if (
        legacySettingsEvent.type !== "settingsUpdated" ||
        compactSettingsEvent.type !== "settingsPatched" ||
        legacySettingsEvent2.type !== "settingsUpdated" ||
        compactSettingsEvent2.type !== "settingsPatched"
      ) {
        return yield* Effect.die("Expected settings update events");
      }

      const afterFirstPatch = applyServerSettingsWirePatch(
        expandedBootstrap.settings,
        compactSettingsEvent.payload,
      );
      assert.deepEqual(afterFirstPatch, legacySettingsEvent.payload.settings);
      const afterSecondPatch = applyServerSettingsWirePatch(
        afterFirstPatch,
        compactSettingsEvent2.payload,
      );
      assert.deepEqual(afterSecondPatch, legacySettingsEvent2.payload.settings);

      const legacyFirstReplyWire = JSON.stringify(
        encodeServerSettingsUpdateResultJson(legacyReplyValue),
      );
      assert.isUndefined((JSON.parse(legacyFirstReplyWire) as Record<string, unknown>)._tag);
      assert.deepEqual(
        decodeServerSettingsUpdateResultJson(JSON.parse(legacyFirstReplyWire)),
        legacySettingsEvent.payload.settings,
      );

      // Encode an unmarked full reply for the same second edit so the size ratio isolates compaction.
      const legacyReplyWire = JSON.stringify(
        encodeServerSettingsUpdateResultJson(legacySettingsEvent2.payload.settings),
      );
      assert.isUndefined((JSON.parse(legacyReplyWire) as Record<string, unknown>)._tag);
      const compactReplyWire = JSON.stringify(
        encodeServerSettingsUpdateResultJson(compactReplyValue),
      );
      assert.deepEqual(
        decodeServerSettingsUpdateResultJson(JSON.parse(compactReplyWire)),
        legacySettingsEvent2.payload.settings,
      );

      const legacyEditRxBytes =
        Buffer.byteLength(legacyReplyWire) +
        Buffer.byteLength(JSON.stringify(encodeServerConfigEventJson(legacySettingsEvent2)));
      const compactEditRxBytes =
        Buffer.byteLength(compactReplyWire) +
        Buffer.byteLength(JSON.stringify(encodeServerConfigEventJson(compactSettingsEvent2)));
      assert.isAtMost(compactEditRxBytes, legacyEditRxBytes * 0.25);

      yield* server.write(0, {
        _tag: "Request",
        id: RpcMessage.RequestId("upsert-kb"),
        tag: WS_METHODS.serverUpsertKeybinding,
        payload: {
          key: "mod+d",
          command: "diff.toggle",
          when: "false",
          replace: { key: "mod+d", command: "diff.toggle", when: "!terminalFocus" },
          overridesOnly: true,
          keybindingsDefaultsDigest: KEYBINDINGS_DEFAULTS_DIGEST,
        },
        headers: Headers.empty,
      });
      const upsertReply = yield* takeKeybindingReply(unaryReplies);
      const legacyKbEvent = yield* Queue.take(legacyEvents);
      const compactKbEvent = yield* Queue.take(compactEvents);
      yield* server.write(0, { _tag: "Ack", requestId: legacyRequestId });
      yield* server.write(0, { _tag: "Ack", requestId: compactRequestId });

      assert.equal(legacyKbEvent.type, "keybindingsUpdated");
      assert.equal(compactKbEvent.type, "keybindingsUpdated");
      if (
        legacyKbEvent.type !== "keybindingsUpdated" ||
        compactKbEvent.type !== "keybindingsUpdated"
      ) {
        return yield* Effect.die("Expected keybindingsUpdated");
      }
      assert.equal(compactKbEvent.payload.keybindings.length, 1);
      assert.equal(compactKbEvent.payload.overridesOnly, true);
      assert.deepEqual(upsertReply.keybindings, compactKbEvent.payload.keybindings);
      assert.equal(upsertReply.overridesOnly, true);
      assert.equal(
        mergeWithDefaultKeybindings(compactKbEvent.payload.keybindings).length,
        DEFAULT_RESOLVED_KEYBINDINGS.length,
      );
      assert.deepEqual(
        mergeWithDefaultKeybindings(compactKbEvent.payload.keybindings).filter(
          (rule) => rule.command === "diff.toggle",
        ),
        legacyKbEvent.payload.keybindings.filter((rule) => rule.command === "diff.toggle"),
      );

      yield* Queue.take(providerSubscribed);
      yield* Queue.take(providerSubscribed);
      const updatedProviders: ReadonlyArray<ServerProvider> = [
        makeProvider("claudeAgent", "claudeAgent", 11, claudeOptions, "2026-11-01T00:05:00.000Z"),
        initialProviders[1]!,
        initialProviders[2]!,
      ];
      currentProviders = updatedProviders;
      yield* PubSub.publish(providerChanges, updatedProviders);
      yield* Queue.take(providerPulled);
      yield* Queue.take(providerPulled);
      yield* TestClock.adjust("1 second");

      const legacyProviderEvent = yield* Queue.take(legacyEvents);
      const compactProviderEvent = yield* Queue.take(compactEvents);
      assert.equal(legacyProviderEvent.type, "providerStatuses");
      assert.equal(compactProviderEvent.type, "providerStatusDeltas");
      if (
        legacyProviderEvent.type !== "providerStatuses" ||
        compactProviderEvent.type !== "providerStatusDeltas"
      ) {
        return yield* Effect.die("Expected provider status events");
      }
      assert.isDefined(compactProviderEvent.payload.modelCapabilityProfiles);
      const expandedDeltaProviders = applyServerProviderDeltas(
        expandedBootstrap.providers,
        expandProviderModelCapabilities(
          compactProviderEvent.payload.providers,
          compactProviderEvent.payload.modelCapabilityProfiles,
        ),
      );
      assert.deepEqual(expandedDeltaProviders, legacyProviderEvent.payload.providers);

      yield* server.write(0, { _tag: "Interrupt", requestId: legacyRequestId, interruptors: [] });
      yield* server.write(0, { _tag: "Interrupt", requestId: compactRequestId, interruptors: [] });
    }).pipe(Effect.provide(Layer.fresh(layerConfigSources)), Effect.scoped),
);

it.effect(
  "falls back to full settings and keybindings when defaults digests are missing or mismatched",
  () =>
    Effect.gen(function* () {
      const keybindings = yield* Keybindings.Keybindings;
      yield* keybindings.syncDefaultKeybindingsOnStartup;

      const sharedOptions: ReadonlyArray<ProviderOptionDescriptor> = [
        {
          id: "effort",
          label: "Effort",
          type: "select",
          currentValue: "high",
          options: [
            { id: "low", label: "Low" },
            { id: "high", label: "High", isDefault: true },
          ],
        },
      ];
      const providers: ReadonlyArray<ServerProvider> = [
        {
          instanceId: ProviderInstanceId.make("claudeAgent"),
          driver: ProviderDriverKind.make("claudeAgent"),
          enabled: true,
          installed: true,
          version: "1.0.0",
          status: "ready",
          auth: { status: "authenticated" },
          checkedAt: "2026-11-01T00:00:00.000Z",
          models: [
            {
              slug: "claude-a",
              name: "Claude A",
              isCustom: false,
              capabilities: { optionDescriptors: sharedOptions },
            },
            {
              slug: "claude-b",
              name: "Claude B",
              isCustom: false,
              capabilities: { optionDescriptors: sharedOptions },
            },
          ],
          slashCommands: [],
          skills: [],
        },
      ];

      const missingEvents = yield* Queue.unbounded<
        ServerConfigStreamEvent,
        CompactConfigRpcError
      >();
      const mismatchedEvents = yield* Queue.unbounded<
        ServerConfigStreamEvent,
        CompactConfigRpcError
      >();
      const unaryReplies = yield* Queue.unbounded<
        readonly [string, CompactConfigRpcSuccess],
        CompactConfigRpcError
      >();
      const missingRequestId = RpcMessage.RequestId("missing-digest-config");
      const mismatchedRequestId = RpcMessage.RequestId("mismatched-digest-config");
      const streamQueues = new Map([
        [missingRequestId, missingEvents],
        [mismatchedRequestId, mismatchedEvents],
      ]);
      const scopes = [AuthOrchestrationReadScope, AuthSettingsWriteScope];
      const services = Layer.mergeAll(
        layerServerConfigRpcServices("digest-mismatch-test"),
        overrideService(ProviderRegistry.ProviderRegistry, {
          getProviders: Effect.succeed(providers),
          streamChanges: Stream.never,
        }),
      );
      const server = yield* RpcServer.makeNoSerialization(compactConfigRpcs, {
        ...WS_RPC_SERVER_OPTIONS,
        onFromServer: makeCompactConfigResponseHandler(streamQueues, unaryReplies),
      }).pipe(
        Effect.provide(
          makeServerConfigRpcLayer("digest-mismatch", scopes).pipe(
            Layer.provide(services),
            Layer.merge(layerTestRpcAuthorization(scopes)),
          ),
        ),
      );

      yield* server.write(0, {
        _tag: "Request",
        id: missingRequestId,
        tag: WS_METHODS.subscribeServerConfig,
        payload: {
          keybindingsOverridesOnly: true,
          sparseSettings: true,
        },
        headers: Headers.empty,
      });
      yield* server.write(0, {
        _tag: "Request",
        id: mismatchedRequestId,
        tag: WS_METHODS.subscribeServerConfig,
        payload: {
          keybindingsOverridesOnly: true,
          keybindingsDefaultsDigest: "0000000000000000",
          modelCapabilityProfiles: true,
          sparseSettings: true,
          settingsDefaultsDigest: "ffffffffffffffff",
        },
        headers: Headers.empty,
      });

      const missingBootstrap = yield* Queue.take(missingEvents);
      const mismatchedBootstrap = yield* Queue.take(mismatchedEvents);
      assert.equal(missingBootstrap.type, "snapshot");
      assert.equal(mismatchedBootstrap.type, "compactSnapshot");
      if (missingBootstrap.type !== "snapshot" || mismatchedBootstrap.type !== "compactSnapshot") {
        return yield* Effect.die("Expected fallback bootstrap events");
      }
      assert.deepEqual(missingBootstrap.config.keybindings, DEFAULT_RESOLVED_KEYBINDINGS);
      assert.deepEqual(mismatchedBootstrap.config.keybindings, DEFAULT_RESOLVED_KEYBINDINGS);
      assert.isUndefined(mismatchedBootstrap.config.keybindingsOverridesOnly);
      assert.isUndefined(mismatchedBootstrap.config.sparseSettings);
      assert.deepEqual(mismatchedBootstrap.config.settings, missingBootstrap.config.settings);
      assert.isDefined(mismatchedBootstrap.config.modelCapabilityProfiles);

      yield* server.write(0, { _tag: "Ack", requestId: missingRequestId });
      yield* server.write(0, { _tag: "Ack", requestId: mismatchedRequestId });

      yield* server.write(0, {
        _tag: "Request",
        id: RpcMessage.RequestId("update-missing-digest"),
        tag: WS_METHODS.serverUpdateSettings,
        payload: { patch: { defaultAutoPull: true }, sparseResult: true },
        headers: Headers.empty,
      });
      const missingUpdateReply = yield* takeSettingsUpdateReply(unaryReplies);
      const missingSettingsEvent = yield* Queue.take(missingEvents);
      const mismatchedSettingsEvent = yield* Queue.take(mismatchedEvents);
      yield* server.write(0, { _tag: "Ack", requestId: missingRequestId });
      yield* server.write(0, { _tag: "Ack", requestId: mismatchedRequestId });

      yield* server.write(0, {
        _tag: "Request",
        id: RpcMessage.RequestId("update-mismatched-digest"),
        tag: WS_METHODS.serverUpdateSettings,
        payload: {
          patch: { enableProviderUpdateChecks: false },
          sparseResult: true,
          settingsDefaultsDigest: "ffffffffffffffff",
        },
        headers: Headers.empty,
      });
      const mismatchedUpdateReply = yield* takeSettingsUpdateReply(unaryReplies);
      const missingSettingsEvent2 = yield* Queue.take(missingEvents);
      const mismatchedSettingsEvent2 = yield* Queue.take(mismatchedEvents);
      yield* server.write(0, { _tag: "Ack", requestId: missingRequestId });
      yield* server.write(0, { _tag: "Ack", requestId: mismatchedRequestId });

      assert.equal(missingSettingsEvent.type, "settingsUpdated");
      assert.equal(mismatchedSettingsEvent.type, "settingsUpdated");
      assert.equal(missingSettingsEvent2.type, "settingsUpdated");
      assert.equal(mismatchedSettingsEvent2.type, "settingsUpdated");

      const missingReplyWire = JSON.parse(
        JSON.stringify(encodeServerSettingsUpdateResultJson(missingUpdateReply)),
      ) as Record<string, unknown>;
      const mismatchedReplyWire = JSON.parse(
        JSON.stringify(encodeServerSettingsUpdateResultJson(mismatchedUpdateReply)),
      ) as Record<string, unknown>;
      assert.isUndefined(missingReplyWire._tag);
      assert.isUndefined(mismatchedReplyWire._tag);
      assert.equal(missingReplyWire.defaultAutoPull, true);
      assert.equal(mismatchedReplyWire.enableProviderUpdateChecks, false);

      yield* server.write(0, {
        _tag: "Request",
        id: RpcMessage.RequestId("upsert-mismatched-digest"),
        tag: WS_METHODS.serverUpsertKeybinding,
        payload: {
          key: "mod+alt+y",
          command: "terminal.toggle",
          replace: { key: "mod+j", command: "terminal.toggle" },
          overridesOnly: true,
          keybindingsDefaultsDigest: "0000000000000000",
        },
        headers: Headers.empty,
      });
      const upsertResult = yield* takeKeybindingReply(unaryReplies);
      const missingKbEvent = yield* Queue.take(missingEvents);
      const mismatchedKbEvent = yield* Queue.take(mismatchedEvents);
      yield* server.write(0, { _tag: "Ack", requestId: missingRequestId });
      yield* server.write(0, { _tag: "Ack", requestId: mismatchedRequestId });

      assert.equal(missingKbEvent.type, "keybindingsUpdated");
      assert.equal(mismatchedKbEvent.type, "keybindingsUpdated");
      if (
        missingKbEvent.type !== "keybindingsUpdated" ||
        mismatchedKbEvent.type !== "keybindingsUpdated"
      ) {
        return yield* Effect.die("Expected full keybindingsUpdated events");
      }
      assert.isUndefined(missingKbEvent.payload.overridesOnly);
      assert.isUndefined(mismatchedKbEvent.payload.overridesOnly);
      assert.equal(missingKbEvent.payload.keybindings.length, DEFAULT_RESOLVED_KEYBINDINGS.length);
      assert.equal(
        mismatchedKbEvent.payload.keybindings.length,
        DEFAULT_RESOLVED_KEYBINDINGS.length,
      );
      assert.isUndefined(upsertResult.overridesOnly);
      assert.equal(upsertResult.keybindings.length, DEFAULT_RESOLVED_KEYBINDINGS.length);

      yield* server.write(0, { _tag: "Interrupt", requestId: missingRequestId, interruptors: [] });
      yield* server.write(0, {
        _tag: "Interrupt",
        requestId: mismatchedRequestId,
        interruptors: [],
      });
    }).pipe(Effect.provide(Layer.fresh(layerConfigSources)), Effect.scoped),
);

const targetedProjectionRpcs = pickWsRpcs([ORCHESTRATION_V2_WS_METHODS.getThreadProjection]);

it.effect(
  "getThreadProjection serves targeted slices without materializing full snapshots and keeps full legacy reads working",
  () =>
    Effect.gen(function* () {
      const now = DateTime.makeUnsafe("2026-11-05T00:00:00.000Z");
      const threadId = ThreadId.make("thread-targeted-projection");
      const projectId = ProjectId.make("project-targeted-projection");
      const providerInstanceId = ProviderInstanceId.make("claudeAgent");
      const thread = makeTestAppThread({
        id: threadId,
        projectId,
        title: "Targeted",
        providerInstanceId,
        modelSelection: { instanceId: providerInstanceId, model: "claude-sonnet-4-5" },
        runtimeMode: "full-access",
        createdAt: now,
        updatedAt: now,
      });
      const session: OrchestrationV2ProviderSession = {
        id: ProviderSessionId.make("session-targeted"),
        driver: ProviderDriverKind.make("claudeAgent"),
        providerInstanceId,
        status: "ready",
        cwd: "/workspace/targeted",
        model: "claude-sonnet-4-5",
        capabilities: {
          sessions: {
            supportsMultipleProviderThreadsPerSession: false,
            supportsModelSwitchInSession: false,
            supportsProviderSwitchingViaHandoff: false,
            supportsRuntimeModeSwitchInSession: false,
            pendingRequestsSurviveRestart: false,
          },
          threads: {
            canCreateEmptyThread: false,
            canReadThreadSnapshot: false,
            canRollbackThread: false,
            canForkThread: false,
            canForkFromTurn: false,
            canForkFromSubagentThread: false,
            exposesNativeThreadId: false,
          },
          turns: {
            exposesNativeTurnId: false,
            emitsTurnStarted: false,
            emitsTurnCompleted: false,
            supportsInterrupt: false,
            supportsActiveSteering: false,
            supportsSteeringByInterruptRestart: false,
            supportsQueuedMessages: false,
            terminalStatusQuality: "none",
          },
          streaming: {
            streamsAssistantText: false,
            streamsReasoning: false,
            streamsToolOutput: false,
            streamsPlanText: false,
            emitsMessageCompleted: false,
          },
          tools: {
            exposesToolItemIds: false,
            emitsToolStarted: false,
            emitsToolCompleted: false,
            emitsToolOutput: false,
            supportsMcpTools: false,
            supportsDynamicToolCallbacks: false,
          },
          approvals: {
            supportsCommandApproval: false,
            supportsFileReadApproval: false,
            supportsFileChangeApproval: false,
            supportsApplyPatchApproval: false,
            approvalsHaveNativeRequestIds: false,
            approvalCallbacksAreLiveOnly: false,
            approvalsCanOriginateFromSubagents: false,
          },
          planning: {
            emitsPlanUpdated: false,
            emitsTodoList: false,
            emitsProposedPlan: false,
            supportsStructuredQuestions: false,
            planDeltasHaveItemIds: false,
          },
          subagents: {
            supportsSubagents: false,
            exposesSubagentThreadIds: false,
            emitsSubagentLifecycle: false,
            canWaitForSubagents: false,
            canCloseSubagents: false,
            canForkSubagentThread: false,
          },
          context: {
            acceptsSystemContext: false,
            acceptsDeveloperContext: false,
            acceptsSyntheticUserContext: false,
            canGenerateSummaries: false,
            canConsumeHandoffSummaries: false,
            supportsDeltaHandoff: false,
            supportsFullThreadHandoff: false,
            maxRecommendedHandoffChars: null,
          },
          checkpointing: {
            appCanCheckpointFilesystem: false,
            supportsNestedCheckpointScopes: false,
            providerCanRollbackConversation: false,
            providerRollbackReturnsSnapshot: false,
            providerCanReadConversationSnapshot: false,
          },
          identity: {
            nativeThreadIds: "none",
            nativeTurnIds: "none",
            nativeItemIds: "none",
            nativeRequestIds: "none",
          },
          runtimePolicy: { enforcement: "client-boundary" },
        },
        extensionStatuses: [],
        createdAt: now,
        updatedAt: now,
        lastError: null,
      };
      const subagentA: OrchestrationV2Subagent = {
        id: NodeId.make("subagent-a"),
        threadId,
        runId: RunId.make("run-1"),
        parentNodeId: NodeId.make("node-root"),
        origin: "provider_native",
        createdBy: "agent",
        driver: ProviderDriverKind.make("claudeAgent"),
        providerInstanceId,
        providerThreadId: null,
        childThreadId: null,
        nativeTaskRef: null,
        prompt: "First",
        title: null,
        model: null,
        result: null,
        status: "running",
        startedAt: now,
        completedAt: null,
        updatedAt: now,
      };
      const subagentB: OrchestrationV2Subagent = {
        ...subagentA,
        id: NodeId.make("subagent-b"),
        prompt: "Second",
      };
      const scope: OrchestrationV2CheckpointScope = {
        id: CheckpointScopeId.make("scope-root"),
        threadId,
        runId: null,
        nodeId: NodeId.make("node-root"),
        parentScopeId: null,
        providerThreadId: null,
        kind: "root_run",
        ordinalWithinParent: 0,
        advancesAppRunCount: true,
        cwd: "/workspace/targeted",
        createdAt: now,
      };
      const checkpoint: OrchestrationV2Checkpoint = {
        id: CheckpointId.make("checkpoint-1"),
        threadId,
        scopeId: scope.id,
        runId: RunId.make("run-1"),
        nodeId: NodeId.make("node-root"),
        parentCheckpointId: null,
        ordinalWithinScope: 1,
        appRunOrdinal: 1,
        ref: CheckpointRef.make("refs/t3/1"),
        status: "ready",
        files: [{ path: "src/index.ts", kind: "modified", additions: 10, deletions: 2 }],
        capturedAt: now,
      };
      const messageId = MessageId.make("msg-1");
      const userTurnItem = {
        createdBy: "user",
        creationSource: "web",
        id: TurnItemId.make("item-msg-1"),
        threadId,
        runId: null,
        nodeId: null,
        providerThreadId: null,
        providerTurnId: null,
        nativeItemRef: null,
        parentItemId: null,
        ordinal: 1,
        status: "completed",
        title: null,
        startedAt: now,
        completedAt: now,
        updatedAt: now,
        type: "user_message",
        messageId,
        inputIntent: "turn_start",
        text: "Heavy history message",
        attachments: [],
      } as const;
      const checkpointTurnItem = {
        createdBy: "system",
        creationSource: "server",
        id: TurnItemId.make("item-checkpoint-1"),
        threadId,
        runId: null,
        nodeId: NodeId.make("node-root"),
        providerThreadId: null,
        providerTurnId: null,
        nativeItemRef: null,
        parentItemId: null,
        ordinal: 2,
        status: "completed",
        title: null,
        startedAt: now,
        completedAt: now,
        updatedAt: now,
        type: "checkpoint",
        checkpointId: checkpoint.id,
        scopeId: scope.id,
        files: checkpoint.files,
      } as const;
      const fullProjection: OrchestrationV2ThreadProjection = {
        thread,
        runs: [],
        attempts: [],
        nodes: [],
        subagents: [subagentA, subagentB],
        providerSessions: [session],
        providerThreads: [],
        providerTurns: [],
        runtimeRequests: [],
        messages: [
          {
            createdBy: "user",
            creationSource: "web",
            id: messageId,
            threadId,
            runId: null,
            nodeId: null,
            role: "user",
            text: "Heavy history message",
            attachments: [],
            streaming: false,
            createdAt: now,
            updatedAt: now,
          },
        ],
        plans: [],
        turnItems: [userTurnItem, checkpointTurnItem],
        checkpointScopes: [scope],
        checkpoints: [checkpoint],
        contextHandoffs: [],
        contextTransfers: [],
        visibleTurnItems: [
          {
            position: 0,
            visibility: "local",
            sourceThreadId: threadId,
            sourceItemId: userTurnItem.id,
            item: userTurnItem,
          },
          {
            position: 1,
            visibility: "local",
            sourceThreadId: threadId,
            sourceItemId: checkpointTurnItem.id,
            item: checkpointTurnItem,
          },
        ],
        updatedAt: now,
      };
      const recordCalls: Array<{
        readonly fields: ReadonlyArray<string>;
        readonly filter: unknown;
      }> = [];
      let snapshotWindowCalls = 0;
      const deletedThreadId = ThreadId.make("thread-targeted-deleted");

      const services = overrideService(ThreadManagement.ThreadManagementService, {
        getThreadRecords: (requestedThreadId, fields, filter) =>
          Effect.sync(() => {
            recordCalls.push({ fields, filter });
            return requestedThreadId === deletedThreadId
              ? {
                  ...fullProjection,
                  thread: { ...thread, id: deletedThreadId, deletedAt: now },
                }
              : fullProjection;
          }),
        getThreadSnapshotWindow: () =>
          Effect.sync(() => {
            snapshotWindowCalls += 1;
            return {
              schemaVersion: 1,
              snapshotSequence: 1,
              projection: fullProjection,
              historyCursor: null,
              hasMoreHistory: false,
              latestLocalTurnOrdinal: null,
            };
          }),
      });
      const client = yield* RpcTest.makeClient(targetedProjectionRpcs).pipe(
        Effect.provide(
          Ws.layerOrchestrationReadWsRpc.pipe(
            Layer.provide(services),
            Layer.provide(
              layerTestPrincipal("targeted-projection-test", [AuthOrchestrationReadScope]),
            ),
            Layer.merge(layerTestRpcAuthorization([AuthOrchestrationReadScope])),
          ),
        ),
      );

      const sessionsOnly = yield* client[ORCHESTRATION_V2_WS_METHODS.getThreadProjection]({
        threadId,
        fields: ["providerSessions"],
      });
      assert.deepEqual(
        sessionsOnly.providerSessions.map((entry) => entry.id),
        [session.id],
      );
      assert.deepEqual(sessionsOnly.messages, []);
      assert.deepEqual(sessionsOnly.checkpoints, []);

      const singleSubagent = yield* client[ORCHESTRATION_V2_WS_METHODS.getThreadProjection]({
        threadId,
        fields: ["subagents"],
        subagentId: subagentB.id,
      });
      assert.deepEqual(
        singleSubagent.subagents.map((entry) => entry.id),
        [subagentB.id],
      );
      assert.deepEqual(singleSubagent.providerSessions, []);

      const expectedFilesTotal = { count: 1, additions: 10, deletions: 2 };
      const checkpointsLight = yield* client[ORCHESTRATION_V2_WS_METHODS.getThreadProjection]({
        threadId,
        fields: ["checkpoints", "checkpointScopes"],
        omitCheckpointFiles: true,
      });
      assert.deepEqual(
        checkpointsLight.checkpoints.map((entry) => [entry.id, entry.files, entry.filesTotal]),
        [[checkpoint.id, [], expectedFilesTotal]],
      );
      assert.deepEqual(
        checkpointsLight.checkpointScopes.map((entry) => entry.id),
        [scope.id],
      );
      assert.equal(snapshotWindowCalls, 0);
      assert.deepEqual(recordCalls, [
        { fields: ["providerSessions"], filter: undefined },
        { fields: ["subagents"], filter: { subagentIds: [subagentB.id] } },
        { fields: ["checkpoints", "checkpointScopes"], filter: undefined },
      ]);

      const deletedError = yield* client[ORCHESTRATION_V2_WS_METHODS.getThreadProjection]({
        threadId: deletedThreadId,
        fields: [],
      }).pipe(Effect.flip);
      assert.strictEqual(deletedError._tag, "OrchestrationV2GetThreadProjectionError");

      const transcriptSlice = yield* client[ORCHESTRATION_V2_WS_METHODS.getThreadProjection]({
        threadId,
        fields: ["runs", "providerThreads", "turnItems"],
        omitCheckpointFiles: true,
      });
      assert.equal(snapshotWindowCalls, 1);
      assert.deepEqual(transcriptSlice.messages, []);
      assert.deepEqual(transcriptSlice.checkpoints, []);
      assert.deepEqual(transcriptSlice.providerSessions, []);
      const slicedCheckpointItem = transcriptSlice.turnItems.find(
        (item) => item.type === "checkpoint",
      );
      assert.deepEqual(slicedCheckpointItem?.files, []);
      assert.deepEqual(slicedCheckpointItem?.filesTotal, expectedFilesTotal);
      assert.strictEqual(slicedCheckpointItem?.filesOmitted, true);

      const legacyFull = yield* client[ORCHESTRATION_V2_WS_METHODS.getThreadProjection]({
        threadId,
      });
      assert.equal(snapshotWindowCalls, 2);
      assert.equal(legacyFull.messages.length, 1);
      const legacyFullCheckpointItem = legacyFull.turnItems.find(
        (item) => item.type === "checkpoint",
      );
      const legacyFullVisibleCheckpointItem = legacyFull.visibleTurnItems.find(
        (row) => row.item.type === "checkpoint",
      )?.item;
      assert.deepEqual(
        [
          legacyFull.checkpoints[0]?.files.length,
          legacyFullCheckpointItem?.files.length,
          legacyFullVisibleCheckpointItem?.type === "checkpoint"
            ? legacyFullVisibleCheckpointItem.files.length
            : -1,
        ],
        [1, 1, 1],
      );

      const legacyWithoutCheckpointFiles = yield* client[
        ORCHESTRATION_V2_WS_METHODS.getThreadProjection
      ]({
        threadId,
        omitCheckpointFiles: true,
      });
      assert.equal(snapshotWindowCalls, 3);
      assert.equal(legacyWithoutCheckpointFiles.messages.length, 1);
      const omittedTurnCheckpointItem = legacyWithoutCheckpointFiles.turnItems.find(
        (item) => item.type === "checkpoint",
      );
      const omittedVisibleCheckpointItem = legacyWithoutCheckpointFiles.visibleTurnItems.find(
        (row) => row.item.type === "checkpoint",
      )?.item;
      assert.deepEqual(
        [
          legacyWithoutCheckpointFiles.checkpoints[0]?.files.length,
          omittedTurnCheckpointItem?.files.length,
          omittedVisibleCheckpointItem?.type === "checkpoint"
            ? omittedVisibleCheckpointItem.files.length
            : -1,
        ],
        [0, 0, 0],
      );
      assert.deepEqual(legacyWithoutCheckpointFiles.checkpoints[0]?.filesTotal, expectedFilesTotal);
      assert.deepEqual(omittedTurnCheckpointItem?.filesTotal, expectedFilesTotal);
      assert.strictEqual(omittedTurnCheckpointItem?.filesOmitted, true);
      assert.strictEqual(omittedVisibleCheckpointItem?.type, "checkpoint");
      if (omittedVisibleCheckpointItem?.type === "checkpoint") {
        assert.deepEqual(omittedVisibleCheckpointItem.filesTotal, expectedFilesTotal);
        assert.strictEqual(omittedVisibleCheckpointItem.filesOmitted, true);
      }
    }).pipe(Effect.provide(Layer.fresh(ReplayTestLayer)), Effect.scoped),
);

// Hub tests: they run the whole production RPC layer over mocks.
// Build the production RPC layer; unrelated capabilities fail if this test calls them.
const layerUnusedConfigRpcServices = Layer.mergeAll(
  FetchHttpClient.layer,
  Layer.mock(SourceControlBuiltInDrivers.SourceControlDrivers)({ kinds: [], loaded: () => [] }),
  Layer.mock(DocumentText.DocumentText)({}),
  Layer.mock(ServerSecretStore.ServerSecretStore)({}),
  Layer.mock(SecretCheck.SecretCheck)({}),
  Layer.mock(WorkspacePaths.WorkspacePaths)({}),
  Layer.mock(TraceDiagnostics.TraceDiagnostics)({}),
  Layer.mock(TriageService.TriageService)({}),
  Layer.mock(TextGenerators.TextGenerators)({}),
  Layer.mock(ProjectFaviconResolver.ProjectFaviconResolver)({}),
  Layer.mock(ProjectEnrichment.ProjectEnrichmentService)({}),
  Layer.mock(AcpRegistryRuntimeCoordinator.AcpRegistryRuntimeCoordinator)({}),
  Layer.mock(AcpRegistrySupport.AcpRegistryCatalog)({}),
  Layer.mock(AcpRegistrySessions.AcpRegistrySessions)({}),
  Layer.mock(AgentSessionImporter.AgentSessionImporter)({}),
  Layer.mock(AgentSessionScanner.AgentSessionScanner)({}),
  Layer.mock(AntigravityInstallation.AntigravityInstallation)({
    managedDirectory: "/unused",
    supported: false,
  }),
  Layer.mock(BackgroundPolicy.BackgroundPolicy)({}),
  Layer.mock(CheckpointDiffQuery.CheckpointDiffQuery)({}),
  Layer.mock(NativeChildWorkQuery.NativeChildWorkQuery)({}),
  Layer.mock(CommandOutputHub.CommandOutputHub)({}),
  ThreadViewers.layer,
  Layer.mock(CodexInstallation.CodexInstallation)({ managedDirectory: "/unused" }),
  Layer.mock(DeviceService.DeviceService)({}),
  Layer.mock(EnvironmentTheme.EnvironmentThemeService)({}),
  Layer.mock(GitWorkflowService.GitWorkflowService)({}),
  Layer.mock(HostResources.HostResources)({}),
  Layer.mock(AgentMcpServers.AgentMcpServers)({}),
  Layer.mock(HomeWidgets.HomeWidgetService)({}),
  Layer.mock(McpProviderSessions.McpProviderSessions)({
    startupFailures: Effect.succeed([]),
    startupFailureChanges: Stream.make([]),
  }),
  Layer.mock(CheckpointStore.CheckpointStore)({}),
  EventLoopMonitor.layer,
  Layer.mock(McpAppRequests.McpAppRequests)({}),
  Layer.mock(McpSignIn.McpSignIn)({}),
  Layer.mock(ModelManifest.ModelManifest)({}),
  Layer.mock(OrchestrationEventStore.OrchestrationEventStore)({}),
  Layer.mock(Orchestrator.OrchestratorV2)({}),
  Layer.mock(OtlpEndpointCheck.OtlpEndpointCheck)({}),
  Layer.mock(PairingGrantStore.PairingGrantStore)({}),
  Layer.mock(PortScanner.PortDiscovery)({ trackAgent: () => () => undefined }),
  Layer.mock(PreviewManager.PreviewManager)({}),
  Layer.mock(ProcessDiagnostics.ProcessDiagnostics)({}),
  Layer.mock(ProcessResourceMonitor.ProcessResourceMonitor)({}),
  Layer.mock(ProjectCloneTracker.ProjectCloneTracker)({}),
  Layer.mock(ProjectService.ProjectService)({}),
  Layer.mock(ProjectSetupScriptRunner.ProjectSetupScriptRunner)({}),
  Layer.mock(ProjectStore.ProjectStoreV2)({}),
  Layer.mock(ProviderAuthService.ProviderAuthService)({}),
  Layer.mock(ProviderInstallation.ProviderInstallation)({}),
  Layer.mock(ProviderInstanceRegistry.ProviderInstanceRegistry)({}),
  Layer.mock(ProviderLatestVersions.ProviderLatestVersions)({}),
  Layer.mock(ProviderMaintenanceRunner.ProviderMaintenanceRunner)({}),
  Layer.mock(ProviderSessionManager.ProviderSessionManagerV2)({}),
  Layer.mock(PullRequestReviewGuideService.PullRequestReviewGuideService)({}),
  Layer.mock(PullRequestService.PullRequestService)({ pollsChecks: () => false }),
  Layer.mock(IssueService.IssueService)({}),
  Layer.mock(ThreadIssueService.ThreadIssueService)({}),
  Layer.mock(IssueTrackerConnections.IssueTrackerConnections)({}),
  Layer.mock(PullRequestSyncReactor.PullRequestSyncReactor)({}),
  Layer.mock(RepositoryIdentityResolver.RepositoryIdentityResolver)({}),
  Layer.mock(ResourceTelemetry.ResourceTelemetry)({}),
  Layer.mock(ReviewService.ReviewService)({}),
  Layer.mock(ScheduledTasks.ScheduledTaskService)({}),
  Layer.succeed(Workflows.Workflows, Workflows.disabled),
  Layer.mock(WorkflowRuntime.WorkflowDefinitions)({}),
  Layer.mock(SecretRequests.SecretRequests)({}),
  Layer.mock(Vaults.Vaults)({}),
  Layer.mock(SecretProviderScopes.SecretProviderScopes)({}),
  Layer.mock(SpaceTools.SpaceTools)({}),
  Layer.mock(McpRegistry.McpRegistry)({}),
  Layer.mock(Grants.Grants)({}),
  Layer.mock(EffectiveVaults.EffectiveVaults)({}),
  Layer.mock(FeedbackStore.FeedbackStore)({}),
  Layer.mock(SecretResolver.SecretResolver)({}),
  Layer.mock(GuestShareService.GuestShareService)({}),
  Layer.mock(ServerLifecycleEvents.ServerLifecycleEvents)({}),
  Layer.mock(ServerRuntimeStartup.ServerRuntimeStartup)({}),
  Layer.mock(SpaceDirectory.SpaceDirectory)({}),
  Layer.mock(SessionStore.SessionStore)({
    cookieName: "config-test",
    legacyCookieName: undefined,
    previewOrigin: undefined,
  }),
  Layer.mock(SourceControlDiscovery.SourceControlDiscovery)({}),
  Layer.mock(SourceControlRepositoryService.SourceControlRepositoryService)({}),
  Layer.mock(SourceControlSignIn.SourceControlSignIn)({}),
  Layer.mock(AiGateway.AiGateway)({ authDir: "" }),
  Layer.mock(AiAccounts.AiAccounts)({ ownerSubscriptionLimits: Effect.succeed(null) }),
  Layer.mock(AiUsage.AiUsage)({}),
  Layer.mock(AiGatewayKeys.AiGatewayKeys)({}),
  Layer.mock(AccessKeys.AccessKeys)({}),
  Layer.mock(MakitaAccount.MakitaAccount)({}),
  Layer.mock(MakitaPermissions.MakitaPermissions)({}),
  Layer.mock(MakitaConfigs.MakitaConfigs)({}),
  Layer.mock(MakitaRepoAdd.MakitaRepoAdd)({}),
  Layer.mock(MakitaActivity.MakitaActivity)({}),
  Layer.mock(GitHubIdentities.GitHubIdentities)({}),
  Layer.mock(StorageCleanup.StorageCleanup)({}),
  Layer.mock(DatabaseStorage.DatabaseStorage)({}),
  Layer.mock(TerminalManager.TerminalManager)({}),
  Layer.mock(ThreadLaunchService.ThreadLaunchService)({}),
  Layer.mock(ThreadManagement.ThreadManagementService)({}),
  Layer.mock(ThreadSearch.ThreadSearch)({}),
  Layer.mock(UsageService.UsageService)({}),
  Layer.mock(VcsProvisioningService.VcsProvisioningService)({}),
  Layer.mock(VcsStatusBroadcaster.VcsStatusBroadcaster)({}),
  Layer.mock(WorkspaceEntries.WorkspaceEntries)({}),
  Layer.mock(WorkspaceFolders.WorkspaceFolders)({}),
  Layer.mock(TaskFolders.TaskFolders)({}),
  Layer.mock(LayoutCommandApprovalWrites.LayoutCommandApprovalWrites)({}),
  Layer.mock(WorkspaceFileSystem.WorkspaceFileSystem)({
    getMetadata: (input) => Effect.succeed({ entries: input.paths.map(() => ({ kind: "file" })) }),
  }),
  Layer.mock(WorktreeSetupTracker.WorktreeSetupTracker)({}),
  FeatureFlags.layerTest(),
);

const layerHubConfigSources = Layer.mergeAll(
  Keybindings.layer,
  AssetSigner.layer.pipe(Layer.provide(ServerSecretStore.layer)),
  WorkspacePreviewRevisions.layer,
  ServerSettings.layer.pipe(
    Layer.provide(Layer.merge(ServerSecretStore.layer, ManagedPolicy.layerTest())),
  ),
).pipe(
  Layer.provideMerge(Layer.fresh(SqlitePersistence.layerMemory)),
  Layer.provideMerge(
    Layer.fresh(
      ServerConfigModule.layerTest(process.cwd(), { prefix: "t3-config-subscription-test-" }),
    ),
  ),
  Layer.provideMerge(Layer.mergeAll(NodeServices.layer, NodeCrypto.layer)),
);

// Tests not about Spaces read as the Owner.
const layerOwnerConfigSources = Layer.merge(layerHubConfigSources, layerSeesEverything);

it.effect(
  "worktree requests run a project's layout commands only for a session that may run commands",
  () =>
    Effect.gen(function* () {
      const browser = yield* ServerBrowser.ServerBrowser;
      const requested = Effect.fnUntraced(function* (scopes: ReadonlyArray<AuthEnvironmentScope>) {
        const seen: TaskFolders.ProjectCommandsNow[] = [];
        const exits = yield* Queue.unbounded<string>();
        const services = Layer.mergeAll(
          layerUnusedConfigRpcServices,
          Layer.mock(TaskFolders.TaskFolders)({
            createForProjectFolder: (_input, options) =>
              Effect.sync(() => seen.push(options.projectCommands)).pipe(
                Effect.as({ worktree: { path: "/repo-worktrees/feature", refName: "feature" } }),
              ),
            removeWorktree: (input) =>
              Effect.sync(() => {
                seen.push(input.projectCommands);
              }),
          }),
          Layer.mock(VcsStatusBroadcaster.VcsStatusBroadcaster)({
            refreshStatus: () => Effect.die("unused"),
          }),
          Layer.mock(ExternalLauncher.ExternalLauncher)({}),
          Layer.mock(ProviderRegistry.ProviderRegistry)({}),
          Layer.mock(UsageLimitSources.UsageLimitSources)({}),
          Layer.mock(RemoteOpenTargets.RemoteOpenTargets)({}),
          Layer.mock(DirectEndpoints.DirectEndpoints)({}),
          Layer.mock(ManagedProjectFolders.ManagedProjectFolders)({ namedProjectsRoot: "/unused" }),
          Layer.mock(ThreadWorkspaceService.ThreadWorkspaceService)({}),
          Layer.mock(ServerEnvironment.ServerEnvironment)({}),
          Layer.mock(EnvironmentAuth.EnvironmentAuth)({}),
        );
        const server = yield* RpcServer.makeNoSerialization(WsRpcGroup, {
          ...WS_RPC_SERVER_OPTIONS,
          onFromServer: (response) =>
            response._tag === "Exit" ? Queue.offer(exits, response.exit._tag) : Effect.void,
        }).pipe(
          Effect.provide(
            Layer.merge(
              layerWsRpc(browser, () => Effect.void, { secretReferences: true }),
              RpcAuthorization.layer,
            ).pipe(
              Layer.provide(services),
              Layer.provide(
                CurrentPrincipal.layer({
                  sessionId: AuthSessionId.make("worktree-test"),
                  subject: "worktree-test",
                  method: "browser-session-cookie",
                  scopes: [...scopes],
                }),
              ),
            ),
          ),
        );
        yield* server.write(0, {
          _tag: "Request",
          id: RpcMessage.RequestId("create"),
          tag: WS_METHODS.vcsCreateWorktree,
          payload: { cwd: "/repo", refName: "main", newRefName: "feature", path: null },
          headers: Headers.empty,
        });
        assert.equal(yield* Queue.take(exits), "Success");
        yield* server.write(0, {
          _tag: "Request",
          id: RpcMessage.RequestId("remove"),
          tag: WS_METHODS.vcsRemoveWorktree,
          payload: { cwd: "/repo", path: "/repo-worktrees/feature" },
          headers: Headers.empty,
        });
        assert.equal(yield* Queue.take(exits), "Success");
        return seen;
      }, Effect.scoped);

      assert.deepEqual(yield* requested([AuthSourceControlWriteScope]), [
        "request-not-permitted",
        "request-not-permitted",
      ]);
      assert.deepEqual(
        yield* requested([AuthSourceControlWriteScope, AuthOrchestrationOperateScope]),
        ["permitted", "permitted"],
      );
      assert.deepEqual(yield* requested([AuthSourceControlWriteScope, AuthTerminalOperateScope]), [
        "permitted",
        "permitted",
      ]);
    }).pipe(
      Effect.provide(
        Layer.mergeAll(
          Layer.fresh(layerOwnerConfigSources),
          Layer.mock(PreviewAutomationBroker.PreviewAutomationBroker)({}),
          Layer.mock(ServerBrowser.ServerBrowser)({}),
        ),
      ),
    ),
);

it.effect(
  "a project's layout command is approved only from a session that may use the terminal",
  () =>
    Effect.gen(function* () {
      const browser = yield* ServerBrowser.ServerBrowser;
      const projectId = ProjectId.make("project:layout");
      const approval = { kind: "create", command: "make worktree" } as const;
      const requested = Effect.fnUntraced(function* (scopes: ReadonlyArray<AuthEnvironmentScope>) {
        const recorded: unknown[] = [];
        const exits = yield* Queue.unbounded<string>();
        const services = Layer.mergeAll(
          layerUnusedConfigRpcServices,
          Layer.mock(TaskFolders.TaskFolders)({
            layoutCommands: () => Effect.succeed({ commands: [{ ...approval, approved: true }] }),
          }),
          Layer.mock(LayoutCommandApprovalWrites.LayoutCommandApprovalWrites)({
            set: (input) => Effect.sync(() => void recorded.push(input)),
          }),
          Layer.mock(VcsStatusBroadcaster.VcsStatusBroadcaster)({}),
          Layer.mock(ExternalLauncher.ExternalLauncher)({}),
          Layer.mock(ProviderRegistry.ProviderRegistry)({}),
          Layer.mock(UsageLimitSources.UsageLimitSources)({}),
          Layer.mock(RemoteOpenTargets.RemoteOpenTargets)({}),
          Layer.mock(DirectEndpoints.DirectEndpoints)({}),
          Layer.mock(ManagedProjectFolders.ManagedProjectFolders)({ namedProjectsRoot: "/unused" }),
          Layer.mock(ThreadWorkspaceService.ThreadWorkspaceService)({}),
          Layer.mock(ServerEnvironment.ServerEnvironment)({}),
          Layer.mock(EnvironmentAuth.EnvironmentAuth)({}),
        );
        const server = yield* RpcServer.makeNoSerialization(WsRpcGroup, {
          ...WS_RPC_SERVER_OPTIONS,
          onFromServer: (response) =>
            response._tag === "Exit" ? Queue.offer(exits, response.exit._tag) : Effect.void,
        }).pipe(
          Effect.provide(
            Layer.merge(
              layerWsRpc(browser, () => Effect.void, { secretReferences: true }),
              RpcAuthorization.layer,
            ).pipe(
              Layer.provide(services),
              Layer.provide(
                CurrentPrincipal.layer({
                  sessionId: AuthSessionId.make("layout-test"),
                  subject: "layout-test",
                  method: "browser-session-cookie",
                  scopes: [...scopes],
                }),
              ),
            ),
          ),
        );
        yield* server.write(0, {
          _tag: "Request",
          id: RpcMessage.RequestId("approve"),
          tag: WS_METHODS.workspaceApproveLayoutCommands,
          payload: { projectId, approvals: [approval] },
          headers: Headers.empty,
        });
        return { exit: yield* Queue.take(exits), recorded };
      }, Effect.scoped);

      // Everything the broadest agent session holds, and every other scope short of the terminal.
      assert.deepEqual(yield* requested(mcpClientScopes("full-access")), {
        exit: "Failure",
        recorded: [],
      });
      assert.deepEqual(
        yield* requested(
          AuthEnvironmentScope.literals.filter((scope) => scope !== AuthTerminalOperateScope),
        ),
        { exit: "Failure", recorded: [] },
      );
      assert.deepEqual(yield* requested([AuthTerminalOperateScope]), {
        exit: "Success",
        recorded: [{ projectId, ...approval }],
      });
    }).pipe(
      Effect.provide(
        Layer.mergeAll(
          Layer.fresh(layerOwnerConfigSources),
          Layer.mock(PreviewAutomationBroker.PreviewAutomationBroker)({}),
          Layer.mock(ServerBrowser.ServerBrowser)({}),
        ),
      ),
    ),
);

it.effect("sends a new Thread on as the session's User, whatever owner the client names", () =>
  Effect.gen(function* () {
    const dispatched: Array<OrchestrationV2Command> = [];
    const exits = yield* Queue.unbounded<Exit.Exit<unknown, unknown>>();
    const rpcServices = Layer.mergeAll(
      layerUnusedConfigRpcServices,
      Layer.mock(ExternalLauncher.ExternalLauncher)({}),
      Layer.mock(ProviderRegistry.ProviderRegistry)({}),
      Layer.mock(UsageLimitSources.UsageLimitSources)({}),
      Layer.mock(RemoteOpenTargets.RemoteOpenTargets)({}),
      Layer.mock(DirectEndpoints.DirectEndpoints)({}),
      Layer.mock(ManagedProjectFolders.ManagedProjectFolders)({
        namedProjectsRoot: process.cwd(),
      }),
      Layer.mock(ThreadWorkspaceService.ThreadWorkspaceService)({}),
      Layer.mock(ServerEnvironment.ServerEnvironment)({}),
      Layer.mock(EnvironmentAuth.EnvironmentAuth)({}),
      Layer.mock(ServerRuntimeStartup.ServerRuntimeStartup)({
        enqueueCommand: (effect) => effect,
      }),
      Layer.mock(ThreadManagement.ThreadManagementService)({
        dispatch: (command) =>
          Effect.sync(() => {
            dispatched.push(command as OrchestrationV2Command);
            return { sequence: dispatched.length, storedEvents: [] } as never;
          }),
      }),
    );
    const dispatchRpc = WsRpcGroup.requests.get(ORCHESTRATION_V2_WS_METHODS.dispatchCommand)!;
    const server = yield* RpcServer.makeNoSerialization(RpcGroup.make(dispatchRpc), {
      ...WS_RPC_SERVER_OPTIONS,
      onFromServer: (response) =>
        response._tag === "Exit" ? Queue.offer(exits, response.exit) : Effect.void,
    }).pipe(
      Effect.provide(
        layerWsRpc(yield* ServerBrowser.ServerBrowser, () => Effect.void, {
          secretReferences: true,
        }).pipe(
          Layer.provideMerge(RpcAuthorization.layer),
          Layer.provide(rpcServices),
          Layer.provide(
            CurrentPrincipal.layer({
              sessionId: AuthSessionId.make("member-session"),
              subject: "user-sign-in",
              userId: UserId.make("member-1"),
              method: "browser-session-cookie",
              scopes: [AuthOrchestrationOperateScope],
            }),
          ),
        ),
      ),
    );
    const createThread = Effect.fn(function* (id: string, extra: Record<string, unknown>) {
      yield* server.write(0, {
        _tag: "Request",
        id: RpcMessage.RequestId(id),
        tag: ORCHESTRATION_V2_WS_METHODS.dispatchCommand,
        payload: {
          type: "thread.create",
          createdBy: "user",
          creationSource: "web",
          commandId: CommandId.make(`command:${id}`),
          threadId: ThreadId.make(`thread:${id}`),
          projectId: ProjectId.make("project:scratch"),
          title: "Hello",
          modelSelection: { instanceId: ProviderInstanceId.make("codex"), model: "gpt-5-codex" },
          runtimeMode: "full-access",
          interactionMode: "default",
          branch: null,
          worktreePath: null,
          ...extra,
        },
        headers: Headers.empty,
      });
      return yield* Queue.take(exits);
    });

    const accepted = yield* createThread("acme", { spaceId: "org-acme", ownerUserId: "owner" });
    assert.isTrue(Exit.isSuccess(accepted));
    const created = dispatched[0];
    assert.equal(created?.type, "thread.create");
    if (created?.type !== "thread.create") return;
    assert.deepEqual([created.spaceId, created.ownerUserId], ["org-acme", "member-1"]);
  }).pipe(
    Effect.provide(
      Layer.mergeAll(
        Layer.fresh(layerOwnerConfigSources),
        Layer.mock(PreviewAutomationBroker.PreviewAutomationBroker)({}),
        Layer.mock(ServerBrowser.ServerBrowser)({}),
      ),
    ),
    Effect.scoped,
  ),
);

describe("Space visibility", () => {
  const PASSWORD = "correct horse battery";
  const read = [
    ORCHESTRATION_V2_WS_METHODS.subscribeShell,
    ORCHESTRATION_V2_WS_METHODS.getThreadProjection,
    ORCHESTRATION_V2_WS_METHODS.getWorktreeThreadIds,
    ORCHESTRATION_V2_WS_METHODS.dispatchCommand,
    WS_METHODS.pullRequestsList,
    WS_METHODS.secretsStorePasted,
    WS_METHODS.toolsList,
    WS_METHODS.toolsAgentMcpServers,
    WS_METHODS.threadsMoveWorkspace,
    WS_METHODS.homeWidgetsSubscribe,
    WS_METHODS.mcpGatewayServers,
    WS_METHODS.issuesList,
    WS_METHODS.issuesLinkedThreads,
    WS_METHODS.issueTrackersList,
    WS_METHODS.scheduledTasksSubscribe,
    WS_METHODS.subscribeTerminalMetadata,
    WS_METHODS.terminalWrite,
    WS_METHODS.terminalOpen,
    WS_METHODS.projectsReadFile,
    WS_METHODS.projectsWriteFile,
    WS_METHODS.filesystemBrowse,
    WS_METHODS.vcsListRefs,
    WS_METHODS.filesystemGetMetadata,
    WS_METHODS.mcpAppsCallTool,
    WS_METHODS.mcpAppsUpdateModelContext,
    WS_METHODS.secretsAnswerRequest,
    ORCHESTRATION_V2_WS_METHODS.forceStopThread,
    WS_METHODS.serverGetProcessDiagnostics,
    WS_METHODS.serverSignalProcess,
    WS_METHODS.serverGetTraceDiagnostics,
    WS_METHODS.serverUpdateSettings,
    WS_METHODS.serverUpsertKeybinding,
    WS_METHODS.providerAuthStart,
    WS_METHODS.deviceConfigure,
    WS_METHODS.deviceAction,
    WS_METHODS.deviceList,
    WS_METHODS.deviceDetail,
    WS_METHODS.agentSessionsScan,
    WS_METHODS.sourceControlCloneRepository,
    WS_METHODS.projectCloneStart,
    WS_METHODS.projectCloneCancel,
    WS_METHODS.projectCloneRetry,
    WS_METHODS.subscribeProjectClones,
    WS_METHODS.attachmentsCreateUploadUrl,
    WS_METHODS.attachmentsDelete,
    WS_METHODS.subscribeDiscoveredLocalServers,
    WS_METHODS.previewStopLocalServer,
    WS_METHODS.assetsCreateUrl,
    WS_METHODS.pullRequestsRunAction,
    WS_METHODS.pullRequestsDetail,
  ] as const;
  const group = WsRpcGroup.omit(
    ...[...WsRpcGroup.requests.keys()].filter(
      (
        tag,
      ): tag is Exclude<keyof typeof RpcAuthorization.RPC_REQUIRED_SCOPES, (typeof read)[number]> =>
        !(read as ReadonlyArray<string>).includes(tag),
    ),
  );

  const threadCreated = (input: {
    readonly id: string;
    readonly projectId: string;
    readonly spaceId?: string;
    readonly ownerUserId?: string;
    readonly worktreePath?: string;
  }) => {
    const id = ThreadId.make(input.id);
    const at = DateTime.makeUnsafe("2026-11-01T00:00:00.000Z");
    const providerInstanceId = ProviderInstanceId.make("codex");
    const payload: OrchestrationV2AppThread = {
      createdBy: "user",
      creationSource: "web",
      id,
      projectId: ProjectId.make(input.projectId),
      title: input.id,
      providerInstanceId,
      modelSelection: { instanceId: providerInstanceId, model: "gpt-5" },
      runtimeMode: "full-access",
      interactionMode: "default",
      branch: null,
      worktreePath: input.worktreePath ?? "/wt/shared",
      activeProviderThreadId: null,
      ...(input.spaceId === undefined ? {} : { spaceId: SpaceId.make(input.spaceId) }),
      ...(input.ownerUserId === undefined ? {} : { ownerUserId: UserId.make(input.ownerUserId) }),
      lineage: { parentThreadId: null, relationshipToParent: null, rootThreadId: id },
      forkedFrom: null,
      createdAt: at,
      updatedAt: at,
      archivedAt: null,
      settledOverride: null,
      settledAt: null,
      lastVisitedAt: null,
      deletedAt: null,
    };
    return {
      id: EventId.make(`create-${input.id}`),
      type: "thread.created" as const,
      threadId: id,
      providerInstanceId,
      occurredAt: at,
      payload,
    };
  };

  /** The Owner with Acme (Grace is a Member) and Globex (Linus is a Member), work in each. */
  const hub = Effect.gen(function* () {
    const server = yield* serveAuthHttp;
    const { created } = yield* bootstrapOwner(server, yield* makeAuthenticator());
    const owner = created.cookie ?? "";
    const organization = (name: string) =>
      server
        .request("/api/spaces/organizations", { body: { name }, cookie: owner })
        .pipe(Effect.map((response) => response.body.id as string));
    const acme = yield* organization("Acme");
    const globex = yield* organization("Globex");
    const member = Effect.fn(function* (spaceId: string, loginName: string) {
      const invitation = yield* server.request(`/api/spaces/${spaceId}/invitations`, {
        body: { role: "member" },
        cookie: owner,
      });
      const accepted = yield* server.request("/api/invitations/accept", {
        body: {
          token: invitation.body.token,
          method: "password",
          displayName: loginName,
          loginName,
          password: PASSWORD,
        },
      });
      const [row] = yield* server.sql<{ userId: string }>`
        SELECT user_id AS "userId" FROM users WHERE display_name = ${loginName}
      `;
      return { cookie: accepted.cookie ?? "", userId: UserId.make(row!.userId) };
    });
    const grace = yield* member(acme, "grace");
    const linus = yield* member(globex, "linus");
    const project = (id: string, spaceId: string) =>
      server.request("/api/projects/mutate", {
        cookie: owner,
        body: {
          type: "project.create",
          commandId: `create-${id}`,
          projectId: id,
          title: id,
          workspaceRoot: `/work/${id}`,
          spaceId,
        },
      });
    assert.equal((yield* project("acme-app", acme)).status, 200);
    assert.equal((yield* project("globex-app", globex)).status, 200);
    // A Project from before Spaces: the Owner's Personal space.
    yield* server.sql`
      INSERT INTO projection_projects (project_id, title, workspace_root, scripts_json, created_at, updated_at)
      VALUES ('legacy-app', 'legacy-app', '/work/legacy', '[]', '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z')
    `;
    yield* server.eventSink.write({
      events: [
        threadCreated({ id: "acme-thread", projectId: "acme-app", spaceId: acme }),
        // Unstamped (like an agent's child): it follows its Project's Space.
        threadCreated({ id: "acme-child", projectId: "acme-app" }),
        threadCreated({ id: "globex-thread", projectId: "globex-app", spaceId: globex }),
        threadCreated({ id: "legacy-thread", projectId: "legacy-app" }),
      ],
    });
    return { server, owner, acme, globex, grace, linus };
  });

  // The production RPC layer and authorization middleware for one connection of this User.
  const connect = Effect.fn(function* (
    server: Effect.Success<typeof serveAuthHttp>,
    userId: UserId | undefined,
    overrides: Layer.Layer<never> = Layer.empty,
    scopes: ReadonlyArray<AuthEnvironmentScope> = [
      AuthOrchestrationReadScope,
      AuthOrchestrationOperateScope,
      AuthTerminalReadScope,
      AuthTerminalOperateScope,
      AuthFilesystemReadScope,
      AuthFilesystemWriteScope,
    ],
  ) {
    const browser = yield* ServerBrowser.ServerBrowser;
    // Built in the test's scope: the orchestration's background fibers outlive the client's setup.
    const services = yield* Layer.build(
      Layer.merge(
        layerWsRpc(browser, () => Effect.void, { secretReferences: true }),
        RpcAuthorization.layer,
      ).pipe(
        Layer.provideMerge(SpaceVisibility.layerCurrentViewer),
        Layer.provideMerge(
          CurrentPrincipal.layer({
            sessionId: AuthSessionId.make(`session-${userId}`),
            subject: "user-sign-in",
            ...(userId === undefined ? {} : { userId }),
            method: "browser-session-cookie",
            scopes,
          }),
        ),
        Layer.provide(
          Layer.mergeAll(
            layerUnusedConfigRpcServices,
            Layer.mock(ExternalLauncher.ExternalLauncher)({}),
            Layer.mock(ProviderRegistry.ProviderRegistry)({}),
            Layer.mock(UsageLimitSources.UsageLimitSources)({}),
            Layer.mock(RemoteOpenTargets.RemoteOpenTargets)({}),
            Layer.mock(DirectEndpoints.DirectEndpoints)({}),
            Layer.mock(ManagedProjectFolders.ManagedProjectFolders)({
              namedProjectsRoot: process.cwd(),
            }),
            Layer.mock(ThreadWorkspaceService.ThreadWorkspaceService)({}),
            Layer.mock(ServerEnvironment.ServerEnvironment)({}),
            Layer.mock(EnvironmentAuth.EnvironmentAuth)({}),
            Layer.mock(ServerRuntimeStartup.ServerRuntimeStartup)({}),
            // The real Spaces, Projects and Thread reads over the hub's database.
            Layer.mock(TaskFolders.TaskFolders)({
              worktreeThreadIds: (worktreePath) =>
                Context.get(server.services, ProjectionStore.ProjectionStoreV2)
                  .getThreadWorktreePaths({ includeArchived: true })
                  .pipe(
                    Effect.orDie,
                    Effect.map((bindings) =>
                      bindings
                        .filter((binding) => binding.worktreePath === worktreePath)
                        .map((binding) => binding.threadId),
                    ),
                  ),
            }),
            // oxlint-disable-next-line effecttsgo/layer-merge-all-with-dependencies -- the mocks need nothing from it
            Layer.succeedContext(server.services),
            overrides,
          ),
        ),
      ),
    );
    return yield* RpcTest.makeClient(group).pipe(Effect.provide(services));
  });

  const shellIds = (snapshot: {
    readonly projects: ReadonlyArray<{ readonly id: string }>;
    readonly threads: ReadonlyArray<{ readonly id: string }>;
  }) => ({
    projects: snapshot.projects.map((project) => project.id).toSorted(),
    threads: snapshot.threads.map((thread) => thread.id).toSorted(),
  });

  // Live: the shell tail batches deltas on a wall-clock window.
  it.live(
    "each User sees only their Spaces' work in snapshots, live deltas, RPCs, HTTP and MCP",
    () =>
      Effect.gen(function* () {
        const { server, owner, globex, grace, linus } = yield* hub;
        const acmeWork = { projects: ["acme-app"], threads: ["acme-child", "acme-thread"] };

        // HTTP: the shell, the project list, and a single Thread.
        const httpShell = (cookie: string) =>
          server
            .request("/api/orchestration/shell", { cookie })
            .pipe(Effect.map((response) => shellIds(response.body as never)));
        assert.deepEqual(yield* httpShell(grace.cookie), acmeWork);
        assert.deepEqual(yield* httpShell(linus.cookie), {
          projects: ["globex-app"],
          threads: ["globex-thread"],
        });
        assert.deepEqual(yield* httpShell(owner), {
          projects: ["acme-app", "globex-app", "legacy-app"],
          threads: ["acme-child", "acme-thread", "globex-thread", "legacy-thread"],
        });
        const projects = yield* server.request("/api/projects", { cookie: grace.cookie });
        assert.deepEqual(
          (projects.body.projects as ReadonlyArray<{ id: string }>).map((project) => project.id),
          ["acme-app"],
        );
        const hidden = yield* server.request("/api/orchestration/threads/globex-thread", {
          cookie: grace.cookie,
        });
        const missing = yield* server.request("/api/orchestration/threads/no-such-thread", {
          cookie: grace.cookie,
        });
        assert.equal(hidden.status, 404);
        const { traceId: _hiddenTrace, ...hiddenBody } = hidden.body;
        const { traceId: _missingTrace, ...missingBody } = missing.body;
        assert.deepEqual([hidden.status, hiddenBody], [missing.status, missingBody]);

        // WebSocket: the shell snapshot, then live deltas.
        const client = yield* connect(server, grace.userId);
        const items = yield* Queue.unbounded<OrchestrationV2ShellStreamItem>();
        yield* client[ORCHESTRATION_V2_WS_METHODS.subscribeShell]({
          requestCompletionMarker: true,
        }).pipe(
          Stream.runForEach((item) => Queue.offer(items, item)),
          Effect.forkScoped,
        );
        const first = yield* Queue.take(items);
        assert.equal(first.kind, "snapshot");
        if (first.kind !== "snapshot") return;
        assert.deepEqual(shellIds(first.snapshot), acmeWork);
        // Enrichment refreshes may follow; they name only visible Projects too.
        for (let item = yield* Queue.take(items); item.kind !== "synchronized";) {
          if (item.kind === "snapshot") {
            for (const project of item.snapshot.projects) assert.equal(project.id, "acme-app");
          }
          item = yield* Queue.take(items);
        }
        // Globex's new Thread comes first in the log; Grace's stream must skip it.
        yield* server.eventSink.write({
          events: [
            threadCreated({ id: "globex-late", projectId: "globex-app", spaceId: globex }),
            threadCreated({ id: "acme-late", projectId: "acme-app" }),
          ],
        });
        const seen: Array<string> = [];
        while (!seen.includes("acme-late")) {
          const item = yield* Queue.take(items);
          if (item.kind === "thread.updated") seen.push(item.thread.id);
          if (item.kind === "thread.removed") seen.push(item.threadId);
          if (item.kind === "project.updated") seen.push(item.project.id);
        }
        assert.deepEqual(seen, ["acme-late"]);

        // A single-resource read of a hidden Thread fails exactly like a missing one.
        const projection = (threadId: string) =>
          client[ORCHESTRATION_V2_WS_METHODS.getThreadProjection]({
            threadId: ThreadId.make(threadId),
          }).pipe(Effect.flip);
        const hiddenRpc = yield* projection("globex-thread");
        assert.equal(hiddenRpc._tag, "SpaceResourceNotFoundError");
        assert.deepEqual(hiddenRpc, yield* projection("no-such-thread"));
        const worktreeThreads = client[ORCHESTRATION_V2_WS_METHODS.getWorktreeThreadIds]({
          worktreePath: "/wt/shared",
        }).pipe(Effect.map(({ threadIds }) => [...threadIds].toSorted()));
        assert.deepEqual(yield* worktreeThreads, ["acme-child", "acme-late", "acme-thread"]);

        // Joining Globex shows its work on the same connection.
        const spaces = Context.get(server.services, SpaceDirectory.SpaceDirectory);
        yield* spaces.addMembership({
          spaceId: SpaceId.make(globex),
          userId: grace.userId,
          role: "member",
        });
        yield* spaces.changed;
        assert.deepEqual(yield* worktreeThreads, [
          "acme-child",
          "acme-late",
          "acme-thread",
          "globex-late",
          "globex-thread",
        ]);

        // MCP: a caller with no User reads as the Owner; one acting as Linus reads as Linus.
        const shells = (yield* Context.get(
          server.services,
          ThreadManagement.ThreadManagementService,
        ).getShellSnapshot()).threads;
        const mcpRead = (scope: { readonly userId?: UserId }) =>
          visibleShells(scope, shells).pipe(
            Effect.map((visible) => visible.map((shell) => shell.id).toSorted()),
            Effect.provide(Layer.succeedContext(server.services)),
          );
        assert.deepEqual(yield* mcpRead({}), [
          "acme-child",
          "acme-late",
          "acme-thread",
          "globex-late",
          "globex-thread",
          "legacy-thread",
        ]);
        assert.deepEqual(yield* mcpRead({ userId: linus.userId }), [
          "globex-late",
          "globex-thread",
        ]);

        // A Pull Request diff in a hidden Project answers like one in a missing Project.
        const diff = (projectId: string) =>
          server.request("/api/pull-requests/diff", {
            cookie: grace.cookie,
            body: { projectId, repository: "acme/app", number: 1 },
          });
        // Grace now sees Globex; the Owner's Personal space stays hidden from her.
        const hiddenDiff = yield* diff("legacy-app");
        const missingDiff = yield* diff("no-such-project");
        assert.equal(hiddenDiff.body._tag, "PullRequestUnavailableError");
        const { traceId: _hiddenDiffTrace, ...hiddenDiffBody } = hiddenDiff.body;
        const { traceId: _missingDiffTrace, ...missingDiffBody } = missingDiff.body;
        assert.deepEqual(
          [hiddenDiff.status, hiddenDiffBody],
          [missingDiff.status, missingDiffBody],
        );

        // An agent that pastes a bare id is pointed at the `mcp:` Thread only if it may see it.
        yield* server.eventSink.write({
          events: [threadCreated({ id: "mcp:hint", projectId: "legacy-app" })],
        });
        const hint = (scope: { readonly userId?: UserId }) =>
          threadNotFound(
            Context.get(server.services, ThreadManagement.ThreadManagementService),
            scope as never,
            ThreadId.make("hint"),
            "Not found.",
          ).pipe(
            Effect.flip,
            Effect.map((failure) => failure.message),
            Effect.provide(Layer.succeedContext(server.services)),
          );
        assert.equal(yield* hint({}), "Not found. Did you mean `mcp:hint`?");
        assert.equal(yield* hint({ userId: grace.userId }), "Not found.");

        // An archived Organization disappears for its Members, not for the Owner.
        yield* server.sql`
          UPDATE spaces SET archived_at = '2026-11-02T00:00:00.000Z' WHERE space_id = ${globex}
        `;
        assert.deepEqual(yield* httpShell(linus.cookie), { projects: [], threads: [] });
        assert.include((yield* httpShell(owner)).projects, "globex-app");
      }).pipe(
        Effect.scoped,
        Effect.provide(
          Layer.mergeAll(
            Layer.fresh(layerHubConfigSources),
            Layer.mock(PreviewAutomationBroker.PreviewAutomationBroker)({}),
            Layer.mock(ServerBrowser.ServerBrowser)({}),
          ),
        ),
      ),
  );

  const withHub = <A, E, R>(body: (seeded: Effect.Success<typeof hub>) => Effect.Effect<A, E, R>) =>
    hub.pipe(
      Effect.flatMap(body),
      Effect.scoped,
      Effect.provide(
        Layer.mergeAll(
          Layer.fresh(layerHubConfigSources),
          Layer.mock(PreviewAutomationBroker.PreviewAutomationBroker)({}),
          Layer.mock(ServerBrowser.ServerBrowser)({}),
        ),
      ),
    );

  // Live: the shell tail batches deltas on a wall-clock window.
  it.live(
    "removing a Member closes their sockets, and their shell resumes without the Organization",
    () =>
      Effect.gen(function* () {
        const { server, owner, acme, grace } = yield* hub;
        const graceAgain = yield* server.request("/api/auth/password/sign-in", {
          body: { loginName: "grace", password: PASSWORD },
        });
        // A second Member of Acme, whose access does not change.
        const invitation = yield* server.request(`/api/spaces/${acme}/invitations`, {
          body: { role: "member" },
          cookie: owner,
        });
        yield* server.request("/api/invitations/accept", {
          body: {
            token: invitation.body.token,
            method: "password",
            displayName: "hedy",
            loginName: "hedy",
            password: PASSWORD,
          },
        });
        const [hedyRow] = yield* server.sql<{ userId: string }>`
        SELECT user_id AS "userId" FROM users WHERE display_name = 'hedy'
      `;
        const hedy = UserId.make(hedyRow!.userId);
        const sessionOf = Effect.fn(function* (userId: UserId) {
          const [row] = yield* server.sql<{ sessionId: string }>`
          SELECT session_id AS "sessionId" FROM auth_sessions
          WHERE user_id = ${userId} AND revoked_at IS NULL LIMIT 1
        `;
          return {
            sessionId: AuthSessionId.make(row!.sessionId),
            subject: "user-sign-in",
            userId,
            method: "browser-session-cookie" as const,
            scopes: [],
          };
        });
        const socketEnds = (userId: UserId) =>
          sessionOf(userId).pipe(
            Effect.flatMap(connectionEnds),
            Effect.provide(Layer.succeedContext(server.services)),
          );
        const graceSocket = yield* (yield* socketEnds(grace.userId)).pipe(Effect.forkScoped);
        const hedySocket = yield* (yield* socketEnds(hedy)).pipe(Effect.forkScoped);

        const firstShell = Effect.fn(function* (
          userId: UserId,
          input: { readonly afterSequence?: number },
        ) {
          const client = yield* connect(server, userId);
          const items = yield* Queue.unbounded<OrchestrationV2ShellStreamItem>();
          yield* client[ORCHESTRATION_V2_WS_METHODS.subscribeShell]({
            ...input,
            requestCompletionMarker: true,
          }).pipe(
            Stream.runForEach((item) => Queue.offer(items, item)),
            Effect.forkScoped,
          );
          return yield* Queue.take(items);
        });
        const before = yield* firstShell(grace.userId, {});
        assert.equal(before.kind, "snapshot");
        if (before.kind !== "snapshot") return;
        assert.deepEqual(shellIds(before.snapshot), {
          projects: ["acme-app"],
          threads: ["acme-child", "acme-thread"],
        });

        // A change to the Role someone already has changes nothing, so their sockets stay.
        const unchanged = yield* server.request(`/api/spaces/${acme}/members/role`, {
          body: { userId: hedy, role: "member" },
          cookie: owner,
        });
        assert.equal(unchanged.status, 200);
        const removed = yield* server.request(`/api/spaces/${acme}/members/remove`, {
          body: { userId: grace.userId },
          cookie: owner,
        });
        assert.equal(removed.status, 200);
        // Every socket of hers closes, whichever browser opened it; Hedy's stays open.
        yield* Fiber.join(graceSocket);
        assert.isUndefined(hedySocket.pollUnsafe());
        assert.equal(yield* isSignedIn(server, graceAgain.cookie), true);

        // Reconnecting from where her shell was, she gets a fresh snapshot without Acme.
        const resumed = yield* firstShell(grace.userId, {
          afterSequence: before.snapshot.snapshotSequence,
        });
        assert.equal(resumed.kind, "snapshot");
        if (resumed.kind !== "snapshot") return;
        assert.isUndefined(resumed.resolvedRepositoryIdentityRoots);
        assert.deepEqual(shellIds(resumed.snapshot), { projects: [], threads: [] });
        // Others resume as before: no authoritative snapshot.
        const hedyResumed = yield* firstShell(hedy, {
          afterSequence: before.snapshot.snapshotSequence,
        });
        assert.isFalse(
          hedyResumed.kind === "snapshot" &&
            hedyResumed.resolvedRepositoryIdentityRoots === undefined,
        );
      }).pipe(
        Effect.scoped,
        Effect.provide(
          Layer.mergeAll(
            Layer.fresh(layerHubConfigSources),
            Layer.mock(PreviewAutomationBroker.PreviewAutomationBroker)({}),
            Layer.mock(ServerBrowser.ServerBrowser)({}),
          ),
        ),
      ),
  );

  it.effect("a User sees no issue, linked Thread or tracker binding of another Space", () =>
    withHub(({ server, grace, linus }) =>
      Effect.gen(function* () {
        const [ownerRow] = yield* server.sql<{ userId: string }>`
        SELECT user_id AS "userId" FROM users WHERE is_owner = 1
      `;
        const at = "2026-11-01T00:00:00.000Z";
        const projectIds = ["acme-app", "globex-app", "legacy-app"].map((id) => ProjectId.make(id));
        // The trackers answer for every Project of the Hub, as its stored credentials do.
        const layerTrackers = Layer.mergeAll(
          Layer.mock(IssueService.IssueService)({
            list: (input) =>
              Effect.succeed({
                viewers: {},
                trackers: [],
                entries: projectIds
                  .filter((id) => input.projectId === undefined || input.projectId === id)
                  .filter((id) => !input.excludeProjectIds?.includes(id))
                  .map((projectId) => ({
                    tracker: "github" as const,
                    host: "github.com",
                    scope: `work/${projectId}`,
                    key: "1",
                    displayKey: "#1",
                    title: `Issue of ${projectId}`,
                    url: `https://github.com/work/${projectId}/issues/1`,
                    author: null,
                    state: "open" as const,
                    createdAt: at,
                    updatedAt: at,
                    closedAt: null,
                    assignees: [],
                    labels: [],
                    commentCount: 0,
                    projectId,
                    projectTitle: projectId,
                  })),
                errors: [],
                nextCursors: [],
              } as never),
          }),
          Layer.mock(ThreadIssueService.ThreadIssueService)({
            linkedThreads: () =>
              Effect.succeed({
                threads: [
                  ["acme-thread", "acme-app"],
                  ["globex-thread", "globex-app"],
                ].map(([id, projectId]) => ({
                  id: ThreadId.make(id!),
                  projectId: ProjectId.make(projectId!),
                  title: id!,
                  archivedAt: null,
                  settled: false,
                })),
              }),
          }),
          Layer.mock(IssueTrackerConnections.IssueTrackerConnections)({
            list: Effect.succeed({
              connections: [],
              bindings: Object.fromEntries(
                projectIds.map((id) => [id, { tracker: "linear", scope: `team-${id}` }]),
              ),
            } as never),
          }),
        );
        const seen = Effect.fn(function* (userId: UserId) {
          const client = yield* connect(server, userId, layerTrackers);
          const issues = yield* client[WS_METHODS.issuesList]({ state: "open" });
          const linked = yield* client[WS_METHODS.issuesLinkedThreads]({
            tracker: "github",
            host: "github.com",
            scope: "work/shared",
            key: "1",
          } as never).pipe(Effect.option);
          const trackers = yield* client[WS_METHODS.issueTrackersList]({});
          return {
            issues: issues.entries.map((entry) => entry.projectId),
            linked: Option.map(linked, ({ threads }) => threads.map((thread) => thread.id)),
            bindings: Object.keys(trackers.bindings).toSorted(),
          };
        });

        assert.deepEqual(yield* seen(grace.userId), {
          issues: [ProjectId.make("acme-app")],
          linked: Option.some([ThreadId.make("acme-thread")]),
          bindings: ["acme-app"],
        });
        assert.deepEqual(yield* seen(linus.userId), {
          issues: [ProjectId.make("globex-app")],
          linked: Option.some([ThreadId.make("globex-thread")]),
          bindings: ["globex-app"],
        });
        const owner = yield* seen(UserId.make(ownerRow!.userId));
        assert.deepEqual(owner.issues, projectIds);
        assert.deepEqual(owner.bindings, ["acme-app", "globex-app", "legacy-app"]);

        // Naming the other Space's Project gets the answer of a missing one.
        const asGrace = yield* connect(server, grace.userId, layerTrackers);
        const refusal = (projectId: string) =>
          asGrace[WS_METHODS.issuesList]({
            state: "open",
            projectId: ProjectId.make(projectId),
          }).pipe(Effect.flip);
        assert.deepEqual(yield* refusal("globex-app"), yield* refusal("no-such-project"));
      }),
    ),
  );

  it.effect("keeps the configured MCP servers, widgets and pasted secret files the Owner's", () =>
    withHub(({ server, acme, grace }) =>
      Effect.gen(function* () {
        const [ownerRow] = yield* server.sql<{ userId: string }>`
          SELECT user_id AS "userId" FROM users WHERE is_owner = 1
        `;
        const ownerId = UserId.make(ownerRow!.userId);
        yield* server.eventSink.write({
          events: [
            threadCreated({
              id: "grace-thread",
              projectId: "acme-app",
              spaceId: acme,
              ownerUserId: grace.userId,
            }),
          ],
        });
        const settings = yield* ServerSettings.ServerSettingsService;
        yield* settings.updateSettings({
          mcpServers: {
            logs: {
              enabled: true,
              transport: { type: "http", url: "https://logs.example.test/mcp", headers: [] },
            },
          },
        });
        const stored: Array<string> = [];
        const moved: Array<string> = [];
        const overrides = Layer.mergeAll(
          Layer.mock(SecretRequests.SecretRequests)({
            savePasted: ({ threadId }) =>
              Effect.sync(() => {
                stored.push(threadId);
                return "/secret-files/pasted";
              }),
          }),
          Layer.mock(ProviderRegistry.ProviderRegistry)({ getProviders: Effect.succeed([]) }),
          Layer.mock(ThreadWorkspaceService.ThreadWorkspaceService)({
            moveWorkspace: ({ threadId }) =>
              Effect.sync(() => {
                moved.push(threadId);
                return { projectId: ProjectId.make("acme-app"), cwd: "/work/acme-app" };
              }),
          }),
          Layer.succeed(ServerSettings.ServerSettingsService, settings),
        );
        // Every scope a Member could hold, so that only the Owner check can refuse.
        const scopes = [
          ...AuthStandardClientScopes,
          AuthSettingsWriteScope,
          AuthProvidersManageScope,
        ];
        const asGrace = yield* connect(server, grace.userId, overrides, scopes);
        const asOwner = yield* connect(server, ownerId, overrides, scopes);
        const paste = (client: typeof asGrace, threadId: string) =>
          client[WS_METHODS.secretsStorePasted]({
            threadId: ThreadId.make(threadId),
            value: "pasted",
          });
        const ownThread = ThreadId.make("grace-thread");

        for (const refused of [
          yield* paste(asGrace, "grace-thread").pipe(Effect.flip),
          yield* asGrace[WS_METHODS.mcpGatewayServers]({}).pipe(Effect.flip),
          yield* asGrace[WS_METHODS.toolsAgentMcpServers]({}).pipe(Effect.flip),
          yield* asGrace[WS_METHODS.homeWidgetsSubscribe]({}).pipe(Stream.runDrain, Effect.flip),
          yield* asGrace[WS_METHODS.toolsList]({}).pipe(Effect.flip),
        ]) {
          assert.equal(refused._tag, "SpaceActionDeniedError");
        }
        // The Owner's paste goes only to the Owner's own Threads.
        assert.equal(
          (yield* paste(asOwner, "grace-thread").pipe(Effect.flip))._tag,
          "SecretRequestError",
        );
        yield* paste(asOwner, "acme-thread");
        assert.deepEqual(stored, ["acme-thread"]);

        const servers = (client: typeof asGrace, threadId: string) =>
          client[WS_METHODS.toolsList]({ threadId: ThreadId.make(threadId) }).pipe(
            Effect.map((tools) => tools.mcpServers.map(({ name }) => String(name))),
          );
        assert.deepEqual(yield* servers(asGrace, "grace-thread"), []);
        assert.deepEqual(yield* servers(asGrace, "acme-thread"), []);
        // Nor does the Owner see them on a Thread whose sessions get none.
        assert.deepEqual(yield* servers(asOwner, "grace-thread"), []);
        assert.deepEqual(yield* servers(asOwner, "acme-thread"), ["logs"]);

        const move = (client: typeof asGrace, threadId: ThreadId, projectId: string) =>
          client[WS_METHODS.threadsMoveWorkspace]({
            threadId,
            target: { type: "project", projectId: ProjectId.make(projectId) },
          });
        yield* move(asGrace, ownThread, "acme-app");
        const elsewhere = yield* move(asGrace, ownThread, "globex-app").pipe(Effect.flip);
        assert.deepEqual(elsewhere, yield* move(asGrace, ownThread, "nowhere").pipe(Effect.flip));
        const others = yield* move(asGrace, ThreadId.make("acme-thread"), "acme-app").pipe(
          Effect.flip,
        );
        assert.equal(others._tag, "SpaceActionDeniedError");
        assert.deepEqual(moved, ["grace-thread"]);
      }),
    ),
  );

  it.effect("a command on a hidden Thread or Project fails exactly like one on a missing one", () =>
    withHub(({ server, grace }) =>
      Effect.gen(function* () {
        const client = yield* connect(server, grace.userId);
        const archive = (threadId: string) =>
          client[ORCHESTRATION_V2_WS_METHODS.dispatchCommand]({
            type: "thread.archive",
            commandId: CommandId.make(`archive-${threadId}`),
            threadId: ThreadId.make(threadId),
          } as never).pipe(Effect.flip);
        const hidden = yield* archive("globex-thread");
        assert.equal(hidden._tag, "SpaceResourceNotFoundError");
        assert.deepEqual(hidden, yield* archive("no-such-thread"));
        // A new Thread in a hidden Project is refused the same way.
        const created = yield* client[ORCHESTRATION_V2_WS_METHODS.dispatchCommand]({
          type: "thread.create",
          createdBy: "user",
          creationSource: "web",
          commandId: CommandId.make("create-in-globex"),
          threadId: ThreadId.make("new-thread"),
          projectId: ProjectId.make("globex-app"),
          title: "Hello",
          modelSelection: { instanceId: ProviderInstanceId.make("codex"), model: "gpt-5" },
          runtimeMode: "full-access",
          interactionMode: "default",
          branch: null,
          worktreePath: null,
        }).pipe(Effect.flip);
        assert.deepEqual(created, hidden);
      }),
    ),
  );

  it.effect(
    "listings that name no Project see only the viewer's, streams skip hidden Threads",
    () =>
      withHub(({ server, grace }) =>
        Effect.gen(function* () {
          const listed: Array<unknown> = [];
          const task = (id: string, projectId: string, threadId: string | null) =>
            ({ id, projectId, threadId, prompt: id }) as never;
          const client = yield* connect(
            server,
            grace.userId,
            Layer.mergeAll(
              Layer.mock(PullRequestService.PullRequestService)({
                pollsChecks: () => false,
                list: (input) =>
                  Effect.sync(() => {
                    listed.push(input.projectIds);
                    return { pullRequests: [] } as never;
                  }),
              }),
              Layer.mock(ScheduledTasks.ScheduledTaskService)({
                subscribeList: () =>
                  Stream.make({
                    tasks: [
                      task("acme-task", "acme-app", "acme-thread"),
                      task("globex-task", "globex-app", null),
                      task("acme-on-hidden", "acme-app", "globex-thread"),
                    ],
                  }),
              }),
              Layer.mock(TerminalManager.TerminalManager)({
                subscribeMetadata: (listener) =>
                  listener({
                    type: "snapshot",
                    terminals: ["acme-thread", "globex-thread", "draft-thread"].map(
                      (threadId) => ({ threadId, terminalId: "t", cwd: "/work" }) as never,
                    ),
                  }).pipe(Effect.as(() => undefined)),
              }),
            ),
          );
          yield* client[WS_METHODS.pullRequestsList]({ state: "open" } as never);
          assert.deepEqual(listed, [["acme-app"]]);
          const [tasks] = yield* client[WS_METHODS.scheduledTasksSubscribe]({} as never).pipe(
            Stream.take(1),
            Stream.runCollect,
          );
          assert.deepEqual(
            tasks?.tasks.map((item) => item.id),
            ["acme-task"],
          );
          const [terminals] = yield* client[WS_METHODS.subscribeTerminalMetadata]({} as never).pipe(
            Stream.take(1),
            Stream.runCollect,
          );
          // Terminals are their Thread owner's: the Owner's Thread and a draft nobody holds are
          // not Grace's to see.
          assert.deepEqual(
            terminals?.type === "snapshot"
              ? terminals.terminals.map((item) => item.threadId)
              : null,
            [],
          );
        }),
      ),
  );
  // The real orchestrator and Thread services over the hub's database: every transport's
  // commands meet the Role rules there, so these run the production path end to end.
  const codex = ProviderInstanceId.make("codex");
  const codexInstance = {
    instanceId: codex,
    driverKind: ProviderDriverKind.make("codex"),
    continuationIdentity: {
      driverKind: ProviderDriverKind.make("codex"),
      continuationKey: "codex",
    },
    displayName: "Codex",
    enabled: true,
    snapshot: { getSnapshot: Effect.succeed({}) },
    orchestrationAdapter: {
      instanceId: codex,
      driver: ProviderDriverKind.make("codex"),
      getCapabilities: () => Effect.succeed(CodexProviderCapabilities),
      planSelectionTransition: () => Effect.succeed({ type: "apply_on_next_turn" }),
      openSession: () => Effect.die("no provider turn runs in these tests"),
    },
    textGeneration: {},
  } as never;
  // No secret provider is configured: every reference reads as unreadable.
  const layerNoSecrets = Layer.succeed(SecretResolver.SecretResolver, {
    read: (references) => Effect.succeed(references.map(() => undefined)),
    invalidate: () => Effect.void,
    label: (provider) => Effect.succeed(provider),
  });
  const layerOrchestration = (server: Effect.Success<typeof serveAuthHttp>) =>
    RuntimeLayer.layer.pipe(
      Layer.provide(ProviderTurnStartFixtures.layer),
      Layer.provide(McpSessionRegistryTestkit.layer),
      Layer.provide(McpProviderSessions.layer),
      Layer.provide(FetchHttpClient.layer),
      Layer.provide(
        Layer.mergeAll(
          Layer.mock(CheckpointStore.CheckpointStore)({}),
          ModelManifest.layerTest,
          layerNoSecrets,
          Layer.mock(SourceControlProviderRegistry.SourceControlProviderRegistry)({
            resolveLink: () => Effect.die("no title links in these tests"),
          }),
          Layer.mock(ProviderInstanceRegistry.ProviderInstanceRegistry)({
            getInstance: (instanceId) =>
              Effect.succeed(instanceId === codex ? codexInstance : undefined),
            listInstances: Effect.succeed([codexInstance]),
            listUnavailable: Effect.succeed([]),
            streamChanges: Stream.empty,
            subscribeChanges: Effect.never,
          }),
        ),
      ),
      Layer.provide(Layer.succeedContext(server.services)),
    );

  // Ada is Acme's Admin and Gus its Guest; Grace, a Member, owns grace-thread. acme-thread,
  // which names no owner, is the Owner's.
  const team = hub.pipe(
    Effect.flatMap((seeded) =>
      Effect.gen(function* () {
        const { server, acme, grace } = seeded;
        yield* server.eventSink.write({
          events: [
            threadCreated({
              id: "grace-thread",
              projectId: "acme-app",
              spaceId: acme,
              ownerUserId: grace.userId,
            }),
          ],
        });
        const adaCookie = yield* addMember(server, { id: "ada", displayName: "Ada" });
        yield* joinOrganization(server, acme, "ada", "admin");
        // An Admin's rights need a passkey or an authenticator app.
        yield* server.sql`INSERT INTO user_passkeys (credential_id, user_id, public_key, sign_count,
            transports, rp_id, created_at)
          VALUES ('ada-key', 'ada', 'key', 0, '[]', '127.0.0.1', '2026-01-01T00:00:00.000Z')`;
        const gusCookie = yield* addMember(server, { id: "gus", displayName: "Gus" });
        yield* joinOrganization(server, acme, "gus", "guest");
        return {
          ...seeded,
          ada: { cookie: adaCookie, userId: UserId.make("ada") },
          gus: { cookie: gusCookie, userId: UserId.make("gus") },
        };
      }),
    ),
  );
  const withTeam = <A, E, R>(
    body: (seeded: Effect.Success<typeof team>) => Effect.Effect<A, E, R>,
  ) =>
    team.pipe(
      Effect.flatMap(body),
      Effect.scoped,
      Effect.provide(
        Layer.mergeAll(
          Layer.fresh(layerHubConfigSources),
          Layer.mock(PreviewAutomationBroker.PreviewAutomationBroker)({}),
          Layer.mock(ServerBrowser.ServerBrowser)({}),
        ),
      ),
    );
  const connectWriter = (
    server: Effect.Success<typeof serveAuthHttp>,
    userId: UserId | undefined,
    scopes?: ReadonlyArray<AuthEnvironmentScope>,
  ) =>
    connect(
      server,
      userId,
      Layer.mergeAll(
        layerOrchestration(server),
        Layer.mock(ServerRuntimeStartup.ServerRuntimeStartup)({
          enqueueCommand: (effect) => effect,
        }),
        Layer.mock(TerminalManager.TerminalManager)({
          write: () => Effect.void,
          // A shell reports what it started with (spec 5 ticket 07); the Hub admits it on that.
          open: (input, start) =>
            Effect.succeed({
              threadId: input.threadId,
              terminalId: input.terminalId,
              ...(start.facts === null ? {} : { facts: start.facts }),
            } as never),
        }),
        SecretRequests.layer.pipe(
          Layer.provide(layerOrchestration(server)),
          Layer.provide(
            Layer.succeed(ServerSecretStore.ServerSecretStore, {
              getOrCreateRandom: () => Effect.succeed(new Uint8Array(32)),
            } as unknown as ServerSecretStore.ServerSecretStore["Service"]),
          ),
          Layer.provide(layerNoSecrets),
          Layer.provide(Layer.mergeAll(NodeServices.layer, NodeCrypto.layer)),
        ),
      ),
      // Undefined keeps connect's default (every scope a writer holds).
      scopes,
    );
  type Writer = Effect.Success<ReturnType<typeof connectWriter>>;
  let sent = 0;
  const dispatch = (client: Writer, command: Record<string, unknown>) =>
    client[ORCHESTRATION_V2_WS_METHODS.dispatchCommand]({
      commandId: CommandId.make(`${String(command.type)}-${(sent += 1)}`),
      ...command,
    } as never).pipe(Effect.result);
  const refusal = (result: Result.Result<unknown, unknown>) =>
    Result.isFailure(result) ? ((result.failure as { detail?: string }).detail ?? null) : null;
  const receiptActor = (server: Effect.Success<typeof serveAuthHttp>, commandId: string) =>
    server.sql<{ actor: string | null }>`
      SELECT actor_user_id AS actor FROM orchestration_command_receipts
      WHERE command_id = ${commandId}
    `.pipe(Effect.map((rows) => rows[0]?.actor));

  it.effect("only a Thread's owner continues it; Admins archive and stop others' Threads", () =>
    withTeam(({ server, grace, ada }) =>
      Effect.gen(function* () {
        const asGrace = yield* connectWriter(server, grace.userId);
        const asAda = yield* connectWriter(server, ada.userId);
        const message = (threadId: string) => ({
          type: "message.dispatch",
          threadId,
          messageId: MessageId.make(`message-${threadId}`),
          text: "Hi",
          attachments: [],
          dispatchMode: { type: "queue_after_active" },
          createdBy: "user",
          creationSource: "web",
        });

        // Grace sees the Owner's Thread, so she is told why rather than that it is missing.
        assert.equal(
          refusal(yield* dispatch(asGrace, message("acme-thread"))),
          "Only the person who started this Thread can continue it. Start a new Thread to build on it.",
        );
        // Answering its agent's approval acts in the owner's live session too.
        assert.equal(
          refusal(
            yield* dispatch(asGrace, {
              type: "runtime-request.respond",
              threadId: "acme-thread",
              requestId: "approval-1",
              decision: "accept",
            }),
          ),
          "Only the person who started this Thread can continue it. Start a new Thread to build on it.",
        );
        // Not even an Admin continues someone else's Thread.
        assert.isNotNull(refusal(yield* dispatch(asAda, message("grace-thread"))));
        assert.match(
          refusal(yield* dispatch(asGrace, { type: "thread.archive", threadId: "acme-thread" })) ??
            "",
          /Only its creator or an Admin/,
        );
        assert.match(
          refusal(yield* dispatch(asGrace, { type: "thread.stop", threadId: "acme-thread" })) ?? "",
          /Only its creator or an Admin/,
        );
        const forceStop = yield* asGrace[ORCHESTRATION_V2_WS_METHODS.forceStopThread]({
          threadId: ThreadId.make("acme-thread"),
        } as never).pipe(Effect.flip);
        assert.include(forceStop.message, "Only the Thread's creator or an Admin");

        // The Admin stops and archives it; Grace archives her own.
        assert.isTrue(
          Result.isSuccess(
            yield* dispatch(asAda, { type: "thread.stop", threadId: "acme-thread" }),
          ),
        );
        assert.isTrue(
          Result.isSuccess(
            yield* dispatch(asAda, { type: "thread.archive", threadId: "acme-thread" }),
          ),
        );
        assert.isTrue(
          Result.isSuccess(
            yield* dispatch(asGrace, { type: "thread.archive", threadId: "grace-thread" }),
          ),
        );
        // Deleting for good is the Admin's alone.
        assert.match(
          refusal(yield* dispatch(asGrace, { type: "thread.delete", threadId: "grace-thread" })) ??
            "",
          /Only an Admin/,
        );
      }),
    ),
  );

  it.effect("the server stamps the acting User on every receipt; a client cannot set it", () =>
    withTeam(({ server, owner, grace }) =>
      Effect.gen(function* () {
        const asGrace = yield* connectWriter(server, grace.userId);
        const commandId = CommandId.make("grace-pins");
        const pinned = yield* asGrace[ORCHESTRATION_V2_WS_METHODS.dispatchCommand]({
          type: "thread.pin",
          commandId,
          threadId: ThreadId.make("grace-thread"),
          // A forged actor is dropped by the schema; the session decides.
          actorUserId: "someone-else",
        } as never).pipe(Effect.result);
        assert.isTrue(Result.isSuccess(pinned));
        assert.equal(yield* receiptActor(server, commandId), grace.userId);
        // Over HTTP too: the Project the Owner creates carries the Owner.
        const created = yield* server.request("/api/projects/mutate", {
          cookie: owner,
          body: {
            type: "project.create",
            commandId: "owner-creates",
            projectId: "owner-app",
            title: "owner-app",
            workspaceRoot: "/work/owner-app",
          },
        });
        assert.equal(created.status, 200);
        const [ownerRow] = yield* server.sql<{ userId: string }>`
          SELECT user_id AS "userId" FROM users WHERE is_owner = 1
        `;
        assert.equal(yield* receiptActor(server, "owner-creates"), ownerRow?.userId);
      }),
    ),
  );

  it.effect("Project rules hold over HTTP: Guests create none, Members archive only theirs", () =>
    withTeam(({ server, acme, grace, gus, ada }) =>
      Effect.gen(function* () {
        const mutate = (cookie: string, body: Record<string, unknown>) =>
          server.request("/api/projects/mutate", { cookie, body });
        const guestCreates = yield* mutate(gus.cookie, {
          type: "project.create",
          commandId: "gus-creates",
          projectId: "gus-app",
          title: "gus-app",
          workspaceRoot: "/work/gus-app",
          spaceId: acme,
        });
        assert.notEqual(guestCreates.status, 200);
        // acme-app is the Owner's: Grace may not archive it, Ada may.
        const graceArchives = yield* mutate(grace.cookie, {
          type: "project.update",
          commandId: "grace-archives",
          projectId: "acme-app",
          archived: true,
        });
        assert.notEqual(graceArchives.status, 200);
        assert.include(JSON.stringify(graceArchives.body), "Only its creator or an Admin");
        const adaArchives = yield* mutate(ada.cookie, {
          type: "project.update",
          commandId: "ada-archives",
          projectId: "acme-app",
          archived: true,
        });
        assert.equal(adaArchives.status, 200);
      }),
    ),
  );

  describe("folder roots come from the Hub's own records", () => {
    const ownerOf = (server: Effect.Success<typeof serveAuthHttp>) =>
      server.sql<{ userId: string }>`SELECT user_id AS "userId" FROM users WHERE is_owner = 1`.pipe(
        Effect.map((rows) => UserId.make(rows[0]!.userId)),
      );
    const messageOf = (body: unknown) => JSON.stringify(body);

    it.effect(
      "only the Owner roots a Project outside a new folder in the Hub's Projects folder",
      () =>
        withTeam(({ server, owner, acme, grace, ada, gus }) =>
          Effect.gen(function* () {
            const fs = yield* FileSystem.FileSystem;
            const path = yield* Path.Path;
            const config = Context.get(server.services, ServerConfigModule.ServerConfig);
            const projects = projectsRootOf(path, config.baseDir);
            yield* fs.makeDirectory(path.join(projects, "existing"), { recursive: true });
            let created = 0;
            const create = (cookie: string, workspaceRoot: string) =>
              server.request("/api/projects/mutate", {
                cookie,
                body: {
                  type: "project.create",
                  commandId: `roots-create-${(created += 1)}`,
                  projectId: `roots-project-${created}`,
                  title: "app",
                  workspaceRoot,
                  createWorkspaceRootIfMissing: true,
                  spaceId: acme,
                },
              });
            // Not the Hub's disk root, its data, an existing folder or one nested deeper.
            for (const who of [grace, ada]) {
              for (const root of [
                "/",
                config.baseDir,
                path.join(projects, "existing"),
                path.join(projects, "new-app", "inner"),
                "/work/acme-app/inside",
              ]) {
                const response = yield* create(who.cookie, root);
                assert.notEqual(response.status, 200, `${who.userId} at ${root}`);
                assert.include(messageOf(response.body), PROJECT_FOLDER_REFUSED);
              }
            }
            assert.notEqual((yield* create(gus.cookie, "/")).status, 200);
            // A new folder right in the Hub's Projects folder is what Members create.
            const members = yield* create(grace.cookie, path.join(projects, "grace-new"));
            assert.equal(members.status, 200, messageOf(members.body));
            const admins = yield* create(ada.cookie, path.join(projects, "ada-new"));
            assert.equal(admins.status, 200, messageOf(admins.body));
            // Nor does a Member move her own Project elsewhere afterwards.
            const moved = yield* server.request("/api/projects/mutate", {
              cookie: grace.cookie,
              body: {
                type: "project.update",
                commandId: "roots-move-grace",
                projectId: `roots-project-${created - 1}`,
                workspaceRoot: "/",
              },
            });
            assert.notEqual(moved.status, 200);
            assert.include(messageOf(moved.body), PROJECT_FOLDER_CHANGE_REFUSED);
            // The same folder spelled another way is no move.
            const respelled = yield* server.request("/api/projects/mutate", {
              cookie: grace.cookie,
              body: {
                type: "project.update",
                commandId: "roots-respell-grace",
                projectId: `roots-project-${created - 1}`,
                workspaceRoot: `${path.join(projects, "grace-new")}/`,
                title: "renamed",
              },
            });
            assert.equal(respelled.status, 200, messageOf(respelled.body));
            // Refused before the folder is looked at: a missing one answers the same.
            const toMissing = yield* server.request("/api/projects/mutate", {
              cookie: grace.cookie,
              body: {
                type: "project.update",
                commandId: "roots-move-grace-missing",
                projectId: `roots-project-${created - 1}`,
                workspaceRoot: "/missing/folder",
              },
            });
            assert.include(messageOf(toMissing.body), PROJECT_FOLDER_CHANGE_REFUSED);
            // Nor names an icon outside her Project, which would be served from anywhere.
            const icon = yield* server.request("/api/projects/mutate", {
              cookie: grace.cookie,
              body: {
                type: "project.update",
                commandId: "roots-icon-grace",
                projectId: `roots-project-${created - 1}`,
                faviconPath: "/etc/ssh/host.png",
              },
            });
            assert.notEqual(icon.status, 200);
            assert.include(messageOf(icon.body), "Only the Owner of this Hub can use an image");
            // The Owner uses any folder.
            assert.equal((yield* create(owner, "/srv/owner-app")).status, 200);
            assert.isDefined(yield* ownerOf(server));
          }),
        ),
    );

    it.effect(
      "a Thread's folder on the Hub machine is inside its Project or a worktree of its repository",
      () =>
        withTeam(({ server, owner, acme, grace, ada, gus }) =>
          Effect.gen(function* () {
            const fs = yield* FileSystem.FileSystem;
            const path = yield* Path.Path;
            const root = yield* fs.makeTempDirectoryScoped({ prefix: "t3-roots-project-" });
            const elsewhere = yield* fs.makeTempDirectoryScoped({ prefix: "t3-roots-other-" });
            // A worktree of the Project's repository, as `git worktree add` records it, and one
            // of another repository.
            const linkWorktree = Effect.fn(function* (repository: string, name: string) {
              const worktree = path.join(elsewhere, name);
              const entry = path.join(repository, ".git", "worktrees", name);
              yield* fs.makeDirectory(worktree, { recursive: true });
              yield* fs.makeDirectory(entry, { recursive: true });
              yield* fs.writeFileString(path.join(worktree, ".git"), `gitdir: ${entry}\n`);
              yield* fs.writeFileString(path.join(entry, "gitdir"), `${worktree}/.git\n`);
              return worktree;
            });
            const ownWorktree = yield* linkWorktree(root, "feature");
            const foreignWorktree = yield* linkWorktree(elsewhere, "foreign");
            assert.equal(
              (yield* server.request("/api/projects/mutate", {
                cookie: owner,
                body: {
                  type: "project.create",
                  commandId: "roots-real",
                  projectId: "acme-real",
                  title: "acme-real",
                  workspaceRoot: root,
                  spaceId: acme,
                },
              })).status,
              200,
            );
            const ownerId = yield* ownerOf(server);
            yield* server.eventSink.write({
              events: [grace.userId, ada.userId, gus.userId, ownerId].map((userId) =>
                threadCreated({
                  id: `roots-${userId}`,
                  projectId: "acme-real",
                  spaceId: acme,
                  ownerUserId: userId,
                  worktreePath: root,
                }),
              ),
            });
            const services = yield* Layer.build(layerOrchestration(server));
            const orchestrator = Context.get(services, Orchestrator.OrchestratorV2);
            let sentCommands = 0;
            const setFolder = (actor: UserId, worktreePath: string) =>
              orchestrator
                .dispatch({
                  type: "thread.metadata.update",
                  commandId: CommandId.make(`roots-folder-${(sentCommands += 1)}`),
                  threadId: ThreadId.make(`roots-${actor}`),
                  worktreePath,
                } as never)
                .pipe(
                  CommandActor.actAs(actor),
                  Effect.result,
                  Effect.map((result) =>
                    Result.isSuccess(result)
                      ? "set"
                      : (SpaceDirectory.spaceRefusalMessage(result.failure) ?? "failed"),
                  ),
                );
            for (const actor of [grace.userId, ada.userId]) {
              for (const folder of ["/", path.dirname(root), foreignWorktree]) {
                assert.deepEqual(
                  [actor, folder, yield* setFolder(actor, folder)],
                  [actor, folder, THREAD_WORKTREE_REFUSED],
                );
              }
              assert.equal(yield* setFolder(actor, path.join(root, "packages", "app")), "set");
              assert.equal(yield* setFolder(actor, ownWorktree), "set");
            }
            // What reaches the directory checks: Grace reads her Project, not the Hub's disk.
            const spaceVisibility = Context.get(server.services, SpaceVisibility.SpaceVisibility);
            const graceSees = yield* spaceVisibility.of(grace.userId);
            assert.isFalse(yield* spaceVisibility.mayReadDirectory(graceSees, "/etc"));
            assert.isFalse(yield* spaceVisibility.mayUseDirectory(graceSees, grace.userId, "/etc"));
            assert.isTrue(yield* spaceVisibility.mayReadDirectory(graceSees, ownWorktree));
            assert.notEqual(yield* setFolder(gus.userId, "/"), "set");
            // The Owner uses any folder.
            assert.equal(yield* setFolder(ownerId, "/srv/anywhere"), "set");
            // A new Thread on the Hub machine names its folder by the same rule.
            const createIn = (actor: UserId, worktreePath: string) =>
              orchestrator
                .dispatch({
                  type: "thread.create",
                  commandId: CommandId.make(`roots-create-${(sentCommands += 1)}`),
                  threadId: ThreadId.make(`roots-new-${sentCommands}`),
                  projectId: ProjectId.make("acme-real"),
                  title: "new",
                  modelSelection: { instanceId: ProviderInstanceId.make("codex"), model: "gpt-5" },
                  runtimeMode: "full-access",
                  interactionMode: "default",
                  branch: null,
                  worktreePath,
                  createdAt: "2026-11-01T00:00:00.000Z",
                } as never)
                .pipe(
                  CommandActor.actAs(actor),
                  Effect.result,
                  Effect.map((result) =>
                    Result.isSuccess(result)
                      ? "created"
                      : (SpaceDirectory.spaceRefusalMessage(result.failure) ?? "failed"),
                  ),
                );
            assert.equal(yield* createIn(grace.userId, "/"), THREAD_WORKTREE_REFUSED);
          }),
        ),
    );

    it.effect("another machine's folder counts as no folder of the Hub", () =>
      withTeam(({ server, acme, grace }) =>
        Effect.gen(function* () {
          yield* server.eventSink.write({
            events: [
              threadCreated({
                id: "grace-laptop",
                projectId: "acme-app",
                spaceId: acme,
                ownerUserId: grace.userId,
                worktreePath: "/",
              }),
            ],
          });
          yield* server.sql`
            UPDATE orchestration_v2_projection_threads SET active_environment_id = 'laptop'
            WHERE thread_id = 'grace-laptop'
          `;
          const spaceVisibility = Context.get(server.services, SpaceVisibility.SpaceVisibility);
          const graceSees = yield* spaceVisibility.of(grace.userId);
          assert.isFalse(yield* spaceVisibility.mayReadDirectory(graceSees, "/etc"));
          assert.isFalse(yield* spaceVisibility.mayUseDirectory(graceSees, grace.userId, "/etc"));
        }),
      ),
    );

    it.effect(
      "Scratch Threads keep their folders, whoever made the Scratch Project, but not the whole Scratch folder",
      () =>
        withTeam(({ server, grace, ada }) =>
          Effect.gen(function* () {
            const path = yield* Path.Path;
            const config = Context.get(server.services, ServerConfigModule.ServerConfig);
            const scratch = path.resolve(config.baseDir, "scratch");
            // Grace was the first to ask for Scratch, so the Scratch Project is stamped hers.
            yield* server.sql`
              INSERT INTO projection_projects (project_id, title, workspace_root, scripts_json,
                created_at, updated_at, space_id, owner_user_id)
              VALUES ('scratch', 'No project', ${scratch}, '[]', '2026-01-01T00:00:00.000Z',
                '2026-01-01T00:00:00.000Z', ${`personal:${grace.userId}`}, ${grace.userId})
            `;
            yield* server.eventSink.write({
              events: [
                threadCreated({
                  id: "ada-scratch",
                  projectId: "scratch",
                  spaceId: `personal:${ada.userId}`,
                  ownerUserId: ada.userId,
                  worktreePath: `${scratch}/2026-11-09-ada`,
                }),
              ],
            });
            const spaceVisibility = Context.get(server.services, SpaceVisibility.SpaceVisibility);
            const adaSees = yield* spaceVisibility.of(ada.userId);
            assert.isTrue(
              yield* spaceVisibility.mayReadDirectory(adaSees, `${scratch}/2026-11-09-ada/notes`),
            );
            assert.isTrue(
              yield* spaceVisibility.mayUseDirectory(
                adaSees,
                ada.userId,
                `${scratch}/2026-11-09-ada`,
              ),
            );
            // Grace sees the Scratch Project's Space, but not Ada's Scratch folder through it.
            const graceSees = yield* spaceVisibility.of(grace.userId);
            assert.isFalse(
              yield* spaceVisibility.mayReadDirectory(graceSees, `${scratch}/2026-11-09-ada`),
            );
            // A file call on Ada's Scratch Thread reaches the file services.
            const asAda = yield* connect(server, ada.userId);
            const read = yield* asAda[WS_METHODS.projectsReadFile]({
              threadId: "ada-scratch",
              cwd: `${scratch}/2026-11-09-ada`,
              relativePath: "notes.md",
            } as never).pipe(
              Effect.flip,
              Effect.map((error) => (error as { readonly _tag: string })._tag),
              Effect.catchCause(() => Effect.succeed("reached")),
            );
            assert.notEqual(read, "SpaceResourceNotFoundError");
          }),
        ),
    );

    it.effect(
      "a Member's Scratch Thread takes only a folder of its own, never the Scratch folder or another User's",
      () =>
        withTeam(({ server, grace, ada }) =>
          Effect.gen(function* () {
            const path = yield* Path.Path;
            const fs = yield* FileSystem.FileSystem;
            const config = Context.get(server.services, ServerConfigModule.ServerConfig);
            const scratch = path.resolve(config.baseDir, "scratch");
            const adaFolder = `${scratch}/2026-11-09-ada`;
            const graceFolder = `${scratch}/2026-11-09-grace`;
            yield* fs.makeDirectory(adaFolder, { recursive: true });
            yield* fs.makeDirectory(graceFolder, { recursive: true });
            yield* server.sql`
              INSERT INTO projection_projects (project_id, title, workspace_root, scripts_json,
                created_at, updated_at, space_id, owner_user_id)
              VALUES ('scratch', 'No project', ${scratch}, '[]', '2026-01-01T00:00:00.000Z',
                '2026-01-01T00:00:00.000Z', ${`personal:${grace.userId}`}, ${grace.userId})
            `;
            yield* server.eventSink.write({
              events: [
                threadCreated({
                  id: "ada-scratch",
                  projectId: "scratch",
                  spaceId: `personal:${ada.userId}`,
                  ownerUserId: ada.userId,
                  worktreePath: adaFolder,
                }),
                threadCreated({
                  id: "grace-scratch",
                  projectId: "scratch",
                  spaceId: `personal:${grace.userId}`,
                  ownerUserId: grace.userId,
                  worktreePath: graceFolder,
                }),
              ],
            });
            const services = yield* Layer.build(layerOrchestration(server));
            const orchestrator = Context.get(services, Orchestrator.OrchestratorV2);
            let sentCommands = 0;
            const setFolder = (worktreePath: string) =>
              orchestrator
                .dispatch({
                  type: "thread.metadata.update",
                  commandId: CommandId.make(`scratch-folder-${(sentCommands += 1)}`),
                  threadId: ThreadId.make("grace-scratch"),
                  worktreePath,
                } as never)
                .pipe(
                  CommandActor.actAs(grace.userId),
                  Effect.result,
                  Effect.map((result) =>
                    Result.isSuccess(result)
                      ? "set"
                      : (SpaceDirectory.spaceRefusalMessage(result.failure) ?? "failed"),
                  ),
                );
            // Writing: not the Scratch folder, not Ada's folder, not a folder inside hers.
            assert.equal(yield* setFolder(scratch), THREAD_WORKTREE_REFUSED);
            assert.equal(yield* setFolder(adaFolder), THREAD_WORKTREE_REFUSED);
            assert.equal(yield* setFolder(`${adaFolder}/src`), THREAD_WORKTREE_REFUSED);
            // Nor the folder of a Thread from before Users, which is the Owner's.
            const legacyFolder = `${scratch}/2026-11-09-legacy`;
            yield* server.eventSink.write({
              events: [
                threadCreated({
                  id: "legacy-scratch",
                  projectId: "scratch",
                  spaceId: `personal:${grace.userId}`,
                  worktreePath: legacyFolder,
                }),
              ],
            });
            assert.equal(yield* setFolder(legacyFolder), THREAD_WORKTREE_REFUSED);
            // Her own folder, or a new one of her own, still works.
            assert.equal(yield* setFolder(`${scratch}/2026-11-09-grace-2`), "set");
            assert.equal(yield* setFolder(graceFolder), "set");
            // Reading: rows recorded anyway (before the rule, by a move) open nothing of Ada's.
            yield* server.eventSink.write({
              events: [
                threadCreated({
                  id: "grace-whole-scratch",
                  projectId: "scratch",
                  spaceId: `personal:${grace.userId}`,
                  ownerUserId: grace.userId,
                  worktreePath: scratch,
                }),
                threadCreated({
                  id: "grace-takes-ada",
                  projectId: "scratch",
                  spaceId: `personal:${grace.userId}`,
                  ownerUserId: grace.userId,
                  worktreePath: adaFolder,
                }),
              ],
            });
            const spaceVisibility = Context.get(server.services, SpaceVisibility.SpaceVisibility);
            const graceSees = yield* spaceVisibility.of(grace.userId);
            assert.isFalse(yield* spaceVisibility.mayReadDirectory(graceSees, adaFolder));
            assert.isFalse(
              yield* spaceVisibility.mayUseDirectory(graceSees, grace.userId, `${adaFolder}/x`),
            );
            assert.isFalse(yield* spaceVisibility.mayReadDirectory(graceSees, scratch));
            assert.isTrue(yield* spaceVisibility.mayReadDirectory(graceSees, graceFolder));
            // Ada keeps her own folder.
            const adaSees = yield* spaceVisibility.of(ada.userId);
            assert.isTrue(
              yield* spaceVisibility.mayUseDirectory(adaSees, ada.userId, `${adaFolder}/x`),
            );
          }),
        ),
    );

    it.effect(
      "a Space-limited agent of an ownerless Thread keeps to its Space's folders, and a Hub Thread with no folder is refused",
      () =>
        withTeam(({ server, acme, grace }) =>
          Effect.gen(function* () {
            const spaceVisibility = Context.get(server.services, SpaceVisibility.SpaceVisibility);
            const acmeOnly = { all: false, spaceIds: [SpaceId.make(acme)] } as const;
            assert.isFalse(yield* spaceVisibility.mayUseDirectory(acmeOnly, undefined, "/etc"));
            assert.isTrue(
              yield* spaceVisibility.mayUseDirectory(acmeOnly, undefined, "/work/acme-app/src"),
            );
            assert.isFalse(
              yield* spaceVisibility.mayRootProject(acmeOnly, undefined, "/srv/anywhere", [
                "/srv/projects",
              ]),
            );
            assert.equal(
              yield* spaceVisibility.claimWork(acmeOnly, undefined, "globex-thread"),
              "hidden",
            );
            // A Hub Thread whose Project row is gone has no folder to check: refused.
            yield* server.eventSink.write({
              events: [
                threadCreated({
                  id: "grace-orphan",
                  projectId: "no-such-project",
                  spaceId: acme,
                  ownerUserId: grace.userId,
                }),
              ],
            });
            yield* server.sql`
              UPDATE orchestration_v2_projection_threads
              SET payload_json = json_set(payload_json, '$.worktreePath', NULL)
              WHERE thread_id = 'grace-orphan'
            `;
            const asGrace = yield* connect(server, grace.userId);
            const read = yield* asGrace[WS_METHODS.projectsReadFile]({
              threadId: "grace-orphan",
              cwd: "/work/acme-app",
              relativePath: "README.md",
            } as never).pipe(
              Effect.flip,
              Effect.map((error) => (error as { readonly _tag: string })._tag),
              Effect.catchCause(() => Effect.succeed("reached")),
            );
            assert.equal(read, "SpaceResourceNotFoundError");
          }),
        ),
    );

    it.effect("a Member's Thread folder inside the Project needs no more of the Hub's setup", () =>
      withTeam(({ server, acme, grace }) =>
        Effect.gen(function* () {
          yield* server.eventSink.write({
            events: [
              threadCreated({
                id: "grace-inside",
                projectId: "acme-app",
                spaceId: acme,
                ownerUserId: grace.userId,
              }),
            ],
          });
          // The orchestration without the Hub's config (as in a test of it, or a slim host).
          const services = yield* Layer.build(
            layerOrchestration({
              ...server,
              services: Context.omit(ServerConfigModule.ServerConfig)(server.services) as never,
            }),
          );
          const orchestrator = Context.get(services, Orchestrator.OrchestratorV2);
          const set = yield* orchestrator
            .dispatch({
              type: "thread.metadata.update",
              commandId: CommandId.make("inside-no-config"),
              threadId: ThreadId.make("grace-inside"),
              worktreePath: "/work/acme-app/packages/x",
            } as never)
            .pipe(CommandActor.actAs(grace.userId), Effect.result);
          assert.isTrue(Result.isSuccess(set));
        }),
      ),
    );

    it.effect("two Spaces racing for the same new folder: only one Project takes it", () =>
      withTeam(({ server, acme, globex, grace, linus }) =>
        Effect.gen(function* () {
          const contested = server.newProjectFolder("contested");
          const create = (cookie: string, spaceId: string, id: string) =>
            server.request("/api/projects/mutate", {
              cookie,
              body: {
                type: "project.create",
                commandId: `race-${id}`,
                projectId: `race-${id}`,
                title: id,
                workspaceRoot: contested,
                createWorkspaceRootIfMissing: true,
                spaceId,
              },
            });
          const [first, second] = yield* Effect.all(
            [create(grace.cookie, acme, "acme"), create(linus.cookie, globex, "globex")],
            { concurrency: "unbounded" },
          );
          assert.deepEqual(
            [first.status, second.status].filter((status) => status === 200),
            [200],
          );
          const rows = yield* server.sql<{ count: number }>`
            SELECT COUNT(*) AS count FROM projection_projects WHERE workspace_root = ${contested}
          `;
          assert.equal(rows[0]?.count, 1);
        }),
      ),
    );

    it.effect(
      "a recorded root counts only if today's rule passes: a Member's old Project at /, a Thread's unchecked folder",
      () =>
        withTeam(({ server, acme, grace }) =>
          Effect.gen(function* () {
            // Recorded before the rule: Grace's Project at the Hub's root, and Threads whose
            // folders nobody checked (a machine that was removed, a move to the Hub that kept it).
            yield* server.sql`
              INSERT INTO projection_projects (project_id, title, workspace_root, scripts_json,
                created_at, updated_at, space_id, owner_user_id)
              VALUES ('grace-root', 'grace-root', '/', '[]', '2026-01-01T00:00:00.000Z',
                '2026-01-01T00:00:00.000Z', ${acme}, ${grace.userId})
            `;
            yield* server.eventSink.write({
              events: [
                threadCreated({
                  id: "grace-unplaced",
                  projectId: "acme-app",
                  spaceId: acme,
                  ownerUserId: grace.userId,
                  worktreePath: "/home/owner/private",
                }),
                threadCreated({
                  id: "grace-moved",
                  projectId: "acme-app",
                  spaceId: acme,
                  ownerUserId: grace.userId,
                  worktreePath: "/srv/other-machine/app",
                }),
              ],
            });
            yield* server.sql`
              UPDATE orchestration_v2_projection_threads SET active_environment_id = 'hub'
              WHERE thread_id = 'grace-moved'
            `;
            const spaceVisibility = Context.get(server.services, SpaceVisibility.SpaceVisibility);
            const graceSees = yield* spaceVisibility.of(grace.userId);
            for (const directory of ["/etc", "/home/owner/private", "/srv/other-machine/app"]) {
              assert.isFalse(
                yield* spaceVisibility.mayReadDirectory(graceSees, directory),
                `read ${directory}`,
              );
              assert.isFalse(
                yield* spaceVisibility.mayUseDirectory(graceSees, grace.userId, directory),
                `use ${directory}`,
              );
            }
            // The Owner's Project stays a root for its Members.
            assert.isTrue(yield* spaceVisibility.mayReadDirectory(graceSees, "/work/acme-app/src"));
            // A call on the Thread's own folder, with no folder named, is refused too.
            const asGrace = yield* connect(server, grace.userId);
            const read = yield* asGrace[WS_METHODS.projectsReadFile]({
              threadId: "grace-unplaced",
              cwd: "/home/owner/private",
              relativePath: "id_ed25519",
            } as never).pipe(Effect.flip);
            assert.equal((read as { readonly _tag?: string })._tag, "SpaceResourceNotFoundError");
          }),
        ),
    );

    it.effect(
      "a monorepo Project's Thread works only in its own part of a worktree, whoever's it is",
      () =>
        withTeam(({ server, owner, acme, globex, grace }) =>
          Effect.gen(function* () {
            const fs = yield* FileSystem.FileSystem;
            const path = yield* Path.Path;
            const repo = yield* fs.makeTempDirectoryScoped({ prefix: "t3-roots-mono-" });
            const elsewhere = yield* fs.makeTempDirectoryScoped({ prefix: "t3-roots-mono-wt-" });
            yield* fs.makeDirectory(path.join(repo, ".git", "worktrees", "b-feature"), {
              recursive: true,
            });
            const worktree = path.join(elsewhere, "b-feature");
            for (const part of ["packages/a", "packages/b"]) {
              yield* fs.makeDirectory(path.join(repo, part), { recursive: true });
              yield* fs.makeDirectory(path.join(worktree, part), { recursive: true });
            }
            yield* fs.writeFileString(
              path.join(worktree, ".git"),
              `gitdir: ${path.join(repo, ".git", "worktrees", "b-feature")}
`,
            );
            yield* fs.writeFileString(
              path.join(repo, ".git", "worktrees", "b-feature", "gitdir"),
              `${worktree}/.git
`,
            );
            for (const [id, part, spaceId] of [
              ["mono-a", "packages/a", acme],
              ["mono-b", "packages/b", globex],
            ] as const) {
              const created = yield* server.request("/api/projects/mutate", {
                cookie: owner,
                body: {
                  type: "project.create",
                  commandId: `create-${id}`,
                  projectId: id,
                  title: id,
                  workspaceRoot: path.join(repo, part),
                  spaceId,
                },
              });
              assert.equal(created.status, 200);
            }
            yield* server.eventSink.write({
              events: [
                threadCreated({
                  id: "grace-mono",
                  projectId: "mono-a",
                  spaceId: acme,
                  ownerUserId: grace.userId,
                  worktreePath: worktree,
                }),
              ],
            });
            const spaceVisibility = Context.get(server.services, SpaceVisibility.SpaceVisibility);
            const graceSees = yield* spaceVisibility.of(grace.userId);
            assert.isTrue(
              yield* spaceVisibility.mayReadDirectory(graceSees, path.join(worktree, "packages/a")),
            );
            assert.isFalse(
              yield* spaceVisibility.mayReadDirectory(graceSees, path.join(worktree, "packages/b")),
            );
            assert.isFalse(
              yield* spaceVisibility.mayUseDirectory(
                graceSees,
                grace.userId,
                path.join(worktree, "packages/b"),
              ),
            );
          }),
        ),
    );
  });

  it.effect("terminals work only on one's own Thread or a draft one holds", () =>
    withTeam(({ server, grace, ada }) =>
      Effect.gen(function* () {
        const asGrace = yield* connectWriter(server, grace.userId);
        const asAda = yield* connectWriter(server, ada.userId);
        // Typing goes to a shell the Hub admitted: each is opened first, where the door lets it.
        const write = (client: Writer, threadId: string) =>
          client[WS_METHODS.terminalOpen]({
            threadId,
            terminalId: "t",
            cwd: "/work/acme-app",
          } as never).pipe(
            Effect.ignore,
            Effect.andThen(
              client[WS_METHODS.terminalWrite]({ threadId, terminalId: "t", data: "ls" } as never),
            ),
            Effect.result,
          );
        const owners = yield* write(asGrace, "acme-thread");
        assert.isTrue(Result.isFailure(owners) && owners.failure._tag === "SpaceActionDeniedError");
        assert.isTrue(Result.isSuccess(yield* write(asGrace, "grace-thread")));
        // Grace's draft is hers: to Ada it looks like it does not exist.
        assert.isTrue(Result.isSuccess(yield* write(asGrace, "grace-draft")));
        const adas = yield* write(asAda, "grace-draft");
        assert.isTrue(Result.isFailure(adas) && adas.failure._tag === "SpaceResourceNotFoundError");
      }),
    ),
  );

  it.effect(
    "an agent on a machine bound to one Space acts only there, with its User's rights in it",
    () =>
      withTeam(({ server, acme, globex }) =>
        Effect.gen(function* () {
          const services = yield* Layer.build(layerOrchestration(server));
          const orchestrator = Context.get(services, Orchestrator.OrchestratorV2);
          const [ownerRow] = yield* server.sql<{ userId: string }>`
            SELECT user_id AS "userId" FROM users WHERE is_owner = 1
          `;
          const ownerId = UserId.make(ownerRow!.userId);
          // The Owner's agent in Acme's Sandbox, whose token any agent there could read.
          const inAcme: McpInvocationContext.McpInvocationScope = {
            environmentId: EnvironmentId.make(`sandbox:${acme}`),
            requestNamespace: "acme-agent",
            thread: undefined,
            client: undefined,
            capabilities: new Set(["orchestration"]),
            issuedAt: 1,
            userId: ownerId,
            spaceLimit: SpaceId.make(acme),
          };
          const archive = (threadId: string) =>
            orchestrator
              .dispatch({
                type: "thread.archive",
                commandId: CommandId.make(`limited-archive-${threadId}`),
                threadId: ThreadId.make(threadId),
              })
              .pipe(
                Effect.provideService(McpInvocationContext.McpInvocationContext, inAcme),
                Effect.result,
                Effect.map((result) =>
                  Result.isSuccess(result)
                    ? "archived"
                    : String((result.failure.cause as { _tag?: string } | undefined)?._tag),
                ),
              );
          // The Owner's own Personal space and another Organization are out of reach, as missing.
          assert.equal(yield* archive("legacy-thread"), "SpaceResourceNotFoundError");
          assert.equal(yield* archive("globex-thread"), "SpaceResourceNotFoundError");
          assert.equal(yield* archive("acme-thread"), "archived");
          // Nor creates elsewhere.
          const created = yield* server.projects
            .create({
              commandId: CommandId.make("limited-create"),
              projectId: ProjectId.make("limited-project"),
              title: "limited",
              workspaceRoot: "/srv/limited",
              spaceId: SpaceId.make(globex),
            })
            .pipe(
              Effect.provideService(McpInvocationContext.McpInvocationContext, inAcme),
              Effect.flip,
            );
          assert.include(created.message, "works only in the Space of the machine");
          // Every Space action passes the same check: none on another Space, no Project move out.
          const directory = Context.get(server.services, SpaceDirectory.SpaceDirectory);
          const limited = <A, E>(effect: Effect.Effect<A, E>) =>
            effect.pipe(
              Effect.provideService(McpInvocationContext.McpInvocationContext, inAcme),
              Effect.result,
              Effect.map(Result.isSuccess),
            );
          assert.isFalse(
            yield* limited(directory.authorize(ownerId, "space.view", SpaceId.make(globex))),
          );
          assert.isTrue(
            yield* limited(directory.authorize(ownerId, "space.view", SpaceId.make(acme))),
          );
          assert.isFalse(
            yield* limited(
              server.projects.move({
                commandId: CommandId.make("limited-move"),
                projectId: ProjectId.make("acme-app"),
                spaceId: SpaceId.make(globex),
              }),
            ),
          );
          // Within Acme it keeps the Owner's rights: it works Acme's Projects.
          const spaceVisibility = Context.get(server.services, SpaceVisibility.SpaceVisibility);
          const workable = yield* spaceVisibility.workableProjectIds(
            { all: false, spaceIds: [SpaceId.make(acme)] },
            ownerId,
            [ProjectId.make("acme-app")],
          );
          assert.isTrue(workable.has(ProjectId.make("acme-app")));
          const ownerless = yield* spaceVisibility.workableProjectIds(
            { all: false, spaceIds: [SpaceId.make(acme)] },
            undefined,
            [ProjectId.make("acme-app")],
          );
          assert.isTrue(ownerless.has(ProjectId.make("acme-app")));
        }),
      ),
  );

  it.effect("guest links are an Admin's, only in Organizations", () =>
    withTeam(({ server, grace, ada }) =>
      Effect.gen(function* () {
        const services = yield* Layer.build(layerOrchestration(server));
        const orchestrator = Context.get(services, Orchestrator.OrchestratorV2);
        const open = (actor: UserId, threadId: string) =>
          orchestrator
            .dispatch({
              type: "thread.guest-share.open",
              commandId: CommandId.make(`share-${actor}-${threadId}`),
              threadId: ThreadId.make(threadId),
              shareId: GuestShareId.make(`share-${actor}`),
              host: "https://hub.example.com",
              expiresAt: "2026-11-06T00:00:00.000Z",
            } as never)
            .pipe(CommandActor.actAs(actor), Effect.result);
        const members = yield* open(grace.userId, "grace-thread");
        assert.equal(
          Result.isFailure(members) ? SpaceDirectory.spaceRefusalMessage(members.failure) : null,
          "Only an Admin can create guest links, and only in an Organization.",
        );
        const admins = yield* open(ada.userId, "grace-thread");
        assert.isTrue(Result.isSuccess(admins));
        // Nothing is shared from a Personal space, not even by the Owner.
        const [ownerRow] = yield* server.sql<{ userId: string }>`
          SELECT user_id AS "userId" FROM users WHERE is_owner = 1
        `;
        const personal = yield* open(UserId.make(ownerRow!.userId), "legacy-thread");
        assert.isTrue(Result.isFailure(personal));
        // Off the WebSocket too (MCP, agents), a hidden Thread fails exactly like a missing one.
        const archive = (threadId: string) =>
          orchestrator
            .dispatch({
              type: "thread.archive",
              commandId: CommandId.make(`archive-${threadId}`),
              threadId: ThreadId.make(threadId),
            })
            .pipe(
              CommandActor.actAs(grace.userId),
              Effect.flip,
              Effect.map((error) => error.cause),
            );
        assert.deepEqual(yield* archive("globex-thread"), yield* archive("no-such-thread"));
      }),
    ),
  );
  it.effect("not even the Owner continues someone else's Thread or works its live session", () =>
    withTeam(({ server, grace }) =>
      Effect.gen(function* () {
        const [ownerRow] = yield* server.sql<{ userId: string }>`
          SELECT user_id AS "userId" FROM users WHERE is_owner = 1
        `;
        const asOwner = yield* connectWriter(server, UserId.make(ownerRow!.userId));
        const sent = yield* dispatch(asOwner, {
          type: "message.dispatch",
          threadId: "grace-thread",
          messageId: MessageId.make("owner-speaks"),
          text: "Hi",
          attachments: [],
          dispatchMode: { type: "queue_after_active" },
          createdBy: "user",
          creationSource: "web",
        });
        assert.equal(
          refusal(sent),
          "Only the person who started this Thread can continue it. Start a new Thread to build on it.",
        );
        // The Owner still archives it.
        assert.isTrue(
          Result.isSuccess(
            yield* dispatch(asOwner, { type: "thread.archive", threadId: "grace-thread" }),
          ),
        );
        // An MCP app acts in the Thread's live session, so it is Grace's alone.
        const app = yield* asOwner[WS_METHODS.mcpAppsCallTool]({
          threadId: ThreadId.make("grace-thread"),
          itemId: "item",
          name: "tool",
          arguments: {},
        } as never).pipe(Effect.flip);
        assert.equal(app._tag, "SpaceActionDeniedError");
        const asGrace = yield* connectWriter(server, grace.userId);
        // Its model context may not name a Thread she cannot see either.
        const context = yield* asGrace[WS_METHODS.mcpAppsUpdateModelContext]({
          threadId: ThreadId.make("grace-thread"),
          itemId: "item",
          conversationThreadId: ThreadId.make("globex-thread"),
        } as never).pipe(Effect.flip);
        assert.equal(context._tag, "SpaceResourceNotFoundError");
      }),
    ),
  );

  it.effect("viewers open a Thread; only its creator or an Admin organizes it", () =>
    withTeam(({ server, gus, ada }) =>
      Effect.gen(function* () {
        const asGus = yield* connectWriter(server, gus.userId);
        const asAda = yield* connectWriter(server, ada.userId);
        const visit = yield* dispatch(asGus, {
          type: "thread.visit",
          threadId: "grace-thread",
          visitedAt: "2026-11-05T00:00:00.000Z",
        });
        assert.isTrue(Result.isSuccess(visit));
        assert.match(
          refusal(yield* dispatch(asGus, { type: "thread.pin", threadId: "grace-thread" })) ?? "",
          /Only its creator or an Admin/,
        );
        assert.isTrue(
          Result.isSuccess(
            yield* dispatch(asAda, { type: "thread.pin", threadId: "grace-thread" }),
          ),
        );
      }),
    ),
  );

  it.effect("a command id replays only for the User who sent it", () =>
    withTeam(({ server, grace, ada }) =>
      Effect.gen(function* () {
        const asGrace = yield* connectWriter(server, grace.userId);
        const asAda = yield* connectWriter(server, ada.userId);
        // Both may archive grace-thread, so only the replay rule tells them apart.
        const pin = (client: Writer) =>
          client[ORCHESTRATION_V2_WS_METHODS.dispatchCommand]({
            type: "thread.archive",
            commandId: CommandId.make("shared-id"),
            threadId: ThreadId.make("grace-thread"),
          } as never).pipe(Effect.result);
        assert.isTrue(Result.isSuccess(yield* pin(asGrace)));
        assert.isTrue(Result.isSuccess(yield* pin(asGrace)));
        assert.isTrue(Result.isFailure(yield* pin(asAda)));
      }),
    ),
  );

  it.effect("terminals open only in folders the User may work in", () =>
    withTeam(({ server, grace, gus }) =>
      Effect.gen(function* () {
        const asGrace = yield* connectWriter(server, grace.userId);
        const asGus = yield* connectWriter(server, gus.userId);
        const open = (client: Writer, threadId: string, cwd: string) =>
          client[WS_METHODS.terminalOpen]({ threadId, terminalId: "t", cwd } as never).pipe(
            Effect.result,
          );
        const outcome = (result: Result.Result<unknown, unknown>) =>
          Result.isSuccess(result) ? "opened" : (result.failure as { _tag: string })._tag;
        // A Member works in her team's Projects, not in another Organization's.
        assert.equal(outcome(yield* open(asGrace, "grace-draft", "/work/acme-app")), "opened");
        assert.equal(
          outcome(yield* open(asGrace, "grace-draft", "/work/globex-app/src")),
          "SpaceActionDeniedError",
        );
        // A Guest works only in their own Threads' folders.
        assert.equal(
          outcome(yield* open(asGus, "gus-draft", "/work/acme-app")),
          "SpaceActionDeniedError",
        );
      }),
    ),
  );

  it.effect("a file call that names a Thread keeps to who may see and work that Thread", () =>
    withTeam(({ server, ada }) =>
      Effect.gen(function* () {
        const asAda = yield* connectWriter(server, ada.userId);
        const refusal = (result: Result.Result<unknown, unknown>) =>
          Result.isSuccess(result) ? "ran" : (result.failure as { _tag: string })._tag;
        // An Admin sees grace-thread but saves only in a Thread of her own.
        const saved = yield* asAda[WS_METHODS.projectsWriteFile]({
          cwd: "/work/acme-app",
          relativePath: "notes.md",
          contents: "x",
          threadId: "grace-thread",
        } as never).pipe(Effect.result);
        assert.equal(refusal(saved), "SpaceActionDeniedError");
        // A Thread in a Space she cannot see answers like a missing one.
        const read = yield* asAda[WS_METHODS.projectsReadFile]({
          cwd: "/work/globex-app",
          relativePath: "README.md",
          threadId: "globex-thread",
        } as never).pipe(Effect.result);
        assert.equal(refusal(read), "SpaceResourceNotFoundError");
      }),
    ),
  );

  it.effect("a copy read (unmasked) needs what a save needs, not only what a read does", () =>
    withTeam(({ server, ada, gus }) =>
      Effect.gen(function* () {
        const outcome = <A, E, R>(call: Effect.Effect<A, E, R>) =>
          call.pipe(
            Effect.flip,
            Effect.map((error) => (error as { readonly _tag: string })._tag),
            Effect.catchCause(() => Effect.succeed("reached")),
          );
        const asGus = yield* connectWriter(server, gus.userId);
        const asAda = yield* connectWriter(server, ada.userId);
        const read = (client: Writer, input: Record<string, unknown>) =>
          outcome(
            client[WS_METHODS.projectsReadFile]({ relativePath: "README.md", ...input } as never),
          );
        // A Guest reads the team's Project, but works only in their own Threads' folders.
        assert.notEqual(
          yield* read(asGus, { cwd: "/work/acme-app" }),
          "SpaceResourceNotFoundError",
        );
        assert.equal(
          yield* read(asGus, { cwd: "/work/acme-app", forCopy: true }),
          "SpaceResourceNotFoundError",
        );
        // An Admin who sees another User's Thread reads it, but copies only from her own.
        assert.equal(
          yield* read(asAda, { cwd: "/work/acme-app", threadId: "grace-thread", forCopy: true }),
          "SpaceActionDeniedError",
        );
      }),
    ),
  );

  it.effect(
    "a copy read (unmasked) is refused to a session that may read files but not write them",
    () =>
      withTeam(({ server, grace }) =>
        Effect.gen(function* () {
          const message = <A, E, R>(call: Effect.Effect<A, E, R>) =>
            call.pipe(
              Effect.flip,
              Effect.map((error) => String((error as { readonly message?: unknown }).message)),
              Effect.catchCause(() => Effect.succeed("reached")),
            );
          // Every scope a writer holds but filesystem:write.
          const readOnly = yield* connectWriter(server, grace.userId, [
            AuthOrchestrationReadScope,
            AuthOrchestrationOperateScope,
            AuthTerminalReadScope,
            AuthTerminalOperateScope,
            AuthFilesystemReadScope,
          ]);
          const writer = yield* connectWriter(server, grace.userId);
          const copy = (client: Writer) =>
            message(
              client[WS_METHODS.projectsReadFile]({
                cwd: "/work/acme-app",
                relativePath: "README.md",
                forCopy: true,
              } as never),
            );
          // Her team's Project: a read-only session reads it masked, but never as it is on disk.
          assert.equal(yield* copy(readOnly), "Copying files needs permission to write files.");
          // A writer passes both the Space rule and the scope: the read itself answers.
          assert.notInclude(
            [
              "Copying files needs permission to write files.",
              "That Project or Thread does not exist.",
            ],
            yield* copy(writer),
          );
        }),
      ),
  );

  it.effect(
    "a file call with no Thread, or a draft's, keeps to folders of Spaces the User sees",
    () =>
      withTeam(({ server, ada }) =>
        Effect.gen(function* () {
          const asAda = yield* connectWriter(server, ada.userId);
          // The refusal's tag, or "reached" once the call got past the guard to the file services
          // (which these tests do not run).
          const outcome = <A, E, R>(call: Effect.Effect<A, E, R>) =>
            call.pipe(
              Effect.flip,
              Effect.map((error) => (error as { readonly _tag: string })._tag),
              Effect.catchCause(() => Effect.succeed("reached")),
            );
          const read = (cwd: string, threadId?: string) =>
            outcome(
              asAda[WS_METHODS.projectsReadFile]({
                cwd,
                relativePath: "README.md",
                ...(threadId === undefined ? {} : { threadId }),
              } as never),
            );
          // Another Organization's Project answers like a missing one, with no Thread or a draft's,
          // which run on the Hub's own copy of the folder.
          assert.equal(yield* read("/work/globex-app"), "SpaceResourceNotFoundError");
          assert.equal(
            yield* read("/work/globex-app/src", "ada-draft"),
            "SpaceResourceNotFoundError",
          );
          const written = yield* outcome(
            asAda[WS_METHODS.projectsWriteFile]({
              cwd: "/work/globex-app",
              relativePath: "notes.md",
              contents: "x",
            } as never),
          );
          assert.equal(written, "SpaceResourceNotFoundError");
          // Her own team's Project gets past the guard.
          assert.notEqual(yield* read("/work/acme-app"), "SpaceResourceNotFoundError");
          assert.notEqual(yield* read("/work/acme-app", "ada-draft"), "SpaceResourceNotFoundError");
        }),
      ),
  );

  it.effect(
    "with no Thread, a file named by its own path, a link out of the Project, or a browse keep to the User's Spaces",
    () =>
      withTeam(({ server, ada }) =>
        Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem;
          const path = yield* Path.Path;
          // The two Projects on disk, Acme's with a link committed into Globex's checkout.
          const root = yield* fs.makeTempDirectoryScoped({ prefix: "t3-space-folders-" });
          const acmeRoot = path.join(root, "acme-app");
          const globexRoot = path.join(root, "globex-app");
          yield* fs.makeDirectory(acmeRoot);
          yield* fs.makeDirectory(globexRoot);
          yield* fs.writeFileString(path.join(globexRoot, "README.md"), "globex\n");
          yield* fs.symlink(globexRoot, path.join(acmeRoot, "vendor"));
          yield* server.sql`
            UPDATE projection_projects SET workspace_root = ${acmeRoot} WHERE project_id = 'acme-app'
          `;
          yield* server.sql`
            UPDATE projection_projects SET workspace_root = ${globexRoot}
            WHERE project_id = 'globex-app'
          `;
          const asAda = yield* connectWriter(server, ada.userId);
          const outcome = <A, E, R>(call: Effect.Effect<A, E, R>) =>
            call.pipe(
              Effect.flip,
              Effect.map((error) => (error as { readonly _tag: string })._tag),
              Effect.catchCause(() => Effect.succeed("reached")),
            );
          const read = (cwd: string, relativePath: string) =>
            outcome(asAda[WS_METHODS.projectsReadFile]({ cwd, relativePath } as never));
          const browse = (partialPath: string) =>
            outcome(asAda[WS_METHODS.filesystemBrowse]({ partialPath } as never));
          const hidden = "SpaceResourceNotFoundError";
          // A file outside her Spaces, named by its own path or by home.
          assert.equal(yield* read(acmeRoot, path.join(globexRoot, "README.md")), hidden);
          assert.equal(yield* read(acmeRoot, "~/.ssh/id_ed25519"), hidden);
          // A link in her Project to another Space's checkout.
          assert.equal(yield* read(path.join(acmeRoot, "vendor"), "README.md"), hidden);
          // Browsing the Hub's disk outside her Projects.
          assert.equal(yield* browse(`${root}/`), hidden);
          assert.equal(yield* browse(`${globexRoot}/`), hidden);
          assert.equal(yield* browse("~/"), hidden);
          // A link followed by `..` (the kernel goes through the link, a lexical check does not).
          assert.equal(yield* read(acmeRoot, `${acmeRoot}/vendor/../globex-app/README.md`), hidden);
          // A browse that is not explicitly relative (resolved against the server's own folder),
          // and folders named relative to nothing or to home.
          assert.equal(
            yield* outcome(
              asAda[WS_METHODS.filesystemBrowse]({ partialPath: "src/", cwd: acmeRoot } as never),
            ),
            hidden,
          );
          assert.equal(yield* read("acme-app", "README.md"), hidden);
          assert.equal(yield* read("~", "README.md"), hidden);
          // A Thread on the Hub machine runs there too: her team's Thread, another Space's folder.
          assert.equal(
            yield* outcome(
              asAda[WS_METHODS.projectsReadFile]({
                cwd: globexRoot,
                relativePath: "README.md",
                threadId: "acme-thread",
              } as never),
            ),
            hidden,
          );
          // Deleted, a Thread on the Hub machine still runs its calls there.
          yield* server.sql`
            UPDATE orchestration_v2_projection_threads SET deleted_at = '2026-11-01T00:00:00.000Z'
            WHERE thread_id = 'acme-child'
          `;
          assert.equal(
            yield* outcome(
              asAda[WS_METHODS.projectsReadFile]({
                cwd: globexRoot,
                relativePath: "README.md",
                threadId: "acme-child",
              } as never),
            ),
            hidden,
          );
          // A browse ending in `.` lists its parent.
          assert.equal(yield* browse(`${acmeRoot}/.`), hidden);
          // Git on another Space's folder.
          const git = (method: "vcs.listRefs", cwd: string) =>
            outcome(
              (asAda as unknown as Record<string, (input: unknown) => Effect.Effect<unknown>>)[
                method
              ]!({ cwd }),
            );
          assert.equal(yield* git(WS_METHODS.vcsListRefs, globexRoot), hidden);
          assert.notEqual(yield* git(WS_METHODS.vcsListRefs, acmeRoot), hidden);
          // File chips: only the paths she may not read answer nothing.
          const metadata = yield* asAda[WS_METHODS.filesystemGetMetadata]({
            paths: [path.join(acmeRoot, "README.md"), path.join(globexRoot, "README.md"), "~/x"],
          } as never);
          assert.deepEqual((metadata as { readonly entries: ReadonlyArray<unknown> }).entries, [
            { kind: "file" },
            null,
            null,
          ]);
          // Her own Project's files and folders get past the guard.
          assert.notEqual(yield* read(acmeRoot, "README.md"), hidden);
          assert.notEqual(
            yield* outcome(
              asAda[WS_METHODS.filesystemBrowse]({ partialPath: "./", cwd: acmeRoot } as never),
            ),
            hidden,
          );
          assert.notEqual(yield* read(acmeRoot, path.join(acmeRoot, "README.md")), hidden);
          assert.notEqual(yield* browse(`${acmeRoot}/`), hidden);
        }).pipe(Effect.provide(NodeServices.layer)),
      ),
  );

  it.effect("answering a secret request is the Thread creator's, refused before storing", () =>
    withTeam(({ server, gus }) =>
      Effect.gen(function* () {
        const asGus = yield* connectWriter(server, gus.userId);
        const answered = yield* asGus[WS_METHODS.secretsAnswerRequest]({
          threadId: ThreadId.make("grace-thread"),
          turnItemId: "item",
          answer: { type: "save", secret: "hunter2" },
        } as never).pipe(Effect.flip);
        assert.equal((answered as { reason?: string }).reason, "not_permitted");
      }),
    ),
  );

  // Live: the shell tail batches deltas on a wall-clock window.
  it.live(
    "every Member has her Personal space from the start; her open connection shows what she adds",
    () =>
      withHub(({ server, owner, grace, linus }) =>
        Effect.gen(function* () {
          // Only the Owner lists Users; no Installation permission is left to grant.
          assert.equal(
            (yield* server.request("/api/installation/users", { cookie: linus.cookie })).status,
            403,
          );
          const gone = yield* server.request(
            `/api/installation/users/${grace.userId}/permissions`,
            { cookie: owner, body: { permission: "environments.registerOwn", granted: true } },
          );
          assert.equal(gone.status, 404);
          const users = yield* server.request("/api/installation/users", { cookie: owner });
          assert.deepInclude(users.body.users as ReadonlyArray<unknown>, {
            id: grace.userId,
            displayName: "grace",
            loginName: "grace",
            isOwner: false,
            status: "active",
            installationPermissions: [],
          });

          const path = yield* Path.Path;
          const projectsRoot = projectsRootOf(
            path,
            Context.get(server.services, ServerConfigModule.ServerConfig).baseDir,
          );
          // A Member's Projects go in new folders of the Hub's Projects folder.
          const createNotes = (id: string) =>
            server.request("/api/projects/mutate", {
              cookie: grace.cookie,
              body: {
                type: "project.create",
                commandId: `create-${id}`,
                projectId: id,
                title: id,
                workspaceRoot: path.join(projectsRoot, id),
              },
            });
          const spaceIds = (cookie: string) =>
            server
              .request("/api/spaces", { cookie })
              .pipe(
                Effect.map((response) =>
                  (response.body.spaces as ReadonlyArray<{ id: string }>).map((space) => space.id),
                ),
              );
          const personal = `personal:${grace.userId}`;
          assert.include(yield* spaceIds(grace.cookie), personal);

          // Grace's open shell, synchronized before anything changes.
          const client = yield* connect(server, grace.userId);
          const items = yield* Queue.unbounded<OrchestrationV2ShellStreamItem>();
          yield* client[ORCHESTRATION_V2_WS_METHODS.subscribeShell]({
            requestCompletionMarker: true,
          }).pipe(
            Stream.runForEach((item) => Queue.offer(items, item)),
            Effect.forkScoped,
          );
          while ((yield* Queue.take(items)).kind !== "synchronized");

          const notes = yield* createNotes("notes");
          assert.equal(notes.status, 200);
          assert.equal(notes.body.spaceId, personal);
          // The same connection shows it, with no resubscribe.
          for (let item = yield* Queue.take(items); ; item = yield* Queue.take(items)) {
            if (item.kind === "project.updated" && item.project.id === "notes") break;
            if (item.kind === "snapshot" && shellIds(item.snapshot).projects.includes("notes"))
              break;
          }

          // The Owner reads every Personal space; another Member reads none but her own.
          const projectIds = (cookie: string) =>
            server
              .request("/api/projects", { cookie })
              .pipe(
                Effect.map((response) =>
                  (response.body.projects as ReadonlyArray<{ id: string }>).map(
                    (project) => project.id,
                  ),
                ),
              );
          assert.include(yield* projectIds(owner), "notes");
          // Her Space itself is listed to the Owner only while Platform turns that on (#27).
          assert.notInclude(yield* spaceIds(owner), personal);
          yield* server.request("/api/installation/platform-settings", {
            cookie: owner,
            body: { listOthersPersonalSpaces: true },
          });
          assert.include(yield* spaceIds(owner), personal);
          assert.notInclude(yield* projectIds(linus.cookie), "notes");
          assert.notInclude(yield* spaceIds(linus.cookie), personal);
        }),
      ),
  );

  it.effect("the Owner's Users endpoints need the access scopes, not just the Owner", () =>
    withHub(({ server }) =>
      Effect.gen(function* () {
        const [ownerRow] = yield* server.sql<{ userId: string }>`
          SELECT user_id AS "userId" FROM users WHERE is_owner = 1
        `;
        // A narrowed session of the Owner's, such as a read-only client paired by the Owner.
        const narrow = yield* server.sessions.issue({
          method: "browser-session-cookie",
          subject: "user-sign-in",
          userId: UserId.make(ownerRow!.userId),
          scopes: ["orchestration:read"],
        });
        const cookie = `${server.sessions.cookieName}=${narrow.token}`;
        assert.equal((yield* server.request("/api/installation/users", { cookie })).status, 403);
      }),
    ),
  );

  it.effect("naming someone else's Personal space answers like naming a missing one", () =>
    withHub(({ server, grace, linus }) =>
      Effect.gen(function* () {
        const create = (spaceId: string) =>
          server
            .request("/api/projects/mutate", {
              cookie: grace.cookie,
              body: {
                type: "project.create",
                commandId: `probe-${spaceId}`,
                projectId: `probe-${spaceId}`,
                title: "probe",
                workspaceRoot: "/work/probe",
                spaceId,
              },
            })
            .pipe(
              Effect.map((response) => {
                const { traceId: _traceId, ...body } = response.body;
                return [response.status, JSON.stringify(body).replaceAll(spaceId, "<space>")];
              }),
            );
        assert.deepEqual(
          yield* create(`personal:${linus.userId}`),
          yield* create("personal:no-such-user"),
        );
      }),
    ),
  );

  it.effect(
    "disabling a User ends her Personal space's streams and closes its folders; the Owner only reads it",
    () =>
      withTeam(({ server, owner, grace }) =>
        Effect.gen(function* () {
          const disable = () =>
            server.request(`/api/installation/users/${grace.userId}/status`, {
              cookie: owner,
              body: { status: "disabled" },
            });
          // Her own Project in the Hub's Projects folder, and a Thread in it.
          const notesRoot = server.newProjectFolder("grace-notes");
          yield* server.sql`
            INSERT INTO projection_projects (project_id, title, workspace_root, scripts_json,
              created_at, updated_at, space_id, owner_user_id)
            VALUES ('grace-notes', 'grace-notes', ${notesRoot}, '[]', '2026-01-01T00:00:00.000Z',
              '2026-01-01T00:00:00.000Z', ${`personal:${grace.userId}`}, ${grace.userId})
          `;
          yield* server.eventSink.write({
            events: [
              threadCreated({
                id: "notes-thread",
                projectId: "grace-notes",
                spaceId: `personal:${grace.userId}`,
                ownerUserId: grace.userId,
                worktreePath: `${notesRoot}/notes`,
              }),
            ],
          });
          const visibility = Context.get(server.services, SpaceVisibility.SpaceVisibility);
          const mayUseNotes = Effect.flatMap(visibility.of(grace.userId), (seen) =>
            visibility.mayUseDirectory(seen, grace.userId, `${notesRoot}/notes`),
          );
          assert.isTrue(yield* mayUseNotes);

          // The Owner reads it but changes nothing in it.
          const services = yield* Layer.build(layerOrchestration(server));
          const orchestrator = Context.get(services, Orchestrator.OrchestratorV2);
          const [ownerRow] = yield* server.sql<{ userId: string }>`
            SELECT user_id AS "userId" FROM users WHERE is_owner = 1
          `;
          const archived = yield* orchestrator
            .dispatch({
              type: "thread.archive",
              commandId: CommandId.make("owner-archive-notes"),
              threadId: ThreadId.make("notes-thread"),
            })
            .pipe(CommandActor.actAs(UserId.make(ownerRow!.userId)), Effect.result);
          assert.isTrue(Result.isFailure(archived));

          // A stream the middleware let open on that Thread, such as its command output.
          const viewer = yield* SpaceVisibility.CurrentViewer.pipe(
            Effect.provide(
              SpaceVisibility.layerCurrentViewer.pipe(
                Layer.provide(
                  Layer.succeed(EnvironmentAuthenticatedPrincipal, {
                    sessionId: AuthSessionId.make("session-grace"),
                    subject: "user-sign-in",
                    userId: grace.userId,
                    method: "browser-session-cookie",
                    scopes: new Set([AuthOrchestrationReadScope]),
                  } as never),
                ),
                Layer.provide(Layer.succeedContext(server.services)),
              ),
            ),
          );
          const open = yield* Stream.never.pipe(
            untilAccessLost(
              ORCHESTRATION_V2_WS_METHODS.subscribeCommandOutput,
              { threadId: "notes-thread", itemId: "item-1" },
              viewer,
              visibility,
              grace.userId,
              (lost) => Effect.fail(lost),
            ),
            Stream.runDrain,
            Effect.flip,
            Effect.forkScoped,
          );

          assert.equal((yield* disable()).status, 200);
          assert.equal((yield* Fiber.join(open))._tag, "SpaceResourceNotFoundError");
          assert.isFalse(yield* mayUseNotes);
        }),
      ),
  );

  it.effect("once an Owner exists, a request with no User changes nothing", () =>
    withTeam(({ server }) =>
      Effect.gen(function* () {
        const anonymous = yield* connectWriter(server, undefined);
        // It sees no Space, so the Thread is missing to it before any command is decided.
        const archived = yield* dispatch(anonymous, {
          type: "thread.archive",
          threadId: "acme-thread",
        });
        assert.isTrue(
          Result.isFailure(archived) &&
            (archived.failure as { readonly _tag: string })._tag === "SpaceResourceNotFoundError",
        );
      }),
    ),
  );

  it.effect("the server's own work starts nothing in an archived Organization", () =>
    withTeam(({ server, owner, acme }) =>
      Effect.gen(function* () {
        const orchestrator = yield* Orchestrator.OrchestratorV2;
        assert.equal(
          (yield* server.request(`/api/spaces/${acme}/archive`, { body: {}, cookie: owner }))
            .status,
          200,
        );
        // A recovery or continuation worker resuming a Thread acts as no User.
        const resumed = yield* orchestrator
          .dispatch({
            type: "message.dispatch",
            commandId: CommandId.make("server-resumes"),
            threadId: ThreadId.make("grace-thread"),
            messageId: MessageId.make("server-resume-message"),
            text: "Continue",
            attachments: [],
            dispatchMode: { type: "queue_after_active" },
            createdBy: "user",
            creationSource: "web",
          } as never)
          .pipe(Effect.flip);
        assert.equal(resumed._tag, "OrchestratorCommandRejectedError");
        assert.match(String((resumed as { cause?: unknown }).cause), /archived/);
      }).pipe(Effect.provide(layerOrchestration(server))),
    ),
  );

  it.effect("once its deletion started, an Organization is not restored", () =>
    withHub(({ server, owner, acme }) =>
      Effect.gen(function* () {
        assert.equal(
          (yield* server.request(`/api/spaces/${acme}/archive`, { body: {}, cookie: owner }))
            .status,
          200,
        );
        // A deletion cut short (a crash, or a restore racing it) left the mark behind.
        yield* server.sql`
          UPDATE spaces SET deleting_at = '2026-11-02T00:00:00.000Z' WHERE space_id = ${acme}
        `;
        const restored = yield* server.request(`/api/spaces/${acme}/restore`, {
          body: {},
          cookie: owner,
        });
        assert.equal(restored.status, 403);
        assert.equal(
          restored.body.message,
          "This Organization is being deleted. Delete it again to finish.",
        );
        // A Project-level scheduled task goes with the Organization.
        yield* server.sql`
          INSERT INTO scheduled_tasks (task_id, title, prompt, enabled, schedule_json, project_id,
            workspace_strategy_json, model_selection_json, runtime_mode, interaction_mode,
            created_by, creation_source, created_at, updated_at, last_run_status, run_count)
          VALUES ('acme-task', 'Check in', 'Check', 1, '{"type":"interval","everyMs":60000}',
            'acme-app', '{"type":"root"}', '{"instanceId":"codex","model":"gpt-5"}',
            'full-access', 'default', 'user', 'web', '2026-11-01T00:00:00.000Z',
            '2026-11-01T00:00:00.000Z', 'never', 0)
        `;
        assert.equal(
          (yield* server.request(`/api/spaces/${acme}/delete`, { body: {}, cookie: owner })).status,
          200,
        );
        const tasks = yield* server.sql`SELECT task_id FROM scheduled_tasks`;
        assert.deepEqual(tasks, []);
      }),
    ),
  );

  it.effect("while a Project moves, nothing is created or started in it", () =>
    withTeam(({ server, acme, ada }) =>
      Effect.gen(function* () {
        yield* server.eventSink.write({
          events: [
            threadCreated({
              id: "ada-thread",
              projectId: "acme-app",
              spaceId: acme,
              ownerUserId: "ada",
            }),
          ],
        });
        const spaces = Context.get(server.services, SpaceDirectory.SpaceDirectory);
        const during = yield* spaces.whileProjectMoves(
          ProjectId.make("acme-app"),
          Effect.all([
            spaces
              .claimCreation({
                action: "thread.create",
                actorUserId: ada.userId,
                projectId: ProjectId.make("acme-app"),
              })
              .pipe(Effect.flip),
            spaces.workBlocked(ThreadId.make("ada-thread")),
          ]),
        );
        assert.equal(
          during[0].message,
          "This Project is moving to another Space. Try again in a moment.",
        );
        // The orchestrator refuses any start in such a Thread, whoever asks.
        assert.equal(during[1], "project-moving");
        assert.isUndefined(yield* spaces.workBlocked(ThreadId.make("ada-thread")));
      }),
    ),
  );

  it.effect("a move restamps only Threads whose Space the mover may move them out of", () =>
    withTeam(({ server, globex, ada }) =>
      Effect.gen(function* () {
        // A Thread of Acme's Project stamped with Globex, which Ada does not run.
        yield* server.eventSink.write({
          events: [threadCreated({ id: "stray", projectId: "acme-app", spaceId: globex })],
        });
        const [acmeSpace] = yield* server.sql<{ spaceId: string }>`
          SELECT space_id AS "spaceId" FROM projection_projects WHERE project_id = 'acme-app'
        `;
        const sameSpace = yield* server.request("/api/projects/mutate", {
          cookie: ada.cookie,
          body: {
            type: "project.move",
            commandId: "move-in-place",
            projectId: "acme-app",
            spaceId: acmeSpace!.spaceId,
          },
        });
        assert.notEqual(sameSpace.status, 200);
        const [stray] = yield* server.sql<{ spaceId: string }>`
          SELECT space_id AS "spaceId" FROM orchestration_v2_projection_threads
          WHERE thread_id = 'stray'
        `;
        assert.equal(stray?.spaceId, globex);
      }),
    ),
  );

  // A User's shell over WebSocket, and the next authoritative snapshot it is sent.
  const watchShell = Effect.fn(function* (
    server: Effect.Success<typeof serveAuthHttp>,
    userId: UserId,
  ) {
    const client = yield* connect(server, userId);
    const items = yield* Queue.unbounded<OrchestrationV2ShellStreamItem>();
    yield* client[ORCHESTRATION_V2_WS_METHODS.subscribeShell]({
      requestCompletionMarker: true,
    }).pipe(
      Stream.runForEach((item) => Queue.offer(items, item)),
      Effect.forkScoped,
    );
    return items;
  });
  /** Skips deltas and enrichment refreshes until a snapshot shows exactly `expected`. */
  const snapshotShowing = Effect.fn(function* (
    items: Queue.Queue<OrchestrationV2ShellStreamItem>,
    expected: { readonly projects: ReadonlyArray<string>; readonly threads: ReadonlyArray<string> },
  ) {
    for (;;) {
      const item = yield* Queue.take(items);
      if (item.kind !== "snapshot") continue;
      const shown = shellIds(item.snapshot);
      if (JSON.stringify(shown) === JSON.stringify(expected)) return shown;
    }
  });
  const spaceNamesOf = (server: Effect.Success<typeof serveAuthHttp>, cookie: string) =>
    server
      .request("/api/spaces", { cookie })
      .pipe(
        Effect.map((response) =>
          (response.body.spaces as ReadonlyArray<{ name: string; archived?: boolean }>).map(
            (space) => `${space.name}${space.archived === true ? " (archived)" : ""}`,
          ),
        ),
      );

  // Live: the shell tail batches deltas on a wall-clock window.
  it.live(
    "archiving an Organization hides it from its Members at once and stops new work; restore brings it back",
    () =>
      withHub(({ server, owner, acme, grace }) =>
        Effect.gen(function* () {
          const lifecycle = (action: "archive" | "restore" | "delete", cookie: string) =>
            server.request(`/api/spaces/${acme}/${action}`, { body: {}, cookie });
          const acmeWork = { projects: ["acme-app"], threads: ["acme-child", "acme-thread"] };
          const shell = yield* watchShell(server, grace.userId);
          yield* snapshotShowing(shell, acmeWork);

          // Only the Owner archives.
          const byMember = yield* lifecycle("archive", grace.cookie);
          assert.equal(byMember.status, 403);
          assert.equal(
            byMember.body.message,
            "Only the Owner archives, restores or deletes an Organization.",
          );

          const archived = yield* lifecycle("archive", owner);
          assert.equal(archived.status, 200);
          // The Owner keeps it, marked archived; Grace's open shell reloads without it.
          assert.include(yield* spaceNamesOf(server, owner), "Acme (archived)");
          yield* snapshotShowing(shell, { projects: [], threads: [] });
          assert.notInclude(yield* spaceNamesOf(server, grace.cookie), "Acme");
          // To her it no longer exists, so she cannot restore it either.
          const restoreByMember = yield* lifecycle("restore", grace.cookie);
          assert.equal(restoreByMember.body.message, "That Organization does not exist.");

          // Nothing new starts in it, not even from the Owner.
          const created = yield* server.request("/api/projects/mutate", {
            cookie: owner,
            body: {
              type: "project.create",
              commandId: "create-in-archived",
              projectId: "late-app",
              title: "late-app",
              workspaceRoot: "/work/late-app",
              spaceId: acme,
            },
          });
          assert.equal(created.status, 403);
          // Archiving twice changes nothing.
          assert.equal((yield* lifecycle("archive", owner)).status, 200);

          assert.equal((yield* lifecycle("restore", owner)).status, 200);
          yield* snapshotShowing(shell, acmeWork);
          assert.include(yield* spaceNamesOf(server, grace.cookie), "Acme");
          assert.include(yield* spaceNamesOf(server, owner), "Acme");
        }),
      ),
  );

  it.effect("an Organization is deleted for good only once archived, with everything in it", () =>
    withHub(({ server, owner, acme, grace }) =>
      Effect.gen(function* () {
        const lifecycle = (action: "archive" | "delete", cookie: string) =>
          server.request(`/api/spaces/${acme}/${action}`, { body: {}, cookie });
        // A pending Invitation, which goes with the Organization.
        yield* server.request(`/api/spaces/${acme}/invitations`, {
          body: { role: "member" },
          cookie: owner,
        });

        const early = yield* lifecycle("delete", owner);
        assert.equal(early.status, 403);
        assert.equal(
          early.body.message,
          "Archive the Organization before deleting it permanently.",
        );
        assert.equal((yield* lifecycle("archive", owner)).status, 200);

        const deleted = yield* lifecycle("delete", owner);
        assert.equal(deleted.status, 200);
        assert.notInclude(
          (deleted.body.spaces as ReadonlyArray<{ name: string }>).map((space) => space.name),
          "Acme",
        );
        // Its Projects and Threads went through their delete paths; Globex's work stays.
        const shell = yield* server.request("/api/orchestration/shell", { cookie: owner });
        assert.deepEqual(shellIds(shell.body as never), {
          projects: ["globex-app", "legacy-app"],
          threads: ["globex-thread", "legacy-thread"],
        });
        const [left] = yield* server.sql<{
          memberships: number;
          invitations: number;
          spaces: number;
        }>`
          SELECT
            (SELECT COUNT(*) FROM space_memberships WHERE space_id = ${acme}) AS memberships,
            (SELECT COUNT(*) FROM space_invitations WHERE space_id = ${acme}) AS invitations,
            (SELECT COUNT(*) FROM spaces WHERE space_id = ${acme}) AS spaces
        `;
        assert.deepEqual(left, { memberships: 0, invitations: 0, spaces: 0 });
        assert.equal(yield* isSignedIn(server, grace.cookie), true);
        assert.equal(
          (yield* lifecycle("delete", owner)).body.message,
          "That Organization does not exist.",
        );
      }),
    ),
  );

  const runEvent = (threadId: string, status: "running" | "completed") => {
    const at = DateTime.makeUnsafe("2026-11-01T00:01:00.000Z");
    const id = ThreadId.make(threadId);
    const runId = RunId.make(`run-${threadId}`);
    const nodeId = NodeId.make(`node-${threadId}`);
    const instanceId = ProviderInstanceId.make("codex");
    return {
      id: EventId.make(`run-${threadId}-${status}`),
      type: status === "running" ? "run.created" : "run.updated",
      threadId: id,
      runId,
      nodeId,
      driver: ProviderDriverKind.make("codex"),
      occurredAt: at,
      payload: {
        id: runId,
        threadId: id,
        ordinal: 1,
        providerInstanceId: instanceId,
        modelSelection: { instanceId, model: "gpt-5" },
        providerThreadId: null,
        userMessageId: MessageId.make(`message-${threadId}`),
        rootNodeId: nodeId,
        activeAttemptId: null,
        status,
        requestedAt: at,
        startedAt: at,
        completedAt: status === "running" ? null : at,
        checkpointId: null,
        contextHandoffId: null,
      },
    } as const;
  };

  // Live: the shell tail batches deltas on a wall-clock window.
  it.live(
    "a Project moves only for an Admin of both Spaces, never while a Thread runs, and its Threads and viewers follow",
    () =>
      withTeam(({ server, owner, globex, grace, linus, ada }) =>
        Effect.gen(function* () {
          const spaces = Context.get(server.services, SpaceDirectory.SpaceDirectory);
          let moves = 0;
          const move = (cookie: string, spaceId: string) =>
            server.request("/api/projects/mutate", {
              cookie,
              body: {
                type: "project.move",
                commandId: `move-${(moves += 1)}`,
                projectId: "acme-app",
                spaceId,
              },
            });
          // Ada runs Acme but is not in Globex, which answers like a Space that does not exist.
          const hidden = yield* move(ada.cookie, globex);
          const missing = yield* move(ada.cookie, "no-such-space");
          assert.equal(hidden.status, 400);
          const { traceId: _hiddenTrace, ...hiddenBody } = hidden.body;
          const { traceId: _missingTrace, ...missingBody } = missing.body;
          assert.deepEqual([hidden.status, hiddenBody], [missing.status, missingBody]);
          // As a Member of Globex she still may not; nor may Grace, a Member of Acme.
          yield* joinOrganization(server, globex, "ada", "member");
          yield* spaces.changed;
          const asMember = yield* move(ada.cookie, globex);
          assert.equal(asMember.status, 403);
          assert.match(String(asMember.body.message), /Admin where it is and where it goes/);
          assert.equal((yield* move(grace.cookie, globex)).status, 400);
          yield* server.sql`
            UPDATE space_memberships SET role = 'admin' WHERE space_id = ${globex} AND user_id = 'ada'
          `;
          yield* spaces.changed;

          // A running Thread blocks the move, and the message says which.
          yield* server.eventSink.write({ events: [runEvent("acme-thread", "running")] as never });
          const blocked = yield* move(ada.cookie, globex);
          assert.equal(blocked.status, 409);
          assert.equal(
            blocked.body.message,
            'Stop the running Threads of this Project before moving it: "acme-thread".',
          );
          yield* server.eventSink.write({
            events: [runEvent("acme-thread", "completed")] as never,
          });

          const graceShell = yield* watchShell(server, grace.userId);
          const linusShell = yield* watchShell(server, linus.userId);
          const acmeWork = {
            projects: ["acme-app"],
            threads: ["acme-child", "acme-thread", "grace-thread"],
          };
          yield* snapshotShowing(graceShell, acmeWork);
          yield* snapshotShowing(linusShell, {
            projects: ["globex-app"],
            threads: ["globex-thread"],
          });

          const moved = yield* move(ada.cookie, globex);
          assert.equal(moved.status, 200);
          assert.equal(moved.body.spaceId, globex);
          // Every Thread follows, the unstamped child too.
          const threadSpaces = yield* server.sql<{ threadId: string; spaceId: string | null }>`
            SELECT thread_id AS "threadId", space_id AS "spaceId"
            FROM orchestration_v2_projection_threads WHERE project_id = 'acme-app'
            ORDER BY thread_id
          `;
          assert.deepEqual(
            threadSpaces.map((row) => row.spaceId),
            threadSpaces.map(() => globex),
          );
          // Acme's viewers lose it live; Globex's gain it.
          yield* snapshotShowing(graceShell, { projects: [], threads: [] });
          yield* snapshotShowing(linusShell, {
            projects: ["acme-app", "globex-app"],
            threads: ["acme-child", "acme-thread", "globex-thread", "grace-thread"],
          });

          // Not even the Owner moves it into someone else's Personal space.
          const intoPersonal = yield* move(owner, `personal:${grace.userId}`);
          assert.equal(intoPersonal.status, 403);
          assert.equal(
            intoPersonal.body.message,
            "This is someone else's Personal space: you can read it but not change anything in it.",
          );
        }),
      ),
  );

  describe("the Installation as a whole is its Owner's", () => {
    const ownerUserId = (server: Effect.Success<typeof serveAuthHttp>) =>
      server.sql<{ userId: string }>`SELECT user_id AS "userId" FROM users WHERE is_owner = 1`.pipe(
        Effect.map((rows) => UserId.make(rows[0]!.userId)),
      );
    type Client = Effect.Success<ReturnType<typeof connect>>;
    // The refusal's message (or tag), or "reached" once the call got past the guard to the
    // services, which these tests leave unused.
    const outcome = <A, E, R>(call: Effect.Effect<A, E, R>) =>
      call.pipe(
        Effect.flip,
        Effect.map((error) => {
          const failure = error as {
            readonly _tag: string;
            readonly message?: string;
            readonly detail?: unknown;
          };
          if (typeof failure.detail === "string") return failure.detail;
          return failure._tag === "SpaceActionDeniedError"
            ? (failure.message ?? failure._tag)
            : failure._tag;
        }),
        Effect.catchCause(() => Effect.succeed("reached")),
      );

    it.effect(
      "a Member or an Admin, even with every scope, reaches no process, setting, provider or device of the Hub",
      () =>
        withTeam(({ server, grace, ada }) =>
          Effect.gen(function* () {
            const handled: Array<string> = [];
            const record = (name: string) =>
              Effect.sync(() => {
                handled.push(name);
                return {} as never;
              });
            const services = Layer.mergeAll(
              Layer.mock(ProcessDiagnostics.ProcessDiagnostics)({
                read: record("processes"),
                signal: () => record("signal"),
              }),
              Layer.mock(DeviceService.DeviceService)({
                configure: () => record("deviceConfigure"),
                action: () => record("deviceAction"),
                retryHost: () => record("retryHost"),
              }),
              Layer.mock(ProviderAuthService.ProviderAuthService)({
                start: () => record("providerAuth"),
              }),
            );
            const calls = (client: Client) => ({
              processes: client[WS_METHODS.serverGetProcessDiagnostics]({}),
              signal: client[WS_METHODS.serverSignalProcess]({
                pid: 4242,
                startTimeMs: 0,
                signal: "SIGKILL",
              } as never),
              traces: client[WS_METHODS.serverGetTraceDiagnostics]({}),
              settings: client[WS_METHODS.serverUpdateSettings]({
                patch: { defaultRuntimeMode: "full-access" },
              } as never),
              keybinding: client[WS_METHODS.serverUpsertKeybinding]({
                key: "mod+shift+k",
                command: "terminal.toggle",
              } as never),
              providerAuth: client[WS_METHODS.providerAuthStart]({
                instanceId: ProviderInstanceId.make("codex"),
              }),
              deviceConfigure: client[WS_METHODS.deviceConfigure]({ enabled: true }),
              deviceAction: client[WS_METHODS.deviceAction]({
                deviceId: "phone",
                type: "setAppearance",
                value: "dark",
              } as never),
              retryHost: client[WS_METHODS.deviceList]({ retryHostId: "lab" } as never),
            });
            for (const userId of [grace.userId, ada.userId]) {
              const client = yield* connect(server, userId, services, AuthStandardClientScopes);
              for (const [name, call] of Object.entries(calls(client)) as Array<
                [string, Effect.Effect<unknown, object>]
              >) {
                assert.deepEqual(
                  [name, yield* outcome(call)],
                  [name, INSTALLATION_OWNER_ONLY_MESSAGE],
                );
              }
            }
            assert.deepEqual(handled, []);
            // The Owner reaches every one of them.
            const asOwner = yield* connect(
              server,
              yield* ownerUserId(server),
              services,
              AuthStandardClientScopes,
            );
            for (const [name, call] of Object.entries(calls(asOwner)) as Array<
              [string, Effect.Effect<unknown, object>]
            >) {
              assert.notDeepEqual(
                [name, yield* outcome(call)],
                [name, INSTALLATION_OWNER_ONLY_MESSAGE],
              );
            }
            assert.includeMembers(handled, [
              "processes",
              "signal",
              "deviceConfigure",
              "deviceAction",
              "retryHost",
              "providerAuth",
            ]);
          }),
        ),
    );

    it.effect("an asset URL serves only Hub files from folders the User may read", () =>
      withTeam(({ server, owner, acme, grace, ada, gus }) =>
        Effect.gen(function* () {
          const asset = (client: Client, resource: Record<string, unknown>) =>
            outcome(client[WS_METHODS.assetsCreateUrl]({ resource } as never));
          const refused = "SpaceResourceNotFoundError";
          const outside = [
            { _tag: "media-file", threadId: "grace-thread", path: "/etc/ssh/ssh_host_rsa_key" },
            { _tag: "media-file", threadId: "grace-thread", path: "/work/acme-app/../../etc/x" },
            // Relative paths that climb out of the Thread's folder or name a home.
            {
              _tag: "media-file",
              threadId: "grace-thread",
              path: "../../../../home/owner/.ssh/id_ed25519",
            },
            { _tag: "media-file", threadId: "grace-thread", path: "~/.ssh/id_ed25519" },
            { _tag: "media-file", threadId: "grace-thread", path: "..\\..\\secrets.png" },
            { _tag: "draft-workspace-file", cwd: "/", path: "etc/passwd" },
            { _tag: "draft-workspace-file", cwd: "/work/acme-app", path: "../globex-app/.env" },
            { _tag: "workspace-download", cwd: "/work/globex-app", paths: ["src"] },
            { _tag: "workspace-download", cwd: "/work/acme-app", paths: ["docs", "../globex-app"] },
            { _tag: "workspace-download", cwd: "/", paths: ["etc"] },
            { _tag: "project-favicon", cwd: "/work/globex-app" },
            { _tag: "github-media", cwd: "/work/globex-app", url: "https://example.com/a.png" },
          ];
          const inside = [
            { _tag: "media-file", threadId: "grace-thread", path: "/work/acme-app/shot.png" },
            { _tag: "draft-workspace-file", cwd: "/work/acme-app", path: "docs/shot.png" },
            { _tag: "workspace-download", cwd: "/work/acme-app", paths: ["docs", "src"] },
          ];
          for (const userId of [grace.userId, ada.userId, gus.userId]) {
            const client = yield* connect(server, userId, Layer.empty, AuthStandardClientScopes);
            for (const resource of outside) {
              assert.deepEqual(
                [userId, resource, yield* asset(client, resource)],
                [userId, resource, refused],
              );
            }
            for (const resource of inside) {
              assert.notEqual(yield* asset(client, resource), refused);
            }
          }
          const asOwner = yield* connect(
            server,
            yield* ownerUserId(server),
            Layer.empty,
            AuthStandardClientScopes,
          );
          assert.notEqual(yield* asset(asOwner, outside[0]!), refused);
          // An icon the Owner pointed outside the Project is no way out of it for a Member.
          const pointed = yield* server.request("/api/projects/mutate", {
            cookie: owner,
            body: {
              type: "project.update",
              commandId: "acme-icon-outside",
              projectId: "acme-app",
              faviconPath: "/etc/ssh/host.png",
            },
          });
          assert.equal(pointed.status, 200);
          const asGrace = yield* connect(
            server,
            grace.userId,
            Layer.empty,
            AuthStandardClientScopes,
          );
          assert.equal(
            yield* asset(asGrace, { _tag: "project-favicon", cwd: "/work/acme-app" }),
            "AssetWorkspaceContextNotFoundError",
          );
          // Nor an icon inside a Project that links out of it; a name merely holding ".." is fine.
          const fs = yield* FileSystem.FileSystem;
          const nodePath = yield* Path.Path;
          const iconRoot = yield* fs.makeTempDirectoryScoped({ prefix: "t3-icon-project-" });
          const outsideRoot = yield* fs.makeTempDirectoryScoped({ prefix: "t3-icon-outside-" });
          yield* fs.writeFileString(nodePath.join(outsideRoot, "secret.png"), "secret");
          yield* fs.makeDirectory(nodePath.join(iconRoot, "linked"));
          yield* fs.makeDirectory(nodePath.join(iconRoot, "plain"));
          yield* fs.symlink(
            nodePath.join(outsideRoot, "secret.png"),
            nodePath.join(iconRoot, "linked", "icon.png"),
          );
          yield* fs.writeFileString(nodePath.join(iconRoot, "plain", "logo..png"), "logo");
          const iconProject = (faviconPath: string, id: string) =>
            Effect.gen(function* () {
              yield* server.request("/api/projects/mutate", {
                cookie: owner,
                body: {
                  type: "project.create",
                  commandId: `icon-create-${id}`,
                  projectId: `icon-${id}`,
                  title: id,
                  workspaceRoot: nodePath.join(iconRoot, id),
                  createWorkspaceRootIfMissing: true,
                  spaceId: acme,
                },
              });
              yield* server.request("/api/projects/mutate", {
                cookie: owner,
                body: {
                  type: "project.update",
                  commandId: `icon-set-${id}`,
                  projectId: `icon-${id}`,
                  faviconPath,
                },
              });
              return nodePath.join(iconRoot, id);
            });
          const linked = yield* iconProject("icon.png", "linked");
          const plain = yield* iconProject("logo..png", "plain");
          assert.equal(
            yield* asset(asGrace, { _tag: "project-favicon", cwd: linked }),
            "AssetWorkspaceContextNotFoundError",
          );
          assert.notEqual(
            yield* asset(asGrace, { _tag: "project-favicon", cwd: plain }),
            "AssetWorkspaceContextNotFoundError",
          );
        }),
      ),
    );

    it.effect(
      "a Guest reads a Project's pull requests but changes none; Members and Admins do",
      () =>
        withTeam(({ server, grace, ada, gus }) =>
          Effect.gen(function* () {
            const ref = { projectId: "acme-app", repository: "acme/app", number: 7 };
            const merge = (client: Client) =>
              outcome(
                client[WS_METHODS.pullRequestsRunAction]({ ...ref, action: "merge" } as never),
              );
            const read = (client: Client) =>
              outcome(client[WS_METHODS.pullRequestsDetail](ref as never));
            const refused =
              "Only Members and Admins of this Project's Space can change its pull requests or issues.";
            const asGus = yield* connect(server, gus.userId, Layer.empty, AuthStandardClientScopes);
            assert.equal(yield* merge(asGus), refused);
            assert.notEqual(yield* read(asGus), "SpaceResourceNotFoundError");
            for (const userId of [grace.userId, ada.userId]) {
              const client = yield* connect(server, userId, Layer.empty, AuthStandardClientScopes);
              assert.notEqual(yield* merge(client), refused);
            }
            // Another Space's Project answers like a missing one.
            const asGrace = yield* connect(
              server,
              grace.userId,
              Layer.empty,
              AuthStandardClientScopes,
            );
            assert.equal(
              yield* outcome(
                asGrace[WS_METHODS.pullRequestsRunAction]({
                  ...ref,
                  projectId: "globex-app",
                  action: "merge",
                } as never),
              ),
              "SpaceResourceNotFoundError",
            );
          }),
        ),
    );

    it.effect(
      "a session that names no User, once an Owner exists, reaches nothing of the Installation and sees no Space",
      () =>
        withTeam(({ server }) =>
          Effect.gen(function* () {
            const userless = yield* connect(
              server,
              undefined,
              Layer.empty,
              AuthStandardClientScopes,
            );
            assert.equal(
              yield* outcome(userless[WS_METHODS.serverGetProcessDiagnostics]({})),
              INSTALLATION_OWNER_ONLY_MESSAGE,
            );
            assert.equal(
              yield* outcome(
                userless[WS_METHODS.assetsCreateUrl]({
                  resource: {
                    _tag: "media-file",
                    threadId: "acme-thread",
                    path: "/work/acme-app/shot.png",
                  },
                } as never),
              ),
              "SpaceResourceNotFoundError",
            );
          }),
        ),
    );

    it.effect("a Member's session holds none of the Installation's scopes; the Owner's all", () =>
      withTeam(({ server, owner, grace }) =>
        Effect.gen(function* () {
          const permissions = (cookie: string) =>
            server
              .request("/api/auth/session", { cookie })
              .pipe(Effect.map((response) => response.body.permissions as ReadonlyArray<string>));
          const graceHolds = yield* permissions(grace.cookie);
          assert.include(graceHolds, AuthOrchestrationOperateScope);
          for (const scope of AuthInstallationScopes) assert.notInclude(graceHolds, scope);
          const ownerHolds = yield* permissions(owner);
          for (const scope of AuthInstallationScopes) assert.include(ownerHolds, scope);
          // A Member's pairing link hands on what the Member holds, no more.
          const link = yield* server.request("/api/auth/pairing-token", {
            cookie: grace.cookie,
            body: {},
          });
          assert.equal(link.status, 200);
          const linked = yield* server.sql<{ scopes: string }>`
            SELECT scopes FROM auth_pairing_links WHERE user_id = ${grace.userId}
          `;
          assert.lengthOf(linked, 1);
          for (const scope of AuthInstallationScopes) {
            assert.notInclude(linked[0]!.scopes, scope);
          }
        }),
      ),
    );

    it.effect(
      "a Member clones only into folders where they may work, and sees and cancels only their clones",
      () =>
        withTeam(({ server, grace, linus }) =>
          Effect.gen(function* () {
            const path = yield* Path.Path;
            const tracker = yield* ProjectCloneTracker.make.pipe(
              Effect.provideService(SourceControlRepositoryService.SourceControlRepositoryService, {
                prepareClone: (input: { readonly destinationPath: string }) =>
                  Effect.succeed({
                    destinationPath: input.destinationPath,
                    remoteUrl: "https://example.com/acme/app.git",
                    cloneUrl: "https://example.com/acme/app.git",
                    repository: null,
                  }),
                cloneRepository: () => Effect.never,
                discardClone: () => Effect.void,
              } as never),
            );
            const services = Layer.mergeAll(
              Layer.succeed(ProjectCloneTracker.ProjectCloneTracker, tracker),
              Layer.mock(ProjectService.ProjectService)({
                create: () => Effect.succeed({} as never),
              }),
            );
            const as = (userId: UserId) =>
              connect(server, userId, services, AuthStandardClientScopes);
            const asOwner = yield* as(yield* ownerUserId(server));
            const asGrace = yield* as(grace.userId);
            const asLinus = yield* as(linus.userId);
            const clone = (client: Client, projectId: string, destinationPath: string) =>
              outcome(
                client[WS_METHODS.projectCloneStart]({
                  projectId: ProjectId.make(projectId),
                  title: projectId,
                  remoteUrl: "https://example.com/acme/app.git",
                  destinationPath,
                  createdAt: "2026-11-01T00:00:00.000Z",
                } as never),
              );
            const refused = CLONE_DESTINATION_REFUSED;
            // Outside her team's Projects and the Hub's Projects folder: refused, a direct clone too.
            assert.equal(yield* clone(asGrace, "grace-etc", "/etc/cron.d/app"), refused);
            assert.equal(
              yield* clone(asGrace, "grace-globex", "/work/globex-app/vendor/app"),
              refused,
            );
            assert.equal(yield* clone(asGrace, "grace-tilde", "~/app"), refused);
            assert.equal(
              yield* outcome(
                asGrace[WS_METHODS.sourceControlCloneRepository]({
                  remoteUrl: "https://example.com/acme/app.git",
                  destinationPath: "/home/someone/app",
                } as never),
              ),
              refused,
            );
            // In the Hub's Projects folder it starts as a new Project.
            assert.equal(
              yield* clone(asGrace, "grace-clone", path.join(process.cwd(), "grace-clone-target")),
              "reached",
            );
            // Inside her team's Project a plain clone starts, but not one that becomes a Project:
            // that folder is no Project root of hers, and she is told so before anything runs.
            assert.equal(
              yield* clone(asGrace, "grace-vendor", "/work/acme-app/vendor/lib"),
              PROJECT_FOLDER_REFUSED,
            );
            assert.equal(
              yield* outcome(
                asGrace[WS_METHODS.sourceControlCloneRepository]({
                  remoteUrl: "https://example.com/acme/app.git",
                  destinationPath: "/work/acme-app/vendor/lib",
                } as never),
              ),
              "reached",
            );
            assert.equal(yield* clone(asOwner, "owner-clone", "/srv/owner-clone"), "reached");
            const seen = (client: Client) =>
              client[WS_METHODS.subscribeProjectClones]({}).pipe(
                Stream.runHead,
                Effect.map((head) =>
                  Option.getOrElse(head, () => [])
                    .map((snapshot) => snapshot.projectId)
                    .toSorted(),
                ),
              );
            assert.deepEqual(yield* seen(asGrace), ["grace-clone"]);
            assert.deepEqual(yield* seen(asLinus), []);
            assert.deepEqual(yield* seen(asOwner), ["grace-clone", "owner-clone"]);
            // Nor does anyone but her (or the Owner) cancel hers.
            const cancel = (client: Client, projectId: string) =>
              client[WS_METHODS.projectCloneCancel]({ projectId: ProjectId.make(projectId) });
            assert.deepEqual(yield* cancel(asLinus, "grace-clone"), { applied: false });
            assert.deepEqual(yield* cancel(asGrace, "owner-clone"), { applied: false });
            assert.deepEqual(yield* cancel(asGrace, "grace-clone"), { applied: true });
          }),
        ),
    );

    it.effect(
      "in the Hub's Projects folder a Member clones only into a new folder no Project holds, asked again on retry",
      () =>
        withTeam(({ server, grace, globex }) =>
          Effect.gen(function* () {
            const fs = yield* FileSystem.FileSystem;
            const path = yield* Path.Path;
            const projects = yield* fs.makeTempDirectoryScoped({ prefix: "t3-clone-root-" });
            const elsewhere = yield* fs.makeTempDirectoryScoped({ prefix: "t3-clone-elsewhere-" });
            yield* fs.makeDirectory(path.join(projects, "existing"));
            yield* fs.symlink(elsewhere, path.join(projects, "link"));
            // Another Organization's Project kept in the shared folder.
            yield* server.sql`
              INSERT INTO projection_projects (project_id, title, workspace_root, scripts_json, created_at, updated_at, space_id)
              VALUES ('globex-shared', 'globex-shared', ${path.join(projects, "globex-shared")}, '[]',
                '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z', ${globex})
            `;
            const tracker = yield* ProjectCloneTracker.make.pipe(
              Effect.provideService(SourceControlRepositoryService.SourceControlRepositoryService, {
                prepareClone: (input: { readonly destinationPath: string }) =>
                  Effect.succeed({
                    destinationPath: input.destinationPath,
                    remoteUrl: "https://example.com/acme/app.git",
                    cloneUrl: "https://example.com/acme/app.git",
                    repository: null,
                  }),
                cloneRepository: () =>
                  Effect.fail(
                    new SourceControlRepositoryError({
                      operation: "cloneRepository",
                      provider: SourceControlProviderKind.make("unknown"),
                      detail: "offline",
                    }),
                  ),
                discardClone: () => Effect.void,
              } as never),
            );
            const asGrace = yield* connect(
              server,
              grace.userId,
              Layer.mergeAll(
                Layer.succeed(ProjectCloneTracker.ProjectCloneTracker, tracker),
                Layer.mock(ProjectService.ProjectService)({
                  create: () => Effect.succeed({} as never),
                }),
                Layer.mock(ManagedProjectFolders.ManagedProjectFolders)({
                  namedProjectsRoot: projects,
                }),
              ),
              AuthStandardClientScopes,
            );
            const clone = (projectId: string, destinationPath: string) =>
              outcome(
                asGrace[WS_METHODS.projectCloneStart]({
                  projectId: ProjectId.make(projectId),
                  title: projectId,
                  remoteUrl: "https://example.com/acme/app.git",
                  destinationPath,
                  createdAt: "2026-11-01T00:00:00.000Z",
                } as never),
              );
            for (const [id, destination] of [
              ["existing", path.join(projects, "existing")],
              ["nested", path.join(projects, "new", "app")],
              ["held", path.join(projects, "globex-shared")],
              ["inside-held", path.join(projects, "globex-shared", ".claude")],
              ["through-link", path.join(projects, "link", "app")],
              ["the-link", path.join(projects, "link")],
            ] as const) {
              assert.deepEqual(
                [id, yield* clone(id, destination)],
                [id, CLONE_DESTINATION_REFUSED],
              );
            }
            // A new folder right in it starts; its git run fails here, so it can be retried.
            const target = path.join(projects, "app");
            assert.equal(yield* clone("app", target), "reached");
            yield* tracker.stream.pipe(
              Stream.filter((clones) =>
                clones.some((entry) => entry.projectId === "app" && entry.phase === "failed"),
              ),
              Stream.runHead,
            );
            // Meanwhile a link to elsewhere took the folder's place: the retry is refused.
            yield* fs.symlink(elsewhere, target);
            assert.equal(
              yield* outcome(
                asGrace[WS_METHODS.projectCloneRetry]({ projectId: ProjectId.make("app") }),
              ),
              CLONE_DESTINATION_REFUSED,
            );
          }),
        ),
    );

    it.effect("a Member sees device sessions and details only of Threads she sees", () =>
      withTeam(({ server, grace }) =>
        Effect.gen(function* () {
          const state = {
            sessions: [
              { threadId: "grace-thread", hostId: "local", deviceId: "phone", platform: "ios" },
              { threadId: "globex-thread", hostId: "local", deviceId: "tablet", platform: "ios" },
            ],
            bootingDevices: [{ threadId: "globex-thread", id: "watch" }],
          };
          const devices = Layer.mock(DeviceService.DeviceService)({
            state: Effect.succeed(state as never),
            list: Effect.succeed(state as never),
            detail: (input: { readonly deviceId: string }) =>
              Effect.succeed({ deviceId: input.deviceId } as never),
          });
          const asGrace = yield* connect(server, grace.userId, devices);
          const listed = (yield* asGrace[WS_METHODS.deviceList]({})) as unknown as typeof state;
          assert.deepEqual(
            listed.sessions.map((session) => session.threadId),
            ["grace-thread"],
          );
          assert.deepEqual(listed.bootingDevices, []);
          const detail = (deviceId: string) =>
            outcome(asGrace[WS_METHODS.deviceDetail]({ hostId: "local", deviceId } as never));
          assert.equal(yield* detail("tablet"), "DeviceNotFoundError");
          assert.equal(yield* detail("phone"), "reached");
        }),
      ),
    );

    it.effect("agent sessions to import list only what the User may read", () =>
      withTeam(({ server, grace }) =>
        Effect.gen(function* () {
          const candidate = (path: string, projectId?: string) => ({
            path,
            title: path,
            ...(projectId === undefined ? {} : { projectId: ProjectId.make(projectId) }),
            sources: [],
            threadCount: 1,
            lastActiveAt: null,
            alreadyImported: projectId !== undefined,
          });
          const scanner = Layer.mock(AgentSessionScanner.AgentSessionScanner)({
            scan: Effect.succeed({
              candidates: [
                candidate("/work/acme-app", "acme-app"),
                candidate("/work/acme-app/packages/web"),
                candidate("/work/globex-app", "globex-app"),
                // A Project id she cannot see, though its folder sits inside one she can.
                candidate("/work/acme-app/globex-copy", "globex-app"),
                candidate("/home/owner/secret-project"),
              ],
              scannedAt: "2026-11-01T00:00:00.000Z",
            } as never),
          });
          const paths = (client: Client) =>
            client[WS_METHODS.agentSessionsScan]({}).pipe(
              Effect.map((result) => result.candidates.map((entry) => entry.path)),
            );
          assert.deepEqual(yield* paths(yield* connect(server, grace.userId, scanner)), [
            "/work/acme-app",
            "/work/acme-app/packages/web",
          ]);
          assert.lengthOf(
            yield* paths(yield* connect(server, yield* ownerUserId(server), scanner)),
            5,
          );
        }),
      ),
    );

    it.effect("a pending attachment is deleted only by the User who uploaded it", () =>
      withTeam(({ server, grace, linus }) =>
        Effect.gen(function* () {
          const signer = Layer.mock(AssetSigner.AssetSigner)({
            sign: () => Effect.succeed("signature"),
          });
          const asGrace = yield* connect(server, grace.userId, signer);
          const asLinus = yield* connect(server, linus.userId, signer);
          const upload = yield* asGrace[WS_METHODS.attachmentsCreateUploadUrl]({
            name: "notes.png",
            mimeType: "image/png",
            sizeBytes: 3,
          } as never);
          const removal = (client: Client) =>
            outcome(client[WS_METHODS.attachmentsDelete]({ attachmentId: upload.attachmentId }));
          assert.equal(
            yield* removal(asLinus),
            "Only the person who uploaded this attachment can remove it.",
          );
          assert.equal(yield* removal(asGrace), "reached");
        }),
      ),
    );

    it.effect("of the Hub's listening servers a Member sees and stops only her own Threads'", () =>
      withTeam(({ server, grace }) =>
        Effect.gen(function* () {
          const stopped: Array<number> = [];
          const listed = [
            { pid: 101, terminal: { threadId: "grace-thread", terminalId: "t" } },
            { pid: 102, terminal: { threadId: "acme-thread", terminalId: "t" } },
            { pid: 103, terminal: null },
          ].map(({ pid, terminal }) => ({
            host: "127.0.0.1",
            port: 3000 + pid,
            url: `http://127.0.0.1:${3000 + pid}/`,
            processName: "node",
            pid,
            terminal,
          }));
          const discovery = Layer.mock(PortScanner.PortDiscovery)({
            trackAgent: () => () => undefined,
            retain: Effect.void,
            scan: () => Effect.succeed(listed as never),
            subscribe: () => Effect.void,
            stopServer: (input: { readonly pid: number }) =>
              Effect.sync(() => {
                stopped.push(input.pid);
              }),
          });
          const asGrace = yield* connect(server, grace.userId, discovery);
          const first = yield* asGrace[WS_METHODS.subscribeDiscoveredLocalServers]({}).pipe(
            Stream.runHead,
          );
          assert.deepEqual(
            Option.getOrThrow(first).servers.map((entry) => entry.pid),
            [101],
          );
          const stop = (pid: number) =>
            outcome(asGrace[WS_METHODS.previewStopLocalServer]({ pid, port: 3000 + pid }));
          assert.equal(yield* stop(102), "PreviewStopLocalServerError");
          assert.equal(yield* stop(103), "PreviewStopLocalServerError");
          assert.equal(yield* stop(101), "reached");
          assert.deepEqual(stopped, [101]);
        }),
      ),
    );
  });
});

const workflowTags = [
  WS_METHODS.workflowsGet,
  WS_METHODS.workflowsAnswer,
  WS_METHODS.workflowsResume,
  WS_METHODS.workflowsCancel,
] as const;

const workflowRpcs = WsRpcGroup.omit(
  ...[...WsRpcGroup.requests.keys()].filter(
    (
      tag,
    ): tag is Exclude<
      keyof typeof RpcAuthorization.RPC_REQUIRED_SCOPES,
      (typeof workflowTags)[number]
    > => !(workflowTags as ReadonlyArray<string>).includes(tag),
  ),
);

const workflowRun: WorkflowRun = {
  runId: "run-1",
  workflow: "release",
  version: 1,
  title: "Release 1.2",
  status: "paused",
  detail: "build failed: exit 1",
  result: null,
  pauses: 1,
  retired: false,
  resumesAt: null,
  parentRunId: null,
  parentStep: null,
  startedAt: "2026-11-01T00:00:00.000Z",
  updatedAt: "2026-11-01T00:01:00.000Z",
  endedAt: null,
};

const workflowStep: WorkflowStep = {
  name: "build",
  kind: "step",
  status: "failed",
  attempts: 2,
  detail: "exit 1",
  threadId: null,
  environmentId: null,
  result: null,
  said: null,
  startedAt: "2026-11-01T00:00:10.000Z",
  endedAt: "2026-11-01T00:01:00.000Z",
};

/** A client for the workflow RPCs whose session holds `scopes`; `calls` records what reached the service. */
const makeWorkflowClient = Effect.fn("test.makeWorkflowClient")(function* (
  scopes: ReadonlyArray<AuthEnvironmentScope>,
  calls: Array<unknown>,
) {
  const services = Layer.mergeAll(
    layerUnusedConfigRpcServices,
    Layer.mock(ExternalLauncher.ExternalLauncher)({}),
    Layer.mock(ProviderRegistry.ProviderRegistry)({}),
    Layer.mock(UsageLimitSources.UsageLimitSources)({}),
    Layer.mock(RemoteOpenTargets.RemoteOpenTargets)({}),
    Layer.mock(DirectEndpoints.DirectEndpoints)({}),
    Layer.mock(ManagedProjectFolders.ManagedProjectFolders)({ namedProjectsRoot: "/unused" }),
    Layer.mock(ThreadWorkspaceService.ThreadWorkspaceService)({}),
    Layer.mock(ServerEnvironment.ServerEnvironment)({}),
    Layer.mock(EnvironmentAuth.EnvironmentAuth)({
      // Another client's session beside this one: the answer names only the one that sent it.
      listClientSessions: () =>
        Effect.succeed([
          { current: false, client: { label: "Desktop", deviceType: "desktop" } },
          { current: true, client: { label: "Pixel 9", deviceType: "mobile" } },
        ] as never),
    }),
    Layer.mock(Workflows.Workflows)({
      get: (runId) =>
        runId === workflowRun.runId
          ? Effect.succeed({
              run: workflowRun,
              steps: [workflowStep],
              references: [],
              questions: [],
            })
          : Effect.fail(new Workflows.WorkflowRunNotFoundError({ runId })),
      answer: (runId, name, value, answeredBy) =>
        Effect.sync(() => calls.push({ answer: [runId, name], value, answeredBy })),
      resume: (runId) => Effect.sync(() => calls.push({ resume: runId })),
      cancel: (runId, reason) => Effect.sync(() => calls.push({ cancel: runId, reason })),
    }),
  );
  return yield* RpcTest.makeClient(workflowRpcs).pipe(
    Effect.provide(
      Layer.merge(
        layerWsRpc(yield* ServerBrowser.ServerBrowser, () => Effect.void, {
          secretReferences: true,
        }),
        RpcAuthorization.layer,
      ).pipe(
        Layer.provide(services),
        Layer.provide(
          CurrentPrincipal.layer({
            sessionId: AuthSessionId.make("workflow-test"),
            subject: "workflow-test",
            method: "browser-session-cookie",
            scopes: [...scopes],
          }),
        ),
      ),
    ),
  );
});

const layerWorkflowRpcTest = Layer.mergeAll(
  Layer.fresh(layerOwnerConfigSources),
  Layer.mock(PreviewAutomationBroker.PreviewAutomationBroker)({}),
  Layer.mock(ServerBrowser.ServerBrowser)({}),
);

const acpDriver = ProviderDriverKind.make("acpRegistry");

const acpInstanceId = ProviderInstanceId.make("acpRegistry_test");

const acpProjectId = ProjectId.make("project:acp");

const acpSessionTags = [
  WS_METHODS.serverListAcpRegistrySessions,
  WS_METHODS.serverImportAcpRegistrySession,
  WS_METHODS.serverDeleteAcpRegistrySession,
  WS_METHODS.serverPrepareAcpRegistryAgent,
] as const;

const acpSessionRpcs = WsRpcGroup.omit(
  ...[...WsRpcGroup.requests.keys()].filter(
    (
      tag,
    ): tag is Exclude<
      keyof typeof RpcAuthorization.RPC_REQUIRED_SCOPES,
      (typeof acpSessionTags)[number]
    > => !(acpSessionTags as ReadonlyArray<string>).includes(tag),
  ),
);

/** A client for the ACP Registry RPCs; `calls` records what reached the agent or the catalog. */
const makeAcpRegistryClient = Effect.fn("test.makeAcpRegistryClient")(function* (
  calls: Array<string>,
  options: {
    readonly nativeSessions?: { readonly canList: boolean };
    readonly managedPolicy?: ManagedPolicySummary;
  },
) {
  const scopes = [AuthOrchestrationReadScope, AuthProvidersManageScope];
  const instance = {
    driverKind: acpDriver,
    snapshot: { getSnapshot: Effect.succeed({ nativeSessions: options.nativeSessions }) },
    acpSessionManagement: {
      listSessions: () =>
        Effect.sync(() => calls.push("listSessions")).pipe(
          Effect.as({ sessions: [], nextCursor: null }),
        ),
    },
  } as unknown as ProviderInstance;
  const services = Layer.mergeAll(
    layerUnusedConfigRpcServices,
    Layer.mock(ExternalLauncher.ExternalLauncher)({}),
    Layer.mock(ProviderRegistry.ProviderRegistry)({}),
    Layer.mock(UsageLimitSources.UsageLimitSources)({}),
    Layer.mock(RemoteOpenTargets.RemoteOpenTargets)({}),
    Layer.mock(DirectEndpoints.DirectEndpoints)({}),
    Layer.mock(ManagedProjectFolders.ManagedProjectFolders)({ namedProjectsRoot: "/unused" }),
    Layer.mock(ThreadWorkspaceService.ThreadWorkspaceService)({}),
    Layer.mock(ServerEnvironment.ServerEnvironment)({}),
    Layer.mock(EnvironmentAuth.EnvironmentAuth)({}),
    ServerSettings.layerTest({}, options.managedPolicy),
    Layer.mock(AcpRegistrySupport.AcpRegistryCatalog)({
      prepare: ({ agentId }) =>
        Effect.sync(() => calls.push(`prepare:${agentId}`)).pipe(
          Effect.as({ agentId, version: "1.0.0", distribution: "npx", prepared: true } as const),
        ),
    }),
    AcpRegistrySessions.layer.pipe(
      Layer.provide(
        Layer.mergeAll(
          layerUnusedConfigRpcServices,
          Layer.mock(ProviderRegistry.ProviderRegistry)({}),
          Layer.mock(ServerRuntimeStartup.ServerRuntimeStartup)({}),
          Layer.mock(AgentSessionImporter.AgentSessionImporter)({}),
          Layer.mock(ProjectService.ProjectService)({
            getById: () => Effect.succeedSome({ workspaceRoot: "/workspace/acp" } as never),
          }),
          Layer.mock(ProviderInstanceRegistry.ProviderInstanceRegistry)({
            getInstance: () => Effect.succeed(instance),
          }),
          NodeCrypto.layerSecureRandom,
          Layer.succeed(SqlClient.SqlClient, {} as never),
        ),
      ),
      Layer.provide(NodeServices.layer),
    ),
  );
  return yield* RpcTest.makeClient(acpSessionRpcs).pipe(
    Effect.provide(
      Layer.merge(
        layerWsRpc(yield* ServerBrowser.ServerBrowser, () => Effect.void, {
          secretReferences: true,
        }),
        RpcAuthorization.layer,
      ).pipe(
        Layer.provide(services),
        Layer.provide(
          CurrentPrincipal.layer({
            sessionId: AuthSessionId.make("acp-test"),
            subject: "acp-test",
            method: "browser-session-cookie",
            scopes,
          }),
        ),
      ),
    ),
  );
});

it.effect("listing ACP sessions reaches only an agent that advertises listing", () =>
  Effect.gen(function* () {
    const calls: Array<string> = [];
    const input = { instanceId: acpInstanceId, projectId: acpProjectId };

    const unprobed = yield* makeAcpRegistryClient(calls, {});
    const refused = yield* unprobed[WS_METHODS.serverListAcpRegistrySessions](input).pipe(
      Effect.flip,
    );
    assert.strictEqual(
      refused._tag === "AcpRegistryOperationError" ? refused.reason : refused._tag,
      "session_list_unsupported",
    );
    assert.deepEqual(calls, []);

    const probed = yield* makeAcpRegistryClient(calls, { nativeSessions: { canList: true } });
    yield* probed[WS_METHODS.serverListAcpRegistrySessions](input);
    assert.deepEqual(calls, ["listSessions"]);
  }).pipe(Effect.provide(layerWorkflowRpcTest)),
);

it.effect("preparing an ACP Registry agent follows the policy's allowed providers", () =>
  Effect.gen(function* () {
    const calls: Array<string> = [];
    const policy = (...allowedDrivers: ReadonlyArray<string>): ManagedPolicySummary => ({
      organization: "Example Corp",
      lockedSettings: [],
      limits: {
        providers: {
          allowedDrivers: [
            ProviderDriverKind.make("codex"),
            ...allowedDrivers.map((driver) => ProviderDriverKind.make(driver)),
          ],
          lockedInstanceFields: {},
        },
      },
    });

    const excluded = yield* makeAcpRegistryClient(calls, { managedPolicy: policy() });
    const refused = yield* excluded[WS_METHODS.serverPrepareAcpRegistryAgent]({
      agentId: "example-agent",
    }).pipe(Effect.flip);
    assert.strictEqual(
      refused._tag === "AcpRegistryOperationError" ? refused.message : refused._tag,
      "Example Corp's policy does not allow the ACP Registry provider.",
    );
    assert.deepEqual(calls, []);

    const included = yield* makeAcpRegistryClient(calls, {
      managedPolicy: policy("acpRegistry"),
    });
    yield* included[WS_METHODS.serverPrepareAcpRegistryAgent]({ agentId: "example-agent" });
    const unmanaged = yield* makeAcpRegistryClient(calls, {});
    yield* unmanaged[WS_METHODS.serverPrepareAcpRegistryAgent]({ agentId: "example-agent" });
    assert.deepEqual(calls, ["prepare:example-agent", "prepare:example-agent"]);
  }).pipe(Effect.provide(layerWorkflowRpcTest)),
);

it.effect("workflow RPCs read a run and pass an answer, a resume and a cancel to the service", () =>
  Effect.gen(function* () {
    const calls: Array<unknown> = [];
    const client = yield* makeWorkflowClient(
      [AuthOrchestrationReadScope, AuthOrchestrationOperateScope],
      calls,
    );

    assert.deepEqual(yield* client[WS_METHODS.workflowsGet]({ runId: "run-1" }), {
      run: workflowRun,
      steps: [workflowStep],
      questions: [],
      references: [],
    });
    const missing = yield* client[WS_METHODS.workflowsGet]({ runId: "gone" }).pipe(Effect.flip);
    assert.deepEqual(
      [missing._tag, missing.message],
      ["WorkflowRequestError", "Workflow run gone was not found."],
    );

    yield* client[WS_METHODS.workflowsAnswer]({
      runId: "run-1",
      name: "approve",
      choice: "yes",
      reason: "Looks good",
    });
    yield* client[WS_METHODS.workflowsAnswer]({ runId: "run-1", name: "approve", choice: "no" });
    yield* client[WS_METHODS.workflowsResume]({ runId: "run-1" });
    yield* client[WS_METHODS.workflowsCancel]({ runId: "run-1" });
    yield* client[WS_METHODS.workflowsCancel]({ runId: "run-1", reason: "Wrong branch" });

    assert.deepEqual(calls, [
      {
        answer: ["run-1", "approve"],
        value: { choice: "yes", reason: "Looks good" },
        answeredBy: { label: "Pixel 9", sessionId: "workflow-test" },
      },
      {
        answer: ["run-1", "approve"],
        value: { choice: "no" },
        answeredBy: { label: "Pixel 9", sessionId: "workflow-test" },
      },
      { resume: "run-1" },
      { cancel: "run-1", reason: undefined },
      { cancel: "run-1", reason: "Wrong branch" },
    ]);
  }).pipe(Effect.provide(layerWorkflowRpcTest), Effect.scoped),
);

it.effect("a session that can only read sees a workflow run but cannot steer it", () =>
  Effect.gen(function* () {
    const calls: Array<unknown> = [];
    const client = yield* makeWorkflowClient([AuthOrchestrationReadScope], calls);

    assert.equal((yield* client[WS_METHODS.workflowsGet]({ runId: "run-1" })).run.runId, "run-1");
    const refused = yield* Effect.all([
      client[WS_METHODS.workflowsAnswer]({ runId: "run-1", name: "approve", choice: "yes" }).pipe(
        Effect.flip,
      ),
      client[WS_METHODS.workflowsResume]({ runId: "run-1" }).pipe(Effect.flip),
      client[WS_METHODS.workflowsCancel]({ runId: "run-1" }).pipe(Effect.flip),
    ]);
    assert.deepEqual(
      refused.map((error) => error._tag),
      Array.from({ length: 3 }, () => "EnvironmentAuthorizationError"),
    );
    assert.deepEqual(calls, []);
  }).pipe(Effect.provide(layerWorkflowRpcTest), Effect.scoped),
);
