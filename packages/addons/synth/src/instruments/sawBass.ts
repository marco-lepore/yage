import { defineInstrument } from "../core/defineInstrument.js";
import { renderSawBass } from "../core/dsp/synthVoices.js";

export const sawBass = /* @__PURE__ */ defineInstrument(
  "sawBass",
  renderSawBass,
);
