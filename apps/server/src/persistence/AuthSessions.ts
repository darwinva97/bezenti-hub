import * as Context from "effect/Context";
import * as NodeSqliteClient from "@t3tools/shared/nodeSqliteClient";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import * as SqlClient from "effect/sql/SqlClient";
import * as SqlSchema from "effect/sql/SqlSchema";

import {
  AuthClientMetadataDeviceType,
  AuthEnvironmentScopes,
  AuthSessionId,
  ServerAuthSessionMethod,
  UserId,
} from "@t3tools/contracts";

import {
  type AuthSessionRepositoryError,
  PersistenceDecodeError,
  type PersistenceErrorCorrelation,
  PersistenceSqlError,
} from "./Errors.ts";

export const AuthSessionClientMetadataRecord = Schema.Struct({
  label: Schema.NullOr(Schema.String),
  ipAddress: Schema.NullOr(Schema.String),
  userAgent: Schema.NullOr(Schema.String),
  deviceType: AuthClientMetadataDeviceType,
  os: Schema.NullOr(Schema.String),
  browser: Schema.NullOr(Schema.String),
});
export type AuthSessionClientMetadataRecord = typeof AuthSessionClientMetadataRecord.Type;

export const AuthSessionRecord = Schema.Struct({
  sessionId: AuthSessionId,
  subject: Schema.String,
  userId: Schema.NullOr(UserId),
  scopes: AuthEnvironmentScopes,
  method: ServerAuthSessionMethod,
  client: AuthSessionClientMetadataRecord,
  issuedAt: Schema.DateTimeUtcFromString,
  expiresAt: Schema.DateTimeUtcFromString,
  sliding: Schema.Boolean,
  lastConnectedAt: Schema.NullOr(Schema.DateTimeUtcFromString),
  revokedAt: Schema.NullOr(Schema.DateTimeUtcFromString),
  /** The Keycloak sign-in the session comes from, directly or inherited (ticket 07). */
  identityLoginId: Schema.NullOr(Schema.String),
  /** When that sign-in was last re-checked with Keycloak (ticket 07; by id only). */
  identityLoginCheckedAt: Schema.NullOr(Schema.DateTimeUtcFromString),
});
export type AuthSessionRecord = typeof AuthSessionRecord.Type;

export const CreateAuthSessionInput = Schema.Struct({
  sessionId: AuthSessionId,
  subject: Schema.String,
  userId: Schema.NullOr(UserId),
  scopes: AuthEnvironmentScopes,
  method: ServerAuthSessionMethod,
  client: AuthSessionClientMetadataRecord,
  issuedAt: Schema.DateTimeUtcFromString,
  expiresAt: Schema.DateTimeUtcFromString,
  /** Each use moves expiresAt to the session lifetime from now. */
  sliding: Schema.optionalKey(Schema.Boolean),
  /** The Keycloak sign-in this session comes from (ticket 02); it ends with it (ticket 07). */
  identityLoginId: Schema.optionalKey(Schema.String),
  /**
   * Ticket 08: handed out by the Hub's shell (`t3 auth session issue`, `t3 pair`), so turning
   * local sign-in off for everyone but the Owner leaves it.
   */
  issuedByShell: Schema.optionalKey(Schema.Boolean),
  /** The DPoP key the session is bound to, so a media ticket's stream follows its renewals. */
  proofKeyThumbprint: Schema.optionalKey(Schema.String),
});
export type CreateAuthSessionInput = typeof CreateAuthSessionInput.Type;

export const CreateReplacingActiveAuthSessionInput = Schema.Struct({
  session: CreateAuthSessionInput,
  revokedAt: Schema.DateTimeUtcFromString,
  replaceSessionId: Schema.optionalKey(AuthSessionId),
});
export type CreateReplacingActiveAuthSessionInput =
  typeof CreateReplacingActiveAuthSessionInput.Type;

export const GetAuthSessionByIdInput = Schema.Struct({
  sessionId: AuthSessionId,
});
export type GetAuthSessionByIdInput = typeof GetAuthSessionByIdInput.Type;

export const ListActiveAuthSessionsInput = Schema.Struct({
  now: Schema.DateTimeUtcFromString,
  connectedSessionIds: Schema.optionalKey(Schema.Array(AuthSessionId)),
});
export type ListActiveAuthSessionsInput = typeof ListActiveAuthSessionsInput.Type;

