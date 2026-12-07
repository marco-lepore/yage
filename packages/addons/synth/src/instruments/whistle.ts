import { defineInstrument } from "../core/defineInstrument.js";
import { renderWhistle } from "../core/dsp/reed.js";

export const whistle = /* @__PURE__ */ defineInstrument(
  "whistle",
  (frequency, sampleRate, seed) => renderWhistle(frequency, sampleRate, seed),
);
