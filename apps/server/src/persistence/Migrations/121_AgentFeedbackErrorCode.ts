import * as Effect from "effect/Effect";
import * as SqlClient from "effect/sql/SqlClient";

export default Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  // Earlier L3 builds dropped this table from L3-owned databases.
  const table = yield* sql`
    SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'agent_feedback'
  `;
  if (table.length === 0) return;

  // The failed tool call an unprompted report follows. With the subject it names the problem, so
  // a repeat of one is found here and kept on this machine.
  yield* sql`ALTER TABLE agent_feedback ADD COLUMN error_code TEXT`;
  yield* sql`CREATE INDEX agent_feedback_problem_idx ON agent_feedback(subject, created_at)`;
});
