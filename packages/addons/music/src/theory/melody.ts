import type { RandomService } from "@yagejs/core";
import { finite } from "../core/score.js";
import { nearestPitchClass, pitchClass } from "./pitch.js";
import { parseRhythm, type PatternNote } from "./patterns.js";
import {
  checkScale,
  chordPitchClasses,
  degreeToMidi,
  inScale,
  midiToDegree,
  snapToScale,
  type Tonality,
} from "./scales.js";

/** Bars in one phrase from `generateMelody`. */
export const MELODY_BARS = 8;

/**
 * The only random capability `generateMelody` needs. Core's `RandomService`
 * (`this.use(RandomKey)` in a component, or `createRandomService(seed)`)
 * implements it. `float()` must return a number in [0, 1).
 */
export type MelodyRandom = Pick<RandomService, "float">;

/** Options for `generateMelody`. */
export interface MelodyOptions extends Tonality {
  /** Lowest MIDI note of the melody. */
  readonly low: number;
  /** Highest MIDI note. At least an octave above `low`. */
  readonly high: number;
  /**
   * Two-bar rhythms in `parseRhythm` form (`x` onset, `_` hold, `.` rest).
   * The phrase picks one for its motif and another for its contrast.
   */
  readonly rhythms: readonly string[];
  /** Pattern characters per bar. Default 16, sixteenths in 4/4. */
  readonly stepsPerBar?: number;
  /** Quarter-note beats per pattern character. Default 0.25. */
  readonly stepBeats?: number;
}

/** One note of a generated phrase. */
export interface MelodyNote {
  /** Bar inside the phrase, 0 to 7. */
  readonly bar: number;
  /** Pattern character inside the bar. */
  readonly step: number;
  /** Quarter-note beats from the start of the bar. */
  readonly beat: number;
  /** Length in pattern characters. */
  readonly steps: number;
  /** Length in quarter-note beats. */
  readonly duration: number;
  /** MIDI note. */
  readonly note: number;
  /** Linear gain, 0..1. Downbeats and the phrase's highest note are louder. */
  readonly velocity: number;
}

type Chords = readonly (readonly number[])[];

interface Context {
  readonly tonic: number;
  readonly scale: Tonality["scale"];
  readonly low: number;
  readonly high: number;
  readonly stepsPerBar: number;
  readonly chords: Chords;
  readonly draw: () => number;
}

function chordAt(ctx: Context, bar: number): readonly number[] {
  return ctx.chords[bar % ctx.chords.length]!;
}

function isStrong(ctx: Context, step: number): boolean {
  const half = ctx.stepsPerBar / 2;
  return (
    step % ctx.stepsPerBar === 0 ||
    (Number.isInteger(half) && step % half === 0)
  );
}

/** Chord tones that are also in the melody's scale, else every chord tone. */
function stableTones(ctx: Context, chord: readonly number[]): number[] {
  const pcs = chordPitchClasses(chord);
  const inKey = pcs.filter((pc) => inScale(ctx.tonic, ctx.scale, pc));
  return inKey.length > 0 ? inKey : pcs;
}

function fold(ctx: Context, midi: number): number {
  let m = midi;
  while (m > ctx.high) m -= 12;
  while (m < ctx.low) m += 12;
  return m;
}

function chordToneNear(
  ctx: Context,
  chord: readonly number[],
  target: number,
): number {
  return fold(ctx, nearestPitchClass(target, stableTones(ctx, chord)));
}

function degreeOf(ctx: Context, midi: number): number {
  return (
    midiToDegree(
      ctx.tonic,
      ctx.scale,
      snapToScale(ctx.tonic, ctx.scale, midi),
    ) ?? 0
  );
}

function noteAt(ctx: Context, degree: number): number {
  return degreeToMidi(ctx.tonic, ctx.scale, degree);
}

