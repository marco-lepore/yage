import { ErrorBoundary, Logger, LogLevel } from "@yagejs/core";
import { describe, expect, it, vi } from "vitest";
import {
  CoachSession,
  type CoachStep,
  type CoachSessionOptions,
} from "./CoachSession.js";

const action: CoachStep = {
  id: "act",
  text: { text: "Open the chest" },
  blocking: true,
};
const tap: CoachStep = {
  id: "tap",
  text: { text: "Ready?" },
  dismissOn: { kind: "tap" },
};
const timed: CoachStep = {
  id: "hint",
  text: { text: "Watch the gauge" },
  dismissOn: { kind: "timeout", seconds: 1 },
};
function setup(options: CoachSessionOptions = {}) {
  const events: string[] = [];
  const session = new CoachSession({
    ...options,
    onEvent: (e) =>
      events.push(
        `${e.kind} ${e.step.id}` + (e.kind === "dismiss" ? ` ${e.how}` : ""),
      ),
  });
  return { session, events };
}

describe("CoachSession", () => {
  it("does not restore a stale frame if a geometry callback closes the step", () => {
    for (const escape of [null, { releaseAfter: 1 }]) {
      const { session, events } = setup({ escape });
      let closed = false;
      session.show({
        ...action,
        target: () => {
          if (closed) session.hide();
          return null;
        },
      });
      closed = true;
      session.update(1);
      expect(session.frame).toBeNull();
      expect(session.blocksAt(0, 0)).toBe(false);
      expect(events).toEqual(["show act", "hide act", "cancel act"]);
    }
  });

  it("respects disposal and replacement during opening callbacks", () => {
    const { session, events } = setup();
    session.show({
      ...action,
      holdWhile: () => {
        session.show(tap);
        return true;
      },
    });
    expect(session.active).toBe(tap);
    session.show({
      ...action,
      target: () => {
        session.dispose();
        return null;
      },
    });
    expect(session.frame).toBeNull();
    expect(events).toEqual(["show tap", "hide tap", "cancel tap"]);
  });

  it("counts time from the first free frame and swallows early presses", () => {
    let busy = true;
    const { session: s, events } = setup({
      holdWhile: () => busy,
      armSeconds: 0.5,
    });
    s.show(tap);
    s.update(5);
    expect(s.pending).toBe(tap);
    expect(s.active).toBeNull();
    expect(s.press(0, 0)).toBe(false);
    busy = false;
    s.update(5);
    expect(s.frame?.elapsed).toBe(0);
    expect(s.pending).toBeNull();
    expect(s.press(10, 10)).toBe(true);
    busy = true;
    s.update(0.49);
    s.advance();
    expect(s.active).toBe(tap);
    s.update(0.01);
    expect(s.armed).toBe(true);
    expect(s.press(0, 0)).toBe(true);
    expect(s.frame).toBeNull();
    expect(s.armed).toBe(false);
    expect(events).toEqual(["show tap", "hide tap", "dismiss tap tap"]);
  });

  it("allows explicit zero delays and step overrides", () => {
    const { session: s, events } = setup({
      holdWhile: () => true,
      armSeconds: 1,
    });
    s.show({ ...tap, holdWhile: () => false, armSeconds: 0 });
    s.advance();
    s.show(action);
    s.done();
    expect(s.pending).toBeNull();
    expect(events).toEqual([
      "show tap",
      "hide tap",
      "dismiss tap tap",
      "dismiss act action",
    ]);
  });

  it("distinguishes actions from early answers, timeouts and cancellations", () => {
    const { session: s, events } = setup({ armSeconds: 10 });
    s.show(action);
    s.done();
    s.show(timed);
    s.done();
    s.update(1);
    s.show(tap);
    s.complete();
    s.show({ ...timed, holdWhile: () => true });
    s.complete();
    s.show(action);
    s.show({ ...tap, holdWhile: () => true });
    s.dispose();
    s.dispose();
    expect(events).toEqual([
      "show act",
      "hide act",
      "dismiss act action",
      "show hint",
      "hide hint",
      "dismiss hint timeout",
      "show tap",
      "hide tap",
      "dismiss tap action",
      "dismiss hint action",
      "show act",
      "hide act",
      "cancel act",
      "cancel tap",
    ]);
    expect(() => s.show(tap)).toThrow(/disposed/);
  });

  it("pairs visibility hooks across visible and queued swaps", () => {
    const { session: s, events } = setup();
    s.show(action);
    s.show(tap, { swap: true });
    s.show({ ...timed, holdWhile: () => true }, { swap: true });
    s.show(action, { swap: true });
    s.hide();
    s.hide();
    expect(events).toEqual([
      "show act",
      "hide tap",
      "show act",
      "hide act",
      "cancel act",
    ]);
  });

  it("follows a moving target, distinguishes hints and drops a disappeared target", () => {
    let x: number | null = 50;
    const target = () =>
      x === null ? null : { x, y: 100, width: 30, height: 30 };
    const { session: s, events } = setup();
    s.show({ ...timed, target });
    expect(s.press(0, 0)).toBe(false);
    s.show({ ...action, target, spotPadding: 2 });
    expect(s.frame?.spotlight).toEqual({ x: 48, y: 98, width: 34, height: 34 });
    expect(s.press(50, 100)).toBe(false);
    x = 200;
    s.setInputKind("touch");
    s.update(0.1);
    expect(s.frame?.input).toBe("touch");
    expect(s.press(50, 100)).toBe(true);
    expect(s.press(200, 100)).toBe(false);
    x = null;
    s.update(0);
    expect(s.blocksAt(200, 100)).toBe(true);
    expect(events.at(-1)).toBe("blocked act");
  });

  it("nudges once, then releases the pointer without granting credit", () => {
    const { session: s, events } = setup({ escape: { releaseAfter: 4 } });
    const nudge = vi.spyOn(s, "nudge");
    s.show(action);
    s.update(2);
    s.update(0.05);
    expect(s.frame?.nudge).not.toBe(0);
    expect(s.blocksAt(0, 0)).toBe(true);
    s.update(2);
    s.update(4);
    expect(s.frame?.released).toBe(true);
    expect(s.press(0, 0)).toBe(false);
    expect(nudge).toHaveBeenCalledOnce();
    expect(events).toEqual(["show act", "release act"]);
    s.show({ ...action, escape: null });
    s.update(5);
    expect(s.press(0, 0)).toBe(true);
  });

  it("keeps a released tap step dismissible without consuming presses", () => {
    const { session: s, events } = setup({
      armSeconds: 4,
      escape: { releaseAfter: 3 },
    });
    s.show(tap);
    s.update(3);
    expect(s.blocksAt(0, 0)).toBe(false);
    expect(s.press(0, 0)).toBe(false);
    expect(s.active).toBe(tap);
    s.update(1);
    expect(s.press(0, 0)).toBe(false);
    expect(s.active).toBeNull();
    expect(events).toEqual([
      "show tap",
      "release tap",
      "hide tap",
      "dismiss tap tap",
    ]);
  });

  it("expires blocking steps only, including zero delay and queued opens", () => {
    const { session: s, events } = setup({
      escape: { releaseAfter: 0, end: true },
    });
    s.show({ ...action, blocking: false });
    s.update(2);
    expect(s.active?.id).toBe("act");
    s.show(tap);
    expect(s.active).toBeNull();
    expect(events.slice(-4)).toEqual([
      "show tap",
      "release tap",
      "hide tap",
      "dismiss tap timeout",
    ]);
    s.show({ ...timed, dismissOn: { kind: "timeout", seconds: 0 } });
    expect(events.at(-1)).toBe("dismiss hint timeout");
  });

  it("applies zero-delay exits even on a visible swap and releases before notifying", () => {
    let blocked = true;
    const s = new CoachSession({
      onEvent: (event) => {
        if (event.kind === "release") blocked = s.blocksAt(0, 0);
      },
    });
    s.show(action);
    s.show({ ...tap, escape: { releaseAfter: 0 } }, { swap: true });
    expect(blocked).toBe(false);
    s.show(
      { ...timed, dismissOn: { kind: "timeout", seconds: 0 } },
      { swap: true },
    );
    expect(s.active).toBeNull();
  });

  it("does not expire a replacement installed by a release listener", () => {
    const s = new CoachSession({
      onEvent: (event) => {
        if (event.kind === "release") s.show(tap);
      },
    });
    s.show({ ...action, escape: { releaseAfter: 1, end: true } });
    s.update(1);
    expect(s.active).toBe(tap);
    expect(s.frame?.released).toBe(false);
  });

  it("rejects invalid timing and geometry before replacing a step", () => {
    const { session: s, events } = setup();
    s.show(action);
    expect(() => s.show({ ...tap, armSeconds: -1 })).toThrow(/armSeconds/);
    expect(() => s.show({ ...tap, escape: { releaseAfter: NaN } })).toThrow(
      /releaseAfter/,
    );
    expect(() =>
      s.show({
        ...tap,
        target: () => ({ x: 0, y: 0, width: Infinity, height: 2 }),
      }),
    ).toThrow(/target.width/);
    expect(() =>
      s.show({
        ...tap,
        gesture: () => ({ kind: "tap", from: { x: 1, y: NaN } }),
      }),
    ).toThrow(/gesture.y/);
    expect(() => s.show({ ...tap, dim: 2 })).toThrow(/dim/);
    expect(() => s.update(NaN)).toThrow(/dt/);
    expect(() => s.update(-1)).toThrow(/dt/);
    expect(s.frame?.elapsed).toBe(0);
    expect(events).toEqual(["show act"]);
  });

  it("attributes a failing game getter and stops the operation", () => {
    const boundary = new ErrorBoundary(new Logger({ level: LogLevel.None }));
    const s = new CoachSession({ errorBoundary: boundary });
    s.show(tap);
    expect(() =>
      s.show({
        ...action,
        target: () => {
          throw new Error("no anchor");
        },
      }),
    ).toThrow("no anchor");
    expect(boundary.getCallbackErrors()).toMatchObject([
      { kind: "Coach target", error: "no anchor" },
    ]);
    expect(s.active).toBe(tap);
  });
});
