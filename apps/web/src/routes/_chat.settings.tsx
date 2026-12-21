import { workspaceAreaProps } from "../lib/workspaceFocus";
import {
  Outlet,
  createFileRoute,
  redirect,
  useLocation,
  useParams,
  useRouter,
} from "@tanstack/react-router";
import { useState } from "react";
import { T, useGT } from "gt-react";
import { RotateCcwIcon } from "lucide-react";
import { Button } from "../components/ui/button";
import { useSettingsRestore } from "../components/settings/SettingsPanels";

import { AppRouteModal, AppRouteModalClose } from "../components/AppRouteModal";
import { SettingsBreadcrumb } from "../components/settings/SettingsBreadcrumb";
import { SettingsSidebarNav } from "../components/settings/SettingsSidebarNav";
import {
  SettingsScopeProvider,
  useSettingsScope,
} from "../components/settings/SettingsScopeContext";
import { useCurrentSpace } from "../state/currentSpace";
import { usePrimaryEnvironmentId } from "../state/environments";
import { useRenderedSettingsPathname } from "../components/settings/useRenderedSettingsPathname";
import {
  retainSettingsScope,
  validateSettingsRouteSearch,
} from "../components/settings/settingsScopeNavigation";
import {
  projectSectionForAnchor,
  resolveOldSettingsUrl,
} from "../components/settings/settingsSearch";
import {
  SETTINGS_MODAL_LABELS,
  oldProjectSettingsUrl,
  settingsModalForPathname,
} from "../components/settings/settingsModals";

function RestoreDeviceDefaultsButton({ onRestored }: { onRestored: () => void }) {
  const { changedSettingLabels, restoreDefaults } = useSettingsRestore(onRestored);
  return (
    <Button
      size="xs"
      variant="ghost"
      disabled={changedSettingLabels.length === 0}
      onClick={() => void restoreDefaults()}
    >
      <RotateCcwIcon className="size-3.5" />
      <span className="max-sm:sr-only">
        <T>Restore device defaults</T>
      </span>
    </Button>
  );
}

function SettingsContentLayout() {
  const gt = useGT();
  const contentArea = workspaceAreaProps("settings", 1, gt("Settings content"));
  const navPathname = useLocation({ select: (location) => location.pathname });
  const pathname = useRenderedSettingsPathname();
  const { search } = useSettingsScope();
  const contentScopeKey = JSON.stringify(search);
  const [restoreSignal, setRestoreSignal] = useState(0);
  const modal = settingsModalForPathname(navPathname);

  return (
    <AppRouteModal
      label={
        modal === null
          ? gt("Settings")
          : gt("{modal} settings", { modal: SETTINGS_MODAL_LABELS[modal] })
      }
    >
      <div className="relative flex min-h-0 flex-1">
        <SettingsSidebarNav pathname={navPathname} />
        <div {...contentArea} className="flex min-h-0 min-w-0 flex-1 flex-col">
          <header className="flex h-12 shrink-0 items-center gap-3 border-b ps-5 pe-2">
            <SettingsBreadcrumb pathname={pathname} />
            <div className="ms-auto flex shrink-0 items-center gap-1">
              {pathname === "/settings/user/general" ? (
                <RestoreDeviceDefaultsButton
                  onRestored={() => setRestoreSignal((value) => value + 1)}
                />
              ) : null}
              <AppRouteModalClose />
            </div>
          </header>
          <div key={`${contentScopeKey}:${restoreSignal}`} className="min-h-0 flex flex-1 flex-col">
            <Outlet />
          </div>
        </div>
      </div>
    </AppRouteModal>
  );
}

function SettingsRouteLayout() {
  const rawSearch = Route.useSearch();
  const navigate = Route.useNavigate();
  const router = useRouter();
  const pathname = useRenderedSettingsPathname();
  // A Project's modal fixes its Project in the path, so the scope never leaves it; a Space's and
  // Platform's have no scope to choose: it is the Space, or the whole Hub.
  const { projectKey, environmentId } = useParams({ strict: false });
  const primaryEnvironmentId = usePrimaryEnvironmentId();
  // A machine page fixes its machine in the path, or is the Hub's, so it has no machine selector.
  const machineEnvironmentId =
    environmentId ??
    (pathname.startsWith("/settings/platform/hub-machine") ? primaryEnvironmentId : null);
  const search =
    machineEnvironmentId !== null
      ? { machine: machineEnvironmentId }
      : settingsModalForPathname(pathname) === "space" ||
          settingsModalForPathname(pathname) === "platform"
        ? {}
        : projectKey === undefined
          ? rawSearch
          : { ...rawSearch, project: projectKey };
  return (
    <SettingsScopeProvider
      search={search}
      singleEnvironment={
        machineEnvironmentId !== null || pathname === "/settings/platform/secret-providers"
      }
      onChange={(next) => {
        // Send every axis so retain middleware recognizes "all" as an explicit target.
        void navigate({
          // Read at call time: subscribing would hand every scope consumer a new context value on
          // each click. A pending navigation's target wins over the page still on screen.
          to: router.state.location.pathname,
          search: () => ({
            ...(projectKey === undefined ? { project: next.project } : {}),
            machine: next.machine,
            checkout: next.checkout,
          }),
          hash: "",
          resetScroll: false,
        });
      }}
    >
      <SettingsContentLayout />
    </SettingsScopeProvider>
  );
}

export const Route = createFileRoute("/_chat/settings")({
  validateSearch: validateSettingsRouteSearch,
  search: { middlewares: [retainSettingsScope] },
  beforeLoad: async ({ location, search }) => {
    const hash = location.hash.replace(/^#/, "");
    const project = oldProjectSettingsUrl(location.pathname, search, projectSectionForAnchor(hash));
    if (project) throw redirect({ href: `${project}${hash ? `#${hash}` : ""}`, replace: true });
    const moved = resolveOldSettingsUrl(
      location.pathname,
      location.hash,
      new Set(useCurrentSpace.getState().view?.spaces.map((space) => space.id)),
    );
    if (moved) {
      throw redirect({
        href: `${moved}${location.searchStr}${hash ? `#${hash}` : ""}`,
        replace: true,
      });
    }
  },
  component: SettingsRouteLayout,
});
