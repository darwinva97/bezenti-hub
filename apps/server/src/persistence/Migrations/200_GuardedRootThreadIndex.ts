import * as Effect from "effect/Effect";
import * as SqlClient from "effect/sql/SqlClient";

// 116's unguarded rootThreadId index made a malformed thread payload unwritable. 192's
// json_valid-guarded index on the same path serves the masker's reads instead.
export default Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  yield* sql`DROP INDEX IF EXISTS orchestration_v2_projection_threads_root_idx`;
});
