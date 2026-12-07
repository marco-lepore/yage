import { defineInstrument } from "../core/defineInstrument.js";
import { renderAdditive } from "../core/dsp/additive.js";

// A tin whistle: a near-pure tone with breath, a wide scoop up into the note
// and a deep vibrato.
export const whistle = /* @__PURE__ */ defineInstrument(
  "whistle",
  (frequency, sampleRate, seed) =>
    renderAdditive(
      {
        harmonics: [1, 0.08, 0.02],
        breath: true,
        vibratoCents: 16,
        scoopCents: -50,
        frequency,
        seed,
      },
      sampleRate,
    ),
);
