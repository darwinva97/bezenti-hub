import { describe, it } from "@effect/vitest";

import * as Story from "../testkit/story/Story.ts";

const { HttpAuth } = Story;

const {
  ALL_LOADERS,
  BOUNDED_THREAD,
  CURRENT_ORIGIN,
  DIFF_RESULT,
  MCP_THREAD_ID,
  SESSION,
  THREAD,
  THREAD_HISTORY,
  UNAUTHENTICATED_SESSION,
} = HttpAuth;

describe("Spec: Authenticated Environment HTTP Requests", () => {
  it.effect(
    "authorizes all HTTP loaders and percent-encoded MCP thread IDs with the bearer token",
    () => {
      const host = HttpAuth.host("env-http-loaders", {
        httpBaseUrl: CURRENT_ORIGIN,
      });

      return Story.make({
        name: "bearer-http-loaders-and-mcp-encoding",
        hosts: [host],
      })(
        HttpAuth.serveAllLoaders(host),

        // Every HTTP loader sends the saved bearer token to the prepared origin.
        ...ALL_LOADERS.flatMap((loader) => [
          HttpAuth.fetch(host, loader),
          HttpAuth.expectLoaderAuthorized(loader, { origin: CURRENT_ORIGIN }),
        ]),

        // Percent-encoded MCP thread IDs preserve exact encoding in the request URL.
        HttpAuth.fetch(host, "bounded-thread", { threadId: MCP_THREAD_ID }),
        HttpAuth.expectSuccess(BOUNDED_THREAD),
        HttpAuth.expectLastCall({
          requestCount: 1,
          pathnameContains: "/mcp%3A3534bc83-",
        }),
      );
    },
  );

  it.effect("reports 401 and 403 answers after one request, with no renewal attempt", () => {
    const host = HttpAuth.host("env-http-non-renewable", {
      httpBaseUrl: CURRENT_ORIGIN,
    });

    return Story.make({
      name: "bearer-401-and-403-no-renewal",
      hosts: [host],
    })(
      HttpAuth.respond(host, "pr-diff", { kind: "ok" }),
      HttpAuth.fetch(host, "pr-diff"),
      HttpAuth.expectSuccess(DIFF_RESULT),

      HttpAuth.respond(host, "pr-diff", { kind: "reject-always" }),
      HttpAuth.fetch(host, "pr-diff"),
      HttpAuth.expectFailure({
        _tag: "PullRequestDiffCredentialRejectedError",
        traceId: "trace-rejected",
      }),
      HttpAuth.expectLastCall({ requestCount: 1 }),

      HttpAuth.respond(host, "pr-diff", {
        kind: "scope-required",
        requiredScope: "orchestration:read",
      }),
      HttpAuth.fetch(host, "pr-diff"),
      HttpAuth.expectFailure({ _tag: "EnvironmentScopeRequiredError" }),
      HttpAuth.expectLastCall({ requestCount: 1 }),

      HttpAuth.respond(host, "pr-diff", {
        kind: "reject-always",
        reason: "missing_credential",
      }),
      HttpAuth.fetch(host, "pr-diff"),
      HttpAuth.expectFailure({ _tag: "EnvironmentAuthInvalidError" }),
      HttpAuth.expectLastCall({ requestCount: 1 }),
    );
  });

  it.effect("sends cookies or a bearer token, never both", () => {
    const host = HttpAuth.host("env-http-cookie-bearer", {
      httpBaseUrl: CURRENT_ORIGIN,
    });

    return Story.make({
      name: "cookie-and-bearer-credentials",
      hosts: [host],
    })(
      HttpAuth.respond(host, "session", { kind: "unauthenticated-always" }),

      HttpAuth.fetch(host, "session", { auth: "cookie", baseUrl: CURRENT_ORIGIN }),
      HttpAuth.expectSuccess(UNAUTHENTICATED_SESSION),
      HttpAuth.expectLastCall({
        requestCount: 1,
        authorizationHeader: undefined,
        fetchCredentials: "include",
      }),

      HttpAuth.fetch(host, "session", {
        auth: "bearer",
        bearerToken: "bearer-token",
        baseUrl: CURRENT_ORIGIN,
      }),
      HttpAuth.expectSuccess(UNAUTHENTICATED_SESSION),
      HttpAuth.expectLastCall({
        requestCount: 1,
        authorizationHeader: "Bearer bearer-token",
        fetchCredentials: undefined,
      }),
    );
  });

  it.effect("falls back from 404 media WS ticket to legacy websocket-ticket", () => {
    const host = HttpAuth.host("env-http-media-ticket", {
      httpBaseUrl: CURRENT_ORIGIN,
    });

    return Story.make({
      name: "media-ws-ticket-404-fallback",
      hosts: [host],
    })(
      HttpAuth.respond(host, "media-ticket", {
        kind: "status",
        status: 404,
        body: { message: "Not Found" },
      }),
      HttpAuth.fetch(host, "device-hub", { hubBasePath: "/api/preview-stream" }),
      HttpAuth.expectSuccess({ query: { wsTicket: "ws-ticket-1" } }, { match: true }),
      HttpAuth.expectLastCall({
        urls: [
          `${CURRENT_ORIGIN}/api/auth/websocket-ticket/media`,
          `${CURRENT_ORIGIN}/api/auth/websocket-ticket`,
        ],
      }),
    );
  });

  it.effect(
    "aborts hung session requests at 1s timeout while allowing 20s stalls on thread history pages",
    () => {
      const host = HttpAuth.host("env-http-timeouts", {
        httpBaseUrl: CURRENT_ORIGIN,
      });

      return Story.make({
        name: "session-timeout-and-history-stall",
        hosts: [host],
      })(
        // Hung bearer session request aborts on 1s timeout, retries once, and succeeds after 1.5s.
        HttpAuth.respond(host, "session", { kind: "hang-first-gate-second" }),
        HttpAuth.startFetch("slow-session", host, "session", {
          auth: "bearer",
          bearerToken: "bearer-token",
          baseUrl: CURRENT_ORIGIN,
          timeoutMs: 1_000,
        }),
        HttpAuth.awaitRequest(host, "session"),
        Story.advance("1 second"),
        HttpAuth.awaitRequest(host, "session", {
          racePending: { name: "slow-session", expect: "sent" },
        }),
        Story.advance("1500 millis"),
        HttpAuth.releaseGate(host, "session"),
        HttpAuth.awaitPending("slow-session"),
        HttpAuth.expectSuccess(SESSION),
        HttpAuth.expectLastCall({ abortedFlags: [true, false] }),

        // Older thread history page has no premature timeout across a 20s stall.
        HttpAuth.respond(host, "thread-history", { kind: "gate-then-ok" }),
        HttpAuth.startFetch("slow-history", host, "thread-history"),
        HttpAuth.awaitRequest(host, "thread-history"),
        Story.advance("20 seconds"),
        HttpAuth.releaseGate(host, "thread-history"),
        HttpAuth.awaitPending("slow-history"),
        HttpAuth.expectSuccess(THREAD_HISTORY),
        HttpAuth.expectLastCall({ requestCount: 1, abortedFlags: [false] }),
        Story.settle(10),
      );
    },
  );

  it.effect("loads a bounded thread snapshot through ThreadSnapshotLoader", () => {
    const host = HttpAuth.host("env-http-thread-snapshot", { httpBaseUrl: CURRENT_ORIGIN });

    return Story.make({ name: "thread-snapshot-loader", hosts: [host] })(
      HttpAuth.respond(host, "bounded-thread", { kind: "ok" }),
      HttpAuth.fetch(host, "thread-snapshot"),
      HttpAuth.expectSuccess({
        _tag: "present",
        snapshot: { ...THREAD, latestLocalTurnOrdinal: BOUNDED_THREAD.latestLocalTurnOrdinal },
        history: {
          historyCursor: BOUNDED_THREAD.historyCursor,
          hasMoreHistory: true,
          latestLocalTurnOrdinal: BOUNDED_THREAD.latestLocalTurnOrdinal,
        },
      }),
      HttpAuth.expectLastCall({ requestCount: 1 }),
    );
  });

  it.effect("triggers checkHttpOrigin on bearer network error but not on HTTP 500", () => {
    const bearerHost = HttpAuth.host("env-http-origin-bearer", {
      label: "Bearer host",
      httpBaseUrl: CURRENT_ORIGIN,
    });

    return Story.make({ name: "http-origin-check-bearer", hosts: [bearerHost] })(
      Story.Client.registerBearer(bearerHost),
      Story.Client.awaitConnected(bearerHost, { minGeneration: 1 }),

      HttpAuth.markDescriptors(bearerHost),
      HttpAuth.respond(bearerHost, "session", {
        kind: "status",
        status: 500,
        body: { message: "boom" },
      }),
      HttpAuth.fetch(bearerHost, "session", {
        auth: "current-prepared",
        inRegistry: true,
        timeoutMs: 1_000,
      }),
      HttpAuth.expectFailure({ _tag: "RemoteEnvironmentAuthUndeclaredStatusError" }),
      Story.settle(),
      HttpAuth.expectDescriptorChecks(bearerHost, 0),

      HttpAuth.respond(bearerHost, "session", null),
      Story.Host.configure(bearerHost, "enable httpNetworkError", (h) => {
        h.endpointBehavior().httpNetworkError = true;
      }),
      HttpAuth.fetch(bearerHost, "session", {
        auth: "current-prepared",
        inRegistry: true,
        timeoutMs: 1_000,
      }),
      HttpAuth.expectFailure({ _tag: "RemoteEnvironmentAuthFetchError" }),
      Story.settle(),
      Story.Host.configure(bearerHost, "disable httpNetworkError", (h) => {
        h.endpointBehavior().httpNetworkError = false;
      }),
      HttpAuth.expectDescriptorChecks(bearerHost, 1),
    );
  });

  it.effect("bounds detached checkHttpOrigin EnvironmentRegistry lease lookups at 5s", () => {
    const bearerHost = HttpAuth.host("env-http-detached-lease", {
      label: "Bearer host",
      httpBaseUrl: CURRENT_ORIGIN,
    });

    return Story.make({ name: "http-detached-registry-lease-bound", hosts: [bearerHost] })(
      Story.Client.registerBearer(bearerHost),
      Story.Client.awaitConnected(bearerHost, { minGeneration: 1 }),

      // Control: detached HTTP timeout runs checkHttpOrigin when registry lock releases within 5s.
      HttpAuth.markDescriptors(bearerHost),
      HttpAuth.holdRegistryLock(bearerHost),
      Story.Host.setHttpSilent(bearerHost, true),
      HttpAuth.startFetch("detached-control", bearerHost, "detached-session", { timeoutMs: 1_000 }),
      Story.advance("1 second"),
      HttpAuth.awaitPending("detached-control"),
      HttpAuth.expectFailure({ _tag: "RemoteEnvironmentAuthTimeoutError" }),
      Story.Host.setHttpSilent(bearerHost, false),
      HttpAuth.releaseRegistryLock(),
      Story.settle(8),
      HttpAuth.expectDescriptorChecks(bearerHost, 1),

      // Clear the supervisor's 5s HTTP_ORIGIN_CHECK_COOLDOWN_MS before verifying the 5s lease bound.
      Story.advance("6 seconds"),
      Story.settle(4),
      HttpAuth.markDescriptors(bearerHost),
      HttpAuth.holdRegistryLock(bearerHost),
      Story.Host.setHttpSilent(bearerHost, true),
      HttpAuth.startFetch("detached-bounded", bearerHost, "detached-session", { timeoutMs: 1_000 }),
      Story.advance("1 second"),
      HttpAuth.awaitPending("detached-bounded"),
      HttpAuth.expectFailure({ _tag: "RemoteEnvironmentAuthTimeoutError" }),
      Story.Host.setHttpSilent(bearerHost, false),
      Story.advance("5 seconds"),
      Story.settle(6),
      HttpAuth.releaseRegistryLock(),
      Story.settle(8),
      HttpAuth.expectDescriptorChecks(bearerHost, 0),
    );
  });
});
