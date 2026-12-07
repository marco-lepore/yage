import { defineInstrument } from "../core/defineInstrument.js";
import { SYNTH_TOM_ROOT, renderSynthTom } from "../core/dsp/electro.js";

export const synthTom = /* @__PURE__ */ defineInstrument(
  "synthTom",
  (_frequency, sampleRate, seed) => renderSynthTom(sampleRate, seed),
  // A tuned drum: it ignores the frequency but sounds at a known pitch.
  { pitched: false, rootNote: SYNTH_TOM_ROOT },
);
