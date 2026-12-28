import { afterEach, assert, describe, expect, it, vi } from "vitest";
import {
  createMockEntity,
  RendererAdapterKey,
  type RendererAdapter,
} from "@yagejs/core";
import { InputManager, InputManagerKey } from "@yagejs/input";
import { VirtualControls } from "./VirtualControls.js";
import type { VirtualControlsOptions } from "./VirtualControls.js";
import {
  VirtualButtonPressEvent,
  VirtualButtonReleaseEvent,
  VirtualStickEngageEvent,
  VirtualStickReleaseEvent,
} from "./events.js";

const VIEWPORT = { x: 0, y: 0, width: 800, height: 600 };

const ACTIONS = {
  jump: ["Space"],
  fire: ["MouseLeft"],
  left: ["KeyA"],
  right: ["KeyD"],
  up: ["KeyW"],
  down: ["KeyS"],
};

function setup(options?: Partial<VirtualControlsOptions>) {
  const { entity, scene, context } = createMockEntity("controls-host");
  const input = new InputManager();
  input.setActionMap(ACTIONS);
  context.register(InputManagerKey, input);

  const controls = new VirtualControls({
    viewport: VIEWPORT,
    visible: true,
    stick: { actions: ["left", "right", "up", "down"] },
    buttons: [{ id: "a", action: "jump" }],
    ...options,
  });
  entity.add(controls);
  return { entity, scene, context, input, controls };
}

/**
 * Enqueue browser edges and drain at the simulated next EarlyUpdate.
 * A pointer listener can claim a touch before its action edges apply.
 */
function touchDown(input: InputManager, id: number, x: number, y: number) {
  input._enqueuePointerDown({
    id,
    screenX: x,
    screenY: y,
    type: "touch",
    isPrimary: false,
    button: 0,
  });
  input._drainInputQueue();
}

function touchMove(input: InputManager, id: number, x: number, y: number) {
  input._enqueuePointerMove({
    id,
    screenX: x,
    screenY: y,
    type: "touch",
    isPrimary: false,
    button: -1,
  });
}

function touchUp(input: InputManager, id: number, x: number, y: number) {
  input._enqueuePointerUp({
    id,
    screenX: x,
    screenY: y,
    type: "touch",
    isPrimary: false,
    button: 0,
  });
  input._drainInputQueue();
}

