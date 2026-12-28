import { afterEach, describe, expect, it, vi } from "vitest";

// Mock just the pixi text-metrics surface `measureWrappedText` touches. The
// canvas path can't run under the node test env (no DOM canvas), so we model
// pixi's canvas metrics deterministically: (8 + letterSpacing)px/char (10px for
// a bold weight), plus the stroke width. Wrapping is greedy per space-separated
// word; a word wider than the line stays whole unless `breakWords` is set, in
// which case lines break at any character (lines = ceil(chars / perLine)).
// The bitmap path models pixi's base-measurement units: a 100px base atlas with
// 50-unit glyphs and a 120-unit line height; `measureWrappedText` is expected
// to multiply the returned layout by its `scale` (fontSize / 100).
//
// `measureWrappedText` reuses ONE mutable TextStyle across calls (pixi metrics
// caches key on style identity), so the mock TextStyle is a plain property bag
// seeded from `defaultTextStyle` — leftover-field bugs between calls show up as
// wrong measurements here.
vi.mock("pixi.js", () => {
  class TextStyle {
    static defaultTextStyle: Record<string, unknown> = {
      align: "left",
      breakWords: false,
      dropShadow: null,
      fill: "black",
      fontFamily: "Arial",
      fontSize: 26,
      fontStyle: "normal",
      fontVariant: "normal",
      fontWeight: "normal",
      leading: 0,
      letterSpacing: 0,
      lineHeight: 0,
      padding: 0,
      stroke: null,
      textBaseline: "alphabetic",
      trim: false,
      whiteSpace: "pre",
      wordWrap: false,
      wordWrapWidth: 100,
    };

    static instances = 0;

    [key: string]: unknown;

    constructor(o: Record<string, unknown> = {}) {
      TextStyle.instances += 1;
      Object.assign(this, TextStyle.defaultTextStyle, o);
      // Pixi's metrics caches key on `styleKey` = `${uid}-${tick}`. Its
      // setters bump the tick on a changed value, and the `stroke`, `fill`
      // and `dropShadow` setters bump it on every write, since they replace
      // the value they are given.
      const uid = TextStyle.instances;
      let tick = 0;
      return new Proxy(this, {
        get(target, key) {
          if (key === "styleKey") return `${uid}-${tick}`;
          return target[key as string];
        },
        set(target, key, value) {
          const k = key as string;
          if (
            k === "stroke" ||
            k === "fill" ||
            k === "dropShadow" ||
            target[k] !== value
          ) {
            tick += 1;
          }
          target[k] = value;
          return true;
        },
      });
    }
  }
  type StyleBag = InstanceType<typeof TextStyle>;
  const wrapModel = (
    text: string,
    charW: number,
    wrap: boolean,
    wrapWidth: number,
  ) => {
    const perLine = wrap
      ? Math.max(1, Math.floor(wrapWidth / charW))
      : Number.MAX_SAFE_INTEGER;
    const lineCount = wrap ? Math.max(1, Math.ceil(text.length / perLine)) : 1;
    return { perLine, lineCount };
  };
  return {
    TextStyle,
    CanvasTextMetrics: {
      measureText: (text: string, style: StyleBag) => {
        // Pixi's font string builder quotes `fontFamily` array entries in
        // place, rewriting the array the style holds.
        const families = style.fontFamily;
        if (Array.isArray(families)) {
          families.forEach((f: string, i) => {
            if (!f.startsWith('"')) families[i] = `"${f}"`;
          });
        }
        const weight = String(style.fontWeight);
        const bold =
          weight === "bold" || weight === "bolder" || Number(weight) >= 600;
        const charW = (bold ? 10 : 8) + (style.letterSpacing as number);
        const stroke = style.stroke as { width?: number } | null;
        const strokeW =
          stroke && typeof stroke === "object" ? (stroke.width ?? 0) : 0;
        const lineHeight = (style.lineHeight as number) || 16;
        let lineChars: number[];
        if (style.wordWrap !== true) {
          lineChars = [text.length];
        } else if (style.breakWords === true) {
          const { perLine, lineCount } = wrapModel(
            text,
            charW,
            true,
            style.wordWrapWidth as number,
          );
          lineChars = Array.from({ length: lineCount }, () =>
            Math.min(text.length, perLine),
          );
        } else {
          const perLine = Math.max(
            1,
            Math.floor((style.wordWrapWidth as number) / charW),
          );
          lineChars = [];
          let current = -1;
          for (const word of text.split(" ")) {
            if (current < 0) current = word.length;
            else if (current + 1 + word.length <= perLine) {
              current += 1 + word.length;
            } else {
              lineChars.push(current);
              current = word.length;
            }
          }
          lineChars.push(Math.max(0, current));
        }
        return {
          width: Math.max(...lineChars) * charW + strokeW,
          height: lineChars.length * lineHeight,
          lines: lineChars.map(() => "x"),
        };
      },
    },
    BitmapFontManager: {
      /** `{fontFamily, fontWeight}` per getLayout call (variant-redirect spy). */
      layoutFonts: [] as Array<{ fontFamily: unknown; fontWeight: unknown }>,
      getLayout(text: string, style: StyleBag) {
        this.layoutFonts.push({
          fontFamily: style.fontFamily,
          fontWeight: style.fontWeight,
        });
        const base = 100; // baseMeasurementFontSize
        const scale = (style.fontSize as number) / base;
        const charW = 50; // glyph advance in base units
        // pixi converts the px wrap width into base units before wrapping
        const { perLine, lineCount } = wrapModel(
          text,
          charW,
          style.wordWrap === true,
          (style.wordWrapWidth as number) / scale,
        );
        const lineH = (style.lineHeight as number)
          ? (style.lineHeight as number) / scale
          : 120;
        return {
          width: Math.min(text.length, perLine) * charW,
          height: lineCount * lineH,
          scale,
          offsetY: 0,
          lines: Array.from({ length: lineCount }, () => ({ width: 0 })),
        };
      },
    },
  };
});

