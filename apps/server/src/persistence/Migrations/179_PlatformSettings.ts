import * as Effect from "effect/Effect";
import * as SqlClient from "effect/sql/SqlClient";

// Issue #27: the Owner's Platform settings, one row. Other Users' Personal spaces are listed to
// the Owner only once this is turned on: off on new and existing Hubs alike.
export default Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  yield* sql`
    CREATE TABLE platform_settings (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      list_others_personal_spaces INTEGER NOT NULL DEFAULT 0,
      updated_at TEXT,
      updated_by TEXT REFERENCES users(user_id)
    )
  `;
  yield* sql`INSERT INTO platform_settings (id) VALUES (1)`;
});
