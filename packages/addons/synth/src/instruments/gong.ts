import { defineInstrument } from "../core/defineInstrument.js";
import { renderGong } from "../core/dsp/drums.js";

export const gong = /* @__PURE__ */ defineInstrument(
  "gong",
  (_frequency, sampleRate, seed) => renderGong(sampleRate, seed),
  { pitched: false },
);
