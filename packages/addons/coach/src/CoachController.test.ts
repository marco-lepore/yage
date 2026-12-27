import { createMockEntity, ErrorBoundaryKey } from "@yagejs/core";
import { InputManager, InputManagerKey } from "@yagejs/input";
import { describe, expect, it, vi } from "vitest";
import {
  CoachController,
  COACH_ACTION_MAP,
  coachControls,
  type InputBinding,
  CoachStepEvent,
  type CoachStep,
  createCoach,
} from "./index.js";

const step: CoachStep = {
  id: "button",
  text: { text: "Tap the button" },
  target: () => ({ x: 100, y: 100, width: 50, height: 50 }),
  dismissOn: { kind: "tap" },
};

function setup(binding?: InputBinding) {
  const { entity, context, scene } = createMockEntity();
  const input = new InputManager();
  input.setActionMap({
    ...COACH_ACTION_MAP,
    fire: ["MouseLeft"],
    confirm: ["KeyC"],
  });
  context.register(InputManagerKey, input);
  const controller = entity.add(
    new CoachController(binding ? { input: binding } : {}),
  );
  return { entity, scene, input, controller };
}

describe("CoachController", () => {
  it.each(["touch", "mouse"] as const)(
    "passes the spotlight and consumes a %s dismissal before gameplay",
    (type) => {
      const { entity, input, controller } = setup();
      const events: string[] = [];
      entity.on(CoachStepEvent, (e) => events.push(e.kind));
      controller.session.show(step);
      input.firePointerMove(125, 125, { type });
      input.firePointerDown(0, { type });
      controller.update(0);
      expect(controller.session.frame?.input).toBe(type);
      expect(input.getPointerPresses()).toHaveLength(1);
      expect(input.isPressed("fire")).toBe(true);
      input.firePointerUp();
      input.firePointerMove(0, 0, { type });
      input.firePointerDown(0, { type });
      expect(input.isPressed("fire")).toBe(false);
      expect(input.getPointerPresses()).toHaveLength(1);
      expect(input.getPointerPresses({ consumed: "only" })).toHaveLength(1);
      expect(events).toEqual(["show", "hide", "dismiss"]);
    },
  );

  it("observes unclaimed touches outside a released spotlight without taking ownership", () => {
    const { input, controller } = setup();
    const session = controller.session;
    session.show({ ...step, escape: { releaseAfter: 3 } });
    controller.update(3);
    input.firePointerMove(125, 125, { type: "touch" });
    input.firePointerDown(0, { type: "touch" });
    expect(session.active?.id).toBe(step.id);
    input.firePointerUp();
    input.firePointerMove(0, 0, { type: "touch" });
    input.firePointerDown(0, { type: "touch" });
    expect(session.active).toBeNull();
    expect(input.getPointerPresses()).toHaveLength(2);
    expect(input.getPointerPresses({ consumed: "only" })).toHaveLength(0);
    expect(input.isPressed("fire")).toBe(true);
  });

  it("ignores presses claimed by an earlier control before and after release", () => {
    const { entity, context } = createMockEntity();
    const input = new InputManager();
    context.register(InputManagerKey, input);
    input.setActionMap(COACH_ACTION_MAP);
    input.onPointerDown(({ id }) => input.consumePointer(id));
    const controller = entity.add(new CoachController());
    controller.session.show({ ...step, escape: { releaseAfter: 3 } });
    input.firePointerDown();
    input.firePointerUp();
    expect(controller.session.active?.id).toBe(step.id);
    controller.update(3);
    input.firePointerDown();
    expect(controller.session.active?.id).toBe(step.id);
  });

  it("respects arming, pause and explicit actions when accepting keyboard or gamepad input", () => {
    const { scene, input, controller } = setup();
    const s = controller.session;
    s.show({ ...step, armSeconds: 0.5 });
    input.fireKeyDown("Enter");
    controller.update(0.5);
    input.fireKeyUp("Enter");
    input._clearFrameState();
    expect(s.frame?.input).toBe("keyboard");
    scene.paused = true;
    input.fireKeyDown("Enter");
    controller.update(0);
    input.fireKeyUp("Enter");
    input._clearFrameState();
    expect(s.active?.id).toBe("button");
    scene.paused = false;
    input.fireGamepadButton("GamepadA", true);
    expect(s.active?.id).toBe(step.id);
    controller.update(0);
    expect(s.active).toBeNull();
    input._clearFrameState();
    s.show({ id: "jump", text: { text: "Jump" } });
    input.fireKeyDown("Enter");
    controller.update(0);
    expect(s.active?.id).toBe("jump");
  });

  it("follows keyboard and gamepad rebinding at runtime", () => {
    const { input, controller } = setup();
    controller.session.show(step);
    input.rebind("coach-continue", "KeyJ", { slot: 0 });
    input.rebind("coach-continue", "GamepadB", { slot: 1 });
    input.fireKeyDown("Enter");
    input.fireGamepadButton("GamepadA", true);
    controller.update(0);
    expect(controller.session.active).toBe(step);
    input.fireKeyDown("KeyJ");
    controller.update(0);
    expect(controller.session.active).toBeNull();
    input._clearFrameState();
    controller.session.show(step);
    controller.update(0);
    expect(controller.session.active).toBe(step);
    input.fireGamepadButton("GamepadB", true);
    controller.update(0);
    expect(controller.session.active).toBeNull();
  });

  it("accepts a game action name and only polls it while active", () => {
    const binding = coachControls({ action: "confirm" });
    const { input, controller } = setup(binding);
    expect(binding.actionNames?.()).toEqual(["confirm"]);
    controller.session.show(step);
    input.fireKeyDown("Enter");
    controller.update(0);
    expect(controller.session.active).toBe(step);
    input.fireKeyDown("KeyC");
    controller.update(0);
    expect(controller.session.active).toBeNull();
    controller.enabled = false;
    controller.enabled = true;
    controller.session.show(step);
    input.fireAction("confirm");
    controller.update(0);
    expect(controller.session.active).toBeNull();
  });

  it("can turn off the continue action while keeping pointer controls", () => {
    const { input, controller } = setup(coachControls({ action: null }));
    controller.session.show(step);
    input.fireKeyDown("Enter");
    controller.update(0);
    expect(controller.session.active).toBe(step);
    input.firePointerDown();
    expect(controller.session.active).toBeNull();
  });

  it("cleans up subscriptions and step state across disable, enable and removal", () => {
    const { input, controller } = setup();
    const old = controller.session;
    old.show(step);
    controller.enabled = false;
    input.firePointerDown();
    expect(input.isPressed("fire")).toBe(true);
    input.firePointerUp();
    expect(old.active).toBeNull();
    expect(() => old.show(step)).toThrow(/disposed/);
    controller.enabled = true;
    controller.session.show(step);
    input.firePointerDown();
    expect(controller.session.active).toBeNull();
    input.firePointerUp();
    controller.destroy();
    expect(() => controller.session).toThrow(/enabled/);
    input.firePointerDown();
    expect(input.isPressed("fire")).toBe(true);
  });

  it("cancels the model's active lesson even when the host is destroyed before a held step opens", () => {
    const { entity } = createMockEntity();
    const model = createCoach([{ id: step.id }]);
    model.begin({});
    const controller = entity.add(
      new CoachController({
        input: null,
        holdWhile: () => true,
        onEvent: (event) => {
          if (event.kind === "cancel") model.cancel();
        },
      }),
    );
    controller.session.show(step);
    entity.destroy();
    expect(model.active).toBeNull();
    expect(model.begin({})?.id).toBe(step.id);
  });

  it("mounts a custom binding instead of the default and disposes it with the presenter", () => {
    const { entity, context } = createMockEntity();
    const input = new InputManager();
    context.register(InputManagerKey, input);
    const presenter = { mount: vi.fn(), render: vi.fn(), dispose: vi.fn() };
    const custom = {
      bind: vi.fn(),
      poll: vi.fn(),
      dispose: vi.fn(),
      actionNames: vi.fn(() => []),
    };
    const controller = entity.add(
      new CoachController({ presenter, input: custom }),
    );
    expect(custom.bind).toHaveBeenCalledWith(
      input,
      controller.session,
      expect.any(Function),
    );
    expect(presenter.mount).toHaveBeenCalledWith(entity);
    controller.session.show(step);
    input.firePointerDown();
    controller.update(0);
    expect(controller.session.active).toBe(step);
    expect(custom.poll).toHaveBeenCalledOnce();
    expect(presenter.render).toHaveBeenCalledWith(
      expect.objectContaining({ step }),
    );
    controller.destroy();
    expect(presenter.render).toHaveBeenLastCalledWith(null);
    expect(presenter.dispose).toHaveBeenCalledOnce();
    expect(custom.dispose).toHaveBeenCalledOnce();
  });

  it("disposes even if the host is disabled during binding", () => {
    const { entity, context } = createMockEntity();
    context.register(InputManagerKey, new InputManager());
    const dispose = vi.fn();
    const c = new CoachController({
      input: {
        bind() {
          c.enabled = false;
        },
        poll: vi.fn(),
        dispose,
      },
    });
    entity.add(c);
    expect(dispose).toHaveBeenCalledOnce();
    c.destroy();
    expect(dispose).toHaveBeenCalledOnce();
  });

  it("records the failing callback through the scene error boundary", () => {
    const { entity, context } = createMockEntity();
    const c = entity.add(new CoachController({ input: null }));
    expect(() =>
      c.session.show({
        ...step,
        holdWhile: () => {
          throw new Error("broken hold");
        },
      }),
    ).toThrow("broken hold");
    expect(context.resolve(ErrorBoundaryKey).getCallbackErrors()).toMatchObject(
      [{ kind: "Coach holdWhile", error: "broken hold" }],
    );
  });
});
