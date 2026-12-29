import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { expect, test, vi } from "vitest";
import { ErrorBoundary, Logger } from "@yagejs/core";
import { z } from "zod";
import { command, defineApi, query } from "../../src/index.js";
import {
  createSyncDispatcher,
  projectedCommand,
  type SyncHandlers,
} from "../../src/http/server.js";
import { sqliteStore } from "./store.js";

const state = z.strictObject({
  tickets: z.int().nonnegative(),
  marches: z.int(),
});
const pulls = z.array(z.int());
const realm = defineApi("realm", {
  state: query(state),
  draw: command(
    z.strictObject({ count: z.literal([1, 5]) }),
    z.strictObject({ pulls, state }),
  ),
  march: command(z.int(), state),
});
function view(db: DatabaseSync) {
  return state.parse(db.prepare("SELECT tickets, marches FROM world").get());
}
function open(file: string) {
  const db = new DatabaseSync(file);
  db.exec(
    "CREATE TABLE IF NOT EXISTS world AS SELECT 6 AS tickets, 0 AS marches",
  );
  const dispatch = createSyncDispatcher(realm, {
    store: sqliteStore(db),
    handlers: {
      state: ({ db }) => view(db),
      draw: projectedCommand({
        outcome: pulls,
        execute({ db }, { count }) {
          db.prepare("UPDATE world SET tickets = tickets - ?").run(count);
          return Array.from({ length: count }, (_, i) => i + 1);
        },
        project({ db }, pulls) {
          return { pulls, state: view(db) };
        },
      }),
      march({ db }, amount) {
        db.prepare("UPDATE world SET marches = marches + ?").run(amount);
        return view(db);
      },
    } satisfies SyncHandlers<typeof realm.operations, DatabaseSync>,
  });
  return { db, dispatch };
}

