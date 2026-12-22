import * as WorktreeBranchSync from "./WorktreeBranchSync.ts";
import * as GuestShareService from "../guest/GuestShareService.ts";
import * as OrganizationLifecycle from "../spaces/OrganizationLifecycle.ts";
import * as UsageLimitRecoveryWorker from "./UsageLimitRecoveryWorker.ts";
import * as Scheduler from "../scheduling/Scheduler.ts";
import * as AuditLog from "../audit/AuditLog.ts";
import * as MakitaCleanup from "../makita/MakitaCleanup.ts";
import * as MakitaIntake from "../makita/MakitaIntake.ts";
import * as MakitaIssueCloses from "../makita/MakitaIssueCloses.ts";
import * as MakitaMachines from "../makita/MakitaMachines.ts";
import * as MakitaLanding from "../makita/MakitaLanding.ts";
import * as MakitaPullRequests from "../makita/MakitaPullRequests.ts";
import * as MakitaPushes from "../makita/MakitaPushes.ts";
import * as MakitaStops from "../makita/MakitaStops.ts";
import * as MakitaTasks from "../makita/MakitaTasks.ts";
import * as MakitaTriage from "../makita/MakitaTriage.ts";
import * as MakitaWorktrees from "../makita/MakitaWorktrees.ts";
import * as ProcessRunner from "../processRunner.ts";
import * as Layer from "effect/Layer";
import * as GitVcsDriver from "../vcs/GitVcsDriver.ts";
import * as OrchestrationCommandReceipts from "../persistence/OrchestrationCommandReceipts.ts";
import * as OrchestrationEventStore from "../persistence/OrchestrationEventStore.ts";
import * as McpAppModelContext from "../mcpApps/McpAppModelContext.ts";
import * as PreviewAgentActivity from "../preview/PreviewAgentActivity.ts";
import * as McpAppRequests from "../mcpApps/McpAppRequests.ts";
import * as McpSignInNotices from "../mcp/McpSignInNotices.ts";
import * as McpSignIn from "../mcpApps/McpSignIn.ts";
import * as ProviderSessionRuntime from "../persistence/ProviderSessionRuntime.ts";
import * as TextGeneration from "../textGeneration/TextGeneration.ts";
import * as ProviderAuthService from "../provider/ProviderAuthService.ts";
import * as ProviderInstallationGate from "../provider/ProviderInstallationGate.ts";
import * as AgentSessionImporter from "../project/AgentSessionImporter.ts";
import * as AgentSessionScanner from "../project/AgentSessionScanner.ts";
import * as ProjectService from "../project/ProjectService.ts";
import * as ProjectSetupScriptRunner from "../project/ProjectSetupScriptRunner.ts";
import * as ManagedProjectFolders from "../project/ManagedProjectFolders.ts";
import * as ThreadWorkspaceService from "../project/ThreadWorkspaceService.ts";
import * as BackgroundCompactionService from "./BackgroundCompactionService.ts";
import * as CheckpointCaptureService from "./CheckpointCaptureService.ts";
import * as CheckpointUploadService from "./CheckpointUploadService.ts";
import * as CheckpointService from "./CheckpointService.ts";
import * as CheckpointRollbackService from "./CheckpointRollbackService.ts";
import * as CommandPolicy from "./CommandPolicy.ts";
import * as CommandReceiptStore from "./CommandReceiptStore.ts";
import * as ContextHandoffService from "./ContextHandoffService.ts";
import * as EffectOutbox from "./EffectOutbox.ts";
import * as ActiveEnvironment from "../environment/ActiveEnvironment.ts";
import * as EnvironmentExecutor from "../environment/EnvironmentExecutor.ts";
import * as ProjectCheckouts from "../environment/ProjectCheckouts.ts";
import * as RemoteEnvironments from "../environment/RemoteEnvironments.ts";
import * as DelegateLaunches from "./DelegateLaunches.ts";
import * as EffectWorker from "./EffectWorker.ts";
import * as EventSink from "./EventSink.ts";
import * as ThreadViewers from "./ThreadViewers.ts";
import * as EventStore from "./EventStore.ts";
import * as IdAllocator from "@t3tools/provider-core/server/IdAllocator";
import * as LegacyV1ThreadImporter from "./legacy/LegacyV1ThreadImporter.ts";
import * as Orchestrator from "./Orchestrator.ts";
import * as ProjectionStore from "./ProjectionStore.ts";
import * as ProjectionMaintenance from "./ProjectionMaintenance.ts";
import * as ProjectStore from "./ProjectStore.ts";
import * as ProviderAdapterRegistry from "./ProviderAdapterRegistry.ts";
import * as ProviderContinuationRequests from "@t3tools/provider-core/server/ProviderContinuationRequests";
import * as ProviderContinuationService from "./ProviderContinuationService.ts";
import * as ThreadTitleRegenerationService from "./ThreadTitleRegenerationService.ts";
import * as ProviderEventIngestor from "./ProviderEventIngestor.ts";
import * as ThreadCommandExecutor from "./ThreadCommandExecutor.ts";
import * as ProviderSessionManager from "./ProviderSessionManager.ts";
import * as CommandOutputHub from "./CommandOutputHub.ts";
import * as ProviderRuntimeRecoveryService from "./ProviderRuntimeRecoveryService.ts";
import * as ProviderSwitchService from "./ProviderSwitchService.ts";
import * as ProviderTurnControlService from "./ProviderTurnControlService.ts";
import * as ProviderTurnStartService from "./ProviderTurnStartService.ts";
import { layerThreadWorktreeRestore } from "../workspace/restoreMissingWorktree.ts";
import * as RunExecutionService from "./RunExecutionService.ts";
import * as RunFinalizationService from "./RunFinalizationService.ts";
import * as ResourceCleanupService from "./ResourceCleanupService.ts";
import * as RuntimePolicy from "./RuntimePolicy.ts";
import * as RuntimeRequestService from "./RuntimeRequestService.ts";
import * as ThreadManagementService from "./ThreadManagementService.ts";
import * as ThreadMoveService from "./ThreadMoveService.ts";
import * as EnvironmentReturnService from "./EnvironmentReturnService.ts";
import * as AiSessionReach from "./AiSessionReach.ts";
import * as ProjectMoveThreads from "./ProjectMoveThreads.ts";
import * as WorkflowRuntime from "../workflows/WorkflowRuntime.ts";
import * as ThreadIssueService from "./ThreadIssueService.ts";
import * as ThreadLaunchService from "./ThreadLaunchService.ts";
import * as ThreadForkService from "./ThreadForkService.ts";
import * as TurnItemPositionStore from "./TurnItemPositionStore.ts";
import * as ScheduledTaskService from "../scheduledTasks/ScheduledTaskService.ts";
import * as SecretRequests from "../secrets/SecretRequests.ts";
import * as InactiveUserTurns from "./InactiveUserTurns.ts";
import * as SpaceDirectory from "../spaces/SpaceDirectory.ts";
import * as AiAccountReach from "../ai/AiAccountReach.ts";
import * as AllowedAiAccounts from "../ai/AllowedAiAccounts.ts";
import * as EffectiveVaults from "../vaults/EffectiveVaults.ts";
import * as FeedbackStore from "../feedback/FeedbackStore.ts";
import * as WorkspaceFolders from "../workspace/WorkspaceFolders.ts";
import * as AgentSourceControlEnvironment from "../sourceControl/AgentSourceControlEnvironment.ts";
import * as TaskFolderStore from "../workspace/TaskFolderStore.ts";

