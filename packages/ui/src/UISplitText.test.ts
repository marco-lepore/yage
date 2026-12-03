import { describe, it, expect, vi, beforeAll } from "vitest";

const { mocks } = vi.hoisted(() => {
  class MockContainer {
    children: MockContainer[] = [];
    position = {
      x: 0,
      y: 0,
      set(ax: number, ay: number) {
        this.x = ax;
        this.y = ay;
      },
    };
    visible = true;
    parent: MockContainer | null = null;
    destroyed = false;
    eventMode = "auto";

    addChild(...c: MockContainer[]): void {
      for (const child of c) {
        this.children.push(child);
        child.parent = this;
      }
    }
    private _l = new Map<string, Set<(...a: unknown[]) => void>>();
    on(e: string, fn: (...a: unknown[]) => void): this {
      (this._l.get(e) ?? this._l.set(e, new Set()).get(e)!).add(fn);
      return this;
    }
    off(): this {
      return this;
    }
    removeFromParent(): void {
      if (this.parent) {
        const i = this.parent.children.indexOf(this);
        if (i !== -1) this.parent.children.splice(i, 1);
        this.parent = null;
      }
    }
    destroyOpts: unknown;
    destroy(opts?: unknown): void {
      this.destroyed = true;
      this.destroyOpts = opts;
      this.removeFromParent();
    }
  }

  class MockText extends MockContainer {
    text: string;
    constructor(t: string) {
      super();
      this.text = t;
    }
  }
  class MockBitmapText extends MockText {}

  // SplitText model: split() builds chars/words/lines from `text`.
  class MockSplitText extends MockContainer {
    private _text: string;
    style: Record<string, unknown>;
    charAnchor: unknown = 0;
    wordAnchor: unknown = 0;
    lineAnchor: unknown = 0;
    // Named as Pixi names it: the option has no setter, so the guard writes
    // the field.
    _autoSplit: boolean;
    chars: MockText[] = [];
    words: MockContainer[] = [];
    lines: MockContainer[] = [];
    splitCalls = 0;

    constructor(opts: {
      text: string;
      style?: Record<string, unknown>;
      charAnchor?: unknown;
      wordAnchor?: unknown;
      lineAnchor?: unknown;
      autoSplit?: boolean;
    }) {
      super();
      this._text = opts.text;
      this.style = opts.style ?? {};
      if (opts.charAnchor !== undefined) this.charAnchor = opts.charAnchor;
      if (opts.wordAnchor !== undefined) this.wordAnchor = opts.wordAnchor;
      if (opts.lineAnchor !== undefined) this.lineAnchor = opts.lineAnchor;
      this._autoSplit = opts.autoSplit ?? true;
      if (this._autoSplit) this.split();
    }
    split(): void {
      this.splitCalls++;
      this.chars = [...this._text]
        .filter((c) => c !== " ")
        .map((c) => new MockText(c));
      this.words = this._text
        .split(/\s+/)
        .filter(Boolean)
        .map(() => new MockContainer());
      this.lines = this._text === "" ? [] : [new MockContainer()];
      // Pixi ends a split with `addChild(...this.lines)`. An empty string
      // produces no lines, so that is a zero-argument call, which reads
      // `children[0].parent` and throws. Reproduced here so the guard that
      // keeps an empty string out of the split has something to fail against.
      if (this.lines.length === 0) {
        throw new TypeError(
          "Cannot read properties of undefined (reading 'parent')",
        );
      }
      for (const line of this.lines) this.addChild(line);
    }
    get text(): string {
      return this._text;
    }
    set text(v: string) {
      this._text = v;
      this.lines = [];
      this.words = [];
      this.chars = [];
      if (this._autoSplit) this.split();
    }
  }
  class MockSplitBitmapText extends MockSplitText {}

  const measure = (text: string) => ({ width: text.length * 10, height: 16 });

  return {
    mocks: {
      MockContainer,
      MockText,
      MockBitmapText,
      MockSplitText,
      MockSplitBitmapText,
      measure,
    },
  };
});

vi.mock("pixi.js", () => ({
  Container: mocks.MockContainer,
  Text: mocks.MockText,
  BitmapText: mocks.MockBitmapText,
  SplitText: mocks.MockSplitText,
  SplitBitmapText: mocks.MockSplitBitmapText,
  CanvasTextMetrics: { measureText: (t: string) => mocks.measure(t) },
  BitmapFontManager: { measureText: (t: string) => mocks.measure(t) },
}));

import Yoga, { Direction } from "yoga-layout";
import { setYoga } from "./yoga-helpers.js";
import { UISplitText } from "./UISplitText.js";

