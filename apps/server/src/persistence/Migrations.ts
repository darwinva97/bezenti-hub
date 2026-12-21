import * as Migrator from "effect/sql/Migrator";
import * as Effect from "effect/Effect";
import * as SqlClient from "effect/sql/SqlClient";
import * as Option from "effect/Option";
import * as Ref from "effect/Ref";
import * as DatabaseMigrationProgress from "./DatabaseMigrationProgress.ts";
import {
  DATABASE_MIGRATION_PROGRESS_MESSAGE,
  DATABASE_MIGRATIONS_FINISHED_MESSAGE,
  DATABASE_MIGRATIONS_STARTED_MESSAGE,
} from "@t3tools/shared/databaseMigrationLog";
import { reconcileV2PreviewMigration } from "./reconcileV2PreviewMigration.ts";

import Migration0001 from "./Migrations/001_OrchestrationEvents.ts";
import Migration0002 from "./Migrations/002_OrchestrationCommandReceipts.ts";
import Migration0003 from "./Migrations/003_CheckpointDiffBlobs.ts";
import Migration0004 from "./Migrations/004_ProviderSessionRuntime.ts";
import Migration0005 from "./Migrations/005_Projections.ts";
import Migration0006 from "./Migrations/006_ProjectionThreadSessionRuntimeModeColumns.ts";
import Migration0007 from "./Migrations/007_ProjectionThreadMessageAttachments.ts";
import Migration0008 from "./Migrations/008_ProjectionThreadActivitySequence.ts";
import Migration0009 from "./Migrations/009_ProviderSessionRuntimeMode.ts";
import Migration0010 from "./Migrations/010_ProjectionThreadsRuntimeMode.ts";
import Migration0011 from "./Migrations/011_OrchestrationThreadCreatedRuntimeMode.ts";
import Migration0012 from "./Migrations/012_ProjectionThreadsInteractionMode.ts";
import Migration0013 from "./Migrations/013_ProjectionThreadProposedPlans.ts";
import Migration0014 from "./Migrations/014_ProjectionThreadProposedPlanImplementation.ts";
import Migration0015 from "./Migrations/015_ProjectionTurnsSourceProposedPlan.ts";
import Migration0016 from "./Migrations/016_CanonicalizeModelSelections.ts";
import Migration0017 from "./Migrations/017_ProjectionThreadsArchivedAt.ts";
import Migration0018 from "./Migrations/018_ProjectionThreadsArchivedAtIndex.ts";
import Migration0019 from "./Migrations/019_ProjectionSnapshotLookupIndexes.ts";
import Migration0020 from "./Migrations/020_AuthAccessManagement.ts";
import Migration0021 from "./Migrations/021_AuthSessionClientMetadata.ts";
import Migration0022 from "./Migrations/022_AuthSessionLastConnectedAt.ts";
import Migration0023 from "./Migrations/023_ProjectionThreadShellSummary.ts";
import Migration0024 from "./Migrations/024_BackfillProjectionThreadShellSummary.ts";
import Migration0025 from "./Migrations/025_CleanupInvalidProjectionPendingApprovals.ts";
import Migration0026 from "./Migrations/026_CanonicalizeModelSelectionOptions.ts";
import Migration0027 from "./Migrations/027_ProviderSessionRuntimeInstanceId.ts";
import Migration0028 from "./Migrations/028_ProjectionThreadSessionInstanceId.ts";
import Migration0029 from "./Migrations/029_ProjectionThreadDetailOrderingIndexes.ts";
import Migration0030 from "./Migrations/030_ProjectionThreadShellArchiveIndexes.ts";
import Migration0031 from "./Migrations/031_AuthAuthorizationScopes.ts";
import Migration0032 from "./Migrations/032_AuthPairingProofKeyThumbprint.ts";
import Migration0033 from "./Migrations/033_ProjectionThreadsSettled.ts";
import Migration0034 from "./Migrations/034_ProjectionThreadsSnoozed.ts";
import Migration0035 from "./Migrations/035_ProjectionThreadTitleRegeneration.ts";
import Migration0036 from "./Migrations/036_ProjectionThreadsPinned.ts";
import Migration0037 from "./Migrations/037_ProjectionTurnsKeysetIndex.ts";
import Migration0038 from "./Migrations/038_ProjectionThreadsPinOrderKey.ts";
import Migration0039 from "./Migrations/039_ProjectionProjectsDefaultThreadEnvMode.ts";
import Migration0040 from "./Migrations/040_ProjectionProjectFaviconPath.ts";
import Migration0041 from "./Migrations/041_AuthSessionClientConnection.ts";
import Migration0042 from "./Migrations/042_ProjectionThreadLinkedPullRequest.ts";
import Migration0043 from "./Migrations/043_ProjectionThreadsUnsettledAt.ts";
import Migration0044 from "./Migrations/044_ClearAutomaticProjectModelDefaults.ts";
import Migration0045 from "./Migrations/045_ProjectionProjectsAutoPull.ts";
import Migration0046 from "./Migrations/046_RepairAutomaticSettlementTimestamps.ts";
import Migration0047 from "./Migrations/047_ProjectionProjectIcon.ts";
import Migration0048 from "./Migrations/048_ProjectionThreadBranchPullRequest.ts";
import Migration0049 from "./Migrations/049_ProjectionThreadsActiveOrderKey.ts";
import Migration0050 from "./Migrations/050_ProjectionThreadPullRequests.ts";
import Migration0051 from "./Migrations/051_ProjectionThreadMessageContext.ts";
import Migration0052 from "./Migrations/052_ProjectionThreadTitleState.ts";
import Migration0053 from "./Migrations/053_PullRequestFilesViewed.ts";
import Migration0054 from "./Migrations/054_ProjectionThreadsAutoSettleDisabledAt.ts";
import Migration0055 from "./Migrations/055_OrchestrationV2.ts";
import Migration0056 from "./Migrations/056_RemoveRedundantProjectionIndexes.ts";
import Migration0057 from "./Migrations/057_ScheduledTaskWebhooks.ts";
import Migration0058 from "./Migrations/058_WebhookRelayDeliveries.ts";
import Migration0059 from "./Migrations/059_McpAppModelContext.ts";
import Migration0060 from "./Migrations/060_ThreadSnapshotWindowIndexes.ts";
import Migration0061 from "./Migrations/061_PullRequestReviewGuides.ts";
import Migration0062 from "./Migrations/062_ThreadFailureLookupIndex.ts";
import Migration0063 from "./Migrations/063_DropUnusedV1Projections.ts";
import Migration0064 from "./Migrations/064_CanonicalizeThreadPullRequestLinks.ts";
import Migration0065 from "./Migrations/065_CodexUsageNativeTurnIndex.ts";
import Migration0066 from "./Migrations/066_RepairClientSettlementTimestamps.ts";
import Migration0067 from "./Migrations/067_WebhookDedupe.ts";
import Migration0068 from "./Migrations/068_ShellStopRequestIndex.ts";
import Migration0069 from "./Migrations/069_ThreadMessageSearch.ts";
import Migration0070 from "./Migrations/070_PeerLinks.ts";
import Migration0071 from "./Migrations/071_PeerLinkFence.ts";
import Migration0072 from "./Migrations/072_WaitingLinkRequestIndex.ts";
import Migration0073 from "./Migrations/073_ActiveTurnItemIndexes.ts";
import Migration0074 from "./Migrations/074_ExcludeAttachmentPlaceholdersFromSearch.ts";
import Migration0075 from "./Migrations/075_SubagentDeliveryState.ts";
import Migration0076 from "./Migrations/076_ProjectionProjectsPinArchive.ts";
import Migration0077 from "./Migrations/077_RepairBooleanSettledOverride.ts";
import Migration0078 from "./Migrations/078_DropOrchestrationEventCorrelationIndex.ts";
import Migration0079 from "./Migrations/079_DelegatedRecoveryIndexes.ts";
import Migration0080 from "./Migrations/080_Users.ts";
import Migration0081 from "./Migrations/081_AuthSessionUserId.ts";
import Migration0082 from "./Migrations/082_UserPasswordsTotpAndResetLinks.ts";
import Migration0083 from "./Migrations/083_UserBoundSessions.ts";
import Migration0084 from "./Migrations/084_Spaces.ts";
import Migration0085 from "./Migrations/085_PersonalSpaceWithUser.ts";
import Migration0086 from "./Migrations/086_SpaceInvitations.ts";
import Migration0087 from "./Migrations/087_CommandReceiptActor.ts";
import Migration0088 from "./Migrations/088_ScheduledTaskOwner.ts";
import Migration0089 from "./Migrations/089_UserAccessNarrowed.ts";
import Migration0090 from "./Migrations/090_InstallationPermissions.ts";
import Migration0091 from "./Migrations/091_SpaceDeleting.ts";
import Migration0092 from "./Migrations/092_InactiveUsers.ts";
import Migration0093 from "./Migrations/093_AuditLog.ts";
import Migration0094 from "./Migrations/094_Environments.ts";
import Migration0095 from "./Migrations/095_ProjectCheckouts.ts";
import Migration0096 from "./Migrations/096_ThreadActiveEnvironment.ts";
import Migration0097 from "./Migrations/097_CheckpointUploads.ts";
import Migration0099 from "./Migrations/099_MoveHandoffs.ts";
import Migration0100 from "./Migrations/100_Sandboxes.ts";
import Migration0102 from "./Migrations/102_RemovePeerLinks.ts";
import Migration0104 from "./Migrations/104_SandboxLimitDefaults.ts";
import Migration0106 from "./Migrations/106_DedicatedMachines.ts";
import Migration0107 from "./Migrations/107_DedicatedSandboxCredentials.ts";
import Migration0108 from "./Migrations/108_SpaceSandboxLimits.ts";
import Migration0109 from "./Migrations/109_ThreadEnvironmentReleases.ts";
import Migration0110 from "./Migrations/110_EnvironmentSshHosts.ts";
import Migration0111 from "./Migrations/111_Vaults.ts";
import Migration0112 from "./Migrations/112_AiAccounts.ts";
import Migration0113 from "./Migrations/113_AiGatewayKeys.ts";
import Migration0114 from "./Migrations/114_AiUsage.ts";
import Migration0115 from "./Migrations/115_VaultReachLoss.ts";
import Migration0116 from "./Migrations/116_ThreadSecretValues.ts";
import Migration0117 from "./Migrations/117_AiAccountMigratedKeys.ts";
import Migration0118 from "./Migrations/118_AiAccountReachLoss.ts";
import Migration0119 from "./Migrations/119_VaultEntryClass.ts";
import Migration0120 from "./Migrations/120_VaultProviderEntries.ts";
import Migration0121 from "./Migrations/121_SecretProviderScopes.ts";
import Migration0122 from "./Migrations/122_VaultEntryDelivery.ts";
import Migration0123 from "./Migrations/123_WorkloadIdentity.ts";
import Migration0135 from "./Migrations/135_Grants.ts";
import Migration0136 from "./Migrations/136_LentSandboxes.ts";
import Migration0137 from "./Migrations/137_PersonalSpaceAlways.ts";
import Migration0138 from "./Migrations/138_OrganizationCreator.ts";
import Migration0139 from "./Migrations/139_RegisterOwnPermissionGone.ts";
import Migration0140 from "./Migrations/140_AiAccountOwners.ts";
import Migration0141 from "./Migrations/141_VaultEntriesSealed.ts";
import Migration0142 from "./Migrations/142_VaultGroups.ts";
import Migration0143 from "./Migrations/143_PersonalVaults.ts";
import Migration0144 from "./Migrations/144_OwnedResourcesGone.ts";
import Migration0145 from "./Migrations/145_AiAccountAllowancesToGrants.ts";
import Migration0146 from "./Migrations/146_AiUsageGrant.ts";
import Migration0147 from "./Migrations/147_AiUsageUncachedInput.ts";
import Migration0148 from "./Migrations/148_GrantOffersCancellable.ts";
import Migration0149 from "./Migrations/149_VaultAllowancesToGrants.ts";
import Migration0150 from "./Migrations/150_VaultGrantUsage.ts";
import Migration0151 from "./Migrations/151_SignInSettings.ts";
import Migration0152 from "./Migrations/152_KeycloakIdentities.ts";
import Migration0153 from "./Migrations/153_IdentityLoginStrength.ts";
import Migration0154 from "./Migrations/154_KeycloakManagedMemberships.ts";
import Migration0155 from "./Migrations/155_KeycloakLogout.ts";
import Migration0156 from "./Migrations/156_PlatformInvitations.ts";
import Migration0157 from "./Migrations/157_LocalSignInSwitch.ts";
import Migration0158 from "./Migrations/158_ForgetKeycloakIdTokens.ts";
import Migration0159 from "./Migrations/159_AiAccessKeys.ts";
import Migration0160 from "./Migrations/160_AiUsageAccessKey.ts";
import Migration0161 from "./Migrations/161_AccessKeysOfGoneSpaces.ts";
import Migration0162 from "./Migrations/162_GrantEndings.ts";
import Migration0163 from "./Migrations/163_MakitaAccount.ts";
import Migration0164 from "./Migrations/164_MakitaPermissions.ts";
import Migration0165 from "./Migrations/165_MakitaConfigs.ts";
import Migration0166 from "./Migrations/166_MakitaIntake.ts";
import Migration0167 from "./Migrations/167_MakitaTasks.ts";
import Migration0168 from "./Migrations/168_AiUsageMakita.ts";
import Migration0169 from "./Migrations/169_MakitaTaskWorkspace.ts";
import Migration0170 from "./Migrations/170_GitHubIdentities.ts";
import Migration0171 from "./Migrations/171_MakitaTaskCi.ts";
import Migration0172 from "./Migrations/172_MakitaTriage.ts";
import Migration0173 from "./Migrations/173_MakitaAutonomy.ts";
import Migration0174 from "./Migrations/174_MakitaTaskCaps.ts";
import Migration0175 from "./Migrations/175_SpaceTools.ts";
import Migration0176 from "./Migrations/176_GrantsSpaceTools.ts";
import Migration0177 from "./Migrations/177_MakitaWorktreeCleanup.ts";
import Migration0178 from "./Migrations/178_SpaceMcpSource.ts";
import Migration0179 from "./Migrations/179_PlatformSettings.ts";
import Migration0180 from "./Migrations/180_ProjectMemory.ts";
import Migration0181 from "./Migrations/181_EnvironmentServerVersion.ts";
import Migration0182 from "./Migrations/182_HealthEvents.ts";
import Migration0183 from "./Migrations/183_ScheduledTaskThreadMode.ts";
import Migration0184 from "./Migrations/184_ProjectionMessageSearchText.ts";
import Migration0185 from "./Migrations/185_TurnItemConversationIndex.ts";
import Migration0186 from "./Migrations/186_CommandReadIndexes.ts";
import Migration0187 from "./Migrations/187_LastExecutedRunIndex.ts";
import Migration0188 from "./Migrations/188_TurnItemCounts.ts";
import Migration0189 from "./Migrations/189_QueuedTurnInputIndex.ts";
import Migration0190 from "./Migrations/190_ProjectionProjectsCustomTitle.ts";
import Migration0191 from "./Migrations/191_TurnItemTypeStatusIndex.ts";
import Migration0192 from "./Migrations/192_ShellThreadReadIndexes.ts";
import Migration0193 from "./Migrations/193_AuthConnectDevices.ts";
import Migration0194 from "./Migrations/194_AuthConnectDeniedRequests.ts";
import Migration0195 from "./Migrations/195_QueuedTurnInputIndexJsonValid.ts";
import Migration0196 from "./Migrations/196_ProviderTurnAttemptIndex.ts";
import Migration0197 from "./Migrations/197_TurnItemMessageOrdinalIndex.ts";
import Migration0198 from "./Migrations/198_TurnItemInlineWorkOutput.ts";
import Migration0199 from "./Migrations/199_RepairStaleTitleRegeneration.ts";
import Migration0200 from "./Migrations/200_GuardedRootThreadIndex.ts";
import Migration0201 from "./Migrations/201_IssueTrackerBindings.ts";
import Migration0202 from "./Migrations/202_ActiveShellIndexIndexes.ts";
import Migration0203 from "./Migrations/203_BackgroundRecoveryIndexes.ts";
import Migration0204 from "./Migrations/204_TurnStartReadIndexes.ts";
import Migration0205 from "./Migrations/205_DelegatedTaskReadIndexes.ts";
import Migration0206 from "./Migrations/206_ThreadItemCounts.ts";
import Migration0207 from "./Migrations/207_IssueTrackerAdditionalScopes.ts";
import Migration0208 from "./Migrations/208_ProjectionProjectsTrackedFolders.ts";
import Migration0209 from "./Migrations/209_TaskFolders.ts";
import Migration0210 from "./Migrations/210_WorktreePathKeyIndex.ts";
import Migration0211 from "./Migrations/211_DeferredSlashCommandIndex.ts";
import Migration0212 from "./Migrations/212_AgentFeedback.ts";
import Migration0213 from "./Migrations/213_IssueTrackerAccounts.ts";
import Migration0214 from "./Migrations/214_Workflows.ts";
import Migration0215 from "./Migrations/215_SupersededRunAttemptIndex.ts";
import Migration0216 from "./Migrations/216_LayoutCommandApprovals.ts";
import Migration0217 from "./Migrations/217_WorkflowSkippedRuns.ts";
import Migration0218 from "./Migrations/218_WorkflowRunIndexes.ts";
import Migration0219 from "./Migrations/219_WorkflowRunTags.ts";
import Migration0220 from "./Migrations/220_ForkHistoryMembership.ts";
import Migration0221 from "./Migrations/221_WorkflowMailSender.ts";
import Migration0222 from "./Migrations/222_WorkflowPools.ts";
import Migration0223 from "./Migrations/223_WorkflowRunSubject.ts";