export const layerEventInfrastructure = Layer.mergeAll(
  OrchestrationEventStore.layer,
  OrchestrationCommandReceipts.layer,
);

const layerWorkspaceFoldersProvided = WorkspaceFolders.layer.pipe(
  Layer.provide(Layer.mergeAll(ProjectStore.layer, TaskFolderStore.layer, GitVcsDriver.layer)),
);

// The Hub machine's executor owns the local adapters, runtime policy and checkpoint store; the
// orchestration services get forwarding versions that go to the current Environment's executor.
const layerEnvironmentExecutorsProvided = EnvironmentExecutor.layerHubMachine.pipe(
  Layer.provide(
    Layer.mergeAll(
      ProviderAdapterRegistry.layerFromProviderInstanceRegistry,
      RuntimePolicy.layerFromProjectStore.pipe(
        Layer.provide(layerWorkspaceFoldersProvided),
        // The forge account signed in on the Hub host is not every User's, so agents get none of it.
        Layer.provide(AgentSourceControlEnvironment.layerNone),
      ),
      ActiveEnvironment.layerActiveEnvironmentResolver,
    ).pipe(Layer.provideMerge(ProjectStore.layer)),
  ),
);
// Joined Environments' executors, registered while their sockets are open.
const layerRemoteEnvironmentsProvided = RemoteEnvironments.layer.pipe(
  Layer.provide(
    Layer.mergeAll(
      layerEnvironmentExecutorsProvided,
      ProjectCheckouts.layer,
      ProjectStore.layer,
      ProjectionStore.layer,
    ),
  ),
);
export const layerProviderAdaptersProvided = EnvironmentExecutor.layerProviderAdapterRegistry.pipe(
  Layer.provide(layerEnvironmentExecutorsProvided),
);
const layerRuntimePolicyProvided = EnvironmentExecutor.layerRuntimePolicy.pipe(
  Layer.provide(Layer.merge(layerEnvironmentExecutorsProvided, ProjectCheckouts.layer)),
);
// The orchestration reads and writes checkpoints on the current Environment.
export const layerCheckpointStoreProvided = EnvironmentExecutor.layerCheckpointStore.pipe(
  Layer.provide(layerEnvironmentExecutorsProvided),
);
const layerHubRepositoryTransfersProvided = EnvironmentExecutor.layerHubRepositoryTransfers.pipe(
  Layer.provide(layerEnvironmentExecutorsProvided),
);

