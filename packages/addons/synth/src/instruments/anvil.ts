import { defineInstrument } from "../core/defineInstrument.js";
import { ANVIL_ROOT, renderAnvil } from "../core/dsp/drums.js";

export const anvil = /* @__PURE__ */ defineInstrument(
  "anvil",
  (_frequency, sampleRate, seed) => renderAnvil(sampleRate, seed),
  // It ignores the frequency but sounds at a known pitch.
  { pitched: false, rootNote: ANVIL_ROOT },
);
