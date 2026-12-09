import { defineInstrument } from "../core/defineInstrument.js";
import { renderClockTick } from "../core/dsp/drums.js";

export const clockTick = /* @__PURE__ */ defineInstrument(
  "clockTick",
  (_frequency, sampleRate, seed) => renderClockTick(sampleRate, seed),
  { pitched: false },
);
