import { AudioTimeline } from "../AudioTimeline.js";
import { getSound } from "../assets.js";
import { dbToGain, gainToDb } from "../levels.js";
import type {
  SoundRef,
  ChannelInsert,
  CompressorInsert,
  CompressorInsertValues,
  ConvolverInsertValues,
  FilterInsert,
  FilterInsertValues,
  InsertValues,
} from "../types.js";
import { assertExponentialRamp } from "./Automation.js";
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

/** One automated setting of an insert and the parameter it drives. */
export interface InsertControl {
  readonly timeline: AudioTimeline;
  readonly param: AudioParam;
}

interface InsertBase {
  readonly id: string;
  readonly input: AudioNode;
  readonly output: AudioNode;
  /** Every node the insert owns. */
  readonly nodes: AudioNode[];
}
/** A filter insert's node and the settings it ramps. */
export interface FilterState extends InsertBase {
  readonly type: "filter";
  readonly node: BiquadFilterNode;
  readonly frequency: InsertControl;
  readonly q: InsertControl;
  readonly gainDb: InsertControl;
}
/**
 * A compressor insert's nodes and the settings it steps. `makeupDb` drives
 * no parameter of its own; `trim` holds the gain computed from it and from
 * the threshold, knee and ratio.
 */
export interface CompressorState extends InsertBase {
  readonly type: "compressor";
  readonly node: DynamicsCompressorNode;
  readonly threshold: InsertControl;
  readonly ratio: InsertControl;
  readonly knee: InsertControl;
  readonly attack: InsertControl;
  readonly release: InsertControl;
  readonly makeupDb: AudioTimeline;
  readonly trim: InsertControl;
}
/** One impulse of a convolver insert, behind its own wet level. */
export interface ConvolverVoice {
  /** The impulse's alias. */
  readonly impulse: string;
  readonly convolver: ConvolverNode;
  readonly wetNode: GainNode;
  readonly wet: InsertControl;
}
/**
 * A convolver insert. Each impulse change adds a convolver and crossfades to
 * it; a convolver that has faded out for good is dropped, so a buffer that
 * can still be heard is never replaced.
 */
export interface ConvolverState extends InsertBase {
  readonly type: "convolver";
  readonly voices: ConvolverVoice[];
  /** The alias of the most recently booked impulse. */
  impulse: string | undefined;
}
/** The nodes and automation of one insert in a channel's chain. */
export type InsertState = FilterState | CompressorState | ConvolverState;

/** The alias a sound reference names. */
export const aliasOf = (ref: SoundRef): string =>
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
  if (![1, 2, 4].includes(buffer.numberOfChannels))
    throw new Error(
      `${context}: convolver insert "${id}" impulse "${alias}" must have 1, 2 or 4 channels, got ${buffer.numberOfChannels}.`,
    );
  if (buffer.sampleRate !== sampleRate)
    throw new Error(
      `${context}: convolver insert "${id}" impulse "${alias}" must be at the context sample rate ${sampleRate}, got ${buffer.sampleRate}.`,
    );
  return buffer;
}

function addConvolverVoice(
  context: BaseAudioContext,
  insert: ConvolverState,
  impulse: string,
  buffer: AudioBuffer,
  level: number,
): ConvolverVoice {
  const convolver = context.createConvolver();
  convolver.buffer = buffer;
  const wetNode = context.createGain();
  insert.input.connect(convolver);
  convolver.connect(wetNode);
  wetNode.connect(insert.output);
  const voice = {
    impulse,
    convolver,
    wetNode,
    wet: control(wetNode.gain, level),
  };
  insert.voices.push(voice);
  insert.nodes.push(convolver, wetNode);
  return voice;
}

/**
 * Disconnect the convolvers of an insert that are silent at `time` (on its
 * owner's clock) and stay silent.
 */
export function dropSilentVoices(insert: ConvolverState, time: number): void {
  for (const voice of [...insert.voices]) {
    if (voice.wet.timeline.events(time).some((point) => point.value !== 0))
      continue;
    insert.input.disconnect(voice.convolver);
    voice.convolver.disconnect();
    voice.wetNode.disconnect();
    insert.voices.splice(insert.voices.indexOf(voice), 1);
    for (const node of [voice.convolver, voice.wetNode])
      insert.nodes.splice(insert.nodes.indexOf(node), 1);
  }
}

