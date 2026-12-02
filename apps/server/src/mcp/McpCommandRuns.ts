/**
 * Issue #35: the commands outside MCP clients are running, by client session and Thread, so a
 * client can stop its own and revoking the client (or its approver's sign-in) stops them all.
 */
import * as Context from "effect/Context";
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Ref from "effect/Ref";
import * as Stream from "effect/Stream";

import * as SessionStore from "../auth/SessionStore.ts";

export type RunEnd = "stopped" | "revoked";

interface Run {
  readonly sessionId: string;
  readonly threadId: string;
  readonly end: Deferred.Deferred<RunEnd>;
}

export class McpCommandRuns extends Context.Service<
  McpCommandRuns,
  {
    /** Runs `effect` as a command of `sessionId` in `threadId`, until it ends or is stopped. */
    readonly track: <A, E, R>(
      run: { readonly sessionId: string; readonly threadId: string },
      effect: Effect.Effect<A, E, R>,
    ) => Effect.Effect<
      { readonly _tag: "done"; readonly value: A } | { readonly _tag: RunEnd },
      E,
      R
    >;
    /** Stops the session's commands in the Thread; how many were running. */
    readonly stop: (run: {
      readonly sessionId: string;
      readonly threadId: string;
    }) => Effect.Effect<number>;
    /** Stops every command of the session: it was revoked or ended. */
    readonly revoke: (sessionId: string) => Effect.Effect<number>;
  }
>()("t3/mcp/McpCommandRuns") {}

export const make = Effect.gen(function* () {
  const runs = yield* Ref.make<ReadonlySet<Run>>(new Set());

  const endWhere = (matches: (run: Run) => boolean, end: RunEnd) =>
    Ref.get(runs).pipe(
      Effect.flatMap((current) => {
        const ending = [...current].filter(matches);
        return Effect.forEach(ending, (run) => Deferred.succeed(run.end, end), {
          discard: true,
        }).pipe(Effect.as(ending.length));
      }),
    );

  const track: McpCommandRuns["Service"]["track"] = Effect.fn("McpCommandRuns.track")(
    function* (target, effect) {
      const run: Run = { ...target, end: yield* Deferred.make<RunEnd>() };
      yield* Ref.update(runs, (current) => new Set([...current, run]));
      return yield* Effect.raceFirst(
        effect.pipe(Effect.map((value) => ({ _tag: "done" as const, value }))),
        Deferred.await(run.end).pipe(Effect.map((end) => ({ _tag: end }))),
      ).pipe(
        Effect.ensuring(
          Ref.update(runs, (current) => new Set([...current].filter((other) => other !== run))),
        ),
      );
    },
  );
  const stop: McpCommandRuns["Service"]["stop"] = Effect.fn("McpCommandRuns.stop")(
    ({ sessionId, threadId }) =>
      endWhere((run) => run.sessionId === sessionId && run.threadId === threadId, "stopped"),
  );
  const revoke: McpCommandRuns["Service"]["revoke"] = Effect.fn("McpCommandRuns.revoke")(
    (sessionId) => endWhere((run) => run.sessionId === sessionId, "revoked"),
  );
  return McpCommandRuns.of({ track, stop, revoke });
});

/** Revoking a client session publishes its removal; its commands stop with it. */
export const layer = Layer.effect(
  McpCommandRuns,
  Effect.gen(function* () {
    const service = yield* make;
    const sessions = yield* SessionStore.SessionStore;
    yield* sessions.streamChanges.pipe(
      Stream.runForEach((change) =>
        change.type === "clientRemoved" ? service.revoke(change.sessionId) : Effect.void,
      ),
      Effect.forkScoped,
    );
    return service;
  }),
);

/** Without sessions (tests): only `stop` and `revoke` end a command. */
export const layerTest = Layer.effect(McpCommandRuns, make);
