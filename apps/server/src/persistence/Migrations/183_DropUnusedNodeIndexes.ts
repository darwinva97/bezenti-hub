import * as Effect from "effect/Effect";
import * as SqlClient from "effect/sql/SqlClient";

// Ancestor walks use node_id; no query filters nodes by these columns.
// The turn_items provider_turn index stays: native questions here have no (thread_id, type) index.
export default Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  yield* sql`DROP INDEX IF EXISTS orchestration_v2_projection_nodes_parent_idx`;
  yield* sql`DROP INDEX IF EXISTS orchestration_v2_projection_nodes_provider_turn_idx`;
});
