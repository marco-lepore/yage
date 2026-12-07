import { defineInstrument } from "../core/defineInstrument.js";
import { renderHeartbeat } from "../core/dsp/drums.js";

export const heartbeat = /* @__PURE__ */ defineInstrument(
  "heartbeat",
  (_frequency, sampleRate, seed) => renderHeartbeat(sampleRate, seed),
  { pitched: false },
);
