import { AudioTimeline } from "../AudioTimeline.js";
import { getSound } from "../assets.js";
import { dbToGain, gainToDb } from "../levels.js";
import type {
  SoundRef,
  ChannelInsert,
  CompressorInsert,
  FilterInsert,
  InsertValues,
} from "../types.js";
import { assertRange } from "./validation.js";

const FILTER_KINDS: ReadonlySet<string> = new Set([
  "lowpass",
  "highpass",
  "bandpass",
  "peaking",
  "lowshelf",
  "highshelf",
  "notch",
]);

/** Settings a filter insert ramps, with their range. */
const FILTER_RANGES = {
  frequency: [0, Infinity],
  q: [0.0001, 1000],
  gainDb: [-40, 40],
} as const;
/** Settings a compressor insert steps, with their range. */
const COMPRESSOR_RANGES = {
  threshold: [-100, 0],
  ratio: [1, 20],
  knee: [0, 40],
  attack: [0, 1],
  release: [0, 1],
  makeupDb: [-24, 24],
} as const;
const COMPRESSOR_DEFAULTS = {
  knee: 30,
  attack: 0.003,
  release: 0.25,
  makeupDb: 0,
} as const;

type FilterSetting = keyof typeof FILTER_RANGES;
type CompressorSetting = keyof typeof COMPRESSOR_RANGES;

/**
 * One automated setting of an insert and the parameter it drives. A
 * compressor's `makeupDb` drives no parameter of its own: its `trim` control
 * holds the computed trim.
 */
export interface InsertControl {
  readonly timeline: AudioTimeline;
  readonly param: AudioParam | undefined;
}

/** The nodes and automation of one insert in a channel's chain. */
export interface InsertState {
  readonly id: string;
  readonly type: ChannelInsert["type"];
  readonly input: AudioNode;
  readonly output: AudioNode;
  /** Every node the insert owns; a convolver adds and drops some. */
  readonly nodes: AudioNode[];
  /**
   * Settings by name, plus a compressor's computed `trim` and a convolver's
   * `wet:<n>` levels.
   */
  readonly controls: Map<string, InsertControl>;
  readonly compressor: DynamicsCompressorNode | undefined;
  readonly convolver: ConvolverState | undefined;
}

/** One impulse of a convolver insert, behind its own wet level. */
export interface ConvolverVoice {
  readonly key: string;
  readonly convolver: ConvolverNode;
  readonly wet: GainNode;
}

/**
 * The impulses of a convolver insert. Each impulse change adds a convolver
 * and crossfades to it; one that has faded out for good is dropped, so a
 * buffer that can still be heard is never replaced.
 */
export interface ConvolverState {
  readonly voices: ConvolverVoice[];
  /** The alias of the impulse most recently set. */
  impulse: string | undefined;
  nextKey: number;
}

/**
 * Add a convolver holding `buffer` to a convolver insert, its wet level at
 * `level`. Returns its voice; the level is the control `voice.key`.
 */
export function addConvolverVoice(
  context: BaseAudioContext,
  insert: InsertState,
  buffer: AudioBuffer,
  level: number,
): ConvolverVoice {
  const state = insert.convolver!;
  const convolver = context.createConvolver();
  convolver.buffer = buffer;
  const wet = context.createGain();
  insert.input.connect(convolver);
  convolver.connect(wet);
  wet.connect(insert.output);
  const voice = { key: `wet:${state.nextKey++}`, convolver, wet };
  state.voices.push(voice);
  insert.nodes.push(convolver, wet);
  insert.controls.set(voice.key, control(wet.gain, level));
  return voice;
}

/** Drop the convolvers of an insert that are silent at `time` and stay silent. */
export function dropSilentVoices(insert: InsertState, time: number): void {
  const state = insert.convolver!;
  for (const voice of [...state.voices]) {
    const events = insert.controls.get(voice.key)!.timeline.events(time);
    if (events.some((point) => point.value !== 0)) continue;
    insert.input.disconnect(voice.convolver);
    voice.convolver.disconnect();
    voice.wet.disconnect();
    state.voices.splice(state.voices.indexOf(voice), 1);
    insert.controls.delete(voice.key);
    for (const node of [voice.convolver, voice.wet])
      insert.nodes.splice(insert.nodes.indexOf(node), 1);
  }
}

const aliasOf = (ref: SoundRef): string =>
  typeof ref === "string" ? ref : ref.path;

