import { describe, it, expect, vi, beforeAll, afterEach } from "vitest";

vi.hoisted(() => {
  // @pixi/ui reads navigator at import time — stub it for Node
  if (typeof globalThis.navigator === "undefined") {
    (globalThis as unknown as { navigator: { userAgent: string } }).navigator =
      { userAgent: "" };
  }
});

vi.mock(
  "pixi.js",
  async () => (await import("../../ui/src/test-pixi.js")).pixiMock,
);

import {
  ErrorBoundaryKey,
  EventBusKey,
  getPointerConsumePolicy,
} from "@yagejs/core";
import type { EngineContext, EngineEvents, EventBus } from "@yagejs/core";
import Yoga from "yoga-layout";
import { Component, createElement, Fragment } from "react";
import { Anchor, UIFocusStack, UIPanel, setYoga } from "@yagejs/ui";
import type { UIText } from "@yagejs/ui";
import { MockContainer } from "../../ui/src/test-pixi.js";
import { UIRoot } from "./UIRoot.js";
import type { UIRootOptions } from "./UIRoot.js";
import { Button, Panel, UIText as Text, ZStack } from "./components.js";
import { driveFocus, mountTestUIRoot } from "./test-focus-helpers.js";

beforeAll(() => {
  setYoga(Yoga);
});

/** Roots mounted by {@link mountUIRoot}, torn down after each test. */
const mounted: UIRoot[] = [];

afterEach(() => {
  // A mounted root holds a commit callback in the reconciler's global set, so
  // one left behind runs its layout on every later render in this file.
  for (const root of mounted.splice(0)) root.onDestroy();
  vi.restoreAllMocks();
});

/**
 * Mount a `UIRoot` on an entity of the given name. The returned `layer` is the
 * container the root's own container is added to, so `layer.children[0]` is
 * the tree's outer container.
 */
function mountUIRoot(
  entityName: string,
  opts?: UIRootOptions,
  focusStack?: UIFocusStack,
): { root: UIRoot; layer: MockContainer } {
  const layer = new MockContainer();
  const root = mountTestUIRoot(layer, entityName, opts, focusStack);
  mounted.push(root);
  return { root, layer };
}

/** The tree's outer container — the only child the layer was given. */
function outerContainer(layer: MockContainer): MockContainer {
  return layer.children[0]!;
}

/** Run `body` with `isDev()` reporting false, as a shipped build does. */
function inProductionBuild(body: () => void): void {
  const previous = process.env.NODE_ENV;
  process.env.NODE_ENV = "production";
  try {
    body();
  } finally {
    process.env.NODE_ENV = previous;
  }
}

function overflowWarnings(warn: ReturnType<typeof vi.spyOn>): string[] {
  return warn.mock.calls
    .map((c) => String(c[0]))
    .filter((m) => m.includes("overflows its container"));
}

describe("UIRoot render errors", () => {
  function Broken(): never {
    throw new Error("broken widget");
  }

  it("reports uncaught errors only to the engine that owns this root", () => {
    const { root } = mountUIRoot("hud");
    const { root: other } = mountUIRoot("other");
    root.render(createElement(Broken));
    expect(root.context.resolve(ErrorBoundaryKey).getCallbackErrors()).toEqual([
      { kind: "React uncaught render error", error: "broken widget" },
    ]);
    expect(other.context.resolve(ErrorBoundaryKey).getCallbackErrors()).toEqual(
      [],
    );
  });

  it("reports caught errors once without interrupting React recovery", () => {
    class Boundary extends Component {
      override state = { failed: false };
      static getDerivedStateFromError() {
        return { failed: true };
      }
      override render() {
        return this.state.failed ? createElement(Panel) : createElement(Broken);
      }
    }
    const { root } = mountUIRoot("hud");
    root.render(createElement(Boundary));
    expect(root._elements[0]).toBeInstanceOf(UIPanel);
    expect(root.context.resolve(ErrorBoundaryKey).getCallbackErrors()).toEqual([
      { kind: "React caught render error", error: "broken widget" },
    ]);
  });
});