import {
  BitmapFontManager,
  CanvasTextMetrics,
  TextStyle as MockTextStyle,
} from "pixi.js";
import type { TextStyle } from "./public-types.js";
import { measureWrappedText } from "./assets.js";
import { fitText } from "./fitText.js";
import {
  registerBitmapFontVariant,
  unregisterBitmapFontVariants,
} from "./internal/bitmapFontVariants.js";
import {
  buildTextOptions,
  setDefaultTextStyle,
} from "./internal/textConstruction.js";

const layoutFonts = (
  BitmapFontManager as unknown as {
    layoutFonts: Array<{ fontFamily: unknown; fontWeight: unknown }>;
  }
).layoutFonts;

afterEach(() => setDefaultTextStyle(undefined));

describe("measureWrappedText", () => {
  it("measures a single unwrapped line", () => {
    const m = measureWrappedText("hello world", {
      style: { fontSize: 16, lineHeight: 20 },
    });
    expect(m.lineCount).toBe(1);
    expect(m.height).toBe(20);
  });

  it("wraps to more lines (and a taller box) as the width shrinks", () => {
    const text = "aaaa ".repeat(8).trim();
    const narrow = measureWrappedText(text, {
      style: { fontSize: 16, lineHeight: 20 },
      wordWrapWidth: 80,
    });
    const wide = measureWrappedText(text, {
      style: { fontSize: 16, lineHeight: 20 },
      wordWrapWidth: 800,
    });
    expect(narrow.lineCount).toBeGreaterThan(1);
    expect(narrow.height).toBe(narrow.lineCount * 20);
    expect(wide.lineCount).toBeLessThan(narrow.lineCount);
  });

  it("bitmap path scales base-unit metrics to fontSize px", () => {
    // fontSize 20 on a base-100 atlas → scale 0.2: 4 glyphs × 50 units × 0.2
    const m = measureWrappedText("abcd", {
      style: { fontSize: 20 },
      bitmap: true,
    });
    expect(m.width).toBe(40);
    expect(m.height).toBe(24); // 120-unit natural line height × 0.2
    expect(m.lineCount).toBe(1);
  });

  it("bitmap path wraps and reports the wrapped lineCount", () => {
    // 10 glyphs × 10px each; wrap at 40px → 4 per line → 3 lines
    const m = measureWrappedText("a".repeat(10), {
      style: { fontSize: 20, lineHeight: 12 },
      wordWrapWidth: 40,
      bitmap: true,
    });
    expect(m.lineCount).toBe(3);
    expect(m.height).toBe(3 * 12);
    expect(m.width).toBeLessThanOrEqual(40);
  });

  it("measures through the engine defaultTextStyle merge (render parity)", () => {
    const text = "hello";
    const bare = measureWrappedText(text, { style: { fontSize: 16 } });
    setDefaultTextStyle({ letterSpacing: 4 });
    const spaced = measureWrappedText(text, { style: { fontSize: 16 } });
    expect(spaced.width).toBe(bare.width + text.length * 4);

    // The per-call style still wins over the default, like the render path.
    setDefaultTextStyle({ lineHeight: 99 });
    const m = measureWrappedText(text, {
      style: { fontSize: 16, lineHeight: 20 },
    });
    expect(m.height).toBe(20);
  });

  it("measures bitmap text through the emphasis-variant atlas, like rendering", () => {
    registerBitmapFontVariant("Pixel", {}, "Pixel");
    registerBitmapFontVariant("Pixel", { fontWeight: "bold" }, "Pixel bold");
    try {
      setDefaultTextStyle({ fontWeight: "bold" });
      measureWrappedText("ab", {
        style: { fontSize: 20, fontFamily: "Pixel" },
        bitmap: true,
      });
      const last = layoutFonts.at(-1);
      // The render path's selectBitmapVariant redirect: family swapped to the
      // bold atlas, fontWeight dropped (the variant already baked its weight).
      expect(last?.fontFamily).toBe("Pixel bold");
      expect(last?.fontWeight).toBe("normal"); // pixi default, not "bold"
    } finally {
      unregisterBitmapFontVariants("Pixel");
    }
  });

  it("reuses one style without leaking fields across different calls", () => {
    const text = "aaaa ".repeat(8).trim();
    const wrapped = measureWrappedText(text, {
      style: { fontSize: 16, lineHeight: 20 },
      wordWrapWidth: 80,
    });
    expect(wrapped.lineCount).toBeGreaterThan(1);

    // Same text, no wrap width: the previous call's wordWrap must not stick.
    const unwrapped = measureWrappedText(text, { style: { fontSize: 16 } });
    expect(unwrapped.lineCount).toBe(1);
    expect(unwrapped.height).toBe(16); // previous lineHeight 20 reset too

    setDefaultTextStyle({ letterSpacing: 4 });
    measureWrappedText(text, { style: { fontSize: 16 } });
    setDefaultTextStyle(undefined);
    // Default gone again → letterSpacing back to 0.
    const plain = measureWrappedText("ab", { style: { fontSize: 16 } });
    expect(plain.width).toBe(16);

    // All of the above shared one TextStyle instance.
    expect((MockTextStyle as unknown as { instances: number }).instances).toBe(
      1,
    );
  });
});

