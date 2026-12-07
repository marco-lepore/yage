/**
 * Seeded percussion renderers: kick, snares, brushes, rim, shaker, clap,
 * toms and a big drum, hi-hats, ride, cymbal and crash, woodblock, anvil,
 * gong, heartbeat and a clock's tick and tock.
 */
import { biquad, onePoleLP, svf } from "./filters.js";
import { addThump } from "./fx.js";
import { renderModal } from "./mallet.js";
import { whiteNoise } from "./noise.js";
import { seededRandom } from "../random.js";
import {
  dcBlock,
  fadeOut,
  limit,
  normalize,
  polyBlep,
  samples,
  saturate,
  sinCycles,
  t60Coef,
  requireFinite,
  requireNonNegative,
  requirePositive,
} from "./util.js";

/** MIDI pitch the low tom sounds at; `tom` registers it as its root note. */
export const LOW_TOM_ROOT = 43;
/** MIDI pitch the woodblock sounds at (A5). */
export const WOODBLOCK_ROOT = 81;
/** MIDI pitch the anvil sounds at (C6). */
export const ANVIL_ROOT = 84;

function midiHz(note: number): number {
  return 440 * Math.pow(2, (note - 69) / 12);
}

function finish(out: Float32Array, sr: number, tail = 0.02): Float32Array {
  dcBlock(out, sr);
  fadeOut(out, samples(tail, sr));
  return limit(normalize(out, 0.9));
}

function decayingNoise(
  n: number,
  sr: number,
  seed: number,
  attack: number,
  t60: number,
): Float32Array {
  const out = whiteNoise(n, seed);
  const decayK = t60Coef(t60, sr);
  const attackN = Math.max(1, attack * sr);
  let decay = 1;
  for (let i = 0; i < n; i++) {
    out[i] = out[i]! * (i < attackN ? i / attackN : 1) * decay;
    decay *= decayK;
  }
  return out;
}

/** Membrane drum: three modes with a small pitch drop at the strike, plus a stick/beater noise. */
function membrane(
  sr: number,
  seed: number,
  o: {
    readonly freq: number;
    readonly seconds: number;
    readonly t60: readonly [number, number, number];
    readonly bend: number;
    readonly stickHz: number;
    readonly stick: number;
    readonly drive: number;
    /** Attack ramp (s, default 1.5 ms). */
    readonly attack?: number;
    /** Stick noise length and decay (s, defaults 25 ms and 18 ms). */
    readonly stickLength?: number;
    readonly stickT60?: number;
  },
): Float32Array {
  const n = samples(o.seconds, sr);
  const out = new Float32Array(n);
  let p1 = 0;
  let p2 = 0;
  let p3 = 0;
  let d1 = 1;
  let d2 = 1;
  let d3 = 1;
  let bendE = 1;
  const k1 = t60Coef(o.t60[0], sr);
  const k2 = t60Coef(o.t60[1], sr);
  const k3 = t60Coef(o.t60[2], sr);
  const kb = Math.exp(-1 / (0.025 * sr));
  const attackN = Math.max(1, (o.attack ?? 0.0015) * sr);
  for (let i = 0; i < n; i++) {
    const bend = 1 + o.bend * bendE;
    const env = i < attackN ? i / attackN : 1;
    out[i] =
      env *
      (d1 * sinCycles(p1) +
        0.35 * d2 * sinCycles(p2) +
        0.15 * d3 * sinCycles(p3));
    p1 += (o.freq * bend) / sr;
    p2 += (o.freq * 1.59 * bend) / sr;
    p3 += (o.freq * 2.14 * bend) / sr;
    d1 *= k1;
    d2 *= k2;
    d3 *= k3;
    bendE *= kb;
  }
  const stick = decayingNoise(
    samples(o.stickLength ?? 0.025, sr),
    sr,
    seed,
    0.0005,
    o.stickT60 ?? 0.018,
  );
  biquad(stick, "lowpass", o.stickHz, 0.7, sr);
  for (let i = 0; i < stick.length; i++) out[i] = out[i]! + stick[i]! * o.stick;
  saturate(out, o.drive);
  return out;
}

