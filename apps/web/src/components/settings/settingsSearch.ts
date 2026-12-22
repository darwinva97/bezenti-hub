import { isElectron } from "~/env";
import { isMacPlatform, isWindowsPlatform, normalizeSearchText } from "~/lib/utils";
import { STATIC_KEYBINDING_COMMANDS, type KeybindingCommand } from "@t3tools/contracts";
import type { EnvironmentId } from "@t3tools/contracts";
import type { EnvironmentConnectionPhase } from "@t3tools/client-runtime/connection";
import {
  sourceControlClients,
  type SourceControlDefinition,
} from "@t3tools/client-runtime/source-control-clients";
import { DEFAULT_KEYBINDINGS } from "@t3tools/shared/keybindings";
import * as Schema from "effect/Schema";
import { mSource, msg, useMessages, type Msg } from "gt-react";
import { TYPOGRAPHY_ADVANCED_STORAGE_KEY } from "../../appearanceFonts";
import { writeLocalStorageValue } from "../../hooks/useLocalStorage";
import type { MessageResolver } from "../../i18n/messages";
import { commandLabel } from "./KeybindingsSettings.logic";
import type { ResolvedSettingsScope } from "./settingsScope";
import {
  MOVED_SECTION_ANCHORS,
  CURRENT_SPACE_SEGMENT,
  OLD_SETTINGS_PATHS,
  SETTINGS_MODAL_LABELS,
  findSettingsSection,
  oldOwnerAnchorUrl,
  type ProjectSectionId,
} from "./settingsModals";

export type SettingsSearchScope =
  | "environment"
  | "environment-defaults"
  | "project-defaults"
  | "project"
  | "checkout"
  | "connections";

/** Where a setting lives: a section of a modal. */
export interface SettingsSearchLocation {
  readonly modal: "user" | "space" | "project" | "platform";
  readonly section: string;
  /** A page inside the section, such as Hub defaults → Threads. */
  readonly subsection?: string;
}

export type SettingsSearchItem = SettingsSearchItemBase & SettingsSearchLocation;

interface SettingsSearchItemBase {
  readonly id: string;
  readonly title: string | Msg;
  readonly targetId?: string;
  readonly keybindingCommand?: KeybindingCommand;
  readonly searchTerms?: ReadonlyArray<string | Msg>;
  readonly scope?: SettingsSearchScope;
  readonly desktopOnly?: boolean;
  readonly macOnly?: boolean;
  readonly windowsOnly?: boolean;
  readonly secretProvidersOnly?: boolean;
  /** Shown when an environment has MCP servers to manage or the Labs gateway on. */
  readonly mcpGatewayOnly?: boolean;
  readonly environmentOnly?: boolean;
  readonly providerSettingsOnly?: boolean;
  readonly localBackendManagementOnly?: boolean;
  readonly localEnvironmentOnly?: boolean;
  readonly primaryEnvironmentOnly?: boolean;
  readonly wslAvailableOnly?: boolean;
  readonly fastWorktreeCheckoutOnly?: boolean;
  readonly textGeneratorsOnly?: boolean;
  readonly secondary?: boolean;
  readonly requiresThreadAutoSettlement?: boolean;
}

export interface SettingsSearchAvailability {
  readonly localEnvironmentDisabled?: boolean;
  readonly hasEnvironment: boolean;
  readonly hasProviderSettingsEnvironment: boolean;
  readonly canManageLocalBackend: boolean;
  readonly isWslSettingsRowVisible: boolean;
  readonly hasThreadAutoSettlement: boolean;
  readonly hasFastWorktreeCheckoutEnvironment?: boolean;
  /** An environment without a provider allow-list, which hides text generators. */
  readonly hasTextGeneratorsEnvironment?: boolean;
  readonly hasPrimaryEnvironment?: boolean;
  readonly hasSecretProvidersEnvironment?: boolean;
  readonly hasMcpGatewayEnvironment?: boolean;
}

export function keybindingSearchAnchorId<Command extends KeybindingCommand>(command: Command) {
  return `keybinding-${command}` as const;
}

const untranslated = ((message) => message) as MessageResolver;

const KEYBINDING_SEARCH_ITEMS = STATIC_KEYBINDING_COMMANDS.toSorted((left, right) =>
  commandLabel(left).localeCompare(commandLabel(right)),
).map((command) => {
  const defaultKeys = DEFAULT_KEYBINDINGS.filter((binding) => binding.command === command).map(
    (binding) => binding.key,
  );
  return {
    id: keybindingSearchAnchorId(command),
    title: commandLabel(command, untranslated),
    modal: "user" as const,
    section: "keybindings" as const,
    keybindingCommand: command,
    searchTerms: [command, ...defaultKeys],
    secondary: true,
  };
});

export function sourceControlHostSettingsSearchId(kind: string) {
  return `source-control-host-${kind}` as const;
}

/** Each host's own settings: its accounts and token, or the fields of its settings form. */
function sourceControlHostSearchItems(
  definitions: ReadonlyArray<SourceControlDefinition>,
): ReadonlyArray<
  SettingsSearchItem & { readonly id: ReturnType<typeof sourceControlHostSettingsSearchId> }
> {
  return definitions.flatMap((definition) => {
    if (!definition.settings) return [];
    const names = [definition.label, ...(definition.searchKeywords ?? [])].join(" ");
    const { credentials } = definition;
    return [
      {
        id: sourceControlHostSettingsSearchId(definition.kind),
        title: credentials
          ? msg`${{ label: definition.label }} accounts and token`
          : msg`${{ label: definition.label }} credentials`,
        modal: "platform" as const,
        section: "hub-machine",
        subsection: "source-control",
        searchTerms: [
          credentials
            ? `${names} ${credentials.cliName} account login user host switch multiple accounts disable sign in token personal access token pat api key credential${credentials.accountRules ? " owner organization org work company per repository" : ""}`
            : `${names} ${Object.keys(definition.settings.fields).join(" ")} token credentials sign in`,
        ],
        environmentOnly: true,
        scope: "environment-defaults" as const,
      },
    ];
  });
}

/** For settings that apply to every host. */
const SOURCE_CONTROL_HOST_LABELS = sourceControlClients.definitions
  .map((definition) => definition.label)
  .join(" ");
const SOURCE_CONTROL_HOST_TERMS = sourceControlClients.definitions
  .flatMap((definition) => [definition.label, ...(definition.searchKeywords ?? [])])
  .join(" ");