test("retries a draw after restart with the original pulls and the current realm", () => {
  const dir = mkdtempSync(join(tmpdir(), "network-"));
  const file = join(dir, "realm.sqlite");
  let host = open(file);
  const draw = {
    operation: "draw",
    playerId: "a",
    requestId: "one",
    input: { count: 5 },
  };
  const expected = [1, 2, 3, 4, 5];
  try {
    expect(host.dispatch(draw)).toEqual({
      pulls: expected,
      state: { tickets: 1, marches: 0 },
    });
    expect(host.db.prepare("SELECT result FROM receipts").all()).toEqual([
      { result: JSON.stringify(expected) },
    ]);
    const march = { ...draw, operation: "march", requestId: "two", input: 1 };
    host.dispatch(march);
    host.dispatch({ ...draw, requestId: "three", input: { count: 1 } });
    host.db.close();
    host = open(file);
    expect(host.dispatch(draw)).toEqual({
      pulls: expected,
      state: { tickets: 0, marches: 1 },
    });
    expect(host.dispatch(march)).toEqual({ tickets: 1, marches: 1 });
    expect(host.dispatch({ ...draw, operation: "state", input: null })).toEqual(
      { tickets: 0, marches: 1 },
    );
    expect(() => host.dispatch({ ...draw, input: { count: 1 } })).toThrow(
      "request_id_reused",
    );
  } finally {
    host.db.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test("rolls back both the spend and receipt on a late failure", () => {
  const { db, dispatch } = open(":memory:");
  const draw = {
    operation: "draw",
    playerId: "a",
    requestId: "one",
    input: { count: 5 },
  };
  try {
    db.exec(`CREATE TRIGGER failed AFTER INSERT ON receipts
      BEGIN SELECT RAISE(ABORT, 'ledger full'); END;`);
    expect(() => dispatch(draw)).toThrow("ledger full");
    expect(view(db).tickets).toBe(6);
    expect(db.prepare("SELECT * FROM receipts").all()).toEqual([]);
    db.exec("DROP TRIGGER failed");
    expect(dispatch(draw)).toMatchObject({ state: { tickets: 1 } });
    db.exec("UPDATE receipts SET result = 'false'");
    expect(() => dispatch(draw)).toThrow();
    expect(view(db).tickets).toBe(1);
  } finally {
    db.close();
  }
});

test("rejects promises and thenables before a synchronous transaction commits", async () => {
  const api = defineApi("test", { spend: command(z.number(), z.number()) });
  const db = new DatabaseSync(":memory:");
  try {
    db.exec("CREATE TABLE spends (amount INTEGER)");
    const store = sqliteStore(db);
    const spend = {
      playerId: "a",
      operation: "spend",
      requestId: "one",
      input: 1,
    };
    const handler = ({ db }: { db: DatabaseSync }) => {
      db.prepare("INSERT INTO spends VALUES (1)").run();
      return Promise.reject<number>(new Error("too late"));
    };
    const output = vi.fn();
    const errorBoundary = new ErrorBoundary(new Logger({ output }));
    const ordinary = createSyncDispatcher(api, {
      store,
      errorBoundary,
      handlers: {
        // @ts-expect-error Async handlers cannot run in a synchronous transaction.
        spend: handler,
      },
    });
    const asyncExecution = createSyncDispatcher(api, {
      store,
      errorBoundary,
      handlers: {
        // @ts-expect-error Projected execution must also be synchronous.
        spend: projectedCommand({
          outcome: z.number(),
          execute: handler,
          project: (_ctx, amount) => amount,
        }),
      },
    });
    const asyncProjection = createSyncDispatcher(api, {
      store,
      errorBoundary,
      handlers: {
        // @ts-expect-error The public projection must finish before commit.
        spend: projectedCommand({
          outcome: z.number(),
          execute: () => 1,
          project: handler,
        }),
      },
    });
    let started = false;
    const thenable = createSyncDispatcher(api, {
      store,
      errorBoundary,
      handlers: {
        // @ts-expect-error Foreign thenables also violate the contract.
        spend: () => ({
          then(resolve: (x: number) => void) {
            started = true;
            resolve(1);
          },
        }),
      },
    });
    for (const run of [ordinary, asyncExecution, asyncProjection, thenable]) {
      expect(() => run(spend)).toThrow("synchronous");
      expect(db.prepare("SELECT * FROM spends").all()).toEqual([]);
      expect(db.prepare("SELECT * FROM receipts").all()).toEqual([]);
    }
    await Promise.resolve();
    expect(started).toBe(false);
    const errors = errorBoundary.getCallbackErrors();
    expect(
      errors.filter((e) => e.error === "too late").map((e) => e.kind),
    ).toEqual(["Network spend", "Network spend", "Network spend project"]);
    expect(errors.filter((e) => e.error.includes("synchronous"))).toHaveLength(
      4,
    );
    expect(output).toHaveBeenCalledTimes(7);
  } finally {
    db.close();
  }
});

test("checks identity, input and projection before committing a spend", () => {
  const { db, dispatch } = open(":memory:");
  const draw = {
    playerId: "a",
    operation: "draw",
    requestId: "a",
    input: { count: 5 },
  };
  try {
    expect(() => dispatch({ ...draw, playerId: "" })).toThrow("unauthorized");
    expect(() => dispatch({ ...draw, input: { count: 2 } })).toThrow(
      "invalid_input",
    );
    expect(() => dispatch({ ...draw, requestId: "??" })).toThrow(
      "invalid_request_id",
    );
    expect(() => dispatch({ ...draw, operation: "constructor" })).toThrow(
      "unknown_operation",
    );
    expect(() => dispatch({ ...draw, operation: "state" })).toThrow(
      "invalid_input",
    );
    expect(view(db).tickets).toBe(6);
    dispatch(draw);
    expect(() => dispatch({ ...draw, requestId: "b" })).toThrow();
    expect(view(db).tickets).toBe(1);
    expect(db.prepare("SELECT request FROM receipts").all()).toEqual([
      { request: "a" },
    ]);
    expect(
      dispatch({ ...draw, requestId: "b", input: { count: 1 } }),
    ).toMatchObject({ state: { tickets: 0 } });
  } finally {
    db.close();
  }
});
