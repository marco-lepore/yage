import type postgres from "postgres";
import { NetworkError } from "./index.js";
import type { Action, Store } from "./http/store.js";

/** Run once in a migration, using the same schema as the game connection. */
export const networkReceiptTable = `CREATE TABLE yage_network_receipts (
  api text NOT NULL,
  player_id text NOT NULL,
  request_id text NOT NULL,
  payload text NOT NULL,
  reply text,
  PRIMARY KEY (api, player_id, request_id)
)`;

/** The caller owns the postgres.js pool. Handlers must use the supplied transaction. */
export function createPostgresStore(
  sql: postgres.Sql,
): Store<postgres.TransactionSql> {
  function once(
    { api, playerId, requestId, payload }: Action,
    run: (db: postgres.TransactionSql) => Promise<string>,
    project?: (db: postgres.TransactionSql, outcome: string) => Promise<string>,
  ) {
    // A concurrent insert waits for the winner. At READ COMMITTED the next
    // statement sees its committed receipt, even if the request arrived earlier.
    return sql.begin("isolation level read committed", async (db) => {
      const claim = await db`
        INSERT INTO yage_network_receipts(api, player_id, request_id, payload)
        VALUES (${api}, ${playerId}, ${requestId}, ${payload})
        ON CONFLICT (api,player_id,request_id) DO NOTHING RETURNING request_id
      `;
      if (!claim.length) {
        const [receipt] = await db<{ payload: string; reply: string | null }[]>`
          SELECT payload,reply FROM yage_network_receipts
          WHERE api=${api} AND player_id=${playerId} AND request_id=${requestId}
        `;
        if (!receipt || receipt.reply === null)
          throw new Error("Missing network receipt");
        if (receipt.payload !== payload)
          throw new NetworkError("request_id_reused", 409);
        return project ? project(db, receipt.reply) : receipt.reply;
      }
      const reply = await run(db);
      await db`UPDATE yage_network_receipts SET reply=${reply}
        WHERE api=${api} AND player_id=${playerId} AND request_id=${requestId}`;
      return project ? project(db, reply) : reply;
    });
  }
  return {
    read: (run) => sql.begin("read only", run),
    once,
    onceProjected: once,
  };
}
