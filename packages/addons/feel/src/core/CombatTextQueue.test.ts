import { describe, it, expect } from "vitest";
import { CombatTextQueue } from "./CombatTextQueue.js";

const hit = { target: "bat", position: { x: 1, y: 5 }, value: 2 };
describe("CombatTextQueue", () => {
  it("uses a fixed merge window and remembers the first contact point", () => {
    const q = new CombatTextQueue({ mergeWindow: 0.12 });
    const position = { ...hit.position };
    q.push({ ...hit, position });
    position.x = 75;
    q.update(0.1);
    q.push({ ...hit, value: 5, position, priority: 1 });
    expect(q.take()).toBeUndefined();
    q.update(0.02);
    q.push(hit);
    expect(q.take()).toMatchObject({ ...hit, value: 7, priority: 1, count: 2 });
    expect(q.take()).toBeUndefined();
    q.update(0.12);
    expect(q.take()).toMatchObject({ ...hit, count: 1 });
  });

  it("separates neighbors, healing and opposite signs", () => {
    const q = new CombatTextQueue({ mergeWindow: 0.12 });
    q.push(hit);
    q.push({ ...hit, target: "crow" });
    q.push({ ...hit, kind: "heal" });
    q.push({ ...hit, value: -2 });
    q.update(0.12);
    expect(q.pending).toBe(4);
    expect(q.take()?.target).toBe("bat");
    expect(q.take()?.target).toBe("crow");
    expect(q.take()?.kind).toBe("heal");
    expect(q.take()?.value).toBe(-2);
  });

  it("lets a different target through and waits for space on occupied rows", () => {
    const q = new CombatTextQueue({ lanes: 2, laneHeight: 40, stagger: 0.3 });
    q.push(hit);
    q.push({ ...hit, target: 2 });
    const busy = { target: "bat", position: hit.position, age: 0 };
    const second = q.take([busy]);
    expect(second).toMatchObject({ target: 2, position: { x: 1, y: -35 } });
    expect(q.take([busy])).toBeUndefined();
    busy.age = 0.3;
    expect(
      q.take([busy, { target: 2, position: { x: 1, y: -35 }, age: 0 }]),
    ).toBeUndefined();
    expect(q.take([busy])?.target).toBe("bat");
  });

  it("accepts touching rows at fractional coordinates and rejects real overlaps", () => {
    const q = new CombatTextQueue({ lanes: 2 });
    const position = { x: 1, y: -50.1 };
    const busy = { target: "crow", position, age: 0 };
    q.push({ ...hit, position });
    expect(q.take([busy])?.position.y).toBe(-86.1);
    q.push({ ...hit, position: { x: 1, y: -50.099 } });
    expect(q.take([busy])).toBeUndefined();
  });

  it("evicts the weakest latest arrival and expires old groups", () => {
    const q = new CombatTextQueue({ maxPending: 2, maxWait: 0.5 });
    q.push(hit);
    q.push({ ...hit, target: 2 });
    expect(q.push({ ...hit, target: 3 })).toBe(false);
    expect(q.push({ ...hit, target: 4, priority: 1 })).toBe(true);
    expect(q.take()?.target).toBe(4);
    expect(q.take()?.target).toBe("bat");
    q.push(hit);
    q.update(0.51);
    expect(q.take()).toBeUndefined();
    expect(q.dropped).toBe(3);
  });

  it("rejects invalid numbers before mutating pending hits", () => {
    expect(() => new CombatTextQueue({ maxPending: 0 })).toThrow(/maxPending/);
    expect(() => new CombatTextQueue({ laneHeight: NaN })).toThrow(
      /laneHeight/,
    );
    const q = new CombatTextQueue({ mergeWindow: 0.2 });
    expect(() => q.push({ ...hit, value: NaN })).toThrow(/value/);
    expect(() => q.update(-1)).toThrow(/seconds/);
    q.push({ ...hit, value: Number.MAX_VALUE });
    expect(() => q.push({ ...hit, value: Number.MAX_VALUE })).toThrow(/merged/);
    q.update(0.2);
    expect(q.take()).toMatchObject({ count: 1, value: Number.MAX_VALUE });
  });
});
