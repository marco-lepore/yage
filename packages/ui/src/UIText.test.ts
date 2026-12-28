import {
  describe,
  it,
  expect,
  vi,
  beforeAll,
  beforeEach,
  afterEach,
} from "vitest";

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

    addChild(child: MockContainer): MockContainer {
      this.children.push(child);
      child.parent = this;
      return child;
    }

    private _listeners = new Map<string, Set<(...args: unknown[]) => void>>();
    on(event: string, fn: (...args: unknown[]) => void): this {
      if (!this._listeners.has(event)) this._listeners.set(event, new Set());
      this._listeners.get(event)!.add(fn);
      return this;
    }
    emit(event: string, ...args: unknown[]): void {
      for (const fn of this._listeners.get(event) ?? []) fn(...args);
    }

    removeFromParent(): void {
      if (this.parent) {
        const idx = this.parent.children.indexOf(this);
        if (idx !== -1) this.parent.children.splice(idx, 1);
        this.parent = null;
      }
    }

    destroy(): void {
      this.destroyed = true;
      this.removeFromParent();
    }
  }

  /**
   * Text measurement model: each character is `charWidth` wide. `wordWrap`
   * does a simple greedy word break on spaces — enough to exercise the wrap
   * path without depending on Pixi's real layout engine.
   */
  class MockText extends MockContainer {
    private _text = "";
    style: {
      wordWrap?: boolean;
      wordWrapWidth?: number;
      [k: string]: unknown;
    };
    static charWidth = 10;
    static lineHeight = 16;

    resolution: number | undefined;

    constructor(opts?: {
      text?: string;
      style?: Record<string, unknown>;
      resolution?: number;
    }) {
      super();
      this.style = opts?.style ?? {};
      this._text = opts?.text ?? "";
      this.resolution = opts?.resolution;
    }

    get text(): string {
      return this._text;
    }

    set text(v: string) {
      this._text = v;
    }

    get width(): number {
      if (this.style.wordWrap && this.style.wordWrapWidth) {
        const lines = this.wrappedLines(this.style.wordWrapWidth);
        return Math.max(0, ...lines.map((l) => l.length * MockText.charWidth));
      }
      return this._text.length * MockText.charWidth;
    }

    get height(): number {
      if (this.style.wordWrap && this.style.wordWrapWidth) {
        const lines = this.wrappedLines(this.style.wordWrapWidth);
        return Math.max(1, lines.length) * MockText.lineHeight;
      }
      return MockText.lineHeight;
    }

    private wrappedLines(maxWidth: number): string[] {
      const charsPerLine = Math.max(
        1,
        Math.floor(maxWidth / MockText.charWidth),
      );
      const words = this._text.split(" ");
      const out: string[] = [];
      let current = "";
      for (const w of words) {
        const candidate = current ? `${current} ${w}` : w;
        if (candidate.length <= charsPerLine) {
          current = candidate;
        } else {
          if (current) out.push(current);
          current = w;
        }
      }
      if (current) out.push(current);
      return out.length === 0 ? [""] : out;
    }
  }

  // Distinct subclass so tests can assert which Pixi class was constructed;
  // inherits MockText's measurement model so the wrap / truncate paths
  // exercise identically under a bitmap font.
  class MockBitmapText extends MockText {}

  return { mocks: { MockContainer, MockText, MockBitmapText } };
});

vi.mock("pixi.js", () => ({
  Container: mocks.MockContainer,
  Text: mocks.MockText,
  BitmapText: mocks.MockBitmapText,
  CanvasTextMetrics: {
    graphemeSegmenter: (s: string) =>
      Array.from(new Intl.Segmenter().segment(s), ({ segment }) => segment),
  },
}));

import Yoga, { Align, Direction, FlexDirection } from "yoga-layout";
vi.mock(import("@yagejs/renderer"), async (importOriginal) => ({
  ...(await importOriginal()),
  fitText: vi.fn(),
}));

import { fitText, setDefaultTextStyle } from "@yagejs/renderer";
import { setYoga } from "./yoga-helpers.js";
import { setUIDefaultTextStyle } from "./text-defaults.js";
import { UIText } from "./UIText.js";

beforeAll(() => {
  setYoga(Yoga);
});

afterEach(() => {
  setDefaultTextStyle(undefined);
  setUIDefaultTextStyle(undefined);
  vi.restoreAllMocks();
});