/** Each timeline of an insert with the parameter it drives, if any. */
export function insertControls(
  insert: InsertState,
): Array<readonly [AudioTimeline, AudioParam | undefined]> {
  const pairs = (
    controls: readonly InsertControl[],
  ): Array<readonly [AudioTimeline, AudioParam | undefined]> =>
    controls.map(({ timeline, param }) => [timeline, param] as const);
  switch (insert.type) {
    case "filter":
      return pairs([insert.frequency, insert.q, insert.gainDb]);
    case "convolver":
      return pairs(insert.voices.map((voice) => voice.wet));
    case "compressor":
      return [
        ...pairs([
          insert.threshold,
          insert.ratio,
          insert.knee,
          insert.attack,
          insert.release,
          insert.trim,
        ]),
        [insert.makeupDb, undefined],
      ];
  }
}

/**
 * How `applyInsertValues` writes into an insert's timelines on its owner's
 * clock: `at` is `timing.at` on that clock (moved back by a pause),
 * `write` books a value like a channel control, and `commit` prunes and
 * reapplies a timeline it rebuilt itself.
 */
export interface InsertWriter {
  readonly at: number;
  /** The current time on the owner's clock (where a pause stopped it). */
  readonly now: number;
  write(
    timeline: AudioTimeline,
    param: AudioParam | undefined,
    value: number,
    timing: Timing,
  ): void;
  commit(timeline: AudioTimeline, param: AudioParam): void;
}
type Timing = { at: number; duration: number; curve: "linear" | "exponential" };

/**
 * Apply validated `values` to `insert`. A filter ramps; a compressor steps
 * and rebuilds its trim. Every knowable error throws before the first write.
 */
export function applyInsertValues(
  context: BaseAudioContext,
  method: string,
  insert: InsertState,
  values: InsertValues,
  timing: Timing,
  writer: InsertWriter,
): void {
  switch (insert.type) {
    case "filter":
      applyFilter(method, insert, values as FilterInsertValues, timing, writer);
      return;
    case "convolver":
      applyConvolver(
        context,
        method,
        insert,
        values as ConvolverInsertValues,
        timing,
        writer,
      );
      return;
    case "compressor":
      applyCompressor(
        method,
        insert,
        values as CompressorInsertValues,
        timing,
        writer,
      );
      return;
  }
}

/**
 * Crossfade a convolver insert to a new impulse on a convolver of its own.
 * Booking the impulse already booked last, at or after its fade, changes
 * nothing.
 */
function applyConvolver(
  context: BaseAudioContext,
  method: string,
  insert: ConvolverState,
  values: ConvolverInsertValues,
  timing: Timing,
  writer: InsertWriter,
): void {
  if (values.impulse === undefined) return;
  const buffer = impulseBuffer(
    method,
    insert.id,
    values.impulse,
    context.sampleRate,
  );
  const impulse = aliasOf(values.impulse);
  const latest = insert.voices.at(-1);
  if (
    latest?.impulse === impulse &&
    fadeInStart(latest.wet.timeline, writer.now) <= writer.at
  )
    return;
  dropSilentVoices(insert, writer.now);
  const fade = { ...timing, curve: "linear" as const };
  for (const voice of insert.voices)
    writer.write(voice.wet.timeline, voice.wet.param, 0, fade);
  const added = addConvolverVoice(context, insert, impulse, buffer, 0);
  writer.write(added.wet.timeline, added.wet.param, 1, fade);
  insert.impulse = impulse;
}

/**
 * When a convolver's wet level starts rising from 0, read from its timeline
 * so a pause that moved the timeline moves it too: `now` when it is already
 * above 0, otherwise the point a later rise starts from.
 */
function fadeInStart(timeline: AudioTimeline, now: number): number {
  const points = timeline.events(now);
  let start = now;
  for (const point of points) {
    if (point.value > 0) return start;
    start = point.at;
  }
  return Infinity;
}

function applyFilter(
  method: string,
  insert: FilterState,
  values: FilterInsertValues,
  timing: Timing,
  writer: InsertWriter,
): void {
  const writes: Array<readonly [InsertControl, number]> = [];
  if (values.frequency !== undefined)
    writes.push([insert.frequency, values.frequency]);
  if (values.q !== undefined) writes.push([insert.q, values.q]);
  if (values.gainDb !== undefined) writes.push([insert.gainDb, values.gainDb]);
  for (const [control, value] of writes)
    assertExponentialRamp(
      method,
      timing,
      control.timeline.valueAt(writer.at),
      value,
    );
  for (const [control, value] of writes)
    writer.write(control.timeline, control.param, value, timing);
}

