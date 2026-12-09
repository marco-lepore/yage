import { defineInstrument } from "../core/defineInstrument.js";
import { renderCrash } from "../core/dsp/drums.js";

export const crash = /* @__PURE__ */ defineInstrument(
  "crash",
  (_frequency, sampleRate, seed) => renderCrash(sampleRate, seed),
  { pitched: false },
);