/** A fresh line over `rhythm`, starting near `start`. */
function walk(
  ctx: Context,
  rhythm: readonly PatternNote[],
  barOffset: number,
  start: number,
): number[] {
  const out: number[] = [];
  let prev = start;
  let dir = ctx.draw() < 0.5 ? -1 : 1;
  let run = 0;
  for (let k = 0; k < rhythm.length; k++) {
    const r = rhythm[k]!;
    const chord = chordAt(
      ctx,
      barOffset + Math.floor(r.step / ctx.stepsPerBar),
    );
    const strong = isStrong(ctx, r.step);
    let next: number;
    if (k === 0) {
      next = chordToneNear(ctx, chord, start);
    } else if (strong) {
      // Aim a little along the current direction, then land on a chord tone.
      const aim = prev + dir * (1 + Math.floor(ctx.draw() * 3));
      next = chordToneNear(ctx, chord, aim);
      if (next === prev && ctx.draw() < 0.6)
        next = chordToneNear(ctx, chord, prev + dir * 4);
    } else {
      const roll = ctx.draw();
      const d = degreeOf(ctx, prev);
      if (roll < 0.58) next = noteAt(ctx, d + dir);
      else if (roll < 0.8) next = noteAt(ctx, d + 2 * dir);
      else if (roll < 0.9) next = prev;
      else
        next = chordToneNear(
          ctx,
          chord,
          prev - dir * (3 + Math.floor(ctx.draw() * 3)),
        );
    }
    // Stay inside the range and turn around at its edges.
    if (next > ctx.high) {
      next = noteAt(ctx, degreeOf(ctx, prev) - 1);
      dir = -1;
      run = 0;
    } else if (next < ctx.low) {
      next = noteAt(ctx, degreeOf(ctx, prev) + 1);
      dir = 1;
      run = 0;
    }
    next = fold(ctx, next);
    if (strong) next = chordToneNear(ctx, chord, next);
    if (next !== prev) {
      run++;
      if (run >= 3 && ctx.draw() < 0.5) {
        dir = -dir;
        run = 0;
      }
    }
    out.push(next);
    prev = next;
  }
  return out;
}

/** The motif's contour, in scale steps, from a new starting note. */
function sequence(
  ctx: Context,
  motif: readonly number[],
  rhythm: readonly PatternNote[],
  barOffset: number,
  start: number,
): number[] {
  const out: number[] = [];
  const d0 = degreeOf(ctx, motif[0]!);
  const s0 = degreeOf(ctx, start);
  for (let k = 0; k < motif.length; k++) {
    const r = rhythm[k]!;
    let m = noteAt(ctx, s0 + (degreeOf(ctx, motif[k]!) - d0));
    if (isStrong(ctx, r.step)) {
      // Strong beats must be chord tones: move to the nearest one.
      const chord = chordAt(
        ctx,
        barOffset + Math.floor(r.step / ctx.stepsPerBar),
      );
      const tones = stableTones(ctx, chord);
      if (!tones.includes(pitchClass(m))) m = nearestPitchClass(m, tones);
    }
    out.push(fold(ctx, m));
  }
  return out;
}

function velocityFor(
  ctx: Context,
  step: number,
  stepBeats: number,
  isPeak: boolean,
): number {
  const onBeat = Number.isInteger(step * stepBeats);
  const base =
    step % ctx.stepsPerBar === 0
      ? 0.86
      : isStrong(ctx, step)
        ? 0.78
        : onBeat
          ? 0.68
          : 0.58;
  return Math.min(1, base + (isPeak ? 0.08 : 0));
}

function validate(
  options: MelodyOptions,
  chords: Chords,
  stepsPerBar: number,
  stepBeats: number,
): void {
  checkScale("generateMelody", options.scale);
  finite("generateMelody.tonic", options.tonic, -Number.MAX_VALUE);
  finite("generateMelody.low", options.low, -Number.MAX_VALUE);
  finite("generateMelody.high", options.high, options.low + 12);
  if (!Number.isInteger(stepsPerBar) || stepsPerBar < 1)
    throw new Error(
      `generateMelody.stepsPerBar: must be a whole number of at least 1, got ${stepsPerBar}.`,
    );
  finite("generateMelody.stepBeats", stepBeats, Number.MIN_VALUE);
  if (options.rhythms.length === 0)
    throw new Error("generateMelody.rhythms: must not be empty.");
  for (const rhythm of options.rhythms)
    if (rhythm.length > 2 * stepsPerBar)
      throw new Error(
        `generateMelody.rhythms: "${rhythm}" is longer than two bars of ${stepsPerBar} steps.`,
      );
  if (chords.length === 0 || chords.some((c) => c.length === 0))
    throw new Error(
      "generateMelody: chords must hold at least one chord, and every chord at least one note.",
    );
}

