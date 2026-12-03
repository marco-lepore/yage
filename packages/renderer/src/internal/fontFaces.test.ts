import { afterEach, describe, expect, it, vi } from "vitest";
import { BitmapText, CanvasTextMetrics, Container, Text } from "pixi.js";
import {
  collectTextsUsing,
  familyNames,
  loadedFamilies,
  loadFontFaces,
  onTextFontRefresh,
  pageFontFaces,
  refreshTexts,
  validateFontFaces,
} from "./fontFaces.js";
import type { FontFaceSource } from "./fontFaces.js";
import type { DisplayText } from "../public-types.js";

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

describe("familyNames", () => {
  it("splits a CSS family list and drops quotes and case", () => {
    expect(familyNames(`"Press Start 2P", 'Inter',  serif`)).toEqual([
      "press start 2p",
      "inter",
      "serif",
    ]);
  });

  it("reads an array of families", () => {
    expect(familyNames(["Inter", "sans-serif"])).toEqual([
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

describe("collectTextsUsing", () => {
  it("finds the canvas texts that name a loaded family, at any depth", () => {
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

    const found = new Set<DisplayText>();
    collectTextsUsing(root, new Set(["inter"]), found);
    expect([...found]).toEqual([inter]);
  });

  it("leaves bitmap texts alone", () => {
    const root = new Container();
    const bitmap = Object.create(BitmapText.prototype) as BitmapText;
    Object.defineProperty(bitmap, "children", { value: [] });
    Object.defineProperty(bitmap, "destroyed", { value: false });
    root.children.push(bitmap);
    const found = new Set<DisplayText>();
    collectTextsUsing(root, new Set(["inter"]), found);
    expect(found.size).toBe(0);
  });
});

describe("refreshTexts", () => {
  it("drops each text's drawing and Pixi's measurements, then notifies", () => {
    const text = new Text({ text: "a", style: { fontFamily: "Inter" } });
    const unload = vi.spyOn(text, "unload");
    const clearMetrics = vi.spyOn(CanvasTextMetrics, "clearMetrics");
    const cache = (
      CanvasTextMetrics as unknown as { _measurementCache: { clear(): void } }
    )._measurementCache;
    const clearMeasurements = vi.spyOn(cache, "clear");
    const listener = vi.fn();
    onTextFontRefresh(text, listener);

    refreshTexts(new Set([text]));

    expect(clearMetrics).toHaveBeenCalled();
    expect(clearMeasurements).toHaveBeenCalled();
    expect(unload).toHaveBeenCalledTimes(1);
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it("skips a destroyed text", () => {
    const text = new Text({ text: "a", style: { fontFamily: "Inter" } });
    const listener = vi.fn();
    onTextFontRefresh(text, listener);
    text.destroy();
    refreshTexts(new Set([text]));
    expect(listener).not.toHaveBeenCalled();
  });

  it("stops notifying a removed listener", () => {
    const text = new Text({ text: "a", style: { fontFamily: "Inter" } });
    const listener = vi.fn();
    const stop = onTextFontRefresh(text, listener);
    stop();
    refreshTexts(new Set([text]));
    expect(listener).not.toHaveBeenCalled();
  });
});

describe("validateFontFaces", () => {
  it("accepts a list of faces", () => {
    expect(() =>
      validateFontFaces([
        { family: "Inter" },
        { family: "Inter", weight: 700, style: "italic" },
        { family: "Lora", weight: "bold" },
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

  it("rejects a non-finite or out-of-range weight", () => {
    expect(() => validateFontFaces([{ family: "Inter", weight: NaN }])).toThrow(
      'RendererPlugin: fonts[0].weight must be a CSS font weight: a number from 1 to 1000, or "normal", "bold", "bolder" or "lighter", got NaN',
    );
    expect(() => validateFontFaces([{ family: "Inter", weight: 0 }])).toThrow(
      "fonts[0].weight",
    );
  });

  it("accepts the CSS weight keywords and numeric weight strings", () => {
    for (const weight of ["normal", "bold", "bolder", "lighter", "BOLD"]) {
      expect(() =>
        validateFontFaces([{ family: "Inter", weight }]),
      ).not.toThrow();
    }
    for (const weight of ["1", "400", "450.5", "1000"]) {
      expect(() =>
        validateFontFaces([{ family: "Inter", weight }]),
      ).not.toThrow();
    }
  });

  it("rejects a weight string that is no CSS weight, naming the entry", () => {
    expect(() =>
      validateFontFaces([
        { family: "Inter" },
        { family: "Inter", weight: "1001" },
      ]),
    ).toThrow("RendererPlugin: fonts[1].weight must be a CSS font weight");
    for (const weight of ["0", "heavy", "", "400px", "4e2"]) {
      expect(() => validateFontFaces([{ family: "Inter", weight }])).toThrow(
        `fonts[0].weight must be a CSS font weight: a number from 1 to 1000, or "normal", "bold", "bolder" or "lighter", got ${JSON.stringify(weight)}`,
      );
    }
  });

  it("accepts the CSS styles, oblique with an angle included", () => {
    for (const style of [
      "normal",
      "italic",
      "oblique",
      "oblique 10deg",
      "Oblique -14.5deg",
    ]) {
      expect(() =>
        validateFontFaces([{ family: "Inter", style }]),
      ).not.toThrow();
    }
  });

  it("rejects a style that is no CSS style, naming the entry", () => {
    expect(() =>
      validateFontFaces([
        { family: "Inter" },
        { family: "Inter", style: "banana" },
      ]),
    ).toThrow(
      'RendererPlugin: fonts[1].style must be a CSS font style: "normal", "italic", "oblique" or "oblique <angle>deg" with an angle from -90 to 90, got "banana"',
    );
    for (const style of [
      "",
      "oblique 91deg",
      "oblique deg",
      "italic 10deg",
      "oblique 10",
    ]) {
      expect(() => validateFontFaces([{ family: "Inter", style }])).toThrow(
        "fonts[0].style",
      );
    }
    expect(() => validateFontFaces([{ family: "Inter", style: 3 }])).toThrow(
      "fonts[0].style must be a CSS font style",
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
});
