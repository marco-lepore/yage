import { describe, expect, it } from "vitest";
import { createCoach, type Lesson } from "./lessons.js";

type Ctx = { moved: boolean; shots: number };
const lessons: Lesson<Ctx>[] = [
  { id: "move", when: () => true },
  { id: "shoot", after: ["move"], when: (c) => c.moved },
  { id: "urgent", when: (c) => c.shots > 2, priority: 5 },
];
const ctx: Ctx = { moved: false, shots: 0 };

describe("lesson model", () => {
  it("starts due lessons in order, honours prerequisites, never twice", () => {
    const c = createCoach(lessons);
    expect(c.begin(ctx)?.id).toBe("move");
    expect(c.begin(ctx)).toBeNull(); // one at a time
    expect(c.next({ ...ctx, moved: true })).toBeNull(); // move is active, shoot needs it done
    expect(c.complete("move")).toBe(true);
    expect(c.complete("move")).toBe(false);
    expect(c.next(ctx)).toBeNull(); // shoot not due yet
    expect(c.begin({ ...ctx, moved: true })?.id).toBe("shoot");
    c.complete("shoot");
    expect(c.begin({ moved: true, shots: 0 })).toBeNull();
  });
  it("shoot waits for move even when due", () => {
    const c = createCoach(lessons);
    c.begin(ctx); // move active
    expect(c.next({ moved: true, shots: 0 })).toBeNull();
  });
  it("priority wins", () => {
    const c = createCoach(lessons);
    expect(c.next({ moved: false, shots: 3 })?.id).toBe("urgent");
  });
  it("round-trips through a save as a string array", () => {
    const c = createCoach(lessons);
    c.complete("move");
    const saved = JSON.parse(JSON.stringify(c.snapshot())) as string[];
    const again = createCoach(lessons, saved);
    expect(again.isDone("move")).toBe(true);
    expect(again.begin({ ...ctx, moved: true })?.id).toBe("shoot");
  });
  it("accepts sets and single-pass saves without treating a string as individual ids", () => {
    const c = createCoach(lessons, new Set(["move"]));
    expect(c.snapshot()).toEqual(["move"]);
    c.restore(["move", "urgent"].values());
    expect(() => c.restore("move")).toThrow(/collection/);
    expect(c.snapshot()).toEqual(["move", "urgent"]);
  });
  it("skipAll covers lessons added later; reset replays", () => {
    const c = createCoach(lessons);
    c.skipAll();
    expect(c.finished).toBe(true);
    expect(c.snapshot()).toContain("*");
    const later = createCoach([...lessons, { id: "new" }], c.snapshot());
    expect(later.begin(ctx)).toBeNull();
    c.reset();
    expect(c.finished).toBe(false);
    expect(c.begin(ctx)?.id).toBe("move");
  });
  it("cancel lets a lesson come back; bad definitions throw", () => {
    const c = createCoach(lessons);
    c.begin(ctx);
    c.cancel();
    expect(c.begin(ctx)?.id).toBe("move");
    expect(() => createCoach([{ id: "a" }, { id: "a" }])).toThrow();
    expect(() => createCoach([{ id: "a", after: ["zzz"] }])).toThrow();
  });
});

describe("a lesson flow that loops", () => {
  it("reports a lesson begun three times without a complete, once", () => {
    const seen: string[] = [];
    const coach = createCoach([{ id: "a" }, { id: "b" }], [], {
      onLoop: (id, n) => seen.push(`${id}:${n}`),
    });
    for (let i = 0; i < 5; i++) {
      expect(coach.begin({})?.id).toBe("a");
      coach.cancel();
    }
    expect(seen).toEqual(["a:3"]);
  });

  it("a completed lesson starts its count over; without onLoop nothing is counted", () => {
    const seen: string[] = [];
    const coach = createCoach([{ id: "a" }], [], {
      onLoop: (id) => seen.push(id),
      loopAfter: 2,
    });
    coach.begin({});
    coach.complete("a");
    coach.reset();
    coach.begin({});
    expect(seen).toEqual([]);
    const plain = createCoach([{ id: "a" }]);
    for (let i = 0; i < 5; i++) {
      plain.begin({});
      plain.cancel();
    }
    expect(plain.begin({})?.id).toBe("a");
  });
});

describe("catalog and save integrity", () => {
  it("preserves ids from other catalogs, copies snapshots and clears transient state on restore", () => {
    const saved = ["retired"];
    const coach = createCoach(lessons, saved);
    saved.push("move");
    expect(coach.begin(ctx)?.id).toBe("move");
    coach.snapshot().push("urgent");
    expect(coach.snapshot()).toEqual(["retired"]);
    coach.restore(["retired", "move", "move"]);
    expect(coach.active).toBeNull();
    expect(coach.snapshot()).toEqual(["retired", "move"]);
    expect(coach.begin({ ...ctx, moved: true })?.id).toBe("shoot");
    expect(() => coach.restore(["urgent", ""])).toThrow(/id/);
    expect(() => coach.complete("*")).toThrow(/unknown/);
    expect(coach.active?.id).toBe("shoot");
    expect(coach.snapshot()).toEqual(["retired", "move"]);
  });
  it("rejects reserved ids, cycles, and invalid priorities and retry counts", () => {
    for (const id of ["*", " "])
      expect(() => createCoach([{ id }])).toThrow(/id/);
    expect(() =>
      createCoach([
        { id: "a", after: ["b"] },
        { id: "b", after: ["a"] },
      ]),
    ).toThrow(/cyclic.*a/);
    expect(() => createCoach([{ id: "a", after: ["a"] }])).toThrow(/cyclic/);
    expect(() => createCoach([{ id: "a", priority: NaN }])).toThrow(/priority/);
    expect(() => createCoach([], [], { loopAfter: 1.5 })).toThrow(/loopAfter/);
  });
  it("keeps declaration order and freezes the validated dependencies", () => {
    const after = ["b"];
    const coach = createCoach([{ id: "a", after }, { id: "b" }, { id: "c" }]);
    after.length = 0;
    expect(coach.begin({})?.id).toBe("b");
    expect(coach.next({})?.id).toBe("c");
    coach.complete("b");
    expect(coach.begin({})?.id).toBe("a");
  });
});
