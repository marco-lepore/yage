import { expect, test, vi } from "vitest";
import { z } from "zod";
import { command, defineApi, NetworkError, query } from "../index.js";
import { createHttpClient } from "./client.js";
import {
  createDispatcher,
  createHttpServer,
  createMemoryStore,
  projectedCommand,
  type Handlers,
} from "./server.js";

const outcome = z.strictObject({ reward: z.int(), privateSeed: z.int() });
const draw = command(
  z.int().positive(),
  z.strictObject({ reward: z.int(), tickets: z.int().nonnegative() }),
);
const api = defineApi("rewards", { draw, tickets: query(z.int()) });
const request = {
  operation: "draw",
  playerId: "alice",
  input: 5,
  requestId: "draw-1",
};
type Wallet = { tickets: number };

test("projects concurrent retries inside the transaction and authorizes every replay over HTTP", async () => {
  const store = createMemoryStore({ tickets: 6 });
  let allowed = true;
  const now = vi.fn(() => 100);
  const grant = vi.fn();
  const view = vi.fn();
  const handlers: Handlers<typeof api.operations, Wallet> = {
    tickets: ({ db }) => db.tickets,
    draw: projectedCommand({
      outcome,
      async execute({ db, playerId, now }, count) {
        grant(playerId, now, count);
        db.tickets -= count;
        return { reward: count * 2, privateSeed: 93 };
      },
      async project({ db, playerId, now }, result, count) {
        view(playerId, now, count, result.privateSeed);
        if (!allowed) throw new NetworkError("denied", 403);
        return { reward: result.reward, tickets: db.tickets };
      },
    }),
  };
  const host = createHttpServer(api, {
    store,
    now,
    handlers,
    authenticate: (token) => token,
  });
  const client = createHttpClient(api, {
    endpoint: "https://test.invalid",
    token: "alice",
    fetch: (input, init) => host(new Request(input, init)),
  });
  const submit = () => client.draw(5, { requestId: "one" });
  expect(await Promise.all([submit(), submit()])).toEqual([
    { reward: 10, tickets: 1 },
    { reward: 10, tickets: 1 },
  ]);
  expect(grant).toHaveBeenCalledExactlyOnceWith("alice", 100, 5);
  expect(view).toHaveBeenCalledTimes(2);
  expect(now).toHaveBeenCalledTimes(2);
  await client.draw(1, { requestId: "two" });
  allowed = false;
  await expect(submit()).rejects.toMatchObject({ status: 403 });
  allowed = true;
  now.mockReturnValue(200);
  expect(await submit()).toEqual({ reward: 10, tickets: 0 });
  expect(view).toHaveBeenLastCalledWith("alice", 200, 5, 93);
  await expect(client.draw(1, { requestId: "one" })).rejects.toMatchObject({
    status: 409,
  });
  expect(grant).toHaveBeenCalledTimes(2);
  expect(view).toHaveBeenCalledTimes(5);
});

test("rolls back invalid outcomes and first replies, retaining a valid receipt on failed replay", async () => {
  const store = createMemoryStore({ tickets: 6 });
  let mode = "outcome";
  const dispatch = createDispatcher(api, {
    store,
    handlers: {
      tickets: ({ db }) => db.tickets,
      draw: projectedCommand({
        outcome,
        execute({ db }, count) {
          db.tickets -= count;
          return { reward: mode === "outcome" ? Infinity : 42, privateSeed: 1 };
        },
        project({ db }, result) {
          if (mode === "throw") throw new Error("failed view");
          return {
            reward: result.reward,
            tickets: mode === "reply" ? -1 : db.tickets,
          };
        },
      }),
    } satisfies Handlers<typeof api.operations, Wallet>,
  });
  const balance = () =>
    dispatch({ ...request, operation: "tickets", input: null });
  for (mode of ["outcome", "reply", "throw"]) {
    await expect(dispatch(request)).rejects.toThrow();
    expect(await balance()).toBe(6);
  }
  mode = "ok";
  expect(await dispatch(request)).toEqual({ reward: 42, tickets: 1 });
  mode = "reply";
  await expect(dispatch(request)).rejects.toThrow();
  mode = "ok";
  expect(await dispatch(request)).toEqual({ reward: 42, tickets: 1 });
});

test("rejects incompatible stores and receipt formats before revealing a private outcome", async () => {
  const store = createMemoryStore({ tickets: 6 });
  const handlers: Handlers<typeof api.operations, Wallet> = {
    tickets: ({ db }) => db.tickets,
    draw: projectedCommand({
      outcome,
      execute: () => ({ reward: 1, privateSeed: 123 }),
      project: ({ db }, value) => ({
        reward: value.reward,
        tickets: db.tickets,
      }),
    }),
  };
  const { read, once } = store;
  expect(() =>
    createDispatcher(api, { store: { read, once }, handlers }),
  ).toThrow("onceProjected");
  const misconfigured = createDispatcher(api, {
    store: {
      read,
      once,
      onceProjected: (action, execute) => once(action, execute),
    },
    handlers,
  });
  await expect(misconfigured(request)).rejects.toThrow(
    "Expected the projected reply",
  );
  const project = createDispatcher(api, { store, handlers });
  const plain = createDispatcher(api, {
    store,
    handlers: { ...handlers, draw: () => ({ reward: 1, tickets: 5 }) },
  });
  await project(request);
  await expect(plain(request)).rejects.toMatchObject({ status: 409 });
  const next = { ...request, requestId: "2" };
  await plain(next);
  await expect(project(next)).rejects.toMatchObject({ status: 409 });
  expect(() =>
    createDispatcher(api, {
      store,
      handlers: {
        ...handlers,
        // @ts-expect-error A query cannot persist an outcome.
        tickets: handlers.draw,
      },
    }),
  ).toThrow("Invalid handler");
});
