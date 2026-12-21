import { useAtomValue } from "@effect/atom-react";
import { thrownErrorMessage } from "@t3tools/client-runtime/errors";
import type { EnvironmentId } from "@t3tools/contracts";
import { useNavigate } from "@tanstack/react-router";
import { CheckIcon, CopyIcon } from "lucide-react";
import { Atom } from "effect/reactivity";
import { msg, T, useGT, useMessages } from "gt-react";
import { m } from "~/i18n/messages";
import { type ReactNode, useState } from "react";

import { isElectron } from "~/env";
import {
  namedClipboardTarget,
  useCopyToClipboard,
  writeTextToClipboard,
} from "~/hooks/useCopyToClipboard";
import { readLocalApi } from "~/localApi";
import { appAtomRegistry } from "~/rpc/atomRegistry";
import { type EnvironmentPresentation, useEnvironmentHttpBaseUrl } from "~/state/environments";
import { CommandBlock } from "../CommandBlock";
import { useAccessEnvironment } from "../settings/useAccessEnvironment";
import { Button } from "../ui/button";
import { Dialog } from "../ui/dialog";
import { toastManager } from "../ui/toast";
import { WizardFooter, WizardHeader, WizardPanel, WizardPopup, WizardSteps } from "../ui/wizard";
import { MCP_APPS, type McpApp, mcpHandoffAction, OTHER_MCP_APP_STEPS } from "./mcpApps";

const requestAtom = Atom.make<{ readonly environmentId: EnvironmentId | null } | null>(null).pipe(
  Atom.keepAlive,
  Atom.withLabel("mcp:use-in-another-app"),
);

/** Opens the wizard for `environmentId`, or for the one Sharing & access picks when null. */
export function openUseInAnotherApp(environmentId: EnvironmentId | null): void {
  appAtomRegistry.set(requestAtom, { environmentId });
}

const close = () => appAtomRegistry.set(requestAtom, null);

/** Hosted once at the root, so Cmd-K and Settings can open it from anywhere. */
export function UseInAnotherAppDialogHost() {
  const request = useAtomValue(requestAtom);
  return request === null ? null : <UseInAnotherAppDialog requested={request.environmentId} />;
}

function UseInAnotherAppDialog({ requested }: { readonly requested: EnvironmentId | null }) {
  const { environment, label } = useAccessEnvironment(requested);
  const gt = useGT();
  const title = `${gt("Use T3 Code in another app (MCP)")} · ${label ?? "T3 Code"}`;
  return (
    <Dialog open onOpenChange={(open) => (open ? undefined : close())}>
      <WizardPopup>
        {environment !== null ? (
          <Wizard key={environment.environmentId} environment={environment} title={title} />
        ) : (
          <>
            <WizardHeader title={title} />
            <WizardPanel>
              <GateMessage title={gt("Connect to an environment first.")} />
            </WizardPanel>
          </>
        )}
      </WizardPopup>
    </Dialog>
  );
}

// The app signs in on this server's own page, where the user picks the Space and the level.
const STEPS = [
  msg("App", { $context: "wizard step: choose the app" }),
  msg("Connect", { $context: "wizard step: connect the app" }),
] as const;
type Step = 0 | 1;
type Choice = McpApp | "other";

function Wizard({
  environment,
  title,
}: {
  readonly environment: EnvironmentPresentation;
  readonly title: string;
}) {
  const gt = useGT();
  const m = useMessages();
  const httpBaseUrl = useEnvironmentHttpBaseUrl(environment.environmentId);
  const [step, setStep] = useState<Step>(0);
  const [choice, setChoice] = useState<Choice | null>(null);
  const mcpUrl =
    environment.connection.phase === "connected" && httpBaseUrl !== null
      ? new URL("/mcp", httpBaseUrl).href
      : null;
  return (
    <>
      <WizardHeader title={title}>
        {mcpUrl !== null ? (
          <WizardSteps
            steps={STEPS.map((label) => m(label))}
            currentStep={step}
            isStepDisabled={(index) => index > step}
            onStepChange={(index) => setStep(index as Step)}
          />
        ) : null}
      </WizardHeader>
      <WizardPanel>
        {mcpUrl === null ? (
          <GateMessage
            title={gt("Connect to {environment} first.", { environment: environment.label })}
          />
        ) : step === 0 ? (
          <AppStep choice={choice} onChoose={setChoice} />
        ) : choice !== null ? (
          <ConnectStep mcpUrl={mcpUrl} choice={choice} />
        ) : null}
      </WizardPanel>
      {mcpUrl !== null ? (
        <WizardFooter leading={step === 1 ? <ManageAccessButton /> : undefined}>
          {step === 1 ? (
            <Button onClick={close}>
              <T>Done</T>
            </Button>
          ) : (
            <Button disabled={choice === null} onClick={() => setStep(1)}>
              <T>Next</T>
            </Button>
          )}
        </WizardFooter>
      ) : null}
    </>
  );
}