export const SETTINGS_SEARCH_ITEMS = [
  {
    id: "storage-worktree-keep-when",
    targetId: "storage-worktrees",
    title: msg("Keep worktrees with local changes"),
    modal: "platform",
    section: "hub-defaults",
    subsection: "worktrees",
    scope: "project-defaults",
    searchTerms: [
      msg(
        "any local files uncommitted changes edited tracked files ignored env build output cleanup",
      ),
    ],
  },
  {
    id: "storage-delete-now",
    title: msg("Delete now"),
    modal: "platform",
    section: "hub-machine",
    subsection: "maintenance",
    scope: "environment-defaults",
    searchTerms: [msg("storage cleanup run now results report removed kept failed")],
  },
  {
    id: "storage-worktrees",
    title: msg("Worktree cleanup"),
    modal: "platform",
    section: "hub-defaults",
    subsection: "worktrees",
    scope: "project-defaults",
    searchTerms: [
      msg("Automatic worktree cleanup"),
      msg("Delete worktrees with deleted threads"),
      msg("Delete merged worktrees"),
      msg("Delete inactive worktrees"),
      msg("Delete settled worktrees"),
      msg("Delete unchanged worktrees"),
      msg(
        "disk storage automatic delete deleted archived threads old inactive merged settled unchanged worktrees retention days project inherit off custom",
      ),
    ],
  },
  {
    id: "storage-worktrees-location",
    title: msg("Worktree location"),
    modal: "platform",
    section: "hub-defaults",
    subsection: "worktrees",
    scope: "environment-defaults",
    searchTerms: [
      msg({ context: "settings section about creating worktrees" })`Creation`,
      msg("worktree location folder directory path drive external disk"),
    ],
  },
  {
    id: "storage-artifacts",
    title: msg("Artifacts and logs"),
    modal: "platform",
    section: "hub-machine",
    subsection: "maintenance",
    scope: "environment-defaults",
    searchTerms: [
      msg(
        "disk storage delete old browser artifacts screenshots captures rotated logs cleanup retention",
      ),
    ],
  },
  {
    id: "project-defaults",
    title: msg("Project defaults and overrides"),
    modal: "platform",
    section: "hub-defaults",
    subsection: "threads",
    scope: "project-defaults",
    searchTerms: [msg("model workspace environments projects inheritance checkout")],
  },
  {
    id: "project-overview",
    title: msg("Project overview"),
    modal: "project",
    section: "general",
    searchTerms: [
      msg("Pin"),
      msg("Pinned projects come first in project pickers."),
      msg("name icon emoji image checkout remove delete"),
    ],
  },
  {
    id: "platform-users",
    title: "Users",
    modal: "platform",
    section: "users",
    searchTerms: ["people accounts disable turn off remove sign in owner permissions"],
  },
  {
    id: "audit-log",
    title: "Audit log",
    modal: "platform",
    section: "audit-log",
    searchTerms: ["history who did what invitations roles deletions approvals security"],
  },
  {
    id: "platform-registration",
    title: "Registration",
    modal: "platform",
    section: "registration",
    searchTerms: ["sign up sign in register open closed invitation only local passkey password"],
  },
  {
    id: "platform-keycloak",
    title: "Keycloak",
    modal: "platform",
    section: "keycloak",
    searchTerms: ["sign in sso oidc openid issuer realm client secret redirect logout"],
  },
  {
    id: "master-key",
    title: "Master key",
    modal: "platform",
    section: "master-key",
    searchTerms: ["encryption secrets vault key rotate recovery"],
  },
  {
    id: "hub-sandboxes",
    title: "Sandboxes",
    modal: "platform",
    section: "sandboxes",
    searchTerms: ["containers podman limits cpu memory disk"],
  },
  {
    id: "sandbox-image",
    title: "Sandbox image",
    modal: "platform",
    section: "sandboxes",
    searchTerms: ["container image build rebuild base"],
  },
  {
    id: "space-members",
    title: "Members",
    modal: "space",
    section: "members",
    searchTerms: ["people team roles admin guest remove reset link organization"],
  },
  {
    id: "space-invitations",
    title: "Invitations",
    modal: "space",
    section: "invitations",
    searchTerms: ["invite people link join organization revoke"],
  },
  {
    id: "space-lifecycle",
    title: "Archive, restore or delete organization",
    modal: "space",
    section: "general",
    searchTerms: ["leave space lifecycle remove"],
  },
  {
    id: "default-model",
    title: msg("Default model"),
    modal: "platform",
    section: "hub-defaults",
    subsection: "threads",
    scope: "project-defaults",
    searchTerms: [msg("new thread project provider reasoning effort")],
  },
  {
    id: "fallback-model",
    title: msg("Fallback model"),
    modal: "platform",
    section: "hub-defaults",
    subsection: "threads",
    scope: "environment-defaults",
    searchTerms: [msg("fallback agent provider out of usage new threads")],
    environmentOnly: true,
  },
  {
    id: "default-permissions",
    title: msg("Permissions"),
    modal: "platform",
    section: "hub-defaults",
    subsection: "threads",
    scope: "project-defaults",
    searchTerms: [
      msg("new thread default runtime mode supervised approvals auto accept edits full access"),
    ],
  },
  {
    id: "color-scheme",
    title: msg("Color scheme"),
    modal: "user",
    section: "appearance",
    searchTerms: [msg("appearance light dark system mode")],
    targetId: "appearance",
  },
  {
    id: "theme",
    title: msg("Themes"),
    modal: "user",
    section: "appearance",
    searchTerms: [msg("appearance colors palette custom import")],
    targetId: "appearance",
  },
  {
    // Prefixed because the slider control already owns the `appearance-contrast` id.
    id: "setting-appearance-contrast",
    title: msg("Contrast"),
    modal: "user",
    section: "appearance",
    searchTerms: [msg("colors borders interface")],
  },
  {
    // Prefixed because the slider control already owns the `glass-opacity` id.
    id: "setting-glass-opacity",
    title: msg("Glass opacity"),
    modal: "user",
    section: "appearance",
    searchTerms: [msg("transparent transparency solid menus dialogs composer")],
  },
  {
    id: "diff-color-scheme",
    title: msg("Diff colors"),
    modal: "user",
    section: "diffs",
    searchTerms: [
      msg("red green blue orange additions deletions changes counts palette colorblind"),
    ],
  },
  {
    id: "chat-width",
    title: msg("Chat width"),
    modal: "user",
    section: "appearance",
    searchTerms: [msg("wide full width column layout messages composer monitor")],
  },
  {
    id: "html-preview-width",
    title: msg("HTML preview width"),
    modal: "user",
    section: "appearance",
    searchTerms: [msg("wide full width inline page render chart dashboard artifact centered")],
  },
  {
    id: "thread-details-items",
    title: msg("Thread details"),
    modal: "user",
    section: "appearance",
    searchTerms: [
      msg(
        "customize show hide panel card environment editor scripts branch pull request git changes servers automations lineage usage limits 5 hour weekly quota tokens context window",
      ),
    ],
  },
  {
    id: "sidebar-row-layout",
    title: msg("Sidebar thread rows"),
    modal: "user",
    section: "appearance",
    searchTerms: [
      msg(
        "customize layout sidebar thread row card line branch worktree environment machine project pull request issues terminals agents hide move",
      ),
    ],
  },
  {
    id: "effort-display",
    title: msg("Effort display"),
    modal: "user",
    section: "appearance",
    searchTerms: [msg("reasoning effort thinking bars graph word label level composer")],
  },
  {
    id: "math-rendering",
    title: msg("Render math"),
    modal: "user",
    section: "appearance",
    searchTerms: [msg("latex tex katex equations formulas markdown")],
  },
  {
    id: "panel-animations",
    title: msg("Panel animations"),
    modal: "user",
    section: "appearance",
  },
  {
    id: "environment-identification",
    title: msg("Environment identification"),
    modal: "user",
    section: "appearance",
    searchTerms: [msg("dev nightly latest channel artwork pill label hide none")],
  },
  {
    id: "interface-font",
    title: msg("Interface font"),
    modal: "user",
    section: "appearance",
    searchTerms: [msg("typography family size system sans")],
  },
  {
    id: "prompt-font",
    title: msg("Prompt font"),
    modal: "user",
    section: "appearance",
    searchTerms: [msg("typography family size composer input")],
  },
  {
    id: "code-font",
    title: msg("Code font"),
    modal: "user",
    section: "appearance",
    searchTerms: [msg("typography family size monospace code blocks diffs file previews")],
  },
  {
    id: "terminal-font",
    title: msg("Terminal font"),
    modal: "user",
    section: "appearance",
    searchTerms: [msg("typography family size monospace output")],
  },
  {
    id: "separate-fonts",
    title: msg("Separate fonts"),
    modal: "user",
    section: "appearance",
    searchTerms: [msg("typography advanced prompt code terminal font family size individually")],
  },
  {
    id: "font-smoothing",
    title: msg("Font smoothing"),
    modal: "user",
    section: "appearance",
    searchTerms: [msg("typography text grayscale anti aliasing macos thin")],
    macOnly: true,
  },
  {
    id: "word-wrap",
    title: msg("Word wrap"),
    modal: "user",
    section: "appearance",
    searchTerms: [msg("long lines code blocks diffs file previews")],
  },
  {
    id: "composer-context",
    title: msg("Composer context"),
    modal: "user",
    section: "appearance",
  },
  {
    id: "shared-panel-width",
    title: msg("Shared panel width"),
    modal: "user",
    section: "appearance",
    searchTerms: [msg("right side panel diff changes browser resize size every all threads")],
  },
  {
    id: "project-grouping",
    title: msg("Project grouping"),
    modal: "user",
    section: "general",
    searchTerms: [msg("combine matching repositories environments sidebar")],
  },
  {
    id: "navigation-entries",
    title: msg("Navigation entries"),
    modal: "user",
    section: "general",
    searchTerms: [msg("hide show sidebar tabs pull requests issues usage")],
  },
  {
    id: "project-order",
    title: msg("Project order"),
    modal: "user",
    section: "general",
    searchTerms: [msg("sort projects sidebar manual created recent")],
  },
  {
    id: "snooze-options",
    title: msg("Snooze options"),
    modal: "platform",
    section: "hub-defaults",
    subsection: "threads",
    searchTerms: [msg("snooze presets times later tonight tomorrow next week remind")],
    environmentOnly: true,
    scope: "environment-defaults",
  },
  {
    id: "snooze-limited-threads",
    title: msg("Snooze until limits reset"),
    modal: "platform",
    section: "hub-defaults",
    subsection: "threads",
    searchTerms: [msg("usage quota rate limit reset wake recover continue")],
  },
  {
    id: "auto-resume-limited-threads",
    title: msg("Resume after usage limits"),
    modal: "platform",
    section: "hub-defaults",
    subsection: "threads",
    searchTerms: [msg("usage quota rate limit reset recover continue")],
  },
  {
    id: "working-shelf",
    title: msg("Working section"),
    modal: "user",
    section: "general",
    searchTerms: [msg("hide fold running monitoring threads inbox sidebar shelf")],
  },
  {
    id: "boring-sidebar",
    title: msg("Boring sidebar (group by project)"),
    modal: "platform",
    section: "labs",
    searchTerms: [msg("beta folders project tree classic sidebar")],
  },
  {
    id: "thread-groups",
    title: msg("Thread groups"),
    modal: "platform",
    section: "labs",
    scope: "environment-defaults",
    searchTerms: [
      msg(
        "beta group related threads sidebar machines add to group move to group organize by topic projects forks subagents",
      ),
    ],
  },
  {
    id: "thread-group-tint",
    title: msg("Group color background"),
    modal: "platform",
    section: "labs",
    searchTerms: [msg("beta thread group tint colour background highlight sidebar")],
  },
  {
    id: "boring-sidebar-multiline",
    title: msg("Two-line folder rows"),
    modal: "platform",
    section: "labs",
    // Shown inside the boring sidebar row only while it is on, so search lands on the parent.
    targetId: "boring-sidebar",
    searchTerms: [msg("beta boring sidebar folder rows multiline branch pull request details")],
  },
  {
    id: "broadcast-mode",
    title: msg("Broadcast mode"),
    modal: "platform",
    section: "labs",
    searchTerms: [msg("streaming screen sharing privacy secrets")],
  },
  {
    id: "thread-popout-windows",
    title: msg("Thread pop-out windows"),
    modal: "platform",
    section: "labs",
    searchTerms: [msg("beta popout pop out detach floating standalone thread window")],
    desktopOnly: true,
  },
  {
    id: "open-threads-at-last-user-message",
    title: msg("Open threads at your last message"),
    modal: "user",
    section: "chat",
    searchTerms: [msg("scroll position anchor jump bottom end last message reply start reading")],
  },
  {
    id: "tool-call-visibility",
    title: msg("Tool calls in chat"),
    modal: "user",
    section: "chat",
    searchTerms: [
      msg(
        "hide tool calls commands edits searches work log activity quiet chat zen final answers only",
      ),
    ],
  },
  {
    id: "screen-reader-announcements",
    title: msg("Screen reader announcements"),
    modal: "user",
    section: "chat",
    searchTerms: [
      msg(
        "accessibility a11y screen reader nvda jaws voiceover orca narrator speech announce read aloud messages activity steps",
      ),
    ],
  },
  {
    id: "screen-reader-window-title",
    title: msg("Screen reader window title"),
    modal: "user",
    section: "chat",
    searchTerms: [
      msg(
        "accessibility a11y screen reader nvda jaws voiceover orca narrator window title tab title alt tab taskbar thread status order working approval",
      ),
    ],
  },
  {
    id: "guest-links",
    title: msg("Guest links"),
    modal: "platform",
    section: "labs",
    scope: "environment-defaults",
    searchTerms: ["beta share guest invite link teammate watch public address"],
  },
  {
    id: "workflows-beta",
    title: msg("Workflows"),
    modal: "platform",
    section: "labs",
    scope: "environment-defaults",
    searchTerms: [msg("beta workflow durable runs automation steps schedule webhook folder")],
  },
  {
    id: "workflow-skipped-runs",
    title: msg("Skipped runs kept"),
    modal: "platform",
    section: "labs",
    // Shown only while workflows are on, so search lands on the switch that turns them on.
    targetId: "workflows-beta",
    scope: "environment-defaults",
    searchTerms: [msg("workflow history retention delete old skipped runs webhook")],
  },
  {
    id: "background-compaction-beta",
    title: msg("Background compaction"),
    modal: "platform",
    section: "labs",
    scope: "environment-defaults",
    searchTerms: [
      msg("beta compact compaction context window summarize pause codex claude pi opencode"),
    ],
  },
  {
    id: "mcp-gateway-beta",
    title: msg("MCP gateway"),
    modal: "platform",
    section: "labs",
    scope: "environment-defaults",
    searchTerms: [msg("beta mcp server gateway sign in oauth token claude codex connector proxy")],
  },
  {
    id: "simlock-hosts",
    title: msg("Simlock device hosts (alpha)"),
    modal: "platform",
    section: "labs",
    scope: "environment-defaults",
    searchTerms: [
      msg("beta alpha simlock callstack simulator emulator ios android pool lease gateway"),
    ],
  },
  {
    id: "worktree-fast-checkout",
    title: msg("Fast worktree checkout"),
    modal: "platform",
    section: "labs",
    scope: "environment",
    fastWorktreeCheckoutOnly: true,
    searchTerms: [msg("beta fast worktree checkout clone apfs copy-on-write cache macos speed")],
  },
  {
    id: "voice-transcription-destination",
    title: msg("Transcribe with"),
    modal: "user",
    section: "voice",
    searchTerms: [
      msg(
        "send microphone audio dictation destination speech voice stt transcription environment machine consent privacy cloud OpenAI Grok OpenRouter",
      ),
    ],
  },
  {
    id: "read-aloud",
    title: msg("Read aloud"),
    modal: "user",
    section: "voice",
    searchTerms: [
      msg("tts text to speech speak read aloud Grok OpenRouter ElevenLabs voice playback"),
    ],
  },
  {
    id: "voice-microphone",
    title: msg("Microphone"),
    modal: "user",
    section: "voice",
    searchTerms: [msg("mic input audio device order priority preferred")],
  },
  {
    id: "dictation-shortcut-mode",
    title: msg("Dictation shortcut"),
    modal: "user",
    section: "voice",
    searchTerms: [msg("speech voice keyboard hotkey hold toggle auto")],
  },
  {
    id: "speech-language",
    title: msg("Transcription language"),
    modal: "user",
    section: "voice",
    searchTerms: [msg("speech voice translate english auto detect")],
  },
  {
    id: "speech-dictionary",
    title: msg("Dictionary"),
    modal: "user",
    section: "voice",
    searchTerms: [
      msg("Your dictionary"),
      msg("speech voice transcription vocabulary names glossary alias"),
    ],
  },
  {
    id: "speech-project-dictionary",
    title: msg("Project dictionary"),
    modal: "user",
    section: "voice",
    scope: "project-defaults",
    searchTerms: [
      msg("Shared dictionary"),
      msg("speech voice transcription vocabulary shared dictionary team environment glossary"),
    ],
  },
  {
    id: "speech-post-processing-model",
    title: msg("Cleanup model"),
    modal: "user",
    section: "voice",
    scope: "environment",
    searchTerms: [msg("speech voice transcript cleanup provider model post-processing")],
  },
  {
    id: "speech-correction-word",
    title: msg("Correction cue"),
    modal: "user",
    section: "voice",
    searchTerms: [msg("speech voice cleanup sorry scratch that fix mistake")],
  },
  {
    id: "speech-silence-filtering",
    title: msg("Silence filtering"),
    modal: "user",
    section: "voice",
    searchTerms: [msg("voice speech vad silero pauses noise")],
  },
  {
    id: "remove-filler-words",
    title: msg("Remove filler words"),
    modal: "user",
    section: "voice",
    searchTerms: [msg("voice speech transcription hesitation um uh cleanup")],
  },
  {
    id: "speech-post-processing",
    title: msg("Clean up transcripts"),
    modal: "user",
    section: "voice",
    searchTerms: [
      msg("Cleanup"),
      msg("speech transcription polish clean provider prompt post-processing"),
    ],
  },
  {
    id: "voice-raw-audio",
    title: msg("Raw audio"),
    modal: "user",
    section: "voice",
    searchTerms: [
      msg("Attach a recording instead of transcribing it when the model supports audio."),
    ],
  },
  {
    id: "speech-models",
    title: msg("Transcription models"),
    modal: "user",
    section: "voice",
    searchTerms: [
      msg(
        "speech voice stt download whisper parakeet canary moonshine accuracy speed benchmark languages",
      ),
    ],
  },
  {
    id: "speech-hardware",
    title: msg("Transcription hardware and model unloading"),
    modal: "user",
    section: "voice",
    searchTerms: [msg("speech voice stt advanced gpu cpu acceleration memory unload idle")],
  },
  {
    id: "speech-streaming",
    title: msg("Streaming transcription"),
    modal: "user",
    section: "voice",
    searchTerms: [
      msg("speech voice stt advanced native live preview batch after stopping slow lag"),
    ],
  },
  {
    id: "microphone-test",
    title: msg("Test microphone"),
    modal: "user",
    section: "voice",
    searchTerms: [msg("test mic audio playback loopback record input level")],
  },
  {
    id: "transcription-test",
    title: msg("Test model"),
    modal: "user",
    section: "voice",
    searchTerms: [msg("test voice speech model transcription recognition")],
  },
  {
    id: "auto-settle-inactive-threads",
    title: msg("Auto-settle inactive threads"),
    modal: "platform",
    section: "hub-defaults",
    subsection: "threads",
    searchTerms: [msg("sidebar inactivity days no activity automatically")],
    requiresThreadAutoSettlement: true,
    scope: "project-defaults",
  },
  {
    id: "compact-idle-threads",
    title: msg("Compact idle threads"),
    modal: "platform",
    section: "hub-machine",
    subsection: "providers",
    scope: "environment-defaults",
    searchTerms: [msg("claude context compaction idle cache tokens usage summary resume")],
  },
  {
    id: "auto-settle-merged-threads",
    title: msg("Auto-settle merged threads"),
    modal: "platform",
    section: "hub-defaults",
    subsection: "threads",
    searchTerms: [msg("pull request merge closed automatically sidebar")],
    requiresThreadAutoSettlement: true,
    scope: "project-defaults",
  },
  {
    id: "keep-threads-with-pull-requests",
    title: msg("Keep threads with a PR"),
    modal: "platform",
    section: "hub-defaults",
    subsection: "threads",
    targetId: "auto-settle-inactive-threads",
    searchTerms: [msg("pull request inactivity auto-settle merge close sidebar")],
    requiresThreadAutoSettlement: true,
    scope: "project-defaults",
  },
  {
    id: "days-before-auto-settle",
    title: msg("Days of inactivity before auto-settle"),
    modal: "platform",
    section: "hub-defaults",
    subsection: "threads",
    targetId: "auto-settle-inactive-threads",
    searchTerms: [msg("thread timeout activity sidebar")],
    requiresThreadAutoSettlement: true,
    scope: "project-defaults",
  },
  {
    id: "thread-notifications",
    title: msg("Thread notifications"),
    modal: "user",
    section: "general",
    searchTerms: [msg("notification sound alert completion input approval desktop")],
  },
  {
    id: "in-app-notifications",
    title: msg("In-app notifications"),
    modal: "user",
    section: "general",
    searchTerms: [msg("notification toast popup completion input approval failure")],
  },
  {
    id: "language",
    title: msg("Language"),
    modal: "user",
    section: "general",
    searchTerms: [
      msg(
        "locale translation english deutsch german español spanish français french português portuguese brasil brazilian chinese 中文 japanese 日本語 korean 한국어 russian русский swedish svenska sprache idioma langue 语言 言語 언어 язык",
      ),
    ],
  },
  {
    id: "usage-limits-show-used",
    title: msg("Show usage consumed"),
    modal: "user",
    section: "general",
    searchTerms: [msg("usage limits bars direction used remaining quota percent")],
  },
  {
    id: "time-format",
    title: msg("Time format"),
    modal: "user",
    section: "general",
    searchTerms: [msg("timestamp clock locale system browser os 12 hour 24 hour")],
  },
  {
    id: "response-streaming",
    title: msg("Response streaming"),
    modal: "platform",
    section: "hub-defaults",
    subsection: "threads",
    scope: "project-defaults",
    searchTerms: [msg("output token paragraph buffered wait turn legacy")],
  },
  {
    id: "hide-whitespace-changes",
    title: msg("Hide whitespace changes"),
    modal: "user",
    section: "diffs",
    searchTerms: [msg("diff ignore spaces edits default")],
  },
  {
    id: "default-diff-file-state",
    title: msg("Default diff file state"),
    modal: "user",
    section: "diffs",
    searchTerms: [msg("collapsed expanded collapse expand files pull request pr code tab")],
  },
  {
    id: "diff-layout",
    title: msg("Diff layout"),
    modal: "user",
    section: "diffs",
    searchTerms: [msg("stacked split side by side unified inline view")],
  },
  {
    id: "proactive-panels",
    title: msg("Open subagents, pull requests, and changes panels proactively"),
    modal: "user",
    section: "diffs",
    searchTerms: [
      msg(
        "proactive automatically open subagents agents diff pull request pr right panel agent completion",
      ),
    ],
  },
  {
    id: "skills-in-slash-menu",
    title: msg("Show skills in slash menu"),
    modal: "user",
    section: "chat",
    searchTerms: [msg("command menu dollar $ slash /")],
  },
  {
    id: "composer-rich-text",
    title: msg("Rich text composer"),
    modal: "user",
    section: "chat",
    searchTerms: [msg("composer rich text tiptap bold italic markdown styled wysiwyg")],
  },
  {
    id: "send-shortcut",
    title: msg("Send shortcut"),
    modal: "user",
    section: "chat",
    searchTerms: [msg("enter return command ctrl multiline prompt new line composer")],
  },
  {
    id: "resize-image-attachments",
    title: msg("Resize image attachments"),
    modal: "user",
    section: "chat",
    searchTerms: [
      msg("downscale scale 2000px original full resolution photo screenshot upload composer"),
    ],
  },
  {
    id: "follow-up-behavior",
    title: msg("Follow-up behavior"),
    modal: "user",
    section: "chat",
    searchTerms: [
      msg("Follow-ups"),
      msg("queue steer running turn send default behavior composer"),
    ],
  },
  {
    id: "side-thread-open-target",
    title: msg("Open subagents and side chats in"),
    modal: "user",
    section: "chat",
    searchTerms: [
      msg(
        "subagent side chat linked thread click right panel side panel main view command ctrl middle click",
      ),
    ],
  },
  {
    id: "provider-update-checks",
    title: msg("Provider update checks"),
    modal: "platform",
    section: "hub-machine",
    subsection: "maintenance",
    searchTerms: [
      msg("installed cli versions newer available codex claude cursor grok fx kiro opencode"),
    ],
    scope: "environment-defaults",
  },
  {
    id: "continue-threads-after-server-update",
    title: msg("Continue threads after restarts"),
    modal: "platform",
    section: "hub-machine",
    subsection: "maintenance",
    scope: "project-defaults",
    searchTerms: [
      msg(
        "resume running active interrupted work restart reboot machine crash desktop update automatically",
      ),
    ],
  },
  {
    id: "keep-awake-while-agents-work",
    title: msg("Keep awake while agents work"),
    modal: "platform",
    section: "hub-machine",
    subsection: "maintenance",
    scope: "environment-defaults",
    searchTerms: [msg("caffeinate sleep prevent stay awake power laptop lid inhibit")],
  },
  {
    id: "background-activity",
    title: msg("Background activity"),
    modal: "platform",
    section: "hub-machine",
    subsection: "maintenance",
    scope: "environment-defaults",
    searchTerms: [
      msg(
        "balanced performance battery saver advanced git fetch provider health refresh host power monitor idle policy",
      ),
    ],
  },
  {
    id: "new-threads",
    title: msg("New threads"),
    modal: "platform",
    section: "hub-defaults",
    subsection: "threads",
    scope: "project-defaults",
    searchTerms: [msg("default workspace mode draft local worktree")],
  },
  {
    id: "worktree-submodules",
    title: msg("Submodules"),
    modal: "platform",
    section: "hub-defaults",
    subsection: "worktrees",
    scope: "project-defaults",
    searchTerms: [
      msg({ context: "settings section about creating worktrees" })`Creation`,
      msg("git submodule init recursive top-level none worktree t3.json"),
    ],
  },
  {
    id: "start-from-origin",
    title: msg("Start from remote"),
    modal: "platform",
    section: "hub-defaults",
    subsection: "worktrees",
    scope: "project-defaults",
    searchTerms: [
      msg({ context: "settings section about creating worktrees" })`Creation`,
      msg("new worktrees start remote origin latest fetched branch local"),
    ],
  },
  {
    id: "add-project-starts-in",
    title: msg("Add project starts in"),
    modal: "platform",
    section: "hub-defaults",
    subsection: "threads",
    scope: "environment-defaults",
    searchTerms: [msg("New projects"), msg("base directory folder browser path home")],
  },
  {
    id: "ghq-clone-layout",
    title: msg("Clone into host folders"),
    modal: "platform",
    section: "hub-defaults",
    subsection: "threads",
    scope: "environment-defaults",
    searchTerms: [
      msg("New projects"),
      msg("ghq clone destination host owner repository root layout"),
    ],
  },
  {
    id: "unpin-confirmation",
    title: msg("Unpin confirmation"),
    modal: "user",
    section: "general",
    searchTerms: [msg("Confirmations"), msg("ask before thread pinned section")],
  },
  {
    id: "archive-confirmation",
    title: msg("Archive confirmation"),
    modal: "user",
    section: "general",
    searchTerms: [msg("Confirmations"), msg("ask before thread second click inline action")],
  },
  {
    id: "delete-confirmation",
    title: msg("Delete confirmation"),
    modal: "user",
    section: "general",
    searchTerms: [msg("Confirmations"), msg("ask before thread chat history")],
  },
  {
    id: "terminal-close-confirmation",
    title: msg("Terminal close confirmation"),
    modal: "user",
    section: "general",
    searchTerms: [msg("Confirmations"), "ask before delete stop process shell console history"],
  },
  {
    id: "quit-confirmation",
    title: msg("Quit shortcut"),
    modal: "user",
    section: "general",
    searchTerms: [
      msg("Confirmations"),
      msg("confirmation desktop app exit direct hold double click press twice"),
    ],
    desktopOnly: true,
  },
  {
    id: "text-generation-model",
    title: msg("Text generation model"),
    modal: "platform",
    section: "hub-defaults",
    subsection: "threads",
    scope: "project-defaults",
    searchTerms: [msg("generated thread titles source control content default provider")],
  },
  {
    id: "prompt-suggestions",
    title: msg("Suggest next prompt"),
    modal: "platform",
    section: "hub-defaults",
    subsection: "threads",
    scope: "environment-defaults",
    searchTerms: [
      msg(
        "tab complete autocomplete completion predict next prompt message claude codex ghost text",
      ),
    ],
  },
  {
    id: "thread-title-instructions",
    title: msg("Thread title instructions"),
    modal: "platform",
    section: "hub-defaults",
    subsection: "threads",
    scope: "project-defaults",
    searchTerms: [msg("generated thread titles prompt custom style naming rename regenerate")],
  },
  {
    id: "app-version",
    title: msg("Version"),
    modal: "user",
    section: "about",
    searchTerms: ["about release build"],
  },
  {
    id: "cli-command",
    title: msg("t3 command"),
    modal: "user",
    section: "about",
    searchTerms: [msg("cli terminal shell path install command line")],
    desktopOnly: true,
  },
  {
    id: "mobile-app",
    title: msg("Mobile app"),
    modal: "user",
    section: "about",
    searchTerms: [msg("phone tablet iPhone iPad iOS Android App Store Google Play QR")],
  },
  {
    id: "welcome-page",
    title: msg("Welcome page"),
    modal: "user",
    section: "about",
    primaryEnvironmentOnly: true,
    searchTerms: [msg("onboarding setup first run getting started agents import projects")],
  },
  {
    id: "telemetry-export",
    title: msg("OpenTelemetry export"),
    modal: "platform",
    section: "hub-machine",
    subsection: "diagnostics",
    targetId: "telemetry-export",
    scope: "environment",
    searchTerms: [msg("OTel OTLP telemetry export endpoints logs traces metrics Grafana")],
  },
  {
    id: "diagnostics",
    title: msg("Diagnostics"),
    modal: "platform",
    section: "hub-machine",
    subsection: "maintenance",
    searchTerms: [
      msg("logs traces processes resource history failures spans cpu memory"),
      msg("Live Processes"),
      msg("Latest Failures"),
      msg("Most Common Failures"),
      msg("Slowest Spans"),
      msg("Top Span Names"),
      msg("Resource monitor"),
      msg("Host & collection"),
      msg("Resource timeline"),
      msg("Live process tree"),
      msg("Instrumented application I/O"),
    ],
  },
  {
    id: "open-source-licenses",
    title: msg("Open source licenses"),
    modal: "user",
    section: "about",
    searchTerms: [msg("Legal"), msg("Third-party notices")],
  },
  {
    id: "keybindings",
    title: msg("Keybindings"),
    modal: "user",
    section: "keybindings",
    searchTerms: [msg("keyboard shortcuts hotkeys commands bindings json")],
  },
  ...KEYBINDING_SEARCH_ITEMS,
  {
    id: "snap-shot-enabled",
    title: msg("SnapShots"),
    searchTerms: [msg("window capture screenshot")],
    modal: "user",
    section: "snap-shot",
  },
  {
    id: "snap-shot-accessibility",
    title: msg("Include app text"),
    modal: "user",
    section: "snap-shot",
    targetId: "snap-shot-enabled",
    searchTerms: [
      msg("capture accessibility data text UI structure elements privacy omit agent context"),
    ],
  },
  {
    id: "snap-shot-shortcut",
    title: msg("Capture shortcut"),
    modal: "user",
    section: "snap-shot",
    targetId: "snap-shot-enabled",
  },
  {
    id: "snap-shot-sound",
    title: msg("Capture sound"),
    modal: "user",
    section: "snap-shot",
    targetId: "snap-shot-enabled",
  },
  {
    id: "snap-shot-flash",
    title: msg("Capture flash"),
    modal: "user",
    section: "snap-shot",
    targetId: "snap-shot-enabled",
  },
  {
    id: "snap-shot-animations",
    title: msg("Capture animations"),
    modal: "user",
    section: "snap-shot",
    targetId: "snap-shot-enabled",
  },
  {
    id: "providers",
    title: msg("Providers"),
    modal: "platform",
    section: "hub-machine",
    subsection: "providers",
    searchTerms: [
      msg("ChatGPT account"),
      msg(
        "agents cli codex claude cursor grok fx kiro opencode antigravity google sign in sign out install subscription instances authentication api key models configuration binary path config directory codex_home shadow home endpoint arguments environment variables display name accent color custom favorite hidden auto compact native sessions import resume",
      ),
    ],
  },
  {
    id: "usage-providers",
    title: msg("Usage providers"),
    modal: "platform",
    section: "hub-machine",
    subsection: "providers",
    searchTerms: [
      msg(
        "usage sources CLIProxyAPI CLI proxy hub quota subscription limits management key add remove",
      ),
    ],
    providerSettingsOnly: true,
  },
  {
    id: "text-generators",
    title: msg("Text generators"),
    modal: "platform",
    section: "hub-machine",
    subsection: "providers",
    searchTerms: [
      msg(
        "model api api key openai openrouter anthropic ollama lm studio custom endpoint base url thread titles commit messages",
      ),
    ],
    providerSettingsOnly: true,
    textGeneratorsOnly: true,
  },
  {
    id: "provider-auto-update",
    title: msg("Automatically update provider CLIs"),
    modal: "platform",
    section: "hub-machine",
    subsection: "providers",
    providerSettingsOnly: true,
  },
  {
    id: "provider-health-check-interval",
    title: msg("Health check interval"),
    modal: "platform",
    section: "hub-machine",
    subsection: "providers",
    searchTerms: [
      msg("refresh availability versions auth state models background probes seconds off"),
    ],
    providerSettingsOnly: true,
  },
  {
    id: "mcp-servers",
    title: msg("MCP servers"),
    modal: "platform",
    section: "hub-defaults",
    subsection: "tools",
    scope: "environment",
    mcpGatewayOnly: true,
    // One entry: Found in your agents is hidden from connections that can't add servers.
    searchTerms: [
      msg("tools mcp server add edit remove sign in sign out oauth gateway connector token revoke"),
      msg("import mcp servers claude codex grok cursor kiro antigravity config"),
    ],
  },
  {
    id: "agent-browser-access",
    title: msg("Agent browser access"),
    modal: "platform",
    section: "hub-defaults",
    subsection: "browser",
    scope: "project-defaults",
    searchTerms: [msg("allow disable enable open drive preview tools sessions project override")],
  },
  {
    id: "device-sources",
    title: msg("Device sources"),
    modal: "platform",
    section: "hub-machine",
    subsection: "devices",
    searchTerms: [
      msg(
        "device hosts ssh remote mac mini identity key connection eas expo cloud simlock pool gateway local simulators",
      ),
    ],
  },
  {
    id: "agent-device-access",
    title: msg("Agents can use devices"),
    modal: "platform",
    section: "hub-machine",
    subsection: "devices",
    targetId: "devices",
    searchTerms: [msg("allow simulator emulator ios android drive tools sessions")],
  },
  {
    id: "device-hub",
    title: msg("Use devices"),
    modal: "platform",
    section: "hub-machine",
    subsection: "devices",
    targetId: "devices",
    searchTerms: [msg("device hub simulator emulator ios android install start version")],
  },
  {
    id: "device-platform-support",
    title: msg("Local simulators"),
    modal: "platform",
    section: "hub-machine",
    subsection: "devices",
    targetId: "device-sources",
    searchTerms: [msg("simulator support xcode android studio sdk avd runtime")],
  },
  {
    id: "browser-profiles",
    title: msg("Browser profiles"),
    modal: "platform",
    section: "hub-defaults",
    subsection: "browser",
    targetId: "browser",
    searchTerms: [msg("Browsing")],
  },
  {
    id: "browser-default-profile",
    title: msg("Default browser profile"),
    modal: "platform",
    section: "hub-defaults",
    subsection: "browser",
    targetId: "browser-profiles",
  },
  {
    id: "browser-default-viewport",
    title: msg("Default browser viewport"),
    modal: "platform",
    section: "hub-defaults",
    subsection: "browser",
    searchTerms: [msg("preview size width height device desktop mobile rotate")],
  },
  {
    id: "browser-default-zoom",
    title: msg("Default browser zoom"),
    modal: "platform",
    section: "hub-defaults",
    subsection: "browser",
    searchTerms: [msg("preview page scale tabs percent")],
  },
  {
    id: "browser-default-appearance",
    title: msg("Default browser appearance"),
    modal: "platform",
    section: "hub-defaults",
    subsection: "browser",
    searchTerms: [msg("preview color scheme light dark system os")],
  },
  {
    id: "browser-recording-frame-rate",
    title: msg("Browser recording frame rate"),
    modal: "platform",
    section: "hub-defaults",
    subsection: "browser",
  },
  {
    id: "browser-recording-key-presses",
    title: msg("Show key presses in recordings"),
    modal: "platform",
    section: "hub-defaults",
    subsection: "browser",
    searchTerms: [msg("browser preview keyboard shortcuts keystrokes overlay capture")],
  },
  {
    id: "browser-recording-mouse-presses",
    title: msg("Show mouse presses in recordings"),
    modal: "platform",
    section: "hub-defaults",
    subsection: "browser",
    searchTerms: [msg("browser preview clicks buttons drag overlay capture")],
  },
  {
    id: "browser-link-target",
    title: msg("Open links in"),
    modal: "platform",
    section: "hub-defaults",
    subsection: "browser",
    searchTerms: [msg("links default browser in-app browser external open")],
  },
  {
    id: "browser-search-engine",
    title: msg("Search engine"),
    modal: "platform",
    section: "hub-defaults",
    subsection: "browser",
    searchTerms: [msg("address bar duckduckgo google bing brave kagi ecosia custom url")],
  },
  {
    id: "pull-request-links-open-in-app",
    title: msg("Open pull requests in T3 Code"),
    modal: "user",
    section: "diffs",
    searchTerms: [
      `pr commit links ${SOURCE_CONTROL_HOST_LABELS} browser external click default pull request view panel`,
    ],
  },
  {
    id: "browser-auto-show-floating-preview",
    title: msg("Auto-show floating preview"),
    modal: "platform",
    section: "hub-defaults",
    subsection: "browser",
    searchTerms: [msg("agent opens browser device simulator pop into view hide")],
  },
  {
    id: "automatic-pull",
    title: msg("Automatically pull"),
    modal: "platform",
    section: "hub-machine",
    subsection: "source-control",
    scope: "project-defaults",
    searchTerms: [msg("auto pull default branch current checkout fast forward upstream")],
  },
  {
    id: "remove-agent-credits-on-merge",
    title: msg("Remove agent credits when merging"),
    modal: "platform",
    section: "hub-machine",
    subsection: "source-control",
    scope: "project-defaults",
    searchTerms: [
      `pull request ${SOURCE_CONTROL_HOST_LABELS} squash co-authored-by attribution claude codex generated`,
    ],
  },
  {
    id: "pull-request-merge-method",
    title: msg("Default merge method"),
    modal: "platform",
    section: "hub-machine",
    subsection: "source-control",
    scope: "project-defaults",
    searchTerms: [msg("pull request merge squash rebase last selected")],
  },
  {
    id: "issue-trackers",
    title: msg("Issue trackers"),
    modal: "platform",
    section: "hub-machine",
    subsection: "source-control",
    scope: "environment-defaults",
    searchTerms: [msg("linear jira issues tracker team api key connect bind project")],
  },
  {
    id: "source-control",
    title: msg("Source control"),
    modal: "platform",
    section: "hub-machine",
    subsection: "source-control",
    scope: "environment-defaults",
    searchTerms: [
      msg("Version Control"),
      msg("Server environment"),
      `version control git ${SOURCE_CONTROL_HOST_TERMS} hosting integrations credentials scan server environment`,
    ],
  },
  {
    id: "git-fetch-interval",
    title: msg("Git fetch interval"),
    modal: "platform",
    section: "hub-machine",
    subsection: "maintenance",
    targetId: "background-activity",
    searchTerms: [
      msg("automatic remote branch refresh background credentials security keys seconds off"),
    ],
    environmentOnly: true,
    scope: "environment-defaults",
  },
  {
    id: "worktree-branch-naming",
    title: msg("Worktree branch naming"),
    modal: "platform",
    section: "hub-defaults",
    subsection: "worktrees",
    searchTerms: [
      msg("Branches"),
      msg("static semantic prefix custom prompt instructions feat fix refactor chore"),
    ],
    environmentOnly: true,
    scope: "project-defaults",
  },
  ...sourceControlHostSearchItems(sourceControlClients.definitions),
  {
    id: "source-control-writing-style",
    title: msg("Commit and pull request writing"),
    modal: "platform",
    section: "hub-machine",
    subsection: "source-control",
    searchTerms: [
      msg("Commits & pull requests"),
      msg(
        "repository conventions conventional commits custom instructions commit messages change pr pull request merge request titles descriptions body style prompt write my own",
      ),
    ],
    environmentOnly: true,
    scope: "project-defaults",
  },
  {
    id: "follow-change-request-templates",
    title: msg("Follow pull request templates"),
    modal: "platform",
    section: "hub-machine",
    subsection: "source-control",
    searchTerms: [
      msg("Commits & pull requests"),
      msg("repository pr pull request merge request change request description structure"),
    ],
    environmentOnly: true,
    scope: "project-defaults",
  },
  {
    id: "source-control-writer-model",
    title: msg("Source control writer model"),
    modal: "platform",
    section: "hub-machine",
    subsection: "source-control",
    searchTerms: [
      msg("Commits & pull requests"),
      msg("override generated commit change request pr titles descriptions branch bookmark"),
    ],
    environmentOnly: true,
    scope: "project-defaults",
  },
  {
    id: "review-guides",
    title: msg("Review guides (beta)"),
    modal: "platform",
    section: "hub-machine",
    subsection: "source-control",
    searchTerms: [
      msg("Commits & pull requests"),
      msg("pull request pr guided review guide tour beta experimental"),
    ],
    environmentOnly: true,
  },
  {
    id: "review-guide-model",
    title: msg("Review guide model"),
    modal: "platform",
    section: "hub-machine",
    subsection: "source-control",
    // Hidden until review guides are on, so a search lands on the switch that shows it.
    targetId: "review-guides",
    searchTerms: [msg("pull request pr guided review guide brief maintainer")],
    environmentOnly: true,
    scope: "project-defaults",
  },
  {
    id: "review-guide-instructions",
    title: msg("Review guide instructions"),
    modal: "platform",
    section: "hub-machine",
    subsection: "source-control",
    targetId: "review-guides",
    searchTerms: [msg("pull request pr guided review guide preferences taste prompt custom")],
    environmentOnly: true,
    scope: "project-defaults",
  },
  {
    id: "project-actions",
    title: msg("Actions"),
    modal: "project",
    section: "actions",
    scope: "project-defaults",
    searchTerms: [msg("commands scripts setup run dev server checkout worktree t3.json import")],
  },
  {
    id: "project-repositories",
    title: msg("Repositories"),
    modal: "project",
    section: "machine",
    searchTerms: [msg("tracked folders multi repo workspace code-workspace rescan add folder")],
  },
  {
    id: "environment-icon",
    title: msg("Environment icon"),
    modal: "platform",
    section: "hub-machine",
    subsection: "maintenance",
    targetId: "connections-environment",
    searchTerms: [msg("machine glyph sidebar mac mini studio laptop desktop server cloud vm")],
  },
  {
    id: "local-environment",
    title: msg("Local environment"),
    modal: "user",
    section: "machines",
    searchTerms: [msg("turn off on disable enable local server agents remote only restart")],
    desktopOnly: true,
  },
  {
    id: "joined-environment",
    title: "Use this computer as an Environment",
    modal: "user",
    section: "machines",
    searchTerms: ["join hub machine laptop pc run threads here leave t3 join background"],
    desktopOnly: true,
  },
  {
    id: "network-access",
    title: msg("Network access"),
    modal: "user",
    section: "machines",
    subsection: "network",
    searchTerms: [msg("expose backend remote pairing local machine interfaces host restart")],
    localBackendManagementOnly: true,
  },
  {
    id: "tailscale-https",
    title: msg("Tailscale HTTPS"),
    modal: "user",
    section: "machines",
    subsection: "network",
    searchTerms: [msg("serve magicdns endpoint remote secure network")],
    desktopOnly: true,
    localBackendManagementOnly: true,
  },
  {
    id: "wsl-backend",
    title: msg("WSL backend"),
    modal: "user",
    section: "machines",
    subsection: "network",
    searchTerms: [
      msg(
        "windows subsystem linux distro second server projects stop windows backend restart wsl only",
      ),
    ],
    desktopOnly: true,
    windowsOnly: true,
    localBackendManagementOnly: true,
    wslAvailableOnly: true,
  },
  {
    id: "preview-tunnel",
    title: msg("Preview tunnel"),
    modal: "platform",
    section: "hub-machine",
    subsection: "network",
    targetId: "network-access-section",
    searchTerms: [
      msg("localhost loopback port forwarding open on this device browser tabs stream security"),
    ],
  },
  {
    id: "connections-environment",
    title: msg("This machine"),
    modal: "platform",
    section: "hub-machine",
    subsection: "maintenance",
    searchTerms: [
      msg(
        "connections server backend local remote access administrative permissions scope pairing links qr code authorized clients sessions revoke endpoint",
      ),
    ],
  },
  {
    id: "account",
    title: "Your account",
    modal: "user",
    section: "account",
    searchTerms: [
      "sign in methods passkey password authenticator app totp two factor login sign out",
    ],
  },
  {
    id: "authorized-clients",
    title: "Your sessions",
    modal: "user",
    section: "sessions",
    searchTerms: [
      "authorized clients pairing links qr code revoke devices sign out other sessions permissions scopes",
    ],
  },
  {
    id: "remote-environments",
    title: "Hub of this app",
    modal: "user",
    section: "account",
    searchTerms: ["add pair backend host code ssh config agent tunnel saved tailscale"],
    desktopOnly: true,
  },
  {
    id: "pull-request-routing",
    title: msg("Pull request sharing"),
    modal: "user",
    section: "machines",
    searchTerms: [
      `pull request routing trusted environments shared credentials permissions read actions source control ${SOURCE_CONTROL_HOST_LABELS}`,
    ],
  },
  {
    id: "secret-providers",
    title: msg("Secret providers"),
    modal: "platform",
    section: "secret-providers",
    searchTerms: [msg("1password vault credentials api key")],
    secretProvidersOnly: true,
  },
  {
    id: "secret-providers-add",
    title: msg("Add secret provider"),
    modal: "platform",
    section: "secret-providers",
    targetId: "secret-providers",
    searchTerms: [msg("new 1password vault op cli account")],
    secretProvidersOnly: true,
  },
  {
    id: "ai-gateway",
    title: "AI gateway",
    modal: "platform",
    section: "ai-gateway",
    searchTerms: ["cliproxyapi cli proxy api update roll back version subscriptions"],
  },
  {
    id: "ai-accounts",
    title: "AI accounts",
    modal: "user",
    section: "ai-accounts",
    searchTerms: ["api key anthropic openai gemini vertex xai openrouter deepseek allow priority"],
  },
  {
    id: "archive",
    title: msg("Archived threads"),
    modal: "space",
    section: "archive",
    searchTerms: [msg("restore reopen deleted history projects")],
  },
  {
    id: "scheduled-tasks",
    title: msg("Scheduled tasks"),
    modal: "space",
    section: "scheduled-tasks",
    searchTerms: ["automations recurring cron webhook schedule task run"],
  },
] as const satisfies ReadonlyArray<SettingsSearchItem>;

