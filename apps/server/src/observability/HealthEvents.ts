/**
 * What went wrong in the last day, for the Owner's Health page: machine connections that ended,
 * AI accounts that failed, and the times this server paused (read from EventLoopMonitor's log).
 */
import type { ServerHealthResult } from "@t3tools/contracts";
import * as Clock from "effect/Clock";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import type * as SqlClient from "effect/sql/SqlClient";

const HOUR_MS = 60 * 60_000;
const WINDOW_HOURS = 24;
const RETENTION_MS = 7 * 24 * HOUR_MS;
const MAX_PAUSES = 50;

export interface HealthEvent {
  readonly kind: "connection-ended" | "ai-account-failed";
  /** The machine or the AI account. */
  readonly subjectId: string;
  /** Why the connection ended, or the status the provider answered. */
  readonly detail: string;
  readonly valueMs?: number;
}

const isoOf = (epochMs: number) => DateTime.formatIso(DateTime.makeUnsafe(epochMs));

let sweptAtMs = 0;

const insert = Effect.fn("HealthEvents.insert")(function* (
  sql: SqlClient.SqlClient,
  event: HealthEvent,
) {
  const now = yield* Clock.currentTimeMillis;
  yield* sql`
    INSERT INTO health_events (at, kind, subject_id, detail, value_ms)
    VALUES (${isoOf(now)}, ${event.kind}, ${event.subjectId}, ${event.detail}, ${event.valueMs ?? null})
  `;
  if (now - sweptAtMs < HOUR_MS) return;
  sweptAtMs = now;
  yield* sql`DELETE FROM health_events WHERE at < ${isoOf(now - RETENTION_MS)}`;
});

/** Keeps one event. It never fails: what it reports on must go on without it. */
export const recordHealthEvent = (sql: SqlClient.SqlClient, event: HealthEvent) =>
  insert(sql, event).pipe(
    Effect.catchCause((cause) =>
      Effect.logWarning("Could not keep a health event", { kind: event.kind, cause }),
    ),
  );

/** EventLoopMonitor's log sits next to the trace file. */
export const stallLogPathOf = (serverTracePath: string) =>
  serverTracePath.replace(/[^/\\]+$/u, "event-loop-stalls.ndjson");

const wholeOf = (value: unknown) =>
  typeof value === "number" && Number.isFinite(value) && value >= 0 ? Math.round(value) : undefined;

const optional = <Key extends string>(key: Key, value: unknown) => {
  const whole = wholeOf(value);
  return (whole === undefined ? {} : { [key]: whole }) as { readonly [K in Key]?: number };
};

/** The pauses and stalls since `since` in the monitor's log, newest first. */
export const pausesIn = (log: string, since: string): ServerHealthResult["pauses"] => {
  const pauses: Array<ServerHealthResult["pauses"][number]> = [];
  for (const line of log.split("\n")) {
    if (line.trim() === "") continue;
    let entry: Record<string, unknown>;
    try {
      const parsed: unknown = JSON.parse(line);
      if (typeof parsed !== "object" || parsed === null) continue;
      entry = parsed as Record<string, unknown>;
    } catch {
      continue;
    }
    if (typeof entry.time !== "string" || entry.time < since) continue;
    const ms = typeof entry.pausedMs === "number" ? entry.pausedMs : entry.delayMaxMs;
    if (typeof ms !== "number" || !Number.isFinite(ms) || ms < 0) continue;
    const cpuUserMs = wholeOf(entry.cpuUserMs);
    const cpuSystemMs = wholeOf(entry.cpuSystemMs);
    pauses.push({
      at: entry.time,
      kind: typeof entry.pausedMs === "number" ? "pause" : "stall",
      ms: Math.round(ms),
      ...(cpuUserMs === undefined || cpuSystemMs === undefined
        ? {}
        : { cpuMs: cpuUserMs + cpuSystemMs }),
      ...optional("windowMs", entry.windowMs),
      ...optional("throttledMs", entry.throttledMs),
      ...optional("rssMb", entry.rssMb),
      ...optional("majorPageFaults", entry.majorPageFaults),
    });
  }
  return pauses.toSorted((left, right) => right.at.localeCompare(left.at)).slice(0, MAX_PAUSES);
};

interface CountRow {
  readonly subjectId: string;
  readonly name: string | null;
  readonly detail: string;
  readonly count: number;
  readonly lastAt: string;
}

/** Rows of (subject, detail, count) as one entry per subject, the most affected first. */
const bySubject = (rows: ReadonlyArray<CountRow>) => {
  const subjects = new Map<
    string,
    {
      name: string | null;
      total: number;
      lastAt: string;
      details: Array<{ detail: string; count: number }>;
    }
  >();
  for (const row of rows) {
    const subject = subjects.get(row.subjectId) ?? {
      name: row.name,
      total: 0,
      lastAt: row.lastAt,
      details: [],
    };
    subject.total += row.count;
    if (row.lastAt > subject.lastAt) subject.lastAt = row.lastAt;
    subject.details.push({ detail: row.detail, count: row.count });
    subjects.set(row.subjectId, subject);
  }
  return [...subjects.entries()]
    .map(([id, subject]) => ({
      id,
      ...subject,
      details: subject.details.toSorted((left, right) => right.count - left.count),
    }))
    .toSorted((left, right) => right.total - left.total);
};

/** The monitor's log as text; empty when there is none yet. */
export const readStallLog = Effect.fn("HealthEvents.readStallLog")(function* (
  serverTracePath: string,
) {
  const fileSystem = yield* FileSystem.FileSystem;
  return yield* fileSystem
    .readFileString(stallLogPathOf(serverTracePath))
    .pipe(Effect.orElseSucceed(() => ""));
});

/** The Health page's figures; `stallLog` is the monitor's log (`readStallLog`). */
export const readHealth = Effect.fn("HealthEvents.readHealth")(function* (
  sql: SqlClient.SqlClient,
  stallLog: string,
) {
  const since = isoOf((yield* Clock.currentTimeMillis) - WINDOW_HOURS * HOUR_MS);
  const ends = yield* sql<CountRow>`
    SELECT h.subject_id AS "subjectId", e.name AS name, h.detail AS detail,
      COUNT(*) AS count, MAX(h.at) AS "lastAt"
    FROM health_events h LEFT JOIN environments e ON e.environment_id = h.subject_id
    WHERE h.kind = 'connection-ended' AND h.at >= ${since}
    GROUP BY h.subject_id, h.detail
  `;
  const failures = yield* sql<CountRow>`
    SELECT h.subject_id AS "subjectId", a.name AS name, h.detail AS detail,
      COUNT(*) AS count, MAX(h.at) AS "lastAt"
    FROM health_events h LEFT JOIN ai_accounts a ON a.account_id = h.subject_id
    WHERE h.kind = 'ai-account-failed' AND h.at >= ${since}
    GROUP BY h.subject_id, h.detail
  `;
  return {
    windowHours: WINDOW_HOURS,
    machines: bySubject(ends).map((machine) => ({
      environmentId: machine.id,
      name: machine.name,
      ended: machine.total,
      lastEndedAt: machine.lastAt,
      reasons: machine.details.map(({ detail, count }) => ({ reason: detail, count })),
    })),
    accounts: bySubject(failures).map((account) => ({
      accountId: account.id,
      name: account.name,
      failed: account.total,
      lastFailedAt: account.lastAt,
      statuses: account.details.map(({ detail, count }) => ({ status: detail, count })),
    })),
    pauses: pausesIn(stallLog, since),
  } satisfies ServerHealthResult;
});
