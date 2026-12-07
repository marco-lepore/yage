import { defineInstrument } from "../core/defineInstrument.js";
import { renderBigDrum } from "../core/dsp/drums.js";

export const bigDrum = /* @__PURE__ */ defineInstrument(
  "bigDrum",
  (_frequency, sampleRate, seed) => renderBigDrum(sampleRate, seed),
  { pitched: false },
);
