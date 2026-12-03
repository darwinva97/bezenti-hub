import {
  EnvironmentId,
  HUB_MACHINE_ENVIRONMENT_ID,
  type HubEnvironmentSummary,
  ProjectId,
  type ProjectMovePlan,
  SpaceId,
  ThreadId,
} from "@t3tools/contracts";
import { describe, expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import { act, render } from "../../../test/render";
import { ProjectMoveDialog } from "./ProjectMoveDialog";

const globex = SpaceId.make("space-globex");
const machine = (
  overrides: Partial<HubEnvironmentSummary> & Pick<HubEnvironmentSummary, "id" | "name">,
): HubEnvironmentSummary => ({
  kind: "external",
  mode: "personal",
  ownerUserId: null,
  status: "online",
  registeredAt: "2026-11-01T00:00:00.000Z",
  lastSeenAt: "2026-11-01T00:00:00.000Z",
  os: null,
  hostname: null,
  providers: [],
  resources: null,
  runningThreadCount: 0,
  ...overrides,
});
const environments: ReadonlyArray<HubEnvironmentSummary> = [
  machine({ id: HUB_MACHINE_ENVIRONMENT_ID, name: "Hub machine", kind: "hub", mode: "hub" }),
  machine({ id: EnvironmentId.make("env-laptop"), name: "My laptop", ownerUserId: null }),
  machine({
    id: EnvironmentId.make("sandbox:globex"),
    name: "Globex Sandbox",
    kind: "sandbox",
    mode: "sandbox",
    spaceId: globex,
  }),
  machine({ id: EnvironmentId.make("env-vps"), name: "VPS", mode: "dedicated", spaceId: globex }),
];

const moveThread = vi.fn();
vi.mock(import("../../environments/primary/useHubEnvironments"), async (original) => ({
  ...(await original()),
  useHubEnvironments: () => environments,
}));
vi.mock(import("../../state/use-orchestration-command"), () => ({
  useOrchestrationCommand: (() => moveThread) as never,
}));
vi.mock(import("../../lib/runtime"), async (original) => ({
  ...(await original()),
  runPrimaryHttp: (() => Promise.resolve({ project: {}, released: [] })) as never,
}));

const thread = (id: string, title: string, environmentId: string) => ({
  threadId: ThreadId.make(id),
  title,
  environmentId: EnvironmentId.make(environmentId),
});
const plan: ProjectMovePlan = {
  projectId: ProjectId.make("project:web"),
  spaceId: globex,
  running: [],
  needsEnvironment: [],
  personalMachine: [
    { ...thread("thread:mine", "Mine", "env-laptop"), mine: true, ownerName: "Ada" },
    { ...thread("thread:kept", "Kept", "env-laptop"), mine: true, ownerName: "Ada" },
    { ...thread("thread:gus", "Gus's", "env-gus"), mine: false, ownerName: "Gus" },
  ],
  vaultsLost: [],
  aiAccountsLost: [],
};

describe("ProjectMoveDialog, Threads on a personal machine (issue #31)", () => {
  it("brings the mover's checked Threads to the chosen environment and only lists others'", async () => {
    moveThread.mockReset();
    moveThread.mockResolvedValue({ _tag: "Success" });
    const onClose = vi.fn();
    await using _screen = await render(
      <ProjectMoveDialog
        projectId={plan.projectId}
        projectTitle="Web"
        destination={{ id: globex, name: "Globex" } as never}
        primaryEnvironmentId={HUB_MACHINE_ENVIRONMENT_ID}
        planned={{ status: "ready", plan }}
        onClose={onClose}
      />,
    );
    await expect.element(page.getByText("(only Gus can move it)")).toBeVisible();
    // Gus's Thread is not the mover's to move: it has no checkbox.
    await expect.element(page.getByLabelText("Move Gus's too")).not.toBeInTheDocument();
    await userEvent.click(page.getByLabelText("Move Kept too"));
    await userEvent.click(page.getByLabelText("Environment to move them to"));
    await page.getByRole("option", { name: "VPS" }).click();
    await expect
      .element(page.getByLabelText("Environment to move them to"))
      .toHaveTextContent("VPS");
    // The Select's closing layer still covers the dialog for a moment: press the button itself.
    const move = page.getByRole("button", { name: "Move", exact: true });
    await act(async () => (move.element() as HTMLButtonElement).click());
    const moveThreads = page.getByRole("button", { name: "Move to VPS" });
    await expect.element(moveThreads).toBeEnabled();
    await act(async () => (moveThreads.element() as HTMLButtonElement).click());
    await expect.element(page.getByText(/Each Thread shows its move/)).toBeVisible();
    expect(moveThread.mock.calls.map(([call]) => call.input)).toEqual([
      { threadId: "thread:mine", targetEnvironmentId: "env-vps", ifRunning: "wait" },
    ]);
  });
});