describe("UIRoot consumption", () => {
  it.each([true, false])(
    "sets the tree default to %s without overriding omitted children",
    (consumeInput) => {
      const { root, layer } = mountUIRoot("hud", { consumeInput });
      root.render(
        createElement(
          Panel,
          { width: 100, height: 100 },
          createElement(Button, { consumeInput: true, children: "Pause" }),
        ),
      );
      const outer = outerContainer(layer);
      const panel = root._elements[0]! as UIPanel;
      expect(getPointerConsumePolicy(outer)).toBe(consumeInput);
      expect(getPointerConsumePolicy(panel.displayObject)).toBe("inherit");
      expect(getPointerConsumePolicy(panel.children[0]!.displayObject)).toBe(
        true,
      );
      root.render(
        createElement(
          Panel,
          { width: 100, height: 100 },
          createElement(Button, { children: "Pause" }),
        ),
      );
      expect(getPointerConsumePolicy(panel.children[0]!.displayObject)).toBe(
        "inherit",
      );
    },
  );

  it("uses true when the root setting is omitted", () => {
    const { layer } = mountUIRoot("menu");
    expect(getPointerConsumePolicy(outerContainer(layer))).toBe(true);
  });
});

describe("UIRoot offset", () => {
  it("rejects a non-finite offset option", () => {
    expect(() => new UIRoot({ offset: { x: 0, y: Number.NaN } })).toThrow(
      "UIRoot: offset.y must be finite, got NaN.",
    );
  });

  it("does not write into the offset object it was given", () => {
    const offset = { x: 1, y: 2 };
    const root = new UIRoot({ offset });

    root.setOffset(9, 9);

    expect(offset).toEqual({ x: 1, y: 2 });
  });

  it("rejects a non-finite offset without moving the tree", () => {
    const root = new UIRoot({ offset: { x: 10, y: 20 } });

    expect(() => root.setOffset(Number.NaN, 5)).toThrow(
      "UIRoot.setOffset: x must be finite, got NaN.",
    );
    expect(() => root.setOffset(5, Number.POSITIVE_INFINITY)).toThrow(
      "UIRoot.setOffset: y must be finite, got Infinity.",
    );
    expect(root.offset).toEqual({ x: 10, y: 20 });
  });

  it("setOffset moves the tree on the next layout pass", () => {
    const { root, layer } = mountUIRoot("hud", { offset: { x: 10, y: 20 } });
    root.render(createElement(Panel, { width: 40, height: 20 }));
    const container = outerContainer(layer);
    expect(container.position.x).toBe(10);
    expect(container.position.y).toBe(20);

    root.setOffset(-5, 40);
    root._layoutAndAnchor();

    expect(root.offset).toEqual({ x: -5, y: 40 });
    expect(container.position.x).toBe(-5);
    expect(container.position.y).toBe(40);
  });
});

describe("UIRoot placement", () => {
  it("stacks top-level elements about their transform origins", () => {
    const { root } = mountUIRoot("menu");
    root.render(
      createElement(
        Fragment,
        null,
        createElement(Panel, { width: 40, height: 20 }),
        createElement(Panel, {
          width: 60,
          height: 30,
          transformOrigin: 0.5,
          scale: 1.5,
        }),
      ),
    );

    const [first, second] = root._elements;
    expect(first?.displayObject.position).toMatchObject({ x: 0, y: 0 });
    expect(second?.displayObject.pivot).toMatchObject({ x: 30, y: 15 });
    expect(second?.displayObject.position).toMatchObject({ x: 30, y: 35 });
  });
});

