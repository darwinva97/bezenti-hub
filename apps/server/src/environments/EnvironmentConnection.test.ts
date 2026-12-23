import {
  ENVIRONMENT_CLOSE_REASONS,
  ENVIRONMENT_CONNECTION_PROTOCOL_VERSION,
  type EnvironmentHelloFrame,
  EnvironmentId,
  type EnvironmentWelcomeFrame,
  ProviderDriverKind,
  ProviderInstanceId,
  SpaceId,
} from "@t3tools/contracts";
import { assert, it } from "@effect/vitest";
import * as Context from "effect/Context";
import * as HealthEvents from "../observability/HealthEvents.ts";
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as Option from "effect/Option";
import * as Ref from "effect/Ref";
import * as TestClock from "effect/testing/TestClock";

import { addMember, type Server } from "../auth/UserAuth.testkit.ts";
import { formatEnvironmentCredential } from "@t3tools/shared/environmentJoin";
import * as EnvironmentRegistry from "./EnvironmentRegistry.ts";
import { hubWithOwner, joinMachine, listEnvironments } from "./environments.testkit.ts";
import {
  type ConnectionTiming,
  connectOnce,
  hubSilence,
  makeHeartbeatTrimmer,
  sandboxedServerRefuses,
} from "./JoinedHub.ts";

const hostResources = {
  sampledAt: 0,
  cpuUtilization: 0.25,
  cpuCount: 8,
  availableMemoryBytes: 8_000_000_000,
  totalMemoryBytes: 16_000_000_000,
};

const hello = (
  protocolVersion = ENVIRONMENT_CONNECTION_PROTOCOL_VERSION,
): EnvironmentHelloFrame => ({
  type: "hello",
  protocolVersion,
  os: "linux",
  hostname: "ada-laptop",
  providers: [
    {
      instanceId: ProviderInstanceId.make("codex"),
      provider: ProviderDriverKind.make("codex"),
      displayName: null,
      enabled: true,
      installed: true,
      version: "1.2.3",
      capabilities: {
        runtimeModes: ["full-access"],
        conversationRollback: true,
        textGeneration: true,
      },
    },
  ],
  hostResources,
  disk: { totalBytes: 500_000_000_000, availableBytes: 100_000_000_000 },
  sessions: [],
  workspaceRoot: "/home/ada/.t3/projects",
  orchestration: { providers: [], unavailableProviders: [] },
});

/** The machine's side of one connection; `welcomed` completes when the Hub accepts it. */
const connect = Effect.fn(function* (
  server: Server,
  joined: { readonly credential: string; readonly hubEnvironmentId: string },
  options: {
    readonly protocolVersion?: number;
    readonly expectedHubId?: string;
    /** Runs on the machine just before it sends hello, after the Hub checked its credential. */
    readonly beforeHello?: Effect.Effect<unknown>;
    /** The hello of a server inside a Sandbox. */
    readonly sandboxed?: boolean;
    /** The machine asks the Hub to answer its heartbeats, with this timing. */
    readonly acks?: ConnectionTiming;
    /** The version the machine's server says it runs. */
    readonly serverVersion?: string;
  } = {},
) {
  const welcomed = yield* Deferred.make<EnvironmentWelcomeFrame>();
  const fiber = yield* connectOnce({
    hubUrl: server.url,
    credential: joined.credential,
    expectedHubId: EnvironmentId.make(options.expectedHubId ?? joined.hubEnvironmentId),
    hello: (options.beforeHello ?? Effect.void).pipe(
      Effect.as({
        ...hello(options.protocolVersion),
        ...(options.sandboxed === true ? { sandbox: { runtime: "podman" as const } } : {}),
        ...(options.acks === undefined ? {} : { heartbeatAck: true }),
        ...(options.serverVersion === undefined ? {} : { serverVersion: options.serverVersion }),
      }),
    ),
    heartbeat: Effect.succeed({ type: "heartbeat", hostResources, disk: null }),
    onWelcome: (welcome) => Deferred.succeed(welcomed, welcome).pipe(Effect.asVoid),
    ...(options.acks === undefined ? {} : { timing: options.acks }),
  }).pipe(Effect.forkScoped);
  const outcome = Fiber.join(fiber);
  /** Welcomed, or why the connection ended first. */
  const firstResult = Effect.raceFirst(
    Deferred.await(welcomed).pipe(Effect.as("welcomed" as const)),
    outcome.pipe(Effect.map((ended) => ended.reason ?? "closed")),
  );
  return { welcomed, outcome, firstResult };
});

