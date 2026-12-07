import { defineInstrument } from "../core/defineInstrument.js";
import { renderBreakSnare } from "../core/dsp/drums.js";

export const breakSnare = /* @__PURE__ */ defineInstrument(
  "breakSnare",
  (_frequency, sampleRate, seed) => renderBreakSnare(sampleRate, seed),
  { pitched: false },
);
