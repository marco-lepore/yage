import { Component, ErrorBoundaryKey } from "@yagejs/core";
import { expect, test, vi } from "vitest";
import { z } from "zod";
import { defineRoom } from "../index.js";
import {
  createSimulation,
  createRoomLink,
  createPrediction,
  type Player,
  type Step,
} from "../realtime.js";

const direction = z.strictObject({ axis: z.literal([-1, 0, 1]) });
type Input = z.infer<typeof direction>;
const paddle = defineRoom("paddle", { input: direction, view: z.int() });
const steps = defineRoom("steps", {
  inputMode: "fixed",
  input: direction,
  view: z.int(),
});
class Paddle extends Component {
  x = 0;
  player: Player<Input> | undefined;
  onPlayerJoin(player: Player<Input>) {
    this.player = player;
  }
  onPlayerLeave(player: Player<Input>) {
    if (player !== this.player) return;
    this.player = undefined;
  }
  fixedUpdate() {
    this.x += this.player?.input?.axis ?? 0;
  }
  viewFor() {
    return this.x;
  }
}

test("a component room samples the latest value, releases on timeout and drops malformed input", async () => {
  const game = new Paddle();
  const configure = vi.fn();
  const host = await createSimulation(paddle, {
    configure,
    tickRate: 50,
    inputTimeoutMs: 100,
    create: () => game,
  });
  try {
    expect(configure).toHaveBeenCalledWith(host.engine);
    const seat = host.join("a");
    expect(() => host.join("a")).toThrow();
    host.tick(20);
    const link = createRoomLink(paddle, seat.snapshot(), {
      send: seat.receive,
      leave: seat.leave,
    });
    expect(link.sendInput({ axis: -1 })).toBe(true);
    link.sendInput({ axis: 1 });
    host.tick(40);
    link.receive(seat.snapshot());
    expect(link.view).toBe(2);
    host.tick(60);
    expect(host.players.get("a")?.input).toBeUndefined();
    link.sendInput({ axis: 1 });
    expect(seat.receive({ axis: 7 })).toBe(false);
    host.tick(20);
    expect(seat.snapshot()?.ack).toBe(0);
    expect(host.players.get("a")?.input).toBeUndefined();
    await link.leave();
    expect(link.sendInput({ axis: 1 })).toBe(false);
    host.tick(20);
    expect(host.players.size).toBe(0);
    expect(() => host.tick(-1)).toThrow();
  } finally {
    host.destroy();
  }
  expect(() => host.join("b")).toThrow();
  expect(() => host.tick(20)).toThrow();
});

test("prediction bounds history, preserves original inputs, and separates effects from replay", async () => {
  const wire: Step<Input>[] = [];
  const base = { tick: 1, ack: 0, view: 0 };
  const link = createRoomLink(steps, base, {
    maxPending: 2,
    send(packet) {
      wire.push(packet);
      return true;
    },
    leave: vi.fn(),
  });
  const effects = vi.fn();
  let local = 0;
  const driver = createPrediction(link, {
    restore(n) {
      local = n;
    },
    step(input, pass) {
      local += input.axis;
      input.axis = 0;
      if (pass === "predict") effects();
    },
  });
  const first: Input = { axis: 1 };
  driver.advance(first);
  driver.advance(first);
  first.axis = 0;
  expect(driver.advance(first)).toBe(false);
  expect(local).toBe(2);
  expect(wire).toHaveLength(2);
  expect(() => link.receive({ tick: 2, ack: 3, view: 0 })).toThrow();
  expect(() => link.receive({ tick: 2, ack: 1, view: "wrong" })).toThrow();
  link.receive({ tick: 2, ack: 1, view: 7 });
  expect(driver.reconcile()).toBe(true);
  expect(driver.reconcile()).toBe(false);
  expect(driver.acknowledged).toBe(1);
  expect(driver.pending).toBe(1);
  expect(local).toBe(8);
  expect(effects).toHaveBeenCalledTimes(2);
  expect(link.receive({ tick: 3, ack: 0, view: 2 })).toBe(false);
  expect(driver.advance({ axis: 1 })).toBe(true);
  expect(wire[2]?.seq).toBe(3);
  link.close();
  expect(driver.advance({ axis: 1 })).toBe(false);
  expect(link.receive({ tick: 4, ack: 3, view: 2 })).toBe(false);
});