describe("VirtualControls — action mirroring", () => {
  it("a button press behaves like a held physical key", () => {
    const { input, controls } = setup();
    const { center } = controls.button("a")!.layout;

    touchDown(input, 7, center.x, center.y);
    expect(input.isPressed("jump")).toBe(true);
    expect(input.isJustPressed("jump")).toBe(true);

    input._clearFrameState();
    expect(input.isPressed("jump")).toBe(true);
    expect(input.isJustPressed("jump")).toBe(false);

    touchUp(input, 7, center.x, center.y);
    expect(input.isPressed("jump")).toBe(false);
    expect(input.isJustReleased("jump")).toBe(true);
  });

  it("stick deflection drives the four digital actions with getVector", () => {
    const { input, controls } = setup();
    const stick = controls.stick()!;

    touchDown(input, 9, 150, 400); // inside the left floating zone
    expect(stick.active).toBe(true);

    touchMove(input, 9, 150 + stick.layout.radius * 2, 400); // full right
    expect(input.isPressed("right")).toBe(true);
    expect(input.isPressed("left")).toBe(false);
    expect(input.getVector("left", "right", "up", "down").x).toBe(1);

    touchMove(input, 9, 150 - stick.layout.radius * 2, 400); // full left
    expect(input.isPressed("right")).toBe(false);
    expect(input.isPressed("left")).toBe(true);

    touchUp(input, 9, 150, 400);
    expect(input.isPressed("left")).toBe(false);
  });

  it("mirrors analog deflection onto getStick via synthetic axes", () => {
    const { input } = setup();
    touchDown(input, 9, 150, 400);
    touchMove(input, 9, 150 + 33, 400); // half deflection at radius 66
    expect(input.getStick("left").x).toBeGreaterThan(0);
    expect(input.getStick("left").x).toBeLessThan(1);

    touchUp(input, 9, 150, 400);
    expect(input.getStick("left").x).toBe(0);
  });

  it("skips unknown action names instead of throwing mid-gesture", () => {
    const { input, controls } = setup({
      buttons: [{ id: "a", action: "not-an-action" }],
    });
    const { center } = controls.button("a")!.layout;
    expect(() => touchDown(input, 7, center.x, center.y)).not.toThrow();
    expect(controls.button("a")!.pressed).toBe(true);
  });

  it("re-validates action names live across a setActionMap swap", () => {
    const { input, controls } = setup();
    const { center } = controls.button("a")!.layout;

    // Swap to a map WITHOUT "jump" mid-session: pressing must not throw.
    input.setActionMap({ fire: ["MouseLeft"] });
    expect(() => touchDown(input, 7, center.x, center.y)).not.toThrow();
    touchUp(input, 7, center.x, center.y);

    // Swap it back in: the same binding works again without a remount.
    input.setActionMap(ACTIONS);
    touchDown(input, 8, center.x, center.y);
    expect(input.isPressed("jump")).toBe(true);
  });

  it("does not force-release synthetic holds owned by other code", () => {
    const { input } = setup();
    const cutscene = input.createActionSource();
    cutscene.setHeld("up", true);

    // Resting a thumb on the stick and wiggling below threshold does not
    // release a hold owned by another source.
    touchDown(input, 9, 150, 400);
    touchMove(input, 9, 155, 400);
    expect(input.isPressed("up")).toBe(true);

    // Deflect fully right, then back to center: only the stick's OWN
    // transitions mirror. The foreign "up" hold survives throughout.
    touchMove(input, 9, 150 + 132, 400);
    expect(input.isPressed("right")).toBe(true);
    touchMove(input, 9, 150, 400);
    expect(input.isPressed("right")).toBe(false);
    expect(input.isPressed("up")).toBe(true);

    touchUp(input, 9, 150, 400);
    expect(input.isPressed("up")).toBe(true);
  });

  it("keeps a mouse-driven stick engaged across a secondary-button release", () => {
    const { input, controls } = setup();
    // Left button down inside the stick zone (mouse pointer id 1).
    input._enqueuePointerDown({
      id: 1,
      screenX: 150,
      screenY: 400,
      type: "mouse",
      isPrimary: true,
      button: 0,
    });
    input._drainInputQueue();
    expect(controls.stick()!.active).toBe(true);

    // Right button down + up mid-drag: down is skipped (pointer consumed),
    // and its release must not end the left-button gesture.
    input._enqueuePointerDown({
      id: 1,
      screenX: 150,
      screenY: 400,
      type: "mouse",
      isPrimary: true,
      button: 2,
    });
    input._drainInputQueue();
    input._enqueuePointerUp({
      id: 1,
      screenX: 150,
      screenY: 400,
      type: "mouse",
      isPrimary: true,
      button: 2,
    });
    input._drainInputQueue();
    expect(controls.stick()!.active).toBe(true);

    input._enqueuePointerUp({
      id: 1,
      screenX: 150,
      screenY: 400,
      type: "mouse",
      isPrimary: true,
      button: 0,
    });
    input._drainInputQueue();
    expect(controls.stick()!.active).toBe(false);
  });

  it("re-mirrors an engaged stick when the viewport changes mid-gesture", () => {
    const { input, controls } = setup();
    touchDown(input, 9, 150, 400);
    touchMove(input, 9, 150 + 132, 400); // full right at radius 66
    expect(input.isPressed("right")).toBe(true);

    // Stationary finger, new geometry: the model replays the last pointer
    // position (282, 400) with no pointermove. On a 3000×3000 viewport the
    // zone floor moves to y=900, the engaged base clamps to (150, 900), and
    // the replayed deflection points mostly UP — so "right" must release
    // and "up" must engage purely from the relayout.
    controls.model.setViewport({ x: 0, y: 0, width: 3000, height: 3000 });
    expect(controls.stick()!.active).toBe(true);
    expect(input.isPressed("right")).toBe(false);
    expect(input.isPressed("up")).toBe(true);
  });
});