const migrationEntries = [
  [1, "OrchestrationEvents", Migration0001],
  [2, "OrchestrationCommandReceipts", Migration0002],
  [3, "CheckpointDiffBlobs", Migration0003],
  [4, "ProviderSessionRuntime", Migration0004],
  [5, "Projections", Migration0005],
  [6, "ProjectionThreadSessionRuntimeModeColumns", Migration0006],
  [7, "ProjectionThreadMessageAttachments", Migration0007],
  [8, "ProjectionThreadActivitySequence", Migration0008],
  [9, "ProviderSessionRuntimeMode", Migration0009],
  [10, "ProjectionThreadsRuntimeMode", Migration0010],
  [11, "OrchestrationThreadCreatedRuntimeMode", Migration0011],
  [12, "ProjectionThreadsInteractionMode", Migration0012],
  [13, "ProjectionThreadProposedPlans", Migration0013],
  [14, "ProjectionThreadProposedPlanImplementation", Migration0014],
  [15, "ProjectionTurnsSourceProposedPlan", Migration0015],
  [16, "CanonicalizeModelSelections", Migration0016],
  [17, "ProjectionThreadsArchivedAt", Migration0017],
  [18, "ProjectionThreadsArchivedAtIndex", Migration0018],
  [19, "ProjectionSnapshotLookupIndexes", Migration0019],
  [20, "AuthAccessManagement", Migration0020],
  [21, "AuthSessionClientMetadata", Migration0021],
  [22, "AuthSessionLastConnectedAt", Migration0022],
  [23, "ProjectionThreadShellSummary", Migration0023],
  [24, "BackfillProjectionThreadShellSummary", Migration0024],
  [25, "CleanupInvalidProjectionPendingApprovals", Migration0025],
  [26, "CanonicalizeModelSelectionOptions", Migration0026],
  [27, "ProviderSessionRuntimeInstanceId", Migration0027],
  [28, "ProjectionThreadSessionInstanceId", Migration0028],
  [29, "ProjectionThreadDetailOrderingIndexes", Migration0029],
  [30, "ProjectionThreadShellArchiveIndexes", Migration0030],
  [31, "AuthAuthorizationScopes", Migration0031],
  [32, "AuthPairingProofKeyThumbprint", Migration0032],
  [33, "ProjectionThreadsSettled", Migration0033],
  [34, "ProjectionThreadsSnoozed", Migration0034],
  [35, "ProjectionThreadTitleRegeneration", Migration0035],
  [36, "ProjectionThreadsPinned", Migration0036],
  [37, "ProjectionTurnsKeysetIndex", Migration0037],
  [38, "ProjectionThreadsPinOrderKey", Migration0038],
  [39, "ProjectionProjectsDefaultThreadEnvMode", Migration0039],
  [40, "ProjectionProjectFaviconPath", Migration0040],
  [41, "AuthSessionClientConnection", Migration0041],
  [42, "ProjectionThreadLinkedPullRequest", Migration0042],
  [43, "ProjectionThreadsUnsettledAt", Migration0043],
  [44, "ClearAutomaticProjectModelDefaults", Migration0044],
  [45, "ProjectionProjectsAutoPull", Migration0045],
  [46, "RepairAutomaticSettlementTimestamps", Migration0046],
  [47, "ProjectionProjectIcon", Migration0047],
  [48, "ProjectionThreadBranchPullRequest", Migration0048],
  [49, "ProjectionThreadsActiveOrderKey", Migration0049],
  [50, "ProjectionThreadPullRequests", Migration0050],
  [51, "ProjectionThreadMessageContext", Migration0051],
  [52, "ProjectionThreadTitleState", Migration0052],
  [53, "PullRequestFilesViewed", Migration0053],
  [54, "ProjectionThreadsAutoSettleDisabledAt", Migration0054],
  // Preserve this migration's schema. Future V2 schema changes need new migrations.
  [55, "OrchestrationV2", Migration0055],
  [56, "RemoveRedundantProjectionIndexes", Migration0056],
  [57, "ScheduledTaskWebhooks", Migration0057],
  [58, "WebhookRelayDeliveries", Migration0058],
  [59, "McpAppModelContext", Migration0059],
  [60, "ThreadSnapshotWindowIndexes", Migration0060],
  [61, "PullRequestReviewGuides", Migration0061],
  [62, "ThreadFailureLookupIndex", Migration0062],
  [63, "DropUnusedV1Projections", Migration0063],
  [64, "CanonicalizeThreadPullRequestLinks", Migration0064],
  [65, "CodexUsageNativeTurnIndex", Migration0065],
  [66, "RepairClientSettlementTimestamps", Migration0066],
  [67, "WebhookDedupe", Migration0067],
  [68, "ShellStopRequestIndex", Migration0068],
  [69, "ThreadMessageSearch", Migration0069],
  [70, "PeerLinks", Migration0070],
  [71, "PeerLinkFence", Migration0071],
  [72, "WaitingLinkRequestIndex", Migration0072],
  [73, "ActiveTurnItemIndexes", Migration0073],
  [74, "ExcludeAttachmentPlaceholdersFromSearch", Migration0074],
  [75, "SubagentDeliveryState", Migration0075],
  [76, "ProjectionProjectsPinArchive", Migration0076],
  [77, "RepairBooleanSettledOverride", Migration0077],
  [78, "DropOrchestrationEventCorrelationIndex", Migration0078],
  [79, "DelegatedRecoveryIndexes", Migration0079],
  [80, "Users", Migration0080],
  [81, "AuthSessionUserId", Migration0081],
  [82, "UserPasswordsTotpAndResetLinks", Migration0082],
  [83, "UserBoundSessions", Migration0083],
  [84, "Spaces", Migration0084],
  [85, "PersonalSpaceWithUser", Migration0085],
  [86, "SpaceInvitations", Migration0086],
  [87, "CommandReceiptActor", Migration0087],
  [88, "ScheduledTaskOwner", Migration0088],
  [89, "UserAccessNarrowed", Migration0089],
  [90, "InstallationPermissions", Migration0090],
  [91, "SpaceDeleting", Migration0091],
  [92, "InactiveUsers", Migration0092],
  [93, "AuditLog", Migration0093],
  [94, "Environments", Migration0094],
  [95, "ProjectCheckouts", Migration0095],
  [96, "ThreadActiveEnvironment", Migration0096],
  [97, "CheckpointUploads", Migration0097],
  // 98 is ticket 10's.
  [99, "MoveHandoffs", Migration0099],
  [100, "Sandboxes", Migration0100],
  // 101 is unused.
  [102, "RemovePeerLinks", Migration0102],
  // 103 is unused.
  [104, "SandboxLimitDefaults", Migration0104],
  [106, "DedicatedMachines", Migration0106],
  [107, "DedicatedSandboxCredentials", Migration0107],
  [108, "SpaceSandboxLimits", Migration0108],
  [109, "ThreadEnvironmentReleases", Migration0109],
  [110, "EnvironmentSshHosts", Migration0110],
  [111, "Vaults", Migration0111],
  [112, "AiAccounts", Migration0112],
  [113, "AiGatewayKeys", Migration0113],
  [114, "AiUsage", Migration0114],
  [115, "VaultReachLoss", Migration0115],
  [116, "ThreadSecretValues", Migration0116],
  [117, "AiAccountMigratedKeys", Migration0117],
  [118, "AiAccountReachLoss", Migration0118],
  [119, "VaultEntryClass", Migration0119],
  [120, "VaultProviderEntries", Migration0120],
  [121, "SecretProviderScopes", Migration0121],
  [122, "VaultEntryDelivery", Migration0122],
  [123, "WorkloadIdentity", Migration0123],
  [135, "Grants", Migration0135],
  [136, "LentSandboxes", Migration0136],
  [137, "PersonalSpaceAlways", Migration0137],
  [138, "OrganizationCreator", Migration0138],
  [139, "RegisterOwnPermissionGone", Migration0139],
  [140, "AiAccountOwners", Migration0140],
  [141, "VaultEntriesSealed", Migration0141],
  [142, "VaultGroups", Migration0142],
  [143, "PersonalVaults", Migration0143],
  [144, "OwnedResourcesGone", Migration0144],
  [145, "AiAccountAllowancesToGrants", Migration0145],
  [146, "AiUsageGrant", Migration0146],
  [147, "AiUsageUncachedInput", Migration0147],
  [148, "GrantOffersCancellable", Migration0148],
  [149, "VaultAllowancesToGrants", Migration0149],
  [150, "VaultGrantUsage", Migration0150],
  [151, "SignInSettings", Migration0151],
  [152, "KeycloakIdentities", Migration0152],
  [153, "IdentityLoginStrength", Migration0153],
  [154, "KeycloakManagedMemberships", Migration0154],
  [155, "KeycloakLogout", Migration0155],
  [156, "PlatformInvitations", Migration0156],
  [157, "LocalSignInSwitch", Migration0157],
  [158, "ForgetKeycloakIdTokens", Migration0158],
  [159, "AiAccessKeys", Migration0159],
  [160, "AiUsageAccessKey", Migration0160],
  [161, "AccessKeysOfGoneSpaces", Migration0161],
  [162, "GrantEndings", Migration0162],
  [163, "MakitaAccount", Migration0163],
  [164, "MakitaPermissions", Migration0164],
  [165, "MakitaConfigs", Migration0165],
  [166, "MakitaIntake", Migration0166],
  [167, "MakitaTasks", Migration0167],
  [168, "AiUsageMakita", Migration0168],
  [169, "MakitaTaskWorkspace", Migration0169],
  [170, "GitHubIdentities", Migration0170],
  [171, "MakitaTaskCi", Migration0171],
  [172, "MakitaTriage", Migration0172],
  [173, "MakitaAutonomy", Migration0173],
  [174, "MakitaTaskCaps", Migration0174],
  [175, "SpaceTools", Migration0175],
  [176, "GrantsSpaceTools", Migration0176],
  [177, "MakitaWorktreeCleanup", Migration0177],
  [178, "SpaceMcpSource", Migration0178],
  [179, "PlatformSettings", Migration0179],
  [180, "ProjectMemory", Migration0180],
  [181, "EnvironmentServerVersion", Migration0181],
  [182, "HealthEvents", Migration0182],
  [183, "ScheduledTaskThreadMode", Migration0183],
  [184, "ProjectionMessageSearchText", Migration0184],
  [185, "TurnItemConversationIndex", Migration0185],
  [186, "CommandReadIndexes", Migration0186],
  [187, "LastExecutedRunIndex", Migration0187],
  [188, "TurnItemCounts", Migration0188],
  [189, "QueuedTurnInputIndex", Migration0189],
  [190, "ProjectionProjectsCustomTitle", Migration0190],
  [191, "TurnItemTypeStatusIndex", Migration0191],
  [192, "ShellThreadReadIndexes", Migration0192],
  [193, "AuthConnectDevices", Migration0193],
  [194, "AuthConnectDeniedRequests", Migration0194],
  [195, "QueuedTurnInputIndexJsonValid", Migration0195],
  [196, "ProviderTurnAttemptIndex", Migration0196],
  [197, "TurnItemMessageOrdinalIndex", Migration0197],
  [198, "TurnItemInlineWorkOutput", Migration0198],
  [199, "RepairStaleTitleRegeneration", Migration0199],
  [200, "GuardedRootThreadIndex", Migration0200],
  [201, "IssueTrackerBindings", Migration0201],
  [202, "ActiveShellIndexIndexes", Migration0202],
  [203, "BackgroundRecoveryIndexes", Migration0203],
  [204, "TurnStartReadIndexes", Migration0204],
  [205, "DelegatedTaskReadIndexes", Migration0205],
  [206, "ThreadItemCounts", Migration0206],
  [207, "IssueTrackerAdditionalScopes", Migration0207],
  [208, "ProjectionProjectsTrackedFolders", Migration0208],
  [209, "TaskFolders", Migration0209],
  [210, "WorktreePathKeyIndex", Migration0210],
  [211, "DeferredSlashCommandIndex", Migration0211],
  [212, "AgentFeedback", Migration0212],
  [213, "IssueTrackerAccounts", Migration0213],
  [214, "Workflows", Migration0214],
  [215, "SupersededRunAttemptIndex", Migration0215],
  [216, "LayoutCommandApprovals", Migration0216],
  [217, "WorkflowSkippedRuns", Migration0217],
  [218, "WorkflowRunIndexes", Migration0218],
  [219, "WorkflowRunTags", Migration0219],
  [220, "ForkHistoryMembership", Migration0220],
  [221, "WorkflowMailSender", Migration0221],
  [222, "WorkflowPools", Migration0222],
  [223, "WorkflowRunSubject", Migration0223],
] as const;

