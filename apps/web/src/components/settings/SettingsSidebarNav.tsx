import { useEffect, useRef, useState, type ComponentType, type KeyboardEvent } from "react";
import { SearchIcon, XIcon } from "lucide-react";
import { resolveEventKeys } from "@t3tools/shared/keybindings";
import { useLocation, useNavigate, useParams } from "@tanstack/react-router";
import { T, useGT, useMessages } from "gt-react";

import { cn } from "../../lib/utils";
import { Button } from "../ui/button";
import { Kbd } from "../ui/kbd";
import {
  SidebarContent,
  SidebarGroup,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarInput,
} from "../ui/sidebar";
import { scrollToSettingsTarget } from "./settingsLayout";
import {
  searchSettings,
  revealSettingsSearchTarget,
  settingsItemDestination,
  settingsItemPath,
  type SettingsDestination,
  settingsItemSectionLabel,
  type SettingsSearchItem,
} from "./settingsSearch";
import {
  SETTINGS_MODAL_SECTIONS,
  preloadSettingsModal,
  preloadSettingsSection,
  settingsModalForPathname,
  visibleSettingsSections,
  type SettingsModalId,
} from "./settingsModals";
import { useSettingsVisibility } from "./useSettingsVisibility";
import { useAvailableSettingsSearchItems } from "./useAvailableSettingsSearchItems";
import { handleSettingsSectionKeyDown } from "./settingsSectionNavigation";
import { workspaceAreaProps } from "../../lib/workspaceFocus";
import { usePrimaryEnvironmentId } from "../../state/environments";

interface SettingsNavEntry {
  /** The path that makes it the open section. */
  readonly key: string;
  readonly label: string;
  readonly icon: ComponentType<{ className?: string }>;
  readonly target: SettingsDestination;
  /** Moving to another modal adds a history entry; moving between sections replaces it. */
  readonly replace: boolean;
}

interface SettingsNavGroup {
  readonly heading: string | null;
  readonly entries: ReadonlyArray<SettingsNavEntry>;
}

const userSectionTarget = (section: string): SettingsDestination => ({
  to: "/settings/user/$section",
  params: { section },
});

function modalNavGroups(
  modal: SettingsModalId,
  visibility: ReturnType<typeof useSettingsVisibility>,
  objectKey: { readonly projectKey: string | undefined; readonly spaceId: string | undefined },
): ReadonlyArray<SettingsNavGroup> {
  const { projectKey, spaceId } = objectKey;
  // A Project's or a Space's sections are its own: without one in the URL there is nothing to open.
  if (modal === "project" && projectKey === undefined) return [];
  if (modal === "space" && spaceId === undefined) return [];
  const groups: SettingsNavEntry[][] = [];
  let previousGroup: number | null = null;
  for (const section of visibleSettingsSections(modal, visibility)) {
    if (section.group !== previousGroup) groups.push([]);
    previousGroup = section.group;
    groups.at(-1)?.push({
      key: `${modal}/${section.id}`,
      label: section.label,
      icon: section.icon,
      target:
        modal === "user"
          ? userSectionTarget(section.id)
          : modal === "platform"
            ? { to: "/settings/platform/$section", params: { section: section.id } }
            : modal === "space"
              ? {
                  to: "/settings/space/$spaceId/$section",
                  params: { spaceId: spaceId ?? "", section: section.id },
                }
              : {
                  to: "/settings/project/$projectKey/$section",
                  params: { projectKey: projectKey ?? "", section: section.id },
                },
      replace: true,
    });
  }
  return groups.map((entries) => ({ heading: null, entries }));
}

const MODAL_SECTION_ICONS: Readonly<
  Record<SettingsModalId, Readonly<Record<string, ComponentType<{ className?: string }>>>>
> = {
  platform: Object.fromEntries(
    SETTINGS_MODAL_SECTIONS.platform.map((section) => [section.id, section.icon]),
  ),
  user: Object.fromEntries(
    SETTINGS_MODAL_SECTIONS.user.map((section) => [section.id, section.icon]),
  ),
  space: Object.fromEntries(
    SETTINGS_MODAL_SECTIONS.space.map((section) => [section.id, section.icon]),
  ),
  project: Object.fromEntries(
    SETTINGS_MODAL_SECTIONS.project.map((section) => [section.id, section.icon]),
  ),
};