export type SettingsSearchItemId = (typeof SETTINGS_SEARCH_ITEMS)[number]["id"];

const SEARCH_ITEMS_BY_ID = new Map(SETTINGS_SEARCH_ITEMS.map((item) => [item.id, item] as const));

// Pages of the old nav whose rows moved elsewhere; a link to one follows its anchor.
const SPLIT_LEGACY_PATHS: ReadonlySet<string> = new Set([
  "/settings/source-control",
  "/settings/connections",
  "/settings/access",
]);

/** The URL path of the page or modal section a setting lives on. */
export function settingsItemPath(item: SettingsSearchLocation): string {
  // A Project's own settings need its key; without one the old page finds the Project of the context.
  if (item.modal === "project") return "/settings/projects";
  // A Space's own settings need its id; without one they are the current Space's.
  if (item.modal === "space") return `/settings/space/${CURRENT_SPACE_SEGMENT}/${item.section}`;
  if (item.modal === "platform") {
    if (item.section === "hub-machine" && item.subsection === "diagnostics") {
      return "/settings/platform/hub-machine/maintenance/diagnostics";
    }
    return `/settings/platform/${item.section}${item.subsection === undefined ? "" : `/${item.subsection}`}`;
  }
  return `/settings/${item.modal}/${item.section}`;
}

