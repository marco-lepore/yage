import { defineInstrument } from "../core/defineInstrument.js";
import { renderReese } from "../core/dsp/synthVoices.js";

export const reese = /* @__PURE__ */ defineInstrument("reese", renderReese);
