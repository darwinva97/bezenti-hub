// oxlint-disable effecttsgo/node-builtin-import -- checks the host's homes on disk.
/**
 * «Hub con Environments», Grants tickets 08 to 10: the Owner's personal machine lent to Acme and
 * Globex. Its host keeps serving the Owner natively and runs one Sandbox per Grant (process
 * runtime here), each the borrowing Space's Environment with a credential for that Space alone.
 */
import * as NodeFS from "node:fs";

import { assert, describe, it } from "@effect/vitest";
import {
  CommandId,
  type EnvironmentId,
  GrantId,
  ProjectId,
  ProviderDriverKind,
  ProviderInstanceId,
  ProviderSessionId,
  type SpaceId,
  ThreadId,
  UserId,
} from "@t3tools/contracts";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as Logger from "effect/Logger";
import * as References from "effect/References";
import * as Scope from "effect/Scope";
import * as Stream from "effect/Stream";
import * as Tracer from "effect/Tracer";
import { FetchHttpClient, HttpClient, HttpClientRequest } from "effect/http";
import * as SqlClient from "effect/sql/SqlClient";

import * as CommandActor from "../auth/CommandActor.ts";
import { addMember, joinOrganization, passkeyReauth } from "../auth/UserAuth.testkit.ts";
import * as HubRepository from "../checkpointing/HubRepository.ts";
import * as EnvironmentExecutor from "../environment/EnvironmentExecutor.ts";
import * as Grants from "../grants/Grants.ts";
import { ClaudeProviderCapabilities } from "../orchestration-v2/Adapters/ClaudeAdapterSupport.ts";
import * as EventSink from "../orchestration-v2/EventSink.ts";
import * as Orchestrator from "../orchestration-v2/Orchestrator.ts";
import * as ProviderAdapterRegistry from "../orchestration-v2/ProviderAdapterRegistry.ts";
import { boundSpaceOf, lentSandboxRefusalOf, spaceRefusalOf } from "../sandboxes/sandboxSpace.ts";
import * as OrganizationLifecycle from "../spaces/OrganizationLifecycle.ts";
import * as SpaceDirectory from "../spaces/SpaceDirectory.ts";
import packageJson from "../../package.json" with { type: "json" };
import * as EnvironmentRegistry from "./EnvironmentRegistry.ts";
import { listEnvironments } from "./environments.testkit.ts";
import { databaseText, processArgsHolding } from "./HubWithEnvironments.secretMasking.testkit.ts";
import { makeHub, seedProject, type Hub } from "./HubWithEnvironments.testkit.ts";

const CLAUDE = ProviderDriverKind.make("claudeAgent");
const INSTANCE = ProviderInstanceId.make("claudeAgent");
const MODEL = { instanceId: INSTANCE, model: "claude-sonnet-4-6" };

/** The provider, with no recorded turns: these tests run none. */
const idleAdapters = ProviderAdapterRegistry.layerFromAdapters([
  {
    instanceId: INSTANCE,
    driver: CLAUDE,
    getCapabilities: () => Effect.succeed(ClaudeProviderCapabilities),
    planSelectionTransition: () => Effect.succeed({ type: "apply_on_next_turn" }),
    openSession: () => Effect.die("no turns run here"),
  },
]);

const LIMITS = {
  kind: "environment",
  cpus: 1,
  memoryBytes: 1024 ** 3,
  pids: 256,
  diskBytes: 2 * 1024 ** 3,
} as const;

const ownerIdOf = Effect.fn(function* (hub: Hub) {
  const [row] = yield* hub.server.sql<{ readonly userId: string }>`
    SELECT user_id AS "userId" FROM users WHERE is_owner = 1
  `;
  assert.isDefined(row);
  return UserId.make(row.userId);
});

/** What the Hub's git route answers `credential` for the Project's repository. */
const gitStatus = (hub: Hub, projectId: ProjectId, credential: string) =>
  HttpClient.HttpClient.pipe(
    Effect.flatMap((client) =>
      client.execute(
        HttpClientRequest.get(
          `${HubRepository.hubRepositoryUrl(hub.server.url, { projectId })}/info/refs?service=git-upload-pack`,
        ).pipe(HttpClientRequest.bearerToken(credential)),
      ),
    ),
    Effect.map((response) => response.status),
    Effect.provide(FetchHttpClient.layer),
    Effect.orDie,
  );