/**
 * Compute layout for a UIText constrained inside a parent with `containerWidth`.
 * Returns the text node's computed width/height.
 */
function layoutInContainer(
  text: UIText,
  containerWidth: number | undefined,
): { width: number; height: number } {
  const parent = Yoga.Node.create();
  if (containerWidth !== undefined) parent.setWidth(containerWidth);
  parent.insertChild(text.yogaNode, 0);
  parent.calculateLayout(undefined, undefined, Direction.LTR);
  const out = {
    width: text.yogaNode.getComputedWidth(),
    height: text.yogaNode.getComputedHeight(),
  };
  parent.removeChild(text.yogaNode);
  parent.free();
  return out;
}

function renderedText(t: UIText): string {
  // The UIText keeps a private `text: Text` field — read it via the
  // measurement-visible side effect on the mock.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return ((t as any).text as { text: string }).text;
}

describe("UIText.measure", () => {
  it("short string fits intrinsic width", () => {
    const t = new UIText({ children: "hi" });
    const out = layoutInContainer(t, undefined);
    expect(out.width).toBe(2 * 10); // "hi" * charWidth
    expect(out.height).toBe(16);
  });

  it("long string wraps to container width when bounded", () => {
    const t = new UIText({ children: "the quick brown fox jumps" });
    const out = layoutInContainer(t, 100);
    expect(out.height).toBeGreaterThan(16); // wrapped to multiple lines
    expect(out.width).toBeLessThanOrEqual(100);
  });

  it('truncate: "ellipsis" produces a single ellipsis-terminated line', () => {
    const t = new UIText({
      children: "this string is far too long for the slot",
      truncate: "ellipsis",
    });
    const out = layoutInContainer(t, 80);
    expect(out.height).toBe(16); // single line
    const rendered = renderedText(t);
    expect(rendered.endsWith("…")).toBe(true);
    expect(out.width).toBeLessThanOrEqual(80);
  });

  it('truncate: "clip" cuts the text at the slot edge without an ellipsis suffix', () => {
    const t = new UIText({
      children: "loooong unbroken string",
      truncate: "clip",
    });
    // Intrinsic is 23 * 10 = 230px; the rendered text substrings to fit
    // the slot so neither the slot nor the rendered pixels overflow.
    const out = layoutInContainer(t, 50);
    expect(out.height).toBe(16);
    expect(out.width).toBeLessThanOrEqual(50);
    const rendered = renderedText(t);
    expect(rendered.endsWith("…")).toBe(false);
    expect("loooong unbroken string".startsWith(rendered)).toBe(true);
    expect(rendered.length).toBeGreaterThan(0);
  });

  it('truncate: "clip" leaves a fitting string untouched', () => {
    const t = new UIText({
      children: "short",
      truncate: "clip",
    });
    layoutInContainer(t, 200);
    expect(renderedText(t)).toBe("short");
  });

  it("update({ truncate: undefined }) restores wrap behavior", () => {
    const t = new UIText({
      children: "the quick brown fox jumps",
      truncate: "ellipsis",
    });
    layoutInContainer(t, 80);
    expect(renderedText(t).endsWith("…")).toBe(true);

    t.update({ truncate: undefined });
    const out = layoutInContainer(t, 100);
    expect(out.height).toBeGreaterThan(16); // wrapped again
    expect(renderedText(t)).toBe("the quick brown fox jumps");
  });
});