describe("VirtualControls — interrupted gestures", () => {
  it.each([
    "cancel",
    "blur",
    "hide",
    "disable",
    "hide button",
    "disable button",
    "relayout",
  ])("%s ends a button hold without a player release", (cause) => {
    const { input, controls } = setup();
    const button = controls.button("a");
    assert(button);
    const { center } = button.layout;
    touchDown(input, 7, center.x, center.y);
    input._clearFrameState();

    switch (cause) {
      case "cancel":
        input._enqueuePointerCancel(7);
        input._drainInputQueue();
        break;
      case "blur":
        input._releaseAllPhysicalState();
        break;
      case "hide":
        controls.setVisible(false);
        break;
      case "disable":
        controls.enabled = false;
        break;
      case "hide button":
        controls.setButtonVisible("a", false);
        break;
      case "disable button":
        controls.setButtonEnabled("a", false);
        break;
      case "relayout":
        controls.model.setViewport({ ...VIEWPORT, width: 1400 });
        break;
    }

    expect(button.pointerId).toBeNull();
    expect(input.isPressed("jump")).toBe(false);
    expect(input.isJustReleased("jump")).toBe(true);
    expect(input.isJustReleasedByPlayer("jump")).toBe(false);
  });

  it("cancels a deflected stick without releasing a second finger's action", () => {
    const { input, controls } = setup();
    const button = controls.button("a");
    assert(button);
    touchDown(input, 7, button.layout.center.x, button.layout.center.y);
    touchDown(input, 8, 150, 400);
    touchMove(input, 8, 250, 400);
    expect(input.isPressed("right")).toBe(true);
    input._clearFrameState();

    input._enqueuePointerCancel(8);
    input._drainInputQueue();
    expect(input.getStick("left").x).toBe(0);
    expect(input.isJustReleased("right")).toBe(true);
    expect(input.isJustReleasedByPlayer("right")).toBe(false);
    expect(input.isPressed("jump")).toBe(true);
    touchUp(input, 7, button.layout.center.x, button.layout.center.y);
    expect(input.isJustReleasedByPlayer("jump")).toBe(true);
  });

  it("keeps a second control holding the same action when the first is cancelled", () => {
    const { input, controls } = setup({
      buttons: [
        { id: "a", action: "jump" },
        { id: "b", action: "jump" },
      ],
    });
    const a = controls.button("a");
    const b = controls.button("b");
    assert(a && b);
    touchDown(input, 7, a.layout.center.x, a.layout.center.y);
    touchDown(input, 8, b.layout.center.x, b.layout.center.y);
    input._clearFrameState();

    controls.setButtonVisible("a", false);
    expect(input.isPressed("jump")).toBe(true);
    expect(input.isJustReleasedByPlayer("jump")).toBe(false);
    touchUp(input, 8, b.layout.center.x, b.layout.center.y);
    expect(input.isPressed("jump")).toBe(false);
    expect(input.isJustReleasedByPlayer("jump")).toBe(true);
  });

  it("clearAll drops button and stick ownership before another finger lands", () => {
    const { input, controls } = setup();
    const button = controls.button("a");
    assert(button);
    const { center } = button.layout;
    touchDown(input, 7, center.x, center.y);
    touchDown(input, 8, 150, 400);
    touchMove(input, 8, 250, 400);
    input.clearAll();

    expect(button.pointerId).toBeNull();
    expect(controls.stick()?.active).toBe(false);
    expect(input.isJustReleased("jump")).toBe(false);
    expect(input.isJustReleased("right")).toBe(false);
    touchUp(input, 7, center.x, center.y);
    touchDown(input, 9, center.x, center.y);
    expect(button.pointerId).toBe(9);
    expect(input.isJustPressed("jump")).toBe(true);
    expect(input.isJustPressed("fire")).toBe(false);
    touchDown(input, 10, 150, 400);
    touchMove(input, 10, 250, 400);
    expect(input.isJustPressed("right")).toBe(true);
  });
});

