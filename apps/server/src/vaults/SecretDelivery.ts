/**
 * Spec 5 ticket 04: the one place that turns a Thread's effective set into one process's secrets.
 * `plan` names the set (no value read); `resolve` reads the values only when a process starts.
 * Who receives them is decided here, on the Hub. docs/internals/secrets.md, «Delivery».
 */
// oxlint-disable-next-line effecttsgo/node-builtin-import -- a sync hash of names and value ids, never of values.
import * as NodeCrypto from "node:crypto";
import {
  EnvironmentId,
  HUB_MACHINE_ENVIRONMENT_ID,
  NO_SECRETS_FINGERPRINT,
  parseTemplate,
  renderTemplate,
  templatePathNames,
  SECRET_ENV_CONTRACT_VERSION,
  SECRET_FILES_CONTRACT_VERSION,
  type SecretEnv,
  type SecretEnvFile,
  type SecretEnvVariable,
  SecretDeliveryError,
  type EnvironmentExecutorUnavailableError,
  type SecretFilesError,
  type SecretFilesRefreshInput,
  SecretProviderReadError,
  type SpaceId,
  type ThreadId,
  type VaultEntryClass,
  UserId,
  VaultError,
} from "@t3tools/contracts";
import * as Clock from "effect/Clock";
import * as DateTime from "effect/DateTime";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as SqlClient from "effect/sql/SqlClient";

import * as ServerSecretStore from "../auth/ServerSecretStore.ts";
import * as MachineSecretFiles from "../environment/MachineSecretFiles.ts";
import { machineNameOf } from "../environments/machineName.ts";
import { threadTurnOwner } from "../orchestration-v2/threadTurnOwner.ts";
import * as IdentityTokens from "../identity/IdentityTokens.ts";
import { servesSpace } from "../sandboxes/sandboxSpace.ts";
import * as DeliveredValueId from "./deliveredValueId.ts";
import * as EffectiveVaults from "./EffectiveVaults.ts";
import * as ProviderReads from "./ProviderReads.ts";
import * as SecretMasker from "./SecretMasker.ts";
import * as VaultGrantUsage from "./VaultGrantUsage.ts";
import * as VaultReach from "./VaultReach.ts";

/** A Provider entry to read: `key` tells entries apart (a template's of another Vault share names). */
type ProviderRead = {
  readonly key: string;
  readonly name: string;
  readonly ref: ProviderReads.ProviderRef;
};

/**
 * The failure of a set's Provider entries: the first provider and class that failed, with every
 * entry that failed alike. Names only.
 */
const readFailureOf = (
  reads: ReadonlyArray<ProviderRead>,
  outcomes: ReadonlyArray<ProviderReads.ProviderOutcome>,
): SecretProviderReadError | undefined => {
  const first = outcomes.find(
    (outcome): outcome is Extract<ProviderReads.ProviderOutcome, { readonly _tag: "error" }> =>
      outcome._tag === "error",
  );
  if (first === undefined) return undefined;
  const entries = reads.flatMap((read, index) => {
    const outcome = outcomes[index];
    return outcome?._tag === "error" &&
      outcome.label === first.label &&
      outcome.error === first.error
      ? [read.name]
      : [];
  });
  return new SecretProviderReadError({
    reason: first.error,
    provider: first.label,
    scope: null,
    entries,
  });
};

/** One variable of a plan: by value id, never a value. */
export interface PlannedVariable {
  readonly name: string;
  readonly valueId: string;
  readonly plain?: true;
  readonly provider?: ProviderReads.ProviderRef;
  /** Delivered as a Secret file whose path the variable holds. */
  readonly file?: true;
  /**
   * A workload identity entry (ticket 07): its token is signed when the process starts. Its
   * `valueId` names the entry, audience and lifetime, never a token: a new token reopens nothing.
   */
  readonly identity?: {
    readonly entryId: string;
    readonly audience: string;
    readonly ttlSeconds: number;
  };
  /** A Template entry: its text and its entries, rendered when the process starts. */
  readonly template?: {
    readonly text: string;
    readonly inputs: ReadonlyArray<PlannedInput>;
  };
  /**
   * Grants ticket 15: the Grant of the lent group it comes from, to count its use once delivered.
   * Not part of the fingerprint: who lends a value changes nothing a process holds.
   */
  readonly grantId?: string;
}

/** An entry a template names (of its own Vault): its value id, or its provider, and if a file. */
export interface PlannedInput {
  readonly entryId: string;
  readonly name: string;
  readonly valueId: string;
  readonly plain?: true;
  readonly provider?: ProviderReads.ProviderRef;
  readonly file?: true;
  /** A workload identity entry: the template takes its file's path, never its token. */
  readonly identity?: true;
}

/**
 * Rewrites a held folder of Secret files on a machine (`secrets.refreshFiles`): `not-held` once
 * no process of the Thread root and User holds it there.
 */
export type SendSecretFiles = (
  environmentId: EnvironmentId,
  input: SecretFilesRefreshInput,
) => Effect.Effect<
  "refreshed" | "not-held",
  SecretFilesError | EnvironmentExecutorUnavailableError
>;

/** The machine a process starts on: the Thread's Active environment, and its executor contract. */
export interface SecretTarget {
  readonly environmentId: EnvironmentId;
  readonly contractVersion: number;
}

