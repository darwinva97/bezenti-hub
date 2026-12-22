/**
 * How each RPC that reaches Projects or Threads keeps to what the session may see. Every
 * `orchestration.*` RPC and every RPC whose payload names a Thread or Project must be listed
 * (RpcAuthorization.test.ts checks). A refusal looks exactly like a missing one. RPCs on the
 * Installation as a whole are its Owner's: scopes alone do not keep a Member or an Admin out.
 */
import {
  INSTALLATION_OWNER_ONLY_MESSAGE,
  INSTALLATION_RPC_METHODS,
  type InstallationRpcMethod,
  ORCHESTRATION_V2_WS_METHODS,
  type ProjectId,
  SpaceActionDeniedError,
  SOURCE_CONTROL_MEDIA_ASSET,
  SpaceResourceNotFoundError,
  type ThreadId,
  type UserId,
  WS_METHODS,
  type WsRpcGroup,
} from "@t3tools/contracts";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Predicate from "effect/Predicate";
import * as Stream from "effect/Stream";
import type * as RpcGroup from "effect/rpc/RpcGroup";

import type * as SpaceVisibility from "../spaces/SpaceVisibility.ts";
import { climbsOrHome, leavesFolder } from "../spaces/directoryRoots.ts";
import { localWorkspaceTargets } from "../workspace/localWorkspaceTargets.ts";

type WsRpcMethod = RpcGroup.Rpcs<typeof WsRpcGroup>["_tag"];

/**
 * `thread`/`project`: hidden ids refused. `command`: what it acts on. `named`: Projects at any
 * depth. `work`/`owned`: the User's own Thread (or held draft). `filtered`: the handler filters.
 * `readDirectory`/`workDirectory`: a Hub folder (`cwd`) the User may read or work in.
 * `installation`: the Owner's alone. `unscoped`: why not (one session's own). Missing: refused.
 */
export type RpcSpaceAccess =
  | "thread"
  | "project"
  | "command"
  | "named"
  | "work"
  | "owned"
  | "filtered"
  // A named Thread is not hidden (reads) or is the User's work (writes); else filesystem scopes.
  | "readIfThread"
  | "workIfThread"
  | "readDirectory"
  | "workDirectory"
  // A Project the User works in (not a Guest's): changes made with the Hub's credentials.
  | "workProject"
  | "installation"
  | { readonly unscoped: string };

const TASK_BY_ID = {
  unscoped: "ScheduledTaskService checks the task's rights (requireTaskRights)",
};
const SERVER_CONFIG = {
  unscoped: "what every client runs on: providers, models, keybindings and redacted settings",
};
const SOURCE_CONTROL_ACCOUNT = {
  unscoped: "the Hub's source-control tools and account, which cloning and publishing read",
};
const PREVIEW_PROFILES = {
  unscoped:
    "the caller's own preview browser profiles: ServerBrowser keys them by User (PreviewProfiles)",
};
/** Vaults name no Thread or Project: each group is its owner's, a User's or an Organization's. */
const VAULTS = {
  unscoped:
    "Vaults: AccessPolicy `vault.*` for the session's User through SpaceDirectory.authorizeResource (spaceLimit too); a hidden Vault answers like a missing one; no value is returned",
};
/** Space MCPs and Skills name a Space, never a Thread or Project. */
const SPACE_TOOLS = {
  unscoped:
    "SpaceTools: AccessPolicy `spaceTool.view` / `spaceTool.manage` on the tool's Space through SpaceDirectory.authorizer; a hidden one answers like a missing one; no value is returned",
};
/** AI accounts name no Thread or Project: the list is AllowedAiAccounts' for the session. */
const AI_ACCOUNTS_LIST = {
  unscoped:
    "AI accounts: AiAccounts.list answers with the session's User's own and their Organizations' accounts they manage (with details), what AllowedAiAccounts lets them use in the Spaces SpaceDirectory.authorizer lets them act in (spaceLimit too), and, to the Owner, everyone else's name, provider, owner and status; no credential is returned",
};
/** AI accounts are their owners' (owned-resources 08): AiAccounts decides each write. */
const AI_ACCOUNTS_WRITE = {
  unscoped:
    "AI accounts: AiAccounts decides each write by AccessPolicy `aiAccount.manage` on the account's owner (a User's own, an Organization's Admins), through SpaceDirectory.authorizer (spaceLimit too); importing CLIProxyAPI files stays the Owner's on the Installation (allowances became Grants); no credential is returned",
};
/** The picker names a Space: AllowedAiAccounts answers nothing where the User does not work. */
const AI_ACCOUNTS_PICKER = {
  unscoped:
    "AI-account picker: AiAccountChoice.picker answers AllowedAiAccounts for the session's User in the named Space (AccessPolicy `aiAccount.use`), nothing in a Space they do not work in or outside spaceLimit; names and model names only, no credential",
};
/** AI usage names a Thread only to narrow its answer: AiUsage.summary decides what is seen. */
const AI_USAGE_SUMMARY = {
  unscoped:
    "AI usage: AiUsage.summary answers the Owner (not limited to one Space) everything, an Organization's Admin (AccessPolicy `aiUsage.viewSpace`) their Spaces' plus their own, anyone else only their own rows, within spaceLimit; a filter (Space, User, account, Thread) only narrows that; counts only, never a prompt or a key",
};
/** Local CLI keys name no Thread or Project: each is its User's, the Owner's to see and revoke. */
const AI_GATEWAY_KEYS = {
  unscoped:
    "Local CLI keys: AiGatewayKeys answers the session's own person only (never an agent, the Hub's shell or a one-Space session); a User lists and revokes their own keys, the Owner everyone's (another's answers like a missing one); a key is made only for a Space the User works in (AccessPolicy `aiAccount.use`); only `create` returns the key, once",
};
/** Access keys name a Space, never a Thread or Project: AccessKeys decides each. */
const ACCESS_KEYS = {
  unscoped:
    "Access keys: AccessKeys answers a person's own session only (never an agent, the Hub's shell or a one-Space session); AccessPolicy `accessKey.manage` on the Space to make or change one (an open Organization's Admins and the Owner, a Personal space's User), `accessKey.view` to list and revoke (also the Owner anywhere); `modelOptions` (the Space's own gateway accounts and their models) with `accessKey.manage`; another Space's key answers like a missing one; only `create` returns the key, once",
};
/** Makita's account is the Installation's: MakitaAccount answers the Owner's own session only. */
const MAKITA_ACCOUNT = {
  unscoped:
    "Makita's account: MakitaAccount answers a person's own session only (never an agent, the Hub's shell or a one-Space session) and only the Owner (AccessPolicy `makita.manageAccount`); only `set` takes the token, no answer carries it",
};
/** «May use Makita» names Users and Spaces: MakitaPermissions answers the Owner's session only. */
const MAKITA_PERMISSIONS = {
  unscoped:
    "«May use Makita»: MakitaPermissions answers a person's own session only (never an agent, the Hub's shell or a one-Space session) and only the Owner (AccessPolicy `makita.manageAccount`), who sees every User and Space anyway; given only to an Admin or Member of an open Organization, or to a User in their own Personal space",
};
/** Makita ticket 07: what Makita does and spends, decided in MakitaActivity per configuration. */
const MAKITA_ACTIVITY = {
  unscoped:
    "Makita activity: MakitaActivity answers a person's own session only (never an agent, the Hub's shell or a one-Space session); AccessPolicy `makita.view` on the configuration's Space (another Space's configuration answers like a missing one) or on the named Space (else forbidden), every configuration only to the Owner; a configuration's usage only to its creator, to whoever has `aiUsage.viewSpace` there and to the Owner; a task's Thread only if its Space is among those the viewer sees",
};
/** Makita ticket 07: the Makita tasks of the Threads the session's person may see. */
const MAKITA_THREADS = {
  unscoped:
    "Makita Threads: MakitaActivity answers a person's own session only (never an agent, the Hub's shell or a one-Space session) with the Makita tasks whose Space is among those the person sees (SpaceDirectory.viewableSpaces; the Owner all): repository, number, GitHub caller login and state, nothing of a configuration",
};
/** Makita ticket 08: a User's linked GitHub account, decided in GitHubIdentities. */
const GITHUB_IDENTITY = {
  unscoped:
    "Linked GitHub account: GitHubIdentities answers a person's own session only (never an agent, the Hub's shell or a one-Space session) with that User's own link and pending code state, never another's (AccessPolicy `githubIdentity.manage`); `linkCode` answers the new code once; `unlink` the User's own or, for the Owner, anyone's (`githubIdentity.unlink`; another's answers like a missing one)",
};
/** A Space's Makita configurations: MakitaConfigs decides each on its Space. */
const MAKITA_CONFIGS = {
  unscoped:
    "Makita configurations: MakitaConfigs answers a person's own session only (never an agent, the Hub's shell or a one-Space session); AccessPolicy `makita.view` on the named Space to list (without one, the Owner every Space, anyone else the Spaces they view), `makita.use` to create and to read the labels of the repositories its Projects resolve to (`makita.configs.labels`, read-only, with Makita's token), `makita.edit` / `.delete` / `.pause` / `.resume` on each, and `makita.pause` on its configuration to stop one task (`makita.tasks.stop`); `makita.approve` (the Owner, decided before the task is read) to approve a task's waiting push (`makita.tasks.approve`); Projects named must be live in that Space; another Space's configuration answers like a missing one",
};
/** Grants name no Thread or Project: Grants decides each by AccessPolicy `grant.*`. */
const GRANTS = {
  unscoped:
    "Grants: AccessPolicy `grant.*` for the session's User in Grants (the lender's side on the resource's owner, the destination's on its Space); a loan the User sees from neither side, and a resource not on their lending side, answers like a missing one; waiting loans to whoever decides, active ones to whoever works there, ended ones to whoever runs the Space; names, states and limits only, never a credential, a link's token or a lent Secret's value",
};
const INSTALLATION_ACCESS = Object.fromEntries(
  INSTALLATION_RPC_METHODS.map((method) => [method, "installation"]),
) as Readonly<Record<InstallationRpcMethod, "installation">>;

