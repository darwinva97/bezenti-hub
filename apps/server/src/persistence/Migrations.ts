import * as HostProcess from "@t3tools/shared/HostProcess";
import * as NodeSqliteClient from "@t3tools/shared/nodeSqliteClient";
import * as Migrator from "effect/sql/Migrator";
import * as Effect from "effect/Effect";
import * as SqlClient from "effect/sql/SqlClient";
import * as SqlError from "effect/sql/SqlError";
import * as Option from "effect/Option";
import * as ChildProcess from "effect/process/ChildProcess";
import * as ChildProcessSpawner from "effect/process/ChildProcessSpawner";
import * as Ref from "effect/Ref";
import * as DatabaseMigrationProgress from "./DatabaseMigrationProgress.ts";
import {
  DATABASE_MIGRATIONS_FINISHED_MESSAGE,
  DATABASE_MIGRATIONS_STARTED_MESSAGE,
  formatDatabaseMigrationProgress,
} from "@t3tools/shared/databaseMigrationLog";
import {
  reconciledV2PreviewHistory,
  reconcileV2PreviewMigration,
} from "./reconcileV2PreviewMigration.ts";

const migrationEntries = [
  [1, "OrchestrationEvents", () => import("./Migrations/001_OrchestrationEvents.ts")],
  [
    2,
    "OrchestrationCommandReceipts",
    () => import("./Migrations/002_OrchestrationCommandReceipts.ts"),
  ],
  [3, "CheckpointDiffBlobs", () => import("./Migrations/003_CheckpointDiffBlobs.ts")],
  [4, "ProviderSessionRuntime", () => import("./Migrations/004_ProviderSessionRuntime.ts")],
  [5, "Projections", () => import("./Migrations/005_Projections.ts")],
  [
    6,
    "ProjectionThreadSessionRuntimeModeColumns",
    () => import("./Migrations/006_ProjectionThreadSessionRuntimeModeColumns.ts"),
  ],
  [
    7,
    "ProjectionThreadMessageAttachments",
    () => import("./Migrations/007_ProjectionThreadMessageAttachments.ts"),
  ],
  [
    8,
    "ProjectionThreadActivitySequence",
    () => import("./Migrations/008_ProjectionThreadActivitySequence.ts"),
  ],
  [9, "ProviderSessionRuntimeMode", () => import("./Migrations/009_ProviderSessionRuntimeMode.ts")],
  [
    10,
    "ProjectionThreadsRuntimeMode",
    () => import("./Migrations/010_ProjectionThreadsRuntimeMode.ts"),
  ],
  [
    11,
    "OrchestrationThreadCreatedRuntimeMode",
    () => import("./Migrations/011_OrchestrationThreadCreatedRuntimeMode.ts"),
  ],
  [
    12,
    "ProjectionThreadsInteractionMode",
    () => import("./Migrations/012_ProjectionThreadsInteractionMode.ts"),
  ],
  [
    13,
    "ProjectionThreadProposedPlans",
    () => import("./Migrations/013_ProjectionThreadProposedPlans.ts"),
  ],
  [
    14,
    "ProjectionThreadProposedPlanImplementation",
    () => import("./Migrations/014_ProjectionThreadProposedPlanImplementation.ts"),
  ],
  [
    15,
    "ProjectionTurnsSourceProposedPlan",
    () => import("./Migrations/015_ProjectionTurnsSourceProposedPlan.ts"),
  ],
  [
    16,
    "CanonicalizeModelSelections",
    () => import("./Migrations/016_CanonicalizeModelSelections.ts"),
  ],
  [
    17,
    "ProjectionThreadsArchivedAt",
    () => import("./Migrations/017_ProjectionThreadsArchivedAt.ts"),
  ],
  [
    18,
    "ProjectionThreadsArchivedAtIndex",
    () => import("./Migrations/018_ProjectionThreadsArchivedAtIndex.ts"),
  ],
  [
    19,
    "ProjectionSnapshotLookupIndexes",
    () => import("./Migrations/019_ProjectionSnapshotLookupIndexes.ts"),
  ],
  [20, "AuthAccessManagement", () => import("./Migrations/020_AuthAccessManagement.ts")],
  [21, "AuthSessionClientMetadata", () => import("./Migrations/021_AuthSessionClientMetadata.ts")],
  [
    22,
    "AuthSessionLastConnectedAt",
    () => import("./Migrations/022_AuthSessionLastConnectedAt.ts"),
  ],
  [
    23,
    "ProjectionThreadShellSummary",
    () => import("./Migrations/023_ProjectionThreadShellSummary.ts"),
  ],
  [
    24,
    "BackfillProjectionThreadShellSummary",
    () => import("./Migrations/024_BackfillProjectionThreadShellSummary.ts"),
  ],
  [
    25,
    "CleanupInvalidProjectionPendingApprovals",
    () => import("./Migrations/025_CleanupInvalidProjectionPendingApprovals.ts"),
  ],
  [
    26,
    "CanonicalizeModelSelectionOptions",
    () => import("./Migrations/026_CanonicalizeModelSelectionOptions.ts"),
  ],
  [
    27,
    "ProviderSessionRuntimeInstanceId",
    () => import("./Migrations/027_ProviderSessionRuntimeInstanceId.ts"),
  ],
  [
    28,
    "ProjectionThreadSessionInstanceId",
    () => import("./Migrations/028_ProjectionThreadSessionInstanceId.ts"),
  ],
  [
    29,
    "ProjectionThreadDetailOrderingIndexes",
    () => import("./Migrations/029_ProjectionThreadDetailOrderingIndexes.ts"),
  ],
  [
    30,
    "ProjectionThreadShellArchiveIndexes",
    () => import("./Migrations/030_ProjectionThreadShellArchiveIndexes.ts"),
  ],
  [31, "AuthAuthorizationScopes", () => import("./Migrations/031_AuthAuthorizationScopes.ts")],
  [
    32,
    "AuthPairingProofKeyThumbprint",
    () => import("./Migrations/032_AuthPairingProofKeyThumbprint.ts"),
  ],
  [33, "ProjectionThreadsSettled", () => import("./Migrations/033_ProjectionThreadsSettled.ts")],
  [34, "ProjectionThreadsSnoozed", () => import("./Migrations/034_ProjectionThreadsSnoozed.ts")],
  [
    35,
    "ProjectionThreadTitleRegeneration",
    () => import("./Migrations/035_ProjectionThreadTitleRegeneration.ts"),
  ],
  [36, "ProjectionThreadsPinned", () => import("./Migrations/036_ProjectionThreadsPinned.ts")],
  [
    37,
    "ProjectionTurnsKeysetIndex",
    () => import("./Migrations/037_ProjectionTurnsKeysetIndex.ts"),
  ],
  [
    38,
    "ProjectionThreadsPinOrderKey",
    () => import("./Migrations/038_ProjectionThreadsPinOrderKey.ts"),
  ],
  [
    39,
    "ProjectionProjectsDefaultThreadEnvMode",
    () => import("./Migrations/039_ProjectionProjectsDefaultThreadEnvMode.ts"),
  ],
  [
    40,
    "ProjectionProjectFaviconPath",
    () => import("./Migrations/040_ProjectionProjectFaviconPath.ts"),
  ],
  [
    41,
    "AuthSessionClientConnection",
    () => import("./Migrations/041_AuthSessionClientConnection.ts"),
  ],
  [
    42,
    "ProjectionThreadLinkedPullRequest",
    () => import("./Migrations/042_ProjectionThreadLinkedPullRequest.ts"),
  ],
  [
    43,
    "ProjectionThreadsUnsettledAt",
    () => import("./Migrations/043_ProjectionThreadsUnsettledAt.ts"),
  ],
  [
    44,
    "ClearAutomaticProjectModelDefaults",
    () => import("./Migrations/044_ClearAutomaticProjectModelDefaults.ts"),
  ],
  [
    45,
    "ProjectionProjectsAutoPull",
    () => import("./Migrations/045_ProjectionProjectsAutoPull.ts"),
  ],
  [
    46,
    "RepairAutomaticSettlementTimestamps",
    () => import("./Migrations/046_RepairAutomaticSettlementTimestamps.ts"),
  ],
  [47, "ProjectionProjectIcon", () => import("./Migrations/047_ProjectionProjectIcon.ts")],
  [
    48,
    "ProjectionThreadBranchPullRequest",
    () => import("./Migrations/048_ProjectionThreadBranchPullRequest.ts"),
  ],
  [
    49,
    "ProjectionThreadsActiveOrderKey",
    () => import("./Migrations/049_ProjectionThreadsActiveOrderKey.ts"),
  ],
  [
    50,
    "ProjectionThreadPullRequests",
    () => import("./Migrations/050_ProjectionThreadPullRequests.ts"),
  ],
  [
    51,
    "ProjectionThreadMessageContext",
    () => import("./Migrations/051_ProjectionThreadMessageContext.ts"),
  ],
  [
    52,
    "ProjectionThreadTitleState",
    () => import("./Migrations/052_ProjectionThreadTitleState.ts"),
  ],
  [53, "PullRequestFilesViewed", () => import("./Migrations/053_PullRequestFilesViewed.ts")],
  [
    54,
    "ProjectionThreadsAutoSettleDisabledAt",
    () => import("./Migrations/054_ProjectionThreadsAutoSettleDisabledAt.ts"),
  ],
  // Preserve this migration's schema. Future V2 schema changes need new migrations.
  [55, "OrchestrationV2", () => import("./Migrations/055_OrchestrationV2.ts")],
  [
    56,
    "RemoveRedundantProjectionIndexes",
    () => import("./Migrations/056_RemoveRedundantProjectionIndexes.ts"),
  ],
  [57, "ScheduledTaskWebhooks", () => import("./Migrations/057_ScheduledTaskWebhooks.ts")],
  [58, "WebhookRelayDeliveries", () => import("./Migrations/058_WebhookRelayDeliveries.ts")],
  [59, "McpAppModelContext", () => import("./Migrations/059_McpAppModelContext.ts")],
  [
    60,
    "ThreadSnapshotWindowIndexes",
    () => import("./Migrations/060_ThreadSnapshotWindowIndexes.ts"),
  ],
  [61, "PullRequestReviewGuides", () => import("./Migrations/061_PullRequestReviewGuides.ts")],
  [62, "ThreadFailureLookupIndex", () => import("./Migrations/062_ThreadFailureLookupIndex.ts")],
  [63, "DropUnusedV1Projections", () => import("./Migrations/063_DropUnusedV1Projections.ts")],
  [
    64,
    "CanonicalizeThreadPullRequestLinks",
    () => import("./Migrations/064_CanonicalizeThreadPullRequestLinks.ts"),
  ],
  [65, "CodexUsageNativeTurnIndex", () => import("./Migrations/065_CodexUsageNativeTurnIndex.ts")],
  [
    66,
    "RepairClientSettlementTimestamps",
    () => import("./Migrations/066_RepairClientSettlementTimestamps.ts"),
  ],
  [67, "WebhookDedupe", () => import("./Migrations/067_WebhookDedupe.ts")],
  [68, "ShellStopRequestIndex", () => import("./Migrations/068_ShellStopRequestIndex.ts")],
  [69, "ThreadMessageSearch", () => import("./Migrations/069_ThreadMessageSearch.ts")],
  [70, "PeerLinks", () => import("./Migrations/070_PeerLinks.ts")],
  [71, "PeerLinkFence", () => import("./Migrations/071_PeerLinkFence.ts")],
  [72, "WaitingLinkRequestIndex", () => import("./Migrations/072_WaitingLinkRequestIndex.ts")],
  [73, "ActiveTurnItemIndexes", () => import("./Migrations/073_ActiveTurnItemIndexes.ts")],
  [
    74,
    "ExcludeAttachmentPlaceholdersFromSearch",
    () => import("./Migrations/074_ExcludeAttachmentPlaceholdersFromSearch.ts"),
  ],
  [75, "SubagentDeliveryState", () => import("./Migrations/075_SubagentDeliveryState.ts")],
  [
    76,
    "ProjectionProjectsPinArchive",
    () => import("./Migrations/076_ProjectionProjectsPinArchive.ts"),
  ],
  [
    77,
    "RepairBooleanSettledOverride",
    () => import("./Migrations/077_RepairBooleanSettledOverride.ts"),
  ],
  [
    78,
    "DropOrchestrationEventCorrelationIndex",
    () => import("./Migrations/078_DropOrchestrationEventCorrelationIndex.ts"),
  ],
  [79, "DelegatedRecoveryIndexes", () => import("./Migrations/079_DelegatedRecoveryIndexes.ts")],
  [80, "Users", () => import("./Migrations/080_Users.ts")],
  [81, "AuthSessionUserId", () => import("./Migrations/081_AuthSessionUserId.ts")],
  [
    82,
    "UserPasswordsTotpAndResetLinks",
    () => import("./Migrations/082_UserPasswordsTotpAndResetLinks.ts"),
  ],
  [83, "UserBoundSessions", () => import("./Migrations/083_UserBoundSessions.ts")],
  [84, "Spaces", () => import("./Migrations/084_Spaces.ts")],
  [85, "PersonalSpaceWithUser", () => import("./Migrations/085_PersonalSpaceWithUser.ts")],
  [86, "SpaceInvitations", () => import("./Migrations/086_SpaceInvitations.ts")],
  [87, "CommandReceiptActor", () => import("./Migrations/087_CommandReceiptActor.ts")],
  [88, "ScheduledTaskOwner", () => import("./Migrations/088_ScheduledTaskOwner.ts")],
  [89, "UserAccessNarrowed", () => import("./Migrations/089_UserAccessNarrowed.ts")],
  [90, "InstallationPermissions", () => import("./Migrations/090_InstallationPermissions.ts")],
  [91, "SpaceDeleting", () => import("./Migrations/091_SpaceDeleting.ts")],
  [92, "InactiveUsers", () => import("./Migrations/092_InactiveUsers.ts")],
  [93, "AuditLog", () => import("./Migrations/093_AuditLog.ts")],
  [94, "Environments", () => import("./Migrations/094_Environments.ts")],
  [95, "ProjectCheckouts", () => import("./Migrations/095_ProjectCheckouts.ts")],
  [96, "ThreadActiveEnvironment", () => import("./Migrations/096_ThreadActiveEnvironment.ts")],
  [97, "CheckpointUploads", () => import("./Migrations/097_CheckpointUploads.ts")],
  // 98 is ticket 10's.
  [99, "MoveHandoffs", () => import("./Migrations/099_MoveHandoffs.ts")],
  [100, "Sandboxes", () => import("./Migrations/100_Sandboxes.ts")],
  // 101 is unused.
  [102, "RemovePeerLinks", () => import("./Migrations/102_RemovePeerLinks.ts")],
  // 103 is unused.
  [104, "SandboxLimitDefaults", () => import("./Migrations/104_SandboxLimitDefaults.ts")],
  [106, "DedicatedMachines", () => import("./Migrations/106_DedicatedMachines.ts")],
  [
    107,
    "DedicatedSandboxCredentials",
    () => import("./Migrations/107_DedicatedSandboxCredentials.ts"),
  ],
  [108, "SpaceSandboxLimits", () => import("./Migrations/108_SpaceSandboxLimits.ts")],
  [109, "ThreadEnvironmentReleases", () => import("./Migrations/109_ThreadEnvironmentReleases.ts")],
  [110, "EnvironmentSshHosts", () => import("./Migrations/110_EnvironmentSshHosts.ts")],
  [111, "Vaults", () => import("./Migrations/111_Vaults.ts")],
  [112, "AiAccounts", () => import("./Migrations/112_AiAccounts.ts")],
  [113, "AiGatewayKeys", () => import("./Migrations/113_AiGatewayKeys.ts")],
  [114, "AiUsage", () => import("./Migrations/114_AiUsage.ts")],
  [115, "VaultReachLoss", () => import("./Migrations/115_VaultReachLoss.ts")],
  [116, "ThreadSecretValues", () => import("./Migrations/116_ThreadSecretValues.ts")],
  [117, "AiAccountMigratedKeys", () => import("./Migrations/117_AiAccountMigratedKeys.ts")],
  [118, "AiAccountReachLoss", () => import("./Migrations/118_AiAccountReachLoss.ts")],
  [119, "VaultEntryClass", () => import("./Migrations/119_VaultEntryClass.ts")],
  [120, "VaultProviderEntries", () => import("./Migrations/120_VaultProviderEntries.ts")],
  [121, "SecretProviderScopes", () => import("./Migrations/121_SecretProviderScopes.ts")],
  [122, "VaultEntryDelivery", () => import("./Migrations/122_VaultEntryDelivery.ts")],
  [123, "WorkloadIdentity", () => import("./Migrations/123_WorkloadIdentity.ts")],
  [135, "Grants", () => import("./Migrations/135_Grants.ts")],
  [136, "LentSandboxes", () => import("./Migrations/136_LentSandboxes.ts")],
  [137, "PersonalSpaceAlways", () => import("./Migrations/137_PersonalSpaceAlways.ts")],
  [138, "OrganizationCreator", () => import("./Migrations/138_OrganizationCreator.ts")],
  [139, "RegisterOwnPermissionGone", () => import("./Migrations/139_RegisterOwnPermissionGone.ts")],
  [140, "AiAccountOwners", () => import("./Migrations/140_AiAccountOwners.ts")],
  [141, "VaultEntriesSealed", () => import("./Migrations/141_VaultEntriesSealed.ts")],
  [142, "VaultGroups", () => import("./Migrations/142_VaultGroups.ts")],
  [143, "PersonalVaults", () => import("./Migrations/143_PersonalVaults.ts")],
  [144, "OwnedResourcesGone", () => import("./Migrations/144_OwnedResourcesGone.ts")],
  [
    145,
    "AiAccountAllowancesToGrants",
    () => import("./Migrations/145_AiAccountAllowancesToGrants.ts"),
  ],
  [146, "AiUsageGrant", () => import("./Migrations/146_AiUsageGrant.ts")],
  [147, "AiUsageUncachedInput", () => import("./Migrations/147_AiUsageUncachedInput.ts")],
  [148, "GrantOffersCancellable", () => import("./Migrations/148_GrantOffersCancellable.ts")],
  [149, "VaultAllowancesToGrants", () => import("./Migrations/149_VaultAllowancesToGrants.ts")],
  [150, "VaultGrantUsage", () => import("./Migrations/150_VaultGrantUsage.ts")],
  [151, "SignInSettings", () => import("./Migrations/151_SignInSettings.ts")],
  [152, "KeycloakIdentities", () => import("./Migrations/152_KeycloakIdentities.ts")],
  [153, "IdentityLoginStrength", () => import("./Migrations/153_IdentityLoginStrength.ts")],
  [
    154,
    "KeycloakManagedMemberships",
    () => import("./Migrations/154_KeycloakManagedMemberships.ts"),
  ],
  [155, "KeycloakLogout", () => import("./Migrations/155_KeycloakLogout.ts")],
  [156, "PlatformInvitations", () => import("./Migrations/156_PlatformInvitations.ts")],
  [157, "LocalSignInSwitch", () => import("./Migrations/157_LocalSignInSwitch.ts")],
  [158, "ForgetKeycloakIdTokens", () => import("./Migrations/158_ForgetKeycloakIdTokens.ts")],
  [159, "AiAccessKeys", () => import("./Migrations/159_AiAccessKeys.ts")],
  [160, "AiUsageAccessKey", () => import("./Migrations/160_AiUsageAccessKey.ts")],
  [161, "AccessKeysOfGoneSpaces", () => import("./Migrations/161_AccessKeysOfGoneSpaces.ts")],
  [162, "GrantEndings", () => import("./Migrations/162_GrantEndings.ts")],
  [163, "MakitaAccount", () => import("./Migrations/163_MakitaAccount.ts")],
  [164, "MakitaPermissions", () => import("./Migrations/164_MakitaPermissions.ts")],
  [165, "MakitaConfigs", () => import("./Migrations/165_MakitaConfigs.ts")],
  [166, "MakitaIntake", () => import("./Migrations/166_MakitaIntake.ts")],
  [167, "MakitaTasks", () => import("./Migrations/167_MakitaTasks.ts")],
  [168, "AiUsageMakita", () => import("./Migrations/168_AiUsageMakita.ts")],
  [169, "MakitaTaskWorkspace", () => import("./Migrations/169_MakitaTaskWorkspace.ts")],
  [170, "GitHubIdentities", () => import("./Migrations/170_GitHubIdentities.ts")],
  [171, "MakitaTaskCi", () => import("./Migrations/171_MakitaTaskCi.ts")],
  [172, "MakitaTriage", () => import("./Migrations/172_MakitaTriage.ts")],
  [173, "MakitaAutonomy", () => import("./Migrations/173_MakitaAutonomy.ts")],
  [174, "MakitaTaskCaps", () => import("./Migrations/174_MakitaTaskCaps.ts")],
  [175, "SpaceTools", () => import("./Migrations/175_SpaceTools.ts")],
  [176, "GrantsSpaceTools", () => import("./Migrations/176_GrantsSpaceTools.ts")],
  [177, "MakitaWorktreeCleanup", () => import("./Migrations/177_MakitaWorktreeCleanup.ts")],
  [178, "SpaceMcpSource", () => import("./Migrations/178_SpaceMcpSource.ts")],
  [179, "PlatformSettings", () => import("./Migrations/179_PlatformSettings.ts")],
  [180, "ProjectMemory", () => import("./Migrations/180_ProjectMemory.ts")],
  [181, "EnvironmentServerVersion", () => import("./Migrations/181_EnvironmentServerVersion.ts")],
  [182, "HealthEvents", () => import("./Migrations/182_HealthEvents.ts")],
  [183, "ScheduledTaskThreadMode", () => import("./Migrations/183_ScheduledTaskThreadMode.ts")],
  [
    184,
    "ProjectionMessageSearchText",
    () => import("./Migrations/184_ProjectionMessageSearchText.ts"),
  ],
  [185, "TurnItemConversationIndex", () => import("./Migrations/185_TurnItemConversationIndex.ts")],
  [186, "CommandReadIndexes", () => import("./Migrations/186_CommandReadIndexes.ts")],
  [187, "LastExecutedRunIndex", () => import("./Migrations/187_LastExecutedRunIndex.ts")],
  [188, "TurnItemCounts", () => import("./Migrations/188_TurnItemCounts.ts")],
  [189, "QueuedTurnInputIndex", () => import("./Migrations/189_QueuedTurnInputIndex.ts")],
  [
    190,
    "ProjectionProjectsCustomTitle",
    () => import("./Migrations/190_ProjectionProjectsCustomTitle.ts"),
  ],
  [191, "TurnItemTypeStatusIndex", () => import("./Migrations/191_TurnItemTypeStatusIndex.ts")],
  [192, "ShellThreadReadIndexes", () => import("./Migrations/192_ShellThreadReadIndexes.ts")],
  [193, "AuthConnectDevices", () => import("./Migrations/193_AuthConnectDevices.ts")],
  [194, "AuthConnectDeniedRequests", () => import("./Migrations/194_AuthConnectDeniedRequests.ts")],
  [
    195,
    "QueuedTurnInputIndexJsonValid",
    () => import("./Migrations/195_QueuedTurnInputIndexJsonValid.ts"),
  ],
  [196, "ProviderTurnAttemptIndex", () => import("./Migrations/196_ProviderTurnAttemptIndex.ts")],
  [
    197,
    "TurnItemMessageOrdinalIndex",
    () => import("./Migrations/197_TurnItemMessageOrdinalIndex.ts"),
  ],
  [198, "TurnItemInlineWorkOutput", () => import("./Migrations/198_TurnItemInlineWorkOutput.ts")],
  [
    199,
    "RepairStaleTitleRegeneration",
    () => import("./Migrations/199_RepairStaleTitleRegeneration.ts"),
  ],
  [200, "GuardedRootThreadIndex", () => import("./Migrations/200_GuardedRootThreadIndex.ts")],
  [201, "IssueTrackerBindings", () => import("./Migrations/201_IssueTrackerBindings.ts")],
  [202, "ActiveShellIndexIndexes", () => import("./Migrations/202_ActiveShellIndexIndexes.ts")],
  [203, "BackgroundRecoveryIndexes", () => import("./Migrations/203_BackgroundRecoveryIndexes.ts")],
  [204, "TurnStartReadIndexes", () => import("./Migrations/204_TurnStartReadIndexes.ts")],
  [205, "DelegatedTaskReadIndexes", () => import("./Migrations/205_DelegatedTaskReadIndexes.ts")],
  [206, "ThreadItemCounts", () => import("./Migrations/206_ThreadItemCounts.ts")],
  [
    207,
    "IssueTrackerAdditionalScopes",
    () => import("./Migrations/207_IssueTrackerAdditionalScopes.ts"),
  ],
  [
    208,
    "ProjectionProjectsTrackedFolders",
    () => import("./Migrations/208_ProjectionProjectsTrackedFolders.ts"),
  ],
  [209, "TaskFolders", () => import("./Migrations/209_TaskFolders.ts")],
  [210, "WorktreePathKeyIndex", () => import("./Migrations/210_WorktreePathKeyIndex.ts")],
  [211, "DeferredSlashCommandIndex", () => import("./Migrations/211_DeferredSlashCommandIndex.ts")],
  [212, "AgentFeedback", () => import("./Migrations/212_AgentFeedback.ts")],
  [213, "IssueTrackerAccounts", () => import("./Migrations/213_IssueTrackerAccounts.ts")],
  [214, "Workflows", () => import("./Migrations/214_Workflows.ts")],
  [215, "SupersededRunAttemptIndex", () => import("./Migrations/215_SupersededRunAttemptIndex.ts")],
  [216, "LayoutCommandApprovals", () => import("./Migrations/216_LayoutCommandApprovals.ts")],
  [217, "WorkflowSkippedRuns", () => import("./Migrations/217_WorkflowSkippedRuns.ts")],
  [218, "WorkflowRunIndexes", () => import("./Migrations/218_WorkflowRunIndexes.ts")],
  [219, "WorkflowRunTags", () => import("./Migrations/219_WorkflowRunTags.ts")],
  [220, "ForkHistoryMembership", () => import("./Migrations/220_ForkHistoryMembership.ts")],
  [221, "WorkflowMailSender", () => import("./Migrations/221_WorkflowMailSender.ts")],
  [222, "WorkflowPools", () => import("./Migrations/222_WorkflowPools.ts")],
  [223, "WorkflowRunSubject", () => import("./Migrations/223_WorkflowRunSubject.ts")],
  [
    224,
    "PeerLinkReachabilityErrors",
    () => import("./Migrations/224_PeerLinkReachabilityErrors.ts"),
  ],
  [225, "AgentFeedbackErrorCode", () => import("./Migrations/225_AgentFeedbackErrorCode.ts")],
  [226, "WorkflowOpenedRunReceipts", () => import("./Migrations/226_WorkflowOpenedRunReceipts.ts")],
  [227, "WorkflowRunTagIndex", () => import("./Migrations/227_WorkflowRunTagIndex.ts")],
  [228, "PullRequestThreadIndex", () => import("./Migrations/228_PullRequestThreadIndex.ts")],
  [
    229,
    "WorkflowRunReferenceLookup",
    () => import("./Migrations/229_WorkflowRunReferenceLookup.ts"),
  ],
  [
    230,
    "ScheduledTaskPendingOutcome",
    () => import("./Migrations/230_ScheduledTaskPendingOutcome.ts"),
  ],
  [231, "ScheduledRunPromptIndex", () => import("./Migrations/231_ScheduledRunPromptIndex.ts")],
  [
    232,
    "RunRestartContinuationIndex",
    () => import("./Migrations/232_RunRestartContinuationIndex.ts"),
  ],
  [233, "PendingSettleScripts", () => import("./Migrations/233_PendingSettleScripts.ts")],
  [234, "CleanMessageSearchIndex", () => import("./Migrations/234_CleanMessageSearchIndex.ts")],
  [235, "WorkflowRunResultPreviews", () => import("./Migrations/235_WorkflowRunResultPreviews.ts")],
  [
    236,
    "DropCommandReceiptSequenceIndex",
    () => import("./Migrations/236_DropCommandReceiptSequenceIndex.ts"),
  ],
  [
    237,
    "StripStoredToolOutputImageBytes",
    () => import("./Migrations/237_StripStoredToolOutputImageBytes.ts"),
  ],
  [
    238,
    "RefreshLinkLabelSearchText",
    () => import("./Migrations/238_RefreshLinkLabelSearchText.ts"),
  ],
  [239, "ScheduledTaskGateScript", () => import("./Migrations/239_ScheduledTaskGateScript.ts")],
  [
    240,
    "DropUnusedNodeAndTurnItemIndexes",
    () => import("./Migrations/240_DropUnusedNodeAndTurnItemIndexes.ts"),
  ],
  [241, "EffectClaimIndex", () => import("./Migrations/241_EffectClaimIndex.ts")],
  [
    242,
    "ActiveShellIndexDelegatedFrom",
    () => import("./Migrations/242_ActiveShellIndexDelegatedFrom.ts"),
  ],
  [
    243,
    "TurnItemFoldPlanningIndexes",
    () => import("./Migrations/243_TurnItemFoldPlanningIndexes.ts"),
  ],
  [244, "LimitRecoveryWakeIndex", () => import("./Migrations/244_LimitRecoveryWakeIndex.ts")],
  [245, "PendingHandoffIndex", () => import("./Migrations/245_PendingHandoffIndex.ts")],
  [246, "ThreadWorktreeLookupIndex", () => import("./Migrations/246_ThreadWorktreeLookupIndex.ts")],
  [247, "IssueThreadIndex", () => import("./Migrations/247_IssueThreadIndex.ts")],
  [248, "ScheduledTaskSendMode", () => import("./Migrations/248_ScheduledTaskSendMode.ts")],
  [
    249,
    "SubagentResultTransferIndex",
    () => import("./Migrations/249_SubagentResultTransferIndex.ts"),
  ],
  [250, "EffectOutboxPruneIndex", () => import("./Migrations/250_EffectOutboxPruneIndex.ts")],
  [251, "WorkflowStepThreadIndex", () => import("./Migrations/251_WorkflowStepThreadIndex.ts")],
  [252, "HomeWidgets", () => import("./Migrations/252_HomeWidgets.ts")],
  [
    253,
    "HomeWidgetInlineWorkOutput",
    () => import("./Migrations/253_HomeWidgetInlineWorkOutput.ts"),
  ],
  [254, "ActiveThreadGroupIndex", () => import("./Migrations/254_ActiveThreadGroupIndex.ts")],
  [255, "WebhookTaskDueIndex", () => import("./Migrations/255_WebhookTaskDueIndex.ts")],
  [256, "GuestShareLookupIndex", () => import("./Migrations/256_GuestShareLookupIndex.ts")],
  [257, "RunUpdatedEventIndex", () => import("./Migrations/257_RunUpdatedEventIndex.ts")],
  [
    258,
    "WorkflowRunsByWorkflowIndex",
    () => import("./Migrations/258_WorkflowRunsByWorkflowIndex.ts"),
  ],
  [259, "WorkflowExpiryIndexes", () => import("./Migrations/259_WorkflowExpiryIndexes.ts")],
  [260, "WorkflowRunningStepIndex", () => import("./Migrations/260_WorkflowRunningStepIndex.ts")],
  [261, "FreshContextRunIndex", () => import("./Migrations/261_FreshContextRunIndex.ts")],
  [
    262,
    "WorkflowRunsParentWaitIndex",
    () => import("./Migrations/262_WorkflowRunsParentWaitIndex.ts"),
  ],
  [263, "LiveRunForkIndex", () => import("./Migrations/263_LiveRunForkIndex.ts")],
  [
    264,
    "ProjectSettledThreadsIndex",
    () => import("./Migrations/264_ProjectSettledThreadsIndex.ts"),
  ],
  [
    265,
    "TimelineHistoryReadIndexes",
    () => import("./Migrations/265_TimelineHistoryReadIndexes.ts"),
  ],
  [
    266,
    "LegacyCommandReceiptsIndex",
    () => import("./Migrations/266_LegacyCommandReceiptsIndex.ts"),
  ],
  [267, "ThreadMessageCjkSearch", () => import("./Migrations/267_ThreadMessageCjkSearch.ts")],
  [
    268,
    "ProviderThreadNativeIdIndex",
    () => import("./Migrations/268_ProviderThreadNativeIdIndex.ts"),
  ],
] as const;

