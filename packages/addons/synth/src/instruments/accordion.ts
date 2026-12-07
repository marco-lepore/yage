import { defineInstrument } from "../core/defineInstrument.js";
import { renderAccordion } from "../core/dsp/reed.js";

export const accordion = /* @__PURE__ */ defineInstrument(
  "accordion",
  (frequency, sampleRate, seed) => renderAccordion(frequency, sampleRate, seed),
);
