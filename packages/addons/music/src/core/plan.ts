import { createRandomService } from "@yagejs/core";
import type { SoundRef } from "@yagejs/audio";
import {
  compileSong,
  finite,
  musicJitter,
  validateBar,
  validateMusicOptions,
  type CompiledSong,
  type ValidBar,
} from "./score.js";
import type {
  MusicBarNote,
  MusicChordState,
  MusicHarmony,
  MusicPlan,
  MusicPlanOptions,
  MusicPlannedBar,
  MusicPlannedNote,
  MusicSong,
} from "./types.js";
/** The chord state of a harmony entry, with the key that holds. */
export function musicChordState(
  entry: Omit<MusicHarmony, "beat"> | undefined,
  key: number | null,
): MusicChordState {
  if (!entry) return { chord: [], root: null, key };
  return {
    chord: [...entry.chord],
    root: entry.root ?? Math.min(...entry.chord) % 12,
    key: entry.key ?? key,
  };
}
/** Seed and humanize settings a plan shares with the player. */
export interface PlanSettings {
  seed: number;
  humanize: number;
  humanizeVelocity: number;
  rootNoteOf: ((source: SoundRef) => number | undefined) | undefined;
}
/** A harmony entry that holds, and the key that holds with it. */
interface HarmonyHold {
  entry: MusicHarmony | undefined;
  key: number | null;
}
const NO_HARMONY: HarmonyHold = { entry: undefined, key: null };
interface BarState extends MusicPlannedBar {
  end: number;
  endBeat: number;
  /** The chord entry and key that hold at the start of the bar, before its own entries. */
  chordBefore: HarmonyHold;
  /** The chord entry and key that hold at the end of the bar. */
  chordAtEnd: HarmonyHold;
}
/** Bars kept before the bar at the playhead, for queries about the recent past. */
const BARS_BEHIND = 4;
interface NoteState extends MusicPlannedNote {
  /** Start before timing humanize. */
  nominal: number;
}
/** Each bar's generator gets its own seed, so a bar's notes depend on its index only. */
function barSeed(seed: number, bar: number): number {
  return (
    (Math.imul(seed ^ 0x85ebca6b, 0xc2b2ae35) ^
      Math.imul(bar + 1, 0x27d4eb2f)) >>>
    0
  );
}
/** What a note sounds like, apart from its place in the song. */
export type VoicedNote = Omit<MusicPlannedNote, "bar" | "index" | "layer">;
/**
 * Turns notes into samples, rates and volumes: the nearest root, variants
 * that take turns, velocity curve, holds and bends. Planners and phrases each
 * keep their own, so variant turns stay reproducible.
 */
export class MusicVoicer {
  private readonly turns = new Map<string, number>();
  private readonly roots: Record<string, number[]> = {};
  constructor(
    private readonly instruments: CompiledSong["instruments"],
    rootNoteOf: ((source: SoundRef) => number | undefined) | undefined,
  ) {
    for (const [name, instrument] of Object.entries(instruments))
      this.roots[name] = instrument.samples.map(
        (sample) => sample.rootNote ?? rootNoteOf?.(sample.source) ?? 60,
      );
  }
  /**
   * Voice `note` starting at `time` seconds, with `secondsPerBeat` for its
   * duration and bend, and `velocity` after any humanize.
   */
  voice(
    note: MusicBarNote,
    time: number,
    secondsPerBeat: number,
    velocity: number,
  ): VoicedNote {
    const instrument = this.instruments[note.instrument]!;
    const roots = this.roots[note.instrument]!;
    // The nearest root; samples that share it take turns.
    const target = note.note ?? roots[0]!;
    let root = roots[0]!;
    for (const candidate of roots)
      if (Math.abs(candidate - target) < Math.abs(root - target))
        root = candidate;
    const variants = roots.flatMap((r, i) => (r === root ? [i] : []));
    const key = `${note.instrument}\u0000${root}`;
    const turn = this.turns.get(key) ?? 0;
    this.turns.set(key, turn + 1);
    const sample = instrument.samples[variants[turn % variants.length]!]!;
    const speed =
      instrument.pitched && note.note !== undefined
        ? 2 ** ((note.note - root) / 12)
        : 1;
    const duration = note.duration ?? 1;
    const held = Math.min(duration * secondsPerBeat, instrument.maxHold);
    return {
      time,
      instrument: note.instrument,
      source: sample.source,
      // A voice's volume stops at 1, so a channel carries the gain above it.
      volume:
        Math.min(1, instrument.gain) * velocity ** instrument.velocityCurve,
      gain: Math.max(1, instrument.gain),
      pan: instrument.pan,
      speed,
      ...(note.bend
        ? {
            bend: {
              speed: speed * 2 ** (note.bend / 12),
              at: time,
              duration: (note.bendTime ?? duration) * secondsPerBeat,
            },
          }
        : {}),
      releaseAt: time + held,
      release: instrument.release,
      loop: instrument.sustain,
    };
  }
}
/**
 * Arranges a song one bar at a time, in order, and turns each bar into the
 * notes the player books. `planMusic` and `MusicPlayer` share it, so a plan
 * is what the player plays. Times count seconds from the song start.
 */