export const migrationManifest = migrationEntries.map(([id, name]) => [id, name] as const);

const makeMigrationLoader = (throughId?: number) =>
  Migrator.fromRecord(
    Object.fromEntries(
      migrationEntries
        .filter(([id]) => throughId === undefined || id <= throughId)
        .map(([id, name, migration]) => [`${id}_${name}`, migration]),
    ),
  );

const FIRST_V2_MIGRATION_ID = 55;

// Migrators skip ids up to the highest recorded; reject collisions that would skip V2 schema.
const assertV2MigrationsCanRun = Effect.fn("assertV2MigrationsCanRun")(function* (
  throughId?: number,
) {
  const sql = yield* SqlClient.SqlClient;
  const tables = yield* sql`
    SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'effect_sql_migrations'
  `;
  if (tables.length === 0) return;
  const recorded = yield* sql<{
    readonly migration_id: number;
    readonly name: string;
  }>`SELECT migration_id, name FROM effect_sql_migrations`;
  const latestRecordedId = Math.max(0, ...recorded.map((row) => row.migration_id));
  const recordedNames = new Map(recorded.map((row) => [row.migration_id, row.name]));
  const skipped = migrationEntries.flatMap(([id, name]) => {
    if (
      id < FIRST_V2_MIGRATION_ID ||
      id > latestRecordedId ||
      (throughId !== undefined && id > throughId)
    )
      return [];
    const recordedName = recordedNames.get(id);
    if (recordedName === name) return [];
    return [`${id}_${name} (recorded: ${recordedName ?? "nothing"})`];
  });
  if (skipped.length === 0) return;
  return yield* new Migrator.MigrationError({
    kind: "BadState",
    message: `This database's migration history would skip required schema migrations: ${skipped.join(", ")}. The migrator skips every id up to the highest recorded id (${latestRecordedId}), regardless of name. It was probably written by a different build. Start the build that wrote it, or report this migration history so an upgrade path can be added.`,
  });
});