/**
 * One eight-bar melody over `chords`, built like a folk tune: a two-bar
 * motif, the motif repeated from a new note over bars 3 and 4, a contrasting
 * pair that climbs a little, and the motif again ending on the last chord's
 * root, held to the end of the phrase. Notes move mostly by scale step, land
 * on chord tones on the downbeat and the middle of each bar, and stay inside
 * `[low, high]` and the scale.
 *
 * `chords` holds one chord per bar, as MIDI notes or pitch classes with the
 * root first. A shorter list repeats, so four chords cover the phrase twice.
 * The same `random` state gives the same melody; the generator draws from
 * nothing else.
 */
export function generateMelody(
  options: MelodyOptions,
  chords: Chords,
  random: MelodyRandom,
): MelodyNote[] {
  const stepsPerBar = options.stepsPerBar ?? 16;
  const stepBeats = options.stepBeats ?? 0.25;
  validate(options, chords, stepsPerBar, stepBeats);
  const rhythms = options.rhythms
    .map((r) => parseRhythm(r))
    .filter((r) => r.length > 0);
  if (rhythms.length === 0)
    throw new Error(
      "generateMelody.rhythms: at least one rhythm must hold a note.",
    );
  const ctx: Context = {
    tonic: options.tonic,
    scale: options.scale,
    low: options.low,
    high: options.high,
    stepsPerBar,
    chords,
    draw: () => {
      const value = random.float();
      if (!(value >= 0 && value < 1))
        throw new Error(
          `generateMelody: random.float() must return a number in [0, 1), got ${value}.`,
        );
      return value;
    },
  };

  const ia = Math.floor(ctx.draw() * rhythms.length);
  let ib = Math.floor(ctx.draw() * rhythms.length);
  if (rhythms.length > 1 && ib === ia) ib = (ib + 1) % rhythms.length;
  const rA = rhythms[ia]!;
  const rB = rhythms[ib]!;
  const centre = Math.round((ctx.low + ctx.high) / 2);

  const a = walk(ctx, rA, 0, centre + Math.floor(ctx.draw() * 5) - 2);
  const a2 = sequence(
    ctx,
    a,
    rA,
    2,
    chordToneNear(ctx, chordAt(ctx, 2), a[0]!),
  );
  const b = walk(
    ctx,
    rB,
    4,
    Math.min(ctx.high - 2, (a2[a2.length - 1] ?? centre) + 2),
  );
  const a3 = sequence(
    ctx,
    a,
    rA,
    6,
    chordToneNear(ctx, chordAt(ctx, 6), a[0]!),
  );

  // Cadence: the last note lands on the last chord's root.
  const lastChord = chordAt(ctx, MELODY_BARS - 1);
  const root = lastChord[0]!;
  const tones = stableTones(ctx, lastChord);
  const cadence = tones.includes(pitchClass(root))
    ? root
    : (lastChord[1] ?? root);
  if (a3.length > 0)
    a3[a3.length - 1] = fold(
      ctx,
      nearestPitchClass(a3[a3.length - 1]!, [pitchClass(cadence)]),
    );

  const parts = [
    { notes: a, rhythm: rA, bar: 0 },
    { notes: a2, rhythm: rA, bar: 2 },
    { notes: b, rhythm: rB, bar: 4 },
    { notes: a3, rhythm: rA, bar: 6 },
  ];
  let peak = -Infinity;
  for (const p of parts) for (const m of p.notes) peak = Math.max(peak, m);

  const out: MelodyNote[] = [];
  for (const p of parts) {
    p.rhythm.forEach((r, k) => {
      const note = p.notes[k]!;
      const isLast = p.bar === 6 && k === p.rhythm.length - 1;
      const bar = p.bar + Math.floor(r.step / stepsPerBar);
      const step = r.step % stepsPerBar;
      const steps = isLast
        ? Math.max(r.steps, stepsPerBar * (MELODY_BARS - bar) - step)
        : r.steps;
      out.push({
        bar,
        step,
        beat: step * stepBeats,
        steps,
        duration: steps * stepBeats,
        note,
        velocity: velocityFor(ctx, r.step, stepBeats, note === peak),
      });
    });
  }
  return out;
}