const layerEventStoreProvided = EventStore.layerFromOrchestrationEventStore.pipe(
  Layer.provide(layerEventInfrastructure),
);
const layerCommandReceiptStoreProvided = CommandReceiptStore.layerFromApplicationReceipts.pipe(
  Layer.provide(layerEventInfrastructure),
);

const layerStores = Layer.mergeAll(
  layerEventInfrastructure,
  layerEventStoreProvided,
  ProjectStore.layer,
  layerCommandReceiptStoreProvided,
  EffectOutbox.layer,
  TurnItemPositionStore.layer,
);

// The server provides this same layer to thread subscriptions; memoized, they share one registry.
export const layerEventSink = EventSink.layerFromStores.pipe(
  Layer.provide(Layer.mergeAll(layerStores, ProjectionStore.layer, ThreadViewers.layer)),
);
/** What a service outside the orchestration needs to add an item to a Thread's timeline. */
export const layerTimelineWriters = Layer.mergeAll(
  layerEventSink,
  IdAllocator.layer,
  TurnItemPositionStore.layer,
);
const layerProjectionMaintenanceProvided = ProjectionMaintenance.layer.pipe(
  Layer.provide(layerStores),
);
const layerLegacyV1ThreadImporterProvided = LegacyV1ThreadImporter.layer.pipe(
  Layer.provide(layerEventSink),
);

const layerAllowedAiAccounts = AllowedAiAccounts.layer.pipe(Layer.provide(SpaceDirectory.layer));

