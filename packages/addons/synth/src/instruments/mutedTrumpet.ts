import { defineInstrument } from "../core/defineInstrument.js";
import { renderMutedTrumpet } from "../core/dsp/brass.js";

export const mutedTrumpet = /* @__PURE__ */ defineInstrument(
  "mutedTrumpet",
  (frequency, sampleRate, seed) =>
    renderMutedTrumpet(frequency, sampleRate, seed),
);
