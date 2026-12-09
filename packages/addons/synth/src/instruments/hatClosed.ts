import { defineInstrument } from "../core/defineInstrument.js";
import { renderHatClosed } from "../core/dsp/drums.js";

export const hatClosed = /* @__PURE__ */ defineInstrument(
  "hatClosed",
  (_frequency, sampleRate, seed) => renderHatClosed(sampleRate, seed),
  { pitched: false },
);
