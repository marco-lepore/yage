import { describe, expect, it, vi } from "vitest";
import { CanvasTextMetrics } from "pixi.js";
import type { CanvasTextMetrics as Metrics, TextStyle } from "pixi.js";
import { measureWrappedText, refreshMeasureStyle } from "./assets.js";

describe("refreshMeasureStyle", () => {
  it("makes the next measureWrappedText call measure under a new style key", () => {
    const keys: string[] = [];
    vi.spyOn(CanvasTextMetrics, "measureText").mockImplementation(
      (_text?: string, style?: TextStyle) => {
        keys.push(style?.styleKey ?? "");
        return { width: 10, height: 10, lines: ["a"] } as unknown as Metrics;
      },
    );
    const options = { style: { fontFamily: "Inter", fontSize: 16 } };

    measureWrappedText("Ready", options);
    measureWrappedText("Ready", options);
    expect(keys[1]).toBe(keys[0]);

    refreshMeasureStyle();
    measureWrappedText("Ready", options);
    expect(keys[2]).not.toBe(keys[1]);
  });
});
