import type { DatabaseSync } from "node:sqlite";
import { NetworkError } from "../../src/index.js";
import type { Action, SyncStore } from "../../src/http/server.js";

/** One SQLite connection per realm. The caller owns its lifetime. */
export function sqliteStore(db: DatabaseSync): SyncStore<DatabaseSync> {
  db.exec(`CREATE TABLE IF NOT EXISTS receipts (
    api TEXT NOT NULL, player TEXT NOT NULL, request TEXT NOT NULL,
    payload TEXT NOT NULL, result TEXT NOT NULL,
    PRIMARY KEY (api, player, request)
  )`);
  const lookup = db.prepare(
    "SELECT payload, result FROM receipts WHERE api = ? AND player = ? AND request = ?",
  );
  const insert = db.prepare("INSERT INTO receipts VALUES (?, ?, ?, ?, ?)");

  function once(
    action: Action,
    run: (db: DatabaseSync) => string,
    project?: (db: DatabaseSync, result: string) => string,
  ) {
    const key = [action.api, action.playerId, action.requestId];
    db.exec("BEGIN IMMEDIATE");
    try {
      const row = lookup.get(...key);
      if (row && row.payload !== action.payload)
        throw new NetworkError("request_id_reused", 409);
      const result = row ? String(row.result) : run(db);
      if (!row) insert.run(...key, action.payload, result);
      const reply = project ? project(db, result) : result;
      db.exec("COMMIT");
      return reply;
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }
  }

  return {
    read(run) {
      db.exec("BEGIN");
      try {
        return run(db);
      } finally {
        db.exec("ROLLBACK");
      }
    },
    once,
    onceProjected: once,
  };
}