export const RevokeAuthSessionInput = Schema.Struct({
  sessionId: AuthSessionId,
  revokedAt: Schema.DateTimeUtcFromString,
});
export type RevokeAuthSessionInput = typeof RevokeAuthSessionInput.Type;

export const ExtendAuthSessionInput = Schema.Struct({
  sessionId: AuthSessionId,
  expiresAt: Schema.DateTimeUtcFromString,
  now: Schema.DateTimeUtcFromString,
  /** When set, only a row whose expiry is at or before this is moved. */
  onlyIfExpiresBy: Schema.optional(Schema.DateTimeUtcFromString),
});
export type ExtendAuthSessionInput = typeof ExtendAuthSessionInput.Type;

export const RevokeOtherAuthSessionsInput = Schema.Struct({
  currentSessionId: AuthSessionId,
  revokedAt: Schema.DateTimeUtcFromString,
});
export type RevokeOtherAuthSessionsInput = typeof RevokeOtherAuthSessionsInput.Type;

export const RevokeUserAuthSessionsInput = Schema.Struct({
  userId: UserId,
  revokedAt: Schema.DateTimeUtcFromString,
  exceptSessionId: Schema.NullOr(AuthSessionId),
});
export type RevokeUserAuthSessionsInput = typeof RevokeUserAuthSessionsInput.Type;

export const RevokeUnboundSessionsInput = Schema.Struct({
  userId: UserId,
  revokedAt: Schema.DateTimeUtcFromString,
});
export type RevokeUnboundSessionsInput = typeof RevokeUnboundSessionsInput.Type;

export const RevokeLocalSessionsInput = Schema.Struct({
  revokedAt: Schema.DateTimeUtcFromString,
});
export type RevokeLocalSessionsInput = typeof RevokeLocalSessionsInput.Type;

export const RevokeIdentityLoginSessionsInput = Schema.Struct({
  loginIds: Schema.Array(Schema.String),
  revokedAt: Schema.DateTimeUtcFromString,
});
export type RevokeIdentityLoginSessionsInput = typeof RevokeIdentityLoginSessionsInput.Type;

export const RenewAuthSessionInput = Schema.Struct({
  sessionId: AuthSessionId,
  expiresAt: Schema.DateTimeUtcFromString,
  now: Schema.DateTimeUtcFromString,
});
export type RenewAuthSessionInput = typeof RenewAuthSessionInput.Type;

export const SetAuthSessionLastConnectedAtInput = Schema.Struct({
  sessionId: AuthSessionId,
  lastConnectedAt: Schema.DateTimeUtcFromString,
});
export type SetAuthSessionLastConnectedAtInput = typeof SetAuthSessionLastConnectedAtInput.Type;