describe("UIText in a flex row", () => {
  it("keeps its size and overflows the row by default (Yoga's flexShrink: 0)", () => {
    // A Text next to a fixed-size sibling in a 200px row. With Yoga's raw
    // flexShrink: 0 default the text keeps its natural single-line width and
    // spills past the row — wrapping is opt-in (next test).
    const root = Yoga.Node.create();
    root.setFlexDirection(FlexDirection.Row);
    root.setWidth(200);

    const icon = Yoga.Node.create();
    icon.setWidth(40);
    icon.setHeight(40);
    root.insertChild(icon, 0);

    const text = new UIText({ children: "the quick brown fox jumps over" });
    root.insertChild(text.yogaNode, 1);

    root.calculateLayout(200, undefined, Direction.LTR);

    const right =
      text.yogaNode.getComputedLeft() + text.yogaNode.getComputedWidth();
    expect(right).toBeGreaterThan(200); // spills past the row

    root.removeChild(text.yogaNode);
    root.free();
  });

  it("shrinks and wraps inside the row when given flexShrink: 1", () => {
    // The issue's repro, fixed by opting in: the text gives the space back to
    // the icon, wraps to multiple lines, and stays inside the 200px box.
    const root = Yoga.Node.create();
    root.setFlexDirection(FlexDirection.Row);
    root.setWidth(200);

    const icon = Yoga.Node.create();
    icon.setWidth(40);
    icon.setHeight(40);
    root.insertChild(icon, 0);

    const text = new UIText({
      children: "the quick brown fox jumps over",
      flexShrink: 1,
    });
    root.insertChild(text.yogaNode, 1);

    root.calculateLayout(200, undefined, Direction.LTR);

    const right =
      text.yogaNode.getComputedLeft() + text.yogaNode.getComputedWidth();
    expect(right).toBeLessThanOrEqual(200); // no overflow past the row
    expect(text.yogaNode.getComputedHeight()).toBeGreaterThan(16); // wrapped

    root.removeChild(text.yogaNode);
    root.free();
  });
});

/** Read the private underlying pixi text object the UIText constructed. */
function textObject(t: UIText): {
  style: Record<string, unknown>;
  resolution: number | undefined;
} {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return (t as any).text;
}

describe("UIText bitmap + resolution", () => {
  it("constructs a canvas Text by default", () => {
    const t = new UIText({ children: "hi" });
    expect(textObject(t)).toBeInstanceOf(mocks.MockText);
    expect(textObject(t)).not.toBeInstanceOf(mocks.MockBitmapText);
  });

  it("constructs a BitmapText when bitmap: true", () => {
    const t = new UIText({ children: "hi", bitmap: true });
    expect(textObject(t)).toBeInstanceOf(mocks.MockBitmapText);
  });

  it("bitmap text reads fontFamily / fontSize from style", () => {
    const t = new UIText({
      children: "hi",
      style: { fill: 0x00ff00, fontFamily: "PressStart", fontSize: 8 },
      bitmap: true,
    });
    expect(textObject(t)).toBeInstanceOf(mocks.MockBitmapText);
    expect(textObject(t).style).toMatchObject({
      fill: 0x00ff00,
      fontFamily: "PressStart",
      fontSize: 8,
    });
  });

  it("mergeStyle keeps the existing font/size on an imperative recolour", () => {
    const t = new UIText({
      children: "score",
      style: { fontFamily: "PressStart", fontSize: 8, fill: 0xffcc00 },
      bitmap: true,
    });
    t.mergeStyle({ fill: 0xff0000 });
    expect(textObject(t).style).toMatchObject({
      fill: 0xff0000,
      fontFamily: "PressStart",
      fontSize: 8,
    });
  });

  it("update({ style }) replaces — React passes the full style each render", () => {
    const t = new UIText({
      children: "score",
      bitmap: true,
      style: { fontFamily: "PressStart", fontSize: 8, fill: 0xffffff },
    });
    t.update({
      style: { fontFamily: "PressStart", fontSize: 8, fill: 0x0000ff },
    });
    expect(textObject(t).style).toMatchObject({
      fontFamily: "PressStart",
      fontSize: 8,
      fill: 0x0000ff,
    });
  });

  it("honors PR #67 wrap semantics under a bitmap font", () => {
    const t = new UIText({
      children: "the quick brown fox jumps",
      bitmap: true,
    });
    const out = layoutInContainer(t, 100);
    expect(out.height).toBeGreaterThan(16); // wrapped to multiple lines
    expect(out.width).toBeLessThanOrEqual(100);
  });

  it("honors truncate: ellipsis under a bitmap font", () => {
    const t = new UIText({
      children: "this string is far too long for the slot",
      bitmap: true,
      truncate: "ellipsis",
    });
    const out = layoutInContainer(t, 80);
    expect(out.height).toBe(16); // single line
    expect(renderedText(t).endsWith("…")).toBe(true);
    expect(out.width).toBeLessThanOrEqual(80);
  });

  it("forwards resolution to a canvas Text", () => {
    const t = new UIText({ children: "hi", resolution: 4 });
    expect(textObject(t).resolution).toBe(4);
  });

  it("does NOT forward resolution to a BitmapText", () => {
    const t = new UIText({ children: "hi", bitmap: true, resolution: 4 });
    expect(textObject(t)).toBeInstanceOf(mocks.MockBitmapText);
    expect(textObject(t).resolution).toBeUndefined();
  });

  it("warns (and keeps the constructed class) when update() changes bitmap", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const t = new UIText({ children: "hi" });
    expect(textObject(t)).not.toBeInstanceOf(mocks.MockBitmapText);

    t.update({ bitmap: true });

    // Construction-only: the underlying Pixi class does not change…
    expect(textObject(t)).toBeInstanceOf(mocks.MockText);
    expect(textObject(t)).not.toBeInstanceOf(mocks.MockBitmapText);
    // …but the dropped change is surfaced rather than silently ignored.
    expect(warn).toHaveBeenCalledWith(
      expect.stringContaining("construction-only"),
    );
    warn.mockRestore();
  });

  it("warns when update() changes resolution", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const t = new UIText({ children: "hi", resolution: 1 });
    t.update({ resolution: 2 });
    expect(warn).toHaveBeenCalledWith(
      expect.stringContaining("construction-only"),
    );
    warn.mockRestore();
  });

  it("does not warn when update() repeats the same bitmap value", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const t = new UIText({ children: "hi", bitmap: true });
    t.update({ bitmap: true, children: "ho" });
    expect(warn).not.toHaveBeenCalled();
    warn.mockRestore();
  });

  it("does not warn when update() passes bitmap: false to a non-bitmap text", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    // No `bitmap` at construction (_bitmap === undefined); the reconciler
    // mounts <Text bitmap={false}>. Both mean canvas text — no warn.
    const t = new UIText({ children: "hi" });
    t.update({ bitmap: false });
    expect(warn).not.toHaveBeenCalled();
    warn.mockRestore();
  });

  it("decouples the cached style snapshot from the caller's object", () => {
    // Caller mutates their style object after construction. The cached
    // snapshot must be a copy, so a later mergeStyle() patches over the
    // constructed values, not the mutated reference.
    const style: { fill: number; fontFamily?: string } = { fill: 0xffffff };
    const t = new UIText({ children: "hi", bitmap: true, style });
    style.fill = 0x000000;
    style.fontFamily = "B";
    t.mergeStyle({ fontSize: 8 });
    expect(textObject(t).style).toMatchObject({ fill: 0xffffff, fontSize: 8 });
    expect(textObject(t).style.fontFamily).not.toBe("B");
  });
});