export const migrationManifest = migrationEntries.map(([id, name]) => [id, name] as const);

// Startup screens warn before steps that scan or rewrite every turn item, event, or message.
const LONG_MIGRATION_IDS: ReadonlySet<number> = new Set([
  60, 62, 64, 66, 68, 69, 72, 73, 184, 185, 188, 189, 191, 195, 197, 198, 203, 234, 237, 238, 243,
  253, 257, 265, 267,
]);

// SQLite skips overflow pages during index builds, defeating filesystem read-ahead.
// Closing another descriptor here would drop SQLite's POSIX locks. Only a child opens the file.
const migrationPrefetch = Effect.fn("migrationPrefetch")(
  function* () {
    const platform = yield* HostProcess.Platform;
    if (platform !== "darwin" && platform !== "linux") return;
    const spawner = yield* Effect.serviceOption(ChildProcessSpawner.ChildProcessSpawner);
    if (Option.isNone(spawner)) return;
    const sql = yield* SqlClient.SqlClient;
    const [db] = yield* sql<{ file: string; bytes: number }>`
      SELECT file, page_count * page_size AS bytes
      FROM pragma_database_list, pragma_page_count, pragma_page_size
      WHERE name = 'main'
    `;
    const MiB = 1024 * 1024;
    if (!db?.file || db.bytes < 128 * MiB) return;
    const readCommand = (skip: number, count: number) =>
      ChildProcess.make(
        "/bin/dd",
        [`if=${db.file}`, "of=/dev/null", `bs=${MiB}`, `skip=${skip}`, `count=${count}`],
        {
          stdin: "ignore",
          stdout: "ignore",
          stderr: "ignore",
          ...(platform === "linux" ? { forceKillAfter: "2 seconds" } : {}),
        },
      );

    if (platform === "darwin") {
      const totalMemory = yield* HostProcess.TotalMemoryBytes;
      yield* spawner.value.spawn(readCommand(0, Math.floor(totalMemory() / 2 / MiB)));
      return;
    }

    // Node accounts for the process's cgroup limit. Leave room for the WAL and other allocations.
    const available = yield* HostProcess.AvailableMemoryBytes;
    const count = Math.min(
      Math.ceil(db.bytes / (4 * MiB)),
      Math.floor((available() * 0.75) / (4 * MiB)),
    );
    if (count < 1) return;
    // exitCode scopes each child to its read so a failure stops the other readers before migrations run.
    const read = Effect.fn("Migrations.readRange")(function* (skip: number) {
      const code = yield* spawner.value.exitCode(readCommand(skip, count));
      if (code !== 0) return yield* Effect.fail(code);
    });
    return Effect.forEach([0, count, 2 * count, 3 * count], read, {
      concurrency: "unbounded",
      discard: true,
    }).pipe(Effect.ignore);
  },
  Effect.catch(() => Effect.undefined),
);