export class MusicPlanner {
  /** Arranged bars still kept: the recent past and the booked window. */
  private bars: BarState[] = [];
  private notes: NoteState[] = [];
  /** Index of `notes[0]` among every note of the song. */
  private base = 0;
  private count = 0;
  private readonly voicer: MusicVoicer;
  private readonly parameterNames: string[];
  constructor(
    readonly score: CompiledSong,
    private readonly settings: PlanSettings,
    private readonly parametersAt: (
      start: number,
    ) => Readonly<Record<string, number>>,
    /** Runs `arrange` and the bar check; the player records failures through it. */
    private readonly call: (run: () => ValidBar) => ValidBar = (run) => run(),
    private readonly check?: (bar: ValidBar) => void,
  ) {
    this.voicer = new MusicVoicer(score.instruments, settings.rootNoteOf);
    this.parameterNames = Object.values(score.layers).flatMap((layer) =>
      layer.parameter === undefined ? [] : [layer.parameter],
    );
  }
  /** Seconds from the song start to the end of the last arranged bar. */
  get end(): number {
    return this.bars.at(-1)?.end ?? 0;
  }
  /** Index after the last arranged note. */
  get noteEnd(): number {
    return this.count;
  }
  /** The kept arranged bars, in order. `planMusic` keeps every bar. */
  get arranged(): readonly MusicPlannedBar[] {
    return this.bars;
  }
  /** Index of the next bar `next` arranges. */
  get nextBar(): number {
    return (this.bars.at(-1)?.bar ?? -1) + 1;
  }
  /**
   * Arrange bars until they cover `time`. Only booking calls this, for times
   * inside the booked window; queries read what is arranged.
   */
  ensureTime(time: number): void {
    while (this.end <= time) this.next();
  }
  /** Arrange the next bar. */
  next(): MusicPlannedBar {
    const index = this.nextBar;
    const previous = this.bars.at(-1);
    const start = previous?.end ?? 0;
    const beat = previous?.endBeat ?? 0;
    const parameters: Record<string, number> = {};
    for (const name of this.parameterNames) parameters[name] = 0;
    Object.assign(parameters, this.parametersAt(start));
    const random = createRandomService(barSeed(this.settings.seed, index));
    // A throw leaves the planner as it was, so the same bar is tried again.
    const bar = this.call(() => {
      const valid = validateBar(
        this.score,
        index,
        this.score.arrange(index, parameters, random),
      );
      this.check?.(valid);
      return valid;
    });
    const beatsPerBar = this.score.beatsPerBar;
    const state: BarState = {
      bar: index,
      start,
      bpm: bar.bpm,
      beat,
      beatsPerBar,
      harmony: bar.harmony,
      ...(bar.sends ? { sends: bar.sends } : {}),
      end: start + (beatsPerBar * 60) / bar.bpm,
      endBeat: beat + beatsPerBar,
      chordBefore: previous?.chordAtEnd ?? NO_HARMONY,
      chordAtEnd: {
        entry: bar.harmony.at(-1) ?? previous?.chordAtEnd.entry,
        key:
          bar.harmony.findLast((h) => h.key !== undefined)?.key ??
          previous?.chordAtEnd.key ??
          null,
      },
    };
    this.bars.push(state);
    const order = bar.notes
      .map((note, i) => ({ note, i }))
      .sort((a, b) => a.note.beat - b.note.beat || a.i - b.i);
    for (const { note } of order) this.notes.push(this.planNote(state, note));
    return state;
  }
  private planNote(bar: BarState, note: MusicBarNote): NoteState {
    const { seed, humanize, humanizeVelocity } = this.settings;
    const instrument = this.score.instruments[note.instrument]!;
    const index = this.count++;
    const nominal = bar.start + (note.beat * 60) / bar.bpm;
    const time = Math.max(
      0,
      nominal + musicJitter(seed, index) * humanize * instrument.humanize,
    );
    let velocity = note.velocity ?? 1;
    if (humanizeVelocity > 0)
      velocity = Math.min(
        1,
        Math.max(
          0,
          velocity *
            (1 + musicJitter(seed ^ 0x9e3779b9, index) * humanizeVelocity),
        ),
      );
    return {
      ...this.voicer.voice(note, time, 60 / bar.bpm, velocity),
      bar: bar.bar,
      index,
      nominal,
      layer: note.layer ?? note.instrument,
    };
  }
  /**
   * The bar playing at `time`, without arranging. Past the last arranged bar
   * (or before the first kept one) it is an estimate: bars continue at that
   * bar's tempo, and the chord it ends on holds.
   */
  barAt(time: number): BarState {
    const t = Math.max(0, time);
    const beatsPerBar = this.score.beatsPerBar;
    const first = this.bars[0];
    const last = this.bars.at(-1);
    if (!first || !last)
      return this.estimate(0, 0, 0, this.score.bpm, NO_HARMONY, t);
    if (t >= last.end - 1e-9)
      return this.estimate(
        last.bar + 1,
        last.end,
        last.endBeat,
        last.bpm,
        last.chordAtEnd,
        t,
      );
    if (t < first.start - 1e-9) {
      const length = (beatsPerBar * 60) / first.bpm;
      const back = Math.min(first.bar, Math.ceil((first.start - t) / length));
      return this.estimate(
        first.bar - back,
        first.start - back * length,
        first.beat - back * beatsPerBar,
        first.bpm,
        first.chordBefore,
        t,
      );
    }
    for (let i = this.bars.length - 1; i > 0; i--)
      if (this.bars[i]!.start <= t + 1e-9) return this.bars[i]!;
    return first;
  }
  /** A bar `count` lengths after a known bar line, at a known tempo. */
  private estimate(
    bar: number,
    start: number,
    beat: number,
    bpm: number,
    chord: HarmonyHold,
    time: number,
  ): BarState {
    const beatsPerBar = this.score.beatsPerBar;
    const length = (beatsPerBar * 60) / bpm;
    const count = Math.max(0, Math.floor((time - start) / length + 1e-9));
    const at = start + count * length;
    return {
      bar: bar + count,
      start: at,
      bpm,
      beat: beat + count * beatsPerBar,
      beatsPerBar,
      harmony: [],
      end: at + length,
      endBeat: beat + (count + 1) * beatsPerBar,
      chordBefore: chord,
      chordAtEnd: chord,
    };
  }
  /** Quarter-note beats from the song start at `time`; an estimate past the arranged bars. */
  beatAt(time: number): number {
    const t = Math.max(0, time);
    const bar = this.barAt(t);
    return bar.beat + ((t - bar.start) * bar.bpm) / 60;
  }
  /** Seconds from the song start at quarter-note `beat`; an estimate past the arranged bars. */
  timeOfBeat(beat: number): number {
    const first = this.bars[0];
    const last = this.bars.at(-1);
    let bar: Pick<BarState, "start" | "beat" | "bpm"> = {
      start: 0,
      beat: 0,
      bpm: this.score.bpm,
    };
    if (first && last) {
      bar =
        beat >= last.endBeat - 1e-9
          ? { start: last.end, beat: last.endBeat, bpm: last.bpm }
          : first;
      if (beat < last.endBeat - 1e-9)
        for (let i = this.bars.length - 1; i > 0; i--)
          if (this.bars[i]!.beat <= beat + 1e-9) {
            bar = this.bars[i]!;
            break;
          }
    }
    return bar.start + ((beat - bar.beat) * 60) / bar.bpm;
  }
  /** The chord, root and key holding at `time`. */
  harmonyAt(time: number): MusicChordState {
    const t = Math.max(0, time);
    const bar = this.barAt(t);
    const inBar = ((t - bar.start) * bar.bpm) / 60;
    const sounding = bar.harmony.filter((h) => h.beat <= inBar + 1e-8);
    return musicChordState(
      sounding.at(-1) ?? bar.chordBefore.entry,
      sounding.findLast((h) => h.key !== undefined)?.key ?? bar.chordBefore.key,
    );
  }
  /** The arranged note at `index`, or undefined when its bar is not arranged. */
  note(index: number): NoteState | undefined {
    return index >= this.base ? this.notes[index - this.base] : undefined;
  }
  /**
   * Index of the first arranged note whose unhumanized start is at or after
   * `time`, or `noteEnd` when every arranged note is earlier.
   */
  firstNoteAt(time: number): number {
    const i = this.notes.findIndex((n) => n.nominal >= time - 1e-9);
    return i < 0 ? this.count : this.base + i;
  }
  /**
   * Forget notes before `index`, and bars more than a few bars behind the
   * one playing at `time`, so a long song keeps a bounded history.
   */
  prune(index: number, time: number): void {
    const drop = Math.min(index - this.base, this.notes.length);
    if (drop > 0) {
      this.notes = this.notes.slice(drop);
      this.base += drop;
    }
    const playing = this.bars.findIndex((bar) => bar.end > time);
    const keep = (playing < 0 ? this.bars.length - 1 : playing) - BARS_BEHIND;
    if (keep > 0) this.bars = this.bars.slice(keep);
  }
  /** Bars kept in memory. */
  get keptBars(): number {
    return this.bars.length;
  }
}
/** Strip the planner's working fields from a bar. */
function publicBar(bar: MusicPlannedBar): MusicPlannedBar {
  return {
    bar: bar.bar,
    start: bar.start,
    bpm: bar.bpm,
    beat: bar.beat,
    beatsPerBar: bar.beatsPerBar,
    harmony: bar.harmony.map((h) => ({ ...h, chord: [...h.chord] })),
    ...(bar.sends ? { sends: { ...bar.sends } } : {}),
  };
}
/**
 * The notes a `MusicPlayer` with the same seed, humanize and parameters books
 * for the first `bars` bars of `song`, without audio. Times count seconds
 * from the song start. Runs `arrange` once per bar, in order; a throw from it
 * propagates. Throws for invalid song data or options.
 */