export const RPC_SPACE_ACCESS = {
  // A hidden target answers like a missing one; the Role rules run on every command in the
  // orchestrator, whatever its transport.
  [ORCHESTRATION_V2_WS_METHODS.dispatchCommand]: "command",
  [ORCHESTRATION_V2_WS_METHODS.launchThread]: "command",
  [ORCHESTRATION_V2_WS_METHODS.subscribeShell]: "filtered",
  [ORCHESTRATION_V2_WS_METHODS.getArchivedShellSnapshot]: "filtered",
  [ORCHESTRATION_V2_WS_METHODS.searchThreads]: "filtered",
  [ORCHESTRATION_V2_WS_METHODS.getOlderSettledThreads]: "filtered",
  [ORCHESTRATION_V2_WS_METHODS.getWorktreeThreadIds]: "filtered",
  // Hidden ids are dropped before the read (`visibleThreadIdsOf`), as if they did not exist.
  [ORCHESTRATION_V2_WS_METHODS.getThreadTitles]: "filtered",
  [ORCHESTRATION_V2_WS_METHODS.getThreadLinkMetadata]: "filtered",
  // The family is also read through SpaceVisibility, so a fork elsewhere stays hidden.
  [ORCHESTRATION_V2_WS_METHODS.getThreadFamily]: "thread",
  [ORCHESTRATION_V2_WS_METHODS.getThreadProjection]: "thread",
  [ORCHESTRATION_V2_WS_METHODS.subscribeThread]: "thread",
  [ORCHESTRATION_V2_WS_METHODS.subscribeCommandOutput]: "thread",
  [ORCHESTRATION_V2_WS_METHODS.subscribePromptSuggestion]: "thread",
  [ORCHESTRATION_V2_WS_METHODS.searchThread]: "thread",
  [ORCHESTRATION_V2_WS_METHODS.searchThreadStream]: "thread",
  [ORCHESTRATION_V2_WS_METHODS.getTurnItem]: "thread",
  [ORCHESTRATION_V2_WS_METHODS.getTurnDiff]: "thread",
  [ORCHESTRATION_V2_WS_METHODS.getFullThreadDiff]: "thread",
  [ORCHESTRATION_V2_WS_METHODS.getWorkflowScript]: "thread",
  [ORCHESTRATION_V2_WS_METHODS.getNativeChildWork]: "thread",
  // Whoever may continue the Thread; its service asks `thread.stop` too.
  [ORCHESTRATION_V2_WS_METHODS.stopWorkflow]: "owned",
  [ORCHESTRATION_V2_WS_METHODS.forceStopThread]: "thread",
  [WS_METHODS.guestShareCreate]: "thread",
  [WS_METHODS.secretsAnswerRequest]: "thread",
  [WS_METHODS.secretsVaultTargets]: "thread",
  [WS_METHODS.vaultsGroupsList]: VAULTS,
  [WS_METHODS.vaultsGroupsCreate]: VAULTS,
  [WS_METHODS.vaultsGroupsUpdate]: VAULTS,
  [WS_METHODS.vaultsGroupsDelete]: VAULTS,
  [WS_METHODS.vaultsEntriesList]: VAULTS,
  [WS_METHODS.vaultsEntriesPut]: VAULTS,
  [WS_METHODS.vaultsEntriesDelete]: VAULTS,
  [WS_METHODS.vaultsUnlinkedNoticeDismiss]: VAULTS,
  [WS_METHODS.aiAccountsList]: AI_ACCOUNTS_LIST,
  [WS_METHODS.aiAccountsPicker]: AI_ACCOUNTS_PICKER,
  [WS_METHODS.aiAccountsCreate]: AI_ACCOUNTS_WRITE,
  [WS_METHODS.aiAccountsUpdate]: AI_ACCOUNTS_WRITE,
  [WS_METHODS.aiAccountsDelete]: AI_ACCOUNTS_WRITE,
  [WS_METHODS.aiAccountsReorder]: AI_ACCOUNTS_WRITE,
  [WS_METHODS.aiAccountsLoginStart]: AI_ACCOUNTS_WRITE,
  [WS_METHODS.aiAccountsLoginComplete]: AI_ACCOUNTS_WRITE,
  [WS_METHODS.aiAccountsImportVertex]: AI_ACCOUNTS_WRITE,
  [WS_METHODS.aiAccountsImportCliproxy]: AI_ACCOUNTS_WRITE,
  // Spec 4 ticket 08: a hidden Thread answers like a missing one; the switch is a command on the
  // Thread (`thread.continue` in the orchestrator) whose account AiAccountChoice decides.
  [WS_METHODS.threadSetAiAccount]: "thread",
  [WS_METHODS.aiUsageSummary]: AI_USAGE_SUMMARY,
  [WS_METHODS.aiGatewayKeysList]: AI_GATEWAY_KEYS,
  [WS_METHODS.aiGatewayKeysCreate]: AI_GATEWAY_KEYS,
  [WS_METHODS.aiGatewayKeysRevoke]: AI_GATEWAY_KEYS,
  [WS_METHODS.accessKeysList]: ACCESS_KEYS,
  [WS_METHODS.accessKeysCreate]: ACCESS_KEYS,
  [WS_METHODS.accessKeysRevoke]: ACCESS_KEYS,
  [WS_METHODS.accessKeysModelOptions]: ACCESS_KEYS,
  [WS_METHODS.accessKeysUpdate]: ACCESS_KEYS,
  [WS_METHODS.makitaAccountGet]: MAKITA_ACCOUNT,
  [WS_METHODS.makitaAccountSet]: MAKITA_ACCOUNT,
  [WS_METHODS.makitaAccountPauseAll]: MAKITA_ACCOUNT,
  [WS_METHODS.makitaAccountResumeAll]: MAKITA_ACCOUNT,
  [WS_METHODS.makitaAccountSetTaskLimit]: MAKITA_ACCOUNT,
  [WS_METHODS.makitaPermissionsList]: MAKITA_PERMISSIONS,
  [WS_METHODS.makitaPermissionsGrant]: MAKITA_PERMISSIONS,
  [WS_METHODS.makitaPermissionsRevoke]: MAKITA_PERMISSIONS,
  [WS_METHODS.makitaConfigsList]: MAKITA_CONFIGS,
  [WS_METHODS.makitaConfigsCreate]: MAKITA_CONFIGS,
  [WS_METHODS.makitaConfigsUpdate]: MAKITA_CONFIGS,
  [WS_METHODS.makitaConfigsDelete]: MAKITA_CONFIGS,
  [WS_METHODS.makitaConfigsPause]: MAKITA_CONFIGS,
  [WS_METHODS.makitaConfigsResume]: MAKITA_CONFIGS,
  [WS_METHODS.makitaConfigsLabels]: MAKITA_CONFIGS,
  [WS_METHODS.makitaTasksStop]: MAKITA_CONFIGS,
  [WS_METHODS.makitaTasksApprove]: MAKITA_CONFIGS,
  // Ticket 21: `makita.use` on the named Space, then `project.create` to make a Project there.
  [WS_METHODS.makitaReposAdd]: MAKITA_CONFIGS,
  [WS_METHODS.makitaActivity]: MAKITA_ACTIVITY,
  [WS_METHODS.makitaThreads]: MAKITA_THREADS,
  [WS_METHODS.githubIdentityGet]: GITHUB_IDENTITY,
  [WS_METHODS.githubIdentityLinkCode]: GITHUB_IDENTITY,
  [WS_METHODS.githubIdentityUnlink]: GITHUB_IDENTITY,
  // Spec 5 ticket 03. Allowances and a Space's defaults: AccessPolicy `vault.manage` and
  // `vault.choose` in Vaults. A Project's choices and a Thread's names: the named Project or
  // Thread must be visible first, then the same rules (EffectiveVaults for the Thread).
  [WS_METHODS.vaultsSpaceDefaultsSet]: VAULTS,
  [WS_METHODS.vaultsChoices]: "project",
  [WS_METHODS.vaultsProjectChoicesSet]: "project",
  [WS_METHODS.vaultsThreadEnvironment]: "thread",
  // Vaults ticket 03: the scopes a Vault's editors may use, decided by Vaults (`vault.edit`).
  [WS_METHODS.vaultsProviderScopes]: VAULTS,
  [WS_METHODS.spaceToolsList]: SPACE_TOOLS,
  [WS_METHODS.spaceToolsMcpGet]: SPACE_TOOLS,
  [WS_METHODS.spaceToolsMcpPut]: SPACE_TOOLS,
  [WS_METHODS.spaceToolsMcpSearch]: SPACE_TOOLS,
  [WS_METHODS.spaceToolsSkillGet]: SPACE_TOOLS,
  [WS_METHODS.spaceToolsSkillPut]: SPACE_TOOLS,
  [WS_METHODS.spaceToolsSetEnabled]: SPACE_TOOLS,
  [WS_METHODS.spaceToolsDelete]: SPACE_TOOLS,
  // A Thread's view: the Thread must be visible, then its Space's enabled MCPs by name.
  [WS_METHODS.spaceToolsThreadStatus]: "thread",
  [WS_METHODS.grantsListGiven]: GRANTS,
  [WS_METHODS.grantsListReceived]: GRANTS,
  [WS_METHODS.grantsTargets]: GRANTS,
  [WS_METHODS.grantsReject]: GRANTS,
  [WS_METHODS.grantsCancel]: GRANTS,
  [WS_METHODS.grantsEnd]: GRANTS,
  [WS_METHODS.grantsSetLimits]: GRANTS,
  [WS_METHODS.grantsMigrationReviews]: GRANTS,
  [WS_METHODS.grantsDismissMigrationReview]: GRANTS,
  // Grants ticket 06: a lending link is made by its lender (`grant.offer`); whoever holds it reads
  // it and applies it only to a Space where they decide (`grant.decide`).
  [WS_METHODS.grantsCreateOffer]: GRANTS,
  [WS_METHODS.grantsReadOffer]: GRANTS,
  // Grants ticket 15: `grant.viewGiven` (the lender) or `grant.return` (who runs the destination).
  [WS_METHODS.grantsVaultUsage]: GRANTS,
  [WS_METHODS.grantsClaimOffer]: GRANTS,
  [WS_METHODS.projectsCreateFromThread]: "thread",
  // Issue #31: sharing is the Thread's owner's; SharedFiles also refuses Guests. Undo and turning
  // off are checked there too: who made the change, or an Admin.
  [WS_METHODS.sharedFilesPrepare]: "owned",
  [WS_METHODS.sharedFilesShare]: "owned",
  [WS_METHODS.sharedFilesHistory]: "project",
  [WS_METHODS.sharedFilesUndo]: "project",
  [WS_METHODS.sharedFilesDisable]: "project",
  // Pulling writes into the Thread's workspace: its owner's, like sharing.
  [WS_METHODS.sharedFilesPull]: "owned",
  // A Project's memory: whoever sees the Project reads it; ProjectMemory refuses a Guest's change.
  [WS_METHODS.projectMemoryGet]: "project",
  [WS_METHODS.projectMemoryPut]: "project",
  // An app acts inside its Thread's live session, so it is its creator's, like a message.
  [WS_METHODS.mcpAppsCallTool]: "owned",
  [WS_METHODS.mcpAppsToolInfo]: "thread",
  [WS_METHODS.mcpAppsReadResource]: "thread",
  [WS_METHODS.mcpAppsUpdateModelContext]: "owned",
  [WS_METHODS.providerUploadFeedback]: "thread",
  // Drafts use these before their Thread exists, so they also take a draft its User holds.
  [WS_METHODS.assetsPersistChatAttachments]: "work",
  [WS_METHODS.subscribeWorktreeSetup]: "work",
  [WS_METHODS.worktreeSetupCancel]: "work",
  [WS_METHODS.terminalOpen]: "work",
  [WS_METHODS.terminalAttach]: "work",
  [WS_METHODS.terminalObserve]: "work",
  [WS_METHODS.terminalWrite]: "work",
  [WS_METHODS.terminalResize]: "work",
  [WS_METHODS.terminalClear]: "work",
  [WS_METHODS.terminalClose]: "work",
  [WS_METHODS.previewOpen]: "work",
  [WS_METHODS.previewResize]: "work",
  [WS_METHODS.previewAdjust]: "work",
  [WS_METHODS.previewClose]: "work",
  [WS_METHODS.previewList]: "work",
  [WS_METHODS.previewReportStatus]: "work",
  // The address it gives is checked again, by the same rule, on every request it serves.
  [WS_METHODS.previewProxyUrl]: "work",
  [WS_METHODS.deviceOpen]: "work",
  // Without a Thread these work on a directory, which filesystem scopes guard; with one they run
  // on that Thread's Active environment, inside its workspace (ThreadWorkspace).
  [WS_METHODS.projectsSearchEntries]: "readIfThread",
  [WS_METHODS.projectsSearchContents]: "readIfThread",
  [WS_METHODS.projectsListEntries]: "readIfThread",
  [WS_METHODS.projectsListIgnoredFiles]: "readIfThread",
  [WS_METHODS.projectsReadFile]: "readIfThread",
  [WS_METHODS.filesystemBrowse]: "readIfThread",
  [WS_METHODS.projectsWriteFile]: "workIfThread",
  [WS_METHODS.deviceClose]: "work",
  [WS_METHODS.gitRunStackedAction]: "workDirectory",
  [WS_METHODS.gitPreparePullRequestThread]: "workDirectory",
  [WS_METHODS.projectsMutate]: "command",
  [WS_METHODS.scheduledTasksUpsert]: {
    unscoped: "ScheduledTaskService checks it as its creator: hidden like missing, then the Role",
  },
  // Creates the Project it clones into, in a folder the handler keeps to where the User may
  // work (`cloneDestinationAllowed`).
  [WS_METHODS.projectCloneStart]: "filtered",
  // A clone is its starter's (and the Owner's) to cancel or retry; others are answered no-op.
  [WS_METHODS.projectCloneCancel]: "filtered",
  [WS_METHODS.projectCloneRetry]: "filtered",
  [WS_METHODS.agentSessionsImport]: "project",
  [WS_METHODS.serverListAcpRegistrySessions]: "project",
  [WS_METHODS.serverImportAcpRegistrySession]: "project",
  [WS_METHODS.serverDeleteAcpRegistrySession]: "project",
  [WS_METHODS.serverListAcpRegistryProviders]: "project",
  // Without a Project these name, the handler narrows them to the visible ones.
  [WS_METHODS.pullRequestsList]: "project",
  [WS_METHODS.pullRequestsListStats]: "project",
  [WS_METHODS.pullRequestsInvalidate]: "project",
  [WS_METHODS.pullRequestsReportState]: "project",
  [WS_METHODS.assetsCreateUrl]: "named",
  [WS_METHODS.serverReportClientActivity]: {
    unscoped: "reports this client's own activity and returns nothing",
  },
  [WS_METHODS.pullRequestsFilterOptions]: "project",
  [WS_METHODS.pullRequestsSummary]: "project",
  [WS_METHODS.pullRequestsRouting]: "project",
  [WS_METHODS.pullRequestsStack]: "project",
  // Also filtered: a Pull Request can link Threads in several Spaces.
  [WS_METHODS.pullRequestsLinkedThreads]: "project",
  [WS_METHODS.pullRequestsDetail]: "project",
  [WS_METHODS.pullRequestsPreview]: "project",
  [WS_METHODS.pullRequestsChecks]: "project",
  [WS_METHODS.pullRequestsActivity]: "project",
  [WS_METHODS.pullRequestsReviewGuide]: "project",
  [WS_METHODS.pullRequestsGenerateReviewGuide]: "workProject",
  [WS_METHODS.pullRequestsThreadComments]: "project",
  [WS_METHODS.pullRequestsDiffFileContents]: "project",
  [WS_METHODS.pullRequestsFilesViewed]: "project",
  [WS_METHODS.pullRequestsChangeBreakdown]: "project",
  [WS_METHODS.pullRequestsSetFilesViewed]: "project",
  [WS_METHODS.pullRequestsRunAction]: "workProject",
  [WS_METHODS.pullRequestsUpdate]: "workProject",
  [WS_METHODS.pullRequestsComment]: "workProject",
  [WS_METHODS.pullRequestsUpdateComment]: "workProject",
  [WS_METHODS.pullRequestsSubmitReview]: "workProject",
  [WS_METHODS.pullRequestsReplyToThread]: "workProject",
  [WS_METHODS.pullRequestsSetThreadResolution]: "workProject",
  [WS_METHODS.pullRequestsSetReaction]: "workProject",
  [WS_METHODS.pullRequestsReviewerCandidates]: "project",
  [WS_METHODS.pullRequestsRequestReviewers]: "workProject",
  [WS_METHODS.pullRequestsLabelCandidates]: "project",
  [WS_METHODS.pullRequestsSetLabels]: "workProject",
  // Issues (upstream v0.1.11+), read and written with the Hub's tracker credentials, as pull
  // requests: a Project the session sees to read, one it works in to write. Without a Project
  // named, the handler leaves out every Project the session does not see (`excludeProjectIds`).
  [WS_METHODS.issuesList]: "project",
  [WS_METHODS.issuesDetail]: "project",
  [WS_METHODS.issuesComments]: "project",
  [WS_METHODS.issuesTemplates]: "project",
  [WS_METHODS.issuesCandidates]: "project",
  // Names an issue, not a Project: the handler answers only the linked Threads the session sees.
  [WS_METHODS.issuesLinkedThreads]: "filtered",
  [WS_METHODS.issuesCreate]: "workProject",
  [WS_METHODS.issuesComment]: "workProject",
  [WS_METHODS.issuesUpdate]: "workProject",
  [WS_METHODS.issuesSetState]: "workProject",
  [WS_METHODS.issuesReact]: "workProject",
  // The Hub's tracker accounts (names, never a credential); the handler drops the bindings of
  // Projects the session does not see. Connecting one is the Owner's (INSTALLATION_RPC_METHODS).
  [WS_METHODS.issueTrackersList]: "filtered",
  // Binding needs settings:write too, which only the Owner's sessions hold.
  [WS_METHODS.issueTrackersBindProject]: "workProject",
  // Answering a feedback card is its Thread's creator's, as a message; nothing leaves the Hub.
  [WS_METHODS.agentFeedbackAnswerRequest]: "owned",
  // `issues.list` for the named Project's tracker.
  [WS_METHODS.issuesSummaries]: "project",
  [WS_METHODS.pullRequestsArtifacts]: "project",
  // The host a folder's remote publishes to, read like its other Git state.
  [WS_METHODS.sourceControlPublishHost]: "readDirectory",
  [WS_METHODS.subscribeHtmlPreviewTheme]: "thread",
  // Its target Project must be visible too, and in the same Space (the orchestrator).
  [WS_METHODS.threadsMoveWorkspace]: "owned",
  // The Hub's own list, with neither a Thread nor a Project, is the Owner's (`ownerOnlyCall`).
  [WS_METHODS.toolsList]: "named",
  // The configured MCP servers run on the Hub machine with the Owner's sign-ins.
  [WS_METHODS.mcpGatewayServers]: "installation",
  [WS_METHODS.mcpServerIcons]: "installation",
  [WS_METHODS.mcpGatewaySignInStart]: "installation",
  [WS_METHODS.mcpGatewaySignInComplete]: "installation",
  [WS_METHODS.mcpGatewaySignOut]: "installation",
  // The MCP servers in the agents' own configuration files on the Hub machine.
  [WS_METHODS.toolsAgentMcpServers]: "installation",
  // One set per Installation, with no User or Space on it.
  [WS_METHODS.homeWidgetsSubscribe]: "installation",
  [WS_METHODS.homeWidgetsApplyEdits]: "installation",
  [WS_METHODS.homeWidgetsDelete]: "installation",
  // A plain file on the Hub machine: the handler also asks for the Owner's own Thread there.
  [WS_METHODS.secretsStorePasted]: "installation",
  // Signing a Thread's MCP server in acts inside its live session (and needs providers:manage).
  [WS_METHODS.providerMcpSignInStart]: "owned",
  [WS_METHODS.providerMcpSignInComplete]: "owned",
  // A provider's mode limits for a folder on the Hub's own disk.
  [WS_METHODS.serverGetProviderRuntimeModeLimits]: "readDirectory",
  // A Project's tracked folders and the layout commands its files hold; approving them is the
  // Owner's (INSTALLATION_RPC_METHODS).
  [WS_METHODS.workspaceListFolders]: "project",
  [WS_METHODS.workspaceLayoutCommands]: "project",
  // Folders on the Hub's own disk, named by `workspaceRoot` / `worktreePath` (DIRECTORY_TARGET_FIELDS).
  [WS_METHODS.workspaceScanFolders]: "readDirectory",
  [WS_METHODS.workspaceTaskFolder]: "readDirectory",
  // Adds a worktree to the Thread's task folder: its creator's, like its files.
  [WS_METHODS.workspaceAddTaskFolderRepository]: "owned",
  // Git and other work on a folder with no Thread to place it: on the Hub's own disk.
  [WS_METHODS.subscribeVcsStatus]: "readDirectory",
  [WS_METHODS.subscribeVcsBranch]: "readDirectory",
  [WS_METHODS.vcsPull]: "workDirectory",
  [WS_METHODS.vcsRefreshStatus]: "readDirectory",
  [WS_METHODS.vcsRefreshBranch]: "readDirectory",
  [WS_METHODS.gitResolvePullRequest]: "readDirectory",
  [WS_METHODS.vcsListRefs]: "readDirectory",
  [WS_METHODS.vcsCreateWorktree]: "workDirectory",
  [WS_METHODS.vcsRemoveWorktree]: "workDirectory",
  [WS_METHODS.vcsCreateRef]: "workDirectory",
  [WS_METHODS.vcsSwitchRef]: "workDirectory",
  [WS_METHODS.vcsInit]: "workDirectory",
  [WS_METHODS.reviewGetBranchCommits]: "readDirectory",
  [WS_METHODS.reviewGetDiffPreview]: "readDirectory",
  [WS_METHODS.reviewGetDiffFileContents]: "readDirectory",
  [WS_METHODS.shellOpenInEditor]: "workDirectory",
  // Each path the User may not read answers null (file chips of agent messages keep the rest).
  [WS_METHODS.filesystemGetMetadata]: "filtered",
  [WS_METHODS.sourceControlLookupRepository]: "readDirectory",
  [WS_METHODS.sourceControlPublishRepository]: "workDirectory",
  [WS_METHODS.serverRefreshProviders]: "readDirectory",
  // Into a folder the handler keeps to where the User may work, as projectCloneStart.
  [WS_METHODS.sourceControlCloneRepository]: "filtered",
  // The User's own clones and those of Projects they see; the URLs carry no credentials.
  [WS_METHODS.subscribeProjectClones]: "filtered",
  [WS_METHODS.projectsEnsureScratch]: { unscoped: "the session User's own scratch Project" },
  [WS_METHODS.projectsCreateNew]: {
    unscoped: "creates a Project in the Hub's Projects folder, as project.create does",
  },
  // Only candidates whose folder the User may read and whose Project they see.
  [WS_METHODS.agentSessionsScan]: "filtered",
  [WS_METHODS.attachmentsCreateUploadUrl]: { unscoped: "the session User's own uploads" },
  // Only the User who uploaded the pending attachment deletes it.
  [WS_METHODS.attachmentsDelete]: "filtered",
  [WS_METHODS.subscribeTerminalMetadata]: "filtered",
  [WS_METHODS.scheduledTasksSubscribe]: { unscoped: "ScheduledTaskService lists visible tasks" },
  [WS_METHODS.scheduledTasksSetEnabled]: TASK_BY_ID,
  [WS_METHODS.scheduledTasksDelete]: TASK_BY_ID,
  [WS_METHODS.scheduledTasksRunNow]: TASK_BY_ID,
  [WS_METHODS.scheduledTasksRotateWebhookToken]: TASK_BY_ID,
  [WS_METHODS.scheduledTasksListWebhookDeliveries]: TASK_BY_ID,
  [WS_METHODS.scheduledTasksGetWebhookDelivery]: TASK_BY_ID,
  [WS_METHODS.pullRequestsRoutingIdentity]: { unscoped: "a host's identity, no Project" },
  [WS_METHODS.pullRequestsSubscribeRefreshes]: { unscoped: "refresh signals, no Project data" },
  [WS_METHODS.pullRequestsSubscribeLinkedThreadRefreshes]: {
    unscoped: "refresh signals, no Thread or Project data",
  },
  [WS_METHODS.sourceControlAppAccess]: SOURCE_CONTROL_ACCOUNT,
  [WS_METHODS.sourceControlStarred]: SOURCE_CONTROL_ACCOUNT,
  [WS_METHODS.serverDiscoverSourceControl]: SOURCE_CONTROL_ACCOUNT,
  [WS_METHODS.previewClearProfile]: PREVIEW_PROFILES,
  [WS_METHODS.previewReportProfiles]: PREVIEW_PROFILES,
  // The handler drops events of Threads the User may not work.
  [WS_METHODS.subscribePreviewEvents]: "filtered",
  // Of the Hub's listening servers, only the Owner sees (and stops) everyone's.
  [WS_METHODS.subscribeDiscoveredLocalServers]: "filtered",
  [WS_METHODS.previewStopLocalServer]: "filtered",
  // Sessions of Threads the User sees only (`DeviceAccess`); retrying a host or updating device
  // tools is the Owner's (`ownerOnlyCall`).
  [WS_METHODS.deviceList]: "filtered",
  [WS_METHODS.deviceDetail]: "filtered",
  [WS_METHODS.subscribeDeviceState]: "filtered",
  [WS_METHODS.serverProbe]: { unscoped: "answers whether this connection is alive" },
  [WS_METHODS.serverGetConfig]: SERVER_CONFIG,
  [WS_METHODS.subscribeServerConfig]: SERVER_CONFIG,
  [WS_METHODS.subscribeServerLifecycle]: {
    unscoped: "this connection's welcome and the server's own restarts",
  },
  [WS_METHODS.serverGetHostResources]: {
    unscoped:
      "the Hub's CPU and memory load, which placing a Thread reads; the handler leaves out agents of Threads that are not the caller's",
  },
  // Each User sees their own sessions and links; the Owner sees everyone's.
  [WS_METHODS.subscribeAuthAccess]: "filtered",
  ...INSTALLATION_ACCESS,
} as const satisfies Partial<Readonly<Record<WsRpcMethod, RpcSpaceAccess>>>;

