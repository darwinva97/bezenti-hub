/**
 * Who is in an Organization and with which Role. Each write and the session changes it causes
 * commit in one transaction; once committed, the affected Users' open connections close, so
 * their clients reload exactly what they may still see.
 */
import type {
  AuditAction,
  ChangeMemberRoleResult,
  MemberList,
  MemberResetLink,
  SpaceDirectoryView,
  SpaceId,
  SpaceRole,
  UserId,
} from "@t3tools/contracts";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import * as SqlClient from "effect/sql/SqlClient";

import * as AuditLog from "../audit/AuditLog.ts";
import * as GroupSync from "../auth/GroupSync.ts";
import * as UserDirectory from "../auth/UserDirectory.ts";
import * as SpaceDirectory from "./SpaceDirectory.ts";

/** Refused, or the Organization is missing or hidden from the actor (alike). */
export class MembershipRefusedError extends Schema.TaggedError<MembershipRefusedError>()(
  "MembershipRefusedError",
  { reason: Schema.String },
) {
  override get message(): string {
    return this.reason;
  }
}

export class MembershipStorageError extends Schema.TaggedError<MembershipStorageError>()(
  "MembershipStorageError",
  { cause: Schema.Defect() },
) {
  override get message(): string {
    return "Failed to read or write Memberships.";
  }
}

type MembershipError = MembershipRefusedError | MembershipStorageError;

export class MembershipService extends Context.Service<
  MembershipService,
  {
    readonly list: (actor: UserId, spaceId: SpaceId) => Effect.Effect<MemberList, MembershipError>;
    /** A new Admin who signs in with only a password is signed out until they add a second factor. */
    readonly changeRole: (input: {
      readonly actor: UserId;
      readonly spaceId: SpaceId;
      readonly userId: UserId;
      readonly role: SpaceRole;
    }) => Effect.Effect<ChangeMemberRoleResult, MembershipError>;
    /** What they created stays in the Organization. */
    readonly remove: (input: {
      readonly actor: UserId;
      readonly spaceId: SpaceId;
      readonly userId: UserId;
    }) => Effect.Effect<MemberList, MembershipError>;
    /** What they created stays in the Organization. */
    readonly leave: (
      actor: UserId,
      spaceId: SpaceId,
    ) => Effect.Effect<SpaceDirectoryView, MembershipError>;
    /**
     * Makes the Owner an Admin of the Organization, new there or raised from another Role: an Admin
     * asking for their help, or the Owner joining. None of the Owner's sessions end.
     */
    readonly addOwner: (
      actor: UserId,
      spaceId: SpaceId,
    ) => Effect.Effect<MemberList, MembershipError>;
    readonly issueResetLink: (input: {
      readonly actor: UserId;
      readonly spaceId: SpaceId;
      readonly userId: UserId;
    }) => Effect.Effect<MemberResetLink, MembershipError>;
    /**
     * Ticket 05: applies `planGroupSync`'s changes, one audit entry each (actor `system`), with no
     * policy check: the Owner's mappings and the verified token decide. Run it in the sign-in's
     * transaction (a promotion ends weak Keycloak access there), then `afterCommit`.
     */
    readonly applyGroupSync: (input: {
      readonly userId: UserId;
      readonly changes: ReadonlyArray<GroupSync.GroupChange>;
    }) => Effect.Effect<
      { readonly changed: boolean; readonly afterCommit: Effect.Effect<void> },
      MembershipStorageError
    >;
  }
>()("t3/spaces/MembershipService") {}

const NOT_FOUND = "That Organization does not exist.";