/**
 * The buffer registered for an impulse, after checking it is registered and
 * at the context's sample rate (`ConvolverNode` requires the match).
 */
export function impulseBuffer(
  context: string,
  id: string,
  ref: SoundRef,
  sampleRate: number,
): AudioBuffer {
  const alias = aliasOf(ref);
  const buffer = getSound(alias);
  if (!buffer)
    throw new Error(
      `${context}: convolver insert "${id}" impulse "${alias}" is not registered. Preload sound(...) or registerSound().`,
    );
  if (buffer.sampleRate !== sampleRate)
    throw new Error(
      `${context}: convolver insert "${id}" impulse "${alias}" must be at the context sample rate ${sampleRate}, got ${buffer.sampleRate}.`,
    );
  return buffer;
}

function nyquist(sampleRate: number): number {
  return sampleRate / 2;
}

function rangeOf(
  insert: { type: string },
  setting: string,
  sampleRate: number,
): readonly [number, number] | undefined {
  if (insert.type === "filter") {
    const range = FILTER_RANGES[setting as FilterSetting] as
      | readonly [number, number]
      | undefined;
    if (setting === "frequency") return [0, nyquist(sampleRate)];
    return range;
  }
  if (insert.type === "compressor")
    return COMPRESSOR_RANGES[setting as CompressorSetting] as
      | readonly [number, number]
      | undefined;
  return undefined;
}

/**
 * Throw an authored error unless `inserts` is a valid chain: known types,
 * non-empty unique ids, and every setting finite and in range.
 */
export function validateInserts(
  context: string,
  inserts: readonly ChannelInsert[],
  sampleRate: number,
): void {
  const ids = new Set<string>();
  for (const insert of inserts) {
    const id = (insert as { id?: unknown }).id;
    if (typeof id !== "string" || !id.trim())
      throw new Error(
        `${context}: insert id must be a non-empty string, got ${String(id)}.`,
      );
    if (ids.has(id))
      throw new Error(`${context}: duplicate insert id "${id}".`);
    ids.add(id);
    const type = (insert as { type?: unknown }).type;
    if (type === "filter") {
      const filter = insert as FilterInsert;
      if (!FILTER_KINDS.has(filter.kind))
        throw new Error(
          `${context}: filter insert "${id}" kind must be one of ${[...FILTER_KINDS].join(", ")}, got ${String(filter.kind)}.`,
        );
      assertSettings(context, insert, filter, ["frequency"], sampleRate);
    } else if (type === "compressor") {
      assertSettings(
        context,
        insert,
        insert as CompressorInsert,
        ["threshold", "ratio"],
        sampleRate,
      );
    } else if (type === "convolver") {
      assertSettings(context, insert, insert, [], sampleRate);
    } else
      throw new Error(
        `${context}: insert "${id}" type must be "filter", "compressor" or "convolver", got ${String(type)}.`,
      );
  }
}

function assertSettings(
  context: string,
  insert: { id: string; type: string },
  values: object,
  required: readonly string[],
  sampleRate: number,
  structural = true,
): void {
  for (const name of required)
    if ((values as Record<string, unknown>)[name] === undefined)
      throw new Error(
        `${context}: ${insert.type} insert "${insert.id}" needs ${name}.`,
      );
  for (const [name, value] of Object.entries(values)) {
    if (structural && (name === "id" || name === "type" || name === "kind"))
      continue;
    if (value === undefined) continue;
    if (insert.type === "convolver" && name === "impulse") {
      impulseBuffer(context, insert.id, value as SoundRef, sampleRate);
      continue;
    }
    const range = rangeOf(insert, name, sampleRate);
    if (!range)
      throw new Error(
        `${context}: ${insert.type} insert "${insert.id}" has no setting "${name}".`,
      );
    assertRange(
      `${context}: ${insert.type} insert "${insert.id}"`,
      name,
      value as number,
      range[0],
      range[1],
    );
  }
}

/**
 * Throw an authored error unless `values` are settings `insert` has, each
 * finite and in range.
 */
export function validateInsertValues(
  context: string,
  insert: InsertState,
  values: InsertValues,
  sampleRate: number,
): void {
  assertSettings(context, insert, values, [], sampleRate, false);
}

/**
 * The makeup gain a `DynamicsCompressorNode` applies on its own, following
 * the Web Audio specification's compression curve with its exponential knee:
 * `(1 / curve(1)) ** 0.6`. A trim of its inverse makes levels below the
 * threshold pass at unity.
 */