export const layerProjectService = ProjectService.layer.pipe(
  Layer.provide(
    Layer.mergeAll(
      ProjectStore.layer,
      ProjectionStore.layer,
      layerEventSink,
      IdAllocator.layer,
      layerLegacyV1ThreadImporterProvided,
      SpaceDirectory.layer,
      // A move's plan reads the Vaults it loses (spec 5 ticket 07): never optional.
      EffectiveVaults.layer.pipe(Layer.provide(SpaceDirectory.layer)),
      // And its AI accounts: it re-chooses them and revokes keys (spec 4 ticket 11).
      AiAccountReach.layer.pipe(Layer.provide(layerAllowedAiAccounts)),
    ),
  ),
);

const layerProviderEventIngestorProvided = ProviderEventIngestor.layer.pipe(
  Layer.provide(
    Layer.mergeAll(
      layerEventSink,
      IdAllocator.layer,
      ThreadCommandExecutor.layer,
      GitVcsDriver.layer,
    ),
  ),
);

const layerCheckpointServiceProvided = CheckpointService.layer.pipe(
  Layer.provide(Layer.merge(IdAllocator.layer, layerWorkspaceFoldersProvided)),
);
const layerCheckpointUploadsProvided = CheckpointUploadService.layer.pipe(
  Layer.provide(
    Layer.mergeAll(
      layerEnvironmentExecutorsProvided,
      layerEventSink,
      IdAllocator.layer,
      ThreadCommandExecutor.layer,
    ),
  ),
);
const layerContextHandoffServiceProvided = ContextHandoffService.layer.pipe(
  Layer.provide(IdAllocator.layer),
);

const layerProviderSessionManagerProvided = ProviderSessionManager.layer.pipe(
  Layer.provide(
    Layer.mergeAll(
      layerEventSink,
      IdAllocator.layer,
      layerProviderEventIngestorProvided,
      ProviderInstallationGate.layer,
      ThreadCommandExecutor.layer,
      ThreadViewers.layer,
    ),
  ),
);

const layerProviderAuthServiceProvided = ProviderAuthService.layer.pipe(
  Layer.provide(layerProviderSessionManagerProvided),
);

const layerRunExecutionServiceProvided = RunExecutionService.layer.pipe(
  Layer.provide(
    Layer.mergeAll(
      DelegateLaunches.layer,
      McpAppModelContext.layer,
      PreviewAgentActivity.layer,
      layerCheckpointServiceProvided,
      layerEventSink,
      ThreadViewers.layer,
      IdAllocator.layer,
      layerProviderEventIngestorProvided,
      TurnItemPositionStore.layer,
      ThreadCommandExecutor.layer,
    ),
  ),
);

const layerProviderTurnStartServiceProvided = ProviderTurnStartService.layer.pipe(
  Layer.provide(
    Layer.mergeAll(
      DelegateLaunches.layer,
      BackgroundCompactionService.layer,
      layerContextHandoffServiceProvided,
      layerEventSink,
      IdAllocator.layer,
      ProjectStore.layer,
      layerProviderSessionManagerProvided,
      layerProviderAuthServiceProvided,
      layerRunExecutionServiceProvided,
      TurnItemPositionStore.layer,
    ),
  ),
);

const layerProviderTurnControlServiceProvided = ProviderTurnControlService.layer.pipe(
  Layer.provide(
    Layer.mergeAll(layerEventSink, McpAppModelContext.layer, layerProviderSessionManagerProvided),
  ),
);
const layerRuntimeRequestServiceProvided = RuntimeRequestService.layer.pipe(
  Layer.provide(layerProviderSessionManagerProvided),
);
const layerCheckpointRollbackServiceProvided = CheckpointRollbackService.layer.pipe(
  Layer.provide(
    Layer.mergeAll(
      ProjectStore.layer,
      layerCheckpointServiceProvided,
      layerEventSink,
      IdAllocator.layer,
      layerProviderSessionManagerProvided,
      ThreadCommandExecutor.layer,
    ),
  ),
);
const layerCheckpointCaptureServiceProvided = CheckpointCaptureService.layer.pipe(
  Layer.provide(
    Layer.mergeAll(
      layerCheckpointServiceProvided,
      layerEventSink,
      IdAllocator.layer,
      ThreadCommandExecutor.layer,
    ),
  ),
);
const layerRunFinalizationServiceProvided = RunFinalizationService.layer.pipe(
  Layer.provide(layerCheckpointCaptureServiceProvided),
);