// Attached only to the highlighted result, so it runs whenever the highlight lands on a row.
function scrollResultIntoView(row: HTMLElement | null) {
  row?.scrollIntoView({ block: "nearest" });
}

function SettingsSectionIcon({ item }: { item: SettingsSearchItem }) {
  const Icon = MODAL_SECTION_ICONS[item.modal][item.section];
  if (Icon === undefined) return null;
  return <Icon className="size-4 h-5 shrink-0 text-(--sidebar-icon-color)" />;
}

export function SettingsSidebarNav({ pathname }: { pathname: string }) {
  const gt = useGT();
  const m = useMessages();
  const navArea = workspaceAreaProps("settings-nav", 0, gt("Settings sections"));
  const navigate = useNavigate();
  const currentHash = useLocation({ select: (location) => location.hash });
  const modal = settingsModalForPathname(pathname);
  const { projectKey, spaceId } = useParams({ strict: false });
  const primaryEnvironmentId = usePrimaryEnvironmentId();
  // A section's subpages keep it open: its key is the modal and the section segment of the path.
  const activePath =
    modal === null
      ? pathname
      : `${modal}/${pathname.split("/")[modal === "user" || modal === "platform" ? 3 : 4] ?? ""}`;
  const visibility = useSettingsVisibility();
  const navGroups =
    modal === null ? [] : modalNavGroups(modal, visibility, { projectKey, spaceId });
  // The section just clicked is active at once; the route (and `pathname`) follow when the
  // section's code and data are ready. It stops counting as soon as the path changes.
  const [pendingSection, setPendingSection] = useState<{ key: string; from: string } | null>(null);
  const shownPath =
    pendingSection !== null && pendingSection.from === activePath ? pendingSection.key : activePath;
  const searchInputRef = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState("");
  // Below md the nav is an icon rail; searching expands it over the page.
  const [compactSearchOpen, setCompactSearchOpen] = useState(false);
  const [activeResultIndex, setActiveResultIndex] = useState(0);
  // Each modal searches only its own sections.
  const searchableItems = useAvailableSettingsSearchItems().filter(
    (item) => (item.modal ?? null) === modal,
  );
  const results = searchSettings(query, searchableItems, m);
  const isSearching = query.trim().length > 0;
  const hasResults = results.length > 0;
  const maxResultIndex = Math.max(results.length - 1, 0);
  // Persist the clamp so a shrink-then-recover of results keeps the clamped highlight.
  if (activeResultIndex > maxResultIndex) {
    setActiveResultIndex(maxResultIndex);
  }

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- window keydown listener for the find and slash search shortcuts
  useEffect(() => {
    const handleKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.defaultPrevented || event.isComposing) return;
      const eventKeys = resolveEventKeys(event);
      const isFindShortcut =
        eventKeys.has("f") && (event.metaKey || event.ctrlKey) && !event.altKey && !event.shiftKey;
      // Shift is allowed only when the layout types "/" with it (German Shift+7); Shift on
      // the physical Slash key types "?" or "," instead.
      const isSlashShortcut =
        eventKeys.has("/") &&
        (event.key === "/" || !event.shiftKey) &&
        !event.metaKey &&
        !event.ctrlKey &&
        !event.altKey;
      if (!isFindShortcut && !isSlashShortcut) return;

      const target = event.target;
      if (
        target instanceof HTMLElement &&
        ((isSlashShortcut &&
          (target.tagName === "INPUT" ||
            target.tagName === "TEXTAREA" ||
            target.isContentEditable)) ||
          target.closest(
            '[role="dialog"]:not([data-app-modal]), [aria-modal="true"]:not([data-app-modal]), [data-slot$="popup"]:not([data-app-modal]), [data-keybinding-capture]',
          ) !== null)
      ) {
        return;
      }

      event.preventDefault();
      setCompactSearchOpen(true);
      searchInputRef.current?.focus();
      searchInputRef.current?.select();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, []);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- focuses the search input DOM node after the compact search opens
  useEffect(() => {
    if (compactSearchOpen) searchInputRef.current?.focus();
  }, [compactSearchOpen]);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- starts the modal's section downloads in the background when it opens
  useEffect(() => {
    if (modal !== null) preloadSettingsModal(modal);
  }, [modal]);

  const preloadResult = (item: SettingsSearchItem) => {
    preloadSettingsSection(item.modal, item.section);
  };

  const preloadEntry = (entry: SettingsNavEntry) => {
    const [entryModal, section] = entry.key.split("/");
    if (section !== undefined) preloadSettingsSection(entryModal as SettingsModalId, section);
  };

  const handleSectionClick = (entry: SettingsNavEntry) => {
    setPendingSection({ key: entry.key, from: activePath });
    void navigate({
      ...entry.target,
      hash: "",
      replace: entry.replace,
      hashScrollIntoView: false,
    });
  };

  const clearSearch = () => {
    setQuery("");
    setActiveResultIndex(0);
  };
  const handleSearchResultClick = (item: SettingsSearchItem) => {
    clearSearch();
    setCompactSearchOpen(false);
    const targetId = item.targetId ?? item.id;
    revealSettingsSearchTarget(targetId);
    if (pathname === settingsItemPath(item) && currentHash.replace(/^#/, "") === targetId) {
      scrollToSettingsTarget(targetId);
      return;
    }
    const destination = settingsItemDestination(item, {
      projectKey,
      spaceId,
      primaryEnvironmentId,
    });
    if (destination === null) return;
    void navigate({
      ...destination,
      hash: targetId,
      replace: true,
      hashScrollIntoView: false,
      state: { settingsTargetHighlight: true },
    });
  };

  const handleSearchKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.nativeEvent.isComposing || event.keyCode === 229) return;
    if (event.key === "Escape" && (query || event.repeat)) {
      event.preventDefault();
      event.stopPropagation();
      clearSearch();
      return;
    }
    if (results.length === 0) return;
    if (event.key === "ArrowDown") {
      event.preventDefault();
      const next = (activeResultIndex + 1) % results.length;
      setActiveResultIndex(next);
      const result = results[next];
      if (result) preloadResult(result);
      return;
    }
    if (event.key === "ArrowUp") {
      event.preventDefault();
      const next = (activeResultIndex - 1 + results.length) % results.length;
      setActiveResultIndex(next);
      const result = results[next];
      if (result) preloadResult(result);
      return;
    }
    if (event.key === "Enter") {
      event.preventDefault();
      const result = results[activeResultIndex];
      if (result) handleSearchResultClick(result);
    }
  };

  return (
    <nav
      {...navArea}
      role="navigation"
      className={cn(
        "flex w-60 shrink-0 flex-col border-e bg-sidebar text-sidebar-foreground max-md:w-14",
        compactSearchOpen &&
          "max-md:absolute max-md:inset-y-0 max-md:start-0 max-md:z-10 max-md:w-full",
      )}
    >
      <SidebarContent className="overflow-x-hidden">
        <SidebarGroup>
          <div className="flex flex-col gap-2">
            <div
              className={cn(
                "flex h-8 items-center gap-2 rounded-md px-2 py-1.5 text-sm font-medium text-sidebar-muted-foreground hover:bg-sidebar-row-hover hover:text-sidebar-foreground",
                !compactSearchOpen && "max-md:hidden",
              )}
            >
              <SearchIcon className="size-4 shrink-0 text-sidebar-muted-foreground/80" />
              {/* Native search inputs clear on Escape even during IME composition. */}
              <SidebarInput
                ref={searchInputRef}
                nativeInput
                type="text"
                value={query}
                onChange={(event) => {
                  setQuery(event.currentTarget.value);
                  setActiveResultIndex(0);
                }}
                onKeyDown={handleSearchKeyDown}
                onFocus={() => setCompactSearchOpen(true)}
                onBlur={() => {
                  if (!isSearching) setCompactSearchOpen(false);
                }}
                placeholder={gt("Search")}
                aria-label={gt("Search settings")}
                role="combobox"
                aria-autocomplete="list"
                aria-expanded={isSearching && hasResults}
                aria-controls={isSearching && hasResults ? "settings-search-results" : undefined}
                aria-activedescendant={
                  isSearching && results[activeResultIndex]
                    ? `settings-search-result-${results[activeResultIndex].id}`
                    : undefined
                }
                className="min-w-0 flex-1"
              />
              {isSearching ? (
                <Button
                  type="button"
                  size="icon-micro"
                  variant="ghost-muted"
                  className="shrink-0"
                  aria-label={gt("Clear settings search")}
                  onClick={() => {
                    clearSearch();
                    searchInputRef.current?.focus();
                  }}
                >
                  <XIcon className="size-3" />
                </Button>
              ) : (
                <Kbd>/</Kbd>
              )}
            </div>
            {isSearching && results.length === 0 ? (
              <p
                role="status"
                className="px-2 py-6 text-center text-xs text-sidebar-muted-foreground"
              >
                <T>No settings found</T>
              </p>
            ) : null}
            {isSearching ? (
              <SidebarMenu
                id={hasResults ? "settings-search-results" : undefined}
                role={hasResults ? "listbox" : undefined}
                aria-label={hasResults ? gt("Settings search results") : undefined}
              >
                {results.map((item, index) => (
                  <SidebarMenuItem
                    key={item.id}
                    role="presentation"
                    ref={index === activeResultIndex ? scrollResultIntoView : undefined}
                  >
                    <SidebarMenuButton
                      id={`settings-search-result-${item.id}`}
                      role="option"
                      aria-selected={index === activeResultIndex}
                      tabIndex={-1}
                      size="sm"
                      isActive={index === activeResultIndex}
                      className="h-auto min-h-10 items-start"
                      onMouseMove={() => setActiveResultIndex(index)}
                      onPointerEnter={() => preloadResult(item)}
                      onClick={() => handleSearchResultClick(item)}
                    >
                      <SettingsSectionIcon item={item} />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-medium text-sidebar-foreground">
                          {m(item.title)}
                        </span>
                        <span className="block truncate text-2xs text-sidebar-muted-foreground/75">
                          {settingsItemSectionLabel(item)}
                        </span>
                      </span>
                    </SidebarMenuButton>
                  </SidebarMenuItem>
                ))}
              </SidebarMenu>
            ) : (
              <div className="flex flex-col gap-4">
                {compactSearchOpen ? null : (
                  <SidebarMenu className="md:hidden">
                    <SidebarMenuItem>
                      <SidebarMenuButton
                        aria-label={gt("Search settings")}
                        onClick={() => setCompactSearchOpen(true)}
                      >
                        <SearchIcon />
                      </SidebarMenuButton>
                    </SidebarMenuItem>
                  </SidebarMenu>
                )}
                <div onKeyDown={handleSettingsSectionKeyDown} className="flex flex-col gap-4">
                  {navGroups.map((group, index) => (
                    <div
                      key={group.heading ?? index}
                      className="flex flex-col gap-1 max-md:border-t max-md:border-sidebar-border max-md:pt-4 max-md:first:border-t-0 max-md:first:pt-0"
                    >
                      {group.heading ? (
                        <h3
                          id={`settings-nav-group-${index}`}
                          className={cn(
                            "px-2 text-xs font-medium text-sidebar-muted-foreground/80",
                            !compactSearchOpen && "max-md:sr-only",
                          )}
                        >
                          {group.heading}
                        </h3>
                      ) : null}
                      {/* The heading stays outside the group it names so NVDA does not read the name twice. */}
                      <div
                        role="group"
                        aria-labelledby={group.heading ? `settings-nav-group-${index}` : undefined}
                      >
                        <SidebarMenu>
                          {group.entries.map((entry) => {
                            const Icon = entry.icon;
                            const isActive =
                              shownPath === entry.key || shownPath.startsWith(`${entry.key}/`);
                            return (
                              <SidebarMenuItem key={entry.key}>
                                <SidebarMenuButton
                                  data-settings-section={entry.key}
                                  aria-current={isActive ? "page" : undefined}
                                  isActive={isActive}
                                  onPointerEnter={() => preloadEntry(entry)}
                                  onFocus={() => preloadEntry(entry)}
                                  onClick={() => handleSectionClick(entry)}
                                >
                                  <Icon />
                                  <span
                                    className={cn(
                                      "truncate",
                                      !compactSearchOpen && "max-md:sr-only",
                                    )}
                                  >
                                    {entry.label}
                                  </span>
                                </SidebarMenuButton>
                              </SidebarMenuItem>
                            );
                          })}
                        </SidebarMenu>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </SidebarGroup>
      </SidebarContent>
    </nav>
  );
}
