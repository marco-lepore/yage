import { defineInstrument } from "../core/defineInstrument.js";
import { renderGlockenspiel } from "../core/dsp/mallet.js";

export const glockenspiel = /* @__PURE__ */ defineInstrument(
  "glockenspiel",
  (frequency, sampleRate, seed) =>
    renderGlockenspiel(frequency, sampleRate, seed),
);
