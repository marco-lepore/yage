import { describe, it, expect, beforeEach } from "vitest";
import { Component } from "./Component.js";
import { _resetEntityIdCounter } from "./Entity.js";
import { defineEvent } from "./EventToken.js";
import { EventBusKey, ServiceKey } from "./EngineContext.js";
import type { Scene } from "./Scene.js";
import { createMockScene, createMockEntity } from "./test-utils.js";

beforeEach(() => {
  _resetEntityIdCounter();
});

const Hit = defineEvent<{ damage: number }>("hit");

class ListenerComponent extends Component {
  received: unknown[] = [];

  onAdd() {
    this.listen(this.entity, Hit, (data) => {
      this.received.push(data);
    });
  }
}

class SceneListenerComponent extends Component {
  received: Array<{ data: unknown; entityName: string }> = [];

  onAdd() {
    this.listenScene(Hit, (data, entity) => {
      this.received.push({ data, entityName: entity?.name ?? "<scene>" });
    });
  }
}

class CleanupTracker extends Component {
  cleanupOrder: string[] = [];

  onAdd() {
    this.addCleanup(() => this.cleanupOrder.push("cleanup1"));
    this.addCleanup(() => this.cleanupOrder.push("cleanup2"));
  }

  onDestroy() {
    this.cleanupOrder.push("onDestroy");
  }
}

describe("Component.listen", () => {
  it("subscribes to entity events", () => {
    const { entity } = createMockEntity();
    const comp = entity.add(new ListenerComponent());

    entity.emit(Hit, { damage: 10 });

    expect(comp.received).toEqual([{ damage: 10 }]);
  });

  it("auto-unsubscribes when component is removed", () => {
    const { entity } = createMockEntity();
    const comp = entity.add(new ListenerComponent());

    entity.remove(ListenerComponent);
    entity.emit(Hit, { damage: 10 });

    expect(comp.received).toEqual([]);
  });

  it("auto-unsubscribes when entity is destroyed", () => {
    const { entity } = createMockEntity();
    const comp = entity.add(new ListenerComponent());

    entity._performDestroy();

    // Handler was cleaned up — no way to emit now since entity is destroyed,
    // but we verify the cleanup ran
    expect(comp.received).toEqual([]);
  });

  it("can listen to events on a different entity", () => {
    const { scene } = createMockScene();
    const e1 = scene.spawn("e1");
    const e2 = scene.spawn("e2");

    class CrossListener extends Component {
      received: unknown[] = [];
      onAdd() {
        this.listen(e2, Hit, (data) => {
          this.received.push(data);
        });
      }
    }

    const comp = e1.add(new CrossListener());
    e2.emit(Hit, { damage: 5 });

    expect(comp.received).toEqual([{ damage: 5 }]);

    // Removing the component from e1 auto-unsubs from e2's event
    e1.remove(CrossListener);
    e2.emit(Hit, { damage: 99 });

    expect(comp.received).toEqual([{ damage: 5 }]);
  });
});

describe("Component.listenScene", () => {
  it("subscribes to scene-level bubbled events", () => {
    const { scene } = createMockScene();
    const listener = scene.spawn("listener");
    const emitter = scene.spawn("emitter");

    const comp = listener.add(new SceneListenerComponent());
    emitter.emit(Hit, { damage: 7 });

    expect(comp.received).toEqual([
      { data: { damage: 7 }, entityName: "emitter" },
    ]);
  });

  it("auto-unsubscribes from scene when component is removed", () => {
    const { scene } = createMockScene();
    const listener = scene.spawn("listener");
    const emitter = scene.spawn("emitter");

    const comp = listener.add(new SceneListenerComponent());
    listener.remove(SceneListenerComponent);
    emitter.emit(Hit, { damage: 7 });

    expect(comp.received).toEqual([]);
  });

  it("throws if entity is not in a scene", () => {
    class BadComponent extends Component {
      onAdd() {
        this.listenScene(Hit, () => {});
      }
    }

    // Entity not in a scene
    const { entity } = createMockEntity();
    entity._setScene(null, null);

    expect(() => entity.add(new BadComponent())).toThrow(
      "Cannot access scene: entity is not attached to a scene.",
    );
  });
});