/** Felt-beater bass drum: round sine thump with a soft beater click. */
export function renderKick(sr: number, seed: number): Float32Array {
  const rng = seededRandom(seed);
  const n = samples(0.5, sr);
  const out = new Float32Array(n);
  addThump(out, sr, {
    at: 0,
    frequency: 96 * (1 + 0.04 * (rng() - 0.5)),
    glideTo: 50,
    sweep: 0.03,
    t60: 0.42 + 0.06 * rng(),
    gain: 1,
    attack: 0.0015,
  });
  const click = decayingNoise(samples(0.012, sr), sr, seed + 1, 0.0005, 0.008);
  biquad(click, "lowpass", 2600, 0.7, sr);
  for (let i = 0; i < click.length; i++) out[i] = out[i]! + click[i]! * 0.35;
  saturate(out, 1.4);
  return finish(out, sr, 0.05);
}

/** Brush tap on a snare: soft wire hiss over a faint drum-head tone. `ghost` is shorter and darker. */
export function renderBrushTap(
  sr: number,
  seed: number,
  ghost: boolean,
): Float32Array {
  const rng = seededRandom(seed);
  const n = samples(ghost ? 0.16 : 0.32, sr);
  const hiss = decayingNoise(
    n,
    sr,
    seed,
    0.002,
    ghost ? 0.08 : 0.2 + 0.04 * rng(),
  );
  biquad(hiss, "bandpass", ghost ? 3600 : 4400 + 600 * rng(), 0.7, sr);
  biquad(hiss, "highpass", 1400, 0.7, sr);
  const wires = decayingNoise(n, sr, seed + 7, 0.001, ghost ? 0.06 : 0.12);
  biquad(wires, "bandpass", 7500, 1.2, sr);
  const out = new Float32Array(n);
  addThump(out, sr, {
    at: 0,
    frequency: 205,
    glideTo: 185,
    sweep: 0.02,
    t60: ghost ? 0.05 : 0.09,
    gain: 0.22,
  });
  for (let i = 0; i < n; i++)
    out[i] = out[i]! + hiss[i]! * 1.2 + wires[i]! * 0.5;
  return finish(out, sr, 0.03);
}

/** Brush swirl: a circular sweep across the head (swells then fades). */
export function renderBrushSwish(sr: number, seed: number): Float32Array {
  const dur = 0.55;
  const n = samples(dur, sr);
  const out = whiteNoise(n, seed);
  svf(out, "band", (t) => 2600 + 2200 * Math.sin((Math.PI * t) / dur), 1.1, sr);
  for (let i = 0; i < n; i++) {
    const t = i / sr;
    const env =
      Math.pow(Math.sin((Math.PI * Math.min(t, dur)) / dur), 1.6) *
      (1 - (0.35 * t) / dur);
    const bristle = 0.8 + 0.2 * sinCycles(7 * t);
    out[i] = out[i]! * env * bristle;
  }
  return finish(out, sr, 0.03);
}

/** Cross-stick rim click: a woody knock and a bright rim ping. */
export function renderRim(sr: number, seed: number): Float32Array {
  const rng = seededRandom(seed);
  const out = renderModal(
    {
      frequency: 420 * (1 + 0.03 * (rng() - 0.5)),
      duration: 0.14,
      partials: [
        { ratio: 1, amp: 0.8, t60: 0.07 },
        { ratio: 3.93, amp: 0.9, t60: 0.045 },
        { ratio: 5.9, amp: 0.3, t60: 0.03 },
      ],
      attack: 0.0003,
      strike: 0.3,
      strikeFrequency: 2600,
      strikeTime: 0.003,
      seed,
    },
    sr,
  );
  return finish(out, sr, 0.01);
}

/** Egg shaker: grainy high noise with a short roll-in. */
export function renderShaker(sr: number, seed: number): Float32Array {
  const rng = seededRandom(seed);
  const n = samples(0.14, sr);
  const out = whiteNoise(n, seed);
  const attack = 0.008 + 0.008 * rng();
  for (let i = 0; i < n; i++) {
    const t = i / sr;
    const grain = rng() < 0.35 ? 1 : 0.45;
    out[i] =
      out[i]! *
      grain *
      (t < attack ? t / attack : 1) *
      Math.pow(0.001, (t - attack) / 0.09);
  }
  biquad(out, "highpass", 4500, 0.7, sr);
  biquad(out, "peaking", 7500, 1, sr, 3);
  return finish(out, sr, 0.01);
}

