import { describe, it, expect, vi, beforeEach } from "vitest";

// Mock pixi.js Container so `FloatingOverlay.acquire()` (and `attachTooltip`)
// run without a real renderer. `toLocal` returns the point unchanged — the
// anchor sits at the overlay origin — so positioning is the pure
// `computePosition` output for the reported reference rect.
const { mocks } = vi.hoisted(() => {
  class MockContainer {
    children: MockContainer[] = [];
    parent: MockContainer | null = null;
    visible = false;
    zIndex = 0;
    sortableChildren = false;
    destroyed = false;
    private _listeners = new Map<string, Set<() => void>>();
    position = {
      x: 0,
      y: 0,
      set(this: { x: number; y: number }, ax: number, ay: number) {
        this.x = ax;
        this.y = ay;
      },
    };

    addChild(child: MockContainer): MockContainer {
      this.children.push(child);
      child.parent = this;
      return child;
    }

    removeChild(child: MockContainer): MockContainer {
      const idx = this.children.indexOf(child);
      if (idx !== -1) {
        this.children.splice(idx, 1);
        child.parent = null;
      }
      return child;
    }

    removeFromParent(): void {
      this.parent?.removeChild(this);
    }

    once(event: string, listener: () => void): this {
      const onceListener = (): void => {
        this.off(event, onceListener);
        listener();
      };
      const listeners = this._listeners.get(event) ?? new Set();
      listeners.add(onceListener);
      this._listeners.set(event, listeners);
      return this;
    }

    off(event: string, listener: () => void): this {
      this._listeners.get(event)?.delete(listener);
      return this;
    }

    emit(event: string): void {
      for (const listener of [...(this._listeners.get(event) ?? [])])
        listener();
    }

    toLocal(
      p: { x: number; y: number },
      from?: MockContainer,
      out?: { x: number; y: number },
    ): { x: number; y: number } {
      const result = out ?? { x: 0, y: 0 };
      result.x = p.x + (from?.position.x ?? 0);
      result.y = p.y + (from?.position.y ?? 0);
      return result;
    }

    destroy(): void {
      this.emit("destroyed");
      this.destroyed = true;
      this.removeFromParent();
    }
  }
  return { mocks: { MockContainer } };
});

vi.mock("pixi.js", () => ({ Container: mocks.MockContainer }));

import { ErrorBoundary, EventBus, Logger, LogLevel } from "@yagejs/core";
import type { EngineEvents } from "@yagejs/core";
import { FloatingOverlay, FloatingOverlayKey } from "./floating.js";
import { attachTooltip } from "./attachTooltip.js";
import { UISurface } from "./UISurface.js";
import type { UIElement } from "./types.js";

// A UIElement standing in for the laid-out tooltip content. Its yoga node
// reports a fixed size so `layoutFloat` produces a deterministic bubble.
function makeContent(width = 80, height = 24): UIElement {
  const displayObject =
    new mocks.MockContainer() as unknown as UIElement["displayObject"];
  let destroyed = false;
  return {
    displayObject,
    yogaNode: {
      setMaxWidth: () => undefined,
      calculateLayout: () => undefined,
      getComputedWidth: () => width,
      getComputedHeight: () => height,
    } as unknown as UIElement["yogaNode"],
    get visible() {
      return true;
    },
    set visible(_v: boolean) {
      /* noop */
    },
    applyLayout: () => undefined,
    update: () => undefined,
    destroy: () => {
      destroyed = true;
      (displayObject as unknown as { destroy(): void }).destroy();
    },
    get _destroyed() {
      return destroyed;
    },
  } as unknown as UIElement;
}

/** Content whose Yoga node reports a pending change until laid out. */
function makeChangingContent(): {
  element: UIElement;
  layouts: () => number;
  change: () => void;
  setWidth: (width: number) => void;
} {
  const element = makeContent(80, 24);
  (element.displayObject as unknown as { visible: boolean }).visible = true;
  let dirty = true;
  let layouts = 0;
  let width = 80;
  Object.assign(element.yogaNode, {
    isDirty: () => dirty,
    getComputedWidth: () => width,
    calculateLayout: () => {
      dirty = false;
      layouts++;
    },
  });
  return {
    element,
    layouts: () => layouts,
    change: () => {
      dirty = true;
    },
    setWidth: (next) => {
      width = next;
    },
  };
}

