import { Engine, Phase, System, SystemSchedulerKey } from "@yagejs/core";
import type { SystemScheduler } from "@yagejs/core";
import { describe, expect, it } from "vitest";
import { InputManager } from "./InputManager.js";
import { InputPlugin } from "./InputPlugin.js";
import { InputManagerKey, type SchedulerLike } from "./types.js";
import { setTestActionHeld } from "./test-action-source.js";

/** Records the result of an input query once per update of its phase. */
class QueryReader extends System {
  readonly phase: Phase;
  readings: boolean[] = [];

  constructor(
    phase: Phase,
    private readonly query: () => boolean,
  ) {
    super();
    this.phase = phase;
  }

  update(): void {
    this.readings.push(this.query());
  }
}

async function startEngine(): Promise<{
  engine: Engine;
  input: InputManager;
  scheduler: SystemScheduler;
}> {
  // 16ms fixed step so tick(8/16/32) gives exact zero/one/two-step frames.
  const engine = new Engine({ fixedTimestep: 0.016 });
  engine.use(new InputPlugin({ actions: { jump: ["Space"] } }));
  await engine.start();
  const input = engine.context.resolve(InputManagerKey);
  const scheduler = engine.context.resolve(SystemSchedulerKey);
  return { engine, input, scheduler };
}

