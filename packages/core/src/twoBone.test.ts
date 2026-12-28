import { describe, expect, it } from "vitest";
import { solveTwoBone } from "./twoBone.js";
import { Vec2 } from "./Vec2.js";

describe("solveTwoBone", () => {
  it("mirrors only the elbow for the opposite bend", () => {
    for (const bend of [1, -1] as const) {
      const result = solveTwoBone(new Vec2(1, 2), new Vec2(7, 2), {
        upper: 5,
        lower: 5,
        bend,
      });
      expect(result.joint.x).toBeCloseTo(4);
      expect(result.joint.y).toBeCloseTo(2 + bend * 4);
      expect(result.tip).toEqual(new Vec2(7, 2));
      expect(result.reachable).toBe(true);
    }
  });
  it("preserves both lengths at and beyond both reach limits", () => {
    for (const [a, b] of [
      [5, 5],
      [2, 5],
      [5, 2],
    ] as const) {
      for (const d of [0, 1e-14, 1, 3, 6, 7, 10, 20]) {
        const target = new Vec2(0, -d);
        const { joint, tip, reachable } = solveTwoBone(Vec2.ZERO, target, {
          upper: a,
          lower: b,
        });
        expect(joint.distance(Vec2.ZERO)).toBeCloseTo(a);
        expect(joint.distance(tip)).toBeCloseTo(b);
        expect(reachable).toBe(d >= Math.abs(a - b) && d <= a + b);
        if (reachable) expect(tip).toEqual(target);
      }
    }
  });
  it("uses a deterministic axis for a folded limb", () => {
    const result = solveTwoBone(Vec2.ZERO, Vec2.ZERO, { upper: 4, lower: 4 });
    expect(result.joint).toEqual(new Vec2(0, 4));
  });
  it("rejects invalid lengths, bends and positions", () => {
    for (const upper of [0, -5, Infinity, NaN])
      expect(() =>
        solveTwoBone(Vec2.ZERO, Vec2.ZERO, { upper, lower: 1 }),
      ).toThrow(/lengths/);
    expect(() =>
      solveTwoBone(Vec2.ZERO, Vec2.ZERO, { upper: 1, lower: 1, bend: 0 as 1 }),
    ).toThrow(/bend/);
    expect(() =>
      solveTwoBone(Vec2.ZERO, { x: Infinity, y: 0 }, { upper: 1, lower: 1 }),
    ).toThrow(/finite/);
  });
});
