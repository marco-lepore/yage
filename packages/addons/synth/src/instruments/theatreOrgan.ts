import { defineInstrument } from "../core/defineInstrument.js";
import { renderTheatreOrgan } from "../core/dsp/reed.js";

export const theatreOrgan = /* @__PURE__ */ defineInstrument(
  "theatreOrgan",
  (frequency, sampleRate, seed) =>
    renderTheatreOrgan(frequency, sampleRate, seed),
);