describe("UIRoot overflow warnings", () => {
  it("names the entity that owns the tree", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const { root } = mountUIRoot("health-bar");

    root.render(
      createElement(
        Panel,
        { width: 50, height: 20 },
        createElement(Panel, { width: 200, height: 20 }),
      ),
    );

    expect(overflowWarnings(warn)).toHaveLength(1);
    expect(overflowWarnings(warn)[0]).toContain('entity "health-bar"');
  });

  it("names the entity for an element a later render adds", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const { root } = mountUIRoot("quest-log");
    root.render(
      createElement(
        Fragment,
        null,
        createElement(Panel, { key: "first", width: 50, height: 20 }),
      ),
    );
    expect(overflowWarnings(warn)).toHaveLength(0);

    root.render(
      createElement(
        Fragment,
        null,
        createElement(Panel, { key: "first", width: 50, height: 20 }),
        createElement(
          Panel,
          { key: "second", width: 50, height: 20 },
          createElement(Panel, { width: 200, height: 20 }),
        ),
      ),
    );

    expect(overflowWarnings(warn)).toHaveLength(1);
    expect(overflowWarnings(warn)[0]).toContain('entity "quest-log"');
  });
});

/** A fragment of keyed buttons, one per label. */
function buttons(...labels: string[]): ReturnType<typeof createElement> {
  return createElement(
    Fragment,
    null,
    ...labels.map((label) => createElement(Button, { key: label }, label)),
  );
}

describe("UIRoot tree context", () => {
  it("stamps the entity name and the scene's focus stack, or null, on the tree", () => {
    inProductionBuild(() => {
      const attach = vi.spyOn(UIPanel.prototype, "_attachToTree");
      const focusStack = {} as UIFocusStack;
      for (const stack of [focusStack, undefined]) {
        const { root } = mountUIRoot("pause-menu", undefined, stack);
        root.render(createElement(Panel, { width: 40, height: 20 }));

        const context = attach.mock.calls.at(-1)?.[0];
        expect(context?.label).toBe("pause-menu");
        expect(context?.focusStack).toBe(stack ?? null);
      }
    });
  });

  it("walks an element once, when the render that adds it commits", () => {
    const attach = vi.spyOn(UIPanel.prototype, "_attachToTree");
    const { root } = mountUIRoot("pause-menu", undefined, new UIFocusStack());
    const tree = (
      width: number,
      added: boolean,
    ): ReturnType<typeof createElement> =>
      createElement(
        Fragment,
        null,
        createElement(
          Panel,
          { key: "a", width },
          createElement(Panel, null, createElement(Panel, null)),
        ),
        added ? createElement(Panel, { key: "b" }) : null,
      );

    root.render(tree(40, false));
    expect(attach).toHaveBeenCalledTimes(3);

    attach.mockClear();
    root.render(tree(60, false));
    expect(attach).not.toHaveBeenCalled();

    root.render(tree(60, true));
    expect(attach).toHaveBeenCalledTimes(1);
  });
});