export const spaceAccessForRpcMethod = (method: string): RpcSpaceAccess | undefined =>
  Object.hasOwn(RPC_SPACE_ACCESS, method)
    ? RPC_SPACE_ACCESS[method as keyof typeof RPC_SPACE_ACCESS]
    : undefined;

const notFound = () =>
  new SpaceResourceNotFoundError({ message: "That Project or Thread does not exist." });
const notYours = () =>
  new SpaceActionDeniedError({
    message: "Only the person who started this Thread can use its terminals, previews and files.",
  });
const ownerOnly = () => new SpaceActionDeniedError({ message: INSTALLATION_OWNER_ONLY_MESSAGE });

/** A call of an otherwise shared RPC on the Hub itself: retrying a device host or updating device
 * tools, unlike listing devices; the tools of no Thread or Project. */
const ownerOnlyCall = (method: string, payload: unknown) =>
  (method === WS_METHODS.deviceList &&
    (stringField(payload, "retryHostId") !== undefined ||
      stringField(payload, "updateTool") !== undefined)) ||
  (method === WS_METHODS.toolsList &&
    stringField(payload, "threadId") === undefined &&
    stringField(payload, "projectId") === undefined);

const THREAD_KEYS = new Set(["threadId", "threadIds", "conversationThreadId"]);
// A terminal runs in a folder the client names; it must be one the User may work in.
const DIRECTORY_FIELDS: Partial<Record<string, ReadonlyArray<string>>> = {
  [WS_METHODS.terminalOpen]: ["cwd", "worktreePath"],
  [WS_METHODS.terminalAttach]: ["cwd", "worktreePath"],
};
const PROJECT_KEYS = new Set(["projectId", "projectIds"]);
// Other paths a folder RPC opens, besides its `cwd`.
export const DIRECTORY_TARGET_FIELDS: Partial<Record<string, ReadonlyArray<string>>> = {
  // Its RPC sends a null `path` (the managed folder); checked should a client ever name one.
  [WS_METHODS.vcsCreateWorktree]: ["path"],
  [WS_METHODS.vcsRemoveWorktree]: ["path"],
  [WS_METHODS.workspaceScanFolders]: ["workspaceRoot"],
  [WS_METHODS.workspaceTaskFolder]: ["worktreePath"],
};