export class AuthSessionRepository extends Context.Service<
  AuthSessionRepository,
  {
    readonly create: (
      input: CreateAuthSessionInput,
    ) => Effect.Effect<void, AuthSessionRepositoryError>;
    readonly createReplacingActive: (
      input: CreateReplacingActiveAuthSessionInput,
    ) => Effect.Effect<ReadonlyArray<AuthSessionId>, AuthSessionRepositoryError>;
    readonly createIfAbsent: (
      input: CreateAuthSessionInput,
    ) => Effect.Effect<void, AuthSessionRepositoryError>;
    readonly getById: (
      input: GetAuthSessionByIdInput,
    ) => Effect.Effect<Option.Option<AuthSessionRecord>, AuthSessionRepositoryError>;
    readonly listActive: (
      input: ListActiveAuthSessionsInput,
    ) => Effect.Effect<ReadonlyArray<AuthSessionRecord>, AuthSessionRepositoryError>;
    readonly revoke: (
      input: RevokeAuthSessionInput,
    ) => Effect.Effect<boolean, AuthSessionRepositoryError>;
    /** Moves a live session's expiry; false when it is revoked, expired, missing or past `onlyIfExpiresBy`. */
    readonly extend: (
      input: ExtendAuthSessionInput,
    ) => Effect.Effect<boolean, AuthSessionRepositoryError>;
    readonly revokeAllExcept: (
      input: RevokeOtherAuthSessionsInput,
    ) => Effect.Effect<ReadonlyArray<AuthSessionId>, AuthSessionRepositoryError>;
    /** Revokes every live session of one User in a single write; returns their ids. */
    readonly revokeAllForUser: (
      input: RevokeUserAuthSessionsInput,
    ) => Effect.Effect<ReadonlyArray<AuthSessionId>, AuthSessionRepositoryError>;
    /**
     * Revokes a User's live sessions born of no Keycloak sign-in (app, MCP, pairing; ticket 06:
     * nothing vouches for their strength). Only for a User whose sign-in is Keycloak alone.
     */
    readonly revokeUnboundForUser: (
      input: RevokeUnboundSessionsInput,
    ) => Effect.Effect<ReadonlyArray<AuthSessionId>, AuthSessionRepositoryError>;
    /**
     * Ticket 08: revokes the live sessions of every User but the Owner born of a local sign-in:
     * no Keycloak sign-in vouches for them and the Hub's shell did not hand them out.
     */
    readonly revokeLocalForNonOwners: (
      input: RevokeLocalSessionsInput,
    ) => Effect.Effect<ReadonlyArray<AuthSessionId>, AuthSessionRepositoryError>;
    /** Revokes the live sessions born of these Keycloak sign-ins (Keycloak sign-in, ticket 06). */
    readonly revokeForIdentityLogins: (
      input: RevokeIdentityLoginSessionsInput,
    ) => Effect.Effect<ReadonlyArray<AuthSessionId>, AuthSessionRepositoryError>;
    readonly setLastConnectedAt: (
      input: SetAuthSessionLastConnectedAtInput,
    ) => Effect.Effect<void, AuthSessionRepositoryError>;
    /** The DPoP key a session was issued for, if it has one. */
    readonly getProofKeyThumbprint: (
      input: GetAuthSessionByIdInput,
    ) => Effect.Effect<Option.Option<string>, AuthSessionRepositoryError>;
    /** Moves a live sliding session's expiry; false when it is gone, revoked or already expired. */
    readonly renew: (
      input: RenewAuthSessionInput,
    ) => Effect.Effect<boolean, AuthSessionRepositoryError>;
  }
>()("t3/persistence/AuthSessions/AuthSessionRepository") {}

const AuthSessionDbRow = Schema.Struct({
  sessionId: AuthSessionId,
  subject: Schema.String,
  userId: Schema.NullOr(UserId),
  scopes: Schema.fromJsonString(AuthEnvironmentScopes),
  method: ServerAuthSessionMethod,
  clientLabel: Schema.NullOr(Schema.String),
  clientIpAddress: Schema.NullOr(Schema.String),
  clientUserAgent: Schema.NullOr(Schema.String),
  clientDeviceType: Schema.Literals(["desktop", "mobile", "tablet", "bot", "unknown"]),
  clientOs: Schema.NullOr(Schema.String),
  clientBrowser: Schema.NullOr(Schema.String),
  issuedAt: Schema.DateTimeUtcFromString,
  expiresAt: Schema.DateTimeUtcFromString,
  sliding: Schema.BooleanFromBit,
  lastConnectedAt: Schema.NullOr(Schema.DateTimeUtcFromString),
  revokedAt: Schema.NullOr(Schema.DateTimeUtcFromString),
  identityLoginId: Schema.NullOr(Schema.String),
  identityLoginCheckedAt: Schema.NullOr(Schema.DateTimeUtcFromString),
});

const AuthSessionRawDbRow = Schema.Struct({
  sessionId: Schema.String,
  subject: Schema.Unknown,
  userId: Schema.Unknown,
  scopes: Schema.Unknown,
  method: Schema.Unknown,
  clientLabel: Schema.Unknown,
  clientIpAddress: Schema.Unknown,
  clientUserAgent: Schema.Unknown,
  clientDeviceType: Schema.Unknown,
  clientOs: Schema.Unknown,
  clientBrowser: Schema.Unknown,
  issuedAt: Schema.Unknown,
  expiresAt: Schema.Unknown,
  sliding: Schema.Unknown,
  lastConnectedAt: Schema.Unknown,
  revokedAt: Schema.Unknown,
  identityLoginId: Schema.Unknown,
  identityLoginCheckedAt: Schema.Unknown,
});