// A pure-geometry anchor: reports a fixed on-screen rect and counts any
// `update()` calls — so a test can prove `attachTooltip` only reads the
// anchor's geometry and never wires hover (or anything else) onto it.
function makeAnchor(): UIElement & { readonly updateCalls: number } {
  const displayObject =
    new mocks.MockContainer() as unknown as UIElement["displayObject"];
  let updateCalls = 0;
  return {
    displayObject,
    yogaNode: {
      getComputedWidth: () => 40,
      getComputedHeight: () => 40,
    } as unknown as UIElement["yogaNode"],
    visible: true,
    update: () => {
      updateCalls += 1;
    },
    destroy: () => {
      (displayObject as unknown as { destroy(): void }).destroy();
    },
    onDestroy: (fn: () => void) => {
      const target = displayObject as unknown as {
        once(event: string, fn: () => void): void;
        off(event: string, fn: () => void): void;
      };
      target.once("destroyed", fn);
      return () => target.off("destroyed", fn);
    },
    get updateCalls() {
      return updateCalls;
    },
  } as unknown as UIElement & { readonly updateCalls: number };
}

// A scene-like object exposing only `_resolveScoped`, returning a real
// overlay already attached to a layer with a `toLocal`.
function makeScene(overlay: FloatingOverlay | undefined) {
  const layer = new mocks.MockContainer();
  if (overlay) {
    overlay.attach({
      ensureLayer: () => ({ container: layer }),
    } as never);
  }
  return {
    scene: {
      _resolveScoped: <T>(key: { id: string }): T | undefined =>
        key === (FloatingOverlayKey as unknown as { id: string })
          ? (overlay as unknown as T)
          : undefined,
    } as never,
    layer,
    overlay,
  };
}

const VIEWPORT = { width: 800, height: 600 };

