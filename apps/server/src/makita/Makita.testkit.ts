/**
 * Makita's services over the AI gateway testkit's Hub (Ada, Admin; Grace, Member; Linus, Guest of
 * Acme; Gus of Globex) and a fake GitHub. Each test gets its own Hub and its own fake. The
 * Thread launch and the secret masker are recorders: what Makita asked for, as whom.
 */
import * as NodeServices from "@effect/platform-node/NodeServices";
import type { OrchestrationV2ServerCommand, ThreadId } from "@t3tools/contracts";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";

import { hub } from "../ai/AiGatewayRoute.testkit.ts";
import * as CommandActor from "../auth/CommandActor.ts";
import * as ThreadLaunchService from "../orchestration-v2/ThreadLaunchService.ts";
import * as ThreadManagementService from "../orchestration-v2/ThreadManagementService.ts";
import * as ProcessRunner from "../processRunner.ts";
import * as SecretMasker from "../vaults/SecretMasker.ts";
import * as GitHubIdentities from "./GitHubIdentities.ts";
import * as MakitaAccount from "./MakitaAccount.ts";
import * as MakitaCleanup from "./MakitaCleanup.ts";
import * as MakitaConfigs from "./MakitaConfigs.ts";
import * as MakitaGitHub from "./MakitaGitHub.ts";
import { makeFakeGitHub } from "./MakitaGitHub.testkit.ts";
import * as MakitaIntake from "./MakitaIntake.ts";
import * as MakitaIssueCloses from "./MakitaIssueCloses.ts";
import * as MakitaLanding from "./MakitaLanding.ts";
import * as MakitaPermissions from "./MakitaPermissions.ts";
import { makeGitWorld } from "./MakitaPush.testkit.ts";
import * as MakitaPullRequests from "./MakitaPullRequests.ts";
import * as MakitaPushes from "./MakitaPushes.ts";
import * as MakitaRepoAdd from "./MakitaRepoAdd.ts";
import * as MakitaStops from "./MakitaStops.ts";
import * as MakitaTasks from "./MakitaTasks.ts";
import * as MakitaTriage from "./MakitaTriage.ts";
import * as MakitaWorktrees from "./MakitaWorktrees.ts";

/** One `ThreadLaunchService.launch` Makita asked for, and the actor it ran as. */
export interface RecordedLaunch {
  readonly input: ThreadLaunchService.ThreadLaunchInput;
  readonly actor: CommandActor.Actor;
}

/** A Thread command Makita sent (ticket 06: a stopped task's turn interrupted), and as whom. */
export interface RecordedCommand {
  readonly command: OrchestrationV2ServerCommand;
  readonly actor: CommandActor.Actor;
}

/** A message Makita sent to a task's Thread (ticket 09: a mention woke it), and as whom. */
export interface RecordedSend {
  readonly input: ThreadManagementService.ThreadManagementSendInput;
  readonly actor: CommandActor.Actor;
}

