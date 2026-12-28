import { beforeEach, describe, expect, it, vi } from "vitest";
import { measureWrappedText } from "./assets.js";
import { fitText } from "./fitText.js";

vi.mock("./assets.js", () => ({ measureWrappedText: vi.fn() }));

const probe = vi.mocked(measureWrappedText);
const box = { minFontSize: 10, maxFontSize: 20, maxWidth: 75 };

beforeEach(() => {
  probe.mockReset();
  // One square per glyph. Preserves explicit line breaks with wrapping off.
  probe.mockImplementation((text, { style }) => {
    const size = Number(style?.fontSize);
    const capacity = style?.wordWrap
      ? Math.max(1, Math.floor(Number(style.wordWrapWidth) / size))
      : Infinity;
    const lengths = text.split("\n").map((line) => Array.from(line).length);
    const lineCount = lengths.reduce(
      (n, l) => n + Math.max(1, Math.ceil(l / capacity)),
      0,
    );
    return {
      width: size * Math.min(capacity, Math.max(...lengths)),
      height: size * lineCount,
      lineCount,
    };
  });
});

describe("fitText", () => {
  it("uses the preferred size on the first measure when wrapping fits", () => {
    const result = fitText("123456", { ...box, maxHeight: 40 });
    expect(result).toMatchObject({
      fontSize: 20,
      lineCount: 2,
      width: 60,
      height: 40,
      overflow: false,
    });
    expect(probe).toHaveBeenCalledTimes(1);
  });

  it("reflows at each candidate size, including at the floor", () => {
    const fit = fitText("12345678", { ...box, maxHeight: 36 });
    expect(fit).toMatchObject({
      fontSize: 18,
      lineCount: 2,
      width: 72,
      height: 36,
      overflow: false,
    });
    expect(fitText("1234567", { ...box, maxLines: 1 })).toMatchObject({
      fontSize: 10,
      lineCount: 1,
      overflow: false,
    });
  });

  it("honours line count independently of height and preserves explicit breaks", () => {
    expect(fitText("12345678", { ...box, maxLines: 2 }).fontSize).toBe(18);
    expect(fitText("a\nb", { ...box, maxLines: 1 })).toMatchObject({
      fontSize: 10,
      lineCount: 2,
      overflow: true,
    });
  });

  it("returns the actual metrics at the minimum with no silent clipping", () => {
    const fit = fitText("12345678", { ...box, wrap: false });
    expect(fit).toMatchObject({
      width: 80,
      height: 10,
      lineCount: 1,
      fontSize: 10,
      overflow: true,
    });
    expect(fitText("a", { ...box, maxHeight: 0 }).overflow).toBe(true);
    expect(fitText("a", { ...box, maxWidth: 0 }).overflow).toBe(true);
  });

  it("keeps the input style and returns the style that produced the metrics", () => {
    const style = Object.freeze({
      fontSize: 27,
      wordWrap: false,
      wordWrapWidth: 11,
      letterSpacing: 1,
    });
    const fit = fitText("12345678", { ...box, style, maxLines: 2 });
    expect(fit.style).toEqual({
      fontSize: 18,
      wordWrap: true,
      wordWrapWidth: 75,
      letterSpacing: 1,
    });
    expect(probe).toHaveBeenLastCalledWith("12345678", {
      style: fit.style,
      bitmap: false,
    });
  });

  it.each([
    { minFontSize: 0 },
    { minFontSize: 10.1 },
    { maxFontSize: NaN },
    { minFontSize: 21 },
    { maxFontSize: 266 },
    { maxLines: -1 },
    { maxWidth: Infinity },
    { maxHeight: -1 },
    { minFontSize: 1e30, maxFontSize: 1e30 },
  ])("rejects invalid limits before measuring %o", (invalid) => {
    expect(() => fitText("x", { ...box, ...invalid })).toThrow(/fitText:/);
    expect(probe).not.toHaveBeenCalled();
  });
});