/**
 * The Hub folders an asset URL would serve from with no Thread to place it: a host file, a
 * draft's folder, a Project's favicon folder, the repository whose credential fetches host media.
 */
const assetReadTargets = (payload: unknown): ReadonlyArray<string> | "refused" => {
  const resource = Predicate.isObject(payload)
    ? (payload as { readonly resource?: unknown }).resource
    : undefined;
  const tag = stringField(resource, "_tag");
  const path = stringField(resource, "path");
  const cwd = stringField(resource, "cwd");
  if (tag === "media-file" && path !== undefined) {
    // A plain relative path is the Thread's own file, which the Thread's rule covers; one that
    // climbs out or names a home is refused, never left unchecked.
    if (!leavesFolder(path)) return [];
    // An absolute host file is checked as one; anything else that leaves is refused.
    if (climbsOrHome(path)) return "refused";
    return localWorkspaceTargets(WS_METHODS.assetsCreateUrl, { path }, ["path"]);
  }
  if (tag === "draft-workspace-file") {
    return localWorkspaceTargets(WS_METHODS.assetsCreateUrl, { cwd, relativePath: path });
  }
  if (tag === "workspace-download") {
    const paths = Predicate.isObject(resource)
      ? (resource as { paths?: unknown }).paths
      : undefined;
    if (!Array.isArray(paths) || paths.length === 0) return "refused";
    const targets: Array<string> = [];
    for (const relativePath of paths) {
      if (typeof relativePath !== "string") return "refused";
      const found = localWorkspaceTargets(WS_METHODS.assetsCreateUrl, { cwd, relativePath });
      if (found === "refused") return "refused";
      targets.push(...found);
    }
    return targets;
  }
  if (tag === "project-favicon" || tag === SOURCE_CONTROL_MEDIA_ASSET) {
    return localWorkspaceTargets(WS_METHODS.assetsCreateUrl, { cwd });
  }
  return [];
};

