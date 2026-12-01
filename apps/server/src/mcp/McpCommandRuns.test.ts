import { expect, it } from "@effect/vitest";
import { AuthSessionId } from "@t3tools/contracts";
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as Layer from "effect/Layer";
import * as Queue from "effect/Queue";
import * as Stream from "effect/Stream";

import * as SessionStore from "../auth/SessionStore.ts";
import * as McpCommandRuns from "./McpCommandRuns.ts";

it.effect("revoking a client session stops its commands, and only its", () =>
  Effect.gen(function* () {
    const changes = yield* Queue.unbounded<SessionStore.SessionCredentialChange>();
    yield* Effect.gen(function* () {
      const runs = yield* McpCommandRuns.McpCommandRuns;
      const stoppedShell = yield* Deferred.make<void>();
      const startedA = yield* Deferred.make<void>();
      const startedB = yield* Deferred.make<void>();
      // A command runs once tracked, and never ends by itself; its shell closes when stopped.
      const forever = (started: Deferred.Deferred<void>) =>
        Deferred.succeed(started, undefined).pipe(
          Effect.andThen(Effect.never),
          Effect.onInterrupt(() => Deferred.succeed(stoppedShell, undefined)),
        );
      const revoked = yield* runs
        .track({ sessionId: "session:a", threadId: "thread:1" }, forever(startedA))
        .pipe(Effect.forkChild);
      const other = yield* runs
        .track(
          { sessionId: "session:b", threadId: "thread:1" },
          Deferred.succeed(startedB, undefined).pipe(Effect.andThen(Effect.never)),
        )
        .pipe(Effect.forkChild);
      yield* Deferred.await(startedA);
      yield* Deferred.await(startedB);

      yield* Queue.offer(changes, {
        type: "clientRemoved",
        sessionId: AuthSessionId.make("session:a"),
      });
      expect(yield* Fiber.join(revoked)).toEqual({ _tag: "revoked" });
      yield* Deferred.await(stoppedShell);

      // The other session's command still runs until it is stopped in its Thread.
      expect(yield* runs.stop({ sessionId: "session:b", threadId: "thread:2" })).toBe(0);
      expect(yield* runs.stop({ sessionId: "session:b", threadId: "thread:1" })).toBe(1);
      expect(yield* Fiber.join(other)).toEqual({ _tag: "stopped" });
    }).pipe(
      Effect.provide(
        McpCommandRuns.layer.pipe(
          Layer.provide(
            Layer.mock(SessionStore.SessionStore)({
              cookieName: "t3_session",
              legacyCookieName: undefined,
              previewOrigin: undefined,
              streamChanges: Stream.fromQueue(changes),
            }),
          ),
        ),
      ),
    );
  }),
);