const makeMigrationLoader = (throughId?: number): Migrator.Loader<never> =>
  Effect.succeed(
    migrationEntries
      .filter(([id]) => throughId === undefined || id <= throughId)
      .map(([id, name, load]) => [id, name, Effect.promise(load)] as const),
  );

const FIRST_V2_MIGRATION_ID = 55;
const manifestNames = new Map<number, string>(migrationManifest);
export const BUILD_MIGRATION_HEAD = Math.max(...migrationManifest.map(([id]) => id));
type MigrationRow = { readonly id: number; readonly name: string };

// Refuses a history that would skip this build's V2 schema. Ids this build does not know stay
// warnings: a Hub rolled back to its previous version must still start.
export function checkMigrationHistory(
  recorded: ReadonlyArray<MigrationRow>,
  throughId = BUILD_MIGRATION_HEAD,
) {
  // Preview ids move before the migrator skips everything up to the highest recorded id.
  const history =
    throughId < FIRST_V2_MIGRATION_ID ? recorded : reconciledV2PreviewHistory(recorded);
  if (history === null) {
    return {
      reason:
        "Cannot upgrade V2 preview with unexpected later migrations. Start the build that wrote this database.",
    };
  }
  const latest = history.at(-1)?.id ?? 0;
  const names = new Map(history.map(({ id, name }) => [id, name]));
  for (const [id, name] of migrationManifest) {
    if (id < FIRST_V2_MIGRATION_ID || id > latest || id > throughId) continue;
    const actual = names.get(id);
    if (actual !== name) {
      return {
        reason: `This database's migration history would skip ${id}_${name} (recorded: ${actual ?? "nothing"}). Start the build that wrote it, or report this migration history so an upgrade path can be added.`,
      };
    }
  }
  return { history, latest, preview: history !== recorded };
}