/** Every string under one of `keys`, at any depth of the payload. */
const idsUnder = (value: unknown, keys: ReadonlySet<string>, into: Array<string> = []) => {
  if (Array.isArray(value)) {
    for (const item of value) idsUnder(item, keys, into);
  } else if (Predicate.isObject(value)) {
    for (const [key, child] of Object.entries(value)) {
      if (keys.has(key)) {
        for (const id of Array.isArray(child) ? child : [child]) {
          if (typeof id === "string") into.push(id);
        }
      } else {
        idsUnder(child, keys, into);
      }
    }
  }
  return into;
};

const stringField = (payload: unknown, name: string): string | undefined => {
  const value = Predicate.isObject(payload)
    ? (payload as Record<string, unknown>)[name]
    : undefined;
  return typeof value === "string" ? value : undefined;
};

/**
 * What a command acts on, which must be visible, and what it creates, which must only not
 * belong to a Space the session cannot see.
 */
const commandTargets = (method: string, payload: unknown) => {
  const type = stringField(payload, "type");
  const created = new Set<string>();
  if (method === WS_METHODS.projectsMutate) {
    const projectId = stringField(payload, "projectId");
    return {
      threads: [],
      projects: type === "project.create" || projectId === undefined ? [] : [projectId],
      created: [],
    };
  }
  // A launch's client-chosen id that names a hidden Thread is handled by ThreadLaunchService,
  // which answers it like an unused id.
  if (method === ORCHESTRATION_V2_WS_METHODS.launchThread) {
    const projectId = stringField(payload, "projectId");
    return { threads: [], projects: projectId === undefined ? [] : [projectId], created: [] };
  }
  const createdField =
    type === "thread.create"
      ? "threadId"
      : type === "thread.fork" || type === "thread.created.record"
        ? "targetThreadId"
        : undefined;
  const threads: Array<string> = [];
  for (const field of [
    "threadId",
    "sourceThreadId",
    "targetThreadId",
    "parentThreadId",
    "senderThreadId",
  ]) {
    const id = stringField(payload, field);
    if (id === undefined) continue;
    if (field === createdField) created.add(id);
    else threads.push(id);
  }
  const projectId = stringField(payload, "projectId");
  return { threads, projects: projectId === undefined ? [] : [projectId], created: [...created] };
};

