import { defineInstrument } from "../core/defineInstrument.js";
import { renderPiano } from "../core/dsp/piano.js";

export const piano = /* @__PURE__ */ defineInstrument(
  "piano",
  (frequency, sampleRate, seed) => renderPiano({ frequency, seed }, sampleRate),
);