describe("VirtualControls — pointer consumption", () => {
  it.each(["directly", "across a gap"])(
    "rolls a claimed thumb onto a second button %s",
    (path) => {
      const { input, controls } = setup({
        buttons: [
          { id: "a", action: "jump" },
          { id: "b", action: "right", pressOnEnter: true },
        ],
      });
      const a = controls.button("a");
      const b = controls.button("b");
      assert(a && b);
      touchDown(input, 7, a.layout.center.x, a.layout.center.y);
      if (path === "across a gap") touchMove(input, 7, 600, 50);
      touchMove(input, 7, b.layout.center.x, b.layout.center.y);

      expect(input.isJustReleasedByPlayer("jump")).toBe(true);
      expect(input.isJustPressed("right")).toBe(true);
      expect(input.isPointerConsumed(7)).toBe(true);
      expect(input.isJustPressed("fire")).toBe(false);
      touchUp(input, 7, b.layout.center.x, b.layout.center.y);
      expect(input.isJustReleasedByPlayer("right")).toBe(true);
    },
  );

  it("leaves a stray touch alone when another listener consumed it", () => {
    const { input, controls } = setup({
      buttons: [{ id: "a", action: "jump", pressOnEnter: true }],
    });
    const button = controls.button("a");
    assert(button);
    input.onPointerDown((p) => input.consumePointer(p.id));
    touchDown(input, 7, 700, 30);
    touchMove(input, 7, button.layout.center.x, button.layout.center.y);
    expect(button.pressed).toBe(false);
    expect(input.isJustPressed("jump")).toBe(false);
  });

  it("consumes claimed pointers so no MouseLeft action edge leaks", () => {
    const { input, controls } = setup();
    const { center } = controls.button("a")!.layout;

    touchDown(input, 7, center.x, center.y);
    expect(input.isPointerConsumed(7)).toBe(true);
    expect(input.isPressed("fire")).toBe(false);
    expect(input.isJustPressed("fire")).toBe(false);

    // Stick zone touches are consumed too.
    touchDown(input, 8, 150, 400);
    expect(input.isPointerConsumed(8)).toBe(true);
    expect(input.isPressed("fire")).toBe(false);
  });

  it("leaves unclaimed touches to gameplay", () => {
    const { input } = setup();
    touchDown(input, 7, 780, 30); // empty top-right corner
    expect(input.isPointerConsumed(7)).toBe(false);
    expect(input.isPressed("fire")).toBe(true);
  });

  it("skips pointers that land on UI surfaces (hitTestUI wins)", () => {
    const { entity, input } = (() => {
      const parts = createMockEntity("controls-host");
      const im = new InputManager();
      im.setActionMap(ACTIONS);
      parts.context.register(InputManagerKey, im);
      const adapter: RendererAdapter = {
        canvas: {
          clientWidth: 800,
          clientHeight: 600,
        } as unknown as HTMLCanvasElement,
        hitTestUI: () => true,
      };
      parts.context.register(RendererAdapterKey, adapter);
      im._setRenderer(adapter);
      return { ...parts, input: im };
    })();
    const controls = new VirtualControls({
      visible: true,
      stick: {},
    });
    entity.add(controls);

    touchDown(input, 7, 150, 400); // in-zone, but "on UI"
    expect(controls.stick()!.active).toBe(false);
    expect(input.isPointerConsumed(7)).toBe(true);
  });

  it("prefers the adapter's clamped visibleVirtualRect over corner mapping", () => {
    const parts = createMockEntity("controls-host");
    const im = new InputManager();
    im.setActionMap(ACTIONS);
    parts.context.register(InputManagerKey, im);
    // A letterbox-shaped adapter: corner mapping would span y -200..800,
    // but the clamped rect is the 800×600 design space.
    const adapter: RendererAdapter = {
      canvas: {
        clientWidth: 800,
        clientHeight: 1000,
      } as unknown as HTMLCanvasElement,
      canvasToVirtual: (x, y) => ({ x, y: y - 200 }),
      visibleVirtualRect: { x: 0, y: 0, width: 800, height: 600 },
    };
    parts.context.register(RendererAdapterKey, adapter);

    const controls = new VirtualControls({
      visible: true,
      buttons: [{ id: "a" }],
    });
    parts.entity.add(controls);

    const { center, radius } = controls.button("a")!.layout;
    // Laid out inside the clamped rect — not in the would-be letterbox bar.
    expect(center.y + radius).toBeLessThanOrEqual(600);
  });
});