export const checkMigrations = Effect.fn("checkMigrations")(function* (throughId?: number) {
  const sql = yield* SqlClient.SqlClient;
  const tables = yield* sql`
    SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'effect_sql_migrations'
  `;
  if (tables.length === 0) return { latest: 0, preview: false };
  const recorded = yield* sql<MigrationRow>`
    SELECT migration_id AS id, name FROM effect_sql_migrations ORDER BY migration_id
  `;
  const result = checkMigrationHistory(recorded, throughId);
  if (result.reason !== undefined) {
    return yield* new Migrator.MigrationError({ kind: "BadState", message: result.reason });
  }
  const divergent = result.history.flatMap(({ id, name }) => {
    const expected = manifestNames.get(id);
    return expected === name ? [] : [`${id}:${name} (this build: ${expected ?? "unknown"})`];
  });
  if (divergent.length > 0) {
    yield* Effect.logWarning(
      "Database migration history diverges from this build; recorded migration ids are skipped, not reconciled by name.",
    ).pipe(Effect.annotateLogs({ divergent }));
  }
  return { latest: result.latest, preview: result.preview };
});

export const isDatabaseBusy = (cause: unknown) =>
  SqlError.isSqlError(cause) && cause.reason._tag === "LockTimeoutError";

// Closing a writer can checkpoint a WAL left by a crashed server, even without a single write.
export const checkDatabaseFile = Effect.fn("checkDatabaseFile")(function* (
  filename: string,
  options?: {
    readonly writerWorker?: boolean;
    readonly sqliteClientLayer?: typeof NodeSqliteClient.layer;
  },
) {
  const clientLayer = options?.sqliteClientLayer ?? NodeSqliteClient.layer;
  yield* checkMigrations().pipe(
    Effect.provide(
      clientLayer({
        ...(options?.writerWorker === undefined ? {} : { writerWorker: options.writerWorker }),
        filename,
        readonly: true,
      }),
    ),
  );
});