function GateMessage({
  title,
  lines = [],
  children,
}: {
  readonly title: string;
  readonly lines?: readonly string[];
  readonly children?: ReactNode;
}) {
  return (
    <section className="space-y-3">
      <h3 className="text-base font-medium">{title}</h3>
      {lines.length > 0 ? (
        <div className="space-y-1 text-sm text-muted-foreground">
          {lines.map((line) => (
            <p key={line}>{line}</p>
          ))}
        </div>
      ) : null}
      {children}
    </section>
  );
}

function AppStep({
  choice,
  onChoose,
}: {
  readonly choice: Choice | null;
  readonly onChoose: (choice: Choice) => void;
}) {
  return (
    <section className="space-y-3">
      <h3 className="text-sm font-medium">
        <T>Which app?</T>
      </h3>
      <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">
        {MCP_APPS.filter((app) => !app.hidden).map((app) => (
          <button
            key={app.id}
            type="button"
            aria-pressed={choice === app}
            onClick={() => onChoose(app)}
            className="flex min-w-0 flex-col items-center gap-2 rounded-lg border border-transparent px-1 py-3 outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring aria-pressed:border-primary aria-pressed:bg-primary/8"
          >
            <img
              src={app.logo}
              alt=""
              className="size-10 rounded-lg ring-1 ring-black/10 dark:ring-white/12"
            />
            <span className="max-w-full truncate whitespace-nowrap text-xs font-medium">
              {app.name}
            </span>
          </button>
        ))}
      </div>
      <button
        type="button"
        aria-pressed={choice === "other"}
        onClick={() => onChoose("other")}
        className="w-full rounded-lg border border-border px-3 py-2.5 text-sm font-medium outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring aria-pressed:border-primary aria-pressed:bg-primary/8"
      >
        <T>Something else…</T>
      </button>
    </section>
  );
}

function ConnectStep({ mcpUrl, choice }: { readonly mcpUrl: string; readonly choice: Choice }) {
  const [anotherWay, setAnotherWay] = useState(choice === "other");
  const gt = useGT();
  const m = useMessages();
  const app = choice === "other" ? null : choice;
  const approve = (
    <p className="text-sm text-muted-foreground">
      {app === null
        ? gt("When the app opens the sign-in page, sign in, choose what it may do and approve.")
        : gt("When {app} opens the sign-in page, sign in, choose what it may do and approve.", {
            app: app.name,
          })}
    </p>
  );
  if (anotherWay || app === null) {
    const message = app?.handoff.kind === "copy-message" ? app.handoff.message(mcpUrl) : null;
    return (
      <section className="space-y-4">
        <CopyRow label={gt("URL")} value={mcpUrl} />
        {message ? (
          <CopyRow label={gt("Message", { $context: "message to send" })} value={message} />
        ) : null}
        <ol className="list-decimal space-y-1 ps-5 text-sm">
          {(app?.steps ?? OTHER_MCP_APP_STEPS).map((step) => (
            <li key={step}>{m(step)}</li>
          ))}
        </ol>
        {app === null ? (
          <p className="text-xs text-muted-foreground">
            <T>Apps that require their own client ID cannot connect.</T>
          </p>
        ) : app.docs ? (
          <TextButton onClick={() => openLink(app.docs ?? "")}>
            {gt("{app} help", { app: app.name })}
          </TextButton>
        ) : null}
        {approve}
        {app === null ? null : (
          <TextButton onClick={() => setAnotherWay(false)}>
            {app.handoff.kind === "commands" ? gt("Back to commands") : gt("Back to one click")}
          </TextButton>
        )}
      </section>
    );
  }
  return (
    <section className="space-y-4">
      <PrimaryAction app={app} mcpUrl={mcpUrl} />
      <CopyRow label={gt("URL")} value={mcpUrl} />
      {approve}
      <TextButton onClick={() => setAnotherWay(true)}>
        <T>Set up another way</T>
      </TextButton>
    </section>
  );
}

