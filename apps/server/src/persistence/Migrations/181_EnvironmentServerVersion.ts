import * as Effect from "effect/Effect";
import * as SqlClient from "effect/sql/SqlClient";

/** The version a machine's server said in its last hello: the Hub shows the ones behind it. */
export default Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  yield* sql`ALTER TABLE environments ADD COLUMN last_server_version TEXT`;
});