const run = Migrator.make({});

export interface RunMigrationsOptions {
  readonly toMigrationInclusive?: number | undefined;
}

export const runMigrations = Effect.fn("runMigrations")(function* ({
  toMigrationInclusive,
}: RunMigrationsOptions = {}) {
  const progress = yield* Effect.serviceOption(DatabaseMigrationProgress.DatabaseMigrationProgress);
  const { latest: latestRecordedId, preview } = yield* checkMigrations(toMigrationInclusive);
  // The desktop waits past its readiness budget until the finished line follows this one.
  if (preview || latestRecordedId < (toMigrationInclusive ?? BUILD_MIGRATION_HEAD)) {
    yield* Effect.log(DATABASE_MIGRATIONS_STARTED_MESSAGE);
  }
  const previewMigrations = preview ? yield* reconcileV2PreviewMigration() : [];
  const pending = migrationEntries.filter(
    ([id]) =>
      id > latestRecordedId && (toMigrationInclusive === undefined || id <= toMigrationInclusive),
  );
  // One transaction per migration: an index build on a large database can take minutes, and a
  // restart then resumes after the last finished migration instead of rolling all of them back.
  const executedMigrations: Array<readonly [id: number, name: string]> = [...previewMigrations];
  yield* Effect.gen(function* () {
    const prefetch =
      latestRecordedId > 0 && pending.some(([id]) => id === 243 || id === 253 || id === 257)
        ? yield* migrationPrefetch()
        : undefined;
    for (const [index, [id, name]] of pending.entries()) {
      const step = {
        current: index + 1,
        total: pending.length,
        ...(LONG_MIGRATION_IDS.has(id) || (index === 0 && prefetch) ? { long: true } : {}),
      };
      if (Option.isSome(progress)) {
        yield* Ref.set(progress.value.current, step);
      }
      if (latestRecordedId > 0) {
        yield* Effect.log(formatDatabaseMigrationProgress(step)).pipe(
          Effect.annotateLogs({
            migration: `${id}_${name}`,
            progress: `${index + 1} of ${pending.length}`,
          }),
        );
      }
      if (index === 0 && prefetch) yield* prefetch;
      executedMigrations.push(...(yield* run({ loader: makeMigrationLoader(id) })));
    }
  }).pipe(
    Effect.scoped,
    Effect.ensuring(Option.isSome(progress) ? Ref.set(progress.value.current, null) : Effect.void),
  );
  const migrations = executedMigrations.map(([id, name]) => `${id}_${name}`);
  yield* migrations.length === 0
    ? Effect.logDebug("Database schema is current")
    : Effect.log(DATABASE_MIGRATIONS_FINISHED_MESSAGE).pipe(Effect.annotateLogs({ migrations }));

  return executedMigrations;
});