const layerOrchestratorProvided = Orchestrator.layer.pipe(
  Layer.provide(
    Layer.mergeAll(
      BackgroundCompactionService.layer,
      layerCheckpointServiceProvided,
      CommandPolicy.layer,
      layerStores,
      layerEventSink,
      layerCommandReceiptStoreProvided,
      layerContextHandoffServiceProvided,
      IdAllocator.layer,
      ProjectStore.layer,
      TaskFolderStore.layer,
      layerProviderEventIngestorProvided,
      layerProviderSessionManagerProvided,
      ProviderSwitchService.layer,
      layerRunExecutionServiceProvided,
      ThreadForkService.layer,
      // Every command is checked against the Role rules (`commandAccess.ts`).
      SpaceDirectory.layer,
    ),
  ),
);

// One scanner serves the wizard's scan and imports, so imports can reuse its candidates.
const layerAgentSessionScannerProvided = AgentSessionScanner.layer.pipe(
  Layer.provide(ProviderSessionRuntime.layer),
);
const layerAgentSessionImporterProvided = AgentSessionImporter.layer.pipe(
  Layer.provide(
    Layer.mergeAll(
      layerAgentSessionScannerProvided,
      layerProjectService,
      layerOrchestratorProvided,
      layerEventSink,
      IdAllocator.layer,
      ProviderSessionRuntime.layer,
      ThreadCommandExecutor.layer,
      layerProjectionMaintenanceProvided,
    ),
  ),
);