describe("UIRoot focus option", () => {
  it("scopes the root instances and registers with the scene's stack", () => {
    inProductionBuild(() => {
      const stack = new UIFocusStack();
      const { root } = mountUIRoot("pause-menu", { focus: true }, stack);

      root.render(buttons("Resume", "Quit"));
      driveFocus(stack);

      expect(root.focusScope?.candidates).toHaveLength(2);
      expect(stack.active).toBe(root.focusScope);
    });
  });

  it("warns when the scene registered no focus stack", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const { root } = mountUIRoot("pause-menu", { focus: true });

    expect(root.focusScope).not.toBeNull();
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0]?.[0]).toContain(
      'UIRoot on entity "pause-menu" has no focus stack, so its focus scope ' +
        "reads no keyboard or gamepad input. UIPlugin registers one per " +
        "scene as the scene is entered.",
    );
  });

  it("hands the keys to a Panel scope inside it", () => {
    const stack = new UIFocusStack();
    const { root } = mountUIRoot("pause-menu", { focus: true }, stack);

    root.render(
      createElement(
        Panel,
        { focus: true },
        createElement(Button, null, "Delete"),
      ),
    );
    driveFocus(stack);

    const panel = root._elements[0] as UIPanel;
    // The root's own walk stops at the nested scope.
    expect(root.focusScope!.candidates).toHaveLength(0);
    expect(stack.active).toBe(panel.focusScope);
  });

  it("keeps its scope through a render that replaces the top-level elements", () => {
    const stack = new UIFocusStack();
    const { root } = mountUIRoot("pause-menu", { focus: true }, stack);
    root.render(buttons("Resume"));
    const scope = root.focusScope;
    driveFocus(stack);

    root.render(buttons("Load", "Quit"));
    driveFocus(stack);

    expect(root.focusScope).toBe(scope);
    expect(scope!.candidates).toHaveLength(2);
    expect(stack.active).toBe(scope);
  });

  it.each([
    ["its own scope", { focus: true }, createElement(Button, null, "Resume")],
    [
      "a Panel scope inside a root that has none",
      undefined,
      createElement(Panel, { focus: true }, createElement(Button, null, "Ok")),
    ],
  ])("releases %s when the component is destroyed", (_name, opts, tree) => {
    const stack = new UIFocusStack();
    const { root } = mountUIRoot("pause-menu", opts, stack);
    root.render(tree);
    driveFocus(stack);
    expect(stack.active).not.toBeNull();
    expect(root.focusScope === null).toBe(opts === undefined);

    root.onDestroy();

    expect(root.focusScope).toBeNull();
    expect(stack._observe()).toBe(false);
    expect(stack.active).toBeNull();
  });
});

describe("UIRoot when a font face loads", () => {
  function events(root: UIRoot): EventBus<EngineEvents> {
    return (root as unknown as { context: EngineContext }).context.resolve(
      EventBusKey,
    );
  }

  it("reaches the tree's text even while the entity is dormant", () => {
    const { root } = mountUIRoot("hud");
    root.render(
      createElement(Text, { style: { fontFamily: "Inter" } }, "Ready"),
    );
    const label = root._elements[0]! as UIText;
    const fontsLoaded = vi.spyOn(label, "_fontsLoaded");
    root.entity.setActive(false);

    events(root).emit("fonts:loaded", { families: ["inter"] });
    expect(fontsLoaded).toHaveBeenCalledTimes(1);
    expect(fontsLoaded).toHaveBeenCalledWith(["inter"]);
  });

  it("stops once the root is removed", () => {
    const { root } = mountUIRoot("hud");
    root.render(
      createElement(Text, { style: { fontFamily: "Inter" } }, "Ready"),
    );
    const label = root._elements[0]! as UIText;
    const fontsLoaded = vi.spyOn(label, "_fontsLoaded");
    const bus = events(root);
    root.entity.remove(UIRoot);
    mounted.splice(mounted.indexOf(root), 1);

    bus.emit("fonts:loaded", { families: ["inter"] });
    expect(fontsLoaded).not.toHaveBeenCalled();
  });
});

