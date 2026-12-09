import { defineInstrument } from "../core/defineInstrument.js";
import { renderRiser } from "../core/dsp/electro.js";

export const riser = /* @__PURE__ */ defineInstrument(
  "riser",
  (_frequency, sampleRate, seed) => renderRiser(sampleRate, seed),
  { pitched: false },
);