test("transport refusal does not consume sequence numbers or predict an unsent step", () => {
  const send = vi.fn().mockReturnValueOnce(false).mockReturnValue(true);
  const link = createRoomLink(
    steps,
    { tick: 1, ack: 0, view: 0 },
    { send, leave: vi.fn() },
  );
  const step = vi.fn();
  const driver = createPrediction(link, {
    maxPending: 1,
    restore: vi.fn(),
    step,
  });
  expect(driver.advance({ axis: 1 })).toBe(false);
  expect(step).not.toHaveBeenCalled();
  expect(driver.advance({ axis: 1 })).toBe(true);
  expect(send).toHaveBeenLastCalledWith({ seq: 1, input: { axis: 1 } });
  expect(driver.advance({ axis: 1 })).toBe(false);
  expect(send).toHaveBeenCalledTimes(2);
});

test("rejects bad rates and attributes a failed configuration before starting the game", async () => {
  await expect(
    createSimulation(paddle, { tickRate: 0, create: () => new Paddle() }),
  ).rejects.toThrow("tickRate");
  const create = vi.fn(() => new Paddle());
  const log = vi.fn();
  await expect(
    createSimulation(paddle, {
      configure(engine) {
        vi.spyOn(engine.logger, "error").mockImplementation(log);
        return Promise.reject(new Error("setup"));
      },
      create,
    }),
  ).rejects.toThrow("setup");
  expect(log).toHaveBeenCalledWith(
    "core",
    expect.stringContaining("Network configure"),
    expect.anything(),
  );
  expect(create).not.toHaveBeenCalled();
});

test("allows a custom transport to deliver the confirmation inside send", () => {
  const receive = (frame: unknown): boolean => link.receive(frame);
  const link = createRoomLink(
    steps,
    { tick: 1, ack: 0, view: 0 },
    {
      send({ seq }) {
        return receive({ tick: seq + 1, ack: seq, view: seq });
      },
      leave: vi.fn(),
    },
  );
  const driver = createPrediction(link, { restore: vi.fn(), step: vi.fn() });
  expect(driver.advance({ axis: 1 })).toBe(true);
  expect(driver.reconcile()).toBe(true);
  expect(driver.pending).toBe(0);
  expect(driver.acknowledged).toBe(1);
});

test("retires admitted seats once even if the room closes before the next tick", async () => {
  const events: string[] = [];
  const game = new Paddle();
  const host = await createSimulation(paddle, { create: () => game });
  vi.spyOn(game, "onPlayerLeave").mockImplementation((player) => {
    events.push(player.id);
  });
  host.engine.events.on("engine:stopped", () => {
    events.push("destroy");
  });
  const a = host.join("a");
  const b = host.join("b");
  host.tick(17);
  a.leave();
  host.tick(17);
  expect(events).toEqual(["a"]);
  b.leave();
  host.join("waiting");
  host.destroy();
  host.destroy();
  expect(events).toEqual(["a", "b", "destroy"]);
  expect(host.players.size).toBe(0);
});

test("attributes a throwing leave hook and stops teardown immediately", async () => {
  const game = new Paddle();
  const host = await createSimulation(paddle, { create: () => game });
  const teardown = vi.spyOn(host.engine, "destroy");
  vi.spyOn(host.engine.logger, "error").mockImplementation(() => {});
  const leave = vi.spyOn(game, "onPlayerLeave").mockImplementationOnce(() => {
    throw new Error("cleanup failed");
  });
  host.join("a");
  host.join("b");
  host.tick(17);
  expect(() => host.destroy()).toThrow("cleanup failed");
  host.destroy();
  expect(leave).toHaveBeenCalledTimes(1);
  expect(teardown).not.toHaveBeenCalled();
  expect(
    host.engine.context.resolve(ErrorBoundaryKey).getCallbackErrors(),
  ).toMatchObject([{ kind: "Network onPlayerLeave", error: "cleanup failed" }]);
});