/** What a process would receive, by name and value id: no value is read to make one. */
export interface SecretPlan {
  readonly fingerprint: string;
  readonly target: SecretTarget;
  /** The Thread whose process receives it: what it receives is masked there (ticket 05). */
  readonly threadId?: ThreadId;
  /**
   * `plain`: a Vault Variable, delivered as the others and never masked. `provider`: a Provider
   * entry, read again (through ProviderReads' cache) when the process starts; its `valueId` is
   * the delivered value's (`delivered:<HMAC>`), so a rotation in the provider changes the plan.
   */
  readonly variables: ReadonlyArray<PlannedVariable>;
  /**
   * Ticket 05: where `file` entries go on the target (its root and this Thread root and User's
   * folder), when the set has any.
   */
  readonly files?: { readonly root: string; readonly folder: string };
  /**
   * A Provider entry that could not be read when planning, or Secret files the target cannot take
   * (before contract 16, or no folder in memory): the start fails with it, whole (decision 3). Its
   * fingerprint differs from any set's, so a running process is not kept.
   */
  readonly failure?: SecretProviderReadError | SecretDeliveryError;
  /**
   * Spec 5 ticket 07: the Space the set was planned for (the Thread's, read by the same
   * `forThread`) and the User whose set it is; null when nothing was computed. A shell keeps them.
   */
  readonly spaceId: SpaceId | null;
  readonly userId: UserId | null;
}

export type SecretDeliveryFailure = VaultError | SecretDeliveryError | SecretProviderReadError;

export class SecretDelivery extends Context.Service<
  SecretDelivery,
  {
    /** Whose secrets the Thread's turns receive: its owner, or its root Thread's. */
    readonly turnOwner: (threadId: ThreadId) => Effect.Effect<Option.Option<UserId>, VaultError>;
    /**
     * What a process of the Thread receives when `actingUserId` starts it on `target`: nothing
     * without a User, for a Thread that is gone, or on a machine that does not serve its Space.
     */
    readonly plan: (input: {
      readonly threadId: ThreadId;
      readonly actingUserId: UserId | undefined;
      readonly target: SecretTarget;
    }) => Effect.Effect<SecretPlan, VaultError>;
    /** `plan` for the Thread's turns: its owner starts them. */
    readonly planTurn: (input: {
      readonly threadId: ThreadId;
      readonly target: SecretTarget;
    }) => Effect.Effect<SecretPlan, VaultError>;
    /**
     * The values, read now for a process about to start. A machine before contract 10 with a
     * non-empty plan is refused (`outdated-machine`).
     */
    readonly resolve: (plan: SecretPlan) => Effect.Effect<SecretEnv, SecretDeliveryFailure>;
    /**
     * Whether the Thread could receive any secret: one cheap query, a superset of the set (no
     * value nor effective set is read). Used to give such a Thread a provider process of its own.
     */
    readonly mayReceiveSecrets: (threadId: ThreadId) => Effect.Effect<boolean, VaultError>;
    /**
     * `list_secret_names` (spec 5 ticket 06): the names the Thread's turns receive, as `planTurn`
     * picks them (its owner's set, dangerous names only as the Owner set them), with each one's
     * description and winning Vault. Never a value or an id. Empty without an owner, for a Thread
     * that is gone, or for an owner who no longer works in its Space.
     */
    /**
     * Ticket 07: re-signs the workload identity tokens of every held folder past two thirds of
     * their life and sends them with `send`. A folder no process holds any more (`not-held`), or
     * whose entries left the Thread's set, is forgotten.
     */
    readonly refreshIdentityFiles: (send: SendSecretFiles) => Effect.Effect<void>;
    readonly turnNames: (threadId: ThreadId) => Effect.Effect<
      ReadonlyArray<{
        readonly name: string;
        readonly description: string | null;
        readonly vault: string;
        /** Owned-resources 05: a Secret (use `$NAME`) or a Variable, with its value. */
        readonly type: VaultEntryClass;
        readonly value?: string;
      }>,
      VaultError
    >;
  }
>()("t3/vaults/SecretDelivery") {}

/**
 * The fingerprint of a set: its User, names and value ids (a replace writes a new id), and which
 * are Variables (a Secret's stays as before Variables existed).
 */
const fingerprintOf = (actingUserId: UserId, variables: SecretPlan["variables"]): string =>
  variables.length === 0
    ? NO_SECRETS_FINGERPRINT
    : NodeCrypto.createHash("sha256")
        .update(
          JSON.stringify([
            actingUserId,
            variables.map((v) => [
              v.name,
              v.valueId,
              ...(v.plain === true ? ["plain"] : []),
              ...(v.file === true ? ["file"] : []),
            ]),
          ]),
        )
        .digest("hex")
        .slice(0, 32);

/** How a planned variable is delivered: `plain` (a Variable) and `file` (a Secret file). */
const pick = (variable: PlannedVariable): { readonly plain?: true; readonly file?: true } => ({
  ...(variable.plain === true ? { plain: true as const } : {}),
  ...(variable.file === true ? { file: true as const } : {}),
});

/** The Provider entries a set reads: its own and its templates' entries, once each. */
const providerReadsOf = (
  variables: ReadonlyArray<EffectiveVaults.EffectiveVariable>,
): ReadonlyArray<ProviderRead> => {
  const reads = new Map<string, ProviderRead>();
  for (const v of variables) {
    if (v.provider !== null) {
      reads.set(v.entryId, { key: v.entryId, name: v.name, ref: v.provider });
    }
    for (const entry of v.template?.inputs ?? []) {
      if (entry.provider !== null) {
        reads.set(entry.entryId, { key: entry.entryId, name: entry.name, ref: entry.provider });
      }
    }
  }
  return [...reads.values()];
};

