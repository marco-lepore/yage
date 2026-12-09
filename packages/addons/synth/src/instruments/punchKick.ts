import { defineInstrument } from "../core/defineInstrument.js";
import { renderPunchKick } from "../core/dsp/electro.js";

export const punchKick = /* @__PURE__ */ defineInstrument(
  "punchKick",
  (_frequency, sampleRate, seed) => renderPunchKick(sampleRate, seed),
  { pitched: false },
);