function applyCompressor(
  method: string,
  insert: CompressorState,
  values: CompressorInsertValues,
  timing: Timing,
  writer: InsertWriter,
): void {
  if (timing.duration !== 0)
    throw new Error(
      `${method}: compressor settings step, so duration must be 0, got ${timing.duration}.`,
    );
  const step = { ...timing, curve: "linear" as const };
  const controls = [
    [insert.threshold, values.threshold],
    [insert.ratio, values.ratio],
    [insert.knee, values.knee],
    [insert.attack, values.attack],
    [insert.release, values.release],
  ] as const;
  for (const [control, value] of controls)
    if (value !== undefined)
      writer.write(control.timeline, control.param, value, step);
  if (values.makeupDb !== undefined)
    writer.write(insert.makeupDb, undefined, values.makeupDb, step);
  // The trim follows every remaining change of the settings it depends on.
  const from = writer.at;
  const inputs = [
    insert.threshold.timeline,
    insert.knee.timeline,
    insert.ratio.timeline,
    insert.makeupDb,
  ];
  const times = [
    ...new Set([
      from,
      ...inputs.flatMap((timeline) =>
        timeline
          .events(from)
          .map((point) => point.at)
          .filter((time) => time > from),
      ),
    ]),
  ].sort((a, b) => a - b);
  for (const time of times)
    insert.trim.timeline.set(
      compressorTrim(
        insert.threshold.timeline.valueAt(time),
        insert.knee.timeline.valueAt(time),
        insert.ratio.timeline.valueAt(time),
        insert.makeupDb.valueAt(time),
      ),
      time,
    );
  writer.commit(insert.trim.timeline, insert.trim.param);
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
    if (!Object.hasOwn(FILTER_RANGES, setting)) return undefined;
    if (setting === "frequency") return [0, nyquist(sampleRate)];
    return FILTER_RANGES[setting as FilterSetting];
  }
  if (insert.type === "compressor" && Object.hasOwn(COMPRESSOR_RANGES, setting))
    return COMPRESSOR_RANGES[setting as CompressorSetting];
  return undefined;
}

/**
 * Plain copies of the own enumerable settings of each insert, after checking
 * the chain is valid: known types, non-empty unique ids, required settings,
 * and every setting finite and in range. Build from the copies: they hold
 * exactly what was checked.
 */
export function validateInserts(
  context: string,
  inserts: readonly ChannelInsert[],
  sampleRate: number,
): ChannelInsert[] {
  const ids = new Set<string>();
  const copies = inserts.map((insert) => ({ ...insert }));
  for (const insert of copies) {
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
  return copies;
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
 * A plain copy of the own enumerable settings in `values`, after checking
 * each is a setting `insert` has, finite and in range. Apply the copy: it
 * holds exactly what was checked, never an inherited property or a getter
 * read a second time.
 */
export function validateInsertValues(
  context: string,
  insert: InsertState,
  values: InsertValues,
  sampleRate: number,
): InsertValues {
  const settings: InsertValues = { ...values };
  assertSettings(context, insert, settings, [], sampleRate, false);
  return settings;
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

function control(param: AudioParam, value: number): InsertControl {
  param.value = value;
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
    const state: ConvolverState = {
      id: insert.id,
      type: "convolver",
      input,
      output,
      nodes: [input, output],
      voices: [],
      impulse,
    };
    const buffer = impulse === undefined ? undefined : getSound(impulse);
    if (impulse !== undefined && buffer)
      addConvolverVoice(context, state, impulse, buffer, 1);
    return state;
  }
  if (insert.type === "filter") {
    const node = context.createBiquadFilter();
    node.type = insert.kind;
    return {
      id: insert.id,
      type: "filter",
      input: node,
      output: node,
      nodes: [node],
      node,
      frequency: control(node.frequency, insert.frequency),
      q: control(node.Q, insert.q ?? 1),
      gainDb: control(node.gain, insert.gainDb ?? 0),
    };
  }
  const node = context.createDynamicsCompressor();
  const trim = context.createGain();
  node.connect(trim);
  const knee = insert.knee ?? COMPRESSOR_DEFAULTS.knee;
  const makeupDb = insert.makeupDb ?? COMPRESSOR_DEFAULTS.makeupDb;
  return {
    id: insert.id,
    type: "compressor",
    input: node,
    output: trim,
    nodes: [node, trim],
    node,
    threshold: control(node.threshold, insert.threshold),
    ratio: control(node.ratio, insert.ratio),
    knee: control(node.knee, knee),
    attack: control(node.attack, insert.attack ?? COMPRESSOR_DEFAULTS.attack),
    release: control(
      node.release,
      insert.release ?? COMPRESSOR_DEFAULTS.release,
    ),
    makeupDb: new AudioTimeline(makeupDb),
    trim: control(
      trim.gain,
      compressorTrim(insert.threshold, knee, insert.ratio, makeupDb),
    ),
  };
}
