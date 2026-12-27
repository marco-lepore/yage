import { createMockEntity, ErrorBoundaryKey } from "@yagejs/core";
import { InputManager, InputManagerKey } from "@yagejs/input";
import { describe, expect, it, vi } from "vitest";
import {
  CoachController,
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

function setup() {
  const { entity, context, scene } = createMockEntity();
  const input = new InputManager();
  input.setActionMap({ fire: ["MouseLeft"] });
  context.register(InputManagerKey, input);
  const controller = entity.add(new CoachController());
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
    input.fireKeyUp("Enter");
    controller.update(0.5);
    expect(s.frame?.input).toBe("keyboard");
    scene.paused = true;
    input.fireKeyDown("Enter");
    input.fireKeyUp("Enter");
    expect(s.active?.id).toBe("button");
    scene.paused = false;
    input.fireGamepadButton("GamepadA", true);
    expect(s.active).toBeNull();
    s.show({ id: "jump", text: { text: "Jump" } });
    input.fireKeyDown("Enter");
    expect(s.active?.id).toBe("jump");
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

  it("provides host control without the input plugin and disposes mounted extensions", () => {
    const { entity } = createMockEntity();
    const presenter = { mount: vi.fn(), render: vi.fn(), dispose: vi.fn() };
    const unsubscribe = vi.fn();
    const bind = vi.fn(() => unsubscribe);
    const controller = entity.add(
      new CoachController({ presenter, input: bind }),
    );
    expect(bind).toHaveBeenCalledWith(entity, controller.session);
    expect(presenter.mount).toHaveBeenCalledWith(entity);
    controller.session.show(step);
    expect(presenter.render).toHaveBeenCalledWith(
      expect.objectContaining({ step }),
    );
    controller.destroy();
    expect(presenter.render).toHaveBeenLastCalledWith(null);
    expect(presenter.dispose).toHaveBeenCalledOnce();
    expect(unsubscribe).toHaveBeenCalledOnce();
  });

  it("unsubscribes even if the host is disabled during binding", () => {
    const { entity } = createMockEntity();
    const unbind = vi.fn();
    const c = new CoachController({
      input: () => {
        c.enabled = false;
        return unbind;
      },
    });
    entity.add(c);
    expect(unbind).toHaveBeenCalledOnce();
    c.destroy();
    expect(unbind).toHaveBeenCalledOnce();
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