describe("UIRoot top-level elements", () => {
  function y(element: { displayObject: unknown }): number {
    return (element.displayObject as { position: { y: number } }).position.y;
  }

  function panels(
    keys: readonly string[],
    hidden: readonly string[] = [],
  ): ReturnType<typeof createElement> {
    return createElement(
      Fragment,
      null,
      ...keys.map((key) =>
        createElement(Panel, {
          key,
          width: 40,
          height: key === "c" ? 10 : 20,
          visible: !hidden.includes(key),
        }),
      ),
    );
  }

  it("restacks when a top-level element is added, removed or reordered", () => {
    const { root } = mountUIRoot("hud");
    root.render(panels(["a", "b"]));
    const [a, b] = root._elements;
    expect(y(b!)).toBe(20);

    root.render(panels(["c", "a", "b"]));
    expect(y(a!)).toBe(10);
    expect(y(b!)).toBe(30);

    root.render(panels(["b", "a"]));
    expect(root._elements).toEqual([b, a]);
    expect(y(b!)).toBe(0);
    expect(y(a!)).toBe(20);

    root.render(panels(["a"]));
    expect(root._elements).toEqual([a]);
    expect(y(a!)).toBe(0);
  });

  it("closes the gap when a top-level element is hidden", () => {
    const { root } = mountUIRoot("hud");
    root.render(panels(["a", "b"]));
    const [, b] = root._elements;
    expect(y(b!)).toBe(20);

    root.render(panels(["a", "b"], ["a"]));
    expect(y(b!)).toBe(0);
  });

  it("applies a top-level element's margins within the tree", () => {
    const { root } = mountUIRoot("hud");
    root.render(
      createElement(
        Fragment,
        null,
        createElement(Panel, { width: 40, height: 20 }),
        createElement(Panel, { width: 40, height: 20, margin: { top: 5 } }),
      ),
    );
    expect(y(root._elements[1]!)).toBe(25);
  });
});

describe("UIRoot box against the viewport (800 x 600 here)", () => {
  function position(element: { displayObject: unknown }): {
    x: number;
    y: number;
  } {
    const { x, y } = (
      element.displayObject as { position: { x: number; y: number } }
    ).position;
    return { x, y };
  }

  it("resolves a top-level element's percentage size against the viewport", () => {
    const { root } = mountUIRoot("hud");
    root.render(createElement(Panel, { width: "100%", height: "50%" }));
    const panel = root._elements[0]!;
    expect(panel.yogaNode.getComputedWidth()).toBe(800);
    expect(panel.yogaNode.getComputedHeight()).toBe(300);
  });

  it("gives a top-level ZStack the whole viewport", () => {
    const { root } = mountUIRoot("pause");
    root.render(createElement(ZStack, null));
    const stack = root._elements[0]!;
    expect(stack.yogaNode.getComputedWidth()).toBe(800);
    expect(stack.yogaNode.getComputedHeight()).toBe(600);
  });

  it("places an absolute top-level element against the viewport", () => {
    const { root } = mountUIRoot("hud");
    root.render(
      createElement(
        Fragment,
        null,
        createElement(Panel, { width: 200, height: 40 }),
        createElement(Panel, {
          width: 50,
          height: 20,
          position: "absolute",
          top: 10,
          right: 10,
        }),
      ),
    );
    expect(position(root._elements[1]!)).toEqual({ x: 740, y: 10 });
  });

  it.each([
    [Anchor.TopLeft, { x: 0, y: 0 }],
    [Anchor.Center, { x: 380, y: 290 }],
    [Anchor.BottomRight, { x: 760, y: 580 }],
    [Anchor.BottomCenter, { x: 380, y: 580 }],
  ])("places the stack at anchor %s, at its natural size", (anchor, at) => {
    const { root, layer } = mountUIRoot("hud", {
      anchor,
      offset: { x: 5, y: -5 },
    });
    root.render(createElement(Panel, { width: 40, height: 20 }));
    const panel = root._elements[0]!;
    expect(panel.yogaNode.getComputedWidth()).toBe(40);
    expect(position(panel)).toEqual(at);
    expect(outerContainer(layer).position).toMatchObject({ x: 5, y: -5 });
  });

  it("keeps a root pinned to its Transform shrunk to its content", () => {
    const { root, layer } = mountUIRoot("nameplate", {
      positioning: "transform",
      anchor: Anchor.Center,
    });
    root.render(createElement(Panel, { width: 40, height: 20 }));
    expect(position(root._elements[0]!)).toEqual({ x: 0, y: 0 });
    // Centred on the entity at (0, 0): the pivot is half the tree's box.
    expect(outerContainer(layer).position).toMatchObject({ x: -20, y: -10 });
  });
});
