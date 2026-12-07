import { defineInstrument } from "../core/defineInstrument.js";
import { renderBowed } from "../core/dsp/bowed.js";

// renderBowed's defaults are a fiddle: violin body, vibrato after 150 ms.
export const fiddle = /* @__PURE__ */ defineInstrument(
  "fiddle",
  (frequency, sampleRate, seed) => renderBowed({ frequency, seed }, sampleRate),
);