export type SettingsDestination =
  | { readonly to: "/settings/user/$section"; readonly params: { readonly section: string } }
  | { readonly to: "/settings/platform/$section"; readonly params: { readonly section: string } }
  | {
      readonly to: "/settings/platform/hub-machine/$machineSection";
      readonly params: { readonly machineSection: string };
    }
  | { readonly to: "/settings/platform/hub-machine/maintenance/diagnostics" }
  | {
      readonly to: "/settings/user/machines/$environmentId/$machineSection";
      readonly params: { readonly environmentId: string; readonly machineSection: string };
    }
  | {
      readonly to: "/settings/platform/hub-defaults/$subsection";
      readonly params: { readonly subsection: string };
    }
  | {
      readonly to: "/settings/space/$spaceId/$section";
      readonly params: { readonly spaceId: string; readonly section: string };
    }
  | {
      readonly to: "/settings/project/$projectKey/$section";
      readonly params: { readonly projectKey: string; readonly section: string };
    };

/**
 * The router destination of the page or modal section a setting lives on. A Project's setting
 * goes to the Project of the context and a Space's to the current Space; with none, it has no
 * destination.
 */
export function settingsItemDestination(
  item: SettingsSearchLocation,
  {
    projectKey,
    spaceId,
    primaryEnvironmentId,
  }: {
    readonly projectKey?: string | undefined;
    readonly spaceId?: string | undefined;
    /** This computer's backend on the desktop, whose machine page the Network rows live on. */
    readonly primaryEnvironmentId?: string | null | undefined;
  } = {},
): SettingsDestination | null {
  if (item.modal === "user") {
    if (item.section === "machines" && item.subsection !== undefined) {
      if (primaryEnvironmentId === undefined || primaryEnvironmentId === null) return null;
      return {
        to: "/settings/user/machines/$environmentId/$machineSection",
        params: { environmentId: primaryEnvironmentId, machineSection: item.subsection },
      };
    }
    return { to: "/settings/user/$section", params: { section: item.section } };
  }
  if (item.modal === "platform") {
    if (item.subsection === undefined) {
      return { to: "/settings/platform/$section", params: { section: item.section } };
    }
    if (item.section === "hub-machine") {
      return item.subsection === "diagnostics"
        ? { to: "/settings/platform/hub-machine/maintenance/diagnostics" }
        : {
            to: "/settings/platform/hub-machine/$machineSection",
            params: { machineSection: item.subsection },
          };
    }
    return {
      to: "/settings/platform/hub-defaults/$subsection",
      params: { subsection: item.subsection },
    };
  }
  if (item.modal === "space") {
    if (spaceId === undefined) return null;
    return { to: "/settings/space/$spaceId/$section", params: { spaceId, section: item.section } };
  }
  if (projectKey === undefined) return null;
  return {
    to: "/settings/project/$projectKey/$section",
    params: { projectKey, section: item.section },
  };
}