/** Why the Hub refuses `credential` at connect, or what it connects as. */
const checkOf = (hub: Hub, credential: string) =>
  hub
    .service(EnvironmentRegistry.EnvironmentRegistry)
    .checkCredential(credential)
    .pipe(
      Effect.orDie,
      Effect.map((check) => (check._tag === "refused" ? check.reason : check.environmentId)),
    );

/** What `/self/update-failure` answers `credential`: its status. */
const updateFailureStatus = (hub: Hub, credential: string) =>
  HttpClient.HttpClient.pipe(
    Effect.flatMap((client) =>
      HttpClientRequest.post(`${hub.server.url}/api/environments/self/update-failure`).pipe(
        HttpClientRequest.bearerToken(credential),
        HttpClientRequest.bodyJson({
          targetVersion: packageJson.version,
          message: "no space left on device",
        }),
        Effect.flatMap((request) => client.execute(request)),
      ),
    ),
    Effect.map((response) => response.status),
    Effect.provide(FetchHttpClient.layer),
    Effect.orDie,
  );

/** What `/self/report` answers `credential`: its status. */
const selfReportStatus = (hub: Hub, credential: string) =>
  HttpClient.HttpClient.pipe(
    Effect.flatMap((client) =>
      HttpClientRequest.post(`${hub.server.url}/api/environments/self/report`).pipe(
        HttpClientRequest.bearerToken(credential),
        HttpClientRequest.bodyJson({
          sandboxHost: {
            ready: true,
            reason: null,
            limitSupport: { cpus: false, memory: false, pids: false, note: null },
            reachablePorts: [],
            hostCpus: 1,
            hostMemoryBytes: 1,
            hostFreeBytes: null,
            hostTotalBytes: null,
          },
          sandboxes: [],
          credentialsFor: [],
        }),
        Effect.flatMap((request) => client.execute(request)),
      ),
    ),
    Effect.map((response) => response.status),
    Effect.provide(FetchHttpClient.layer),
    Effect.orDie,
  );

/**
 * Acme (Grace works there) and Globex (Hedy works there), each with a Project; the Owner runs
 * both and lends them their personal machine, which starts active (with a passkey).
 */
const lentToAcmeAndGlobex = Effect.fn(function* () {
  const hub = yield* makeHub();
  const owner = yield* ownerIdOf(hub);
  const spaces = hub.service(SpaceDirectory.SpaceDirectory);
  const organization = (name: string) =>
    spaces.createOrganization(owner, name).pipe(
      Effect.orDie,
      Effect.map((made) => made.id),
    );
  const acme = yield* organization("Acme");
  const globex = yield* organization("Globex");
  for (const spaceId of [acme, globex]) {
    yield* hub.server.sql`
      INSERT OR IGNORE INTO space_memberships (space_id, user_id, role, created_at)
      VALUES (${spaceId}, ${owner}, 'admin', '2026-01-01T00:00:00.000Z')
    `;
  }
  const grace = UserId.make("member-1");
  const hedy = UserId.make("member-2");
  const graceCookie = yield* addMember(hub.server, { id: grace, displayName: "Grace" });
  const hedyCookie = yield* addMember(hub.server, { id: hedy, displayName: "Hedy" });
  yield* joinOrganization(hub.server, acme, grace, "member");
  yield* joinOrganization(hub.server, globex, hedy, "member");
  yield* spaces.changed;
  const acmeProject = ProjectId.make("project:acme");
  const globexProject = ProjectId.make("project:globex");
  yield* seedProject(hub.server, {
    projectId: acmeProject,
    title: "Acme",
    defaultModelSelection: null,
    spaceId: acme,
  });
  yield* seedProject(hub.server, {
    projectId: globexProject,
    title: "Globex",
    defaultModelSelection: null,
    spaceId: globex,
  });
  const host = yield* hub.lendingHost({ name: "Owner VPS", adapters: idleAdapters });
  const lend = Effect.fn(function* (spaceId: SpaceId) {
    const given = yield* hub.server.request("/api/grants/give", {
      cookie: hub.owner,
      body: {
        resource: { kind: "environment", environmentId: host.native.environmentId },
        spaceId,
        limits: LIMITS,
        reauth: yield* passkeyReauth(hub.server, hub.authenticator),
      },
    });
    assert.equal(given.status, 200, JSON.stringify(given.body));
    assert.equal(given.body.state, "active");
    return given.body.id as string;
  });
  const acmeGrant = yield* lend(acme);
  const globexGrant = yield* lend(globex);
  // One round: the host learns of both and starts their Sandboxes, each with its own credential.
  yield* host.round;
  yield* host.nextLaunch;
  yield* host.nextLaunch;
  const launchFor = (spaceId: SpaceId) => {
    const launch = host.launches.find((entry) => entry.joined.spaceId === spaceId);
    assert.isDefined(launch);
    return launch;
  };
  return {
    hub,
    owner,
    acme,
    globex,
    grace,
    hedy,
    graceCookie,
    hedyCookie,
    acmeProject,
    globexProject,
    host,
    acmeGrant,
    globexGrant,
    acmeLaunch: launchFor(acme),
    globexLaunch: launchFor(globex),
  };
});