export function compressorMakeupGain(
  thresholdDb: number,
  kneeDb: number,
  ratio: number,
): number {
  const linearThreshold = dbToGain(thresholdDb);
  const slope = 1 / ratio;
  const kneeCurve = (x: number, k: number): number =>
    x < linearThreshold
      ? x
      : linearThreshold + (1 - Math.exp(-k * (x - linearThreshold))) / k;
  const slopeAt = (x: number, k: number): number => {
    if (x < linearThreshold) return 1;
    const x2 = x * 1.001;
    return (
      (gainToDb(kneeCurve(x2, k)) - gainToDb(kneeCurve(x, k))) /
      (gainToDb(x2) - gainToDb(x))
    );
  };
  const kneeThresholdDb = thresholdDb + kneeDb;
  const kneeThreshold = dbToGain(kneeThresholdDb);
  let minK = 0.1;
  let maxK = 10000;
  let k = 5;
  for (let i = 0; i < 15; i++) {
    if (slopeAt(kneeThreshold, k) < slope) maxK = k;
    else minK = k;
    k = Math.sqrt(minK * maxK);
  }
  const yKneeDb = gainToDb(kneeCurve(kneeThreshold, k));
  const curve = (x: number): number =>
    x < kneeThreshold
      ? kneeCurve(x, k)
      : dbToGain(yKneeDb + slope * (gainToDb(x) - kneeThresholdDb));
  return (1 / curve(1)) ** 0.6;
}

/** The trim after a compressor: cancels its automatic makeup, adds `makeupDb`. */
export function compressorTrim(
  threshold: number,
  knee: number,
  ratio: number,
  makeupDb: number,
): number {
  return dbToGain(makeupDb) / compressorMakeupGain(threshold, knee, ratio);
}

function control(param: AudioParam | undefined, value: number): InsertControl {
  if (param) param.value = value;
  return { timeline: new AudioTimeline(value), param };
}

/** Build the nodes of a validated insert. */
export function buildInsert(
  context: BaseAudioContext,
  insert: ChannelInsert,
): InsertState {
  if (insert.type === "convolver") {
    const input = context.createGain();
    const output = context.createGain();
    const impulse =
      insert.impulse === undefined ? undefined : aliasOf(insert.impulse);
    const state: InsertState = {
      id: insert.id,
      type: "convolver",
      input,
      output,
      nodes: [input, output],
      controls: new Map(),
      compressor: undefined,
      convolver: { voices: [], impulse, nextKey: 0 },
    };
    if (impulse !== undefined)
      addConvolverVoice(context, state, getSound(impulse)!, 1);
    return state;
  }
  if (insert.type === "filter") {
    const filter = context.createBiquadFilter();
    filter.type = insert.kind;
    const controls = new Map<string, InsertControl>([
      ["frequency", control(filter.frequency, insert.frequency)],
      ["q", control(filter.Q, insert.q ?? 1)],
      ["gainDb", control(filter.gain, insert.gainDb ?? 0)],
    ]);
    return {
      id: insert.id,
      type: "filter",
      input: filter,
      output: filter,
      nodes: [filter],
      controls,
      compressor: undefined,
      convolver: undefined,
    };
  }
  const compressor = context.createDynamicsCompressor();
  const trim = context.createGain();
  compressor.connect(trim);
  const knee = insert.knee ?? COMPRESSOR_DEFAULTS.knee;
  const makeupDb = insert.makeupDb ?? COMPRESSOR_DEFAULTS.makeupDb;
  const controls = new Map<string, InsertControl>([
    ["threshold", control(compressor.threshold, insert.threshold)],
    ["ratio", control(compressor.ratio, insert.ratio)],
    ["knee", control(compressor.knee, knee)],
    [
      "attack",
      control(compressor.attack, insert.attack ?? COMPRESSOR_DEFAULTS.attack),
    ],
    [
      "release",
      control(
        compressor.release,
        insert.release ?? COMPRESSOR_DEFAULTS.release,
      ),
    ],
    ["makeupDb", control(undefined, makeupDb)],
    [
      "trim",
      control(
        trim.gain,
        compressorTrim(insert.threshold, knee, insert.ratio, makeupDb),
      ),
    ],
  ]);
  return {
    id: insert.id,
    type: "compressor",
    input: compressor,
    output: trim,
    nodes: [compressor, trim],
    controls,
    compressor,
    convolver: undefined,
  };
}