const latestMigrationId = Math.max(...migrationEntries.map(([id]) => id));

// Mirrors the Migrator, which runs only ids above the highest recorded, plus the V2-preview reconciliation.
export const hasPendingMigrations = Effect.fn("hasPendingMigrations")(function* () {
  const sql = yield* SqlClient.SqlClient;
  const tables = yield* sql`
    SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'effect_sql_migrations'
  `;
  if (tables.length === 0) return true;
  const rows = yield* sql<{ readonly latestId: number | null; readonly previewRows: number }>`
    SELECT
      MAX(migration_id) AS latestId,
      SUM(name = 'OrchestrationV2' AND migration_id IN (53, 54)) AS previewRows
    FROM effect_sql_migrations
  `;
  const row = rows[0];
  return (row?.latestId ?? 0) < latestMigrationId || (row?.previewRows ?? 0) > 0;
});

const run = Migrator.make({});

export interface RunMigrationsOptions {
  readonly toMigrationInclusive?: number | undefined;
}

export const runMigrations = Effect.fn("runMigrations")(function* ({
  toMigrationInclusive,
}: RunMigrationsOptions = {}) {
  const progress = yield* Effect.serviceOption(DatabaseMigrationProgress.DatabaseMigrationProgress);
  // The desktop waits past its readiness budget until the finished line follows this one.
  const hasPending = yield* hasPendingMigrations();
  if (hasPending) yield* Effect.log(DATABASE_MIGRATIONS_STARTED_MESSAGE);
  const includesV2 =
    toMigrationInclusive === undefined || toMigrationInclusive >= FIRST_V2_MIGRATION_ID;
  // The reconcile takes the write lock; CLI startup must not contend with the server for a no-op.
  const previewMigrations = includesV2 && hasPending ? yield* reconcileV2PreviewMigration() : [];
  if (includesV2) {
    yield* assertV2MigrationsCanRun(toMigrationInclusive);
  }
  const sql = yield* SqlClient.SqlClient;
  const ledger = yield* sql`
    SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'effect_sql_migrations'
  `;
  const [latest] =
    ledger.length === 0
      ? []
      : yield* sql<{
          readonly id: number | null;
        }>`SELECT MAX(migration_id) AS id FROM effect_sql_migrations`;
  const latestRecordedId = latest?.id ?? 0;
  const pending = migrationEntries.filter(
    ([id]) =>
      id > latestRecordedId && (toMigrationInclusive === undefined || id <= toMigrationInclusive),
  );
  // One transaction per migration: an index build on a large database can take minutes, and a
  // restart then resumes after the last finished migration instead of rolling all of them back.
  const executedMigrations: Array<readonly [id: number, name: string]> = [...previewMigrations];
  yield* Effect.gen(function* () {
    for (const [index, [id, name]] of pending.entries()) {
      if (Option.isSome(progress)) {
        yield* Ref.set(progress.value.current, { current: index + 1, total: pending.length });
      }
      if (latestRecordedId > 0) {
        yield* Effect.log(
          `${DATABASE_MIGRATION_PROGRESS_MESSAGE} (${index + 1} of ${pending.length})`,
        ).pipe(
          Effect.annotateLogs({
            migration: `${id}_${name}`,
            progress: `${index + 1} of ${pending.length}`,
          }),
        );
      }
      executedMigrations.push(...(yield* run({ loader: makeMigrationLoader(id) })));
    }
  }).pipe(
    Effect.ensuring(Option.isSome(progress) ? Ref.set(progress.value.current, null) : Effect.void),
  );
  const migrations = executedMigrations.map(([id, name]) => `${id}_${name}`);
  yield* migrations.length === 0
    ? Effect.logDebug("Database schema is current")
    : Effect.log(DATABASE_MIGRATIONS_FINISHED_MESSAGE).pipe(Effect.annotateLogs({ migrations }));

  const recorded = yield* sql<{
    readonly migration_id: number;
    readonly name: string;
  }>`SELECT migration_id, name FROM effect_sql_migrations`;
  const manifestNames = new Map<number, string>(migrationEntries.map(([id, name]) => [id, name]));
  const divergent = recorded.flatMap((row) => {
    const expected = manifestNames.get(row.migration_id);
    if (expected === undefined) {
      return [`${row.migration_id}:${row.name} (unknown to this build)`];
    }
    return expected === row.name
      ? []
      : [`${row.migration_id}:${row.name} (this build: ${expected})`];
  });
  if (divergent.length > 0) {
    yield* Effect.logWarning(
      "Database migration history diverges from this build; recorded migration ids are skipped, not reconciled by name.",
    ).pipe(Effect.annotateLogs({ divergent }));
  }
  return executedMigrations;
});