const make = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  const spaces = yield* SpaceDirectory.SpaceDirectory;
  const users = yield* UserDirectory.UserDirectory;
  const audit = yield* AuditLog.AuditLog;
  const recordIn = <A extends AuditAction>(
    spaceId: SpaceId,
    entry: Omit<AuditLog.AuditRecord<A>, "spaceId">,
  ) =>
    audit.record({ ...entry, spaceId } as AuditLog.AuditRecord).pipe(Effect.mapError(storageError));

  const storageError = (cause: unknown) => new MembershipStorageError({ cause });
  const refused = (reason: string) => new MembershipRefusedError({ reason });
  /** A hidden Organization is refused exactly like a missing one. */
  const refusal = (
    error:
      | SpaceDirectory.SpaceAccessDeniedError
      | SpaceDirectory.SpaceNotFoundError
      | SpaceDirectory.SpaceDirectoryStorageError,
  ): MembershipError => {
    switch (error._tag) {
      case "SpaceAccessDeniedError":
        return refused(error.message);
      case "SpaceNotFoundError":
        return refused(NOT_FOUND);
      case "SpaceDirectoryStorageError":
        return storageError(error);
    }
  };

  /**
   * Runs the writes in one transaction. Once it committed, and only if `changed` says something
   * did, tells the Users' connections.
   */
  const commit = <A>(
    userIds: ReadonlyArray<UserId>,
    writes: Effect.Effect<A, MembershipError | SpaceDirectory.SpaceDirectoryStorageError>,
    changed: (result: A) => boolean,
  ) =>
    sql.withTransaction(writes).pipe(
      Effect.mapError((error): MembershipError =>
        error._tag === "MembershipRefusedError" || error._tag === "MembershipStorageError"
          ? error
          : storageError(error),
      ),
      Effect.tap((result) => (changed(result) ? spaces.membershipsChanged(userIds) : Effect.void)),
    );

  const list: MembershipService["Service"]["list"] = Effect.fn("MembershipService.list")(
    function* (actor, spaceId) {
      return yield* spaces.members(actor, spaceId).pipe(Effect.mapError(refusal));
    },
  );

  const memberOrFail = (actor: UserId, spaceId: SpaceId, userId: UserId) =>
    list(actor, spaceId).pipe(
      Effect.flatMap((listed) => {
        const member = listed.members.find((candidate) => candidate.userId === userId);
        return member === undefined
          ? Effect.fail(storageError("membership vanished after the change"))
          : Effect.succeed(member);
      }),
    );

  const changeRole: MembershipService["Service"]["changeRole"] = Effect.fn(
    "MembershipService.changeRole",
  )(function* ({ actor, spaceId, userId, role }) {
    if (actor === userId) {
      return yield* new MembershipRefusedError({
        reason: "You can't change your own Role. Ask the Owner, or leave the Organization.",
      });
    }
    // The check and the writes share one transaction, so a concurrent change cannot slip between.
    const outcome = yield* commit(
      [userId],
      Effect.gen(function* () {
        const current = yield* spaces
          .authorizeMembership({
            actor,
            action: "membership.changeRole",
            spaceId,
            target: userId,
            nextRole: role,
          })
          .pipe(Effect.mapError(refusal));
        const unchanged = {
          changed: false,
          pendingAdmin: false,
          signedOut: false,
          afterCommit: Effect.void,
        };
        if (current === role) return unchanged;
        yield* spaces.setRole({ spaceId, userId, role });
        yield* recordIn(spaceId, {
          actor: AuditLog.userActor(actor),
          action: "membership.changeRole",
          target: { kind: "user", id: userId },
          detail: { from: current, to: role },
        });
        // Admin rights need a passkey or an authenticator app; until then they act as a Member.
        // A Keycloak User's sign-ins without a strong factor end (ticket 06).
        const promotion =
          role === "admin"
            ? yield* users.onPromotedToAdmin(userId).pipe(Effect.mapError(storageError))
            : { pending: false, signedOut: false, afterCommit: Effect.void };
        return {
          changed: true,
          pendingAdmin: promotion.pending,
          signedOut: promotion.signedOut,
          afterCommit: promotion.afterCommit,
        };
      }),
      (result) => result.changed,
    );
    // Their ended sessions' sockets close once the change is committed.
    yield* outcome.afterCommit;
    return {
      member: yield* memberOrFail(actor, spaceId, userId),
      pendingAdmin: outcome.pendingAdmin,
      signedOut: outcome.signedOut,
    };
  });

  const remove: MembershipService["Service"]["remove"] = Effect.fn("MembershipService.remove")(
    function* ({ actor, spaceId, userId }) {
      if (actor === userId) {
        return yield* new MembershipRefusedError({
          reason: "To remove yourself, leave the Organization.",
        });
      }
      yield* commit(
        [userId],
        spaces
          .authorizeMembership({ actor, action: "membership.remove", spaceId, target: userId })
          .pipe(
            Effect.mapError(refusal),
            Effect.andThen(spaces.removeMembership({ spaceId, userId })),
            Effect.tap((removed) =>
              removed
                ? recordIn(spaceId, {
                    actor: AuditLog.userActor(actor),
                    action: "membership.remove",
                    target: { kind: "user", id: userId },
                  })
                : Effect.void,
            ),
          ),
        (removed) => removed,
      );
      return yield* list(actor, spaceId);
    },
  );

  const leave: MembershipService["Service"]["leave"] = Effect.fn("MembershipService.leave")(
    function* (actor, spaceId) {
      yield* commit(
        [actor],
        spaces
          .authorizeMembership({ actor, action: "membership.leave", spaceId, target: actor })
          .pipe(
            // Not a Member: nothing to leave. A Membership a Keycloak group gives is left by
            // leaving the group (ticket 05).
            Effect.mapError((error) =>
              error._tag === "SpaceAccessDeniedError" && error.reason !== "managed-by-keycloak"
                ? refused("You're not in this Organization.")
                : refusal(error),
            ),
            Effect.andThen(spaces.removeMembership({ spaceId, userId: actor })),
            Effect.tap((removed) =>
              removed
                ? recordIn(spaceId, {
                    actor: AuditLog.userActor(actor),
                    action: "membership.leave",
                    target: { kind: "user", id: actor },
                  })
                : Effect.void,
            ),
          ),
        (removed) => removed,
      );
      return yield* spaces.view(actor).pipe(Effect.mapError(storageError));
    },
  );

  const addOwner: MembershipService["Service"]["addOwner"] = Effect.fn(
    "MembershipService.addOwner",
  )(function* (actor, spaceId) {
    const ownerId = yield* sql
      .withTransaction(
        Effect.gen(function* () {
          const owner = yield* spaces
            .authorizeAddOwner(actor, spaceId)
            .pipe(Effect.mapError(refusal));
          if (owner.role === "admin") {
            return yield* refused("The Owner is already an Admin of this Organization.");
          }
          yield* (
            owner.role === undefined
              ? spaces.addMembership({ spaceId, userId: owner.ownerId, role: "admin" })
              : spaces.setRole({ spaceId, userId: owner.ownerId, role: "admin" })
          ).pipe(Effect.mapError(storageError));
          yield* recordIn(spaceId, {
            actor: AuditLog.userActor(actor),
            action: "membership.addOwner",
            target: { kind: "user", id: owner.ownerId },
            detail: owner.role === undefined ? {} : { from: owner.role },
          });
          return owner.ownerId;
        }),
      )
      .pipe(Effect.catchTags({ SqlError: (cause) => Effect.fail(storageError(cause)) }));
    yield* spaces.membershipsChanged([ownerId]);
    return yield* list(actor, spaceId);
  });

  const issueResetLink: MembershipService["Service"]["issueResetLink"] = Effect.fn(
    "MembershipService.issueResetLink",
  )(function* ({ actor, spaceId, userId }) {
    if (actor === userId) {
      return yield* new MembershipRefusedError({
        reason: "Change your own sign-in under Settings → Access.",
      });
    }
    // The check, the link and its entry commit together.
    const link = yield* sql
      .withTransaction(
        Effect.gen(function* () {
          yield* spaces
            .authorizeMembership({ actor, action: "membership.resetLink", spaceId, target: userId })
            .pipe(Effect.mapError(refusal));
          const issued = yield* users
            .issueResetLink({ userId, createdBy: actor })
            .pipe(Effect.mapError(storageError));
          if (Option.isNone(issued)) {
            return yield* new MembershipRefusedError({ reason: "This account cannot sign in." });
          }
          yield* recordIn(spaceId, {
            actor: AuditLog.userActor(actor),
            action: "membership.resetLink",
            target: { kind: "user", id: userId },
          });
          return issued.value;
        }),
      )
      .pipe(Effect.catchTags({ SqlError: (cause) => Effect.fail(storageError(cause)) }));
    return link;
  });

  const system: AuditLog.AuditActor = { source: "system" };

  const applyGroupSync: MembershipService["Service"]["applyGroupSync"] = Effect.fn(
    "MembershipService.applyGroupSync",
  )(function* ({ userId, changes }) {
    const target = { kind: "user", id: userId } as const;
    const groupOf = (group: string | null) => (group === null ? {} : { keycloakGroup: group });
    let changed = false;
    let promoted = false;
    for (const change of changes) {
      const { spaceId } = change;
      switch (change.kind) {
        case "add": {
          const added = yield* spaces
            .addMembership({ spaceId, userId, role: change.role, keycloakGroup: change.group })
            .pipe(Effect.mapError(storageError));
          if (!added) break;
          yield* recordIn(spaceId, {
            actor: system,
            action: "membership.add",
            target,
            detail: { role: change.role, keycloakGroup: change.group },
          });
          break;
        }
        case "changeRole":
        case "manage": {
          if (change.from !== change.to) {
            yield* spaces
              .setRole({ spaceId, userId, role: change.to })
              .pipe(Effect.mapError(storageError));
          }
          yield* spaces
            .setKeycloakManaged({ spaceId, userId, keycloakGroup: change.group })
            .pipe(Effect.mapError(storageError));
          yield* recordIn(spaceId, {
            actor: system,
            action: "membership.changeRole",
            target,
            detail: {
              from: change.from,
              to: change.to,
              keycloakGroup: change.group,
              ...(change.kind === "manage" ? { managed: "keycloak" } : {}),
            },
          });
          break;
        }
        case "remove": {
          const removed = yield* spaces
            .removeMembership({ spaceId, userId })
            .pipe(Effect.mapError(storageError));
          if (!removed) break;
          yield* recordIn(spaceId, {
            actor: system,
            action: "membership.remove",
            target,
            detail: groupOf(change.group),
          });
          break;
        }
        case "release": {
          yield* spaces
            .setKeycloakManaged({ spaceId, userId, keycloakGroup: null })
            .pipe(Effect.mapError(storageError));
          yield* recordIn(spaceId, {
            actor: system,
            action: "membership.changeRole",
            target,
            detail: {
              from: change.role,
              to: change.role,
              managed: "manual",
              ...groupOf(change.group),
            },
          });
          break;
        }
        case "relabel":
          // Only which of their groups names it: nothing anyone may do changes, so no entry.
          yield* spaces
            .setKeycloakManaged({ spaceId, userId, keycloakGroup: change.group })
            .pipe(Effect.mapError(storageError));
          // What they may see or do is the same: their connections need not reload.
          continue;
      }
      changed = true;
      if (GroupSync.promotesToAdmin(change)) promoted = true;
    }
    // A group that makes them an Admin is a promotion (ticket 06): their weak Keycloak sign-ins,
    // and the apps and pairing links no sign-in vouches for, end with it.
    const ended = promoted
      ? yield* users.endWeakKeycloakLogins(userId).pipe(Effect.mapError(storageError))
      : { afterCommit: Effect.void };
    return {
      changed,
      afterCommit: changed
        ? spaces.membershipsChanged([userId]).pipe(Effect.andThen(ended.afterCommit))
        : ended.afterCommit,
    };
  });

  return MembershipService.of({
    list,
    changeRole,
    remove,
    leave,
    addOwner,
    issueResetLink,
    applyGroupSync,
  });
});

export const layer = Layer.effect(MembershipService, make).pipe(Layer.provide(AuditLog.layer));
