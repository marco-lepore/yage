import { describe, it, expect } from "vitest";
import { linearGradient, radialGradient } from "./gradient.js";

// These run against the real pixi `FillGradient`, which parses each stop's
// color when the gradient is constructed.
describe.each([
  ["linearGradient", linearGradient],
  ["radialGradient", radialGradient],
] as const)("%s with pixi's color parser", (_name, create) => {
  it("accepts an alpha that JavaScript prints in exponent notation", () => {
    const gradient = create({
      stops: [
        { offset: 0, color: 0xfff0c8, alpha: 9.74e-7 },
        { offset: 1, color: 0xfff0c8, alpha: 0 },
      ],
    });
    expect(gradient.colorStops).toEqual([
      { offset: 0, color: "#fff0c800" },
      { offset: 1, color: "#fff0c800" },
    ]);
  });

  it("renders the same 8-bit stops as before for ordinary values", () => {
    const gradient = create({
      stops: [
        { offset: 0, color: 0xff8040, alpha: 0.5 },
        { offset: 0.25, color: 0x000000, alpha: 0 },
        { offset: 1, color: 0x102030 },
      ],
    });
    expect(gradient.colorStops).toEqual([
      { offset: 0, color: "#ff804080" },
      { offset: 0.25, color: "#00000000" },
      { offset: 1, color: "#102030ff" },
    ]);
  });
});
