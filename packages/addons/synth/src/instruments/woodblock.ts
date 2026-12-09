import { defineInstrument } from "../core/defineInstrument.js";
import { WOODBLOCK_ROOT, renderWoodblock } from "../core/dsp/drums.js";

export const woodblock = /* @__PURE__ */ defineInstrument(
  "woodblock",
  (_frequency, sampleRate, seed) => renderWoodblock(sampleRate, seed),
  // It ignores the frequency but sounds at a known pitch.
  { pitched: false, rootNote: WOODBLOCK_ROOT },
);