describe("edge queries from a fixed-phase system", () => {
  it("a press in a frame that runs no fixed step is held for the next step, not lost", async () => {
    const { engine, input, scheduler } = await startEngine();
    const fixed = new QueryReader(Phase.FixedUpdate, () =>
      input.isJustPressed("jump"),
    );
    const frame = new QueryReader(Phase.Update, () =>
      input.isJustPressed("jump"),
    );
    scheduler.add(fixed);
    scheduler.add(frame);

    input._enqueueKeyDown("Space");
    engine.loop.tick(8); // drains the press; accumulator below the step
    expect(fixed.readings).toEqual([]);
    expect(frame.readings).toEqual([true]);

    engine.loop.tick(8); // accumulator reaches 16ms: exactly one step
    expect(fixed.readings).toEqual([true]);
    expect(frame.readings).toEqual([true, false]);
    engine.destroy();
  });

  it("several fixed steps in one frame see one press exactly once", async () => {
    const { engine, input, scheduler } = await startEngine();
    const fixed = new QueryReader(Phase.FixedUpdate, () =>
      input.isJustPressed("jump"),
    );
    scheduler.add(fixed);

    input._enqueueKeyDown("Space");
    engine.loop.tick(32); // two fixed steps in one frame
    expect(fixed.readings).toEqual([true, false]);

    engine.loop.tick(16); // a later step sees nothing
    expect(fixed.readings).toEqual([true, false, false]);
    engine.destroy();
  });

  it("frame-phase and fixed-phase readers each see the same press exactly once", async () => {
    const { engine, input, scheduler } = await startEngine();
    const fixed = new QueryReader(Phase.FixedUpdate, () =>
      input.isJustPressed("jump"),
    );
    const frame = new QueryReader(Phase.Update, () =>
      input.isJustPressed("jump"),
    );
    scheduler.add(fixed);
    scheduler.add(frame);

    input._enqueueKeyDown("Space");
    engine.loop.tick(16); // one step, one frame
    engine.loop.tick(16);
    expect(fixed.readings).toEqual([true, false]);
    expect(frame.readings).toEqual([true, false]);
    engine.destroy();
  });

  it("a release crossing a zero-step frame reaches the next step as a tap", async () => {
    const { engine, input, scheduler } = await startEngine();
    const released = new QueryReader(Phase.FixedUpdate, () =>
      input.isJustReleased("jump"),
    );
    const tapped = new QueryReader(Phase.FixedUpdate, () =>
      input.isJustTapped("jump", 0.5),
    );
    scheduler.add(released);
    scheduler.add(tapped);

    input._enqueueKeyDown("Space");
    engine.loop.tick(16); // step 1: press lands
    input._enqueueKeyUp("Space");
    engine.loop.tick(8); // release drains; no step runs
    expect(released.readings).toEqual([false]);

    engine.loop.tick(8); // step 2 sees the release
    expect(released.readings).toEqual([false, true]);
    expect(tapped.readings).toEqual([false, true]);

    engine.loop.tick(16); // step 3: edge expired
    expect(released.readings).toEqual([false, true, false]);
    expect(tapped.readings).toEqual([false, true, false]);
    engine.destroy();
  });

  it("a player release reaches the fixed step its window covers", async () => {
    const { engine, input, scheduler } = await startEngine();
    const byPlayer = new QueryReader(Phase.FixedUpdate, () =>
      input.isJustReleasedByPlayer("jump"),
    );
    scheduler.add(byPlayer);

    input._enqueueKeyDown("Space");
    engine.loop.tick(16); // step 1: press lands
    input._enqueueKeyUp("Space");
    engine.loop.tick(8); // release drains; no step runs
    expect(byPlayer.readings).toEqual([false]);

    engine.loop.tick(8); // step 2 sees the release
    expect(byPlayer.readings).toEqual([false, true]);

    engine.loop.tick(16); // step 3: edge expired
    expect(byPlayer.readings).toEqual([false, true, false]);
    engine.destroy();
  });

  it("a release the window forced reaches no fixed step as a player release", async () => {
    const { engine, input, scheduler } = await startEngine();
    const released = new QueryReader(Phase.FixedUpdate, () =>
      input.isJustReleased("jump"),
    );
    const byPlayer = new QueryReader(Phase.FixedUpdate, () =>
      input.isJustReleasedByPlayer("jump"),
    );
    scheduler.add(released);
    scheduler.add(byPlayer);

    input._enqueueKeyDown("Space");
    engine.loop.tick(16); // step 1: press lands
    input._releaseAllPhysicalState(); // the window lost focus
    engine.loop.tick(16); // step 2 sees the hold end

    expect(released.readings).toEqual([false, true]);
    expect(byPlayer.readings).toEqual([false, false]);
    engine.destroy();
  });

  it("a synthetic tap spanning a zero-step frame shows both edges to the next step", async () => {
    const { engine, input, scheduler } = await startEngine();
    const pressed = new QueryReader(Phase.FixedUpdate, () =>
      input.isJustPressed("jump"),
    );
    const released = new QueryReader(Phase.FixedUpdate, () =>
      input.isJustReleased("jump"),
    );
    scheduler.add(pressed);
    scheduler.add(released);

    setTestActionHeld(input, "jump", true);
    engine.loop.tick(8); // zero-step frame: no step has seen the press yet
    setTestActionHeld(input, "jump", false);
    engine.loop.tick(8); // step 1 runs — its window spans both frames
    expect(pressed.readings).toEqual([true]);
    expect(released.readings).toEqual([true]);
    engine.destroy();
  });

  it("a DOM key tap inside one frame shows both edges to that frame's step", async () => {
    const { engine, input, scheduler } = await startEngine();
    const pressed = new QueryReader(Phase.FixedUpdate, () =>
      input.isJustPressed("jump"),
    );
    const released = new QueryReader(Phase.FixedUpdate, () =>
      input.isJustReleased("jump"),
    );
    scheduler.add(pressed);
    scheduler.add(released);

    input._enqueueKeyDown("Space");
    input._enqueueKeyUp("Space");
    engine.loop.tick(16); // one step: EarlyUpdate drains the pair before it runs
    // Between frames there is no window: the end-of-frame clear has run.
    expect(input.isJustPressed("jump")).toBe(false);
    expect(input.isJustReleased("jump")).toBe(false);
    engine.loop.tick(16); // the next step is past the window

    expect(pressed.readings).toEqual([true, false]);
    expect(released.readings).toEqual([true, false]);
    engine.destroy();
  });

  it("a fixed-phase poller that starts mid-hold sees no phantom crossing", async () => {
    const { engine, input, scheduler } = await startEngine();
    let armed = false;
    const fixed = new QueryReader(Phase.FixedUpdate, () =>
      armed ? input.isJustHeldFor("jump", 0.05) : false,
    );
    scheduler.add(fixed);

    input._enqueueKeyDown("Space");
    // The hold accrues far past the 50ms threshold with nobody polling.
    for (let i = 0; i < 10; i++) engine.loop.tick(16);

    // A consumer starts polling mid-hold (entity spawned, state entered).
    armed = true;
    engine.loop.tick(16);
    expect(fixed.readings.at(-1)).toBe(false);
    engine.destroy();
  });

  it("isJustHeldFor fires on exactly one step when the crossing frame runs two steps", async () => {
    const { engine, input, scheduler } = await startEngine();
    const fixed = new QueryReader(Phase.FixedUpdate, () =>
      input.isJustHeldFor("jump", 0.03),
    );
    const frame = new QueryReader(Phase.Update, () =>
      input.isJustHeldFor("jump", 0.03),
    );
    scheduler.add(fixed);
    scheduler.add(frame);

    input._enqueueKeyDown("Space");
    engine.loop.tick(16); // hold starts; 16ms is below the 30ms threshold
    expect(fixed.readings).toEqual([false]);
    expect(frame.readings).toEqual([false]);

    engine.loop.tick(32); // hold crosses 30ms in a frame with two steps
    expect(fixed.readings).toEqual([false, true, false]);
    expect(frame.readings).toEqual([false, true]);
    engine.destroy();
  });
});