describe("VirtualControls — visibility", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('setVisible("auto") reads the device the way the option does', () => {
    const { controls } = setup();

    vi.stubGlobal("window", {
      matchMedia: (query: string) => ({
        matches: query === "(pointer: coarse)",
      }),
    });
    controls.setVisible("auto");
    expect(controls.visible).toBe(true);

    vi.stubGlobal("window", { matchMedia: () => ({ matches: false }) });
    controls.setVisible("auto");
    expect(controls.visible).toBe(false);
  });

  it('setVisible("auto") on a fine-pointer device releases mirrored actions', () => {
    const { input, controls } = setup();
    const { center } = controls.button("a")!.layout;
    touchDown(input, 7, center.x, center.y);
    expect(input.isPressed("jump")).toBe(true);

    vi.stubGlobal("window", { matchMedia: () => ({ matches: false }) });
    controls.setVisible("auto");

    expect(controls.visible).toBe(false);
    expect(input.isJustReleased("jump")).toBe(true);
  });

  it("hidden controls claim nothing", () => {
    const { input, controls } = setup({ visible: false });
    touchDown(input, 7, 150, 400);
    expect(controls.stick()!.active).toBe(false);
    expect(input.isPointerConsumed(7)).toBe(false);
    expect(input.isPressed("fire")).toBe(true); // reached gameplay
  });

  it("hiding mid-hold releases mirrored actions", () => {
    const { input, controls } = setup();
    const { center } = controls.button("a")!.layout;
    touchDown(input, 7, center.x, center.y);
    expect(input.isPressed("jump")).toBe(true);

    controls.setVisible(false);
    expect(input.isPressed("jump")).toBe(false);
    expect(input.isJustReleased("jump")).toBe(true);
    expect(controls.button("a")!.pressed).toBe(false);
  });

  it("hidden and disabled buttons leave touches to gameplay", () => {
    const { input, controls } = setup();
    const { center } = controls.button("a")!.layout;

    controls.setButtonVisible("a", false);
    touchDown(input, 7, center.x, center.y);
    expect(input.isPointerConsumed(7)).toBe(false);
    expect(input.isPressed("jump")).toBe(false);
    expect(input.isPressed("fire")).toBe(true);
    touchUp(input, 7, center.x, center.y);
    input._clearFrameState();

    controls.setButtonVisible("a", true);
    controls.setButtonEnabled("a", false);
    touchDown(input, 8, center.x, center.y);
    expect(input.isPointerConsumed(8)).toBe(false);
    expect(input.isPressed("jump")).toBe(false);
    expect(input.isPressed("fire")).toBe(true);
  });

  it("hiding or disabling a held button releases its mirrored action", () => {
    const { input, controls } = setup();
    const { center } = controls.button("a")!.layout;

    touchDown(input, 7, center.x, center.y);
    controls.setButtonVisible("a", false);
    expect(input.isPressed("jump")).toBe(false);
    expect(input.isJustReleased("jump")).toBe(true);

    input._clearFrameState();
    controls.setButtonVisible("a", true);
    touchDown(input, 8, center.x, center.y);
    controls.setButtonEnabled("a", false);
    expect(input.isPressed("jump")).toBe(false);
    expect(input.isJustReleased("jump")).toBe(true);
  });

  it("scene pause does not gate input-device state", () => {
    const { input, controls, scene } = setup();
    const { center } = controls.button("a")!.layout;
    touchDown(input, 7, center.x, center.y);
    expect(input.isPressed("jump")).toBe(true);

    scene.paused = true;
    touchDown(input, 8, 150, 400);
    expect(controls.stick()!.active).toBe(true);

    touchUp(input, 7, center.x, center.y); // release still flows
    expect(input.isPressed("jump")).toBe(false);
  });

  it("pressOnEnter can claim while the scene is paused", () => {
    const { input, controls, scene } = setup({
      buttons: [{ id: "a", action: "jump", pressOnEnter: true }],
    });
    const { center } = controls.button("a")!.layout;
    touchDown(input, 7, 700, 30); // stray on empty space, pre-pause

    scene.paused = true;
    touchMove(input, 7, center.x, center.y); // slide onto the button
    expect(controls.button("a")!.pressed).toBe(true);
    expect(input.isPressed("jump")).toBe(true);
  });

  it("a dormant host claims nothing and releases what it held", () => {
    const { entity, input, controls } = setup();
    const { center } = controls.button("a")!.layout;
    touchDown(input, 7, center.x, center.y);
    expect(input.isPressed("jump")).toBe(true);

    entity.setActive(false);
    expect(input.isPressed("jump")).toBe(false);
    expect(input.isJustReleased("jump")).toBe(true);

    touchDown(input, 8, center.x, center.y);
    expect(controls.button("a")!.pressed).toBe(false);
    expect(input.isPointerConsumed(8)).toBe(false);
  });

  it("a hand-set setVisible(false) survives a deactivate/reactivate cycle", () => {
    const view = { update: vi.fn(), setVisible: vi.fn(), dispose: vi.fn() };
    const presenter = {
      mount: vi.fn(),
      createStickView: vi.fn(() => view),
      createButtonView: vi.fn(() => view),
      dispose: vi.fn(),
    };
    const { entity, controls } = setup({ presenter });

    controls.setVisible(false);
    entity.setActive(false);
    view.setVisible.mockClear();
    entity.setActive(true);

    expect(controls.visible).toBe(false);
    // Two views (stick + button), both told to stay hidden.
    expect(view.setVisible).toHaveBeenCalledTimes(2);
    expect(view.setVisible).toHaveBeenLastCalledWith(false);
  });

  it("reactivating restores a visible overlay", () => {
    const view = { update: vi.fn(), setVisible: vi.fn(), dispose: vi.fn() };
    const presenter = {
      mount: vi.fn(),
      createStickView: vi.fn(() => view),
      createButtonView: vi.fn(() => view),
      dispose: vi.fn(),
    };
    const { entity, input, controls } = setup({ presenter });

    entity.setActive(false);
    expect(view.setVisible).toHaveBeenLastCalledWith(false);

    entity.setActive(true);
    expect(view.setVisible).toHaveBeenLastCalledWith(true);

    const { center } = controls.button("a")!.layout;
    touchDown(input, 7, center.x, center.y);
    expect(input.isPressed("jump")).toBe(true);
  });

  it("per-button state survives a deactivate/reactivate cycle", () => {
    const { entity, input, controls } = setup();

    controls.setButtonVisible("a", false);
    controls.setButtonEnabled("a", false);
    entity.setActive(false);
    entity.setActive(true);

    expect(controls.button("a")!.visible).toBe(false);
    expect(controls.button("a")!.enabled).toBe(false);

    controls.setButtonVisible("a", true);
    const { center } = controls.button("a")!.layout;
    touchDown(input, 7, center.x, center.y);
    expect(input.isPointerConsumed(7)).toBe(false);
    expect(input.isPressed("jump")).toBe(false);
  });

  it("visible: 'auto' resolves false without a window (SSR/node)", () => {
    const { controls } = setup({ visible: "auto" });
    expect(controls.visible).toBe(false);
  });
});

