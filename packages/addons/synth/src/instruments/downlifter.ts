import { defineInstrument } from "../core/defineInstrument.js";
import { renderDownlifter } from "../core/dsp/electro.js";

export const downlifter = /* @__PURE__ */ defineInstrument(
  "downlifter",
  (_frequency, sampleRate, seed) => renderDownlifter(sampleRate, seed),
  { pitched: false },
);