export function planMusic(
  song: MusicSong,
  options: MusicPlanOptions,
): MusicPlan {
  if (!Number.isInteger(options.bars) || options.bars < 1 || options.bars > 1e5)
    throw new Error(
      `planMusic.bars: expected an integer 1..100000, got ${options.bars}.`,
    );
  validateMusicOptions({
    ...(options.seed === undefined ? {} : { seed: options.seed }),
    ...(options.humanize === undefined ? {} : { humanize: options.humanize }),
    ...(options.humanizeVelocity === undefined
      ? {}
      : { humanizeVelocity: options.humanizeVelocity }),
  });
  const parameters = { ...options.parameters };
  for (const [name, value] of Object.entries(parameters))
    finite(`planMusic.parameters ${name}`, value, 0, 1);
  const planner = new MusicPlanner(
    compileSong(song),
    {
      seed: options.seed ?? 1,
      humanize: options.humanize ?? 0,
      humanizeVelocity: options.humanizeVelocity ?? 0,
      rootNoteOf: options.rootNoteOf,
    },
    () => parameters,
  );
  for (let bar = 0; bar < options.bars; bar++) planner.next();
  const notes: MusicPlannedNote[] = [];
  for (let i = 0; i < planner.noteEnd; i++) {
    const { nominal, ...note } = planner.note(i)!;
    void nominal;
    notes.push(note);
  }
  return {
    bars: planner.arranged.map(publicBar),
    notes,
    duration: planner.end,
  };
}
