import { defineInstrument } from "../core/defineInstrument.js";
import { renderBowed } from "../core/dsp/bowed.js";

// A low bowed string, in a cello's or a bass's register: a quick bite, no
// vibrato and a dark body, so a fast re-bowed tremolo of short notes speaks
// at once and stays on pitch.
export const lowString = /* @__PURE__ */ defineInstrument(
  "lowString",
  (frequency, sampleRate, seed) =>
    renderBowed(
      {
        frequency,
        seed,
        attack: 0.012,
        vibratoCents: 0,
        bowNoise: 0.07,
        formants: [
          { frequency: 200, q: 2, gain: 1 },
          { frequency: 420, q: 2.5, gain: 0.7 },
          { frequency: 1500, q: 1.5, gain: 0.35 },
        ],
        dry: 0.2,
        dryCutoff: 2400,
        loopStart: 0.3,
        loopEnd: 0.95,
      },
      sampleRate,
    ),
);
