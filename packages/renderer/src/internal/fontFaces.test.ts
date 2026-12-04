import { afterEach, describe, expect, it, vi } from "vitest";
import { BitmapText, Container, SplitText, Text } from "pixi.js";
import type { TextStyle } from "pixi.js";
import {
  collectStylesUsing,
  FONT_LOAD_TIMEOUT_MS,
  fontFamilyNames,
  loadedFamilies,
  loadFontFaces,
  pageFontFaces,
  refreshStyles,
  validateFontFaces,
} from "./fontFaces.js";
import type { FontFaceSource } from "./fontFaces.js";

/** A `loadingdone` event reporting faces of the given families. */
function loadingDone(...families: string[]): Event {
  const event = new Event("loadingdone");
  Object.defineProperty(event, "fontfaces", {
    value: families.map((family) => ({ family })),
  });
  return event;
}

/** A font set whose `load` answers from `answer`, recording each request. */
function fakeFontSet(
  answer: (font: string) => Promise<readonly { family: string }[]>,
): FontFaceSource & { requests: string[] } {
  const requests: string[] = [];
  return {
    requests,
    load: (font: string) => {
      requests.push(font);
      return answer(font);
    },
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  };
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("pageFontFaces", () => {
  it("is undefined without a document", () => {
    vi.stubGlobal("document", undefined);
    expect(pageFontFaces()).toBeUndefined();
  });

  it("is undefined when the document has no font set", () => {
    vi.stubGlobal("document", {});
    expect(pageFontFaces()).toBeUndefined();
  });

  it("returns the document's font set", () => {
    const fonts = fakeFontSet(() => Promise.resolve([]));
    vi.stubGlobal("document", { fonts });
    expect(pageFontFaces()).toBe(fonts);
  });
});

describe("fontFamilyNames", () => {
  it("splits a CSS family list and drops quotes and case", () => {
    expect(fontFamilyNames(`"Press Start 2P", 'Inter',  serif`)).toEqual([
      "press start 2p",
      "inter",
      "serif",
    ]);
  });

  it("keeps a comma inside a quoted family", () => {
    expect(fontFamilyNames(`"ACME, Inc.", 'Lora, Book', serif`)).toEqual([
      "acme, inc.",
      "lora, book",
      "serif",
    ]);
  });

  it("keeps each array entry whole, commas included", () => {
    expect(fontFamilyNames(["ACME, Inc.", '"Lora"', "serif"])).toEqual([
      "acme, inc.",
      "lora",
      "serif",
    ]);
  });

  it("reads an array of families", () => {
    expect(fontFamilyNames(["Inter", "sans-serif"])).toEqual([
      "inter",
      "sans-serif",
    ]);
  });
});

describe("loadedFamilies", () => {
  it("reads the faces a loadingdone event reports", () => {
    expect([...loadedFamilies(loadingDone(`"Inter"`, "Lora"))]).toEqual([
      "inter",
      "lora",
    ]);
  });

  it("is empty for an event without faces", () => {
    expect(loadedFamilies(new Event("loadingdone")).size).toBe(0);
  });
});

describe("collectStylesUsing", () => {
  it("finds the styles of the canvas texts that name a loaded family, at any depth", () => {
    const root = new Container();
    const inner = new Container();
    root.addChild(inner);
    const inter = new Text({
      text: "a",
      style: { fontFamily: ["Inter", "sans-serif"] },
    });
    const lora = new Text({ text: "b", style: { fontFamily: "Lora" } });
    inner.addChild(inter);
    root.addChild(lora);

    const found = new Set<TextStyle>();
    collectStylesUsing(root, new Set(["inter"]), found);
    expect([...found]).toEqual([inter.style]);
  });

  it("includes a split text's own style", () => {
    const root = new Container();
    const split = new SplitText({
      text: "",
      style: { fontFamily: "Inter" },
      autoSplit: false,
    });
    root.addChild(split);
    const found = new Set<TextStyle>();
    collectStylesUsing(root, new Set(["inter"]), found);
    expect(found.has(split.style)).toBe(true);
  });

  it("leaves bitmap texts alone", () => {
    const root = new Container();
    const bitmap = Object.create(BitmapText.prototype) as BitmapText;
    Object.defineProperty(bitmap, "children", { value: [] });
    Object.defineProperty(bitmap, "destroyed", { value: false });
    root.children.push(bitmap);
    const found = new Set<TextStyle>();
    collectStylesUsing(root, new Set(["inter"]), found);
    expect(found.size).toBe(0);
  });
});

describe("refreshStyles", () => {
  it("gives each style a new key, so its texts measure and draw anew", () => {
    const text = new Text({ text: "a", style: { fontFamily: "Inter" } });
    const textKey = text.styleKey;
    const styleKey = text.style.styleKey;

    refreshStyles(new Set([text.style]));

    expect(text.style.styleKey).not.toBe(styleKey);
    expect(text.styleKey).not.toBe(textKey);
  });
});

describe("validateFontFaces", () => {
  it("accepts a list of faces", () => {
    expect(() =>
      validateFontFaces([
        { family: "Inter" },
        { family: "Inter", weight: 700, style: "italic" },
        { family: "Lora", weight: "bold", style: "oblique" },
        { family: "Lora", weight: "300" },
      ]),
    ).not.toThrow();
  });

  it("rejects a list that is not an array", () => {
    expect(() => validateFontFaces("Inter")).toThrow(
      "RendererPlugin: fonts must be an array",
    );
  });

  it("rejects an empty family, naming the entry", () => {
    expect(() =>
      validateFontFaces([{ family: "Inter" }, { family: " " }]),
    ).toThrow(
      'RendererPlugin: fonts[1].family must be a non-empty font family name, got " "',
    );
  });

  it("rejects a non-finite or out-of-range numeric weight", () => {
    expect(() => validateFontFaces([{ family: "Inter", weight: NaN }])).toThrow(
      'RendererPlugin: fonts[0].weight must be a number from 1 to 1000 or a TextStyle fontWeight ("normal", "bold", "bolder", "lighter", "100" to "900"), got NaN',
    );
    expect(() => validateFontFaces([{ family: "Inter", weight: 0 }])).toThrow(
      "fonts[0].weight",
    );
  });

  it("rejects a weight string that is no TextStyle fontWeight, naming the entry", () => {
    for (const weight of ["1001", "heavy", "", "450"]) {
      expect(() =>
        validateFontFaces([{ family: "Inter" }, { family: "Inter", weight }]),
      ).toThrow(`fonts[1].weight must be a number from 1 to 1000`);
    }
  });

  it("rejects a style that is no TextStyle fontStyle, naming the entry", () => {
    expect(() =>
      validateFontFaces([
        { family: "Inter" },
        { family: "Inter", style: "banana" },
      ]),
    ).toThrow(
      'RendererPlugin: fonts[1].style must be "normal", "italic" or "oblique", got "banana"',
    );
    expect(() => validateFontFaces([{ family: "Inter", style: 3 }])).toThrow(
      "fonts[0].style",
    );
  });
});

describe("loadFontFaces", () => {
  it("does nothing without a font set", async () => {
    await expect(
      loadFontFaces(undefined, [{ family: "Inter" }]),
    ).resolves.toBeUndefined();
  });

  it("loads every face with its style and weight", async () => {
    const fonts = fakeFontSet((font) =>
      Promise.resolve([{ family: font.includes("Lora") ? "Lora" : "Inter" }]),
    );
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    await loadFontFaces(fonts, [
      { family: "Inter" },
      { family: "Lora", weight: 700, style: "italic" },
    ]);
    expect(fonts.requests).toEqual([
      'normal normal 16px "Inter"',
      'italic 700 16px "Lora"',
    ]);
    expect(warn).not.toHaveBeenCalled();
  });

  it("waits for every face before resolving", async () => {
    let finish!: () => void;
    const fonts = fakeFontSet(
      () =>
        new Promise((resolve) => {
          finish = () => resolve([{ family: "Inter" }]);
        }),
    );
    let done = false;
    const loading = loadFontFaces(fonts, [{ family: "Inter" }]).then(() => {
      done = true;
    });
    await Promise.resolve();
    expect(done).toBe(false);
    finish();
    await loading;
    expect(done).toBe(true);
  });

  it("warns and carries on when a face fails to load", async () => {
    const fonts = fakeFontSet((font) =>
      font.includes("Broken")
        ? Promise.reject(new Error("network error"))
        : Promise.resolve([{ family: "Inter" }]),
    );
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    await expect(
      loadFontFaces(fonts, [{ family: "Broken" }, { family: "Inter" }]),
    ).resolves.toBeUndefined();
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0]?.[0]).toContain(
      'fonts entry "normal normal 16px "Broken"" failed to load (network error)',
    );
  });

  it("warns when no @font-face rule declares the face", async () => {
    const fonts = fakeFontSet(() => Promise.resolve([]));
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    await loadFontFaces(fonts, [{ family: "Missing" }]);
    expect(warn.mock.calls[0]?.[0]).toContain("matched no @font-face rule");
  });

  it("carries on after the time cap, warning about the face still loading", async () => {
    vi.useFakeTimers();
    try {
      const fonts = fakeFontSet((font) =>
        font.includes("Slow")
          ? new Promise(() => {})
          : Promise.resolve([{ family: "Inter" }]),
      );
      const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
      let done = false;
      const loading = loadFontFaces(
        fonts,
        [{ family: "Slow" }, { family: "Inter" }],
        500,
      ).then(() => {
        done = true;
      });
      await vi.advanceTimersByTimeAsync(499);
      expect(done).toBe(false);
      await vi.advanceTimersByTimeAsync(1);
      await loading;
      expect(done).toBe(true);
      expect(warn).toHaveBeenCalledTimes(1);
      expect(warn.mock.calls[0]?.[0]).toContain(
        '"normal normal 16px "Slow"" did not load within 500 ms',
      );
    } finally {
      vi.useRealTimers();
    }
  });

  it("caps the wait at three seconds by default", () => {
    expect(FONT_LOAD_TIMEOUT_MS).toBe(3000);
  });
});