describe("edge queries against a scheduler stub", () => {
  function stubbedManager(): {
    input: InputManager;
    ctx: { currentPhase: Phase | null; fixedStepIndex: number };
  } {
    const input = new InputManager();
    input.setActionMap({ jump: ["Space"] });
    const ctx: { currentPhase: Phase | null; fixedStepIndex: number } = {
      currentPhase: null,
      fixedStepIndex: 0,
    };
    input._setScheduler(ctx satisfies SchedulerLike);
    return { input, ctx };
  }

  it("the step window is shared, not consumed: every reader in a step sees the press", () => {
    const { input, ctx } = stubbedManager();
    input.fireKeyDown("Space");

    ctx.currentPhase = Phase.FixedUpdate;
    ctx.fixedStepIndex = 1;
    expect(input.isJustPressed("jump")).toBe(true);
    expect(input.isJustPressed("jump")).toBe(true);

    ctx.fixedStepIndex = 2;
    expect(input.isJustPressed("jump")).toBe(false);
  });

  it("the step window survives a frame clear; the frame window does not", () => {
    const { input, ctx } = stubbedManager();
    input.fireKeyDown("Space");
    input._clearFrameState(); // end of a frame that ran no fixed step

    expect(input.isJustPressed("jump")).toBe(false);
    ctx.currentPhase = Phase.FixedUpdate;
    ctx.fixedStepIndex = 1;
    expect(input.isJustPressed("jump")).toBe(true);
  });

  it("an edge fired after a frame's steps belongs to the next step", () => {
    const { input, ctx } = stubbedManager();
    // Two steps have already run this frame; a frame-phase system fires now.
    ctx.fixedStepIndex = 2;
    input.fireAction("jump");

    ctx.currentPhase = Phase.FixedUpdate;
    ctx.fixedStepIndex = 3;
    expect(input.isJustPressed("jump")).toBe(true);
    ctx.fixedStepIndex = 4;
    expect(input.isJustPressed("jump")).toBe(false);
  });

  it("an unobserved edge expires once its step has passed", () => {
    const { input, ctx } = stubbedManager();
    input.fireKeyDown("Space"); // tag 0: belongs to step 1
    ctx.fixedStepIndex = 1; // step 1 runs with no input reads

    ctx.currentPhase = Phase.FixedUpdate;
    ctx.fixedStepIndex = 2;
    expect(input.isJustPressed("jump")).toBe(false);
  });

  it("a release and re-press during a polling gap still fires the new hold's crossing once", () => {
    const { input, ctx } = stubbedManager();

    // Hold #1 crossed the 200ms threshold long before the first poll.
    input.fireKeyDown("Space");
    input._advanceTime(500);
    ctx.currentPhase = Phase.FixedUpdate;
    ctx.fixedStepIndex = 1;
    expect(input.isJustHeldFor("jump", 0.2)).toBe(false); // no phantom crossing

    // Steps 2..5 run with no hold polls. During the gap the player releases
    // and re-presses; the new hold crosses the threshold on its own.
    ctx.currentPhase = null;
    input.fireKeyUp("Space");
    input.fireKeyDown("Space");
    input._advanceTime(300);
    ctx.currentPhase = Phase.FixedUpdate;

    const fired: boolean[] = [];
    for (let step = 6; step < 10; step++) {
      ctx.fixedStepIndex = step;
      fired.push(input.isJustHeldFor("jump", 0.2));
      input._advanceTime(16);
    }
    expect(fired).toEqual([true, false, false, false]);
  });
});

