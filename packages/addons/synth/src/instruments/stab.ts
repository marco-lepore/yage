import { defineInstrument } from "../core/defineInstrument.js";
import { renderStab } from "../core/dsp/synthVoices.js";

export const stab = /* @__PURE__ */ defineInstrument("stab", renderStab);