it.effect("a joined machine says hello and shows online, and removing it closes it at once", () =>
  Effect.gen(function* () {
    const { server, authenticator, owner } = yield* hubWithOwner({ listen: true });
    const joined = yield* joinMachine(server, authenticator, owner);
    const connection = yield* connect(server, joined);
    const welcome = yield* Deferred.await(connection.welcomed);
    assert.equal(welcome.environmentId, joined.environmentId);
    assert.equal(welcome.hubEnvironmentId, joined.hubEnvironmentId);

    const [, laptop] = yield* listEnvironments(server, owner);
    assert.equal(laptop!.status, "online");
    assert.equal(laptop!.hostname, "ada-laptop");
    assert.deepEqual(
      laptop!.providers.map((provider) => provider.instanceId),
      ["codex"],
    );

    const removed = yield* server.request("/api/environments/remove", {
      cookie: owner,
      body: { environmentId: joined.environmentId },
    });
    assert.equal(removed.status, 200);
    // The live socket is closed with a reason the machine stops on.
    assert.equal((yield* connection.outcome).reason, "environment-removed");
    // The Owner's Health page counts it, with why it ended.
    const health = yield* HealthEvents.readHealth(server.sql, "");
    assert.deepEqual(
      health.machines.map((machine) => [machine.environmentId, machine.ended, machine.reasons]),
      [[joined.environmentId, 1, [{ reason: "environment-removed", count: 1 }]]],
    );
    // And its credential is refused on the next connect.
    const again = yield* connect(server, joined);
    const outcome = yield* again.outcome;
    assert.equal(outcome.reason, "credential-revoked");
    assert.isFalse(outcome.welcomed);
  }),
);

it.effect(
  "a dedicated machine connects only from its Sandbox, welcomed with its mode and Space",
  () =>
    Effect.gen(function* () {
      const { server, authenticator, owner } = yield* hubWithOwner({ listen: true });
      const acme = (yield* server.request("/api/spaces/organizations", {
        body: { name: "Acme" },
        cookie: owner,
      })).body.id as string;
      const personal = yield* joinMachine(server, authenticator, owner, "Laptop");
      const dedicated = yield* joinMachine(server, authenticator, owner, "Acme VPS", acme);
      const personalWelcome = yield* Deferred.await((yield* connect(server, personal)).welcomed);
      assert.equal(personalWelcome.mode, "personal");
      assert.isUndefined(personalWelcome.spaceId);
      // Its credential without a Sandbox's hello (its host's own server, an older one) is refused.
      const unsandboxed = yield* (yield* connect(server, dedicated)).outcome;
      assert.equal(unsandboxed.reason, "not-sandboxed");
      assert.isFalse(unsandboxed.welcomed);
      // Its Sandbox connects with the credential the Hub issued it, not the machine's own.
      const machineSandboxed = yield* (yield* connect(server, dedicated, { sandboxed: true }))
        .outcome;
      assert.equal(machineSandboxed.reason, "not-sandboxed");
      const self = yield* Context.get(
        server.services as unknown as Context.Context<EnvironmentRegistry.EnvironmentRegistry>,
        EnvironmentRegistry.EnvironmentRegistry,
      )
        .selfOf(dedicated.credential)
        .pipe(Effect.orDie, Effect.map(Option.getOrThrow));
      const welcome = yield* Deferred.await(
        (yield* connect(
          server,
          { ...dedicated, credential: self.sandboxCredential ?? "" },
          { sandboxed: true },
        )).welcomed,
      );
      assert.equal(welcome.mode, "dedicated");
      assert.equal(welcome.spaceId, acme);
      // A Sandbox's server serves only its own Space: never as personal, never another Space's.
      const inside = { sandboxed: true, spaceId: acme };
      assert.isFalse(sandboxedServerRefuses(inside, welcome));
      assert.isTrue(sandboxedServerRefuses(inside, personalWelcome));
      assert.isTrue(
        sandboxedServerRefuses(inside, { ...welcome, spaceId: SpaceId.make("org-other") }),
      );
      assert.isFalse(sandboxedServerRefuses({}, personalWelcome));
    }),
);