/** Whether each entry a template takes the path of is the one delivered under its name. */
const pathsDelivered = (
  v: EffectiveVaults.EffectiveVariable,
  delivered: ReadonlyMap<string, string>,
): boolean => {
  const parsed = parseTemplate(v.template?.text ?? "");
  if (parsed._tag === "invalid") return false;
  return [...templatePathNames(parsed.parts)].every((name) => {
    const entry = v.template?.inputs.find((input) => input.name === name);
    return entry !== undefined && entry.file && delivered.get(name) === entry.entryId;
  });
};

/** The plan of a process that gets no secret. */
export const emptyPlan = (
  target: SecretTarget,
  facts: { readonly spaceId: SpaceId | null; readonly userId: UserId | null } = {
    spaceId: null,
    userId: null,
  },
): SecretPlan => ({
  fingerprint: NO_SECRETS_FINGERPRINT,
  target,
  variables: [],
  ...facts,
});

/** One identity file of a held folder: which entry, for which audience and lifetime. */
interface HeldIdentityEntry {
  readonly name: string;
  readonly entryId: string;
  readonly audience: string;
  readonly ttlSeconds: number;
}

interface HeldIdentity {
  readonly facts: IdentityTokens.ThreadFacts;
  readonly filesFolder: string;
  readonly entries: ReadonlyArray<HeldIdentityEntry>;
  /** Epoch milliseconds: two thirds into the shortest life of its tokens. */
  readonly dueAt: number;
}

/** After a failed refresh, tried again this much later (well before a token runs out). */
const IDENTITY_RETRY_MILLIS = 30_000;

const dueAtOf = (tokens: ReadonlyArray<IdentityTokens.IssuedToken>) =>
  Math.min(...tokens.map((token) => token.issuedAt + ((token.expiresAt - token.issuedAt) * 2) / 3));

const identityIdText = (entryId: string, identity: { audience: string; ttlSeconds: number }) =>
  JSON.stringify([entryId, identity.audience, identity.ttlSeconds]);

