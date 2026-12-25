import { describe, it, expect, vi } from "vitest";
import { Process } from "./Process.js";

describe("Process", () => {
  it("calls update function each tick", () => {
    const update = vi.fn();
    const proc = new Process({ update });
    proc._update(16);
    expect(update).toHaveBeenCalledWith(16, 16);
    proc._update(16);
    expect(update).toHaveBeenCalledWith(16, 32);
  });

  it("completes when update returns true", () => {
    const proc = new Process({
      update: () => true,
    });
    expect(proc.completed).toBe(false);
    proc._update(16);
    expect(proc.completed).toBe(true);
  });

  it("completes when duration is reached", () => {
    const proc = new Process({
      duration: 100,
      update: () => {},
    });
    proc._update(50);
    expect(proc.completed).toBe(false);
    proc._update(50);
    expect(proc.completed).toBe(true);
  });

  it("calls onComplete when done", () => {
    const onComplete = vi.fn();
    const proc = new Process({
      update: () => true,
      onComplete,
    });
    proc._update(16);
    expect(onComplete).toHaveBeenCalledOnce();
  });

  it("does not update when paused", () => {
    const update = vi.fn();
    const proc = new Process({ update });
    proc.pause();
    expect(proc.paused).toBe(true);
    proc._update(16);
    expect(update).not.toHaveBeenCalled();
  });

  it("resumes after pause", () => {
    const update = vi.fn();
    const proc = new Process({ update });
    proc.pause();
    proc.resume();
    expect(proc.paused).toBe(false);
    proc._update(16);
    expect(update).toHaveBeenCalled();
  });

  it("cancel completes immediately", () => {
    const proc = new Process({ update: () => {} });
    proc.cancel();
    expect(proc.completed).toBe(true);
  });

  it("does not update after completed", () => {
    const update = vi.fn();
    const proc = new Process({ update: () => true });
    proc._update(16); // completes
    update.mockClear();
    proc._update(16);
    expect(update).not.toHaveBeenCalled();
  });

  it("toPromise resolves on completion", async () => {
    const proc = new Process({ update: () => true });
    const promise = proc.toPromise();
    proc._update(16);
    await promise; // should resolve without timing out
  });

  it("toPromise resolves on cancel", async () => {
    const proc = new Process({ update: () => {} });
    const promise = proc.toPromise();
    proc.cancel();
    await promise;
  });

  it.each(["complete", "cancel", "reset"] as const)(
    "settles all readers of a run on %s",
    async (end) => {
      const process = Process.delay(1);
      const readers: string[] = [];
      void process.toPromise().then(() => readers.push("first"));
      void process.toPromise().then(() => readers.push("second"));

      if (end === "complete") process._update(1);
      if (end === "cancel") process.cancel();
      if (end === "reset") process._reset();
      await Promise.resolve();
      expect(readers).toEqual(["first", "second"]);
    },
  );

  it.each(["complete", "cancel"] as const)(
    "does not settle a new run started inside the %s callback",
    async (end) => {
      const next = vi.fn();
      const restart = () => {
        process._reset();
        void process.toPromise().then(next);
      };
      const process = new Process({
        duration: 1,
        onComplete: restart,
        onCancel: restart,
      });
      const first = process.toPromise();
      if (end === "complete") process._update(1);
      else process.cancel();

      await first;
      expect(next).not.toHaveBeenCalled();
      process._reset();
      await Promise.resolve();
      expect(next).toHaveBeenCalledOnce();
    },
  );

  it("toPromise resolves immediately if already completed", async () => {
    const proc = new Process({ update: () => true });
    proc._update(16);
    await proc.toPromise();
  });

  it("loop resets elapsed when update returns true", () => {
    let callCount = 0;
    const proc = new Process({
      loop: true,
      update: () => {
        callCount++;
        return callCount % 2 === 0;
      },
    });
    proc._update(16); // callCount=1, not complete
    proc._update(16); // callCount=2, returns true → loops
    expect(proc.completed).toBe(false);
    proc._update(16); // callCount=3, continues
    expect(proc.completed).toBe(false);
  });

  it("loop resets when duration is reached", () => {
    const update = vi.fn(() => {});
    const proc = new Process({
      duration: 100,
      loop: true,
      update,
    });
    proc._update(100);
    expect(proc.completed).toBe(false); // looped, not completed
    proc._update(100);
    expect(proc.completed).toBe(false);
  });

  it.each([
    [0.75, 0],
    [1, 0],
    [1.25, 0.25],
  ])("keeps looping when update returns true at %s seconds", (dt, elapsed) => {
    const onComplete = vi.fn();
    const proc = new Process({
      duration: 1,
      loop: true,
      update: () => true,
      onComplete,
    });

    proc._update(dt);
    expect(proc.completed).toBe(false);
    expect(proc.elapsed).toBe(elapsed);
    expect(onComplete).not.toHaveBeenCalled();
  });

  it("loop carries overshoot remainder forward", () => {
    const elapsed: number[] = [];
    const proc = new Process({
      duration: 100,
      loop: true,
      update: (_dt, e) => {
        elapsed.push(e);
      },
    });
    // Tick overshoots by 8ms: elapsed=108, loops to 108%100=8
    proc._update(108);
    expect(proc.completed).toBe(false);
    // Next tick adds 50ms: elapsed should be 8+50=58
    proc._update(50);
    expect(elapsed[elapsed.length - 1]).toBeCloseTo(58);
  });

  it("_reset() restores process to initial state", () => {
    const update = vi.fn();
    const proc = new Process({ duration: 100, update });
    proc._update(100); // completes
    expect(proc.completed).toBe(true);

    proc._reset();
    expect(proc.completed).toBe(false);
    expect(proc.paused).toBe(false);

    // Can run again
    update.mockClear();
    proc._update(50);
    expect(update).toHaveBeenCalled();
    expect(proc.completed).toBe(false);
    proc._update(50);
    expect(proc.completed).toBe(true);
  });

  it("_reset() clears cancelled state", () => {
    const update = vi.fn();
    const proc = new Process({ update });
    proc.cancel();
    expect(proc.completed).toBe(true);

    proc._reset();
    proc._update(16);
    expect(update).toHaveBeenCalled();
  });

  it("_reset() clears paused state", () => {
    const update = vi.fn();
    const proc = new Process({ update });
    proc.pause();
    proc._reset();
    proc._update(16);
    expect(update).toHaveBeenCalled();
  });

  it("elapsed starts at 0", () => {
    const proc = new Process({ update: () => {} });
    expect(proc.elapsed).toBe(0);
  });

  it("elapsed advances by ticked dt", () => {
    const proc = new Process({ update: () => {} });
    proc._update(16);
    expect(proc.elapsed).toBe(16);
    proc._update(10);
    expect(proc.elapsed).toBe(26);
  });

  it("elapsed does not advance while paused", () => {
    const proc = new Process({ update: () => {} });
    proc._update(16);
    proc.pause();
    proc._update(16);
    expect(proc.elapsed).toBe(16);
  });

  it("elapsed holds its final value once completed", () => {
    const proc = new Process({ duration: 100, update: () => {} });
    proc._update(60);
    proc._update(60); // overshoots and completes
    expect(proc.completed).toBe(true);
    expect(proc.elapsed).toBe(120);
    proc._update(16); // no further ticking once completed
    expect(proc.elapsed).toBe(120);
  });

  it("rejects a duration that is not finite and positive", () => {
    expect(() => new Process({ duration: 0 })).toThrow(
      "Process: duration must be a finite number > 0 in seconds, got 0.",
    );
    expect(() => new Process({ duration: -1 })).toThrow("got -1");
    expect(() => new Process({ duration: NaN })).toThrow("got NaN");
    expect(() => new Process({ duration: Infinity })).toThrow("got Infinity");
    expect(() => Process.delay(0)).toThrow("got 0");
  });

  it("completes on the tick that reaches a duration made of exact steps", () => {
    // Adding 1/60 six times sums to just under 0.1 in binary float; the
    // window still closes on the sixth step.
    const step = 1 / 60;
    for (const [duration, steps] of [
      [0.1, 6],
      [0.2, 12],
      [0.25, 15],
      [0.5, 30],
      [2, 120],
    ] as const) {
      const proc = new Process({ duration });
      let ticks = 0;
      while (!proc.completed && ticks < steps + 5) {
        proc._update(step);
        ticks++;
      }
      expect([duration, ticks]).toEqual([duration, steps]);
    }
  });

  it("loops on a clean period when the duration is made of exact steps", () => {
    const seen: number[] = [];
    const proc = new Process({
      duration: 0.1,
      loop: true,
      update: (_dt, elapsed) => {
        seen.push(elapsed);
      },
    });
    for (let i = 0; i < 12; i++) proc._update(1 / 60);
    // Six ticks per pass: the sixth closes it, the seventh starts the next one
    // at one step in rather than at a nearly full period.
    expect(seen[5]).toBeCloseTo(0.1, 9);
    expect(seen[6]).toBeCloseTo(1 / 60, 9);
    expect(seen[11]).toBeCloseTo(0.1, 9);
  });

  it("does not fire onComplete when the update callback cancelled the process", () => {
    const onComplete = vi.fn();
    const proc: Process = new Process({
      duration: 100,
      update: () => {
        proc.cancel();
      },
      onComplete,
    });
    proc._update(100);
    expect(proc.completed).toBe(true);
    expect(onComplete).not.toHaveBeenCalled();
  });

  it("onCancel fires on cancel only, and only once", () => {
    const onCancel = vi.fn();
    const completed = new Process({ duration: 100, onCancel });
    completed._update(100);
    expect(onCancel).not.toHaveBeenCalled();

    const proc = new Process({ update: () => {}, onCancel });
    proc.cancel();
    proc.cancel();
    expect(onCancel).toHaveBeenCalledOnce();
  });

  it("onReset fires on _reset()", () => {
    const onReset = vi.fn();
    const proc = new Process({ update: () => {}, onReset });
    proc._reset();
    expect(onReset).toHaveBeenCalledOnce();
  });

  it("settles a pending toPromise() on reset", async () => {
    const proc = new Process({ update: () => {} });
    const promise = proc.toPromise();
    proc._reset();
    await promise;
  });

  it("settles a pending toPromise() even when onComplete throws", async () => {
    const proc = new Process({
      update: () => true,
      onComplete: () => {
        throw new Error("boom");
      },
    });
    const promise = proc.toPromise();
    expect(() => proc._update(16)).toThrow("boom");
    await promise;
  });

  it("stores tags", () => {
    const proc = new Process({
      update: () => {},
      tags: ["effect", "ui"],
    });
    expect(proc.tags).toEqual(["effect", "ui"]);
  });
});
