import { defineInstrument } from "../core/defineInstrument.js";
import { renderAcid } from "../core/dsp/synthVoices.js";

export const acid = /* @__PURE__ */ defineInstrument("acid", renderAcid);
