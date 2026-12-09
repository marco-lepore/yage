import { defineInstrument } from "../core/defineInstrument.js";
import { renderSawPad } from "../core/dsp/synthVoices.js";

export const sawPad = /* @__PURE__ */ defineInstrument("sawPad", renderSawPad);