const decodeAuthSessionDbRow = Schema.decodeUnknownEffect(AuthSessionDbRow);

function toAuthSessionRecord(row: typeof AuthSessionDbRow.Type): AuthSessionRecord {
  return {
    sessionId: row.sessionId,
    subject: row.subject,
    userId: row.userId,
    scopes: row.scopes,
    method: row.method,
    client: {
      label: row.clientLabel,
      ipAddress: row.clientIpAddress,
      userAgent: row.clientUserAgent,
      deviceType: row.clientDeviceType,
      os: row.clientOs,
      browser: row.clientBrowser,
    },
    issuedAt: row.issuedAt,
    expiresAt: row.expiresAt,
    sliding: row.sliding,
    lastConnectedAt: row.lastConnectedAt,
    revokedAt: row.revokedAt,
    identityLoginId: row.identityLoginId,
    identityLoginCheckedAt: row.identityLoginCheckedAt,
  };
}

/** Ticket 07: the Keycloak sign-in a new session would come from has ended. */
export class IdentityLoginEndedError extends Schema.TaggedError<IdentityLoginEndedError>()(
  "IdentityLoginEndedError",
  { sessionId: Schema.String },
) {
  override get message(): string {
    return "The Keycloak sign-in this session would come from has ended.";
  }
}

function toPersistenceSqlOrDecodeError(
  sqlOperation: string,
  decodeOperation: string,
  correlation?: PersistenceErrorCorrelation,
) {
  return (cause: unknown): AuthSessionRepositoryError =>
    Schema.isSchemaError(cause)
      ? PersistenceDecodeError.fromSchemaError(decodeOperation, cause, correlation)
      : new PersistenceSqlError({
          operation: sqlOperation,
          ...(correlation === undefined ? {} : { correlation }),
          cause,
        });
}

