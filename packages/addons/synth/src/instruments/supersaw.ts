import { defineInstrument } from "../core/defineInstrument.js";
import { renderSupersaw } from "../core/dsp/synthVoices.js";

export const supersaw = /* @__PURE__ */ defineInstrument(
  "supersaw",
  renderSupersaw,
);