describe("UIText default text style", () => {
  it("layers the UI default over the renderer default; per-text wins", () => {
    setDefaultTextStyle({
      fontFamily: "Renderer",
      fill: 0x111111,
      fontSize: 10,
    });
    setUIDefaultTextStyle({ fontFamily: "UI", fontSize: 14 });
    const t = new UIText({ children: "hi", style: { fill: 0xff0000 } });
    expect(textObject(t).style).toMatchObject({
      fontFamily: "UI", // UI default beats renderer default
      fill: 0xff0000, // per-text beats both
      fontSize: 14,
    });
  });

  it("keeps the UI default under a recolour via setStyle", () => {
    setUIDefaultTextStyle({ fontFamily: "UI" });
    const t = new UIText({ children: "hi", style: { fill: 0xff0000 } });
    t.setStyle({ fill: 0x00ff00 });
    expect(textObject(t).style).toMatchObject({
      fontFamily: "UI",
      fill: 0x00ff00,
    });
  });
});

describe("UIText bitmap-in-style warning", () => {
  it("warns when `bitmap` is nested inside `style`", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    new UIText({
      children: "hi",
      // Mistake: bitmap folded into style instead of a sibling prop.
      style: { fill: 0xffffff, bitmap: true } as never,
    });
    expect(warn).toHaveBeenCalledWith(
      expect.stringContaining("`bitmap` was found inside `style`"),
    );
  });

  it("warns when `bitmap` is nested in style on the setStyle path", () => {
    const t = new UIText({ children: "hi" });
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    t.setStyle({ fill: 0xff0000, bitmap: true } as never);
    expect(warn).toHaveBeenCalledWith(
      expect.stringContaining("`bitmap` was found inside `style`"),
    );
  });

  describe("wrapping with both axes pinned", () => {
    /** The Pixi text object behind a UIText. */
    function pixiText(t: UIText): { style: Record<string, unknown> } {
      return t.displayObject as unknown as { style: Record<string, unknown> };
    }

    function layout(t: UIText): void {
      t.yogaNode.calculateLayout(undefined, undefined, Direction.LTR);
      t.applyLayout?.();
    }

    it("wraps a text given both a width and a height", () => {
      // Yoga calls no measure function when both axes are definite, and the
      // measure callback is the only other place wrap is switched on.
      const t = new UIText({
        children: "one two three four five",
        width: 60,
        height: 80,
      });
      layout(t);

      expect(pixiText(t).style.wordWrap).toBe(true);
      expect(pixiText(t).style.wordWrapWidth).toBe(60);
    });

    it("truncates a truncating text onto one line", () => {
      const source = "one two three four five";
      const t = new UIText({
        children: source,
        width: 60,
        height: 20,
        truncate: "ellipsis",
      });
      layout(t);

      expect(pixiText(t).style.wordWrap).toBe(false);
      expect(renderedText(t)).not.toBe(source);
      expect(renderedText(t).endsWith("\u2026")).toBe(true);
    });

    it("re-truncates after the text changes", () => {
      const t = new UIText({
        children: "one two three four five",
        width: 60,
        height: 20,
        truncate: "ellipsis",
      });
      layout(t);
      const next = "a completely different label";
      t.update({ children: next });
      layout(t);

      expect(renderedText(t)).not.toBe(next);
      expect(renderedText(t).endsWith("\u2026")).toBe(true);
    });

    it("wraps again after the style is replaced", () => {
      const t = new UIText({
        children: "one two three four five",
        width: 60,
        height: 80,
      });
      layout(t);
      // A full style replace drops the wrap the layout pass had switched on.
      t.setStyle({ fill: 0xff0000 });
      layout(t);

      expect(pixiText(t).style.wordWrap).toBe(true);
      expect(pixiText(t).style.wordWrapWidth).toBe(60);
    });

    it("wraps again after truncation is turned on and back off", () => {
      const t = new UIText({
        children: "one two three four five",
        width: 60,
        height: 80,
      });
      layout(t);
      t.update({ truncate: "ellipsis" });
      layout(t);
      t.update({ truncate: undefined });
      layout(t);

      expect(pixiText(t).style.wordWrap).toBe(true);
      expect(pixiText(t).style.wordWrapWidth).toBe(60);
      expect(renderedText(t)).toBe("one two three four five");
    });

    it("follows a width change", () => {
      const t = new UIText({
        children: "one two three",
        width: 60,
        height: 80,
      });
      layout(t);
      t.update({ width: 90 });
      layout(t);

      expect(pixiText(t).style.wordWrapWidth).toBe(90);
    });
  });

  describe("wrapping with one axis pinned inside a stretching parent", () => {
    /** The Pixi text object behind a UIText. */
    function pixiText(t: UIText): { style: Record<string, unknown> } {
      return t.displayObject as unknown as { style: Record<string, unknown> };
    }

    /**
     * Lay the text out as the only child of a parent that stretches it on the
     * cross axis, which is what a plain panel does. Yoga measures a node only
     * when an axis is left to measure, so a pinned main axis plus a stretched
     * cross axis calls no measure function at all.
     */
    function layoutInStretchingParent(
      t: UIText,
      direction: number,
      parentWidth: number,
      parentHeight: number,
    ): number {
      const parent = Yoga.Node.create();
      parent.setFlexDirection(direction);
      parent.setWidth(parentWidth);
      parent.setHeight(parentHeight);
      parent.insertChild(t.yogaNode, 0);
      parent.calculateLayout(undefined, undefined, Direction.LTR);
      t.applyLayout?.();
      const width = t.yogaNode.getComputedWidth();
      parent.removeChild(t.yogaNode);
      parent.free();
      return width;
    }

    it("wraps a text given only a height in a column parent", () => {
      const t = new UIText({ children: "one two three four five", height: 40 });
      const width = layoutInStretchingParent(t, FlexDirection.Column, 60, 200);

      // The parent stretched the text across its width, so Yoga had nothing
      // left to measure.
      expect(width).toBe(60);
      expect(pixiText(t).style.wordWrap).toBe(true);
      expect(pixiText(t).style.wordWrapWidth).toBe(60);
    });

    it("wraps a text given only a width in a row parent", () => {
      const t = new UIText({ children: "one two three four five", width: 60 });
      layoutInStretchingParent(t, FlexDirection.Row, 200, 40);

      expect(pixiText(t).style.wordWrap).toBe(true);
      expect(pixiText(t).style.wordWrapWidth).toBe(60);
    });

    it("truncates a text given only a height in a column parent", () => {
      const source = "one two three four five";
      const t = new UIText({
        children: source,
        height: 20,
        truncate: "ellipsis",
      });
      layoutInStretchingParent(t, FlexDirection.Column, 60, 200);

      expect(pixiText(t).style.wordWrap).toBe(false);
      expect(renderedText(t)).not.toBe(source);
      expect(renderedText(t).endsWith("\u2026")).toBe(true);
    });

    it("truncates a text given only a width in a row parent", () => {
      const source = "one two three four five";
      const t = new UIText({
        children: source,
        width: 60,
        truncate: "ellipsis",
      });
      layoutInStretchingParent(t, FlexDirection.Row, 200, 20);

      expect(pixiText(t).style.wordWrap).toBe(false);
      expect(renderedText(t)).not.toBe(source);
      expect(renderedText(t).endsWith("\u2026")).toBe(true);
    });

    it("renders nothing for a clipped text in a zero-width slot", () => {
      const t = new UIText({
        children: "one two three four five",
        width: 0,
        truncate: "clip",
      });
      layoutInStretchingParent(t, FlexDirection.Row, 200, 20);

      expect(renderedText(t)).toBe("");
    });

    it("renders only the suffix for an ellipsis text in a zero-width slot", () => {
      const t = new UIText({
        children: "one two three four five",
        width: 0,
        truncate: "ellipsis",
      });
      layoutInStretchingParent(t, FlexDirection.Row, 200, 20);

      expect(renderedText(t)).toBe("\u2026");
    });

    it("leaves the wrap the measure callback chose alone", () => {
      // A measured text is wrapped from inside the callback. The layout pass
      // must not then rewrite the flag from the computed width, which is the
      // constraint the callback already honoured.
      const t = new UIText({ children: "one two three four five" });
      const parent = Yoga.Node.create();
      parent.setFlexDirection(FlexDirection.Column);
      parent.setAlignItems(Align.FlexStart);
      parent.setWidth(200);
      parent.setHeight(200);
      parent.insertChild(t.yogaNode, 0);
      parent.calculateLayout(undefined, undefined, Direction.LTR);
      t.applyLayout?.();
      const wrapWidth = pixiText(t).style.wordWrapWidth;

      // A second pass with nothing dirty: Yoga reuses its cached layout and
      // calls no measure function.
      parent.calculateLayout(undefined, undefined, Direction.LTR);
      t.applyLayout?.();

      expect(pixiText(t).style.wordWrapWidth).toBe(wrapWidth);
      parent.removeChild(t.yogaNode);
      parent.free();
    });
  });

  describe("truncateWith", () => {
    it("appends the string the caller asked for", () => {
      const t = new UIText({
        children: "a long enough label",
        width: 60,
        truncate: "ellipsis",
        truncateWith: "...",
      });
      t.yogaNode.calculateLayout(undefined, undefined, Direction.LTR);

      const rendered = (t.displayObject as unknown as { text: string }).text;
      expect(rendered.endsWith("...")).toBe(true);
    });

    it("defaults to the ellipsis character", () => {
      const t = new UIText({
        children: "a long enough label",
        width: 60,
        truncate: "ellipsis",
      });
      t.yogaNode.calculateLayout(undefined, undefined, Direction.LTR);

      const rendered = (t.displayObject as unknown as { text: string }).text;
      expect(rendered.endsWith("\u2026")).toBe(true);
    });

    it("re-truncates when the string changes", () => {
      const t = new UIText({
        children: "a long enough label",
        width: 60,
        truncate: "ellipsis",
      });
      t.yogaNode.calculateLayout(undefined, undefined, Direction.LTR);
      t.update({ truncateWith: "..." });
      t.yogaNode.calculateLayout(undefined, undefined, Direction.LTR);

      const rendered = (t.displayObject as unknown as { text: string }).text;
      expect(rendered.endsWith("...")).toBe(true);
    });

    it("keeps the applied truncation when the string is unchanged", () => {
      // The React reconciler hands an element every current prop on each
      // commit, so the suffix in force arrives on every re-render.
      const t = new UIText({
        children: "a long enough label",
        width: 60,
        truncate: "ellipsis",
        truncateWith: "...",
      });
      t.yogaNode.calculateLayout(undefined, undefined, Direction.LTR);
      const truncated = (t.displayObject as unknown as { text: string }).text;
      expect(truncated).not.toBe("a long enough label");

      t.update({ truncateWith: "..." });

      const rendered = (t.displayObject as unknown as { text: string }).text;
      expect(rendered).toBe(truncated);
    });

    it("restores the default ellipsis when the string is dropped", () => {
      const t = new UIText({
        children: "a long enough label",
        width: 60,
        truncate: "ellipsis",
        truncateWith: "...",
      });
      t.yogaNode.calculateLayout(undefined, undefined, Direction.LTR);

      t.update({ truncateWith: undefined });
      t.yogaNode.calculateLayout(undefined, undefined, Direction.LTR);

      const rendered = (t.displayObject as unknown as { text: string }).text;
      expect(rendered.endsWith("…")).toBe(true);
    });
  });

  it("does not warn for a correct sibling bitmap prop", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    new UIText({ children: "hi", bitmap: true, style: { fill: 0xffffff } });
    expect(warn).not.toHaveBeenCalledWith(
      expect.stringContaining("`bitmap` was found inside `style`"),
    );
  });
});

