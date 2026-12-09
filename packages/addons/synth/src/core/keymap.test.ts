import { describe, expect, it } from "vitest";
import { midiFrequency } from "./dsp/util.js";
import { synthAlias, synthKeymap } from "./keymap.js";

describe("synthAlias", () => {
  it("joins the parts an entry configures, in a fixed order", () => {
    expect(synthAlias("coin")).toBe("coin");
    expect(synthAlias("coin", { variant: 2 })).toBe("coin.2");
    expect(synthAlias("coin", { step: 0, variant: 1 })).toBe("coin.0.1");
    expect(synthAlias("break", { family: "crystal", step: 3 })).toBe(
      "break.crystal.3",
    );
    expect(synthAlias("piano", { root: 60, variant: 2 })).toBe("piano.60.2");
  });
});

describe("synthKeymap", () => {
  it("lists one sample per root, with the root as its note", () => {
    expect(synthKeymap("piano", [48, 60, 72])).toEqual([
      { source: "piano.48", rootNote: 48 },
      { source: "piano.60", rootNote: 60 },
      { source: "piano.72", rootNote: 72 },
    ]);
  });

  it("lists every variant of a root under that root's note", () => {
    expect(synthKeymap("bass", [36, 48], 2)).toEqual([
      { source: "bass.36.1", rootNote: 36 },
      { source: "bass.36.2", rootNote: 36 },
      { source: "bass.48.1", rootNote: 48 },
      { source: "bass.48.2", rootNote: 48 },
    ]);
  });

  it.each([
    [[], undefined, "roots must list at least one MIDI note"],
    [
      [60.5],
      undefined,
      "each root must be an integer MIDI note from 0 to 127, got 60.5",
    ],
    [
      [128],
      undefined,
      "each root must be an integer MIDI note from 0 to 127, got 128",
    ],
    [[60, 60], undefined, "root 60 is listed twice"],
    [[60], 0, "variants must be an integer of at least 1, got 0"],
  ])("rejects roots %o with variants %o", (roots, variants, message) => {
    expect(() => synthKeymap("x", roots, variants)).toThrow(
      `synthKeymap: ${message}`,
    );
  });

  it("converts MIDI notes to frequency", () => {
    expect(midiFrequency(69)).toBe(440);
    expect(midiFrequency(57)).toBeCloseTo(220, 9);
  });
});