/**
 * Refuses the call when the payload names a Project or Thread the viewer may not see. A
 * missing one is refused the same way, so neither answer is an existence oracle.
 */
export const guardRpcPayload = Effect.fn("RpcSpaceAccess.guardRpcPayload")(function* (
  method: string,
  payload: unknown,
  visibility: SpaceVisibility.Visibility,
  spaceVisibility: SpaceVisibility.SpaceVisibility["Service"],
  userId: UserId | undefined,
) {
  /** No Thread named, or one with no row: a draft, or nothing at all. */
  const isDraftOrNone = Effect.fn(function* (threadId: string | undefined) {
    if (threadId === undefined) return true;
    const ids = [threadId as ThreadId];
    const [visible, hidden] = yield* Effect.all([
      spaceVisibility.visibleThreadIds(visibility, ids),
      spaceVisibility.hiddenThreadIds(visibility, ids),
    ]);
    return !visible.has(threadId as ThreadId) && !hidden.has(threadId);
  });
  // Spec 5 ticket 05: a copy read answers the file unmasked, so it keeps to what a save does.
  const access =
    method === WS_METHODS.projectsReadFile &&
    (payload as { readonly forCopy?: unknown } | null)?.forCopy === true
      ? "workIfThread"
      : spaceAccessForRpcMethod(method);
  // An RPC that does not say how it keeps to what the session may see runs for nobody.
  if (access === undefined) return yield* notFound();
  // The Owner sees everything (as does a session from before any Owner); no one else, not even
  // an Admin with every scope, acts on the Installation as a whole.
  if (access === "installation" || ownerOnlyCall(method, payload)) {
    if (!visibility.all) return yield* ownerOnly();
    return;
  }
  if (access === "readDirectory" || access === "workDirectory") {
    if (visibility.all) return;
    const named = localWorkspaceTargets(method, payload, DIRECTORY_TARGET_FIELDS[method] ?? []);

    if (named === "refused") return yield* notFound();
    for (const target of named) {
      const allowed =
        access === "workDirectory"
          ? yield* spaceVisibility.mayUseDirectory(visibility, userId, target)
          : yield* spaceVisibility.mayReadDirectory(visibility, target);
      if (!allowed) return yield* notFound();
    }
    return;
  }
  const threadId = stringField(payload, "threadId");
  let threadFolder: string | null | undefined;
  if (access === "readIfThread" || access === "workIfThread") {
    // With no Thread, a draft's (no row yet), or one on the Hub machine, the call runs on the
    // Hub's own disk: what it opens must be what the User may read, or work in for a write.
    const hubFolder =
      visibility.all || threadId === undefined
        ? Option.none<string | null>()
        : yield* spaceVisibility.hubThreadFolder(threadId);
    if (!visibility.all && ((yield* isDraftOrNone(threadId)) || Option.isSome(hubFolder))) {
      const named = localWorkspaceTargets(method, payload);
      if (named === "refused") return yield* notFound();
      for (const target of named) {
        const allowed =
          access === "workIfThread"
            ? yield* spaceVisibility.mayUseDirectory(visibility, userId, target)
            : yield* spaceVisibility.mayReadDirectory(visibility, target);
        if (!allowed) return yield* notFound();
      }
    }
    if (threadId === undefined) return;
    // So must the Hub Thread's own folder, once the Thread is the User's to read or work: a folder
    // today's rule does not trust is no folder of theirs.
    // A Hub Thread whose folder cannot be told (no worktree, no Project row) has none of theirs.
    if (Option.isSome(hubFolder)) threadFolder = hubFolder.value;
  }
  const requireThreadFolder = Effect.fn(function* () {
    if (threadFolder === undefined) return;
    if (threadFolder === null) return yield* notFound();
    const allowed =
      access === "workIfThread"
        ? yield* spaceVisibility.mayUseDirectory(visibility, userId, threadFolder)
        : yield* spaceVisibility.mayReadDirectory(visibility, threadFolder);
    if (!allowed) return yield* notFound();
  });
  // Before the Owner's early return: the Owner's drafts are held too, so no one else works them.
  if (access === "work" || access === "workIfThread") {
    const threadId = stringField(payload, "threadId");
    if (threadId === undefined) return yield* notFound();
    const work = yield* spaceVisibility.claimWork(visibility, userId, threadId);
    if (work === "hidden") return yield* notFound();
    if (work === "not-yours") return yield* notYours();
    for (const field of DIRECTORY_FIELDS[method] ?? []) {
      const directory = stringField(payload, field);
      if (
        directory !== undefined &&
        !(yield* spaceVisibility.mayUseDirectory(visibility, userId, directory))
      ) {
        return yield* new SpaceActionDeniedError({
          message:
            "You can only open terminals in your own Threads' folders and your team's Projects.",
        });
      }
    }
    return yield* requireThreadFolder();
  }
  if (access === "owned") {
    const threads = idsUnder(payload, THREAD_KEYS);
    if (threads.length === 0) return yield* notFound();
    for (const threadId of threads) {
      const work = yield* spaceVisibility.claimWork(visibility, userId, threadId, {
        drafts: false,
      });
      if (work === "hidden") return yield* notFound();
      if (work === "not-yours") {
        return yield* new SpaceActionDeniedError({
          message:
            "Only the person who started this Thread can continue it. Start a new Thread to build on it.",
        });
      }
    }
  }
  if (visibility.all) return;
  const requireVisible = Effect.fn(function* (
    threads: ReadonlyArray<string>,
    projects: ReadonlyArray<string>,
  ) {
    const [visibleThreads, visibleProjects] = yield* Effect.all([
      spaceVisibility.visibleThreadIds(visibility, threads as ReadonlyArray<ThreadId>),
      spaceVisibility.visibleProjectIds(visibility, projects as ReadonlyArray<ProjectId>),
    ]);
    if (
      threads.some((id) => !visibleThreads.has(id as ThreadId)) ||
      projects.some((id) => !visibleProjects.has(id as ProjectId))
    ) {
      return yield* notFound();
    }
  });
  if (access === "owned") return yield* requireVisible([], idsUnder(payload, PROJECT_KEYS));
  if (access === "thread") {
    const threads = idsUnder(payload, THREAD_KEYS);
    if (stringField(payload, "threadId") === undefined) return yield* notFound();
    return yield* requireVisible(threads, idsUnder(payload, PROJECT_KEYS));
  }
  if (access === "project") return yield* requireVisible([], idsUnder(payload, PROJECT_KEYS));
  if (access === "workProject") {
    const projects: ReadonlyArray<string> = idsUnder(payload, PROJECT_KEYS);
    if (projects.length === 0) return yield* notFound();
    yield* requireVisible([], projects);
    const workable = yield* spaceVisibility.workableProjectIds(
      visibility,
      userId,
      projects as ReadonlyArray<ProjectId>,
    );
    if (projects.some((id) => !workable.has(id as ProjectId))) {
      return yield* new SpaceActionDeniedError({
        message:
          "Only Members and Admins of this Project's Space can change its pull requests or issues.",
      });
    }
    return;
  }
  if (access === "readIfThread") {
    // A draft has no row yet and stays shown, as composer searches start before the Thread.
    const hidden = yield* spaceVisibility.hiddenThreadIds(
      visibility,
      idsUnder(payload, THREAD_KEYS),
    );
    if (hidden.size > 0) return yield* notFound();
    return yield* requireThreadFolder();
  }
  if (access === "named") {
    if (method === WS_METHODS.assetsCreateUrl) {
      const targets = assetReadTargets(payload);
      if (targets === "refused") return yield* notFound();
      for (const target of targets) {
        if (!(yield* spaceVisibility.mayReadDirectory(visibility, target))) {
          return yield* notFound();
        }
      }
    }
    yield* requireVisible([], idsUnder(payload, PROJECT_KEYS));
    const hidden = yield* spaceVisibility.hiddenThreadIds(
      visibility,
      idsUnder(payload, THREAD_KEYS),
    );
    if (hidden.size > 0) return yield* notFound();
    return;
  }
  if (access === "command") {
    const targets = commandTargets(method, payload);
    yield* requireVisible(targets.threads, targets.projects);
    // A new id that names a hidden Thread answers like any hidden Thread.
    const hidden = yield* spaceVisibility.hiddenThreadIds(visibility, targets.created);
    if (hidden.size > 0) return yield* notFound();
  }
});

