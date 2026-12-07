import { banjo } from "./instruments/banjo.js";
import { bass } from "./instruments/bass.js";
import { uprightBass } from "./instruments/uprightBass.js";
import { guzheng } from "./instruments/guzheng.js";
import { marimba } from "./instruments/marimba.js";
import { kalimba } from "./instruments/kalimba.js";
import { glassBell } from "./instruments/glassBell.js";
import { vibraphone } from "./instruments/vibraphone.js";
import { bell } from "./instruments/bell.js";
import { electricPiano } from "./instruments/electricPiano.js";
import { pad } from "./instruments/pad.js";
import { flute } from "./instruments/flute.js";
import { clarinet } from "./instruments/clarinet.js";
import { organ } from "./instruments/organ.js";
import { kick } from "./instruments/kick.js";
import { brushTap } from "./instruments/brushTap.js";
import { brushSwish } from "./instruments/brushSwish.js";
import { shaker } from "./instruments/shaker.js";
import { rim } from "./instruments/rim.js";
import { clap } from "./instruments/clap.js";
import { ride } from "./instruments/ride.js";
import { cymbal } from "./instruments/cymbal.js";
import { tom } from "./instruments/tom.js";
import { pinkNoise } from "./instruments/pinkNoise.js";
import { brownNoise } from "./instruments/brownNoise.js";
import { whiteNoise } from "./instruments/whiteNoise.js";

// Each definition is a pure constant, so a bundle keeps only the instruments
// it imports by name. `scripts/check-bundles.mjs` asserts this after build.
export {
  banjo,
  bass,
  uprightBass,
  guzheng,
  marimba,
  kalimba,
  glassBell,
  vibraphone,
  bell,
  electricPiano,
  pad,
  flute,
  clarinet,
  organ,
  kick,
  brushTap,
  brushSwish,
  shaker,
  rim,
  clap,
  ride,
  cymbal,
  tom,
  pinkNoise,
  brownNoise,
  whiteNoise,
};

/** Full built-in catalogue for authoring tools and complete-bank previews. */
export const synthInstruments = {
  banjo,
  bass,
  uprightBass,
  guzheng,
  marimba,
  kalimba,
  glassBell,
  vibraphone,
  bell,
  electricPiano,
  pad,
  flute,
  clarinet,
  organ,
  kick,
  brushTap,
  brushSwish,
  shaker,
  rim,
  clap,
  ride,
  cymbal,
  tom,
  pinkNoise,
  brownNoise,
  whiteNoise,
};