describe("UIText when its face loads", () => {
  afterEach(() => {
    mocks.MockText.charWidth = 10;
  });

  it("measures the text again when a face it names loads", () => {
    const t = new UIText({
      children: "hello",
      style: { fontFamily: ["Inter", "sans-serif"] },
    });
    const parent = Yoga.Node.create();
    parent.insertChild(t.yogaNode, 0);
    parent.calculateLayout(undefined, undefined, Direction.LTR);
    expect(t.yogaNode.getComputedWidth()).toBe(50);

    // The loaded face is wider than the fallback the first layout used.
    mocks.MockText.charWidth = 14;
    t._fontsLoaded(["lora"]);
    expect(t.yogaNode.isDirty()).toBe(false);
    t._fontsLoaded(["inter"]);
    expect(t.yogaNode.isDirty()).toBe(true);
    parent.calculateLayout(undefined, undefined, Direction.LTR);
    expect(t.yogaNode.getComputedWidth()).toBe(70);

    parent.removeChild(t.yogaNode);
    parent.free();
    t.destroy();
  });

  it("cuts a truncated text again from its full source", () => {
    const t = new UIText({
      children: "abcdefghij",
      style: { fontFamily: "Inter" },
      truncate: "ellipsis",
      truncateWith: ".",
    });
    layoutInContainer(t, 60);
    expect(renderedText(t)).toBe("abcde.");

    mocks.MockText.charWidth = 20;
    t._fontsLoaded(["inter"]);
    layoutInContainer(t, 60);
    expect(renderedText(t)).toBe("ab.");
    t.destroy();
  });

  it("ignores the face once destroyed", () => {
    const t = new UIText({ children: "hello", style: { fontFamily: "Inter" } });
    t.destroy();
    expect(() => t._fontsLoaded(["inter"])).not.toThrow();
  });

  it("leaves a bitmap text alone", () => {
    const t = new UIText({
      children: "hello",
      bitmap: true,
      style: { fontFamily: "Inter" },
    });
    layoutInContainer(t, undefined);
    t._fontsLoaded(["inter"]);
    expect(t.yogaNode.isDirty()).toBe(false);
    t.destroy();
  });
});