// What a canvas `Text` drawn with `style` lays out to: the render path's style
// (`buildTextOptions`, which `TextComponent` and `UIText` use) on a fresh pixi
// TextStyle, measured by the same canvas metrics pixi's `Text` uses.
function drawn(text: string, style: TextStyle) {
  const { options } = buildTextOptions(text, style, false, undefined);
  const pixiStyle = new MockTextStyle(options.style as Record<string, unknown>);
  return CanvasTextMetrics.measureText(
    text,
    pixiStyle as unknown as Parameters<typeof CanvasTextMetrics.measureText>[1],
  );
}

// Each test below checks that `measureWrappedText` hands the canvas metrics the
// same style the render path builds for that `style`, by comparing it with
// `drawn()` under the mock metrics (which model weight, letter spacing, stroke
// and word breaking).
describe("measureWrappedText with the drawn style", () => {
  it("uses the render path's style for bold text", () => {
    const style: TextStyle = { fontSize: 16, fontWeight: "bold" };
    const m = measureWrappedText("Treasure", { style });
    expect(m.width).toBe(drawn("Treasure", style).width);
    // Wider than the regular weight, which is what the measure used to return.
    expect(m.width).toBeGreaterThan(
      measureWrappedText("Treasure", { style: { fontSize: 16 } }).width,
    );
  });

  it("uses the render path's style for letter-spaced text with a stroke", () => {
    const style: TextStyle = {
      fontSize: 16,
      letterSpacing: 3,
      stroke: { color: 0x000000, width: 4 },
    };
    const m = measureWrappedText("SCORE", { style });
    expect(m.width).toBe(drawn("SCORE", style).width);
    expect(m.width).toBe(5 * (8 + 3) + 4);
  });

  it("uses the render path's style for an unbroken run with breakWords", () => {
    const text = "あいうえおかきくけこさしすせそ";
    const style: TextStyle = {
      fontSize: 16,
      lineHeight: 20,
      breakWords: true,
      wordWrap: true,
      wordWrapWidth: 40,
    };
    const m = measureWrappedText(text, { style });
    const d = drawn(text, style);
    expect(m.width).toBe(d.width);
    expect(m.lineCount).toBe(d.lines.length);
    expect(m.lineCount).toBe(3);
    // Without breakWords the run is one word: a single over-wide line.
    const unbroken = measureWrappedText(text, {
      style: { fontSize: 16 },
      wordWrapWidth: 40,
    });
    expect(unbroken.lineCount).toBe(1);
  });

  it("lets the wordWrapWidth option override the style's", () => {
    const style: TextStyle = {
      fontSize: 16,
      lineHeight: 30,
      wordWrap: true,
      wordWrapWidth: 1000,
    };
    const m = measureWrappedText("aaaa ".repeat(8).trim(), {
      style,
      wordWrapWidth: 80,
    });
    expect(m.lineCount).toBeGreaterThan(1);
    expect(m.height).toBe(m.lineCount * 30);
  });

  it("does not wrap on a style wrap width unless the style turns wordWrap on", () => {
    const text = "aaaa ".repeat(8).trim();
    const m = measureWrappedText(text, {
      style: { fontSize: 16, wordWrapWidth: 40 },
    });
    expect(m.lineCount).toBe(1);
  });

  it("uses a wrap width inherited from the engine default, as the render path does", () => {
    const text = "aaaa ".repeat(8).trim();
    setDefaultTextStyle({ wordWrapWidth: 80 });
    const style: TextStyle = { fontSize: 16, lineHeight: 20, wordWrap: true };
    const m = measureWrappedText(text, { style });
    const d = drawn(text, style);
    expect(d.lines.length).toBeGreaterThan(1);
    expect(m.lineCount).toBe(d.lines.length);
    expect(m.width).toBe(d.width);
    expect(m.height).toBe(d.height);
  });

  it("wraps when the engine default turns wordWrap on, as the render path does", () => {
    const text = "aaaa ".repeat(8).trim();
    setDefaultTextStyle({ wordWrap: true, wordWrapWidth: 80 });
    const style: TextStyle = { fontSize: 16 };
    const m = measureWrappedText(text, { style });
    expect(m.lineCount).toBe(drawn(text, style).lines.length);
    expect(m.lineCount).toBeGreaterThan(1);
  });

  it("measures one line when the wordWrapWidth option is <= 0", () => {
    const text = "aaaa ".repeat(8).trim();
    const m = measureWrappedText(text, {
      style: { fontSize: 16, wordWrap: true, wordWrapWidth: 40 },
      wordWrapWidth: 0,
    });
    expect(m.lineCount).toBe(1);
  });
});

