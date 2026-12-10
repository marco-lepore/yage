import type {
  MusicArranger,
  MusicBar,
  MusicBarNote,
  MusicHarmony,
  MusicInstrument,
  MusicLayer,
  MusicNote,
  MusicOptions,
  MusicSample,
  MusicSong,
  MusicSwing,
  MusicVoicing,
} from "./types.js";
export function finite(
  name: string,
  value: number,
  min = 0,
  max = Number.MAX_VALUE,
): void {
  if (!Number.isFinite(value) || value < min || value > max)
    throw new Error(
      `${name}: must be finite and from ${min} to ${max}, got ${value}.`,
    );
}
/**
 * Largest song, track, layer or instrument gain: +24 dB. It equals `MAX_GAIN`
 * of `@yagejs/audio`, which applies these gains. Stated here so that song
 * validation and `planMusic` import no audio code.
 */
export const MAX_MUSIC_GAIN = 16;
/** An instrument with every default filled in. Sample roots may still be open. */
export interface CompiledInstrument {
  samples: readonly MusicSample[];
  gain: number;
  pan: number;
  sustain: boolean;
  release: number;
  maxHold: number;
  pitched: boolean;
  velocityCurve: number;
  humanize: number;
}
/** A song validated and reduced to one form: instruments, layers and an arranger. */
export interface CompiledSong {
  id: string | undefined;
  gain: number;
  bpm: number;
  beatsPerBar: number;
  swing: MusicSwing | undefined;
  instruments: Readonly<Record<string, CompiledInstrument>>;
  /** Every layer a note can name, including each instrument's own. */
  layers: Readonly<Record<string, MusicLayer>>;
  /** A pattern song: its bars are already validated and swung. */
  pattern: boolean;
  arrange: MusicArranger;
}
/** Quarter-note beats per measure, including compound and odd meters. */
export function musicBeatsPerBar(
  meter: readonly [number, number] = [4, 4],
): number {
  return (meter[0] * 4) / meter[1];
}
/** Swing maps continuous beat coordinates, preserving each subdivision pair's length. */
export function musicSwingBeat(beat: number, swing?: MusicSwing): number {
  if (!swing) return beat;
  const pair = swing.subdivision * 2;
  const start = Math.floor(beat / pair) * pair;
  const offset = beat - start;
  return (
    start +
    (offset <= swing.subdivision
      ? offset * (1 + swing.amount)
      : swing.subdivision * (1 + swing.amount) +
        (offset - swing.subdivision) * (1 - swing.amount))
  );
}
function validateSwing(
  name: string,
  swing: MusicSwing | undefined,
  beats: number,
  what: string,
): MusicSwing | undefined {
  if (!swing) return undefined;
  finite(`${name}.subdivision`, swing.subdivision, 1 / 128, beats / 2);
  finite(`${name}.amount`, swing.amount, 0, 0.75);
  const pairs = beats / (2 * swing.subdivision);
  if (Math.abs(pairs - Math.round(pairs)) > 1e-8)
    throw new Error(`${name}: ${what} must contain whole subdivision pairs.`);
  return { subdivision: swing.subdivision, amount: swing.amount };
}
export function validateNote(name: string, note: MusicNote): void {
  if (note.note !== undefined) finite(`${name}.note`, note.note, 0, 127);
  finite(`${name}.duration`, note.duration ?? 1, 1 / 128, 1024);
  finite(`${name}.velocity`, note.velocity ?? 1, 0, 1);
  finite(`${name}.bend`, note.bend ?? 0, -48, 48);
  if (note.bendTime !== undefined)
    finite(`${name}.bendTime`, note.bendTime, 1 / 128, 1024);
}
function validateLayer(name: string, layer: MusicLayer): MusicLayer {
  finite(`${name}.gain`, layer.gain ?? 1, 0, MAX_MUSIC_GAIN);
  if (layer.parameter !== undefined && !layer.parameter.trim())
    throw new Error(`${name}: parameter name must not be empty.`);
  if (layer.parameterRange) {
    const [low, high] = layer.parameterRange;
    finite(`${name}.parameterRange`, low, 0, 1);
    finite(`${name}.parameterRange`, high, 0, 1);
    if (high <= low || !layer.parameter)
      throw new Error(
        `${name}: parameterRange requires a parameter and low < high.`,
      );
  }
  if ((layer.on === undefined) !== (layer.off === undefined))
    throw new Error(`${name}: on and off must be set together.`);
  if (layer.on !== undefined && layer.off !== undefined) {
    if (!layer.parameter)
      throw new Error(`${name}: on and off require a parameter.`);
    finite(`${name}.on`, layer.on, 0, 1);
    finite(`${name}.off`, layer.off, 0, layer.on);
  }
  if (layer.fadeIn !== undefined) finite(`${name}.fadeIn`, layer.fadeIn, 0, 64);
  if (layer.fadeOut !== undefined)
    finite(`${name}.fadeOut`, layer.fadeOut, 0, 64);
  if (
    layer.move !== undefined &&
    layer.move !== "beat" &&
    layer.move !== "fade"
  )
    throw new Error(
      `${name}.move: expected "beat" or "fade", got ${String(layer.move)}.`,
    );
  const copy: MusicLayer = {};
  for (const key of [
    "gain",
    "parameter",
    "on",
    "off",
    "fadeIn",
    "fadeOut",
  ] as const)
    if (layer[key] !== undefined) Object.assign(copy, { [key]: layer[key] });
  if (layer.move !== undefined) copy.move = layer.move;
  if (layer.parameterRange)
    copy.parameterRange = [...layer.parameterRange] as [number, number];
  return copy;
}
/**
 * Whether a layer changes on beats (hysteresis, fades or a move style) rather
 * than following its parameter continuously.
 */