export const makitaHub = Effect.gen(function* () {
  const setup = yield* hub;
  const github = makeFakeGitHub();
  const launches: Array<RecordedLaunch> = [];
  const launchState = { fail: false };
  /** Values the creator's Threads hold: the masker replaces each with `[MASKED]`. */
  const creatorSecrets: Array<string> = [];
  const launcher = Layer.mock(ThreadLaunchService.ThreadLaunchService)({
    launch: (input) =>
      Effect.gen(function* () {
        const actor = yield* CommandActor.resolve;
        launches.push({ input, actor });
        if (launchState.fail) return yield* Effect.die("launch refused in the test");
        return { threadId: input.threadId as ThreadId } as never;
      }),
  });
  const commands: Array<RecordedCommand> = [];
  const sends: Array<RecordedSend> = [];
  /** What `getThreadRecords` answers as a Thread's model selection; a test sets it. */
  const threadSelections = new Map<string, unknown>();
  const threads = Layer.mock(ThreadManagementService.ThreadManagementService)({
    getThreadRecords: (threadId) =>
      threadSelections.has(threadId)
        ? Effect.succeed({ thread: { modelSelection: threadSelections.get(threadId) } } as never)
        : Effect.die("no Thread records in the test"),
    dispatch: (command) =>
      Effect.gen(function* () {
        commands.push({ command, actor: yield* CommandActor.resolve });
        return {} as never;
      }),
    sendToThread: (input) =>
      Effect.gen(function* () {
        sends.push({ input, actor: yield* CommandActor.resolve });
        return {} as never;
      }),
  });
  const masker = Layer.mock(SecretMasker.SecretMasker)({
    forUser: () =>
      Effect.succeed({
        isEmpty: creatorSecrets.length === 0,
        mask: (text: string) =>
          creatorSecrets.reduce((masked, value) => masked.split(value).join("[MASKED]"), text),
      } as never),
  });
  // Ticket 10: GitHub's git side and the machine, as local repositories.
  const gitWorld = makeGitWorld();
  yield* Effect.addFinalizer(() => Effect.sync(gitWorld.cleanup));
  const context = yield* Layer.build(
    Layer.mergeAll(
      MakitaTasks.layer,
      MakitaStops.layer,
      MakitaPullRequests.layer,
      MakitaLanding.layer,
      MakitaTriage.layer,
      // Tickets 26–27: closing issues with a verdict, cleaning up Makita's pull requests.
      MakitaCleanup.layer.pipe(Layer.provideMerge(MakitaIssueCloses.layer)),
      // Ticket 28: finished tasks' worktrees, removed through the fake machine.
      MakitaWorktrees.layer,
    ).pipe(
      Layer.provideMerge(MakitaPushes.layer),
      Layer.provideMerge(
        Layer.mergeAll(
          MakitaAccount.layer,
          MakitaPermissions.layer,
          MakitaConfigs.layer,
          MakitaIntake.layer,
          GitHubIdentities.layer,
          // Ticket 21: a repository by name (each test hands it a clone path).
          MakitaRepoAdd.layer.pipe(Layer.provide(NodeServices.layer)),
        ),
      ),
      Layer.provide(Layer.mergeAll(launcher, masker, threads, gitWorld.machines)),
      Layer.provideMerge(MakitaGitHub.layer),
      Layer.provide(Layer.mergeAll(github.layer, gitWorld.remote, gitWorld.vcs)),
      Layer.provide(ProcessRunner.layer),
      Layer.provide(Layer.succeedContext(Context.merge(setup.server.services, setup.context))),
    ),
  );
  return {
    ...setup,
    github,
    launches,
    commands,
    threadSelections,
    sends,
    launchState,
    creatorSecrets,
    makitaAccount: Context.get(context, MakitaAccount.MakitaAccount),
    makitaPermissions: Context.get(context, MakitaPermissions.MakitaPermissions),
    makitaConfigs: Context.get(context, MakitaConfigs.MakitaConfigs),
    makitaIntake: Context.get(context, MakitaIntake.MakitaIntake),
    makitaTasks: Context.get(context, MakitaTasks.MakitaTasks),
    makitaStops: Context.get(context, MakitaStops.MakitaStops),
    makitaPushes: Context.get(context, MakitaPushes.MakitaPushes),
    makitaPullRequests: Context.get(context, MakitaPullRequests.MakitaPullRequests),
    makitaLanding: Context.get(context, MakitaLanding.MakitaLanding),
    makitaTriage: Context.get(context, MakitaTriage.MakitaTriage),
    makitaIssueCloses: Context.get(context, MakitaIssueCloses.MakitaIssueCloses),
    makitaCleanup: Context.get(context, MakitaCleanup.MakitaCleanup),
    makitaWorktrees: Context.get(context, MakitaWorktrees.MakitaWorktrees),
    gitWorld,
    githubIdentities: Context.get(context, GitHubIdentities.GitHubIdentities),
    makitaRepoAdd: Context.get(context, MakitaRepoAdd.MakitaRepoAdd),
  };
});

export type MakitaHub = Effect.Success<typeof makitaHub>;
