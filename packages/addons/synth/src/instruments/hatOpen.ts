import { defineInstrument } from "../core/defineInstrument.js";
import { renderHatOpen } from "../core/dsp/drums.js";

export const hatOpen = /* @__PURE__ */ defineInstrument(
  "hatOpen",
  (_frequency, sampleRate, seed) => renderHatOpen(sampleRate, seed),
  { pitched: false },
);
