import { defineInstrument } from "../core/defineInstrument.js";
import { loopNoise, whiteNoise as generateNoise } from "../core/dsp/noise.js";
import { limit, normalize } from "../core/dsp/util.js";

export const whiteNoise = /* @__PURE__ */ defineInstrument(
  "whiteNoise",
  (_frequency, sampleRate, seed) => {
    // Its own generator only, so a bundle drops the other noise colours.
    // The seam's crossfade can rise above full scale, so level it like the
    // other instruments: a peak of about 0.87.
    const samples = limit(
      normalize(loopNoise(generateNoise, 2, sampleRate, seed), 0.9),
    );
    return { samples, loopStart: 0, loopEnd: samples.length };
  },
  { pitched: false },
);