export type AccessLost = SpaceResourceNotFoundError | SpaceActionDeniedError;

/**
 * Keeps a stream the middleware let open only while its payload still passes the same guard: it
 * subscribes to the User's access changes first, re-checks once (a revoke between the
 * middleware's check and the subscription is not missed), then again on each change. When the
 * guard refuses, `onLost` ends the stream (succeeds) or fails it with the RPC's own error.
 */
export const untilAccessLost =
  <E2>(
    method: string,
    payload: unknown,
    viewer: SpaceVisibility.CurrentViewer["Service"],
    spaceVisibility: SpaceVisibility.SpaceVisibility["Service"],
    userId: UserId | undefined,
    onLost: (lost: AccessLost) => Effect.Effect<void, E2>,
  ) =>
  <A, E, R>(stream: Stream.Stream<A, E, R>): Stream.Stream<A, E | E2, R> =>
    Stream.unwrap(
      Effect.gen(function* () {
        const changes = yield* viewer.subscribeAccessChanges;
        const lost = Stream.concat(Stream.succeed(undefined), changes).pipe(
          Stream.runForEach(() =>
            Effect.flatMap(viewer.visibility, (visibility) =>
              guardRpcPayload(method, payload, visibility, spaceVisibility, userId),
            ),
          ),
          Effect.andThen(Effect.never),
          Effect.catch(onLost),
        );
        return Stream.interruptWhen(stream, lost);
      }),
    );
