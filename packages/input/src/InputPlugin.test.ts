import { describe, it, expect, afterEach, vi } from "vitest";
import {
  EngineContext,
  EventBus,
  Host,
  HostKey,
  RendererAdapterKey,
  SceneHookRegistry,
  SceneHookRegistryKey,
  SceneTimeKey,
  ServiceKey,
  Vec2,
  SystemScheduler,
  createMockScene,
} from "@yagejs/core";
import type { HostLifecycleReport } from "@yagejs/core";

// Local mock key — simulates a foreign (non-@yagejs/renderer) renderer
// registered under its own ServiceKey. Its distinct string id keeps it
// separate from the canonical renderer service.
const CustomRendererKey = new ServiceKey<{ canvas: HTMLCanvasElement }>(
  "customRenderer",
);
import { DebugRegistryKey } from "@yagejs/debug/api";
import { InputPlugin } from "./InputPlugin.js";
import { InputManagerKey } from "./types.js";
import type { WheelInfo } from "./types.js";
import { InputManager } from "./InputManager.js";

/**
 * Every engine registers a `Host`, and the plugin follows it for the states
 * that end a hold. The host here is connected, so it reads this document and
 * its window the way it does in a browser.
 */
let host: Host | undefined;

function createContext(options?: {
  withRenderer?: boolean;
  underKey?: ServiceKey<{ canvas: HTMLCanvasElement }>;
  canvas?: HTMLCanvasElement;
  connectHost?: boolean;
}): EngineContext {
  const context = new EngineContext();
  context.register(SceneHookRegistryKey, new SceneHookRegistry());
  host = new Host();
  context.register(HostKey, host);
  if (options?.connectHost !== false) {
    host._connect({ events: new EventBus(), syncScenes: () => {} });
  }

  if (options?.withRenderer) {
    const canvas = options.canvas ?? document.createElement("canvas");
    const key = options.underKey ?? RendererAdapterKey;
    context.register(key, { canvas });
  }
  return context;
}

/** Attach an adapter to the context's host and report a change through it. */
function reportHost(state: HostLifecycleReport): void {
  const current = host;
  if (!current) throw new Error("no host in the context");
  let push: ((report: HostLifecycleReport) => void) | undefined;
  current.attach({
    info: { runtime: "test", os: "unknown" },
    watchLifecycle: (report) => {
      push = report;
      return () => {
        push = undefined;
      };
    },
  });
  push?.(state);
}

function mouse(
  type: string,
  button: number,
  buttons: number,
  clientX = 0,
): PointerEvent {
  return new PointerEvent(type, {
    pointerType: "mouse",
    pointerId: 1,
    button,
    buttons,
    clientX,
  });
}