const listedIds = (hub: Hub, cookie: string) =>
  listEnvironments(hub.server, cookie).pipe(Effect.map((listed) => listed.map(({ id }) => id)));

/** A Thread of Acme placed on its lent Sandbox. */
const acmeThreadOn = Effect.fn(function* (
  t: Effect.Success<ReturnType<typeof lentToAcmeAndGlobex>>,
  threadId: ThreadId,
) {
  yield* t.hub.service(Orchestrator.OrchestratorV2).dispatch({
    type: "thread.create",
    createdBy: "user",
    creationSource: "web",
    commandId: CommandId.make(`command:${threadId}`),
    threadId,
    projectId: t.acmeProject,
    title: "Acme on the lent machine",
    modelSelection: MODEL,
    runtimeMode: "full-access",
    interactionMode: "default",
    branch: null,
    worktreePath: null,
    activeEnvironmentId: t.acmeLaunch.joined.environmentId,
  });
});

/** The tags of what refusing to open a session on the Thread's Environment carries. */
const openSessionRefusal = Effect.fn(function* (
  hub: Hub,
  environmentId: EnvironmentId,
  threadId: ThreadId,
) {
  const executors = hub.service(EnvironmentExecutor.EnvironmentExecutorRegistry);
  const adapter = yield* (yield* executors.get(environmentId)).provider.adapters.get(INSTANCE);
  const refused = yield* adapter
    .openSession({
      threadId,
      providerSessionId: ProviderSessionId.make(`provider-session:${threadId}`),
      modelSelection: MODEL,
      runtimePolicy: { runtimeMode: "full-access", interactionMode: "default", cwd: "/x" },
    })
    .pipe(Effect.provideService(Scope.Scope, yield* Effect.scope), Effect.flip);
  const causes: Array<string> = [];
  for (let current: unknown = refused; typeof current === "object" && current !== null;) {
    causes.push(String((current as { readonly _tag?: unknown })._tag));
    current = (current as { readonly cause?: unknown }).cause;
  }
  return causes;
});

/** The host's report, as the machine sends it with its own credential. */
const report = (
  hub: Hub,
  credential: string,
  input: {
    readonly hostFreeBytes: number;
    readonly sandboxes: ReadonlyArray<{
      readonly grantId: string;
      readonly diskUsedBytes: number | null;
      readonly diskMeasureFailures: number;
    }>;
  },
) =>
  HttpClient.HttpClient.pipe(
    Effect.flatMap((client) =>
      HttpClientRequest.post(`${hub.server.url}/api/environments/self/report`).pipe(
        HttpClientRequest.bearerToken(credential),
        HttpClientRequest.bodyJson({
          sandboxHost: {
            ready: true,
            reason: null,
            limitSupport: { cpus: false, memory: false, pids: false, note: null },
            reachablePorts: [],
            hostCpus: 4,
            hostMemoryBytes: 8 * 1024 ** 3,
            hostFreeBytes: input.hostFreeBytes,
            hostTotalBytes: 1000 * 1024 ** 3,
          },
          sandboxes: input.sandboxes.map((sandbox) => ({
            ...sandbox,
            state: "running",
            message: null,
          })),
          credentialsFor: [],
        }),
        Effect.flatMap((request) => client.execute(request)),
      ),
    ),
    Effect.map((response) => assert.equal(response.status, 200)),
    Effect.provide(FetchHttpClient.layer),
    Effect.orDie,
  );