describe("synthetic input injected during a frame", () => {
  /** Calls `fire` once, from its update, on the frame `atFrame` (0-based). */
  class Injector extends System {
    readonly phase = Phase.Update;
    private frame = 0;

    constructor(
      private readonly atFrame: number,
      private readonly fire: () => void,
    ) {
      super();
    }

    update(): void {
      if (this.frame++ === this.atFrame) this.fire();
    }
  }

  it("lands in the next frame for readers before and after the injector", async () => {
    const { engine, input, scheduler } = await startEngine();
    const query = (): boolean => input.isJustPressed("jump");
    const before = new QueryReader(Phase.EarlyUpdate, query);
    const after = new QueryReader(Phase.LateUpdate, query);
    scheduler.add(before);
    scheduler.add(new Injector(0, () => input.fireAction("jump")));
    scheduler.add(after);

    for (let i = 0; i < 3; i++) engine.loop.tick(16);

    expect(before.readings).toEqual([false, true, false]);
    expect(after.readings).toEqual([false, true, false]);
    engine.destroy();
  });

  it("delivers a pointer press to getPointerPresses for every reader", async () => {
    const { engine, input, scheduler } = await startEngine();
    const query = (): boolean => input.getPointerPresses().length > 0;
    const before = new QueryReader(Phase.EarlyUpdate, query);
    const after = new QueryReader(Phase.LateUpdate, query);
    scheduler.add(before);
    scheduler.add(
      new Injector(0, () => {
        input.firePointerMove(10, 20);
        input.firePointerDown(0);
        input.firePointerUp(0);
      }),
    );
    scheduler.add(after);

    for (let i = 0; i < 3; i++) engine.loop.tick(16);

    expect(before.readings).toEqual([false, true, false]);
    expect(after.readings).toEqual([false, true, false]);
    expect(input.getPointerScreenPosition().x).toBe(10);
    engine.destroy();
  });

  it("checks its arguments at the call, not when it applies", async () => {
    const { engine, input, scheduler } = await startEngine();
    let error: unknown;
    scheduler.add(
      new Injector(0, () => {
        try {
          input.fireAction("nope");
        } catch (e) {
          error = e;
        }
      }),
    );
    engine.loop.tick(16);
    expect(String(error)).toContain('unknown action "nope"');
    engine.destroy();
  });

  it("keeps a held action source's press and release in order", async () => {
    const { engine, input, scheduler } = await startEngine();
    const pressed = new QueryReader(Phase.EarlyUpdate, () =>
      input.isPressed("jump"),
    );
    scheduler.add(pressed);
    scheduler.add(
      new Injector(0, () => setTestActionHeld(input, "jump", true)),
    );
    scheduler.add(
      new Injector(2, () => setTestActionHeld(input, "jump", false)),
    );

    for (let i = 0; i < 5; i++) engine.loop.tick(16);

    expect(pressed.readings).toEqual([false, true, true, false, false]);
    engine.destroy();
  });

  it("applies at once between frames", async () => {
    const { engine, input, scheduler } = await startEngine();
    const reader = new QueryReader(Phase.EarlyUpdate, () =>
      input.isJustPressed("jump"),
    );
    scheduler.add(reader);
    engine.loop.tick(16);
    input.fireAction("jump");
    expect(input.isJustPressed("jump")).toBe(true);
    engine.loop.tick(16);
    expect(reader.readings).toEqual([false, true]);
    engine.destroy();
  });

  it("reads a pulse as pressed in one fixed step of a frame that runs several", async () => {
    const { engine, input, scheduler } = await startEngine();
    const fixed = new QueryReader(Phase.FixedUpdate, () =>
      input.isPressed("jump"),
    );
    scheduler.add(fixed);
    input.fireAction("jump");
    engine.loop.tick(48); // three fixed steps in one frame
    expect(fixed.readings).toEqual([true, false, false]);
    engine.destroy();
  });
});