describe("UIText fitting", () => {
  const fit = { minFontSize: 10, maxFontSize: 20 };
  const measure = vi.mocked(fitText);
  beforeEach(() => {
    measure.mockReset();
    // Deterministic single-line measurements. The renderer tests cover
    // actual reflow, here we exercise the Yoga constraints and invalidation.
    measure.mockImplementation((text, options) => {
      const lines = text.split(/\r\n?|\n/);
      const capacity =
        lines.length > (options.maxLines ?? Infinity)
          ? 0
          : Math.floor(
              Math.min(
                options.maxWidth / text.length,
                options.maxHeight ?? Infinity,
              ),
            );
      const fontSize = Math.max(
        options.minFontSize,
        Math.min(capacity, options.maxFontSize),
      );
      return {
        width: text.length * fontSize,
        height: fontSize * lines.length,
        lineCount: lines.length,
        style: {
          ...options.style,
          fontSize,
          wordWrap: options.maxLines !== 1,
          wordWrapWidth: options.maxWidth,
        },
        fontSize,
        overflow: capacity < options.minFontSize,
      };
    });
  });
  function layout(t: UIText): void {
    t.yogaNode.calculateLayout(undefined, undefined, Direction.LTR);
    t.applyLayout();
  }

  it("uses the final box on both axes and reuses an unchanged result", () => {
    const t = new UIText({
      children: "1234",
      width: 60,
      height: 24,
      fit,
      style: { fontSize: 18 },
    });
    layout(t);
    expect(t.fitResult?.fontSize).toBe(15);
    t.update({ fit: { ...fit }, style: { fontSize: 18 }, children: "1234" });
    layout(t);
    expect(measure).toHaveBeenCalledTimes(1);
    t.update({ height: 12 });
    layout(t);
    expect(t.fitResult?.fontSize).toBe(12);
    t.update({ width: 100, height: 30 });
    layout(t);
    expect(t.fitResult?.fontSize).toBe(20);
    t.update({ fit: undefined });
    layout(t);
    expect(t.fitResult).toBeUndefined();
    expect(
      (t.displayObject as unknown as { style: { fontSize: number } }).style
        .fontSize,
    ).toBe(18);
    t.destroy();
  });

  it.each([
    ["A\nB", "ellipsis", "A…"],
    ["A\r\nB", "clip", "A"],
    ["\nB", "ellipsis", "…"],
    ["1234567890\nB", "ellipsis", "123456789…"],
  ] as const)(
    "truncates %j to one line with %s",
    (source, truncate, expected) => {
      const t = new UIText({
        children: source,
        width: 100,
        height: 10,
        fit,
        truncate,
      });
      layout(t);
      expect(t.fitResult?.overflow).toBe(true);
      expect(renderedText(t)).toBe(expected);
      t.update({ truncate: undefined });
      layout(t);
      expect(renderedText(t)).toBe(source);
      t.destroy();
    },
  );

  it.each([
    ["A🔥BC", 30, "A…"],
    ["A👨‍👩‍👧‍👦BC", 60, "A…"],
    ["Ae\u0301BC", 30, "A…"],
    ["Ae\u0301BC", 40, "Ae\u0301…"],
  ] as const)(
    "keeps graphemes intact in %j at %i px",
    (source, width, expected) => {
      const t = new UIText({
        children: source,
        width,
        height: 10,
        fit,
        truncate: "ellipsis",
      });
      layout(t);
      expect(renderedText(t)).toBe(expected);
      t.destroy();
    },
  );

  it("refits from the full source after truncation, text edits and font load", () => {
    const t = new UIText({
      children: "123456",
      fit,
      width: 40,
      height: 20,
      style: { fontFamily: "Inter" },
      truncate: "ellipsis",
    });
    layout(t);
    expect(t.fitResult?.overflow).toBe(true);
    expect(renderedText(t)).toBe("123…");
    expect(measure).toHaveBeenCalledWith(
      "123456",
      expect.objectContaining({ maxLines: 1 }),
    );
    t.update({ width: 80 });
    layout(t);
    expect(renderedText(t)).toBe("123456");
    expect(t.fitResult?.fontSize).toBe(13);
    t.setText("123");
    layout(t);
    expect(t.fitResult?.fontSize).toBe(20);
    t._fontsLoaded(["inter"]);
    layout(t);
    expect(measure).toHaveBeenCalledTimes(4);
    t.destroy();
  });

  it("receives UI defaults and bitmap choice in an auto-height label", () => {
    setUIDefaultTextStyle({ fontFamily: "Pixel", fill: 0x112233 });
    const t = new UIText({
      children: "abcd",
      bitmap: true,
      style: { fill: 0xffffff },
      fit,
    });
    layoutInContainer(t, 60);
    expect(measure).toHaveBeenCalledWith(
      "abcd",
      expect.objectContaining({
        bitmap: true,
        maxWidth: 60,
        style: { fontFamily: "Pixel", fill: 0xffffff },
      }),
    );
    expect(t.fitResult?.fontSize).toBe(15);
    t.destroy();
  });

  it("rejects invalid limits before changing the source", () => {
    const t = new UIText({ children: "abc" });
    expect(() =>
      t.update({ children: "new", fit: { ...fit, minFontSize: 30 } }),
    ).toThrow(/fitText/);
    expect(renderedText(t)).toBe("abc");
    t.destroy();
  });
});
