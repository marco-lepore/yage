import { describe, expect, it } from "vitest";
import { GestureRecognizer, type GestureEvent } from "../index.js";

function pointer(x = 0, y = 0, id = 1, generation = 1) {
  return { id, generation, screenPos: { x, y } };
}

function types(events: readonly GestureEvent[]) {
  return events.map(({ type }) => type);
}

describe("GestureRecognizer", () => {
  it("copies the down position and uses the release position for taps", () => {
    const g = new GestureRecognizer();
    const p = pointer(10, 20);
    g.down(p);
    p.screenPos.x = 100;
    expect(g.advance(0.1)).toEqual([]);
    expect(g.up(pointer(11, 19))).toEqual([
      {
        type: "tap",
        id: 1,
        generation: 1,
        origin: { x: 10, y: 20 },
        screenPos: { x: 11, y: 19 },
        elapsed: 0.1,
      },
    ]);
    expect(g.up(pointer())).toEqual([]);
  });

  it("keeps CSS thresholds consistent under stretch without changing output coordinates", () => {
    const g = new GestureRecognizer({ dragPx: 10 });
    const scale = { x: 2, y: 0.5 };
    g.down(pointer(), scale);
    scale.x = 100;
    expect(g.move(pointer(3, 15))).toEqual([]);
    expect(g.move(pointer(3, 16))).toMatchObject([
      { type: "dragStart", screenPos: { x: 3, y: 16 } },
    ]);
    expect(types(g.move(pointer(1)))).toEqual(["drag"]);
    expect(types(g.up(pointer()))).toEqual(["dragEnd"]);
  });

  it("recognizes a fast swipe entirely between updates and rejects slow drags", () => {
    const g = new GestureRecognizer();
    g.down(pointer(), 2);
    expect(types(g.up(pointer(24)))).toEqual(["dragStart", "dragEnd", "swipe"]);
    g.down(pointer());
    g.move(pointer(10));
    g.advance(0.36);
    expect(types(g.up(pointer(100)))).toEqual(["dragEnd"]);
  });

  it("fires a hold once and distinguishes release from moving away", () => {
    const g = new GestureRecognizer({ holdSeconds: 0.25 });
    g.down(pointer());
    expect(types(g.advance(0.25))).toEqual(["hold"]);
    expect(g.advance(3)).toEqual([]);
    expect(types(g.up(pointer()))).toEqual(["holdEnd"]);
    g.down(pointer());
    g.advance(0.25);
    expect(types(g.move(pointer(50)))).toEqual(["holdEnd", "dragStart"]);
    expect(types(g.up(pointer(60)))).toEqual(["dragEnd"]);
  });

  it("cancels drag for pinch, ignores a third finger and ends both contacts together", () => {
    const g = new GestureRecognizer();
    g.down(pointer(), { x: 2, y: 1 });
    g.move(pointer(10));
    expect(types(g.down(pointer(15, 0, 2)))).toEqual(["cancel", "pinchStart"]);
    expect(g.down(pointer(100, 0, 3))).toEqual([]);
    expect(g.move(pointer(30, 0, 3))).toEqual([]);
    expect(g.move(pointer(10, 20, 2))).toMatchObject([
      { type: "pinch", center: { x: 10, y: 10 }, scale: 2 },
    ]);
    expect(g.up(pointer(10, 10))).toMatchObject([
      {
        type: "pinchEnd",
        scale: 1,
        first: pointer(10, 10),
        second: pointer(10, 20, 2),
      },
    ]);
    expect(g.up(pointer(10, 20, 2))).toEqual([]);
    expect(g.up(pointer(30, 0, 3))).toEqual([]);
  });

  it("establishes a pinch baseline when coincident fingers first separate", () => {
    const g = new GestureRecognizer();
    g.down(pointer());
    expect(g.down(pointer(0, 0, 2))).toMatchObject([
      { type: "pinchStart", scale: 1 },
    ]);
    expect(g.move(pointer(2))).toMatchObject([{ scale: 1 }]);
    expect(g.move(pointer(6))).toMatchObject([{ scale: 3 }]);
    expect(types(g.cancel(pointer(0, 0, 2)))).toEqual(["pinchCancel"]);
    expect(g.up(pointer())).toEqual([]);
  });

  it("ignores stale generations and cancels a replaced contact", () => {
    const g = new GestureRecognizer();
    const old = pointer();
    const current = pointer(0, 0, 1, 2);
    g.down(old);
    expect(g.down(current)).toMatchObject([{ type: "cancel", generation: 1 }]);
    expect(g.down(old)).toEqual([]);
    expect(g.move(old)).toEqual([]);
    expect(g.cancel(old)).toEqual([]);
    expect(g.up(old)).toEqual([]);
    expect(g.up(current)).toMatchObject([{ type: "tap", generation: 2 }]);
  });

  it("accepts button -1 on motion and treats it as cancellation only on release", () => {
    const g = new GestureRecognizer();
    const other = { ...pointer(), button: 2 };
    expect(g.down(other)).toEqual([]);
    expect(g.up(pointer())).toEqual([]);
    g.down(pointer());
    expect(g.up(other)).toEqual([]);
    expect(types(g.move({ ...pointer(10), button: -1 }))).toEqual([
      "dragStart",
    ]);
    expect(types(g.up({ ...pointer(100), button: -1 }))).toEqual(["cancel"]);
    expect(g.advance(1)).toEqual([]);
    expect(g.cancel()).toEqual([]);
    g.down(pointer());
    expect(types(g.cancel())).toEqual(["cancel"]);
    expect(g.up(pointer())).toEqual([]);
  });

  it("rejects invalid thresholds, times and contacts without losing an active press", () => {
    for (const key of ["dragPx", "holdSeconds", "swipePx", "swipeSeconds"]) {
      for (const value of [0, -1, Infinity, NaN]) {
        expect(() => new GestureRecognizer({ [key]: value })).toThrow(key);
      }
    }
    const g = new GestureRecognizer();
    g.down(pointer());
    expect(() => g.down(pointer(0, 0, 1, 2), { x: 0, y: 2 })).toThrow(
      /cssPixelsPerUnit/,
    );
    expect(() => g.up(pointer(NaN))).toThrow(/pointer/);
    expect(() => g.advance(-1)).toThrow(/seconds/);
    expect(types(g.up(pointer()))).toEqual(["tap"]);
  });
});