describe("attachTooltip", () => {
  let overlay: FloatingOverlay;

  beforeEach(() => {
    overlay = new FloatingOverlay();
  });

  it("setActive shows + positions the bubble; setActive(false) hides it", () => {
    const { scene } = makeScene(overlay);
    const anchor = makeAnchor();
    const content = makeContent(80, 24);

    const tip = attachTooltip(anchor, scene, {
      content: () => content,
      placement: "bottom",
      offset: 6,
    });

    // Inert until driven → a tick keeps it hidden (but parented eagerly).
    overlay.update(VIEWPORT);
    expect(content.displayObject.parent).not.toBeNull();
    const bubble = content.displayObject.parent!;
    expect(bubble.visible).toBe(false);

    // setActive(true) → next overlay tick positions + shows it.
    tip.setActive(true);
    overlay.update(VIEWPORT);
    expect(bubble.visible).toBe(true);
    // bottom placement: y = ref.y(0) + ref.h(40) + offset(6) = 46.
    expect(bubble.position.y).toBe(46);

    // setActive(false) → hidden on the next tick.
    tip.setActive(false);
    overlay.update(VIEWPORT);
    expect(bubble.visible).toBe(false);
  });

  it("skips stable layout and lays out again for content, config, trigger, viewport, and reopening", () => {
    const { layer } = makeScene(overlay);
    const anchor = makeAnchor();
    const handle = overlay.acquire();
    const content = makeChangingContent();
    handle.setReference(() => anchor);
    handle.setElements(() => [content.element]);
    handle.setConfig({ placement: "bottom" });
    handle.setActive(true);

    overlay.update(VIEWPORT);
    overlay.update(VIEWPORT);
    expect(content.layouts()).toBe(1);

    handle.setConfig({ placement: "bottom" });
    overlay.update(VIEWPORT);
    expect(content.layouts()).toBe(2);

    handle.setElements(() => [content.element]);
    overlay.update(VIEWPORT);
    expect(content.layouts()).toBe(3);

    handle.setReference(() => anchor);
    overlay.update(VIEWPORT);
    expect(content.layouts()).toBe(4);

    // A text inside changed (new string, or its font loaded).
    content.change();
    overlay.update(VIEWPORT);
    expect(content.layouts()).toBe(5);

    const anchorDisplay = anchor.displayObject as unknown as InstanceType<
      typeof mocks.MockContainer
    >;
    anchorDisplay.position.x = 20;
    overlay.update(VIEWPORT);
    expect(content.layouts()).toBe(6);

    overlay.update({ width: 640, height: 480 });
    expect(content.layouts()).toBe(7);

    handle.setActive(false);
    handle.setActive(true);
    overlay.update({ width: 640, height: 480 });
    expect(content.layouts()).toBe(8);
    expect(layer.children).toContain(handle.container);
  });

  it("repositions when its content changes size", () => {
    makeScene(overlay);
    const anchor = makeAnchor();
    const handle = overlay.acquire();
    const content = makeChangingContent();
    handle.setReference(() => anchor);
    handle.setContent(content.element);
    handle.setConfig({ placement: "top", shift: false });
    handle.setActive(true);

    overlay.update(VIEWPORT);
    const initialX = handle.container.position.x;
    content.setWidth(160);
    overlay.update(VIEWPORT);
    expect(handle.container.position.x).toBe(initialX);

    content.change();
    overlay.update(VIEWPORT);
    expect(handle.container.position.x).toBe(initialX - 40);
    overlay.update(VIEWPORT);
    expect(content.layouts()).toBe(2);
  });

  it("tells every float's content when a face loads, shown or not, until destroyed", () => {
    const events = new EventBus<EngineEvents>();
    const watched = new FloatingOverlay(undefined, events);
    const content = makeChangingContent();
    const fontsLoaded = vi.fn();
    Object.assign(content.element, { _fontsLoaded: fontsLoaded });
    const handle = watched.acquire();
    handle.setElements(() => [content.element]);

    events.emit("fonts:loaded", { families: ["inter"] });
    expect(fontsLoaded).toHaveBeenCalledWith(["inter"]);

    watched.destroy();
    events.emit("fonts:loaded", { families: ["inter"] });
    expect(fontsLoaded).toHaveBeenCalledTimes(1);
  });

  describe("a throwing content or reference getter", () => {
    function guarded(): {
      boundary: ErrorBoundary;
      guardedOverlay: FloatingOverlay;
    } {
      const boundary = new ErrorBoundary(new Logger({ level: LogLevel.None }));
      const events = new EventBus<EngineEvents>();
      return {
        boundary,
        guardedOverlay: new FloatingOverlay(boundary, events),
      };
    }

    it("records a throwing setElements getter during update, then rethrows", () => {
      const { boundary, guardedOverlay } = guarded();
      makeScene(guardedOverlay);
      const anchor = makeAnchor();
      const handle = guardedOverlay.acquire();
      handle.setReference(() => anchor);
      handle.setElements(() => {
        throw new Error("content failed");
      });
      handle.setActive(true);

      expect(() => guardedOverlay.update(VIEWPORT)).toThrow("content failed");
      expect(boundary.getCallbackErrors()).toEqual([
        { kind: "UI floating content", error: "content failed" },
      ]);
    });

    it("records a throwing setElements getter when a face loads, then rethrows", () => {
      const { boundary, guardedOverlay } = guarded();
      const handle = guardedOverlay.acquire();
      handle.setElements(() => {
        throw new Error("content failed");
      });

      expect(() => guardedOverlay._fontsLoaded(["inter"])).toThrow(
        "content failed",
      );
      expect(boundary.getCallbackErrors()).toEqual([
        { kind: "UI floating content", error: "content failed" },
      ]);
    });

    it("records a throwing setReference getter, then rethrows", () => {
      const { boundary, guardedOverlay } = guarded();
      makeScene(guardedOverlay);
      const handle = guardedOverlay.acquire();
      handle.setReference(() => {
        throw new Error("reference failed");
      });
      handle.setActive(true);

      expect(() => guardedOverlay.update(VIEWPORT)).toThrow("reference failed");
      expect(boundary.getCallbackErrors()).toEqual([
        { kind: "UI floating reference", error: "reference failed" },
      ]);
    });
  });

  describe("when the shown elements change without a pending layout", () => {
    function stackOfTwo(): {
      handle: ReturnType<FloatingOverlay["acquire"]>;
      a: ReturnType<typeof makeChangingContent>;
      b: ReturnType<typeof makeChangingContent>;
      list: UIElement[];
      y: (c: ReturnType<typeof makeChangingContent>) => number;
    } {
      makeScene(overlay);
      const anchor = makeAnchor();
      const handle = overlay.acquire();
      const a = makeChangingContent();
      const b = makeChangingContent();
      const list = [a.element, b.element];
      handle.setReference(() => anchor);
      handle.setElements(() => list);
      handle.setConfig({ placement: "top", shift: false, flip: false });
      handle.setActive(true);
      overlay.update(VIEWPORT);
      const y = (c: ReturnType<typeof makeChangingContent>): number =>
        (c.element.displayObject as unknown as { position: { y: number } })
          .position.y;
      return { handle, a, b, list, y };
    }

    it("restacks and repositions when an element is hidden", () => {
      const { handle, a, b, y } = stackOfTwo();
      expect(y(b)).toBe(24);
      const top = handle.container.position.y;

      (a.element.displayObject as unknown as { visible: boolean }).visible =
        false;
      overlay.update(VIEWPORT);

      expect(y(b)).toBe(0);
      expect(handle.container.position.y).toBe(top + 24);
    });

    it("restacks when an element is removed", () => {
      const { list, b, y } = stackOfTwo();
      list.splice(0, 1);
      overlay.update(VIEWPORT);
      expect(y(b)).toBe(0);
    });

    it("restacks when the elements are reordered", () => {
      const { list, a, b, y } = stackOfTwo();
      list.reverse();
      overlay.update(VIEWPORT);
      expect(y(b)).toBe(0);
      expect(y(a)).toBe(24);
    });
  });

  it("setContent shows a UI element and destroys it on replace and release", () => {
    makeScene(overlay);
    const anchor = makeAnchor();
    const handle = overlay.acquire();
    const first = makeContent(80, 24) as UIElement & { _destroyed: boolean };
    const second = makeContent(120, 24) as UIElement & { _destroyed: boolean };
    handle.setReference(() => anchor);
    handle.setConfig({ placement: "bottom" });

    handle.setContent(first);
    expect(first.displayObject.parent).toBe(handle.container);
    handle.setActive(true);
    overlay.update(VIEWPORT);
    expect(handle.container.visible).toBe(true);

    handle.setContent(second);
    expect(first._destroyed).toBe(true);
    expect(second.displayObject.parent).toBe(handle.container);

    handle.release();
    expect(second._destroyed).toBe(true);
  });

  it("destroying the overlay destroys content still on a float", () => {
    makeScene(overlay);
    const handle = overlay.acquire();
    const content = makeContent(80, 24) as UIElement & { _destroyed: boolean };
    handle.setContent(content);

    overlay.destroy();
    expect(content._destroyed).toBe(true);

    // A late release from the float's owner leaves the content alone.
    const destroy = vi.spyOn(content, "destroy");
    handle.release();
    expect(destroy).not.toHaveBeenCalled();
  });

  it("wires no input on the anchor — activation is the caller's", () => {
    const { scene } = makeScene(overlay);
    const anchor = makeAnchor();

    attachTooltip(anchor, scene, { content: () => makeContent() });

    // The decouple guarantee: `attachTooltip` only reads the anchor's
    // geometry — it never calls `update()` / wires `onHover` — so it cannot
    // clobber the anchor's own handlers. Composition is the caller's
    // explicit `anchor.update({ onHover: tip.setActive })`.
    expect(anchor.updateCalls).toBe(0);
  });

  it("anchors an entity-mounted surface via its root panel", () => {
    const { scene } = makeScene(overlay);
    // A UISurface is a Component owning a root UIPanel element. Stand one in
    // without a real Yoga/Pixi build (Object.create skips the constructor),
    // then point its `root` at our geometry stub — a caller holding a
    // surface passes `surface.root` as the anchor.
    const node = makeAnchor();
    const surface = Object.create(UISurface.prototype) as UISurface;
    (surface as unknown as { root: UIElement }).root = node;
    const content = makeContent(80, 24);

    const tip = attachTooltip(surface.root, scene, {
      content: () => content,
      placement: "bottom",
      offset: 6,
    });
    tip.setActive(true);
    overlay.update(VIEWPORT);

    const bubble = content.displayObject.parent!;
    expect(bubble.visible).toBe(true);
    // Positioned from the root's 40×40 geometry:
    // bottom placement y = ref.y(0) + ref.h(40) + offset(6) = 46.
    expect(bubble.position.y).toBe(46);
  });

  it("dispose releases the overlay slot and is safe to over-drive", () => {
    const { scene } = makeScene(overlay);
    const anchor = makeAnchor();
    const content = makeContent();

    const tip = attachTooltip(anchor, scene, { content: () => content });
    const bubble = content.displayObject.parent!;

    tip.dispose();

    // Slot released → its container destroyed and no longer ticked.
    expect((bubble as unknown as { destroyed: boolean }).destroyed).toBe(true);
    // A stale `onHover: tip.setActive` wiring can outlive the tooltip; the
    // guard makes post-dispose activation a no-op (never touches the freed
    // slot) and dispose() idempotent.
    expect(() => {
      tip.setActive(true);
      tip.setActive(false);
      tip.dispose();
    }).not.toThrow();
    overlay.update(VIEWPORT);
    expect(bubble.visible).toBe(false);
  });

  it("disposes the tooltip when its anchor is destroyed", () => {
    const { scene } = makeScene(overlay);
    const anchor = makeAnchor();
    const content = makeContent();
    const tip = attachTooltip(anchor, scene, { content: () => content });
    tip.setActive(true);
    overlay.update(VIEWPORT);
    const bubble = content.displayObject.parent!;

    anchor.destroy();

    expect((content as unknown as { _destroyed: boolean })._destroyed).toBe(
      true,
    );
    expect((bubble as unknown as { destroyed: boolean }).destroyed).toBe(true);
    expect(() => overlay.update(VIEWPORT)).not.toThrow();
  });

  it("throws when the scene has no FloatingOverlay", () => {
    const { scene } = makeScene(undefined);
    const anchor = makeAnchor();
    expect(() =>
      attachTooltip(anchor, scene, { content: () => makeContent() }),
    ).toThrow(/FloatingOverlay/);
  });
});