/** Hand clap: a few players (each 3 quick bursts then a short tail). */
export function renderClap(sr: number, seed: number): Float32Array {
  const rng = seededRandom(seed);
  const n = samples(0.34, sr);
  const out = new Float32Array(n);
  const players = 3;
  for (let p = 0; p < players; p++) {
    const offset = p === 0 ? 0 : 0.004 + 0.012 * rng();
    const centre = 1100 + 900 * rng();
    const layer = new Float32Array(n);
    const noise = whiteNoise(n, seed + 31 * (p + 1));
    const bursts = [0, 0.008 + 0.003 * rng(), 0.018 + 0.004 * rng()];
    for (let i = 0; i < n; i++) {
      const t = i / sr - offset;
      if (t < 0) continue;
      let env = 0;
      for (const b of bursts) {
        const u = t - b;
        if (u >= 0 && u < 0.012) env = Math.max(env, Math.exp(-u / 0.0025));
      }
      const last = bursts[bursts.length - 1]!;
      if (t >= last)
        env = Math.max(env, 0.7 * Math.pow(0.001, (t - last) / 0.2));
      layer[i] = noise[i]! * env;
    }
    biquad(layer, "bandpass", centre, 1.3, sr);
    for (let i = 0; i < n; i++)
      out[i] = out[i]! + layer[i]! * (p === 0 ? 1 : 0.7);
  }
  biquad(out, "highpass", 500, 0.7, sr);
  return finish(out, sr, 0.03);
}

/** Tuned low tom (rendered at LOW_TOM_ROOT): membrane modes with a small pitch drop and a stick click. */
export function renderLowTom(sr: number, seed: number): Float32Array {
  const out = membrane(sr, seed, {
    freq: 440 * Math.pow(2, (LOW_TOM_ROOT - 69) / 12),
    seconds: 0.7,
    t60: [0.55, 0.25, 0.14],
    bend: 0.22,
    stickHz: 1800,
    stick: 0.4,
    drive: 1.2,
    attack: 0.001,
    stickLength: 0.02,
    stickT60: 0.015,
  });
  return finish(out, sr, 0.05);
}

/** Options for `renderMetal`. The optional levels default to the cymbal's mix. */
export interface SynthMetalOptions {
  /** Seconds. */
  readonly duration: number;
  /** Seconds to decay by 60 dB. */
  readonly t60: number;
  /** Multiplier on the six square-wave frequencies. The cymbal uses 1.7, the ride 1.3. */
  readonly frequencyScale: number;
  readonly seed: number;
  /** White noise level. Default 0.6. */
  readonly noise?: number;
  /** Level of the six squares. Default 0.12. */
  readonly squares?: number;
  /** Attack ramp in seconds. Default 0.001. */
  readonly attack?: number;
}

/**
 * Metallic noise: six detuned band-limited squares (205.3 … 800 Hz ×
 * `frequencyScale`) plus white noise, decaying. Cymbals and hi-hats. Not
 * normalised.
 */
export function renderMetal(o: SynthMetalOptions, sr: number): Float32Array {
  requirePositive("renderMetal", {
    sampleRate: sr,
    duration: o.duration,
    t60: o.t60,
    frequencyScale: o.frequencyScale,
  });
  if (o.attack !== undefined)
    requireNonNegative("renderMetal", { attack: o.attack });
  requireFinite("renderMetal", {
    noise: o.noise ?? 0,
    squares: o.squares ?? 0,
  });
  const { duration, t60, seed } = o;
  const freqScale = o.frequencyScale;
  const noiseLevel = o.noise ?? 0.6;
  const squareLevel = o.squares ?? 0.12;
  const attackN = Math.max(1, (o.attack ?? 0.001) * sr);
  const n = samples(duration, sr);
  const out = whiteNoise(n, seed);
  const rng = seededRandom(seed);
  const freqs = [205.3, 304.4, 369.6, 522.7, 540, 800].map(
    (f) => f * freqScale * (1 + 0.01 * (rng() - 0.5)),
  );
  const phases = freqs.map(() => rng());
  const decayK = t60Coef(t60, sr);
  let decay = 1;
  for (let i = 0; i < n; i++) {
    let v = 0;
    for (let k = 0; k < freqs.length; k++) {
      const dt = freqs[k]! / sr;
      let p = phases[k]!;
      let q = p + 0.5;
      if (q >= 1) q -= 1;
      v += 2 * p - 1 - polyBlep(p, dt) - (2 * q - 1 - polyBlep(q, dt));
      p += dt;
      if (p >= 1) p -= 1;
      phases[k] = p;
    }
    out[i] =
      (out[i]! * noiseLevel + v * squareLevel) *
      Math.min(1, i / attackN) *
      decay;
    decay *= decayK;
  }
  return out;
}