function TextButton({
  onClick,
  children,
}: {
  readonly onClick: () => void;
  readonly children: ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="block text-sm font-medium underline-offset-4 outline-none hover:underline focus-visible:underline"
    >
      {children}
    </button>
  );
}

function openLink(url: string) {
  void readLocalApi()
    ?.shell.openExternal(url)
    .catch((error: unknown) =>
      toastManager.add({
        type: "error",
        title: m(msg("Could not open the link")),
        description: thrownErrorMessage(error, m) ?? url,
      }),
    );
}

function PrimaryAction({ app, mcpUrl }: { readonly app: McpApp; readonly mcpUrl: string }) {
  const gt = useGT();
  const m = useMessages();
  const action = mcpHandoffAction(app, mcpUrl, m);
  const note = app.note ? <p className="text-xs text-muted-foreground">{m(app.note)}</p> : null;
  if (action === null) {
    return (
      <div className="space-y-2">
        {app.handoff.kind === "commands"
          ? app.handoff
              .commands(mcpUrl)
              .map((command) => <CommandBlock key={command} command={command} />)
          : null}
        <p className="text-xs text-muted-foreground">
          {gt("Run these where {app} runs.", { app: app.name })}
        </p>
        {note}
      </div>
    );
  }
  const { copy, link, appLink } = action;
  // The desktop app reports a link nothing opens and falls back; a browser cannot tell, and
  // opens an app link in place (a new tab for it would stay blank), so its toast keeps the web.
  const openApp = () => {
    if (appLink === null) return openLink(link);
    if (!isElectron) return window.location.assign(appLink);
    void readLocalApi()
      ?.shell.openExternal(appLink)
      .catch(() => openLink(link));
  };
  const handOff = async () => {
    if (copy !== null) {
      // The app opens only once the copy lands, so it never gets an older clipboard.
      const copied = await writeTextToClipboard(copy.text, namedClipboardTarget(copy.title)).catch(
        () => false,
      );
      if (!copied) {
        toastManager.add({
          type: "error",
          title: gt("Could not copy"),
          description: gt("Use Set up another way."),
        });
        return;
      }
      toastManager.add({
        type: "success",
        title: copy.title,
        // A browser can block an open that follows the copy, and no platform reliably reports an
        // app link nothing handles (Linux says it opened), so these keep a way through.
        ...(isElectron && appLink === null
          ? {}
          : {
              actionProps: {
                children:
                  appLink === null
                    ? gt("Open {app}", { app: app.name })
                    : gt("Get {app}", { app: app.name }),
                onClick: () => openLink(link),
              },
            }),
      });
    }
    openApp();
  };
  return (
    <div className="space-y-2">
      <Button className="w-full" onClick={() => void handOff()}>
        {action.label}
      </Button>
      {note}
    </div>
  );
}

function CopyRow({ label, value }: { readonly label: string; readonly value: string }) {
  const { copyToClipboard, isCopied } = useCopyToClipboard({
    timeout: 1500,
    target: namedClipboardTarget(label),
  });
  const gt = useGT();
  return (
    <div className="flex min-w-0 items-center gap-2 rounded-lg border border-border bg-muted/50 px-3 py-2">
      <span className="shrink-0 text-xs text-muted-foreground">{label}</span>
      <span className="min-w-0 flex-1 truncate font-mono text-sm">{value}</span>
      <Button
        size="icon-xs"
        variant="ghost"
        aria-label={gt("Copy {label}", { label })}
        onClick={() => copyToClipboard(value, undefined)}
      >
        {isCopied ? <CheckIcon className="size-3.5" /> : <CopyIcon className="size-3.5" />}
      </Button>
    </div>
  );
}

/** Opens the user's sessions, where approved apps are listed and revoked. */
function ManageAccessButton() {
  const navigate = useNavigate();
  const gt = useGT();
  return (
    <Button
      variant="ghost"
      onClick={() => {
        close();
        void navigate({ to: "/settings/user/$section", params: { section: "sessions" } });
      }}
    >
      {gt("Manage access")}
    </Button>
  );
}
