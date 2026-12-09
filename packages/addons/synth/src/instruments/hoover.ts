import { defineInstrument } from "../core/defineInstrument.js";
import { renderHoover } from "../core/dsp/synthVoices.js";

export const hoover = /* @__PURE__ */ defineInstrument("hoover", renderHoover);