/** Cymbal: a bright wash, high-passed. */
export function renderCymbal(
  sr: number,
  seed: number,
  duration = 2,
  t60 = 1.6,
): Float32Array {
  const out = renderMetal({ duration, t60, frequencyScale: 1.7, seed }, sr);
  biquad(out, "highpass", 5200, 0.7, sr);
  biquad(out, "peaking", 9000, 0.8, sr, 3);
  return finish(out, sr, 0.1);
}

/**
 * Jazz ride cymbal: the stick's bright, glassy ping over a long, darker
 * wash that shimmers on after it.
 */
export function renderRide(
  sr: number,
  seed: number,
  duration = 2.4,
): Float32Array {
  const rng = seededRandom(seed);
  const wash = renderMetal(
    { duration, t60: 4.5, frequencyScale: 1.3, seed },
    sr,
  );
  biquad(wash, "highpass", 2400, 0.7, sr);
  biquad(wash, "peaking", 5200, 0.8, sr, 2);
  biquad(wash, "lowpass", Math.min(11000, sr * 0.45), 0.7, sr);
  const ping = renderModal(
    {
      frequency: 2950 * (1 + 0.02 * (rng() - 0.5)),
      duration,
      partials: [
        { ratio: 1, amp: 1, t60: 0.6 },
        { ratio: 1.41, amp: 0.5, t60: 0.45, cents: 8 },
        { ratio: 1.83, amp: 0.45, t60: 0.38 },
        { ratio: 2.37, amp: 0.3, t60: 0.3 },
        { ratio: 2.96, amp: 0.2, t60: 0.22 },
      ],
      attack: 0.0004,
      strike: 0.3,
      strikeFrequency: Math.min(sr * 0.4, 8000),
      strikeTime: 0.002,
      seed: seed + 3,
    },
    sr,
  );
  normalize(wash, 1);
  normalize(ping, 1);
  const out = new Float32Array(wash.length);
  for (let i = 0; i < out.length; i++)
    out[i] = 0.55 * wash[i]! + 0.6 * ping[i]!;
  return finish(out, sr, 0.15);
}

/** A soft, low "lub": a dropping sine and a dark thud, low-passed. */
export function renderHeartbeat(sr: number, seed: number): Float32Array {
  const n = samples(0.4, sr);
  const out = new Float32Array(n);
  addThump(out, sr, {
    at: 0,
    frequency: 72,
    glideTo: 40,
    sweep: 0.04,
    t60: 0.3,
    gain: 1,
    attack: 0.004,
  });
  const thud = decayingNoise(samples(0.06, sr), sr, seed, 0.003, 0.05);
  onePoleLP(thud, 300, sr);
  for (let i = 0; i < thud.length; i++) out[i] = out[i]! + thud[i]! * 0.6;
  biquad(out, "lowpass", 380, 0.7, sr);
  return finish(out, sr, 0.05);
}

/**
 * Snare: two tuned head modes with a small pitch drop, a bright noise crack
 * and a wire tail of `tail` seconds (t60).
 */
