import { defineInstrument } from "../core/defineInstrument.js";
import { renderScratch } from "../core/dsp/electro.js";

export const scratch = /* @__PURE__ */ defineInstrument(
  "scratch",
  (_frequency, sampleRate, seed) => renderScratch(sampleRate, seed),
  { pitched: false },
);