it.effect("a credential another Hub issued is refused", () =>
  Effect.gen(function* () {
    const { server, authenticator, owner } = yield* hubWithOwner({ listen: true });
    const joined = yield* joinMachine(server, authenticator, owner);
    const foreign = formatEnvironmentCredential(
      EnvironmentId.make("another-hub"),
      joined.credential.split(".")[2]!,
    );
    const outcome = yield* (yield* connect(server, { ...joined, credential: foreign })).outcome;
    assert.equal(outcome.reason, "credential-other-hub");
    assert.isFalse(outcome.welcomed);
  }),
);

it.effect("the machine refuses a Hub that answers as another one", () =>
  Effect.gen(function* () {
    const { server, authenticator, owner } = yield* hubWithOwner({ listen: true });
    const joined = yield* joinMachine(server, authenticator, owner);
    const outcome = yield* (yield* connect(server, joined, { expectedHubId: "another-hub" }))
      .outcome;
    assert.equal(outcome.reason, "credential-other-hub");
    assert.isFalse(outcome.welcomed);
  }),
);

it.effect("an incompatible protocol version is refused with its reason", () =>
  Effect.gen(function* () {
    const { server, authenticator, owner } = yield* hubWithOwner({ listen: true });
    const joined = yield* joinMachine(server, authenticator, owner);
    const outcome = yield* (yield* connect(server, joined, { protocolVersion: 999 })).outcome;
    assert.equal(outcome.reason, "incompatible-version");
    assert.equal((yield* listEnvironments(server, owner))[1]!.status, "offline");
  }),
);

it.effect("a machine removed while it connects is not welcomed", () =>
  Effect.gen(function* () {
    const { server, authenticator, owner } = yield* hubWithOwner({ listen: true });
    const joined = yield* joinMachine(server, authenticator, owner);
    // Removed after the Hub checked the credential at the upgrade, before the socket is tracked.
    const connection = yield* connect(server, joined, {
      beforeHello: server.request("/api/environments/remove", {
        cookie: owner,
        body: { environmentId: joined.environmentId },
      }),
    });
    assert.include(["environment-removed", "credential-revoked"], yield* connection.firstResult);
  }),
);

it.effect("a machine whose owner is turned off is refused and disconnected", () =>
  Effect.gen(function* () {
    const { server, authenticator, owner } = yield* hubWithOwner({ listen: true });
    const joined = yield* joinMachine(server, authenticator, owner);
    yield* addMember(server);
    yield* server.sql`
      UPDATE environments SET owner_user_id = 'member-1'
      WHERE environment_id = ${joined.environmentId}
    `;
    const live = yield* connect(server, joined);
    yield* Deferred.await(live.welcomed);
    const disabled = yield* server.request("/api/installation/users/member-1/status", {
      cookie: owner,
      body: { status: "disabled" },
    });
    assert.equal(disabled.status, 200);
    assert.equal((yield* live.outcome).reason, "owner-inactive");
    assert.equal(yield* (yield* connect(server, joined)).firstResult, "credential-revoked");
  }),
);

it.effect("a machine whose owner is off is refused even before its row is revoked", () =>
  Effect.gen(function* () {
    const { server, authenticator, owner } = yield* hubWithOwner({ listen: true });
    const joined = yield* joinMachine(server, authenticator, owner);
    yield* addMember(server);
    yield* server.sql`
      UPDATE environments SET owner_user_id = 'member-1'
      WHERE environment_id = ${joined.environmentId}
    `;
    yield* server.sql`UPDATE users SET disabled_at = '2026-01-01T00:00:00.000Z' WHERE user_id = 'member-1'`;
    assert.equal(yield* (yield* connect(server, joined)).firstResult, "owner-inactive");
  }),
);

