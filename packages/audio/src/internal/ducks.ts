import { AudioTimeline } from "../AudioTimeline.js";
import { dbToGain } from "../levels.js";
import type { DuckRule } from "../types.js";
import { assertRange, assertTime } from "./validation.js";

/** One span a duck rule counts: a sound, or a `holdDuck` hold. */
export interface DuckSpan {
  start: number;
  end: number;
  /** The sound's first booked start, where a numeric window counts from. */
  readonly bookedStart: number;
  /** A hold: never cut by the rule's window. */
  readonly fixed: boolean;
  /**
   * When the span began to be counted. The duck never starts before it, so
   * `lead` cannot reach back past the call that booked the sound.
   */
  from: number;
}

/** A validated rule with the spans that have ended and its open holds. */
export interface DuckState {
  readonly id: string;
  readonly source: string;
  readonly targets: readonly string[];
  readonly floor: number;
  readonly attack: number;
  readonly release: number;
  readonly hold: number;
  readonly lead: number;
  readonly window: "sound" | number;
  /** Spans that ended, kept while they still shape the duck. */
  ended: DuckSpan[];
  readonly holds: Set<DuckSpan>;
  /** The windows the targets were last scheduled with, to skip a repeat. */
  scheduled: string | undefined;
}

/**
 * Throw an authored error unless `rules` are valid: unique non-empty ids,
 * known channels, no target under its source and no source under one of its
 * targets, and every number in range.
 * `parentOf` returns a channel's parent, `exists` whether a channel exists.
 */
export function validateDucks(
  context: string,
  rules: readonly DuckRule[],
  exists: (name: string) => boolean,
  parentOf: (name: string) => string | undefined,
): void {
  const ids = new Set<string>();
  for (const rule of rules) {
    const id = (rule as { id?: unknown }).id;
    if (typeof id !== "string" || !id.trim())
      throw new Error(
        `${context}: duck id must be a non-empty string, got ${String(id)}.`,
      );
    if (ids.has(id)) throw new Error(`${context}: duplicate duck id "${id}".`);
    ids.add(id);
    const where = `${context}: duck "${id}"`;
    if (!exists(rule.source))
      throw new Error(`${where}: unknown source channel "${rule.source}".`);
    const target: unknown = (rule as { target?: unknown }).target;
    if (
      !(
        typeof target === "string" ||
        (Array.isArray(target) &&
          target.every((name) => typeof name === "string"))
      )
    )
      throw new Error(
        `${where}: target must be a channel name or a list of channel names, got ${String(target)}.`,
      );
    const targets = targetsOf(rule);
    if (!targets.length) throw new Error(`${where}: needs a target channel.`);
    for (const target of targets) {
      if (!exists(target))
        throw new Error(`${where}: unknown target channel "${target}".`);
      const trigger = duckLoop(rule.source, target, parentOf);
      if (trigger) throw new Error(`${where}: ${trigger}`);
    }
    assertRange(where, "amountDb", rule.amountDb, -60, 0);
    assertTime(`${where}: attack`, rule.attack);
    assertTime(`${where}: release`, rule.release);
    assertTime(`${where}: hold`, rule.hold ?? 0);
    assertTime(`${where}: lead`, rule.lead ?? 0);
    const window = rule.window ?? "sound";
    if (window !== "sound" && !(Number.isFinite(window) && window > 0))
      throw new Error(
        `${where}: window must be "sound" or a finite number > 0, got ${String(window)}.`,
      );
  }
}

/**
 * Why a rule from `source` to `target` would duck its own trigger, or
 * undefined: the target plays through the source, or the source plays
 * through the target.
 */
export function duckLoop(
  source: string,
  target: string,
  parentOf: (name: string) => string | undefined,
): string | undefined {
  const reaches = (from: string, to: string): boolean => {
    for (
      let name: string | undefined = from;
      name !== undefined;
      name = parentOf(name)
    )
      if (name === to) return true;
    return false;
  };
  if (reaches(target, source))
    return `target "${target}" plays through its source "${source}", so it would duck its own trigger.`;
  if (reaches(source, target))
    return `source "${source}" plays through its target "${target}", so it would duck its own trigger.`;
  return undefined;
}

function targetsOf(rule: DuckRule): readonly string[] {
  return typeof rule.target === "string" ? [rule.target] : rule.target;
}

/** The runtime state of a validated rule. */
export function createDuckState(rule: DuckRule): DuckState {
  return {
    id: rule.id,
    source: rule.source,
    targets: [...new Set(targetsOf(rule))],
    floor: dbToGain(rule.amountDb),
    attack: rule.attack,
    release: rule.release,
    hold: rule.hold ?? 0,
    lead: rule.lead ?? 0,
    window: rule.window ?? "sound",
    ended: [],
    holds: new Set(),
    scheduled: undefined,
  };
}

/**
 * The window a rule lowers its targets for `span`: from `lead` before the
 * start (never before the span was first counted) to `hold` after its end,
 * cut by a numeric window. Undefined when nothing is lowered.
 */
function windowOf(
  rule: DuckState,
  span: DuckSpan,
): { start: number; end: number } | undefined {
  const end =
    rule.window === "sound" || span.fixed
      ? span.end
      : Math.min(span.end, span.bookedStart + rule.window);
  const start = Math.max(0, span.start - rule.lead, span.from);
  if (!(start < end) && !(span.fixed && start <= end)) return undefined;
  return { start, end: end + rule.hold };
}

/**
 * The duck gain over audio time for `spans`, and a key of the merged windows
 * it was built from: lowered from `lead` before each start, held to `hold`
 * after the last overlapping end, then released.
 */
export function duckTimeline(
  rule: DuckState,
  spans: readonly DuckSpan[],
): { timeline: AudioTimeline; key: string } {
  const windows = spans
    .map((span) => windowOf(rule, span))
    .filter((window) => window !== undefined)
    .sort((a, b) => a.start - b.start);
  const merged: Array<{ start: number; end: number }> = [];
  for (const window of windows) {
    const last = merged.at(-1);
    if (last && window.start <= last.end)
      last.end = Math.max(last.end, window.end);
    else merged.push({ ...window });
  }
  const timeline = new AudioTimeline(1);
  for (const { start, end } of merged) {
    timeline.set(rule.floor, start, rule.attack);
    if (Number.isFinite(end)) timeline.set(1, end, rule.release);
  }
  return {
    timeline,
    // Microsecond resolution: re-predicting an unchanged end can move it by
    // floating-point noise, which must not reschedule the targets.
    key: merged
      .map(
        ({ start, end }) =>
          `${Math.round(start * 1e6)}:${Math.round(end * 1e6)}`,
      )
      .join(","),
  };
}

/** Drop ended spans that can no longer shape the duck at or after `now`. */
export function pruneEnded(rule: DuckState, now: number): void {
  const reach = rule.hold + rule.release + rule.attack + rule.lead + 1;
  rule.ended = rule.ended.filter((span) => span.end + reach >= now);
}