describe("Component.listenBus", () => {
  class BusListener extends Component {
    received: string[] = [];

    onAdd() {
      this.listenBus("scene:pushed", ({ scene }) => {
        this.received.push(scene.name);
      });
    }
  }

  it("receives engine events until the component is removed", () => {
    const { scene, context } = createMockScene();
    const bus = context.resolve(EventBusKey);
    const entity = scene.spawn("listener");
    const comp = entity.add(new BusListener());

    bus.emit("scene:pushed", { scene: { name: "a" } });
    expect(comp.received).toEqual(["a"]);

    entity.remove(BusListener);
    bus.emit("scene:pushed", { scene: { name: "b" } });
    expect(comp.received).toEqual(["a"]);
  });

  it("throws if entity is not in a scene", () => {
    const { entity } = createMockEntity();
    entity._setScene(null, null);

    expect(() => entity.add(new BusListener())).toThrow(
      "Cannot access scene: entity is not attached to a scene.",
    );
  });
});

describe("Component.addCleanup", () => {
  it("runs cleanups in order", () => {
    const { entity } = createMockEntity();
    const comp = entity.add(new CleanupTracker());

    entity.remove(CleanupTracker);

    expect(comp.cleanupOrder).toEqual(["cleanup1", "cleanup2", "onDestroy"]);
  });

  it("runs cleanups before onDestroy on entity destroy", () => {
    const { entity } = createMockEntity();
    const comp = entity.add(new CleanupTracker());

    entity._performDestroy();

    expect(comp.cleanupOrder).toEqual(["cleanup1", "cleanup2", "onDestroy"]);
  });

  it("cleanups are idempotent (_runCleanups clears the list)", () => {
    const { entity } = createMockEntity();
    const comp = entity.add(new CleanupTracker());

    comp._runCleanups();
    comp._runCleanups();

    // Only the first call runs cleanups
    expect(comp.cleanupOrder).toEqual(["cleanup1", "cleanup2"]);
  });
});

describe("Component.listenAction", () => {
  /** A stand-in for `@yagejs/input`'s manager: records listeners per action. */
  class FakeInput {
    listeners = new Map<string, Set<(name: string) => void>>();

    onAction(name: string, fn: (name: string) => void): () => void {
      let set = this.listeners.get(name);
      if (!set) this.listeners.set(name, (set = new Set()));
      set.add(fn);
      return () => set.delete(fn);
    }

    press(name: string): void {
      for (const fn of [...(this.listeners.get(name) ?? [])]) fn(name);
    }
  }

  class Jumper extends Component {
    jumps: string[] = [];

    onAdd() {
      this.listenAction("jump", (action) => this.jumps.push(action));
    }
  }

  function setup(): { scene: Scene; input: FakeInput } {
    const { scene, context } = createMockScene();
    const input = new FakeInput();
    context.register(new ServiceKey<FakeInput>("inputManager"), input);
    return { scene, input };
  }

  it("runs the handler on each press of the action", () => {
    const { scene, input } = setup();
    const jumper = scene.spawn("player").add(new Jumper());
    input.press("jump");
    input.press("fire");
    input.press("jump");
    expect(jumper.jumps).toEqual(["jump", "jump"]);
  });

  it("skips presses while the scene is paused, without delivering them later", () => {
    const { scene, input } = setup();
    const jumper = scene.spawn("player").add(new Jumper());
    scene.paused = true;
    input.press("jump");
    scene.paused = false;
    expect(jumper.jumps).toEqual([]);
    input.press("jump");
    expect(jumper.jumps).toEqual(["jump"]);
  });

  it("skips presses while the component is disabled or its entity inactive", () => {
    const { scene, input } = setup();
    const entity = scene.spawn("player");
    const jumper = entity.add(new Jumper());

    jumper.enabled = false;
    input.press("jump");
    jumper.enabled = true;
    entity.setActive(false);
    input.press("jump");
    entity.setActive(true);
    expect(jumper.jumps).toEqual([]);

    input.press("jump");
    expect(jumper.jumps).toEqual(["jump"]);
  });

  it("unsubscribes when the component is removed or its entity destroyed", () => {
    const { scene, input } = setup();
    const removed = scene.spawn("a");
    removed.add(new Jumper());
    const destroyed = scene.spawn("b");
    destroyed.add(new Jumper());
    expect(input.listeners.get("jump")?.size).toBe(2);

    removed.remove(Jumper);
    destroyed._performDestroy();
    expect(input.listeners.get("jump")?.size).toBe(0);
  });

  it("throws, naming the action, when no input plugin is installed", () => {
    const { scene } = createMockScene();
    expect(() => scene.spawn("player").add(new Jumper())).toThrow(
      'Component.listenAction(): no input manager to listen to "jump" on.',
    );
  });
});