it.effect("the newer connection with the same credential wins, and the older one stops", () =>
  Effect.gen(function* () {
    const { server, authenticator, owner } = yield* hubWithOwner({ listen: true });
    const joined = yield* joinMachine(server, authenticator, owner);
    const older = yield* connect(server, joined);
    yield* Deferred.await(older.welcomed);
    const newer = yield* connect(server, joined);
    yield* Deferred.await(newer.welcomed);
    const ended = yield* older.outcome;
    assert.equal(ended.reason, "replaced");
    assert.isTrue(ENVIRONMENT_CLOSE_REASONS.replaced.final);
    assert.match(ended.message, /another process is using this machine's credential/i);
    assert.equal((yield* listEnvironments(server, owner))[1]!.status, "online");
  }),
);

it.live("the Hub answers the heartbeats of a machine that asks, and only of one that asks", () =>
  Effect.scoped(
    Effect.gen(function* () {
      const { server, authenticator, owner } = yield* hubWithOwner({ listen: true });
      // Without an answer to each heartbeat, this machine would end the connection in 400 ms.
      const timing = { heartbeatIntervalMs: 40, silenceLimitMs: 400 };
      const asking = yield* joinMachine(server, authenticator, owner);
      const connection = yield* connect(server, asking, { acks: timing });
      assert.isTrue((yield* Deferred.await(connection.welcomed)).heartbeatAck);
      const ended = yield* connection.outcome.pipe(Effect.timeoutOption("1500 millis"));
      assert.isTrue(Option.isNone(ended));

      const older = yield* joinMachine(server, authenticator, owner);
      const plain = yield* connect(server, older);
      assert.isUndefined((yield* Deferred.await(plain.welcomed)).heartbeatAck);
    }),
  ),
);

it.effect("a machine ends a connection whose Hub went silent, and not one it still hears", () =>
  Effect.gen(function* () {
    const timing = { heartbeatIntervalMs: 10_000, silenceLimitMs: 30_000 };
    const heardAtMs = yield* Ref.make(0);
    const fiber = yield* hubSilence(heardAtMs, timing).pipe(Effect.forkChild);
    // Heard again at 25 s: at 30 s the Hub has been silent for 5 s only.
    yield* TestClock.adjust("25 seconds");
    yield* Ref.set(heardAtMs, 25_000);
    yield* TestClock.adjust("25 seconds");
    assert.isUndefined(fiber.pollUnsafe());
    yield* TestClock.adjust("5 seconds");
    assert.equal(yield* Fiber.join(fiber), 30_000);
  }),
);

it("a heartbeat carries the providers only when they changed since they were last sent", () => {
  const providers = hello().providers;
  const trim = makeHeartbeatTrimmer(providers);
  const frame = { type: "heartbeat" as const, hostResources, disk: null, providers };
  assert.isUndefined(trim(frame).providers);
  const changed = [{ ...providers[0]!, version: "1.2.4" }];
  assert.deepEqual(trim({ ...frame, providers: changed }).providers, changed);
  assert.isUndefined(trim({ ...frame, providers: changed }).providers);
  assert.deepEqual(trim(frame).providers, providers);
});

it.effect("the Hub says its version, keeps each machine's and marks the ones on another", () =>
  Effect.gen(function* () {
    const { server, authenticator, owner } = yield* hubWithOwner({ listen: true });
    const joined = yield* joinMachine(server, authenticator, owner);
    const behind = yield* connect(server, joined, { serverVersion: "0.0.1-test.1" });
    const hubVersion = (yield* Deferred.await(behind.welcomed)).serverVersion;
    assert.isString(hubVersion);
    const [, laptop] = yield* listEnvironments(server, owner);
    assert.equal(laptop!.serverVersion, "0.0.1-test.1");
    assert.isTrue(laptop!.versionBehind);
    assert.isUndefined(laptop!.updateError);

    // Why it could not update itself, as the machine says it: only about this Hub's version.
    const registry = Context.get(
      server.services as unknown as Context.Context<EnvironmentRegistry.EnvironmentRegistry>,
      EnvironmentRegistry.EnvironmentRegistry,
    );
    const failed = (targetVersion: string) =>
      registry
        .recordUpdateFailure(joined.credential, { targetVersion, message: "no space left" })
        .pipe(
          Effect.andThen(listEnvironments(server, owner)),
          Effect.map((list) => list.find((entry) => entry.id === joined.environmentId)),
        );
    assert.isUndefined((yield* failed("0.0.2-test.1"))!.updateError);
    assert.equal((yield* failed(hubVersion!))!.updateError, "no space left");
    assert.isFalse(
      yield* registry.recordUpdateFailure("unknown", { targetVersion: hubVersion!, message: "x" }),
    );

    const other = yield* joinMachine(server, authenticator, owner);
    yield* Deferred.await((yield* connect(server, other, { serverVersion: hubVersion! })).welcomed);
    const current = (yield* listEnvironments(server, owner)).find(
      (environment) => environment.id === other.environmentId,
    );
    assert.equal(current!.serverVersion, hubVersion);
    assert.isFalse(current!.versionBehind);
  }),
);