const make = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  const effective = yield* EffectiveVaults.EffectiveVaults;
  const values = yield* ServerSecretStore.VaultValueStore;
  const masker = yield* Effect.serviceOption(SecretMasker.SecretMasker);
  const providerReads = yield* Effect.serviceOption(ProviderReads.ProviderReads);
  const deliveredStore = yield* Effect.serviceOption(ServerSecretStore.DeliveredValueStore);
  const secretStore = yield* ServerSecretStore.ServerSecretStore;
  // Ticket 05: where each machine writes Secret files (in memory, or none at all).
  const machineFiles = yield* Effect.serviceOption(MachineSecretFiles.MachineSecretFiles);
  // Ticket 07: the workload identity tokens the Hub signs, when it is an issuer.
  const identityTokens = yield* Effect.serviceOption(IdentityTokens.IdentityTokens);
  /** Held folders with identity files, by machine and folder: what `refreshIdentityFiles` renews. */
  const heldIdentity = new Map<string, HeldIdentity>();

  const storage = (what: string) => (cause: unknown) =>
    Effect.logError(`SecretDelivery: could not ${what}`, { cause }).pipe(
      Effect.andThen(
        Effect.fail(
          new VaultError({ reason: "storage", message: `Could not ${what}. Try again.` }),
        ),
      ),
    );

  // The HMAC key, read once (it never changes).
  const hmacKey = yield* Effect.cached(
    DeliveredValueId.fingerprintKey.pipe(
      Effect.provideService(ServerSecretStore.ServerSecretStore, secretStore),
      Effect.catch(storage("read the Hub's fingerprint key")),
    ),
  );

  /**
   * Provider entries' values, through ProviderReads' cache. Broken ones (provider gone) are left
   * out, like a broken link; a failure is the whole set's.
   */
  const readProviders = Effect.fn("SecretDelivery.readProviders")(function* (
    reads: ReadonlyArray<ProviderRead>,
  ) {
    if (reads.length === 0) return { values: new Map<string, string>(), failure: undefined };
    if (Option.isNone(providerReads)) {
      return { values: new Map<string, string>(), failure: undefined };
    }
    const outcomes = yield* providerReads.value.read(reads.map((read) => read.ref));
    const found = new Map<string, string>();
    reads.forEach((read, index) => {
      const outcome = outcomes[index];
      if (outcome?._tag === "value") found.set(read.key, outcome.value);
    });
    return { values: found, failure: readFailureOf(reads, outcomes) };
  });

  /** A token sealed for masking, as a provider's value is: `delivered:<HMAC>`. */
  const keepDelivered = Effect.fn("SecretDelivery.keepDelivered")(function* (
    token: IdentityTokens.IssuedToken,
  ) {
    if (Option.isNone(deliveredStore)) {
      return yield* storage("keep a token for masking")(
        "no delivered values' store on this machine",
      );
    }
    const id = DeliveredValueId.deliveredIdOf(yield* hmacKey, token.token);
    yield* deliveredStore.value
      .set(id, new TextEncoder().encode(token.token))
      .pipe(Effect.catch(storage("keep a token for masking")));
    return DeliveredValueId.deliveredValueId(id);
  });

  const turnOwner = Effect.fn("SecretDelivery.turnOwner")(function* (threadId: ThreadId) {
    return yield* threadTurnOwner(sql, threadId).pipe(
      Effect.catch(storage("read who owns the Thread")),
    );
  });

  /**
   * A name that changes how tools run reaches a process only as the Owner last set it: its value
   * (a link's is its original's), or a Provider entry's row. The entry ids of those trusted.
   */
  const ownerSet = Effect.fn("SecretDelivery.ownerSet")(function* (
    dangerous: ReadonlyArray<EffectiveVaults.EffectiveVariable>,
  ) {
    if (dangerous.length === 0) return new Set<string>();
    const valueIds = dangerous.flatMap((v) => (v.valueId === null ? [] : [v.valueId]));
    const entryIds = dangerous.flatMap((v) =>
      v.provider === null && v.template === null && v.identity === undefined ? [] : [v.entryId],
    );
    const rows = yield* sql<{ readonly valueId: string | null; readonly entryId: string }>`
      SELECT e.value_id AS "valueId", e.entry_id AS "entryId" FROM vault_entries e
      JOIN users u ON u.user_id = e.updated_by AND u.is_owner = 1
      WHERE e.value_id IN ${sql.in(valueIds.length === 0 ? [""] : valueIds)}
        OR (e.kind IN ('provider', 'template', 'identity')
          AND e.entry_id IN ${sql.in(entryIds.length === 0 ? [""] : entryIds)})
    `.pipe(Effect.catch(storage("check who set the Thread's secrets")));
    const trustedValues = new Set(
      rows.flatMap((row) => (row.valueId === null ? [] : [row.valueId])),
    );
    const trustedEntries = new Set(rows.map((row) => row.entryId as string));
    return new Set(
      dangerous
        .filter((v) =>
          v.provider === null && v.template === null && v.identity === undefined
            ? v.valueId !== null && trustedValues.has(v.valueId)
            : trustedEntries.has(v.entryId),
        )
        .map((v) => v.entryId as string),
    );
  });

  const machineName = (environmentId: EnvironmentId) => machineNameOf(sql, environmentId);

  const plan = Effect.fn("SecretDelivery.plan")(function* (input: {
    readonly threadId: ThreadId;
    readonly actingUserId: UserId | undefined;
    readonly target: SecretTarget;
  }) {
    if (input.actingUserId === undefined) return emptyPlan(input.target);
    // Grants ticket 07: a machine lent to the Space receives from lent groups only its owner's own.
    const lentMachine =
      input.target.environmentId === HUB_MACHINE_ENVIRONMENT_ID
        ? Option.none<EffectiveVaults.LentMachine>()
        : yield* EffectiveVaults.lentMachineOf(sql, input.target.environmentId).pipe(
            Effect.catch(storage("read the machine")),
          );
    const set = yield* effective
      .forThread({
        threadId: input.threadId,
        actingUserId: input.actingUserId,
        ...(Option.isSome(lentMachine) ? { lentMachine: lentMachine.value } : {}),
      })
      .pipe(
        Effect.asSome,
        Effect.catchIf(
          (error) => error.reason === "not-found",
          () => Effect.succeedNone,
        ),
      );
    if (Option.isNone(set)) return emptyPlan(input.target);
    const facts = { spaceId: set.value.spaceId, userId: input.actingUserId };
    if (set.value.variables.length === 0) return emptyPlan(input.target, facts);
    // A machine that does not run this Space's Threads gets nothing (spec 3, ticket 12).
    if (input.target.environmentId !== HUB_MACHINE_ENVIRONMENT_ID) {
      const serves = yield* servesSpace(
        input.target.environmentId,
        set.value.spaceId,
        input.threadId,
      ).pipe(
        Effect.provideService(SqlClient.SqlClient, sql),
        Effect.catch(storage("check the machine's Space")),
      );
      if (!serves) return emptyPlan(input.target, facts);
    }
    const trusted = yield* ownerSet(set.value.variables.filter((v) => v.dangerous));
    const winners = set.value.variables.filter((v) => !v.dangerous || trusted.has(v.entryId));
    // A template's `| path` takes the Secret file its entry is delivered as: that entry has to be
    // the one delivered under its name, or the path would be another's file. Else it is broken.
    const delivered = new Map(winners.map((v) => [v.name, v.entryId as string]));
    const chosen = winners.filter((v) => v.template === null || pathsDelivered(v, delivered));
    // Provider entries are read now, through the cache: their value names the set (HMAC). So are
    // a template's entries read from a provider, once each.
    const reads = providerReadsOf(chosen);
    const read = yield* readProviders(reads);
    const key = yield* hmacKey;
    const readId = (entryId: string) => {
      const value = read.values.get(entryId);
      return value === undefined
        ? undefined
        : DeliveredValueId.deliveredValueId(DeliveredValueId.deliveredIdOf(key, value));
    };
    /** An identity entry's id: its entry, audience and lifetime; the tokens never name a set. */
    const identityId = (entryId: string, identity: { audience: string; ttlSeconds: number }) =>
      `identity:${DeliveredValueId.deliveredIdOf(key, identityIdText(entryId, identity))}`;
    const variables = chosen.flatMap((v): Array<PlannedVariable> => {
      const file = v.delivery === "file" ? { file: true as const } : {};
      const plain = v.class === "variable" ? { plain: true as const } : {};
      const lent = v.grantId === null ? {} : { grantId: v.grantId };
      if (v.identity !== undefined) {
        return [
          {
            name: v.name,
            valueId: identityId(v.entryId, v.identity),
            identity: { entryId: v.entryId, ...v.identity },
            file: true,
            ...lent,
          },
        ];
      }
      if (v.template !== null) {
        const inputs = v.template.inputs.flatMap((entry): Array<PlannedInput> => {
          if (entry.identity === true) {
            return [
              {
                entryId: entry.entryId,
                name: entry.name,
                valueId: `identity:${entry.entryId}`,
                identity: true,
                file: true,
              },
            ];
          }
          const valueId = entry.provider === null ? entry.valueId : readId(entry.entryId);
          if (valueId === null || valueId === undefined) return [];
          return [
            {
              entryId: entry.entryId,
              name: entry.name,
              valueId,
              ...(entry.class === "variable" ? { plain: true as const } : {}),
              ...(entry.provider === null ? {} : { provider: entry.provider }),
              ...(entry.file ? { file: true as const } : {}),
            },
          ];
        });
        // An entry not read (its provider failed: the plan fails below) leaves the template out.
        if (inputs.length !== v.template.inputs.length) return [];
        // Its id names its text and its entries' values: a rotation reopens the session.
        const id = DeliveredValueId.deliveredIdOf(
          key,
          JSON.stringify([v.template.text, inputs.map((entry) => [entry.name, entry.valueId])]),
        );
        return [
          {
            name: v.name,
            valueId: `template:${id}`,
            template: { text: v.template.text, inputs },
            ...plain,
            ...file,
            ...lent,
          },
        ];
      }
      if (v.provider !== null) {
        const valueId = readId(v.entryId);
        if (valueId === undefined) return [];
        return [{ name: v.name, valueId, provider: v.provider, ...file, ...lent }];
      }
      if (v.valueId === null) return [];
      return [{ name: v.name, valueId: v.valueId, ...plain, ...file, ...lent }];
    });
    const files = yield* filesFor(
      { threadId: input.threadId, actingUserId: input.actingUserId, target: input.target },
      variables,
      key,
    );
    const failure = read.failure ?? (files._tag === "refused" ? files.error : undefined);
    if (failure !== undefined) {
      return {
        fingerprint: `failed:${fingerprintOf(input.actingUserId, variables)}`,
        target: input.target,
        threadId: input.threadId,
        variables,
        failure,
        ...facts,
      } satisfies SecretPlan;
    }
    return {
      fingerprint: fingerprintOf(input.actingUserId, variables),
      target: input.target,
      threadId: input.threadId,
      variables,
      ...(files._tag === "at" ? { files: files.at } : {}),
      ...facts,
    } satisfies SecretPlan;
  });

  /**
   * Where the set's Secret files go: nowhere without any; refused, never sent nor turned into
   * variables, to a machine before contract 16 or without a folder in memory; else its root and
   * the folder of this Thread root and User (an HMAC id: the same for all their processes there).
   */
  const filesFor = Effect.fn("SecretDelivery.filesFor")(function* (
    input: {
      readonly threadId: ThreadId;
      readonly actingUserId: UserId;
      readonly target: SecretTarget;
    },
    variables: ReadonlyArray<PlannedVariable>,
    key: Uint8Array,
  ) {
    const names = variables.flatMap((v) => (v.file === true ? [v.name] : []));
    if (names.length === 0) return { _tag: "none" } as const;
    const refused = Effect.fn("SecretDelivery.filesRefused")(function* (
      reason: "outdated-machine-files" | "files-not-in-memory",
    ) {
      const environmentName = yield* machineName(input.target.environmentId);
      return {
        _tag: "refused",
        error: new SecretDeliveryError({
          reason,
          entries: names,
          ...(environmentName === undefined ? {} : { environmentName }),
        }),
      } as const;
    });
    if (input.target.contractVersion < SECRET_FILES_CONTRACT_VERSION) {
      return yield* refused("outdated-machine-files");
    }
    const root = Option.isNone(machineFiles)
      ? undefined
      : machineFiles.value.rootOf(input.target.environmentId);
    if (root === undefined || !root.inMemory) return yield* refused("files-not-in-memory");
    const rows = yield* sql<{ readonly root: string }>`
      SELECT COALESCE(json_extract(payload_json, '$.lineage.rootThreadId'), thread_id) AS "root"
      FROM orchestration_v2_projection_threads WHERE thread_id = ${input.threadId}
    `.pipe(Effect.catch(storage("read the Thread's root")));
    const threadRoot = rows[0]?.root ?? input.threadId;
    const folder = DeliveredValueId.deliveredIdOf(
      key,
      `secret-files|${threadRoot}|${input.actingUserId}`,
    ).slice(0, 32);
    return { _tag: "at", at: { root: root.path, folder } } as const;
  });

  const planTurn = Effect.fn("SecretDelivery.planTurn")(function* (input: {
    readonly threadId: ThreadId;
    readonly target: SecretTarget;
  }) {
    const owner = yield* turnOwner(input.threadId);
    return yield* plan({
      threadId: input.threadId,
      actingUserId: Option.getOrUndefined(owner),
      target: input.target,
    });
  });

  const turnNames = Effect.fn("SecretDelivery.turnNames")(function* (threadId: ThreadId) {
    const owner = yield* turnOwner(threadId);
    if (Option.isNone(owner)) return [];
    const active = yield* sql<{ readonly environmentId: string | null }>`
      SELECT active_environment_id AS "environmentId"
      FROM orchestration_v2_projection_threads WHERE thread_id = ${threadId}
    `.pipe(Effect.catch(storage("read the Thread's machine")));
    const environmentId = active[0]?.environmentId ?? null;
    // As `plan`: on a machine lent to the Space, lent groups list only what goes there.
    const lentMachine =
      environmentId === null || environmentId === HUB_MACHINE_ENVIRONMENT_ID
        ? Option.none<EffectiveVaults.LentMachine>()
        : yield* EffectiveVaults.lentMachineOf(sql, environmentId).pipe(
            Effect.catch(storage("read the Thread's machine")),
          );
    const set = yield* effective
      .forThread({
        threadId,
        actingUserId: owner.value,
        ...(Option.isSome(lentMachine) ? { lentMachine: lentMachine.value } : {}),
      })
      .pipe(
        Effect.asSome,
        Effect.catchIf(
          (error) => error.reason === "not-found" || error.reason === "forbidden",
          () => Effect.succeedNone,
        ),
      );
    if (Option.isNone(set)) return [];
    // As `plan`: a machine that does not run this Space's Threads gets nothing, so lists nothing.
    if (environmentId !== null && environmentId !== HUB_MACHINE_ENVIRONMENT_ID) {
      const serves = yield* servesSpace(
        EnvironmentId.make(environmentId),
        set.value.spaceId,
        threadId,
      ).pipe(
        Effect.provideService(SqlClient.SqlClient, sql),
        Effect.catch(storage("check the machine's Space")),
      );
      if (!serves) return [];
    }
    const trusted = yield* ownerSet(set.value.variables.filter((v) => v.dangerous));
    const listed = set.value.variables.filter((v) => !v.dangerous || trusted.has(v.entryId));
    // A Variable's own value comes along (it is configuration, never masked); a Secret's never, nor
    // what a Provider entry, a template or an identity entry would make when a process starts.
    return yield* Effect.forEach(listed, (v) => {
      const named = { name: v.name, description: v.description, vault: v.vaultName, type: v.class };
      const plainVariable =
        v.class === "variable" &&
        v.valueId !== null &&
        v.provider === null &&
        v.template === null &&
        v.identity === undefined;
      if (!plainVariable || v.valueId === null) return Effect.succeed(named);
      return values.get(v.valueId).pipe(
        Effect.map(
          Option.match({
            onNone: () => named,
            onSome: (bytes) => ({ ...named, value: new TextDecoder().decode(bytes) }),
          }),
        ),
        // A Variable the store cannot give is listed without its value, never fails the list.
        Effect.orElseSucceed(() => named),
      );
    });
  });

  /** The facts of the Thread a token is signed for: from the plan, which the Hub made. */
  const factsOf = (planned: SecretPlan): IdentityTokens.ThreadFacts | undefined =>
    planned.threadId === undefined || planned.userId === null || planned.spaceId === null
      ? undefined
      : {
          threadId: planned.threadId,
          userId: planned.userId,
          spaceId: planned.spaceId,
          environmentId: planned.target.environmentId,
        };

  /** A token for one identity entry; without an issuer, or a key, the start fails whole. */
  const signIdentity = Effect.fn("SecretDelivery.signIdentity")(function* (
    planned: SecretPlan,
    name: string,
    identity: { readonly entryId: string; readonly audience: string; readonly ttlSeconds: number },
  ) {
    const facts = factsOf(planned);
    if (facts === undefined || Option.isNone(identityTokens)) {
      return yield* new SecretDeliveryError({ reason: "identity", entries: [name] });
    }
    return yield* identityTokens.value.forThread({ facts, ...identity }).pipe(
      // oxlint-disable-next-line t3code/require-error-cause -- the cause may hold a signing key or token
      Effect.mapError(() => new SecretDeliveryError({ reason: "identity", entries: [name] })),
    );
  });

  /** Keeps the folder's identity files to refresh at two thirds of their shortest life. */
  const holdIdentity = (
    planned: SecretPlan,
    identities: ReadonlyArray<HeldIdentityEntry & { readonly issued: IdentityTokens.IssuedToken }>,
  ) =>
    Effect.sync(() => {
      const facts = factsOf(planned);
      if (facts === undefined || planned.files === undefined) return;
      heldIdentity.set(`${planned.target.environmentId}\u0000${planned.files.folder}`, {
        facts,
        filesFolder: planned.files.folder,
        entries: identities.map(({ issued: _issued, ...entry }) => entry),
        dueAt: dueAtOf(identities.map((entry) => entry.issued)),
      });
    });

  const refreshIdentityFiles = Effect.fn("SecretDelivery.refreshIdentityFiles")(function* (
    send: SendSecretFiles,
  ) {
    const now = yield* Clock.currentTimeMillis;
    // Visiting a Map while its entries are replaced or deleted is safe: each is seen once.
    for (const [key, held] of heldIdentity) {
      if (held.dueAt > now) continue;
      // Still in the Thread's set, as it was: else the file is left to expire.
      const set = yield* effective
        .forThread({ threadId: held.facts.threadId, actingUserId: held.facts.userId })
        .pipe(Effect.option);
      const live = Option.isNone(set)
        ? []
        : held.entries.filter((entry) =>
            set.value.variables.some(
              (v) =>
                v.entryId === entry.entryId &&
                v.identity?.audience === entry.audience &&
                v.identity.ttlSeconds === entry.ttlSeconds,
            ),
          );
      if (live.length === 0 || Option.isNone(identityTokens)) {
        heldIdentity.delete(key);
        continue;
      }
      const issued = yield* Effect.forEach(live, (entry) =>
        identityTokens.value
          .forThread({ facts: held.facts, ...entry })
          .pipe(Effect.map((token) => ({ entry, token }))),
      ).pipe(Effect.option);
      if (Option.isNone(issued)) {
        heldIdentity.set(key, { ...held, dueAt: now + IDENTITY_RETRY_MILLIS });
        continue;
      }
      // Masked before any process can print the new token.
      const masked: Array<SecretMasker.DeliveredSecret> = [];
      for (const { entry, token } of issued.value) {
        const valueId = yield* keepDelivered(token).pipe(Effect.option);
        if (Option.isSome(valueId)) {
          masked.push({ name: entry.name, value: token.token, valueId: valueId.value });
        }
      }
      if (masked.length !== issued.value.length) {
        heldIdentity.set(key, { ...held, dueAt: now + IDENTITY_RETRY_MILLIS });
        continue;
      }
      if (Option.isSome(masker)) yield* masker.value.remember(held.facts.threadId, masked);
      const answer = yield* send(held.facts.environmentId, {
        filesFolder: held.filesFolder,
        files: issued.value.map(({ entry, token }) => ({
          name: entry.name,
          content: token.token,
          mode: 0o600,
        })),
      }).pipe(Effect.option);
      if (Option.isNone(answer)) {
        yield* Effect.logWarning("SecretDelivery: could not refresh a Thread's identity files", {
          environmentId: held.facts.environmentId,
        });
        heldIdentity.set(key, { ...held, dueAt: now + IDENTITY_RETRY_MILLIS });
        continue;
      }
      if (answer.value === "not-held") {
        heldIdentity.delete(key);
        continue;
      }
      heldIdentity.set(key, {
        ...held,
        entries: live,
        dueAt: dueAtOf(issued.value.map(({ token }) => token)),
      });
    }
  });

  /**
   * Grants ticket 15: one more process for each lent name it receives, by UTC day and the User
   * whose set it is. A count that cannot be written is logged; it never stops the process.
   */
  const countLent = (planned: SecretPlan, lent: ReadonlyArray<VaultGrantUsage.Delivered>) =>
    lent.length === 0 || planned.userId === null
      ? Effect.void
      : Effect.gen(function* () {
          const day = DateTime.formatIso(yield* DateTime.now).slice(0, 10);
          yield* VaultGrantUsage.record(sql, {
            day,
            userId: planned.userId as UserId,
            delivered: lent,
          });
        }).pipe(
          Effect.catch((cause) =>
            Effect.logWarning("SecretDelivery: could not count a lent Vault group's use", {
              cause,
            }),
          ),
        );

  const resolve = Effect.fn("SecretDelivery.resolve")(function* (planned: SecretPlan) {
    // A Provider entry that could not be read: nothing of the set goes (decision 3).
    if (planned.failure !== undefined) return yield* planned.failure;
    if (planned.variables.length === 0) {
      return { fingerprint: NO_SECRETS_FINGERPRINT, variables: [] } satisfies SecretEnv;
    }
    if (planned.target.contractVersion < SECRET_ENV_CONTRACT_VERSION) {
      const environmentName = yield* machineName(planned.target.environmentId);
      return yield* new SecretDeliveryError({
        reason: "outdated-machine",
        ...(environmentName === undefined ? {} : { environmentName }),
      });
    }
    // Provider entries again, through the cache (a hit since the plan, unless it expired).
    const reads = planned.variables.flatMap((variable): Array<ProviderRead> => [
      ...(variable.provider === undefined
        ? []
        : [{ key: variable.name, name: variable.name, ref: variable.provider }]),
      ...(variable.template?.inputs ?? []).flatMap((entry) =>
        entry.provider === undefined
          ? []
          : [{ key: `${variable.name}/${entry.entryId}`, name: entry.name, ref: entry.provider }],
      ),
    ]);
    const read = yield* readProviders(reads);
    if (read.failure !== undefined) return yield* read.failure;
    const key = yield* hmacKey;
    /** A value read from a provider, sealed first: masked in the Thread for its life. */
    const keepRead = Effect.fn("SecretDelivery.keepRead")(function* (value: string) {
      const id = DeliveredValueId.deliveredIdOf(key, value);
      if (Option.isNone(deliveredStore)) {
        return yield* storage("keep a provider's value for masking")(
          "no delivered values' store on this machine",
        );
      }
      yield* deliveredStore.value
        .set(id, new TextEncoder().encode(value))
        .pipe(Effect.catch(storage("keep a provider's value for masking")));
      return DeliveredValueId.deliveredValueId(id);
    });
    const readOwn = (valueId: string) =>
      values
        .get(valueId)
        .pipe(
          Effect.catch(storage("read the Thread's secrets")),
          Effect.map(Option.map((bytes) => new TextDecoder().decode(bytes))),
        );
    // What the Thread masks: every Secret delivered, and every Secret a template took.
    const masked: Array<SecretMasker.DeliveredSecret> = [];
    // Identity tokens signed now: their held folder is refreshed before they expire (ticket 07).
    const identities: Array<HeldIdentityEntry & { readonly issued: IdentityTokens.IssuedToken }> =
      [];
    const out: Array<{
      readonly name: string;
      readonly value: string;
      readonly plain?: true;
      readonly file?: true;
    }> = [];
    // Grants ticket 15: the lent names that go, counted for their Grant once all is read.
    const lentDelivered: Array<VaultGrantUsage.Delivered> = [];
    const delivered = (variable: PlannedVariable) => {
      if (variable.grantId !== undefined) {
        lentDelivered.push({ grantId: variable.grantId, name: variable.name });
      }
    };
    const pathOf = (name: string) =>
      planned.files === undefined
        ? undefined
        : `${planned.files.root}/${planned.files.folder}/${name}`;
    for (const variable of planned.variables) {
      if (variable.template !== undefined) {
        const found = new Map<string, string>();
        for (const entry of variable.template.inputs) {
          // An identity entry gives the template its file's path only (Vaults checks it).
          if (entry.identity === true) {
            found.set(entry.name, "");
            continue;
          }
          const value =
            entry.provider === undefined
              ? Option.getOrUndefined(yield* readOwn(entry.valueId))
              : read.values.get(`${variable.name}/${entry.entryId}`);
          if (value === undefined) break;
          found.set(entry.name, value);
          if (entry.plain === true) continue;
          masked.push({
            name: entry.name,
            value,
            valueId: entry.provider === undefined ? entry.valueId : yield* keepRead(value),
          });
        }
        // An entry gone since the plan (a delete, a provider removed): left out, never half.
        if (found.size !== variable.template.inputs.length) continue;
        const parsed = parseTemplate(variable.template.text);
        if (parsed._tag === "invalid") continue;
        const rendered = renderTemplate(parsed.parts, (name) => {
          const path = variable.template?.inputs.find((entry) => entry.name === name)?.file
            ? pathOf(name)
            : undefined;
          return { value: found.get(name) ?? "", ...(path === undefined ? {} : { path }) };
        });
        if (rendered._tag === "failed") {
          return yield* new SecretDeliveryError({
            reason: "template",
            entries: [variable.name, rendered.name],
          });
        }
        if (variable.plain !== true) {
          masked.push({
            name: variable.name,
            value: rendered.text,
            valueId: yield* keepRead(rendered.text),
          });
        }
        out.push({ name: variable.name, value: rendered.text, ...pick(variable) });
        delivered(variable);
        continue;
      }
      if (variable.identity !== undefined) {
        const issued = yield* signIdentity(planned, variable.name, variable.identity);
        masked.push({
          name: variable.name,
          value: issued.token,
          valueId: yield* keepRead(issued.token),
        });
        out.push({ name: variable.name, value: issued.token, file: true });
        delivered(variable);
        identities.push({ name: variable.name, ...variable.identity, issued });
        continue;
      }
      if (variable.provider !== undefined) {
        const value = read.values.get(variable.name);
        // A provider gone since the plan (broken): left out, like a broken link.
        if (value === undefined) continue;
        masked.push({ name: variable.name, value, valueId: yield* keepRead(value) });
        out.push({ name: variable.name, value, ...pick(variable) });
        delivered(variable);
        continue;
      }
      const value = yield* readOwn(variable.valueId);
      // A value gone from the store (a race with a delete) is left out, never sent empty.
      if (Option.isNone(value)) continue;
      if (variable.plain !== true) {
        masked.push({ name: variable.name, value: value.value, valueId: variable.valueId });
      }
      out.push({ name: variable.name, value: value.value, ...pick(variable) });
      delivered(variable);
    }
    // Masked in the Thread before the process that gets them can print anything (ticket 05);
    // Variables never are.
    if (planned.threadId !== undefined && Option.isSome(masker)) {
      yield* masker.value.remember(planned.threadId, masked);
    }
    if (identities.length > 0 && planned.files !== undefined) {
      yield* holdIdentity(planned, identities);
    }
    yield* countLent(planned, lentDelivered);
    const variables = out.flatMap(({ name, value, plain, file }): Array<SecretEnvVariable> =>
      file === true ? [] : [plain === true ? { name, value, plain } : { name, value }],
    );
    const files = out.flatMap(({ name, value, plain, file }): Array<SecretEnvFile> =>
      file === true
        ? [{ name, content: value, mode: 0o600, ...(plain === true ? { plain } : {}) }]
        : [],
    );
    return {
      fingerprint: planned.fingerprint,
      variables,
      ...(files.length === 0 || planned.files === undefined
        ? {}
        : { files, filesFolder: planned.files.folder }),
    } satisfies SecretEnv;
  });

  const mayReceiveSecrets = Effect.fn("SecretDelivery.mayReceiveSecrets")(function* (
    threadId: ThreadId,
  ) {
    const rows = yield* sql<{ readonly found: number }>`
      WITH t AS (
        SELECT COALESCE(th.space_id, p.space_id,
            'personal:' || (SELECT user_id FROM users WHERE is_owner = 1)) AS space_id,
          COALESCE(th.owner_user_id, root.owner_user_id) AS owner_id
        FROM orchestration_v2_projection_threads th
        LEFT JOIN orchestration_v2_projection_threads root
          ON root.thread_id = json_extract(th.payload_json, '$.lineage.rootThreadId')
        LEFT JOIN projection_projects p ON p.project_id = th.project_id
        WHERE th.thread_id = ${threadId}
      )
      SELECT EXISTS (
        SELECT 1 FROM t, vault_groups v JOIN vault_entries e ON e.group_id = v.group_id
        WHERE t.owner_id IS NOT NULL AND v.archived_at IS NULL
          AND ${sql.literal(VaultReach.reachesSpaceSql("t.space_id"))}
      ) AS found
    `.pipe(Effect.catch(storage("check the Thread's Vaults")));
    return rows[0]?.found === 1;
  });

  return SecretDelivery.of({
    turnOwner,
    plan,
    planTurn,
    resolve,
    mayReceiveSecrets,
    refreshIdentityFiles,
    turnNames,
  });
});

export const layer = Layer.effect(SecretDelivery, make);
