import * as Effect from "effect/Effect";
import * as SqlClient from "effect/sql/SqlClient";

/**
 * A Project's memory: one text the Hub keeps per Project and gives to every agent session of its
 * Threads. `updated_via` says whether a person saved it or an agent added the last note.
 */
export default Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  yield* sql`
    CREATE TABLE IF NOT EXISTS project_memory (
      project_id TEXT PRIMARY KEY,
      body TEXT NOT NULL,
      revision INTEGER NOT NULL,
      updated_at TEXT NOT NULL,
      updated_by_user_id TEXT,
      updated_via TEXT NOT NULL
    )
  `;
});