function snareVoice(
  sr: number,
  seed: number,
  tone: number,
  tail: number,
): Float32Array {
  const rng = seededRandom(seed);
  const n = samples(Math.max(0.25, tail * 1.5), sr);
  const out = new Float32Array(n);
  const f0 = tone * (1 + 0.02 * (rng() - 0.5));
  const modes = [
    { ratio: 1, amp: 1, t60: 0.11 },
    { ratio: 1.72, amp: 0.55, t60: 0.07 },
  ];
  for (const m of modes) {
    const k = t60Coef(m.t60, sr);
    let d = 1;
    let p = rng();
    for (let i = 0; i < n; i++) {
      const bend = 1 + 0.12 * Math.exp(-i / (0.01 * sr));
      out[i] = out[i]! + 0.55 * m.amp * d * sinCycles(p);
      p += (f0 * m.ratio * bend) / sr;
      p -= Math.floor(p);
      d *= k;
    }
  }
  const noise = whiteNoise(n, seed + 3);
  biquad(noise, "highpass", 1100, 0.7, sr);
  biquad(noise, "peaking", Math.min(4200, sr * 0.4), 0.9, sr, 4);
  biquad(noise, "lowpass", Math.min(13000, sr * 0.45), 0.7, sr);
  const nk = t60Coef(tail, sr);
  const crackN = 0.004 * sr;
  const rampN = Math.max(1, 0.0004 * sr);
  let d = 1;
  for (let i = 0; i < n; i++) {
    const crack = 1.4 * Math.exp(-i / crackN);
    out[i] = out[i]! + noise[i]! * (0.8 * d + crack) * Math.min(1, i / rampN);
    d *= nk;
  }
  saturate(out, 1.6);
  return finish(out, sr, 0.02);
}

/** Tight snare: a tuned body around 190 Hz under a bright crack. */
export function renderSnare(sr: number, seed: number): Float32Array {
  return snareVoice(sr, seed, 190, 0.2);
}

/** The crisp snare of a chopped breakbeat: higher (235 Hz) and shorter. */
export function renderBreakSnare(sr: number, seed: number): Float32Array {
  return snareVoice(sr, seed, 235, 0.12);
}

/** The hats' and crash's metal: harder and squarer than the cymbal's mix. */
function hatMetal(
  sr: number,
  seed: number,
  duration: number,
  t60: number,
  frequencyScale: number,
  noise: number,
): Float32Array {
  return renderMetal(
    {
      duration,
      t60,
      frequencyScale,
      seed,
      noise,
      squares: 0.15,
      attack: 0.0003,
    },
    sr,
  );
}

/** Closed hi-hat: a tick of metal, high-passed at 7 kHz. */
export function renderHatClosed(sr: number, seed: number): Float32Array {
  const out = hatMetal(sr, seed, 0.09, 0.055, 1.6, 0.35);
  biquad(out, "highpass", Math.min(7000, sr * 0.4), 0.7, sr);
  biquad(out, "peaking", Math.min(10000, sr * 0.42), 1, sr, 3);
  return finish(out, sr, 0.008);
}

/** Open hi-hat: the same metal ringing for about half a second. */
export function renderHatOpen(sr: number, seed: number): Float32Array {
  const t60 = 0.45;
  const out = hatMetal(sr, seed, t60 * 1.15, t60, 1.6, 0.4);
  biquad(out, "highpass", Math.min(6500, sr * 0.4), 0.7, sr);
  biquad(out, "peaking", Math.min(9500, sr * 0.42), 0.9, sr, 3);
  return finish(out, sr, 0.04);
}

/** The hi-hat closed with the foot: a short, tight "chick" and a puff of air. */
export function renderHatPedal(sr: number, seed: number): Float32Array {
  const out = renderMetal(
    { duration: 0.16, t60: 0.07, frequencyScale: 2.2, seed },
    sr,
  );
  biquad(out, "highpass", 3800, 0.7, sr);
  biquad(out, "peaking", Math.min(7200, sr * 0.42), 1.2, sr, 4);
  normalize(out, 1);
  const air = decayingNoise(out.length, sr, seed + 9, 0.003, 0.04);
  biquad(air, "bandpass", 2600, 0.9, sr);
  normalize(air, 1);
  for (let i = 0; i < out.length; i++) out[i] = out[i]! + 0.25 * air[i]!;
  return finish(out, sr, 0.02);
}

/** Crash: a hard, bright splash of metal and noise with body from 3 kHz and a long wash. */
export function renderCrash(sr: number, seed: number): Float32Array {
  const t60 = 1.8;
  const out = hatMetal(sr, seed, t60 * 1.2, t60, 2.4, 0.9);
  // A splash on the attack: extra noise that dies within about 60 ms.
  const hit = whiteNoise(samples(0.12, sr), seed + 9);
  const splashN = 0.03 * sr;
  for (let i = 0; i < hit.length; i++)
    out[i] = out[i]! + 0.9 * hit[i]! * Math.exp(-i / splashN);
  biquad(out, "highpass", 2800, 0.7, sr);
  biquad(out, "peaking", Math.min(5500, sr * 0.42), 0.8, sr, 3);
  biquad(out, "lowpass", Math.min(14000, sr * 0.45), 0.7, sr);
  return finish(out, sr, 0.15);
}

