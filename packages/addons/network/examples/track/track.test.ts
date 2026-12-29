import { Engine, Transform } from "@yagejs/core";
import { assert, expect, test, vi } from "vitest";
import {
  createSimulation,
  createRoomLink,
  type Step,
} from "../../src/realtime.js";
import { joinRoom } from "../../src/realtime/client.js";
import { ClientTrack, connectTrack, RemotePose } from "./client.js";
import { ServerTrack, trackServer } from "./server.js";
import { type Drive, hz, track } from "./shared.js";

test("two scenes predict three steps, rebase on a boost after two and replay only the third", async () => {
  const server = new ServerTrack();
  const host = await createSimulation(track, {
    tickRate: hz,
    create: () => server,
  });
  const engine = new Engine({ fixedTimestep: 1 / hz });
  try {
    const seat = host.join("a");
    const rival = host.join("b");
    const wire: Step<Drive>[] = [];
    const stepMs = 1000 / hz;
    host.tick(stepMs);
    const link = createRoomLink(track, seat.snapshot(), {
      send(packet) {
        wire.push(packet);
        return true;
      },
      leave: seat.leave,
    });
    const scene = new ClientTrack(link, () => ({ axis: 1 }));
    await engine.start();
    await engine.scenes.push(scene);
    engine.loop.tick(3 * stepMs);
    const prediction = scene.driver.prediction;
    expect(scene.local.motor.state.x).toBe(5);
    expect(prediction.pending).toBe(3);
    expect(seat.receive(wire[0])).toBe(true);
    expect(seat.receive(wire[1])).toBe(true);
    host.tick(0);
    expect(seat.snapshot()?.ack).toBe(0);
    host.tick(2 * stepMs);
    const correction = seat.snapshot();
    expect(correction?.ack).toBe(2);
    expect(correction?.view.self.motion.x).toBe(8);
    link.receive(correction);
    prediction.reconcile();
    expect(scene.local.motor.state.x).toBe(10);
    expect(prediction.pending).toBe(1);
    seat.receive(wire[2]);
    host.tick(stepMs);
    link.receive(seat.snapshot());
    prediction.reconcile();
    expect(prediction.pending).toBe(0);
    expect(link.receive(correction)).toBe(false);
    expect(link.view.self.motion.x).toBe(10);
    expect(wire).toHaveLength(3);
    engine.loop.tick(0);
    expect(scene.local.get(Transform).position.x).toBe(10);
    expect(scene.pad.isActive).toBe(false);
    const ghostKey = link.view.others[0]?.key;
    assert(ghostKey);
    expect(scene.findByKey(ghostKey)).toBeDefined();
    rival.leave();
    host.tick(stepMs);
    link.receive(seat.snapshot());
    engine.loop.tick(0);
    expect(scene.findByKey(ghostKey)).toBeUndefined();
  } finally {
    engine.destroy();
    host.destroy();
  }
});

test("latches one sample per fixed step and grants a contested pad only once", async () => {
  const server = new ServerTrack();
  const host = await createSimulation(track, {
    maxPending: 2,
    create: () => server,
  });
  try {
    const a = host.join("a"),
      b = host.join("b");
    const packet = (seq: number) => ({ seq, input: { axis: 1 } });
    expect(a.receive({ seq: 1, input: { axis: 1, x: 500 } })).toBe(false);
    expect(a.receive(packet(2))).toBe(false);
    for (const seat of [a, b]) {
      expect(seat.receive(packet(1))).toBe(true);
      expect(seat.receive(packet(1))).toBe(true);
      expect(seat.receive(packet(2))).toBe(true);
      expect(seat.receive(packet(3))).toBe(false);
    }
    host.tick(0);
    expect(a.snapshot()).toBeUndefined();
    host.tick(34);
    const first = a.snapshot();
    const second = b.snapshot();
    assert(first && second);
    expect(first).toMatchObject({
      tick: 2,
      ack: 2,
      view: { self: { motion: { x: 8 } } },
    });
    expect(second.view.self.motion.x).toBe(3);
    expect(second.view.padOwner).toBe(first.view.self.key);
    expect(second.view.others).toEqual([{ key: first.view.self.key, x: 8 }]);
    a.leave();
    const replacement = host.join("a");
    expect(a.snapshot()).toBeUndefined();
    expect(a.receive(packet(3))).toBe(false);
    host.tick(17);
    expect(replacement.snapshot()?.view.self.key).not.toBe(first.view.self.key);
    expect(replacement.snapshot()?.ack).toBe(0);
    expect(server.viewFor("a").others).toEqual([
      { key: second.view.self.key, x: 3 },
    ]);
  } finally {
    host.destroy();
  }
});

test("two authenticated Colyseus clients converge and clean up remote entities on leave", async () => {
  const host = trackServer((token) => {
    if (token === "fault") throw new Error("private identity provider error");
    return token === "alice" || token === "bob" ? token : null;
  });
  const endpoint = await host.listen(0);
  const engine = new Engine({ fixedTimestep: 1 / hz });
  try {
    await expect(connectTrack(endpoint, "invalid")).rejects.toThrow();
    await expect(connectTrack(endpoint, "fault")).rejects.toThrow(
      "onAuth failed",
    );
    const a = await connectTrack(endpoint, "alice");
    await expect(connectTrack(endpoint, "alice")).rejects.toThrow();
    const b = await joinRoom(track, {
      endpoint,
      token: "bob",
      roomId: a.roomId,
    });
    await vi.waitFor(() => expect(a.view.others.length).toBe(1));
    const scene = new ClientTrack(a, () => ({ axis: 1 }));
    await engine.start();
    await engine.scenes.push(scene);
    engine.loop.tick(51);
    expect(scene.local.motor.state.x).toBe(5);
    await vi.waitFor(
      () => {
        expect(a.frame.ack).toBe(3);
        expect(b.view.others[0]?.x).toBe(10);
      },
      { timeout: 3000 },
    );
    expect(b.view.padOwner).toBe(a.view.self.key);
    scene.driver.prediction.reconcile();
    engine.loop.tick(0);
    expect(scene.driver.prediction.pending).toBe(0);
    expect(scene.local.get(Transform).position.x).toBe(10);
    const key = b.view.self.key;
    expect(scene.findByKey(key)).toBeDefined();
    await b.leave();
    await vi.waitFor(() => expect(a.view.others).toHaveLength(0));
    engine.loop.tick(0);
    expect(scene.findByKey(key)).toBeUndefined();
    const replacement = await joinRoom(track, {
      endpoint,
      token: "bob",
      roomId: a.roomId,
    });
    expect(replacement.view.self.key).not.toBe(key);
    expect(replacement.frame.ack).toBe(0);
    await replacement.leave();
    engine.destroy();
    await vi.waitFor(() => expect(a.status).toBe("closed"));
  } finally {
    engine.destroy();
    await host.close();
  }
}, 10000);

test("remote poses interpolate by tick and stop at the most recent sample", () => {
  const pose = new Transform();
  const replica = new RemotePose(pose);
  replica.push(10, 4);
  replica.push(13, 10);
  replica.push(16, 16);
  replica.push(12, 99);
  replica.update(1.5 / hz);
  expect(pose.position.x).toBe(7);
  replica.update(1);
  expect(pose.position.x).toBe(16);
});