describe("InputPlugin", () => {
  let plugin: InputPlugin;
  let context: EngineContext;

  afterEach(() => {
    plugin?.onDestroy();
    host?._dispose();
    host = undefined;
  });

  it("registers InputManagerKey service on install", () => {
    context = createContext();
    plugin = new InputPlugin();
    plugin.install(context);

    const manager = context.resolve(InputManagerKey);
    expect(manager).toBeInstanceOf(InputManager);
  });

  it("accepts an action map declared `as const`", () => {
    const actions = { jump: ["Space", "KeyW"], fire: ["KeyJ"] } as const;
    context = createContext();
    plugin = new InputPlugin({ actions });
    plugin.install(context);

    const manager = context.resolve(InputManagerKey);
    expect(manager.getBindings("jump")).toEqual(["Space", "KeyW"]);
    expect(manager.getBindings("fire")).toEqual(["KeyJ"]);
    // The manager copies each key list, so a rebind leaves the caller's
    // literal untouched.
    manager.rebind("fire", "KeyK", { slot: 0 });
    expect(manager.getBindings("fire")).toEqual(["KeyK"]);
    expect(actions.fire).toEqual(["KeyJ"]);
  });

  it("attaches keyboard listeners", () => {
    context = createContext();
    plugin = new InputPlugin({
      actions: { jump: ["Space"] },
    });
    plugin.install(context);

    const manager = context.resolve(InputManagerKey);

    window.dispatchEvent(new KeyboardEvent("keydown", { code: "Space" }));
    manager._drainInputQueue();
    expect(manager.isPressed("jump")).toBe(true);

    window.dispatchEvent(new KeyboardEvent("keyup", { code: "Space" }));
    manager._drainInputQueue();
    expect(manager.isPressed("jump")).toBe(false);
  });

  it("ignores repeated keydown events", () => {
    context = createContext();
    plugin = new InputPlugin({
      actions: { jump: ["Space"] },
    });
    plugin.install(context);
    const manager = context.resolve(InputManagerKey);

    window.dispatchEvent(new KeyboardEvent("keydown", { code: "Space" }));
    manager._drainInputQueue();
    expect(manager.isJustPressed("jump")).toBe(true);

    manager._clearFrameState();
    // Repeated keydown (repeat=true) should be ignored
    window.dispatchEvent(
      new KeyboardEvent("keydown", { code: "Space", repeat: true }),
    );
    manager._drainInputQueue();
    expect(manager.isJustPressed("jump")).toBe(false);
  });

  /** Installs the plugin with `forward` on KeyW and `back` on Escape. */
  function installKeys(): InputManager {
    context = createContext();
    plugin = new InputPlugin({
      actions: { forward: ["KeyW"], back: ["Escape"] },
    });
    plugin.install(context);
    return context.resolve(InputManagerKey);
  }

  /** Sends a bubbling key event at `target`, then drains the queue. */
  function sendKey(
    manager: InputManager,
    target: EventTarget,
    type: "keydown" | "keyup",
    code: string,
  ): void {
    target.dispatchEvent(new KeyboardEvent(type, { code, bubbles: true }));
    manager._drainInputQueue();
  }

  function makeElement(tag: string, type?: string): HTMLElement {
    const element = document.createElement(tag);
    if (type !== undefined) (element as HTMLInputElement).type = type;
    if (tag === "div") element.contentEditable = "true";
    return element;
  }

  it.each([
    ["a text input", "input", undefined, false],
    ["a textarea", "textarea", undefined, false],
    ["a contenteditable element", "div", undefined, false],
    ["a checkbox", "input", "checkbox", true],
  ])("a key sent to %s raises the action: %s", (_name, tag, type, raised) => {
    const manager = installKeys();
    const element = makeElement(tag, type);
    document.body.append(element);
    try {
      element.focus();
      sendKey(manager, element, "keydown", "KeyW");
      expect(manager.isPressed("forward")).toBe(raised);
      expect(manager.isJustPressed("forward")).toBe(raised);
      sendKey(manager, element, "keyup", "KeyW");
    } finally {
      element.remove();
    }
  });

  it("raises no action for the key a text field left the page over", () => {
    const manager = installKeys();
    const field = document.createElement("input");
    document.body.append(field);
    // A text widget ends an edit by blurring and removing its field, so
    // nothing is focused by the time the press reaches `window`.
    field.addEventListener("keydown", () => {
      field.blur();
      field.remove();
    });

    field.focus();
    sendKey(manager, field, "keydown", "Escape");
    expect(manager.isPressed("back")).toBe(false);
    expect(manager.isJustPressed("back")).toBe(false);
  });

  it("releases a key that was held when a text field took focus", () => {
    const manager = installKeys();
    sendKey(manager, window, "keydown", "KeyW");
    expect(manager.isPressed("forward")).toBe(true);

    const field = document.createElement("input");
    document.body.append(field);
    try {
      field.focus();
      manager._clearFrameState();
      sendKey(manager, field, "keyup", "KeyW");
      expect(manager.isPressed("forward")).toBe(false);
      expect(manager.isJustReleased("forward")).toBe(true);
    } finally {
      field.remove();
    }
  });

  it("auto-resolves RendererAdapterKey and attaches pointer listeners to its canvas", () => {
    const canvas = document.createElement("canvas");
    context = createContext({ withRenderer: true, canvas });
    plugin = new InputPlugin();
    plugin.install(context);

    const manager = context.resolve(InputManagerKey);

    // pointermove listens on window (so releases outside target are captured)
    window.dispatchEvent(
      new PointerEvent("pointermove", { clientX: 42, clientY: 84 }),
    );
    const pos = manager.getPointerScreenPosition();
    expect(pos.x).toBe(42);
    expect(pos.y).toBe(84);
  });

  it("accepts a custom rendererKey override", () => {
    const canvas = document.createElement("canvas");
    context = createContext({
      withRenderer: true,
      canvas,
      underKey: CustomRendererKey,
    });
    plugin = new InputPlugin({ rendererKey: CustomRendererKey });
    plugin.install(context);

    const manager = context.resolve(InputManagerKey);

    window.dispatchEvent(
      new PointerEvent("pointermove", { clientX: 42, clientY: 84 }),
    );
    const pos = manager.getPointerScreenPosition();
    expect(pos.x).toBe(42);
    expect(pos.y).toBe(84);
  });

  it("routes pointer coords through adapter.canvasToVirtual when present", () => {
    const canvas = document.createElement("canvas");
    // JSDOM getBoundingClientRect returns zeros by default, so clientX/Y
    // pass through as canvas-relative CSS pixels unchanged. The adapter's
    // canvasToVirtual doubles them to prove the branch ran.
    const context = new EngineContext();
    context.register(SceneHookRegistryKey, new SceneHookRegistry());
    context.register(HostKey, new Host());
    context.register(RendererAdapterKey, {
      canvas,
      canvasToVirtual: (x, y) => ({ x: x * 2, y: y * 2 }),
    });
    plugin = new InputPlugin();
    plugin.install(context);

    const manager = context.resolve(InputManagerKey);
    window.dispatchEvent(
      new PointerEvent("pointermove", { clientX: 10, clientY: 20 }),
    );
    const pos = manager.getPointerScreenPosition();
    expect(pos.x).toBe(20);
    expect(pos.y).toBe(40);
  });

  it("attaches pointer listeners to document when no renderer", () => {
    context = createContext();
    plugin = new InputPlugin();
    plugin.install(context);

    const manager = context.resolve(InputManagerKey);

    window.dispatchEvent(
      new PointerEvent("pointermove", { clientX: 10, clientY: 20 }),
    );
    const pos = manager.getPointerScreenPosition();
    expect(pos.x).toBe(10);
    expect(pos.y).toBe(20);
  });

  it("tracks pointer down/up via pointer events", () => {
    context = createContext();
    plugin = new InputPlugin({
      actions: { fire: ["MouseLeft"] },
    });
    plugin.install(context);

    const manager = context.resolve(InputManagerKey);

    // pointerdown on target (document when no renderer)
    document.dispatchEvent(new PointerEvent("pointerdown", { button: 0 }));
    manager._drainInputQueue();
    expect(manager.isPointerDown()).toBe(true);
    expect(manager.isPressed("fire")).toBe(true);

    // pointerup on window (so releases outside target are captured)
    window.dispatchEvent(new PointerEvent("pointerup", { button: 0 }));
    manager._drainInputQueue();
    expect(manager.isPointerDown()).toBe(false);
    expect(manager.isPressed("fire")).toBe(false);
  });

  it.each([
    [0, 1, 2, 2],
    [2, 2, 0, 1],
    [1, 4, 2, 2],
  ] as const)(
    "tracks button %i when another button is released last",
    (first, firstMask, second, secondMask) => {
      context = createContext();
      const codes = ["MouseLeft", "MouseMiddle", "MouseRight"] as const;
      plugin = new InputPlugin({
        actions: { first: [codes[first]], second: [codes[second]] },
      });
      plugin.install(context);
      const input = context.resolve(InputManagerKey);
      const edges: string[] = [];
      input.onPointerDown((p) => edges.push(`down ${p.button}`));
      input.onPointerUp((p) => edges.push(`up ${p.button}`));

      document.dispatchEvent(mouse("pointerdown", first, firstMask));
      input._drainInputQueue();
      const generation = input.getPointer(1)?.generation;
      input._clearFrameState();

      // Browsers report the intervening button edges as pointermove.
      window.dispatchEvent(
        mouse("pointermove", second, firstMask | secondMask),
      );
      expect(input.isPressed("second")).toBe(false);
      input._drainInputQueue();
      expect(input.isPressed("first")).toBe(true);
      expect(input.isPressed("second")).toBe(true);
      expect(input.getPointerPresses()).toMatchObject([
        { button: second, generation },
      ]);
      input._clearFrameState();

      window.dispatchEvent(mouse("pointermove", first, secondMask));
      input._drainInputQueue();
      expect(input.isPressed("first")).toBe(false);
      expect(input.isJustReleasedByPlayer("first")).toBe(true);
      expect(input.isPressed("second")).toBe(true);
      input._clearFrameState();

      window.dispatchEvent(mouse("pointerup", second, 0));
      input._drainInputQueue();
      expect(input.isPointerDown()).toBe(false);
      expect(input.isPressed("second")).toBe(false);
      expect(edges).toEqual([
        `down ${first}`,
        `down ${second}`,
        `up ${first}`,
        `up ${second}`,
      ]);
    },
  );

  it("excludes chords consumed by UI and mouse presses that started off target", () => {
    context = createContext({ withRenderer: true });
    plugin = new InputPlugin({
      actions: { left: ["MouseLeft"], right: ["MouseRight"] },
    });
    plugin.install(context);
    const input = context.resolve(InputManagerKey);
    window.dispatchEvent(mouse("pointermove", 2, 3));
    input._drainInputQueue();
    expect(input.isPointerDown()).toBe(false);
    expect(input.getPointerPresses({ consumed: "include" })).toHaveLength(0);

    const canvas = context.resolve(RendererAdapterKey).canvas;
    canvas.dispatchEvent(mouse("pointerdown", 0, 1));
    input.consumePointer(1);
    window.dispatchEvent(mouse("pointermove", 2, 3));
    window.dispatchEvent(mouse("pointermove", 0, 2));
    window.dispatchEvent(mouse("pointerup", 2, 0));
    input._drainInputQueue();

    expect(
      input.getPointerPresses({ consumed: "only" }).map((p) => p.button),
    ).toEqual([0, 2]);
    expect(input.isJustPressed("left")).toBe(false);
    expect(input.isJustPressed("right")).toBe(false);
    expect(input.isPointerDown()).toBe(false);
  });

  it("orders moves after pending edges without overwriting the original press position", () => {
    context = createContext();
    plugin = new InputPlugin();
    plugin.install(context);
    const input = context.resolve(InputManagerKey);
    const events: string[] = [];
    input.onPointerDown((p) => events.push(`down ${p.screenPos.x}`));
    input.onPointerMove((p) =>
      events.push(`move ${p.screenPos.x} ${String(p.isDown)}`),
    );
    input.onPointerUp((p) => events.push(`up ${p.screenPos.x}`));

    document.dispatchEvent(mouse("pointerdown", 0, 1, 20));
    window.dispatchEvent(mouse("pointermove", -1, 1, 120));
    expect(events).toEqual([]);
    input._drainInputQueue();
    expect(events).toEqual(["down 20", "move 120 true"]);
    expect(input.getPointerScreenPosition().x).toBe(120);
    expect(input.getPointerPresses()[0]?.screenPos.x).toBe(20);

    window.dispatchEvent(mouse("pointerup", 0, 0, 130));
    window.dispatchEvent(mouse("pointermove", -1, 0, 140));
    input._drainInputQueue();
    expect(events.slice(2)).toEqual(["up 130", "move 140 false"]);
    expect(input.getPointerScreenPosition().x).toBe(140);
  });

  it("applies a move to the press installed by an earlier queued synthetic event", () => {
    context = createContext();
    plugin = new InputPlugin();
    plugin.install(context);
    const input = context.resolve(InputManagerKey);

    input._markFramePolled();
    input.firePointerDown();
    input._clearFrameState();
    window.dispatchEvent(mouse("pointermove", -1, 0, 100));
    input._drainInputQueue();

    expect(input.getPointer(1)?.generation).toBe(
      input.getPointerPresses()[0]?.generation,
    );
    expect(input.isPointerDown()).toBe(true);
    expect(input.getPointerScreenPosition().x).toBe(100);
  });

  it("same-tick DOM pointerdown+pointerup both fire MouseLeft edges on next drain", () => {
    // Regression: Playwright's `mouse.down(); mouse.up()` and any synthetic
    // dispatch from script fire both events in the same task tick before the
    // next rAF. The drain must replay both buffered transitions, not infer
    // the aggregate from live pointer state — otherwise the press/release
    // edges silently disappear.
    context = createContext();
    plugin = new InputPlugin({ actions: { fire: ["MouseLeft"] } });
    plugin.install(context);
    const manager = context.resolve(InputManagerKey);

    document.dispatchEvent(new PointerEvent("pointerdown", { button: 0 }));
    window.dispatchEvent(new PointerEvent("pointerup", { button: 0 }));
    // Pre-drain: nothing applied yet
    expect(manager.isJustPressed("fire")).toBe(false);

    manager._drainInputQueue();

    expect(manager.isJustPressed("fire")).toBe(true);
    expect(manager.isJustReleased("fire")).toBe(true);
    expect(manager.isPressed("fire")).toBe(false);
  });

  it("same-tick DOM keydown+keyup both fire action edges on next drain", () => {
    // A scripted driver sending a press as one down+up pair (Playwright's
    // `page.keyboard.press`) fires both events before the next rAF. The drain
    // replays both, so the frame that drains them sees both edges.
    context = createContext();
    plugin = new InputPlugin({ actions: { jump: ["Space"] } });
    plugin.install(context);
    const manager = context.resolve(InputManagerKey);

    window.dispatchEvent(new KeyboardEvent("keydown", { code: "Space" }));
    window.dispatchEvent(new KeyboardEvent("keyup", { code: "Space" }));
    // Pre-drain: nothing applied yet
    expect(manager.isJustPressed("jump")).toBe(false);

    manager._drainInputQueue();

    expect(manager.isJustPressed("jump")).toBe(true);
    expect(manager.isJustReleased("jump")).toBe(true);
    expect(manager.isPressed("jump")).toBe(false);
  });

  it("cleans up listeners on destroy", () => {
    context = createContext();
    plugin = new InputPlugin({
      actions: { jump: ["Space"] },
    });
    plugin.install(context);
    const manager = context.resolve(InputManagerKey);

    plugin.onDestroy();

    window.dispatchEvent(new KeyboardEvent("keydown", { code: "Space" }));
    expect(manager.isPressed("jump")).toBe(false);
  });

  it("registers SceneTime on enter and unregisters it on exit", async () => {
    const { scene, context } = createMockScene();
    const hooks = new SceneHookRegistry();
    context.register(SceneHookRegistryKey, hooks);
    plugin = new InputPlugin({ actions: { jump: ["Space"] } });
    plugin.install(context);
    const manager = context.resolve(InputManagerKey);
    const clock = scene.tryResolveScoped(SceneTimeKey);
    if (!clock)
      throw new Error("Expected createMockScene() to register SceneTime");

    expect(() => manager.consumeBufferedPress("jump", 0.12, { clock })).toThrow(
      /clock/,
    );

    await hooks.runBeforeEnter(scene);
    manager.fireAction("jump");
    expect(manager.consumeBufferedPress("jump", 0.12, { clock })).toBe(true);

    hooks.runAfterExit(scene);
    expect(() => manager.consumeBufferedPress("jump", 0.12, { clock })).toThrow(
      /clock/,
    );
  });

  it("applies preventDefaultKeys config", () => {
    context = createContext();
    plugin = new InputPlugin({
      preventDefaultKeys: ["Space"],
    });
    plugin.install(context);

    const event = new KeyboardEvent("keydown", {
      code: "Space",
      cancelable: true,
    });
    const spy = vi.spyOn(event, "preventDefault");
    window.dispatchEvent(event);
    expect(spy).toHaveBeenCalled();
  });

  it("does not preventDefault for non-configured keys", () => {
    context = createContext();
    plugin = new InputPlugin({
      preventDefaultKeys: ["Space"],
    });
    plugin.install(context);

    const event = new KeyboardEvent("keydown", {
      code: "KeyA",
      cancelable: true,
    });
    const spy = vi.spyOn(event, "preventDefault");
    window.dispatchEvent(event);
    expect(spy).not.toHaveBeenCalled();
  });

  it("registers both poll and clear systems", () => {
    context = createContext();
    plugin = new InputPlugin();
    plugin.install(context);

    const scheduler = new SystemScheduler();
    plugin.registerSystems(scheduler);

    const allSystems = scheduler.getAllSystems();
    expect(allSystems).toHaveLength(2);

    const phases = allSystems.map((s) => s.phase);
    expect(phases).toContain("earlyUpdate");
    expect(phases).toContain("endOfFrame");
  });

  it("works without renderer plugin (keyboard-only)", () => {
    context = createContext();
    plugin = new InputPlugin({
      actions: { jump: ["Space"] },
    });

    // Should not throw
    expect(() => plugin.install(context)).not.toThrow();

    const manager = context.resolve(InputManagerKey);
    window.dispatchEvent(new KeyboardEvent("keydown", { code: "Space" }));
    manager._drainInputQueue();
    expect(manager.isPressed("jump")).toBe(true);
  });

  it("setCamera enables pointer world-coordinate conversion", () => {
    context = createContext();
    plugin = new InputPlugin();
    plugin.install(context);

    const manager = context.resolve(InputManagerKey);
    manager.setCamera({
      screenToWorld: (sx: number, sy: number) => new Vec2(sx * 2, sy * 2),
    });
    manager.firePointerMove(50, 100);

    const worldPos = manager.getPointerPosition();
    expect(worldPos.x).toBe(100);
    expect(worldPos.y).toBe(200);
  });

  it("clearCamera reverts to screen coordinates", () => {
    context = createContext();
    plugin = new InputPlugin();
    plugin.install(context);

    const manager = context.resolve(InputManagerKey);
    manager.setCamera({
      screenToWorld: (sx: number, sy: number) => new Vec2(sx * 2, sy * 2),
    });
    manager.clearCamera();
    manager.firePointerMove(50, 100);

    const pos = manager.getPointerPosition();
    expect(pos.x).toBe(50);
    expect(pos.y).toBe(100);
  });

  it("uses custom target element for pointer events", () => {
    const customTarget = document.createElement("div");
    context = createContext();
    plugin = new InputPlugin({ target: customTarget });
    plugin.install(context);

    const manager = context.resolve(InputManagerKey);

    // pointermove is on window
    window.dispatchEvent(
      new PointerEvent("pointermove", { clientX: 33, clientY: 44 }),
    );
    const pos = manager.getPointerScreenPosition();
    expect(pos.x).toBe(33);
    expect(pos.y).toBe(44);
  });

  it("passes groups config to InputManager", () => {
    context = createContext();
    plugin = new InputPlugin({
      actions: { jump: ["Space"], fire: ["MouseLeft"] },
      groups: { movement: ["jump"], combat: ["fire"] },
    });
    plugin.install(context);

    const manager = context.resolve(InputManagerKey);
    expect(manager.getGroups()).toEqual(["movement", "combat"]);
    expect(manager.getGroupActions("movement")).toEqual(["jump"]);
  });

  it("accepts an as-const groups table and preventDefaultKeys list", () => {
    context = createContext();
    const config = {
      actions: { jump: ["Space"], fire: ["MouseLeft"] },
      groups: { movement: ["jump"], combat: ["fire"] },
      preventDefaultKeys: ["Space"],
    } as const;
    plugin = new InputPlugin(config);
    plugin.install(context);

    const manager = context.resolve(InputManagerKey);
    expect(manager.getGroupActions("combat")).toEqual(["fire"]);
  });

  it("works without groups config", () => {
    context = createContext();
    plugin = new InputPlugin({ actions: { jump: ["Space"] } });
    plugin.install(context);

    const manager = context.resolve(InputManagerKey);
    expect(manager.getGroups()).toEqual([]);
  });

  it("handles pointercancel events", () => {
    context = createContext();
    plugin = new InputPlugin({
      actions: { fire: ["MouseLeft"] },
    });
    plugin.install(context);
    const manager = context.resolve(InputManagerKey);

    document.dispatchEvent(new PointerEvent("pointerdown", { button: 0 }));
    manager._drainInputQueue();
    expect(manager.isPointerDown()).toBe(true);

    window.dispatchEvent(new PointerEvent("pointercancel"));
    manager._drainInputQueue();
    expect(manager.isPointerDown()).toBe(false);
  });

  it("maps mouse middle and right buttons", () => {
    context = createContext();
    plugin = new InputPlugin({
      actions: {
        middleClick: ["MouseMiddle"],
        rightClick: ["MouseRight"],
      },
    });
    plugin.install(context);
    const manager = context.resolve(InputManagerKey);

    document.dispatchEvent(new PointerEvent("pointerdown", { button: 1 }));
    manager._drainInputQueue();
    expect(manager.isPressed("middleClick")).toBe(true);
    window.dispatchEvent(new PointerEvent("pointerup", { button: 1 }));
    manager._drainInputQueue();

    document.dispatchEvent(new PointerEvent("pointerdown", { button: 2 }));
    manager._drainInputQueue();
    expect(manager.isPressed("rightClick")).toBe(true);
    window.dispatchEvent(new PointerEvent("pointerup", { button: 2 }));
    manager._drainInputQueue();
  });

  it("passes a wheel event's deltaMode and timeStamp to onWheel listeners", () => {
    context = createContext();
    plugin = new InputPlugin({ wheelInvertY: true });
    plugin.install(context);
    const manager = context.resolve(InputManagerKey);
    const seen: Array<[number, number, WheelInfo]> = [];
    manager.onWheel((dx, dy, info) => seen.push([dx, dy, info]));

    const events = [0, 1, 2].map(
      (deltaMode) => new WheelEvent("wheel", { deltaY: 3, deltaMode }),
    );
    for (const event of events) document.dispatchEvent(event);
    manager._drainInputQueue();

    expect(seen.map(([, , info]) => info.deltaMode)).toEqual([0, 1, 2]);
    expect(seen.map(([, , info]) => info.timeStamp)).toEqual(
      events.map((event) => event.timeStamp),
    );
    expect(seen[0]?.slice(0, 2)).toEqual([0, -3]);
  });

  it("calls preventDefault on keyup for configured keys", () => {
    context = createContext();
    plugin = new InputPlugin({
      preventDefaultKeys: ["Space"],
    });
    plugin.install(context);

    const event = new KeyboardEvent("keyup", {
      code: "Space",
      cancelable: true,
    });
    const spy = vi.spyOn(event, "preventDefault");
    window.dispatchEvent(event);
    expect(spy).toHaveBeenCalled();
  });

  it("ignores unmapped mouse buttons on pointerdown and pointerup", () => {
    context = createContext();
    plugin = new InputPlugin({ actions: { fire: ["MouseLeft"] } });
    plugin.install(context);
    const manager = context.resolve(InputManagerKey);

    // Buttons 3+ (back / forward / etc.) don't fire Mouse* action codes and
    // don't count toward `isPointerDown` — only buttons 0/1/2 do. The pointer
    // record itself is still tracked.
    document.dispatchEvent(new PointerEvent("pointerdown", { button: 3 }));
    expect(manager.isPointerDown()).toBe(false);
    // `fire` is bound to `MouseLeft`; if button 3 ever started firing the
    // primary mouse code by mistake, this would catch it.
    expect(manager.isPressed("fire")).toBe(false);

    window.dispatchEvent(new PointerEvent("pointerup", { button: 3 }));
    expect(manager.isPointerDown()).toBe(false);
  });

  it("forwards pointerType from PointerEvent to PointerInfo", () => {
    context = createContext();
    plugin = new InputPlugin();
    plugin.install(context);
    const manager = context.resolve(InputManagerKey);

    document.dispatchEvent(
      new PointerEvent("pointerdown", {
        button: 0,
        pointerId: 42,
        pointerType: "touch",
        isPrimary: true,
      }),
    );
    manager._drainInputQueue();

    const pointer = manager.getPointer(42);
    expect(pointer?.type).toBe("touch");
    expect(pointer?.isPrimary).toBe(true);
  });

  it("pointercancel removes the pointer and releases aggregate buttons", () => {
    context = createContext();
    plugin = new InputPlugin({ actions: { fire: ["MouseLeft"] } });
    plugin.install(context);
    const manager = context.resolve(InputManagerKey);

    document.dispatchEvent(
      new PointerEvent("pointerdown", {
        button: 0,
        pointerId: 7,
        pointerType: "touch",
        isPrimary: true,
      }),
    );
    manager._drainInputQueue();
    expect(manager.isPressed("fire")).toBe(true);

    window.dispatchEvent(new PointerEvent("pointercancel", { pointerId: 7 }));
    manager._drainInputQueue();
    expect(manager.getPointer(7)).toBeUndefined();
    expect(manager.isPressed("fire")).toBe(false);
  });

  it("tracks two simultaneous touch pointers independently", () => {
    context = createContext();
    plugin = new InputPlugin();
    plugin.install(context);
    const manager = context.resolve(InputManagerKey);

    document.dispatchEvent(
      new PointerEvent("pointerdown", {
        button: 0,
        pointerId: 100,
        pointerType: "touch",
        isPrimary: true,
        clientX: 10,
        clientY: 20,
      }),
    );
    document.dispatchEvent(
      new PointerEvent("pointerdown", {
        button: 0,
        pointerId: 101,
        pointerType: "touch",
        isPrimary: false,
        clientX: 200,
        clientY: 300,
      }),
    );
    manager._drainInputQueue();

    const all = manager.getPointers();
    expect(all.length).toBe(2);
    const primary = all.find((p) => p.isPrimary);
    expect(primary?.id).toBe(100);
    expect(primary?.screenPos.x).toBe(10);
  });

  it("falls back to 'mouse' when PointerEvent.pointerType is empty", () => {
    context = createContext();
    plugin = new InputPlugin();
    plugin.install(context);
    const manager = context.resolve(InputManagerKey);

    document.dispatchEvent(
      new PointerEvent("pointerdown", {
        button: 0,
        pointerId: 50,
        pointerType: "",
        isPrimary: true,
      }),
    );
    manager._drainInputQueue();

    expect(manager.getPointer(50)?.type).toBe("mouse");
  });

  it("onStart registers debug contributor when debug registry is available", () => {
    context = createContext();
    const mockRegister = vi.fn();
    context.register(DebugRegistryKey, {
      register: mockRegister,
      isEnabled: () => true,
      isFlagEnabled: () => true,
      setFlag: vi.fn(),
      toggle: vi.fn(),
      drawVector: () => () => {},
    });
    plugin = new InputPlugin({ actions: { jump: ["Space"] } });
    plugin.install(context);
    plugin.onStart();

    expect(mockRegister).toHaveBeenCalledTimes(1);
    const firstCall = mockRegister.mock.calls[0];
    expect(firstCall).toBeDefined();
    expect(firstCall?.[0]).toHaveProperty("name", "input");
  });

  it("onStart does not crash when debug registry is not available", () => {
    context = createContext();
    plugin = new InputPlugin();
    plugin.install(context);

    expect(() => plugin.onStart()).not.toThrow();
  });

  it("forwards gamepadconnected events to the manager", () => {
    context = createContext();
    plugin = new InputPlugin();
    plugin.install(context);
    const manager = context.resolve(InputManagerKey);

    const seen: number[] = [];
    manager.onGamepadConnected((info) => seen.push(info.index));

    const event = new Event("gamepadconnected") as Event & { gamepad: Gamepad };
    (event as { gamepad: Gamepad }).gamepad = {
      index: 0,
      id: "test-pad",
    } as Gamepad;
    window.dispatchEvent(event);
    expect(seen).toEqual([0]);
  });

  it("forwards gamepaddisconnected events to the manager", () => {
    context = createContext();
    plugin = new InputPlugin();
    plugin.install(context);
    const manager = context.resolve(InputManagerKey);

    // Connect first so the disconnect actually does something — the
    // disconnect handler is now idempotent for unknown pads.
    manager._onGamepadConnected({ index: 1, id: "test-pad" });

    const seen: number[] = [];
    manager.onGamepadDisconnected((info) => seen.push(info.index));

    const event = new Event("gamepaddisconnected") as Event & {
      gamepad: Gamepad;
    };
    (event as { gamepad: Gamepad }).gamepad = {
      index: 1,
      id: "test-pad",
    } as Gamepad;
    window.dispatchEvent(event);
    expect(seen).toEqual([1]);
  });

  it("releases held gamepad codes when tab visibility goes hidden", () => {
    context = createContext();
    plugin = new InputPlugin({ actions: { jump: ["GamepadA"] } });
    plugin.install(context);
    const manager = context.resolve(InputManagerKey);

    manager.fireGamepadButton("GamepadA", true);
    expect(manager.isPressed("jump")).toBe(true);

    // Save the original descriptor so the override doesn't bleed into other
    // specs that share the document object.
    const originalDescriptor = Object.getOwnPropertyDescriptor(
      Document.prototype,
      "visibilityState",
    );
    try {
      Object.defineProperty(document, "visibilityState", {
        configurable: true,
        get: () => "hidden",
      });
      document.dispatchEvent(new Event("visibilitychange"));
      expect(manager.isPressed("jump")).toBe(false);
    } finally {
      // Remove our override; jsdom's prototype getter takes over again.
      delete (document as unknown as { visibilityState?: unknown })
        .visibilityState;
      if (originalDescriptor) {
        Object.defineProperty(
          Document.prototype,
          "visibilityState",
          originalDescriptor,
        );
      }
    }
  });

  it("clears held pointer state when tab visibility goes hidden", () => {
    context = createContext();
    plugin = new InputPlugin({ actions: { fire: ["MouseLeft"] } });
    plugin.install(context);
    const manager = context.resolve(InputManagerKey);
    const terminals: number[] = [];
    manager.onPointerUp((info) => terminals.push(info.id));

    document.dispatchEvent(
      new PointerEvent("pointerdown", {
        button: 0,
        pointerId: 7,
        pointerType: "touch",
        isPrimary: true,
      }),
    );
    manager._drainInputQueue();
    expect(manager.isPressed("fire")).toBe(true);
    expect(manager.getPointer(7)).toBeDefined();

    const originalDescriptor = Object.getOwnPropertyDescriptor(
      Document.prototype,
      "visibilityState",
    );
    try {
      Object.defineProperty(document, "visibilityState", {
        configurable: true,
        get: () => "hidden",
      });
      document.dispatchEvent(new Event("visibilitychange"));

      expect(manager.isPressed("fire")).toBe(false);
      expect(manager.getPointers()).toHaveLength(0);
      expect(terminals).toEqual([7]);
    } finally {
      delete (document as unknown as { visibilityState?: unknown })
        .visibilityState;
      if (originalDescriptor) {
        Object.defineProperty(
          Document.prototype,
          "visibilityState",
          originalDescriptor,
        );
      }
    }
  });

  it("releases keyboard state and discards queued input on window blur", () => {
    context = createContext();
    plugin = new InputPlugin({ actions: { jump: ["Space"] } });
    plugin.install(context);
    const manager = context.resolve(InputManagerKey);

    window.dispatchEvent(new KeyboardEvent("keydown", { code: "Space" }));
    manager._drainInputQueue();
    expect(manager.isPressed("jump")).toBe(true);

    window.dispatchEvent(new KeyboardEvent("keyup", { code: "Space" }));
    window.dispatchEvent(new Event("blur"));
    window.dispatchEvent(new KeyboardEvent("keydown", { code: "Space" }));
    manager._drainInputQueue();

    expect(manager.isPressed("jump")).toBe(true);
    expect(manager.isJustReleased("jump")).toBe(true);
  });

  it("reports no player release for a key the window blur dropped", () => {
    context = createContext();
    plugin = new InputPlugin({ actions: { jump: ["Space"] } });
    plugin.install(context);
    const manager = context.resolve(InputManagerKey);

    window.dispatchEvent(new KeyboardEvent("keydown", { code: "Space" }));
    manager._drainInputQueue();
    manager._clearFrameState();

    window.dispatchEvent(new Event("blur"));

    expect(manager.isPressed("jump")).toBe(false);
    // The hold ended, so a listener hears it — but the player is still
    // holding the key, so nothing that commits on release may run.
    expect(manager.isJustReleased("jump")).toBe(true);
    expect(manager.isJustReleasedByPlayer("jump")).toBe(false);
  });

  it("pointerleave on canvas removes a hovering touch / pen pointer", () => {
    context = createContext();
    plugin = new InputPlugin();
    plugin.install(context);
    const manager = context.resolve(InputManagerKey);

    // A pen hovering over the canvas: pointermove with no pointerdown.
    window.dispatchEvent(
      new PointerEvent("pointermove", {
        pointerId: 42,
        pointerType: "pen",
        isPrimary: true,
      }),
    );
    expect(manager.getPointer(42)).toBeDefined();

    document.dispatchEvent(
      new PointerEvent("pointerleave", {
        pointerId: 42,
        pointerType: "pen",
      }),
    );
    manager._drainInputQueue();
    expect(manager.getPointer(42)).toBeUndefined();
  });

  it("pointerleave keeps mouse pointers tracked (cursor persistence)", () => {
    context = createContext();
    plugin = new InputPlugin();
    plugin.install(context);
    const manager = context.resolve(InputManagerKey);

    window.dispatchEvent(
      new PointerEvent("pointermove", {
        pointerId: 1,
        pointerType: "mouse",
        isPrimary: true,
      }),
    );
    expect(manager.getPointer(1)).toBeDefined();

    document.dispatchEvent(
      new PointerEvent("pointerleave", {
        pointerId: 1,
        pointerType: "mouse",
      }),
    );
    expect(manager.getPointer(1)).toBeDefined();
  });

  it("pointerleave does not release a mouse drag", () => {
    context = createContext();
    plugin = new InputPlugin({ actions: { fire: ["MouseLeft"] } });
    plugin.install(context);
    const manager = context.resolve(InputManagerKey);

    document.dispatchEvent(
      new PointerEvent("pointerdown", {
        button: 0,
        pointerId: 1,
        pointerType: "mouse",
        isPrimary: true,
      }),
    );
    manager._drainInputQueue();
    document.dispatchEvent(
      new PointerEvent("pointerleave", {
        pointerId: 1,
        pointerType: "mouse",
      }),
    );
    manager._drainInputQueue();
    expect(manager.isPressed("fire")).toBe(true);

    window.dispatchEvent(
      new PointerEvent("pointerup", {
        button: 0,
        pointerId: 1,
        pointerType: "mouse",
        isPrimary: true,
      }),
    );
    manager._drainInputQueue();
    expect(manager.isPressed("fire")).toBe(false);
  });

  it("applies deadzones, triggerThreshold, and pollGamepads from config", () => {
    context = createContext();
    plugin = new InputPlugin({
      deadzones: { stick: 0.4, trigger: 0.2 },
      triggerThreshold: 0.7,
      pollGamepads: false,
    });
    plugin.install(context);
    const manager = context.resolve(InputManagerKey);

    expect(manager.isPollingEnabled()).toBe(false);

    manager.fireGamepadAxis("leftX", 0.3);
    expect(manager.getStick("left")).toEqual(Vec2.ZERO);
    manager.fireGamepadAxis("leftX", 0.5);
    expect(manager.getStick("left").x).toBeGreaterThan(0);
  });

  describe("host state that ends a hold", () => {
    it("releases held input when the host reports the app inactive", () => {
      context = createContext();
      plugin = new InputPlugin({ actions: { jump: ["Space"] } });
      plugin.install(context);
      const manager = context.resolve(InputManagerKey);

      window.dispatchEvent(new KeyboardEvent("keydown", { code: "Space" }));
      manager._drainInputQueue();
      expect(manager.isPressed("jump")).toBe(true);

      reportHost({ activity: "inactive" });

      expect(manager.isPressed("jump")).toBe(false);
    });

    it("releases nothing when a field turns positive or stays unknown", () => {
      context = createContext();
      plugin = new InputPlugin({ actions: { jump: ["Space"] } });
      plugin.install(context);
      const manager = context.resolve(InputManagerKey);

      window.dispatchEvent(new Event("blur"));
      window.dispatchEvent(new KeyboardEvent("keydown", { code: "Space" }));
      manager._drainInputQueue();
      expect(manager.isPressed("jump")).toBe(true);

      window.dispatchEvent(new Event("focus"));
      reportHost({ visibility: "visible", activity: "active" });

      expect(manager.isPressed("jump")).toBe(true);
    });

    it("releases nothing after the plugin is destroyed", () => {
      context = createContext();
      plugin = new InputPlugin({ actions: { jump: ["Space"] } });
      plugin.install(context);
      const manager = context.resolve(InputManagerKey);

      window.dispatchEvent(new KeyboardEvent("keydown", { code: "Space" }));
      manager._drainInputQueue();
      plugin.onDestroy();

      window.dispatchEvent(new Event("blur"));

      expect(manager.isPressed("jump")).toBe(true);
    });

    it("adds no page listener of its own", () => {
      const windowSpy = vi.spyOn(window, "addEventListener");
      const documentSpy = vi.spyOn(document, "addEventListener");
      context = createContext({ connectHost: false });
      plugin = new InputPlugin({ actions: { jump: ["Space"] } });
      plugin.install(context);

      const listened = [
        ...windowSpy.mock.calls.map((args) => args[0]),
        ...documentSpy.mock.calls.map((args) => args[0]),
      ];
      expect(listened).not.toContain("blur");
      expect(listened).not.toContain("focus");
      expect(listened).not.toContain("visibilitychange");
      windowSpy.mockRestore();
      documentSpy.mockRestore();
    });
  });
});