describe("VirtualControls — events + teardown", () => {
  it("emits entity events for presses, releases and stick engagement", () => {
    const { entity, input, controls } = setup();
    const events: string[] = [];
    entity.on(VirtualButtonPressEvent, (e) =>
      events.push(`press:${e.id}:${e.action}`),
    );
    entity.on(VirtualButtonReleaseEvent, (e) => events.push(`release:${e.id}`));
    entity.on(VirtualStickEngageEvent, (e) => events.push(`engage:${e.id}`));
    entity.on(VirtualStickReleaseEvent, (e) =>
      events.push(`disengage:${e.id}`),
    );

    const { center } = controls.button("a")!.layout;
    touchDown(input, 7, center.x, center.y);
    touchUp(input, 7, center.x, center.y);
    touchDown(input, 8, 150, 400);
    touchUp(input, 8, 150, 400);

    expect(events).toEqual([
      "press:a:jump",
      "release:a",
      "engage:left",
      "disengage:left",
    ]);
  });

  it("destroying the host entity releases holds and stops listening", () => {
    const { entity, scene, input, controls } = setup();
    const { center } = controls.button("a")!.layout;
    touchDown(input, 7, center.x, center.y);
    expect(input.isPressed("jump")).toBe(true);

    entity.destroy();
    scene._flushDestroyQueue(); // entity destruction is end-of-frame deferred
    expect(input.isPressed("jump")).toBe(false);

    // Listeners are gone: a fresh touch on the old button spot is inert.
    touchDown(input, 9, center.x, center.y);
    expect(input.isPointerConsumed(9)).toBe(false);
  });

  it("update drives the presenter views", () => {
    const view = { update: vi.fn(), setVisible: vi.fn(), dispose: vi.fn() };
    const presenter = {
      mount: vi.fn(),
      createStickView: vi.fn(() => view),
      createButtonView: vi.fn(() => view),
      dispose: vi.fn(),
    };
    const { entity, scene, controls } = setup({ presenter });
    expect(presenter.mount).toHaveBeenCalledOnce();
    expect(presenter.createStickView).toHaveBeenCalledOnce();
    expect(presenter.createButtonView).toHaveBeenCalledOnce();

    controls.update(1 / 60);
    expect(view.update).toHaveBeenCalledTimes(2);

    entity.destroy();
    scene._flushDestroyQueue(); // entity destruction is end-of-frame deferred
    expect(view.dispose).toHaveBeenCalledTimes(2);
    expect(presenter.dispose).toHaveBeenCalledOnce();
  });

  it("exposes button visibility and enabled state to custom presenters", () => {
    const seen: Array<{ visible: boolean; enabled: boolean }> = [];
    const view = { update: vi.fn(), setVisible: vi.fn(), dispose: vi.fn() };
    const presenter = {
      mount: vi.fn(),
      createStickView: vi.fn(() => view),
      createButtonView: vi.fn((button) => ({
        update: () => {
          seen.push({ visible: button.visible, enabled: button.enabled });
        },
        setVisible: vi.fn(),
        dispose: vi.fn(),
      })),
      dispose: vi.fn(),
    };
    const { controls } = setup({ presenter });

    controls.update(1 / 60);
    controls.setButtonVisible("a", false);
    controls.setButtonEnabled("a", false);
    controls.update(1 / 60);

    expect(seen).toEqual([
      { visible: true, enabled: true },
      { visible: false, enabled: false },
    ]);
  });
});

