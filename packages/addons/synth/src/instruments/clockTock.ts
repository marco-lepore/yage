import { defineInstrument } from "../core/defineInstrument.js";
import { renderClockTock } from "../core/dsp/drums.js";

export const clockTock = /* @__PURE__ */ defineInstrument(
  "clockTock",
  (_frequency, sampleRate, seed) => renderClockTock(sampleRate, seed),
  { pitched: false },
);