describe("queued synthetic input on a standalone manager", () => {
  /** A manager whose frame has been polled, so synthetic input queues. */
  function polled(): InputManager {
    const input = new InputManager();
    input.setActionMap({
      jump: ["Space"],
      fire: ["MouseLeft"],
      brake: ["GamepadLT"],
    });
    input._markFramePolled();
    return input;
  }

  /** End this frame and run the next poll. */
  function nextFrame(input: InputManager): void {
    input._clearFrameState();
    input._drainInputQueue();
  }

  it("keeps a release made between frames behind the press queued before it", () => {
    const input = polled();
    const source = input.createActionSource();
    source.setHeld("jump", true); // during the frame: queued
    input._clearFrameState(); // the frame ends
    source.releaseAll(); // between frames: must not overtake the press
    input._drainInputQueue();
    expect(input.isJustPressed("jump")).toBe(true);
    expect(input.isPressed("jump")).toBe(false);

    nextFrame(input);
    expect(input.isPressed("jump")).toBe(false);
  });

  it("applies between frames at once again once the queue is empty", () => {
    const input = polled();
    input.fireKeyDown("Space");
    nextFrame(input);
    input._clearFrameState();
    input.fireKeyUp("Space");
    expect(input.isPressed("jump")).toBe(false);
  });

  it("drops a queued key press on a focus loss, as it releases held keys", () => {
    const input = polled();
    input.fireKeyDown("Space");
    input._releaseAllPhysicalState();
    nextFrame(input);
    expect(input.isPressed("jump")).toBe(false);
  });

  it("drops a queued pointer press on a focus loss and on clearPointerButtons", () => {
    for (const release of [
      (input: InputManager) => input._releaseAllPhysicalState(),
      (input: InputManager) => input.clearPointerButtons(),
    ]) {
      const input = polled();
      input.firePointerDown(0);
      release(input);
      nextFrame(input);
      expect(input.isPressed("fire")).toBe(false);
      expect(input.getPointerPresses()).toEqual([]);
    }
  });

  it("copies pointer options at the call", () => {
    const input = polled();
    const opts = { id: 7, type: "touch" as const, isPrimary: false };
    input.firePointerDown(0, opts);
    opts.id = 8;
    nextFrame(input);
    expect(input.getPointer(7)?.isDown).toBe(true);
    expect(input.getPointer(8)).toBeUndefined();
  });

  it("clears synthetic axis values on a focus loss along with queued axis changes", () => {
    const input = polled();
    input._clearFrameState();
    input.fireGamepadAxis("leftX", 1); // between frames: applies at once
    expect(input.getStick("left").x).toBe(1);
    input._markFramePolled();
    input.fireGamepadAxis("leftX", 0); // during the frame: queued
    input._releaseAllPhysicalState(); // focus loss drops the queued zero
    nextFrame(input);
    expect(input.getStick("left").x).toBe(0);
  });

  it("applies a trigger's value and its button edge together", () => {
    const input = polled();
    input.fireGamepadAxis("leftTrigger", 1);
    expect(input.getTrigger("left")).toBe(0);
    expect(input.isPressed("brake")).toBe(false);
    nextFrame(input);
    expect(input.getTrigger("left")).toBe(1);
    expect(input.isPressed("brake")).toBe(true);
  });

  it("survives a physical-input release and applies at the next drain", () => {
    const input = new InputManager();
    input.setActionMap({ jump: ["Space"] });
    input._markFramePolled();
    input.fireAction("jump");
    expect(input.isJustPressed("jump")).toBe(false);

    input._releaseAllPhysicalState();
    input._clearFrameState();
    input._drainInputQueue();
    expect(input.isJustPressed("jump")).toBe(true);
  });
});
