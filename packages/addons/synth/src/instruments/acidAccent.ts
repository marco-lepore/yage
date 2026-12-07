import { defineInstrument } from "../core/defineInstrument.js";
import { renderAcidAccent } from "../core/dsp/synthVoices.js";

export const acidAccent = /* @__PURE__ */ defineInstrument(
  "acidAccent",
  renderAcidAccent,
);
