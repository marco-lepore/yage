import { describe, expect, it } from "vitest";
import { GraphicsBudget } from "./GraphicsBudget.js";

describe("GraphicsBudget", () => {
  it("lowers quality after a full window with at least 60% slow frames", () => {
    const budget = new GraphicsBudget();
    let now = 0;
    budget.sample(now);
    for (let i = 0; i < 107; i++) expect(budget.sample((now += 22))).toBe(1);
    for (let i = 0; i < 72; i++) expect(budget.sample((now += 16))).toBe(1);
    expect(budget.sample(now + 22)).toBe(0);
  });

  it("ages out old intervals, tolerates a hitch and needs 95% fast frames to recover", () => {
    const budget = new GraphicsBudget({ windowFrames: 20, cooldownMs: 0 });
    budget.reset(0);
    budget.sample(0);
    budget.sample(20);
    budget.sample(170);
    for (let n = 1; n <= 18; n++) expect(budget.sample(170 + n * 18)).toBe(0);
    expect(budget.sample(170 + 19 * 18)).toBe(1);
    let time = 170 + 19 * 18;
    for (let n = 0; n < 100; n++)
      expect(budget.sample((time += n % 2 ? 18 : 30))).toBe(1);
  });

  it("steps through levels within bounds and starts a fresh window after each step", () => {
    const budget = new GraphicsBudget({
      levels: 3,
      windowFrames: 2,
      cooldownMs: 0,
      slowMs: 40,
      fastMs: 30,
    });
    expect(
      [0, 40, 80, 120, 160, 200, 240, 270, 300, 330, 360, 390, 420].map((t) =>
        budget.sample(t),
      ),
    ).toEqual([2, 2, 1, 1, 0, 0, 0, 0, 1, 1, 2, 2, 2]);
  });

  it("keeps a cooldown across pauses and gaps but counts only active time", () => {
    const budget = new GraphicsBudget({
      windowFrames: 2,
      cooldownMs: 60,
      gapMs: 100,
    });
    expect([0, 30, 60, 75, 90].map((t) => budget.sample(t))).toEqual([
      1, 1, 0, 0, 0,
    ]);
    budget.sample(91, false);
    expect(budget.sample(1000)).toBe(0);
    expect(budget.sample(1010)).toBe(0);
    expect(budget.sample(1110)).toBe(0);
    expect(budget.sample(1120)).toBe(0);
    expect(budget.sample(1130)).toBe(1);
  });

  it("skips duplicate times and drops partial windows at interruptions", () => {
    const budget = new GraphicsBudget({ windowFrames: 2 });
    budget.sample(0);
    budget.sample(23);
    budget.sample(273);
    expect(budget.sample(300)).toBe(1);
    budget.sample(301, false);
    budget.sample(400);
    budget.sample(430);
    budget.sample(430);
    expect(budget.sample(460)).toBe(0);
    budget.reset();
    expect(budget.level).toBe(0);
    budget.sample(0);
    budget.sample(16);
    expect(budget.sample(32)).toBe(1);
  });

  it("rejects invalid writes before changing the window or level", () => {
    const budget = new GraphicsBudget({ windowFrames: 2 });
    budget.sample(0);
    budget.sample(30);
    for (const t of [-1, 23, NaN, Infinity])
      expect(() => budget.sample(t)).toThrow(/nowMs/);
    for (const level of [-1, 0.5, 2, NaN])
      expect(() => budget.reset(level)).toThrow(/level/);
    expect(budget.sample(60)).toBe(0);
  });

  it.each([
    { levels: 1 },
    { levels: 1.5 },
    { levels: Infinity },
    { windowFrames: 1 },
    { windowFrames: 1e10 },
    { windowFrames: 2.1 },
    { fastMs: 0 },
    { fastMs: NaN },
    { slowMs: 18 },
    { slowMs: Infinity },
    { gapMs: 22 },
    { cooldownMs: -1 },
    { cooldownMs: NaN },
  ])("rejects invalid options %o", (options) => {
    expect(() => new GraphicsBudget(options)).toThrow(/GraphicsBudget/);
  });
});
