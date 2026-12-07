import { defineInstrument } from "../core/defineInstrument.js";
import { renderMusicBox } from "../core/dsp/mallet.js";

export const musicBox = /* @__PURE__ */ defineInstrument(
  "musicBox",
  (frequency, sampleRate, seed) => renderMusicBox(frequency, sampleRate, seed),
);