export function musicLayerQuantized(layer: MusicLayer): boolean {
  return (
    layer.on !== undefined ||
    layer.fadeIn !== undefined ||
    layer.fadeOut !== undefined ||
    layer.move !== undefined
  );
}
/**
 * Whether a quantized layer plays after reading `value`: it comes in at `on`
 * and leaves only below `off`. Without thresholds it plays while its
 * parameter leaves it a share above zero.
 */
export function musicLayerActive(
  layer: MusicLayer,
  value: number,
  active: boolean,
): boolean {
  if (layer.on !== undefined && layer.off !== undefined)
    return active ? value >= layer.off : value >= layer.on;
  return musicLayerShare(layer, { [layer.parameter ?? ""]: value }) > 0;
}
/** A quantized layer's share of its gain, 0–1, for `value` while it plays. */
export function musicLayerLevel(layer: MusicLayer, value: number): number {
  if (layer.on !== undefined && !layer.parameterRange) return 1;
  return musicLayerShare(layer, { [layer.parameter ?? ""]: value });
}
function compileVoicing(
  name: string,
  voicing: MusicVoicing,
): Omit<CompiledInstrument, "samples" | "gain" | "pitched"> {
  finite(`${name}.pan`, voicing.pan ?? 0, -1, 1);
  finite(`${name}.release`, voicing.release ?? 0.05, 0.001, 30);
  if (voicing.maxHold !== undefined)
    finite(`${name}.maxHold`, voicing.maxHold, 0.001, 3600);
  finite(`${name}.velocityCurve`, voicing.velocityCurve ?? 1, 0.25, 4);
  finite(`${name}.humanize`, voicing.humanize ?? 1, 0, 1);
  return {
    pan: voicing.pan ?? 0,
    sustain: voicing.sustain ?? false,
    release: voicing.release ?? 0.05,
    maxHold: voicing.maxHold ?? Infinity,
    velocityCurve: voicing.velocityCurve ?? 1,
    humanize: voicing.humanize ?? 1,
  };
}
export function compileInstrument(
  name: string,
  instrument: MusicInstrument,
): CompiledInstrument {
  if (!instrument.samples.length)
    throw new Error(`${name}: at least one sample is required.`);
  const samples = instrument.samples.map((sample) => {
    if (sample.rootNote !== undefined)
      finite(`${name}.rootNote`, sample.rootNote, 0, 127);
    return { ...sample };
  });
  finite(`${name}.gain`, instrument.gain ?? 1, 0, MAX_MUSIC_GAIN);
  return {
    ...compileVoicing(name, instrument),
    samples,
    gain: instrument.gain ?? 1,
    pitched: instrument.pitched ?? true,
  };
}
export function validateHarmony(
  name: string,
  harmony: readonly MusicHarmony[] | undefined,
  beats: number,
  what: string,
): MusicHarmony[] {
  return (harmony ?? [])
    .map((point) => {
      finite(`${name}.beat`, point.beat, 0, beats);
      if (point.beat >= beats || !point.chord.length)
        throw new Error(
          `${name}: chord must be non-empty and before ${what} end.`,
        );
      for (const note of point.chord) finite(`${name}.chord`, note, 0, 127);
      for (const field of ["root", "key"] as const) {
        const value = point[field];
        if (
          value !== undefined &&
          (!Number.isInteger(value) || value < 0 || value > 11)
        )
          throw new Error(
            `${name}.${field}: expected a pitch class 0..11, got ${value}.`,
          );
      }
      return {
        beat: point.beat,
        chord: [...point.chord],
        ...(point.root === undefined ? {} : { root: point.root }),
        ...(point.key === undefined ? {} : { key: point.key }),
      };
    })
    .sort((a, b) => a.beat - b.beat);
}
function compileMeter(input: MusicSong): number {
  const meter = input.meter ?? [4, 4];
  if (
    !Number.isInteger(meter[0]) ||
    meter[0] < 1 ||
    meter[0] > 32 ||
    ![1, 2, 4, 8, 16, 32].includes(meter[1])
  )
    throw new Error(
      "MusicSong.meter: expected numerator 1..32 and a power-of-two denominator 1..32.",
    );
  return musicBeatsPerBar(meter);
}
/** Validate a song and reduce it to instruments, layers and an arranger. */
export function compileSong(input: MusicSong): CompiledSong {
  const bpm = input.bpm ?? 120;
  finite("MusicSong.bpm", bpm, 20, 400);
  const beatsPerBar = compileMeter(input);
  finite("MusicSong.gain", input.gain ?? 1, 0, MAX_MUSIC_GAIN);
  const base = { id: input.id, gain: input.gain ?? 1, bpm, beatsPerBar };
  if (input.tracks) return compilePattern(input.tracks, input, base);
  if (typeof input.arrange !== "function")
    throw new Error("MusicSong: expected tracks or an arrange function.");
  const instruments: Record<string, CompiledInstrument> = {};
  for (const [name, instrument] of Object.entries(input.instruments)) {
    if (!name.trim())
      throw new Error("MusicSong: instrument names must not be empty.");
    instruments[name] = compileInstrument(
      `MusicInstrument ${name}`,
      instrument,
    );
  }
  if (!Object.keys(instruments).length)
    throw new Error("MusicSong: at least one instrument is required.");
  const layers: Record<string, MusicLayer> = {};
  for (const name of Object.keys(instruments)) layers[name] = {};
  for (const [name, layer] of Object.entries(input.layers ?? {})) {
    if (!name.trim())
      throw new Error("MusicSong: layer names must not be empty.");
    layers[name] = validateLayer(`MusicLayer ${name}`, layer);
  }
  return {
    ...base,
    swing: validateSwing("MusicSong.swing", input.swing, beatsPerBar, "a bar"),
    instruments,
    layers,
    pattern: false,
    arrange: input.arrange,
  };
}
function compilePattern(
  tracks: NonNullable<MusicSong["tracks"]>,
  input: MusicSong,
  base: Pick<CompiledSong, "id" | "gain" | "bpm" | "beatsPerBar">,
): CompiledSong {
  const bars = input.bars ?? 1;
  if (!Number.isInteger(bars) || bars < 1 || bars > 1024)
    throw new Error(`MusicSong.bars: expected integer 1..1024, got ${bars}.`);
  const { beatsPerBar } = base;
  const beats = beatsPerBar * bars;
  const swing = validateSwing(
    "MusicSong.swing",
    input.swing,
    beats,
    "the pattern",
  );
  const instruments: Record<string, CompiledInstrument> = {};
  const layers: Record<string, MusicLayer> = {};
  // Notes and chords of each pattern bar, with beats from the bar start.
  const barNotes: MusicBarNote[][] = Array.from({ length: bars }, () => []);
  const barHarmony: MusicHarmony[][] = Array.from({ length: bars }, () => []);
  const barOf = (beat: number): number =>
    Math.min(bars - 1, Math.floor((beat + 1e-9) / beatsPerBar));
  let count = 0;
  for (const [name, track] of Object.entries(tracks)) {
    if (!name.trim())
      throw new Error("MusicSong: track names must not be empty.");
    const label = `MusicTrack ${name}`;
    finite(`${label}.rootNote`, track.rootNote ?? 60, 0, 127);
    instruments[name] = {
      ...compileVoicing(label, track),
      samples: [
        {
          source: track.source,
          ...(track.rootNote === undefined ? {} : { rootNote: track.rootNote }),
        },
      ],
      gain: 1,
      pitched: true,
    };
    layers[name] = validateLayer(label, track);
    for (const note of track.notes) {
      finite(`${label}.beat`, note.beat, 0, beats);
      if (note.beat >= beats)
        throw new Error(`${label}: beat must be before pattern end ${beats}.`);
      validateNote(label, note);
      const swung = musicSwingBeat(note.beat, swing);
      const bar = barOf(swung);
      barNotes[bar]!.push({
        ...note,
        beat: swung - bar * beatsPerBar,
        instrument: name,
        layer: name,
      });
      count++;
    }
  }
  if (!count) throw new Error("MusicSong: at least one note is required.");
  const harmony = validateHarmony(
    "MusicSong.harmony",
    input.harmony,
    beats,
    "pattern",
  );
  if (harmony.length && harmony[0]!.beat !== 0)
    throw new Error("MusicSong.harmony: first chord must start at beat 0.");
  for (const point of harmony) {
    const bar = barOf(point.beat);
    barHarmony[bar]!.push({ ...point, beat: point.beat - bar * beatsPerBar });
  }
  return {
    ...base,
    swing,
    instruments,
    layers,
    pattern: true,
    // The fixed pattern is an arranger like any other: bar n plays pattern
    // bar n mod bars.
    arrange: (bar) => ({
      bpm: base.bpm,
      notes: barNotes[bar % bars]!,
      harmony: barHarmony[bar % bars]!,
    }),
  };
}
/** A bar `arrange` returned, validated, with defaults filled in. */
export interface ValidBar {
  bpm: number;
  notes: readonly MusicBarNote[];
  harmony: readonly MusicHarmony[];
  sends: Readonly<Record<string, number>> | undefined;
}
/**
 * Validate what `arrange` returned for bar `index`. Swing is applied here, so
 * every note beat is the swung position from the bar start.
 */
