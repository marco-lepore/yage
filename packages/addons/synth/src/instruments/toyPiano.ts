import { defineInstrument } from "../core/defineInstrument.js";
import { renderToyPiano } from "../core/dsp/mallet.js";

export const toyPiano = /* @__PURE__ */ defineInstrument(
  "toyPiano",
  (frequency, sampleRate, seed) => renderToyPiano(frequency, sampleRate, seed),
);