/** @public */
export const make = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;

  const insertSessionRow = (ignoreExisting: boolean) =>
    SqlSchema.findAll({
      Request: CreateAuthSessionInput,
      Result: Schema.Struct({ sessionId: AuthSessionId }),
      execute: (input) =>
        sql`
        INSERT INTO auth_sessions (
          session_id,
          subject,
          user_id,
          scopes,
          method,
          client_label,
          client_ip_address,
          client_user_agent,
          client_device_type,
          client_os,
          client_browser,
          issued_at,
          expires_at,
          sliding,
          revoked_at,
          identity_login_id,
          issued_by_shell,
          proof_key_thumbprint
        )
        SELECT
          ${input.sessionId},
          ${input.subject},
          ${input.userId},
          ${JSON.stringify(input.scopes)},
          ${input.method},
          ${input.client.label},
          ${input.client.ipAddress},
          ${input.client.userAgent},
          ${input.client.deviceType},
          ${input.client.os},
          ${input.client.browser},
          ${input.issuedAt},
          ${input.expiresAt},
          ${input.sliding === true ? 1 : 0},
          NULL,
          ${input.identityLoginId ?? null},
          ${input.issuedByShell === true ? 1 : 0},
          ${input.proofKeyThumbprint ?? null}
        -- Ticket 07: a session born of a Keycloak sign-in only while that sign-in is live, so
        -- nothing approved from it outlives its end.
        WHERE ${
          input.identityLoginId === undefined
            ? sql`1`
            : sql`EXISTS (
                SELECT 1 FROM identity_logins
                WHERE login_id = ${input.identityLoginId} AND ended_at IS NULL
              )`
        }
        ${ignoreExisting ? sql`ON CONFLICT(session_id) DO NOTHING` : sql``}
        RETURNING session_id AS "sessionId"
      `,
    });
  const createSessionRow = insertSessionRow(false);
  const createSessionRowIfAbsent = insertSessionRow(true);

  const getSessionRowById = SqlSchema.findOneOption({
    Request: GetAuthSessionByIdInput,
    Result: AuthSessionRawDbRow,
    execute: ({ sessionId }) =>
      sql`
        SELECT
          session_id AS "sessionId",
          subject AS "subject",
          user_id AS "userId",
          scopes AS "scopes",
          method AS "method",
          client_label AS "clientLabel",
          client_ip_address AS "clientIpAddress",
          client_user_agent AS "clientUserAgent",
          client_device_type AS "clientDeviceType",
          client_os AS "clientOs",
          client_browser AS "clientBrowser",
          issued_at AS "issuedAt",
          expires_at AS "expiresAt",
          sliding AS "sliding",
          last_connected_at AS "lastConnectedAt",
          -- A disabled or removed User's session reads as revoked even if revoking it failed, and
          -- so does one whose Keycloak sign-in ended (ticket 07).
          COALESCE(
            revoked_at,
            (SELECT COALESCE(u.removed_at, u.disabled_at) FROM users u
              WHERE u.user_id = auth_sessions.user_id),
            (SELECT l.ended_at FROM identity_logins l
              WHERE l.login_id = auth_sessions.identity_login_id)
          ) AS "revokedAt",
          identity_login_id AS "identityLoginId",
          (SELECT l.checked_at FROM identity_logins l
            WHERE l.login_id = auth_sessions.identity_login_id) AS "identityLoginCheckedAt"
        FROM auth_sessions
        WHERE session_id = ${sessionId}
      `,
  });

  const proofKeyThumbprintRows = SqlSchema.findAll({
    Request: GetAuthSessionByIdInput,
    Result: Schema.Struct({ proofKeyThumbprint: Schema.String }),
    execute: ({ sessionId }) =>
      sql`
        SELECT proof_key_thumbprint AS "proofKeyThumbprint"
        FROM auth_sessions
        WHERE session_id = ${sessionId}
          AND proof_key_thumbprint IS NOT NULL
      `,
  });

  const revokeActiveSessionsForReplacement = SqlSchema.findAll({
    Request: CreateReplacingActiveAuthSessionInput,
    Result: Schema.Struct({ sessionId: AuthSessionId }),
    execute: ({ session, revokedAt, replaceSessionId }) =>
      sql`
        UPDATE auth_sessions
        SET revoked_at = ${revokedAt}
        WHERE ${
          replaceSessionId === undefined
            ? sql`subject = ${session.subject}`
            : sql`session_id = ${replaceSessionId}`
        }
          AND method = ${session.method}
          AND revoked_at IS NULL
          AND expires_at > ${revokedAt}
        RETURNING session_id AS "sessionId"
      `,
  });

  const listActiveSessionRows = SqlSchema.findAll({
    Request: ListActiveAuthSessionsInput,
    Result: AuthSessionRawDbRow,
    execute: ({ now, connectedSessionIds = [] }) =>
      sql`
        SELECT
          session_id AS "sessionId",
          subject AS "subject",
          user_id AS "userId",
          scopes AS "scopes",
          method AS "method",
          client_label AS "clientLabel",
          client_ip_address AS "clientIpAddress",
          client_user_agent AS "clientUserAgent",
          client_device_type AS "clientDeviceType",
          client_os AS "clientOs",
          client_browser AS "clientBrowser",
          issued_at AS "issuedAt",
          expires_at AS "expiresAt",
          sliding AS "sliding",
          last_connected_at AS "lastConnectedAt",
          revoked_at AS "revokedAt",
          identity_login_id AS "identityLoginId",
          NULL AS "identityLoginCheckedAt"
        FROM auth_sessions
        WHERE revoked_at IS NULL
          AND (expires_at > ${now} OR ${sql.in("session_id", connectedSessionIds)})
        ORDER BY issued_at DESC, session_id DESC
      `,
  });

  const setLastConnectedAtRow = SqlSchema.void({
    Request: SetAuthSessionLastConnectedAtInput,
    execute: ({ sessionId, lastConnectedAt }) =>
      sql`
        UPDATE auth_sessions
        SET last_connected_at = ${lastConnectedAt}
        WHERE session_id = ${sessionId}
          AND revoked_at IS NULL
      `,
  });

  const renewSessionRows = SqlSchema.findAll({
    Request: RenewAuthSessionInput,
    Result: Schema.Struct({ sessionId: AuthSessionId }),
    execute: ({ sessionId, expiresAt, now }) =>
      sql`
        UPDATE auth_sessions
        SET expires_at = ${expiresAt}
        WHERE session_id = ${sessionId}
          AND sliding = 1
          AND revoked_at IS NULL
          AND expires_at > ${now}
          AND expires_at < ${expiresAt}
        RETURNING session_id AS "sessionId"
      `,
  });

  const revokeSessionRows = SqlSchema.findAll({
    Request: RevokeAuthSessionInput,
    Result: Schema.Struct({ sessionId: AuthSessionId }),
    execute: ({ sessionId, revokedAt }) =>
      sql`
        UPDATE auth_sessions
        SET revoked_at = ${revokedAt}
        WHERE session_id = ${sessionId}
          AND revoked_at IS NULL
        RETURNING session_id AS "sessionId"
      `,
  });

  const extendSessionRows = SqlSchema.findAll({
    Request: ExtendAuthSessionInput,
    Result: Schema.Struct({ sessionId: AuthSessionId }),
    execute: ({ sessionId, expiresAt, now, onlyIfExpiresBy }) =>
      sql`
        UPDATE auth_sessions
        SET expires_at = ${expiresAt}
        WHERE session_id = ${sessionId}
          AND revoked_at IS NULL
          AND expires_at > ${now}
          AND (${onlyIfExpiresBy ?? null} IS NULL OR expires_at <= ${onlyIfExpiresBy ?? null})
        RETURNING session_id AS "sessionId"
      `,
  });

  const revokeOtherSessionRows = SqlSchema.findAll({
    Request: RevokeOtherAuthSessionsInput,
    Result: Schema.Struct({ sessionId: AuthSessionId }),
    execute: ({ currentSessionId, revokedAt }) =>
      sql`
        UPDATE auth_sessions
        SET revoked_at = ${revokedAt}
        WHERE session_id <> ${currentSessionId}
          AND revoked_at IS NULL
        RETURNING session_id AS "sessionId"
      `,
  });

  const revokeUserSessionRows = SqlSchema.findAll({
    Request: RevokeUserAuthSessionsInput,
    Result: Schema.Struct({ sessionId: AuthSessionId }),
    execute: ({ userId, revokedAt, exceptSessionId }) =>
      sql`
        UPDATE auth_sessions
        SET revoked_at = ${revokedAt}
        WHERE user_id = ${userId}
          AND revoked_at IS NULL
          ${exceptSessionId === null ? sql`` : sql`AND session_id <> ${exceptSessionId}`}
        RETURNING session_id AS "sessionId"
      `,
  });

  const revokeAllForUser: AuthSessionRepository["Service"]["revokeAllForUser"] = (input) =>
    revokeUserSessionRows(input).pipe(
      Effect.mapError(
        toPersistenceSqlOrDecodeError(
          "AuthSessionRepository.revokeAllForUser:query",
          "AuthSessionRepository.revokeAllForUser:decodeRows",
        ),
      ),
      Effect.map((rows) => rows.map((row) => row.sessionId)),
    );

  const revokeUnboundSessionRows = SqlSchema.findAll({
    Request: RevokeUnboundSessionsInput,
    Result: Schema.Struct({ sessionId: AuthSessionId }),
    execute: ({ userId, revokedAt }) =>
      sql`
        UPDATE auth_sessions
        SET revoked_at = ${revokedAt}
        WHERE user_id = ${userId} AND revoked_at IS NULL AND identity_login_id IS NULL
        RETURNING session_id AS "sessionId"
      `,
  });

  const revokeUnboundForUser: AuthSessionRepository["Service"]["revokeUnboundForUser"] = (input) =>
    revokeUnboundSessionRows(input).pipe(
      Effect.mapError(
        toPersistenceSqlOrDecodeError(
          "AuthSessionRepository.revokeUnboundForUser:query",
          "AuthSessionRepository.revokeUnboundForUser:decodeRows",
        ),
      ),
      Effect.map((rows) => rows.map((row) => row.sessionId)),
    );

  const revokeLocalSessionRows = SqlSchema.findAll({
    Request: RevokeLocalSessionsInput,
    Result: Schema.Struct({ sessionId: AuthSessionId }),
    execute: ({ revokedAt }) =>
      sql`
        UPDATE auth_sessions
        SET revoked_at = ${revokedAt}
        WHERE revoked_at IS NULL
          AND identity_login_id IS NULL
          AND issued_by_shell = 0
          AND user_id IS NOT NULL
          AND user_id NOT IN (SELECT user_id FROM users WHERE is_owner = 1)
        RETURNING session_id AS "sessionId"
      `,
  });

  const revokeLocalForNonOwners: AuthSessionRepository["Service"]["revokeLocalForNonOwners"] = (
    input,
  ) =>
    revokeLocalSessionRows(input).pipe(
      Effect.mapError(
        toPersistenceSqlOrDecodeError(
          "AuthSessionRepository.revokeLocalForNonOwners:query",
          "AuthSessionRepository.revokeLocalForNonOwners:decodeRows",
        ),
      ),
      Effect.map((rows) => rows.map((row) => row.sessionId)),
    );

  const revokeIdentityLoginSessionRows = SqlSchema.findAll({
    Request: RevokeIdentityLoginSessionsInput,
    Result: Schema.Struct({ sessionId: AuthSessionId }),
    execute: ({ loginIds, revokedAt }) =>
      sql`
        UPDATE auth_sessions
        SET revoked_at = ${revokedAt}
        WHERE revoked_at IS NULL AND ${sql.in("identity_login_id", loginIds)}
        RETURNING session_id AS "sessionId"
      `,
  });

  const revokeForIdentityLogins: AuthSessionRepository["Service"]["revokeForIdentityLogins"] = (
    input,
  ) =>
    input.loginIds.length === 0
      ? Effect.succeed([])
      : revokeIdentityLoginSessionRows(input).pipe(
          Effect.mapError(
            toPersistenceSqlOrDecodeError(
              "AuthSessionRepository.revokeForIdentityLogins:query",
              "AuthSessionRepository.revokeForIdentityLogins:decodeRows",
            ),
          ),
          Effect.map((rows) => rows.map((row) => row.sessionId)),
        );

  /** A session that names an ended Keycloak sign-in is not written: an error, never a session. */
  const insertedOrFail = (input: CreateAuthSessionInput) =>
    createSessionRow(input).pipe(
      Effect.flatMap((rows) =>
        rows.length > 0 || input.identityLoginId === undefined
          ? Effect.void
          : Effect.fail(new IdentityLoginEndedError({ sessionId: input.sessionId })),
      ),
    );

  const create: AuthSessionRepository["Service"]["create"] = (input) =>
    insertedOrFail(input).pipe(
      Effect.mapError(
        toPersistenceSqlOrDecodeError(
          "AuthSessionRepository.create:query",
          "AuthSessionRepository.create:encodeRequest",
          { sessionId: input.sessionId },
        ),
      ),
    );

  const createReplacingActive: AuthSessionRepository["Service"]["createReplacingActive"] = (
    input,
  ) =>
    sql
      .withTransaction(
        revokeActiveSessionsForReplacement(input).pipe(
          Effect.flatMap((revokedRows) =>
            insertedOrFail(input.session).pipe(Effect.as(revokedRows.map((row) => row.sessionId))),
          ),
        ),
      )
      .pipe(
        Effect.mapError(
          toPersistenceSqlOrDecodeError(
            "AuthSessionRepository.createReplacingActive:query",
            "AuthSessionRepository.createReplacingActive:encodeRequest",
            { sessionId: input.session.sessionId },
          ),
        ),
      );

  const createIfAbsent: AuthSessionRepository["Service"]["createIfAbsent"] = (input) =>
    createSessionRowIfAbsent(input).pipe(
      Effect.asVoid,
      Effect.mapError(
        toPersistenceSqlOrDecodeError(
          "AuthSessionRepository.createIfAbsent:query",
          "AuthSessionRepository.createIfAbsent:encodeRequest",
          { sessionId: input.sessionId },
        ),
      ),
    );

  const getById: AuthSessionRepository["Service"]["getById"] = (input) =>
    getSessionRowById(input).pipe(
      NodeSqliteClient.readOnly,
      Effect.mapError(
        toPersistenceSqlOrDecodeError(
          "AuthSessionRepository.getById:query",
          "AuthSessionRepository.getById:decodeRow",
          { sessionId: input.sessionId },
        ),
      ),
      Effect.flatMap((rowOption) =>
        Option.match(rowOption, {
          onNone: () => Effect.succeedNone,
          onSome: (row) =>
            decodeAuthSessionDbRow(row).pipe(
              Effect.mapError((cause) =>
                PersistenceDecodeError.fromSchemaError(
                  "AuthSessionRepository.getById:decodeRow",
                  cause,
                  { sessionId: input.sessionId },
                ),
              ),
              Effect.map((decodedRow) => Option.some(toAuthSessionRecord(decodedRow))),
            ),
        }),
      ),
    );

  const listActive: AuthSessionRepository["Service"]["listActive"] = (input) =>
    listActiveSessionRows(input).pipe(
      NodeSqliteClient.readOnly,
      Effect.mapError(
        toPersistenceSqlOrDecodeError(
          "AuthSessionRepository.listActive:query",
          "AuthSessionRepository.listActive:decodeRows",
        ),
      ),
      Effect.flatMap((rows) =>
        Effect.forEach(rows, (row) =>
          decodeAuthSessionDbRow(row).pipe(
            Effect.mapError((cause) =>
              PersistenceDecodeError.fromSchemaError(
                "AuthSessionRepository.listActive:decodeRows",
                cause,
                { sessionId: row.sessionId },
              ),
            ),
            Effect.map(toAuthSessionRecord),
          ),
        ),
      ),
    );

  const revoke: AuthSessionRepository["Service"]["revoke"] = (input) =>
    revokeSessionRows(input).pipe(
      Effect.mapError(
        toPersistenceSqlOrDecodeError(
          "AuthSessionRepository.revoke:query",
          "AuthSessionRepository.revoke:decodeRows",
          { sessionId: input.sessionId },
        ),
      ),
      Effect.map((rows) => rows.length > 0),
    );

  const extend: AuthSessionRepository["Service"]["extend"] = (input) =>
    extendSessionRows(input).pipe(
      Effect.mapError(
        toPersistenceSqlOrDecodeError(
          "AuthSessionRepository.extend:query",
          "AuthSessionRepository.extend:decodeRows",
          { sessionId: input.sessionId },
        ),
      ),
      Effect.map((rows) => rows.length > 0),
    );

  const revokeAllExcept: AuthSessionRepository["Service"]["revokeAllExcept"] = (input) =>
    revokeOtherSessionRows(input).pipe(
      Effect.mapError(
        toPersistenceSqlOrDecodeError(
          "AuthSessionRepository.revokeAllExcept:query",
          "AuthSessionRepository.revokeAllExcept:decodeRows",
          { currentSessionId: input.currentSessionId },
        ),
      ),
      Effect.map((rows) => rows.map((row) => row.sessionId)),
    );

  const setLastConnectedAt: AuthSessionRepository["Service"]["setLastConnectedAt"] = (input) =>
    setLastConnectedAtRow(input).pipe(
      Effect.mapError(
        toPersistenceSqlOrDecodeError(
          "AuthSessionRepository.setLastConnectedAt:query",
          "AuthSessionRepository.setLastConnectedAt:encodeRequest",
          { sessionId: input.sessionId },
        ),
      ),
    );

  const getProofKeyThumbprint: AuthSessionRepository["Service"]["getProofKeyThumbprint"] = (
    input,
  ) =>
    proofKeyThumbprintRows(input).pipe(
      NodeSqliteClient.readOnly,
      Effect.mapError(
        toPersistenceSqlOrDecodeError(
          "AuthSessionRepository.getProofKeyThumbprint:query",
          "AuthSessionRepository.getProofKeyThumbprint:decodeRows",
          { sessionId: input.sessionId },
        ),
      ),
      Effect.map((rows) => Option.fromNullishOr(rows[0]?.proofKeyThumbprint)),
    );

  const renew: AuthSessionRepository["Service"]["renew"] = (input) =>
    renewSessionRows(input).pipe(
      Effect.mapError(
        toPersistenceSqlOrDecodeError(
          "AuthSessionRepository.renew:query",
          "AuthSessionRepository.renew:encodeRequest",
          { sessionId: input.sessionId },
        ),
      ),
      Effect.map((rows) => rows.length > 0),
    );

  return {
    renew,
    create,
    createReplacingActive,
    createIfAbsent,
    getById,
    getProofKeyThumbprint,
    listActive,
    revoke,
    extend,
    revokeAllExcept,
    revokeAllForUser,
    revokeForIdentityLogins,
    revokeLocalForNonOwners,
    revokeUnboundForUser,
    setLastConnectedAt,
  } satisfies AuthSessionRepository["Service"];
});

export const layer = Layer.effect(AuthSessionRepository, make);