export function validateBar(
  score: CompiledSong,
  index: number,
  bar: MusicBar,
): ValidBar {
  if (score.pattern)
    return {
      bpm: bar.bpm ?? score.bpm,
      notes: bar.notes,
      harmony: bar.harmony ?? [],
      sends: undefined,
    };
  const name = `MusicBar ${index}`;
  if (typeof bar !== "object" || bar === null || !Array.isArray(bar.notes))
    throw new Error(`${name}: arrange must return a bar with a notes array.`);
  const bpm = bar.bpm ?? score.bpm;
  finite(`${name}.bpm`, bpm, 20, 400);
  const beats = score.beatsPerBar;
  const swing =
    validateSwing(`${name}.swing`, bar.swing, beats, "a bar") ?? score.swing;
  const notes = bar.notes.map((note, i) => {
    const label = `${name}.notes[${i}]`;
    finite(`${label}.beat`, note.beat, 0, beats);
    if (note.beat >= beats)
      throw new Error(`${label}: beat must be before the bar end ${beats}.`);
    if (!Object.hasOwn(score.instruments, note.instrument))
      throw new Error(`${label}: unknown instrument "${note.instrument}".`);
    if (note.layer !== undefined && !Object.hasOwn(score.layers, note.layer))
      throw new Error(`${label}: unknown layer "${note.layer}".`);
    validateNote(label, note);
    return { ...note, beat: musicSwingBeat(note.beat, swing) };
  });
  const harmony = validateHarmony(`${name}.harmony`, bar.harmony, beats, "bar");
  let sends: Record<string, number> | undefined;
  if (bar.sends) {
    sends = {};
    for (const [target, level] of Object.entries(bar.sends)) {
      finite(`${name}.sends ${target}`, level, 0, 4);
      sends[target] = level;
    }
  }
  return { bpm, notes, harmony, sends };
}
export function validateMusicOptions(options: MusicOptions): void {
  const seed = options.seed ?? 1;
  if (!Number.isInteger(seed) || seed < 0 || seed > 0xffffffff)
    throw new Error(`MusicOptions.seed: expected uint32, got ${seed}.`);
  finite("MusicOptions.humanize", options.humanize ?? 0, 0, 0.02);
  finite("MusicOptions.humanizeVelocity", options.humanizeVelocity ?? 0, 0, 1);
  for (const [name, value] of Object.entries(options.parameters ?? {}))
    finite(`Music parameter ${name}`, value, 0, 1);
}
/** Event-index hashing keeps later notes reproducible even after missed scheduler ticks. */
export function musicJitter(seed: number, index: number): number {
  let value = Math.imul((seed ^ index) >>> 0, 0x45d9f3b);
  value = Math.imul(value ^ (value >>> 16), 0x45d9f3b);
  return (((value ^ (value >>> 16)) >>> 0) / 0x100000000) * 2 - 1;
}
/**
 * The share of its gain, 0–1, a layer's parameter leaves it: 1 without a
 * parameter. The layer's channel carries the gain itself, which can be above
 * 1, as its channel gain, and this share as its volume.
 */
export function musicLayerShare(
  layer: MusicLayer,
  parameters: Readonly<Record<string, number>>,
): number {
  if (layer.parameter === undefined) return 1;
  const [low, high] = layer.parameterRange ?? [0, 1];
  return Math.max(
    0,
    Math.min(1, ((parameters[layer.parameter] ?? 0) - low) / (high - low)),
  );
}