/** Completes once the Thread's Active environment is gone, as its next stored event says. */
const threadReleased = Effect.fn(function* (hub: Hub, threadId: ThreadId) {
  const orchestrator = hub.service(Orchestrator.OrchestratorV2);
  const afterSequence = yield* hub
    .service(EventSink.EventSinkV2)
    .latestSequence({ threadId })
    .pipe(Effect.orDie);
  return yield* orchestrator.streamStoredEventsFrom({ threadId, afterSequence }).pipe(
    Stream.filter(({ event }) => {
      const payload = (event as { readonly payload?: { readonly activeEnvironmentId?: unknown } })
        .payload;
      return event.type === "thread.metadata-updated" && payload?.activeEnvironmentId === null;
    }),
    Stream.runHead,
    Effect.timeout("60 seconds"),
    Effect.orDie,
    Effect.forkScoped,
    Effect.map(Fiber.join),
  );
});

describe("Hub con Environments: a machine lent to Spaces", () => {
  it.live(
    "runs one Sandbox per borrowing Space, each reaching its own Space alone, while its owner keeps it",
    () =>
      Effect.gen(function* () {
        const t = yield* lentToAcmeAndGlobex();
        const { hub, host, acmeLaunch, globexLaunch } = t;
        const registry = hub.service(EnvironmentRegistry.EnvironmentRegistry);
        const acmeSandbox = acmeLaunch.joined.environmentId;
        const globexSandbox = globexLaunch.joined.environmentId;
        assert.equal(acmeSandbox, `lent:${t.acmeGrant}`);
        assert.equal(globexSandbox, `lent:${t.globexGrant}`);
        // Two homes, one per Grant, under the host's own root; sandboxed servers, each for its Space.
        assert.notEqual(acmeLaunch.homePath, globexLaunch.homePath);
        assert.isTrue(acmeLaunch.joined.sandboxed);
        assert.isTrue(acmeLaunch.homePath.startsWith(host.rootDir));

        // The machine's own credential is the Owner's machine, never a Sandbox; each Sandbox's is
        // its own Sandbox, never the machine nor the other Sandbox.
        assert.equal(yield* checkOf(hub, host.native.credential), host.native.environmentId);
        assert.equal(yield* checkOf(hub, acmeLaunch.credential), acmeSandbox);
        assert.equal(yield* checkOf(hub, globexLaunch.credential), globexSandbox);
        assert.notInclude([host.native.credential, globexLaunch.credential], acmeLaunch.credential);
        // A Sandbox's credential does not ask as the machine.
        assert.equal(yield* selfReportStatus(hub, acmeLaunch.credential), 401);
        assert.equal(yield* selfReportStatus(hub, host.native.credential), 200);
        assert.equal(yield* updateFailureStatus(hub, acmeLaunch.credential), 401);
        assert.equal(yield* updateFailureStatus(hub, host.native.credential), 200);
        // Neither reaches another Space's repositories; nor its own Space's until it runs one of
        // their Threads (Grants ticket 13, below).
        assert.equal(yield* gitStatus(hub, t.globexProject, acmeLaunch.credential), 403);
        assert.equal(yield* gitStatus(hub, t.acmeProject, globexLaunch.credential), 403);

        // Each Space sees its own and not the other's; neither sees the Owner's machine.
        const graceSees = yield* listedIds(hub, t.graceCookie);
        assert.include(graceSees, acmeSandbox);
        assert.notInclude(graceSees, globexSandbox);
        assert.notInclude(graceSees, host.native.environmentId);
        const hedySees = yield* listedIds(hub, t.hedyCookie);
        assert.include(hedySees, globexSandbox);
        assert.notInclude(hedySees, acmeSandbox);
        // Listed as the Space's dedicated machine, with who lent it; online once connected.
        const listed = (yield* listEnvironments(hub.server, t.graceCookie)).find(
          (entry) => entry.id === acmeSandbox,
        );
        assert.equal(listed?.mode, "dedicated");
        assert.equal(listed?.spaceId, t.acme);
        assert.equal(listed?.status, "online");
        const lent = (
          listed as { readonly lent?: { grantId: string; lenderName: string | null } } | undefined
        )?.lent;
        assert.equal(lent?.grantId, t.acmeGrant);
        assert.isString(lent?.lenderName);

        // Only the Space's Threads go there, and only for whoever works in it.
        const choose = (userId: UserId, projectId: ProjectId, requested: EnvironmentId) =>
          registry
            .chooseForThread({ userId, requested, projectId, providerInstanceId: INSTANCE })
            .pipe(
              Effect.as("placed"),
              Effect.catch((error) =>
                Effect.succeed(
                  error._tag === "ThreadEnvironmentUnavailableError" ? error.reason : error._tag,
                ),
              ),
            );
        assert.equal(yield* choose(t.grace, t.acmeProject, acmeSandbox), "placed");
        assert.equal(yield* choose(t.hedy, t.globexProject, acmeSandbox), "not-usable");
        assert.equal(yield* choose(t.grace, t.acmeProject, globexSandbox), "not-usable");
        // The executor's own guard: a Sandbox serves its Space's Threads only.
        const bound = yield* boundSpaceOf(acmeSandbox).pipe(
          Effect.provideService(SqlClient.SqlClient, hub.server.sql),
          Effect.orDie,
        );
        assert.equal(bound, t.acme);
        // The Owner still uses their machine natively, in any of their Spaces.
        assert.equal(yield* choose(t.owner, t.acmeProject, host.native.environmentId), "placed");
        assert.equal(yield* choose(t.owner, t.globexProject, host.native.environmentId), "placed");
      }).pipe(Effect.scoped),
  );

  it.live(
    "a lent Sandbox reads only the repositories of the Threads it runs, never the Space's other Projects (Grants 13)",
    () =>
      Effect.gen(function* () {
        const t = yield* lentToAcmeAndGlobex();
        const { hub, acmeLaunch } = t;
        const otherProject = ProjectId.make("project:acme-other");
        yield* seedProject(hub.server, {
          projectId: otherProject,
          title: "Acme other",
          defaultModelSelection: null,
          spaceId: t.acme,
        });
        // Nothing runs there yet: its lender's machine reads none of Acme's Projects.
        assert.equal(yield* gitStatus(hub, t.acmeProject, acmeLaunch.credential), 403);
        assert.equal(yield* gitStatus(hub, otherProject, acmeLaunch.credential), 403);
        // A Thread of one Project runs there: that Project only.
        yield* acmeThreadOn(t, ThreadId.make("thread:acme-git"));
        assert.equal(yield* gitStatus(hub, t.acmeProject, acmeLaunch.credential), 200);
        assert.equal(yield* gitStatus(hub, otherProject, acmeLaunch.credential), 403);
      }).pipe(Effect.scoped),
  );

  it.live(
    "a lent Sandbox's credential dies once its loan ended and the time to stop its turns passed, even if closing it failed (Grants 13)",
    () =>
      Effect.gen(function* () {
        const t = yield* lentToAcmeAndGlobex();
        const { hub, acmeLaunch } = t;
        const sandbox = acmeLaunch.joined.environmentId;
        assert.equal(yield* checkOf(hub, acmeLaunch.credential), sandbox);
        // Ended just now, not closed yet: its running turns may still save their checkpoints.
        const now = yield* DateTime.now;
        const endedAt = (msAgo: number) =>
          DateTime.formatIso(DateTime.subtract(now, { milliseconds: msAgo }));
        yield* hub.server.sql`
          UPDATE grants SET state = 'ended', end_reason = 'revoked', ended_at = ${endedAt(1000)}
          WHERE grant_id = ${t.acmeGrant}
        `;
        assert.equal(yield* checkOf(hub, acmeLaunch.credential), sandbox);
        // Three minutes on and still not closed (its close failed): it reaches nothing.
        yield* hub.server.sql`
          UPDATE grants SET ended_at = ${endedAt(3 * 60_000)} WHERE grant_id = ${t.acmeGrant}
        `;
        assert.equal(yield* checkOf(hub, acmeLaunch.credential), "credential-revoked");
        assert.equal(yield* gitStatus(hub, t.acmeProject, acmeLaunch.credential), 401);
      }).pipe(Effect.scoped),
  );

  it.live(
    "leak smoke: a lent Sandbox's credential is in no log, span, process argument or stored row (Grants 13)",
    () => {
      const logs: Array<string> = [];
      const spans: Array<Tracer.NativeSpan> = [];
      const tracer = Tracer.make({
        span: (options) => {
          const span = new Tracer.NativeSpan(options);
          spans.push(span);
          return span;
        },
      });
      const logger = Logger.make((options) => {
        logs.push(
          [options.message, options.cause, options.fiber.getRef(References.CurrentLogAnnotations)]
            .map((part) => {
              try {
                return JSON.stringify(part) ?? String(part);
              } catch {
                return String(part);
              }
            })
            .join(" "),
        );
      });
      return Effect.gen(function* () {
        const t = yield* lentToAcmeAndGlobex();
        const { hub, acmeLaunch, globexLaunch } = t;
        // Used: connected, asked about, reaching git.
        assert.equal(yield* checkOf(hub, acmeLaunch.credential), acmeLaunch.joined.environmentId);
        yield* gitStatus(hub, t.acmeProject, acmeLaunch.credential);
        const needles = [acmeLaunch.credential, globexLaunch.credential];
        const holds = (text: string) => needles.filter((needle) => text.includes(needle)).length;
        const recorded = [
          ...logs,
          ...spans.flatMap((span) => [
            span.name,
            ...Array.from(span.attributes.values(), (value) => JSON.stringify(value)),
          ]),
        ];
        assert.isAbove(spans.length, 0);
        const processes = yield* Effect.forEach(needles, (needle) => processArgsHolding(needle));
        assert.deepEqual(
          {
            processes: processes.flat().length,
            database: holds(yield* databaseText(hub)),
            logsAndSpans: recorded.filter((text) => holds(text) > 0).length,
          },
          { processes: 0, database: 0, logsAndSpans: 0 },
        );
      }).pipe(
        Effect.scoped,
        Effect.withTracer(tracer),
        Effect.provide(Logger.layer([logger], { mergeWithExisting: false })),
        Effect.provideService(References.MinimumLogLevel, "All"),
      );
    },
  );

  it.live(
    "starts no turn on a Sandbox over its disk limit or on a host almost out of disk, until it has room",
    () =>
      Effect.gen(function* () {
        const t = yield* lentToAcmeAndGlobex();
        const { hub, host } = t;
        const sandbox = t.acmeLaunch.joined.environmentId;
        const threadId = ThreadId.make("thread:acme-lent");
        yield* acmeThreadOn(t, threadId);
        const GIB = 1024 ** 3;
        const roomy = 500 * GIB;
        // Its host measured 3 GiB in a home whose loan allows 2 GiB.
        yield* report(hub, host.native.credential, {
          hostFreeBytes: roomy,
          sandboxes: [{ grantId: t.acmeGrant, diskUsedBytes: 3 * GIB, diskMeasureFailures: 0 }],
        });
        assert.include(
          yield* openSessionRefusal(hub, sandbox, threadId),
          "LentSandboxDiskFullError",
        );
        // Both sides see what it uses.
        const given = yield* hub.service(Grants.Grants).listGiven.pipe(CommandActor.actAs(t.owner));
        assert.equal(
          given.grants.find((grant) => grant.id === t.acmeGrant)?.machine?.diskUsedBytes,
          3 * GIB,
        );
        // Three failed measurements in a row count as over the limit too.
        yield* report(hub, host.native.credential, {
          hostFreeBytes: roomy,
          sandboxes: [{ grantId: t.acmeGrant, diskUsedBytes: 1 * GIB, diskMeasureFailures: 3 }],
        });
        assert.include(
          yield* openSessionRefusal(hub, sandbox, threadId),
          "LentSandboxDiskFullError",
        );
        // The lender raises the limit: the next measurement under it lets turns start.
        yield* hub
          .service(Grants.Grants)
          .setLimits({
            grantId: GrantId.make(t.acmeGrant),
            limits: { ...LIMITS, diskBytes: 4 * GIB },
          })
          .pipe(CommandActor.actAs(t.owner));
        yield* report(hub, host.native.credential, {
          hostFreeBytes: roomy,
          sandboxes: [{ grantId: t.acmeGrant, diskUsedBytes: 3 * GIB, diskMeasureFailures: 0 }],
        });
        const refusal = (environmentId: EnvironmentId) =>
          lentSandboxRefusalOf(environmentId).pipe(
            Effect.provideService(SqlClient.SqlClient, hub.server.sql),
            Effect.orDie,
          );
        assert.isUndefined(yield* refusal(sandbox));
        // The machine almost out of disk: no turn starts on any of its lent Sandboxes.
        yield* report(hub, host.native.credential, {
          hostFreeBytes: 2 * GIB,
          sandboxes: [{ grantId: t.acmeGrant, diskUsedBytes: 3 * GIB, diskMeasureFailures: 0 }],
        });
        assert.include(yield* openSessionRefusal(hub, sandbox, threadId), "LentHostDiskLowError");
        assert.equal(
          (yield* refusal(t.globexLaunch.joined.environmentId))?._tag,
          "LentHostDiskLowError",
        );
      }).pipe(Effect.scoped),
  );

  it.live(
    "taken back, no turn starts there from then on; once its turns stopped it is closed, its Threads need an environment and its home goes",
    () =>
      Effect.gen(function* () {
        const t = yield* lentToAcmeAndGlobex();
        const { hub, host, acmeLaunch, globexLaunch } = t;
        const sandbox = acmeLaunch.joined.environmentId;
        const threadId = ThreadId.make("thread:acme-withdrawn");
        yield* acmeThreadOn(t, threadId);
        const released = yield* threadReleased(hub, threadId);
        const grants = hub.service(Grants.Grants);
        const ended = yield* grants
          .end({ grantId: GrantId.make(t.acmeGrant) })
          .pipe(CommandActor.actAs(t.owner));
        assert.deepEqual([ended.state, ended.endReason], ["ended", "revoked"]);
        // From the commit on, nothing new starts there, nor is placed there.
        const refusal = yield* spaceRefusalOf(sandbox, t.acme, threadId).pipe(
          Effect.provideService(SqlClient.SqlClient, hub.server.sql),
          Effect.orDie,
        );
        assert.equal(refusal, "lent-ended");
        assert.notInclude(yield* listedIds(hub, t.graceCookie), sandbox);
        // Its turns stopped (it had none running), it is closed and its Thread released.
        yield* released;
        const thread = yield* hub
          .service(Orchestrator.OrchestratorV2)
          .getThreadProjection(threadId)
          .pipe(Effect.orDie);
        assert.isNull(thread.thread.activeEnvironmentId);
        // What its container holds reaches nothing any more: neither socket nor git.
        assert.equal(yield* checkOf(hub, acmeLaunch.credential), "credential-unknown");
        assert.equal(yield* gitStatus(hub, t.acmeProject, acmeLaunch.credential), 401);
        // Globex's loan goes on.
        assert.equal(
          yield* checkOf(hub, globexLaunch.credential),
          globexLaunch.joined.environmentId,
        );
        // The host deletes its home on its next round, and keeps Globex's.
        yield* host.round;
        assert.isFalse(NodeFS.existsSync(acmeLaunch.homePath));
        assert.isTrue(NodeFS.existsSync(globexLaunch.homePath));
        // Grants ticket 13, the inverse door: the released Thread goes to another Environment of
        // Acme's, here the Owner's own machine, as Acme's Admin.
        const placed = yield* hub
          .service(EnvironmentRegistry.EnvironmentRegistry)
          .chooseForThread({
            userId: t.owner,
            requested: host.native.environmentId,
            projectId: t.acmeProject,
            providerInstanceId: INSTANCE,
            threadId,
          })
          .pipe(
            Effect.as("placed"),
            Effect.orElseSucceed(() => "refused"),
          );
        assert.equal(placed, "placed");
      }).pipe(Effect.scoped),
  );

  it.live("removing the machine ends its loans, which close their Sandboxes", () =>
    Effect.gen(function* () {
      const t = yield* lentToAcmeAndGlobex();
      const { hub, host } = t;
      const removed = yield* hub.server.request("/api/environments/remove", {
        cookie: hub.owner,
        body: { environmentId: host.native.environmentId },
      });
      assert.equal(removed.status, 200, JSON.stringify(removed.body));
      const rows = yield* hub.server.sql<{ readonly state: string; readonly reason: string }>`
        SELECT state, end_reason AS reason FROM grants ORDER BY grant_id
      `;
      assert.deepEqual(rows, [
        { state: "ended", reason: "resource-gone" },
        { state: "ended", reason: "resource-gone" },
      ]);
      for (const launch of [t.acmeLaunch, t.globexLaunch]) {
        assert.equal(yield* checkOf(hub, launch.credential), "credential-unknown");
      }
    }).pipe(Effect.scoped),
  );

  it.live(
    "deleting a borrowing Organization ends its loan (target-gone) and closes its Sandbox; the other loan goes on (owned-resources 10)",
    () =>
      Effect.gen(function* () {
        const t = yield* lentToAcmeAndGlobex();
        const { hub } = t;
        const lifecycle = hub.service(OrganizationLifecycle.OrganizationLifecycle);
        yield* lifecycle.archive(t.owner, t.acme).pipe(Effect.orDie);
        yield* lifecycle.delete(t.owner, t.acme).pipe(Effect.orDie);
        const rows = yield* hub.server.sql<{
          readonly grantId: string;
          readonly state: string;
          readonly reason: string | null;
        }>`SELECT grant_id AS "grantId", state, end_reason AS reason FROM grants`;
        const byId = new Map(rows.map((row) => [row.grantId, [row.state, row.reason]]));
        assert.deepEqual(byId.get(t.acmeGrant), ["ended", "target-gone"]);
        assert.deepEqual(byId.get(t.globexGrant), ["active", null]);
        // What its Sandbox holds reaches nothing from then on; Globex's still connects.
        assert.equal(yield* checkOf(hub, t.acmeLaunch.credential), "credential-unknown");
        assert.equal(
          yield* checkOf(hub, t.globexLaunch.credential),
          t.globexLaunch.joined.environmentId,
        );
        const audited = yield* hub.server.sql<{ readonly detail: string }>`
          SELECT detail_json AS detail FROM audit_log
          WHERE action = 'grant.end' AND target_id = ${t.acmeGrant}
        `;
        assert.equal(audited.length, 1);
        const detail = JSON.parse(audited[0]!.detail) as Record<string, unknown>;
        assert.equal(detail.reason, "target-gone");
        assert.equal(detail.via, "organization.delete");
      }).pipe(Effect.scoped),
  );

  it.live(
    "while its borrowing Organization is archived no turn starts on the lent Sandbox nor is a Thread placed there; restored, it serves again (owned-resources 10)",
    () =>
      Effect.gen(function* () {
        const t = yield* lentToAcmeAndGlobex();
        const { hub } = t;
        const sandbox = t.acmeLaunch.joined.environmentId;
        const threadId = ThreadId.make("thread:acme-archived");
        yield* acmeThreadOn(t, threadId);
        const refusal = () =>
          spaceRefusalOf(sandbox, t.acme, threadId).pipe(
            Effect.provideService(SqlClient.SqlClient, hub.server.sql),
            Effect.orDie,
          );
        const placed = () =>
          hub
            .service(EnvironmentRegistry.EnvironmentRegistry)
            .chooseForThread({
              userId: t.owner,
              requested: sandbox,
              projectId: t.acmeProject,
              providerInstanceId: INSTANCE,
            })
            .pipe(
              Effect.as("placed"),
              Effect.catch((error) =>
                Effect.succeed(
                  error._tag === "ThreadEnvironmentUnavailableError" ? error.reason : error._tag,
                ),
              ),
            );
        assert.isUndefined(yield* refusal());
        const lifecycle = hub.service(OrganizationLifecycle.OrganizationLifecycle);
        yield* lifecycle.archive(t.owner, t.acme).pipe(Effect.orDie);
        // The loan stays active, unused.
        const [grant] = yield* hub.server.sql<{ readonly state: string }>`
          SELECT state FROM grants WHERE grant_id = ${t.acmeGrant}
        `;
        assert.equal(grant?.state, "active");
        assert.equal(yield* refusal(), "space-closed");
        assert.include(
          (yield* openSessionRefusal(hub, sandbox, threadId)).join(" "),
          "ProviderAdapterProtocolError",
        );
        assert.notEqual(yield* placed(), "placed");
        // Globex's loan is not touched.
        assert.isUndefined(
          yield* spaceRefusalOf(t.globexLaunch.joined.environmentId, t.globex, undefined).pipe(
            Effect.provideService(SqlClient.SqlClient, hub.server.sql),
            Effect.orDie,
          ),
        );
        yield* lifecycle.restore(t.owner, t.acme).pipe(Effect.orDie);
        assert.isUndefined(yield* refusal());
        assert.equal(yield* placed(), "placed");

        // The same for a loan to a User's Personal space while that User is turned off (the
        // Sandbox rebound here by hand: only the rule is read).
        const personal = `personal:${t.grace}`;
        yield* hub.server.sql`
          UPDATE environments SET space_id = ${personal} WHERE environment_id = ${sandbox}
        `;
        const personalRefusal = () =>
          spaceRefusalOf(sandbox, personal, undefined).pipe(
            Effect.provideService(SqlClient.SqlClient, hub.server.sql),
            Effect.orDie,
          );
        assert.isUndefined(yield* personalRefusal());
        yield* hub.server.sql`
          UPDATE users SET disabled_at = '2026-01-02T00:00:00.000Z' WHERE user_id = ${t.grace}
        `;
        assert.equal(yield* personalRefusal(), "space-closed");
        yield* hub.server.sql`UPDATE users SET disabled_at = NULL WHERE user_id = ${t.grace}`;
        assert.isUndefined(yield* personalRefusal());
      }).pipe(Effect.scoped),
  );
});