describe("held touches and extra space", () => {
  it("can resume a stick with the same unclaimed finger only", () => {
    const { input, controls } = setup({ visible: false });
    touchDown(input, 7, 150, 400);
    const finger = input.getPointer(7);
    assert(finger);
    expect(controls.adoptStickTouch(7, finger.generation)).toBe(false);
    controls.setVisible(true);
    expect(controls.adoptStickTouch(7, finger.generation + 1)).toBe(false);
    expect(controls.adoptStickTouch(7, finger.generation)).toBe(true);
    expect(input.isPointerConsumed(7)).toBe(true);
    expect(controls.stick()?.active).toBe(true);
    expect(controls.adoptStickTouch(7, finger.generation)).toBe(false);
    touchUp(input, 7, 150, 400);
    expect(controls.stick()?.active).toBe(false);
  });
  it("leaves UI gestures alone and never presses an action button", () => {
    const { input, controls } = setup({ visible: false });
    touchDown(input, 9, 150, 400);
    input.consumePointer(9);
    const a = controls.button("a");
    assert(a);
    const { x, y } = a.layout.center;
    touchDown(input, 10, x, y);
    controls.setVisible(true);
    for (const p of input.getPointers())
      expect(controls.adoptStickTouch(p.id, p.generation)).toBe(false);
    expect(input.isPressed("jump")).toBe(false);
    expect(controls.stick()?.active).toBe(false);
  });
  it("uses the adapter's full canvas before falling back to corner conversion", () => {
    const parts = createMockEntity("controls-host");
    parts.context.register(InputManagerKey, new InputManager());
    const rect = { x: -0.5, y: 0, width: 801, height: 600 };
    parts.context.register(RendererAdapterKey, {
      canvas: { clientWidth: 800, clientHeight: 600 } as HTMLCanvasElement,
      visibleVirtualRect: VIEWPORT,
      visibleCanvasRect: rect,
      canvasToVirtual: () => {
        throw new Error("unexpected conversion");
      },
    });
    const controls = parts.entity.add(
      new VirtualControls({
        visible: true,
        stick: {},
        viewport: "visible-canvas",
        presenter: null,
      }),
    );
    expect(controls.model.viewport).toEqual(rect);
    rect.width = 803;
    expect(controls.model.viewport.width).toBe(801);
    controls.update(0);
    expect(controls.model.viewport.width).toBe(803);
  });
  it("follows the unclamped canvas corners after resize on request", () => {
    const parts = createMockEntity("controls-host");
    const canvas = { clientWidth: 1000, clientHeight: 600 };
    parts.context.register(InputManagerKey, new InputManager());
    parts.context.register(RendererAdapterKey, {
      canvas: canvas as HTMLCanvasElement,
      visibleVirtualRect: VIEWPORT,
      canvasToVirtual: (x, y) => ({ x: x - 100, y }),
    });
    const controls = parts.entity.add(
      new VirtualControls({
        visible: true,
        stick: {},
        viewport: "visible-canvas",
        presenter: null,
      }),
    );
    expect(controls.model.viewport).toEqual({
      x: -100,
      y: 0,
      width: 1000,
      height: 600,
    });
    canvas.clientWidth = 1100;
    controls.update(0);
    expect(controls.model.viewport.width).toBe(1100);
  });
});