/** Big drum: a deep, soft-beater boom with a long skin ring. */
export function renderBigDrum(sr: number, seed: number): Float32Array {
  const rng = seededRandom(seed);
  const out = membrane(sr, seed, {
    freq: 68 * (1 + 0.03 * (rng() - 0.5)),
    seconds: 1.2,
    t60: [0.95, 0.45, 0.25],
    bend: 0.18,
    stickHz: 900,
    stick: 0.35,
    drive: 1.3,
  });
  biquad(out, "lowpass", 2200, 0.7, sr);
  return finish(out, sr, 0.1);
}

/**
 * Woodblock (rendered at WOODBLOCK_ROOT): a hollow, dry "tok" with a strong
 * fundamental, faint upper modes and a hard stick click.
 */
export function renderWoodblock(sr: number, seed: number): Float32Array {
  const rng = seededRandom(seed);
  const out = renderModal(
    {
      frequency: midiHz(WOODBLOCK_ROOT) * (1 + 0.012 * (rng() - 0.5)),
      duration: 0.2,
      partials: [
        { ratio: 1, amp: 1, t60: 0.075 },
        { ratio: 1.98, amp: 0.18, t60: 0.04 },
        { ratio: 3.14, amp: 0.1, t60: 0.025 },
        { ratio: 0.5, amp: 0.12, t60: 0.05 },
      ],
      attack: 0.0002,
      strike: 0.22,
      strikeFrequency: Math.min(3200, sr * 0.4),
      strikeTime: 0.002,
      seed,
    },
    sr,
  );
  biquad(out, "highpass", 300, 0.7, sr);
  return finish(out, sr, 0.015);
}

/** Anvil (rendered at ANVIL_ROOT): bright, ringing steel struck hard. */
export function renderAnvil(sr: number, seed: number): Float32Array {
  const frequency = midiHz(ANVIL_ROOT);
  const t60 = 1.1;
  const out = renderModal(
    {
      frequency,
      duration: 1.4,
      partials: [
        { ratio: 1, amp: 1, t60 },
        { ratio: 2.76, amp: 0.7, t60: t60 * 0.8 },
        { ratio: 3.93, amp: 0.35, t60: t60 * 0.6, cents: 7 },
        { ratio: 5.4, amp: 0.45, t60: t60 * 0.55 },
        { ratio: 6.9, amp: 0.2, t60: t60 * 0.35 },
        { ratio: 8.93, amp: 0.25, t60: t60 * 0.3 },
        { ratio: 11.3, amp: 0.1, t60: t60 * 0.2 },
      ],
      attack: 0.0003,
      strike: 0.156,
      strikeFrequency: Math.min(sr * 0.4, frequency * 4),
      strikeTime: 0.004,
      seed,
    },
    sr,
  );
  biquad(out, "highpass", frequency * 0.5, 0.7, sr);
  return finish(out, sr, 0.1);
}

/** A clock's escapement: a small, dry metal click over the case's wooden knock. */
function escapement(sr: number, seed: number, tock: boolean): Float32Array {
  const rng = seededRandom(seed);
  const duration = 0.09;
  const click = renderModal(
    {
      frequency: (tock ? 2350 : 3150) * (1 + 0.02 * (rng() - 0.5)),
      duration,
      partials: [
        { ratio: 1, amp: 1, t60: 0.035 },
        { ratio: 1.73, amp: 0.5, t60: 0.025 },
        { ratio: 2.61, amp: 0.3, t60: 0.015 },
      ],
      attack: 0.0002,
      strike: 0.4,
      strikeFrequency: Math.min(sr * 0.4, 6500),
      strikeTime: 0.0015,
      seed,
    },
    sr,
  );
  const knock = renderModal(
    {
      frequency: tock ? 520 : 640,
      duration,
      partials: [
        { ratio: 1, amp: 1, t60: 0.05 },
        { ratio: 2.57, amp: 0.4, t60: 0.03 },
      ],
      attack: 0.0004,
      strike: 0,
      strikeFrequency: 1000,
      seed: seed + 1,
    },
    sr,
  );
  normalize(click, 1);
  normalize(knock, 1);
  const out = new Float32Array(click.length);
  const knockGain = tock ? 0.55 : 0.4;
  for (let i = 0; i < out.length; i++)
    out[i] = 0.7 * click[i]! + knockGain * knock[i]!;
  biquad(out, "highpass", 300, 0.7, sr);
  return finish(out, sr, 0.01);
}

