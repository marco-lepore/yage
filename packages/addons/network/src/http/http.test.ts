import { expect, expectTypeOf, test, vi } from "vitest";
import { z } from "zod";
import { command, defineApi, NetworkError, query } from "../index.js";
import { createClient, createHttpClient } from "./client.js";
import {
  createDispatcher,
  createHttpServer,
  createMemoryStore,
} from "./server.js";

const wallet = z.strictObject({ gold: z.int().nonnegative() });
const shop = defineApi("shop-v1", {
  balance: query(wallet),
  price: query(z.string(), z.int()),
  purchase: command(
    z.strictObject({ item: z.literal(["axe", "bow", "broken", "secret"]) }),
    wallet,
  ),
});

function example() {
  const onError = vi.fn();
  const buy = vi.fn();
  const handler = createHttpServer(shop, {
    basePath: "/api",
    maxBodyBytes: 64,
    onError,
    authenticate: (token) =>
      token === "alice" || token === "bob" ? token : null,
    store: createMemoryStore(new Map<string, number>()),
    handlers: {
      balance({ playerId, db }) {
        const gold = db.get(playerId) ?? 5;
        db.clear(); // only a snapshot
        return { gold };
      },
      price: (_ctx, id) => (id === "bow" ? 2 : 3),
      async purchase({ playerId, db }, { item }) {
        buy(playerId, item);
        const gold = (db.get(playerId) ?? 5) - (item === "bow" ? 2 : 3);
        db.set(playerId, gold);
        if (item === "secret") throw new Error("private");
        if (item === "broken") return { gold: -1 };
        if (gold < 0) throw new NetworkError("out_of_gold", 409);
        return { gold };
      },
    },
  });
  const endpoint = "https://game.test/api/";
  const connect = (token: string) =>
    createHttpClient(shop, {
      endpoint,
      token: () => token,
      fetch: (url, opts) => handler(new Request(url, opts)),
    });
  const raw = (path: string, body: string, key?: string) =>
    handler(
      new Request(endpoint + "shop-v1/" + path, {
        method: "POST",
        headers: {
          authorization: "Bearer alice",
          ...(key && { "idempotency-key": key }),
        },
        body,
      }),
    );
  return { connect, buy, onError, handler, raw };
}

test("concurrent retries return one receipt per player even after a later purchase", async () => {
  const { connect, buy } = example();
  const alice = connect("alice");
  expectTypeOf(alice.balance).returns.toEqualTypeOf<
    Promise<{ gold: number }>
  >();
  expect(await alice.price("bow")).toBe(2);
  const retry = () => alice.purchase({ item: "bow" }, { requestId: "req_1" });
  expect(await Promise.all([retry(), retry()])).toEqual([
    { gold: 3 },
    { gold: 3 },
  ]);
  expect(buy).toHaveBeenCalledTimes(1);
  await alice.purchase({ item: "axe" }, { requestId: "req_2" });
  expect(await retry()).toEqual({ gold: 3 });
  await expect(
    alice.purchase({ item: "axe" }, { requestId: "req_1" }),
  ).rejects.toMatchObject({ code: "request_id_reused", status: 409 });
  await expect(
    alice.purchase({ item: "bow" }, { requestId: "req_3" }),
  ).rejects.toMatchObject({ code: "out_of_gold" });
  expect(await alice.balance()).toEqual({ gold: 0 });
  expect(await alice.balance()).toEqual({ gold: 0 });
  expect(
    await connect("bob").purchase({ item: "bow" }, { requestId: "req_1" }),
  ).toEqual({ gold: 3 });
});

test("rolls back errors and invalid replies, reports internals only on the server", async () => {
  const { connect, onError } = example();
  const client = connect("alice");
  for (const item of ["secret", "broken"] as const) {
    await expect(
      client.purchase({ item }, { requestId: "retry" }),
    ).rejects.toMatchObject({
      code: "internal",
      message: "internal",
      status: 500,
    });
  }
  expect(onError).toHaveBeenCalledTimes(2);
  expect(
    await client.purchase({ item: "bow" }, { requestId: "retry" }),
  ).toEqual({ gold: 3 });
});

test("checks identity, route, size, input and idempotency before writes", async () => {
  const { connect, buy, handler, raw } = example();
  await expect(connect("invalid").balance()).rejects.toMatchObject({
    status: 401,
  });
  expect((await handler(new Request("https://game.test"))).status).toBe(405);
  expect((await raw("constructor", "null")).status).toBe(404);
  expect((await raw("balance", "{}")).status).toBe(400);
  expect((await raw("purchase", "x".repeat(65))).status).toBe(413);
  for (const body of [
    '{"item":"bow","playerId":"bob"}',
    '{"item":"bow","gold":999}',
    "{",
  ]) {
    expect((await raw("purchase", body, "a")).status).toBe(400);
  }
  expect((await raw("purchase", '{"item":"bow"}')).status).toBe(400);
  expect((await raw("purchase", '{"item":"bow"}', "!")).status).toBe(400);
  await expect(
    // @ts-expect-error Every command requires a stable key.
    connect("alice").purchase({ item: "bow" }),
  ).rejects.toMatchObject({ code: "invalid_request_id" });
  expect(buy).not.toHaveBeenCalled();
});

test("custom transport binds verified identity, time and a canonical payload", async () => {
  const add = command(z.record(z.string(), z.number()), z.number());
  const api = defineApi("scores", { add, replace: add });
  const dispatch = createDispatcher(api, {
    now: () => 12,
    store: createMemoryStore({ total: 0 }),
    handlers: {
      add: ({ db, now, playerId }, data) => {
        expect(playerId).toBe("alice");
        return (db.total +=
          now + Object.values(data).reduce((a, b) => a + b, 0));
      },
      replace: () => 0,
    },
  });
  const client = createClient(api, (call) =>
    dispatch({ ...call, playerId: "alice" }),
  );
  const options = { requestId: "a" };
  expect(await client.add({ a: 1, b: 2 }, options)).toBe(15);
  expect(await client.add({ b: 2, a: 1 }, options)).toBe(15);
  await expect(client.replace({ b: 2, a: 1 }, options)).rejects.toMatchObject({
    status: 409,
  });
  await expect(
    dispatch({ playerId: "alice", operation: "toString", input: null }),
  ).rejects.toMatchObject({ status: 404 });
  expect(() => defineApi("then", {})).toThrow();
  await expect(
    createClient(api, async () => "bad").add({}, options),
  ).rejects.toThrow();
});

test("a lossy JSON reply cannot commit a command, even with a permissive validator", async () => {
  const api = defineApi("example", { bump: command(z.int(), z.unknown()) });
  let reply: unknown;
  const dispatch = createDispatcher(api, {
    store: createMemoryStore({ total: 0 }),
    handlers: {
      bump({ db }) {
        return { total: ++db.total, reply };
      },
    },
  });
  const run = () =>
    dispatch({ operation: "bump", playerId: "a", requestId: "req", input: 1 });
  for (reply of [new Date(0), NaN, undefined, BigInt(1), { value: Infinity }]) {
    await expect(run()).rejects.toThrow("Expected finite JSON data");
  }
  reply = null;
  expect(await run()).toEqual({ total: 1, reply: null });
});