const layerThreadManagementProvided = ThreadManagementService.layerWithLegacyImporter.pipe(
  Layer.provide(
    Layer.mergeAll(
      layerOrchestratorProvided,
      layerLegacyV1ThreadImporterProvided,
      layerCommandReceiptStoreProvided,
      layerProviderSessionManagerProvided,
      SpaceDirectory.layer,
    ),
  ),
);
export const layerProjectSetupScriptRunner = ProjectSetupScriptRunner.layer.pipe(
  Layer.provide(layerProjectService),
);
const layerManagedProjectFoldersProvided = ManagedProjectFolders.layer.pipe(
  Layer.provide(layerProjectService),
);
const layerThreadLaunchProvided = ThreadLaunchService.layer.pipe(
  Layer.provide(
    Layer.mergeAll(
      layerProjectSetupScriptRunner,
      layerManagedProjectFoldersProvided,
      layerThreadManagementProvided,
      layerCommandReceiptStoreProvided,
      layerEventSink,
      IdAllocator.layer,
    ).pipe(Layer.provideMerge(layerProjectService)),
  ),
);
const layerWorkflowsProvided = WorkflowRuntime.layer.pipe(
  Layer.provide(
    Layer.mergeAll(
      layerThreadLaunchProvided,
      layerThreadManagementProvided,
      ThreadIssueService.layer.pipe(Layer.provide(layerOrchestratorProvided)),
    ).pipe(Layer.provideMerge(layerProjectService)),
  ),
);
const layerSecretRequestsProvided = SecretRequests.layer.pipe(
  Layer.provide(layerThreadManagementProvided),
);
// Cards are shown from /mcp and answered over WebSocket; one instance serializes both.
const layerFeedbackStoreProvided = FeedbackStore.layer.pipe(
  Layer.provide(layerThreadManagementProvided),
);
const layerScheduledTaskProvided = ScheduledTaskService.layer.pipe(
  Layer.provide(
    Layer.mergeAll(
      layerThreadLaunchProvided,
      layerThreadManagementProvided,
      layerManagedProjectFoldersProvided,
      layerSecretRequestsProvided,
      // A task acts as its creator and is checked as them.
      SpaceDirectory.layer,
      ProcessRunner.layer,
    ),
  ),
);
const layerThreadWorkspaceServiceProvided = ThreadWorkspaceService.layer.pipe(
  Layer.provide(
    Layer.mergeAll(
      layerManagedProjectFoldersProvided,
      layerThreadManagementProvided,
      layerScheduledTaskProvided,
    ).pipe(Layer.provideMerge(layerProjectService)),
  ),
);
const layerProviderContinuationWorkerProvided = ProviderContinuationService.layer.pipe(
  Layer.provide(Layer.merge(layerThreadManagementProvided, IdAllocator.layer)),
);
const layerThreadTitleRegenerationProvided = ThreadTitleRegenerationService.layer.pipe(
  Layer.provide(Layer.merge(layerThreadManagementProvided, ProjectStore.layer)),
);
const layerEffectExecutorProvided = EffectWorker.layerExecutor.pipe(
  Layer.provide(
    Layer.mergeAll(
      layerRunFinalizationServiceProvided,
      layerCheckpointRollbackServiceProvided,
      layerProviderSessionManagerProvided,
      layerProviderTurnControlServiceProvided,
      layerProviderTurnStartServiceProvided,
      layerRuntimeRequestServiceProvided,
      layerThreadTitleRegenerationProvided,
      layerThreadManagementProvided,
      layerProjectionMaintenanceProvided,
    ),
  ),
);
const layerEffectWorkerProvided = EffectWorker.layer.pipe(
  Layer.provide(Layer.merge(layerStores, layerEffectExecutorProvided)),
);
const layerProviderRuntimeRecoveryProvided = ProviderRuntimeRecoveryService.layer.pipe(
  Layer.provide(
    Layer.mergeAll(
      DelegateLaunches.layer,
      layerEffectWorkerProvided,
      layerStores,
      layerEventSink,
      IdAllocator.layer,
    ),
  ),
);

const layerMcpAppRequestsProvided = McpAppRequests.layer.pipe(
  Layer.provide(
    Layer.mergeAll(
      McpAppModelContext.layer,
      layerOrchestratorProvided,
      layerThreadManagementProvided,
      layerProviderSessionManagerProvided,
    ),
  ),
);

// Moves Threads between Environments outside the effect lane, resuming after a restart.
const layerThreadMovesProvided = ThreadMoveService.layer.pipe(
  Layer.provide(
    Layer.mergeAll(
      layerEnvironmentExecutorsProvided,
      layerRemoteEnvironmentsProvided,
      layerEventSink,
      IdAllocator.layer,
      ThreadCommandExecutor.layer,
      ProjectStore.layer,
      ProjectCheckouts.layer,
      layerOrchestratorProvided,
      layerProviderSessionManagerProvided,
    ),
  ),
);

// Removed machines release their Threads; returning ones hand over the changes they kept.
const layerEnvironmentReturnsProvided = EnvironmentReturnService.layer.pipe(
  Layer.provide(
    Layer.mergeAll(
      layerEnvironmentExecutorsProvided,
      layerRemoteEnvironmentsProvided,
      layerEventSink,
      IdAllocator.layer,
      ThreadCommandExecutor.layer,
      layerOrchestratorProvided,
      TurnItemPositionStore.layer,
    ),
  ),
);

// Provider processes out of their AI account's reach close (spec 4 ticket 11).
const layerAiSessionReachProvided = AiSessionReach.layer.pipe(
  Layer.provide(
    Layer.mergeAll(
      layerProviderSessionManagerProvided,
      layerAllowedAiAccounts,
      SpaceDirectory.layer,
    ),
  ),
);

