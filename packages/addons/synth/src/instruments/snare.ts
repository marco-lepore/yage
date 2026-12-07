import { defineInstrument } from "../core/defineInstrument.js";
import { renderSnare } from "../core/dsp/drums.js";

export const snare = /* @__PURE__ */ defineInstrument(
  "snare",
  (_frequency, sampleRate, seed) => renderSnare(sampleRate, seed),
  { pitched: false },
);
