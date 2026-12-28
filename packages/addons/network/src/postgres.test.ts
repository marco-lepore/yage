import postgres from "postgres";
import { test, expect, vi } from "vitest";
import { z } from "zod";
import { command, defineApi } from "./index.js";
import {
  createDispatcher,
  createSyncDispatcher,
  projectedCommand,
  type Handlers,
} from "./http/server.js";
import { createPostgresStore, networkReceiptTable } from "./postgres.js";

test("rejecting a lazy PostgreSQL query in a sync handler does not start it", async () => {
  const sql = postgres({ max: 1 });
  try {
    const lazy = sql`SELECT 1`;
    const then = vi.spyOn(lazy, "then");
    const caught = vi.spyOn(lazy, "catch");
    const api = defineApi("test", { draw: command(z.int(), z.unknown()) });
    const dispatch = createSyncDispatcher(api, {
      store: { read: (run) => run(null), once: (_, run) => run(null) },
      handlers: {
        // @ts-expect-error Even a permissive codec cannot admit a lazy query.
        draw: () => lazy,
      },
    });
    expect(() =>
      dispatch({
        operation: "draw",
        playerId: "alice",
        input: 1,
        requestId: "req",
      }),
    ).toThrow("synchronous");
    expect(then).not.toHaveBeenCalled();
    expect(caught).not.toHaveBeenCalled();
  } finally {
    await sql.end();
  }
});

// Opt in on a disposable database. Use normal PGUSER, PGPORT, PGDATABASE, etc.
const host = process.env.YAGE_TEST_PGHOST;
async function withStore(run: (sql: postgres.Sql) => Promise<void>) {
  const schema = "network_" + crypto.randomUUID().replaceAll("-", "");
  const sql = postgres({
    host: host ?? "",
    connection: { search_path: schema },
    onnotice: () => {},
  });
  try {
    await sql`CREATE SCHEMA ${sql(schema)}`;
    await sql.unsafe(networkReceiptTable);
    await run(sql);
  } finally {
    try {
      await sql`DROP SCHEMA IF EXISTS ${sql(schema)} CASCADE`;
    } finally {
      await sql.end();
    }
  }
}
test.skipIf(!host)(
  "serializes concurrent claims and rolls back state and receipt together",
  () =>
    withStore(async (sql) => {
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
    }),
);

test.skipIf(!host)(
  "projects a fresh wallet on concurrent retries and rolls back an invalid first view",
  () =>
    withStore(async (sql) => {
      await sql`CREATE TABLE wallets(player text PRIMARY KEY, tickets int)`;
      await sql`INSERT INTO wallets VALUES ('alice', 6)`;
      const api = defineApi("shop", {
        draw: command(
          z.int(),
          z.strictObject({ reward: z.int(), tickets: z.int().nonnegative() }),
        ),
      });
      let badView = true;
      const handlers: Handlers<typeof api.operations, postgres.TransactionSql> =
        {
          draw: projectedCommand({
            outcome: z.int(),
            async execute({ db, playerId }, count) {
              await db`UPDATE wallets SET tickets = tickets - ${count} WHERE player = ${playerId}`;
              return count * 2;
            },
            async project({ db, playerId }, reward) {
              const [row] = await db<
                { tickets: number }[]
              >`SELECT tickets FROM wallets WHERE player = ${playerId}`;
              return { reward, tickets: badView ? -1 : (row?.tickets ?? -1) };
            },
          }),
        };
      const dispatch = createDispatcher(api, {
        store: createPostgresStore(sql),
        handlers,
      });
      const draw = (input = 5, requestId = "draw") =>
        dispatch({ operation: "draw", playerId: "alice", input, requestId });
      await expect(draw()).rejects.toThrow();
      expect(await sql`SELECT tickets FROM wallets`).toEqual([{ tickets: 6 }]);
      expect(await sql`SELECT * FROM yage_network_receipts`).toEqual([]);
      badView = false;
      expect(
        await Promise.all(Array.from({ length: 8 }, () => draw())),
      ).toEqual(Array(8).fill({ reward: 10, tickets: 1 }));
      expect(await sql`SELECT reply FROM yage_network_receipts`).toEqual([
        { reply: "10" },
      ]);
      await draw(1, "last");
      expect(await draw()).toEqual({ reward: 10, tickets: 0 });
      await expect(draw(1)).rejects.toMatchObject({ status: 409 });
    }),
);