// A Project moving to another Space stops its Threads and cuts released ones off their machine.
const layerProjectMoveThreadsProvided = ProjectMoveThreads.layer.pipe(
  Layer.provide(
    Layer.mergeAll(
      layerOrchestratorProvided,
      layerEventSink,
      layerEnvironmentExecutorsProvided,
      // Without it a released Thread's events, terminals and sessions there would go unchecked.
      layerRemoteEnvironmentsProvided,
      layerProviderSessionManagerProvided,
      // Provider processes out of their AI account's reach close (spec 4 ticket 11).
      layerAiSessionReachProvided,
    ),
  ),
);

const layerMcpSignInProvided = McpSignIn.layer.pipe(
  Layer.provide(
    Layer.mergeAll(
      layerThreadManagementProvided,
      layerProviderSessionManagerProvided,
      McpSignInNotices.layer.pipe(Layer.provide(Layer.merge(layerEventSink, IdAllocator.layer))),
    ),
  ),
);

/**
 * The graph over services it does not own. Production provides them with `layerLeaves` and
 * `layerCheckpointsProvided`; tests provide their own. Without executors every Thread runs here.
 */
export const layerCore = Layer.mergeAll(
  DelegateLaunches.layer,
  BackgroundCompactionService.layer,
  layerOrchestratorProvided,
  layerMcpAppRequestsProvided,
  layerMcpSignInProvided,
  layerThreadManagementProvided,
  layerEffectWorkerProvided,
  layerProviderSessionManagerProvided,
  layerProviderAuthServiceProvided,
  layerProviderRuntimeRecoveryProvided,
  layerProjectionMaintenanceProvided,
  layerLegacyV1ThreadImporterProvided,
  layerProviderContinuationWorkerProvided,
  layerThreadTitleRegenerationProvided,
);

/** What the Hub adds around the graph for the machines its Threads run on. */
const layerHubMachines = Layer.mergeAll(
  layerEnvironmentReturnsProvided,
  layerProjectMoveThreadsProvided,
  layerAiSessionReachProvided,
  layerRemoteEnvironmentsProvided,
  layerThreadMovesProvided,
);

/** Makita's machine side (tickets 10, 28): one instance for pushes and worktree removal. */
const layerMakitaMachines = MakitaMachines.layer.pipe(
  Layer.provide(layerEnvironmentExecutorsProvided),
);

/** The current Environment's checkpoints and Hub repository. */
const layerCheckpointsProvided = Layer.merge(
  layerCheckpointStoreProvided,
  layerHubRepositoryTransfersProvided,
);

const layerLeaves = Layer.mergeAll(
  // Each forwards to the machine a Thread runs on; the executors are what they forward to.
  layerProviderAdaptersProvided,
  layerRuntimePolicyProvided,
  layerEnvironmentExecutorsProvided,
  layerCheckpointUploadsProvided,
  // Off the Hub machine, the Thread's own Environment titles it in the Project's checkout there.
  ProjectCheckouts.layer,
  // The adapters' drivers take this same layer, so memoization shares one queue.
  ProviderContinuationRequests.layer,
  ProjectionStore.layer,
  CommandOutputHub.layer.pipe(Layer.provide(Layer.merge(layerEventSink, ProjectionStore.layer))),
  TextGeneration.layer.pipe(Layer.provide(ProviderInstallationGate.layer)),
  // Terminal launch restores through it, so turn start still runs setup.
  layerThreadWorktreeRestore,
);

export const layer = Layer.merge(layerCore, layerHubMachines).pipe(
  Layer.provide(layerCheckpointsProvided),
  Layer.provideMerge(layerLeaves),
);

export const layerScheduledTask = layerScheduledTaskProvided.pipe(
  Layer.provide(layerCheckpointsProvided),
  Layer.provide(layerLeaves),
);

