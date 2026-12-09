import { defineInstrument } from "../core/defineInstrument.js";
import { renderConcertBassDrum } from "../core/dsp/drums.js";

export const concertBassDrum = /* @__PURE__ */ defineInstrument(
  "concertBassDrum",
  (_frequency, sampleRate, seed) => renderConcertBassDrum(sampleRate, seed),
  { pitched: false },
);