/** A clock's tick: the higher, brighter half of the pair. */
export function renderClockTick(sr: number, seed: number): Float32Array {
  return escapement(sr, seed, false);
}

/** A clock's tock: the lower, rounder half of the pair. */
export function renderClockTock(sr: number, seed: number): Float32Array {
  return escapement(sr, seed, true);
}

interface GongPartial {
  readonly ratio: number;
  readonly amp: number;
  readonly t60: number;
  /** Seconds for the partial to bloom in after the strike. */
  readonly bloom: number;
}

const GONG_PARTIALS: readonly GongPartial[] = [
  { ratio: 1, amp: 1, t60: 4.6, bloom: 0.012 },
  { ratio: 1.47, amp: 0.55, t60: 3.8, bloom: 0.05 },
  { ratio: 2.09, amp: 0.65, t60: 3.3, bloom: 0.12 },
  { ratio: 2.56, amp: 0.45, t60: 2.9, bloom: 0.2 },
  { ratio: 3.14, amp: 0.5, t60: 2.5, bloom: 0.28 },
  { ratio: 3.73, amp: 0.38, t60: 2.1, bloom: 0.34 },
  { ratio: 4.41, amp: 0.32, t60: 1.8, bloom: 0.4 },
  { ratio: 5.18, amp: 0.26, t60: 1.5, bloom: 0.45 },
  { ratio: 6.02, amp: 0.2, t60: 1.2, bloom: 0.5 },
  { ratio: 7.3, amp: 0.14, t60: 0.95, bloom: 0.55 },
  { ratio: 8.9, amp: 0.09, t60: 0.75, bloom: 0.6 },
];

/**
 * Gong around 104 Hz: inharmonic partials, each with a beating twin, whose
 * upper modes bloom in over half a second after a soft felt strike. The
 * whole sound glides down about 20 cents and decays slowly. Partials that
 * would reach 0.45 × sampleRate are left out.
 */
export function renderGong(sr: number, seed: number): Float32Array {
  const rng = seededRandom(seed);
  const frequency = 104;
  const n = samples(4.2, sr);
  const out = new Float32Array(n);
  const glideDepth = 0.012;
  const glideK = Math.exp(-1 / (0.45 * sr));
  for (const p of GONG_PARTIALS) {
    for (const twin of [0, 1]) {
      const cents = twin === 0 ? 0 : 3 + 6 * rng();
      const f = frequency * p.ratio * Math.pow(2, cents / 1200);
      if (f * (1 + glideDepth) >= sr * 0.45) continue;
      const amp = p.amp * (twin === 0 ? 1 : 0.45);
      const decayK = t60Coef(p.t60, sr);
      const bloomK = Math.exp(-1 / (Math.max(0.002, p.bloom) * sr));
      let decay = 1;
      let bloom = 1;
      let phase = rng();
      let glide = 1;
      for (let i = 0; i < n; i++) {
        out[i] = out[i]! + amp * (1 - bloom) * decay * sinCycles(phase);
        phase += (f * (1 + glideDepth * glide)) / sr;
        phase -= Math.floor(phase);
        decay *= decayK;
        bloom *= bloomK;
        glide *= glideK;
      }
    }
  }
  // The felt mallet: a soft low thud and a puff of dark noise.
  addThump(out, sr, {
    at: 0,
    frequency: frequency * 0.9,
    glideTo: frequency * 0.6,
    sweep: 0.05,
    t60: 0.25,
    gain: 0.9,
    attack: 0.004,
  });
  const puff = decayingNoise(samples(0.08, sr), sr, seed + 5, 0.002, 0.05);
  onePoleLP(puff, 600, sr);
  for (let i = 0; i < puff.length; i++) out[i] = out[i]! + puff[i]! * 0.8;
  biquad(out, "highpass", 45, 0.7, sr);
  biquad(out, "lowpass", 6000, 0.7, sr);
  return finish(out, sr, 0.4);
}