describe("measureWrappedText metrics cache key", () => {
  const styleKey = () => {
    let key: unknown;
    const measure = CanvasTextMetrics.measureText.bind(CanvasTextMetrics);
    const spy = vi
      .spyOn(CanvasTextMetrics, "measureText")
      .mockImplementation((text, style) => {
        key = (style as unknown as { styleKey: unknown }).styleKey;
        return measure(text, style);
      });
    return {
      read: () => key,
      restore: () => spy.mockRestore(),
    };
  };

  it("keeps the style key when the same style is measured again", () => {
    const probe = styleKey();
    try {
      // A fresh stroke object, as an inline style literal makes on each call.
      const style = (): TextStyle => ({
        fontSize: 16,
        fontFamily: ["Inter", "sans-serif"],
        stroke: { color: 0x000000, width: 2 },
      });
      measureWrappedText("ab", { style: style() });
      const first = probe.read();
      measureWrappedText("cd", { style: style() });
      expect(probe.read()).toBe(first);
    } finally {
      probe.restore();
    }
  });

  it("leaves the game's fontFamily array alone and keeps the style key", () => {
    const families = ["Lora", "serif"];
    measureWrappedText("ab", { style: { fontSize: 16, fontFamily: families } });
    const probe = styleKey();
    try {
      measureWrappedText("ab", {
        style: { fontSize: 16, fontFamily: families },
      });
      const first = probe.read();
      measureWrappedText("cd", {
        style: { fontSize: 16, fontFamily: families },
      });
      expect(probe.read()).toBe(first);
    } finally {
      probe.restore();
    }
    expect(families).toEqual(["Lora", "serif"]);
  });

  it("changes the style key when a field changes", () => {
    const probe = styleKey();
    try {
      measureWrappedText("ab", { style: { fontSize: 16, letterSpacing: 1 } });
      const first = probe.read();
      measureWrappedText("ab", { style: { fontSize: 16, letterSpacing: 2 } });
      expect(probe.read()).not.toBe(first);
    } finally {
      probe.restore();
    }
  });
});

describe("fitText using the drawing metrics", () => {
  it("checks drawn bitmap units at every size", () => {
    const fit = fitText("abcdefgh", {
      minFontSize: 12,
      maxFontSize: 20,
      maxWidth: 35,
      maxLines: 2,
      bitmap: true,
      style: { fontFamily: "Pixel" },
    });
    expect(fit).toMatchObject({
      fontSize: 17,
      lineCount: 2,
      width: 34,
      overflow: false,
    });
    expect(fit).toMatchObject(
      measureWrappedText("abcdefgh", { style: fit.style, bitmap: true }),
    );
  });

  it("wraps unspaced text and respects an explicit line height", () => {
    setDefaultTextStyle({ breakWords: true, lineHeight: 16 });
    const fit = fitText("あいうえお", {
      minFontSize: 12,
      maxFontSize: 16,
      maxWidth: 24,
      maxHeight: 31,
    });
    expect(fit).toMatchObject({
      fontSize: 12,
      lineCount: 2,
      width: 24,
      height: 32,
      overflow: true,
    });
  });
});