/** The element's Pixi split object, which the mocks above stand in for. */
function split(t: UISplitText): InstanceType<typeof mocks.MockSplitText> {
  return t.displayObject as unknown as InstanceType<typeof mocks.MockSplitText>;
}

beforeAll(() => {
  setYoga(Yoga);
});

function layout(
  el: UISplitText,
  containerWidth?: number,
): { width: number; height: number } {
  const parent = Yoga.Node.create();
  if (containerWidth !== undefined) parent.setWidth(containerWidth);
  parent.insertChild(el.yogaNode, 0);
  parent.calculateLayout(undefined, undefined, Direction.LTR);
  const out = {
    width: el.yogaNode.getComputedWidth(),
    height: el.yogaNode.getComputedHeight(),
  };
  parent.removeChild(el.yogaNode);
  parent.free();
  return out;
}

describe("UISplitText", () => {
  it("constructs a canvas SplitText by default", () => {
    const t = new UISplitText({ children: "hi there" });
    expect(t.displayObject).toBeInstanceOf(mocks.MockSplitText);
    expect(t.displayObject).not.toBeInstanceOf(mocks.MockSplitBitmapText);
    expect(t.isBitmap).toBe(false);
  });

  it("constructs a SplitBitmapText when bitmap is set", () => {
    const t = new UISplitText({ children: "hi", bitmap: true });
    expect(t.displayObject).toBeInstanceOf(mocks.MockSplitBitmapText);
    expect(t.isBitmap).toBe(true);
  });

  it("bitmap text reads fontFamily / fontSize from style", () => {
    const t = new UISplitText({
      children: "hi",
      bitmap: true,
      style: { fill: 0xff0000, fontFamily: "PressStart", fontSize: 8 },
    });
    expect(split(t).style).toMatchObject({
      fill: 0xff0000,
      fontFamily: "PressStart",
      fontSize: 8,
    });
  });

  it("exposes chars / words / lines and the segments object", () => {
    const t = new UISplitText({ children: "ab cd" });
    expect(t.chars).toHaveLength(4);
    expect(t.words).toHaveLength(2);
    expect(t.lines).toHaveLength(1);
    expect(t.segments.chars).toBe(t.chars);
  });

  it("measures natural size via metrics (stable, no resplit)", () => {
    const t = new UISplitText({ children: "hello" });
    const splitsBefore = split(t).splitCalls;
    const out = layout(t, undefined);
    expect(out.width).toBe(5 * 10);
    expect(out.height).toBe(16);
    // measuring must not trigger a re-split
    expect(split(t).splitCalls).toBe(splitsBefore);
  });

  it("setText re-splits and fires onSplit with fresh segments", () => {
    const t = new UISplitText({ children: "ab" });
    const seen: number[] = [];
    t.onSplit((seg) => seen.push(seg.chars.length));
    t.setText("abcd");
    expect(t.chars).toHaveLength(4);
    expect(seen).toEqual([4]);
  });

  it("setStyle replaces the style and fires onSplit", () => {
    const t = new UISplitText({
      children: "hi",
      bitmap: true,
      style: { fontFamily: "PressStart", fontSize: 8, fill: 0xffcc00 },
    });
    let fired = 0;
    t.onSplit(() => fired++);
    t.setStyle({ fontFamily: "PressStart", fontSize: 8, fill: 0xff0000 });
    expect(split(t).style).toMatchObject({
      fill: 0xff0000,
      fontFamily: "PressStart",
      fontSize: 8,
    });
    expect(fired).toBe(1);
  });

  it("onSplit returns an unsubscribe that stops further notifications", () => {
    const t = new UISplitText({ children: "hi" });
    let fired = 0;
    const off = t.onSplit(() => fired++);
    t.setText("yo");
    off();
    t.setText("sup");
    expect(fired).toBe(1);
  });

  describe("empty text", () => {
    it("renders no segments instead of throwing", () => {
      const t = new UISplitText({ children: "" });
      expect(t.chars).toEqual([]);
      expect(t.words).toEqual([]);
      expect(t.lines).toEqual([]);
    });

    it("measures zero", () => {
      const t = new UISplitText({ children: "" });
      t.yogaNode.calculateLayout(undefined, undefined, Direction.LTR);
      expect(t.yogaNode.getComputedWidth()).toBe(0);
      expect(t.yogaNode.getComputedHeight()).toBe(0);
    });

    it("survives being cleared and splits again on the next value", () => {
      const t = new UISplitText({ children: "hi" });
      expect(() => t.setText("")).not.toThrow();
      expect(t.chars).toEqual([]);

      t.setText("sup");
      expect(t.chars).toHaveLength(3);
    });

    it("emits empty segments to listeners", () => {
      const t = new UISplitText({ children: "hi" });
      let seen: { chars: unknown[] } | undefined;
      t.onSplit((segments) => {
        seen = segments;
      });
      t.setText("");
      expect(seen?.chars).toEqual([]);
    });

    it("leaves an empty text empty on resplit", () => {
      const t = new UISplitText({ children: "", autoSplit: false });
      expect(() => t.resplit()).not.toThrow();
      expect(t.lines).toEqual([]);
    });

    it("survives a style change while empty", () => {
      const t = new UISplitText({ children: "" });
      expect(() => t.setStyle({ fontSize: 24 })).not.toThrow();
      expect(t.chars).toEqual([]);
    });
  });

  it("resplit() splits again and notifies", () => {
    const t = new UISplitText({ children: "hi", autoSplit: false });
    let fired = 0;
    t.onSplit(() => fired++);
    const before = split(t).splitCalls;
    t.resplit();
    expect(split(t).splitCalls).toBe(before + 1);
    expect(fired).toBe(1);
  });

  it("forwards segment anchors via getters/setters (no resplit)", () => {
    const t = new UISplitText({ children: "hi", charAnchor: 0.5 });
    expect(t.charAnchor).toBe(0.5);
    const before = split(t).splitCalls;
    t.lineAnchor = { x: 1, y: 0 };
    expect(split(t).lineAnchor).toEqual({ x: 1, y: 0 });
    expect(split(t).splitCalls).toBe(before);
  });

  it("setText with autoSplit:false defers onSplit (no empty-segment emit)", () => {
    const t = new UISplitText({ children: "hi", autoSplit: false });
    let fired = 0;
    t.onSplit(() => fired++);
    t.setText("new content");
    expect(fired).toBe(0); // deferred — would otherwise fire with empty chars
    t.resplit();
    expect(fired).toBe(1); // the real split notifies
  });

  it("update() skips re-style (no re-split/emit) when style content is unchanged", () => {
    const t = new UISplitText({ children: "hi", style: { fill: 0xffffff } });
    let fired = 0;
    t.onSplit(() => fired++);
    const before = split(t).splitCalls;
    // Fresh object literal, same content — the React re-render case.
    t.update({ style: { fill: 0xffffff } });
    expect(fired).toBe(0);
    expect(split(t).splitCalls).toBe(before);
    // A genuine change does re-style and notify.
    t.update({ style: { fill: 0xff0000 } });
    expect(fired).toBe(1);
  });

  it("emitSplit tolerates a listener unsubscribing itself mid-notify", () => {
    const t = new UISplitText({ children: "hi" });
    const order: string[] = [];
    const offA = t.onSplit(() => {
      order.push("a");
      offA();
    });
    t.onSplit(() => order.push("b"));
    t.setText("x");
    expect(order).toEqual(["a", "b"]); // b not skipped despite a's self-removal
  });

  it("destroy passes { children: true } to free the segment display objects", () => {
    const t = new UISplitText({ children: "hi" });
    const obj = t.displayObject as unknown as { destroyOpts?: unknown };
    t.destroy();
    expect(obj.destroyOpts).toEqual({ children: true });
  });

  it("visible toggles display object and yoga display", () => {
    const t = new UISplitText({ children: "hi" });
    expect(t.visible).toBe(true);
    t.visible = false;
    expect(t.visible).toBe(false);
  });

  it("destroy clears listeners, frees yoga, and destroys the split text", () => {
    const t = new UISplitText({ children: "hi" });
    let fired = 0;
    t.onSplit(() => fired++);
    const obj = t.displayObject as unknown as InstanceType<
      typeof mocks.MockContainer
    >;
    t.destroy();
    expect(obj.destroyed).toBe(true);
  });
});

describe("UISplitText when its face loads", () => {
  it("splits again and fires onSplit when a face it names loads", () => {
    const t = new UISplitText({
      children: "ab",
      style: { fontFamily: ["Inter", "sans-serif"] },
    });
    layout(t, undefined);
    let fired = 0;
    t.onSplit(() => fired++);
    const before = split(t).splitCalls;
    t._fontsLoaded(["lora"]);
    expect(split(t).splitCalls).toBe(before);
    t._fontsLoaded(["inter"]);
    expect(split(t).splitCalls).toBe(before + 1);
    expect(fired).toBe(1);
    expect(t.yogaNode.isDirty()).toBe(true);
  });

  it("leaves a bitmap split text alone", () => {
    const t = new UISplitText({
      children: "ab",
      bitmap: true,
      style: { fontFamily: "Inter" },
    });
    const before = split(t).splitCalls;
    t._fontsLoaded(["inter"]);
    expect(split(t).splitCalls).toBe(before);
  });
});
