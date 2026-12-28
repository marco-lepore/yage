import postgres from "postgres";
import { test, expect } from "vitest";
import { createPostgresStore, networkReceiptTable } from "./postgres.js";

// Opt in on a disposable database. Use normal PGUSER, PGPORT, PGDATABASE, etc.
const host = process.env.YAGE_TEST_PGHOST;
test.skipIf(!host)(
  "serializes concurrent claims and rolls back state and receipt together",
  async () => {
    const schema = "network_" + crypto.randomUUID().replaceAll("-", "");
    const sql = postgres({
      host: host ?? "",
      connection: { search_path: schema },
      onnotice: () => {},
    });
    try {
      await sql`CREATE SCHEMA ${sql(schema)}`;
      await sql.unsafe(networkReceiptTable);
      await sql`CREATE TABLE rewards (player text)`;
      const store = createPostgresStore(sql);
      const action = {
        api: "shop",
        playerId: "a",
        requestId: "one",
        payload: "[]",
      };
      let calls = 0;
      const run = () =>
        store.once(action, async (db) => {
          calls++;
          await db`INSERT INTO rewards VALUES ('a')`;
          return '"ok"';
        });
      await expect(
        store.once(action, async (db) => {
          await db`INSERT INTO rewards VALUES ('a')`;
          throw new Error("abort");
        }),
      ).rejects.toThrow("abort");
      expect(await Promise.all(Array.from({ length: 8 }, run))).toEqual(
        Array(8).fill('"ok"'),
      );
      expect(calls).toBe(1);
      await expect(
        store.once({ ...action, payload: "[1]" }, async () => ""),
      ).rejects.toMatchObject({ status: 409 });
      await expect(
        store.read(async (db) => {
          await db`DELETE FROM rewards`;
          return "";
        }),
      ).rejects.toMatchObject({ code: "25006" });
      expect(await sql`SELECT * FROM rewards`).toEqual([{ player: "a" }]);
    } finally {
      try {
        await sql`DROP SCHEMA IF EXISTS ${sql(schema)} CASCADE`;
      } finally {
        await sql.end();
      }
    }
  },
);