export const layerProduction = Layer.mergeAll(
  WorktreeBranchSync.layer.pipe(Layer.provide(layerThreadManagementProvided)),
  layerCore,
  layerHubMachines,
  layerManagedProjectFoldersProvided,
  layerThreadLaunchProvided,
  layerScheduledTaskProvided,
  layerWorkflowsProvided,
  layerThreadWorkspaceServiceProvided,
  layerSecretRequestsProvided,
  // Archive stops what runs in an Organization; delete goes through the Project delete path.
  OrganizationLifecycle.layer.pipe(
    Layer.provide(
      Layer.mergeAll(layerProjectService, layerThreadManagementProvided, SpaceDirectory.layer),
    ),
  ),
  layerFeedbackStoreProvided,
  GuestShareService.layer.pipe(Layer.provide(layerOrchestratorProvided)),
  UsageLimitRecoveryWorker.layer.pipe(
    Layer.provide(Layer.merge(layerThreadManagementProvided, layerOrchestratorProvided)),
  ),
  InactiveUserTurns.layer.pipe(
    Layer.provide(Layer.merge(layerThreadManagementProvided, SpaceDirectory.layer)),
  ),
  layerAgentSessionScannerProvided,
  layerAgentSessionImporterProvided,
  EffectOutbox.layerPruneWorker.pipe(Layer.provide(EffectOutbox.layer)),
  // Makita (tickets 04–05): Makita's token reads each listened repository's events, and an
  // accepted trigger becomes a task whose Thread runs as the configuration's creator.
  MakitaTasks.layerScheduled.pipe(
    // Makita ticket 12: a task's pull request, and the watch of its CI.
    Layer.merge(MakitaPullRequests.layerScheduled),
    // Makita tickets 26–27: closing issues with a verdict, and cleaning up its pull requests;
    // ticket 28: finished tasks' worktrees removed from their machines (the same scheduled layer).
    Layer.merge(MakitaCleanup.layerScheduled),
    Layer.provideMerge(MakitaCleanup.layer.pipe(Layer.provideMerge(MakitaIssueCloses.layer))),
    Layer.provideMerge(MakitaWorktrees.layer.pipe(Layer.provide(layerMakitaMachines))),
    Layer.provideMerge(
      MakitaPullRequests.layer.pipe(
        Layer.provide(Layer.mergeAll(layerThreadManagementProvided, AuditLog.layer)),
      ),
    ),
    Layer.provideMerge(
      MakitaTasks.layer.pipe(
        Layer.provide(
          Layer.mergeAll(layerThreadLaunchProvided, layerThreadManagementProvided, AuditLog.layer),
        ),
      ),
    ),
    // Makita ticket 13: landing a task's pull request on an approver's order.
    Layer.provideMerge(MakitaLanding.layer.pipe(Layer.provide(layerThreadManagementProvided))),
    // Makita tickets 23–24: searching the task's repository, and labels from its configuration.
    Layer.provideMerge(MakitaTriage.layer.pipe(Layer.provide(AuditLog.layer))),
    // Makita ticket 10: a pushing task's worktree on its machine, and `makita_push`.
    Layer.provideMerge(
      MakitaPushes.layer.pipe(Layer.provide(Layer.mergeAll(layerMakitaMachines, AuditLog.layer))),
    ),
    Layer.provideMerge(MakitaIntake.layer.pipe(Layer.provide(ProcessRunner.layer))),
    Layer.provide(SpaceDirectory.layer),
  ),
  // Makita ticket 06: a stopped task's turn is interrupted, as the system.
  MakitaStops.layerScheduled.pipe(
    Layer.provide(MakitaStops.layer.pipe(Layer.provide(layerThreadManagementProvided))),
  ),
).pipe(
  Layer.provide(ResourceCleanupService.layer.pipe(Layer.provide(layerScheduledTaskProvided))),
  Layer.provide(layerCheckpointsProvided),
  Layer.provideMerge(layerLeaves),
  Layer.provideMerge(layerProjectService),
  Layer.provide(Scheduler.layer),
  Layer.provideMerge(layerEventInfrastructure),
);
