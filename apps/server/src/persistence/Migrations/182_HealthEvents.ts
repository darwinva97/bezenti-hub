import * as Effect from "effect/Effect";
import * as SqlClient from "effect/sql/SqlClient";

/** What went wrong lately, for the Owner's Health page: connections that ended, accounts that failed. */
export default Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  yield* sql`
    CREATE TABLE IF NOT EXISTS health_events (
      event_id INTEGER PRIMARY KEY AUTOINCREMENT,
      at TEXT NOT NULL,
      kind TEXT NOT NULL,
      subject_id TEXT NOT NULL,
      detail TEXT NOT NULL,
      value_ms INTEGER
    )
  `;
  yield* sql`CREATE INDEX IF NOT EXISTS health_events_at_idx ON health_events (at)`;
});
