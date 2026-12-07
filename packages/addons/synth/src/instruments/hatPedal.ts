import { defineInstrument } from "../core/defineInstrument.js";
import { renderHatPedal } from "../core/dsp/drums.js";

export const hatPedal = /* @__PURE__ */ defineInstrument(
  "hatPedal",
  (_frequency, sampleRate, seed) => renderHatPedal(sampleRate, seed),
  { pitched: false },
);