/** The label of the page or modal section a setting lives on. */
export function settingsItemSectionLabel(item: SettingsSearchLocation): string {
  return findSettingsSection(item.modal, item.section)?.label ?? item.section;
}

/** «User · Appearance»: the modal and the section a setting lives in. */
export function settingsItemBreadcrumb(item: SettingsSearchLocation): string {
  return `${SETTINGS_MODAL_LABELS[item.modal]} · ${settingsItemSectionLabel(item)}`;
}

/** The section of the Project modal an old `/settings/projects` anchor lives in. */
export function projectSectionForAnchor(hash: string): ProjectSectionId {
  const items: readonly SettingsSearchItem[] = SETTINGS_SEARCH_ITEMS;
  const anchored = items.find((item) => item.id === hash || item.targetId === hash);
  return anchored?.modal === "project" ? (anchored.section as ProjectSectionId) : "general";
}

const NO_SPACES: ReadonlySet<string> = new Set();

/** Where an old settings link now lives. Its anchor finds the page its row moved to. */
export function resolveOldSettingsUrl(
  pathname: string,
  hash: string,
  /** The Spaces the directory lists, to tell an Organization's anchor from the User's. */
  knownSpaceIds: ReadonlySet<string> = NO_SPACES,
): string | null {
  const ownerBlock = oldOwnerAnchorUrl(pathname, hash.replace(/^#/, ""), knownSpaceIds);
  if (ownerBlock !== null) return ownerBlock;
  const moved = OLD_SETTINGS_PATHS[pathname];
  if (moved === undefined && !SPLIT_LEGACY_PATHS.has(pathname)) return null;
  const items: readonly SettingsSearchItem[] = SETTINGS_SEARCH_ITEMS;
  const anchored = hash
    ? (items.find((item) => item.id === hash) ?? items.find((item) => item.targetId === hash))
    : undefined;
  const to =
    (anchored ? settingsItemPath(anchored) : undefined) ??
    // An anchor can be any text, so names of Object.prototype are not entries.
    (Object.hasOwn(MOVED_SECTION_ANCHORS, hash) ? MOVED_SECTION_ANCHORS[hash] : undefined) ??
    moved ??
    null;
  return to === pathname ? null : to;
}

export function getSettingsSearchTargetScope(targetId: string) {
  const items: readonly SettingsSearchItem[] = SETTINGS_SEARCH_ITEMS;
  const item =
    items.find((candidate) => candidate.id === targetId) ??
    items.find((candidate) => candidate.targetId === targetId);
  return item
    ? {
        title: item.title,
        scope: item.scope ?? null,
        ...(item.requiresThreadAutoSettlement ? { requiresThreadAutoSettlement: true } : {}),
      }
    : null;
}

interface AutoSettlementSearchEnvironment {
  readonly environmentId: EnvironmentId;
  readonly connection: { readonly phase: EnvironmentConnectionPhase };
  readonly serverConfig: object | null;
}

export function getThreadAutoSettlementSearchAvailability(
  environments: readonly AutoSettlementSearchEnvironment[],
  scope?: Pick<ResolvedSettingsScope, "kind" | "environmentIds">,
) {
  const connected = environments.filter(
    (environment) =>
      environment.connection.phase === "connected" && environment.serverConfig !== null,
  );
  const eligibleEnvironmentIds = connected.map((environment) => environment.environmentId);
  const selected = connected.filter((environment) =>
    scope?.environmentIds.includes(environment.environmentId),
  );
  return {
    eligibleEnvironmentIds,
    isTargetAvailable:
      scope !== undefined &&
      scope.kind !== "unavailable" &&
      selected.length > 0 &&
      selected.every((environment) => eligibleEnvironmentIds.includes(environment.environmentId)),
  };
}

export function isSettingsSearchScopeAvailable(
  requiredScope: SettingsSearchScope | null,
  scopeKind: ResolvedSettingsScope["kind"],
): boolean {
  switch (requiredScope) {
    case null:
    case "connections":
      return true;
    case "environment":
    case "checkout":
      return requiredScope === scopeKind;
    case "project":
      return scopeKind === "project" || scopeKind === "checkout";
    case "environment-defaults":
      return scopeKind === "environment" || scopeKind === "all";
    case "project-defaults":
      return (
        scopeKind === "environment" ||
        scopeKind === "all" ||
        scopeKind === "project" ||
        scopeKind === "checkout"
      );
  }
}

/** A setting's anchor and English title; a row that shows the title uses `useSearchableSetting`. */
export function searchableSetting(id: SettingsSearchItemId): {
  readonly id: string;
  readonly title: string;
} {
  const { id: anchorId, title } = SEARCH_ITEMS_BY_ID.get(id)!;
  return { id: anchorId, title: mSource(title) };
}

/** `searchableSetting` with its title in the active language, for spreading onto a row. */
export function useSearchableSetting() {
  const m = useMessages();
  return (id: SettingsSearchItemId) => {
    const { id: anchorId, title } = SEARCH_ITEMS_BY_ID.get(id)!;
    return { id: anchorId, title: m(title) };
  };
}

export function filterAvailableSettingsSearchItems(
  availability: SettingsSearchAvailability,
): ReadonlyArray<SettingsSearchItem> {
  const items: ReadonlyArray<SettingsSearchItem> = SETTINGS_SEARCH_ITEMS;
  return items.filter(
    (item) =>
      (!item.environmentOnly || availability.hasEnvironment) &&
      (!item.providerSettingsOnly || availability.hasProviderSettingsEnvironment) &&
      (!item.localBackendManagementOnly || availability.canManageLocalBackend) &&
      (!item.localEnvironmentOnly || !availability.localEnvironmentDisabled) &&
      (!item.primaryEnvironmentOnly || availability.hasPrimaryEnvironment === true) &&
      (!item.wslAvailableOnly || availability.isWslSettingsRowVisible) &&
      (!item.requiresThreadAutoSettlement || availability.hasThreadAutoSettlement) &&
      (!item.fastWorktreeCheckoutOnly ||
        availability.hasFastWorktreeCheckoutEnvironment === true) &&
      (!item.textGeneratorsOnly || availability.hasTextGeneratorsEnvironment === true) &&
      (!item.secretProvidersOnly || availability.hasSecretProvidersEnvironment === true) &&
      (!item.mcpGatewayOnly || availability.hasMcpGatewayEnvironment === true),
  );
}

/** The settings that exist on this platform and app channel. */
export function settingsForThisPlatform(
  items: ReadonlyArray<SettingsSearchItem>,
): ReadonlyArray<SettingsSearchItem> {
  const platform = typeof navigator === "undefined" ? "" : navigator.platform;
  return items.filter(
    (item) =>
      (isElectron || item.desktopOnly !== true) &&
      (!item.macOnly || isMacPlatform(platform)) &&
      (!item.windowsOnly || isWindowsPlatform(platform)),
  );
}

function titleMatchRank(title: string, query: string, queryTokens: ReadonlyArray<string>): number {
  if (title === query) return 5;
  if (title.startsWith(query)) return 4;
  if (title.includes(query)) return 3;
  return queryTokens.every((token) => title.includes(token)) ? 2 : 0;
}

export function searchSettings(
  query: string,
  items: ReadonlyArray<SettingsSearchItem> = SETTINGS_SEARCH_ITEMS,
  translate: (message: string | Msg) => string = mSource,
): ReadonlyArray<SettingsSearchItem> {
  const normalizedQuery = normalizeSearchText(query);
  if (normalizedQuery.length === 0) return [];
  const queryTokens = normalizedQuery.split(" ");

  return settingsForThisPlatform(items)
    .flatMap((item, index) => {
      const title = normalizeSearchText(mSource(item.title));
      // The title as displayed, so search also works in the active language.
      const displayedTitle = normalizeSearchText(translate(item.title));
      const fields = [
        title,
        normalizeSearchText(settingsItemSectionLabel(item)),
        displayedTitle,
        ...(item.searchTerms ?? []).map((term) => normalizeSearchText(mSource(term))),
        ...(item.searchTerms ?? []).map((term) => normalizeSearchText(translate(term))),
      ];
      if (!queryTokens.every((token) => fields.some((field) => field.includes(token)))) return [];

      const rank = Math.max(
        titleMatchRank(title, normalizedQuery, queryTokens),
        titleMatchRank(displayedTitle, normalizedQuery, queryTokens),
        fields.some((field) => field.includes(normalizedQuery)) ? 1 : 0,
      );
      return [{ item, index, rank }];
    })
    .toSorted(
      (left, right) =>
        Number(left.item.secondary ?? false) - Number(right.item.secondary ?? false) ||
        right.rank - left.rank ||
        left.index - right.index,
    )
    .map(({ item }) => item);
}

// These rows only exist with separate fonts on, so a search jump to one turns them on.
const ADVANCED_TYPOGRAPHY_TARGET_IDS: ReadonlySet<string> = new Set([
  "prompt-font",
  "terminal-font",
]);

export function isAdvancedTypographyTarget(targetId: string): boolean {
  return ADVANCED_TYPOGRAPHY_TARGET_IDS.has(targetId);
}

/**
 * Opens the persisted section a search result lives in before jumping to it, so
 * its row is mounted to scroll to. The terminal reads the same flag, so it must
 * stay on after the jump.
 */
export function revealSettingsSearchTarget(targetId: string): void {
  if (isAdvancedTypographyTarget(targetId)) {
    writeLocalStorageValue(TYPOGRAPHY_ADVANCED_STORAGE_KEY, true, false, Schema.Boolean);
  }
}
