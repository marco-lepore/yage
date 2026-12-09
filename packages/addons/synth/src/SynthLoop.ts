import type { AudioManager, FilterKind, SoundHandle } from "@yagejs/audio";
import { ErrorBoundary, Logger } from "@yagejs/core";
import {
  mapSynthLoop,
  type SynthLoopRange,
  type SynthLoopSettings,
} from "./core/loops.js";

/** A filter insert on a loop's channel. */
export interface SynthLoopFilter {
  /** Unique within the loop. */
  id: string;
  kind: FilterKind;
  /** Cutoff or center in Hz, above 0; follows the value on a log scale. */
  frequency: SynthLoopRange;
  /** Resonance, 0.0001–1000. Default 1. */
  q?: SynthLoopRange;
  /** dB for peaking and shelf kinds, −40 to 40. Default 0. */
  gainDb?: SynthLoopRange;
}

/** One looping voice of a loop. */
export interface SynthLoopVoice {
  /**
   * A registered sound: a noise bed, or a tone rendered with
   * `seamless: true` so it loops without a click.
   */
  sound: string;
  /** Voice volume, 0–1. Default 1. */
  volume?: SynthLoopRange;
  /** Playback rate, above 0; follows the value on a log scale. Default 1. */
  speed?: SynthLoopRange;
  /** Stereo position, −1 to 1. Default 0. */
  pan?: number;
  /**
   * Start at a random point up to this many seconds into the sound, so two
   * loops of one buffer do not line up. Must stay shorter than the sound.
   * Default 0.
   */
  randomStart?: number;
}

/** What a loop's `tick` hook receives on each audio scheduler tick. */
export interface SynthLoopTick {
  loop: SynthLoop;
  audio: AudioManager;
  /** The audio time of the tick. */
  now: number;
}

/** A loop whose settings follow one 0–1 value. */
export interface SynthLoopSpec {
  /** Channel the loop's own channel mixes through. Default `sfx`. */
  channel?: string;
  /** Authored gain of the loop's channel, 0–16. Default 1. */
  gain?: SynthLoopRange;
  /** Filter inserts on the loop's channel, in signal order. */
  filters?: readonly SynthLoopFilter[];
  /** The looping voices, at least one. */
  voices: readonly SynthLoopVoice[];
  /** Seconds each value change ramps over, 0–10. Default 0.06. */
  smoothing?: number;
  /** Seconds to fade in when the loop starts, 0–60. Default 0.05. */
  fadeIn?: number;
  /** Seconds `stop()` fades out over by default, 0–60. Default 0.1. */
  fadeOut?: number;
  /**
   * Called on every audio scheduler tick while the loop plays and its
   * channel is not paused: random events such as bubbles or chirps.
   */
  tick?: (tick: SynthLoopTick) => void;
}

/** A checked loop, made by `defineLoop`. */
export interface SynthLoopDefinition extends SynthLoopSpec {
  readonly smoothing: number;
  readonly fadeIn: number;
  readonly fadeOut: number;
}

const FILTER_KINDS: readonly FilterKind[] = [
  "lowpass",
  "highpass",
  "bandpass",
  "peaking",
  "lowshelf",
  "highshelf",
  "notch",
];

/**
 * Check a loop and return its definition. Throws naming the field for a
 * value out of range, before anything plays.
 */
export function defineLoop(spec: SynthLoopSpec): SynthLoopDefinition {
  const where = "defineLoop";
  const range = (
    name: string,
    value: SynthLoopRange,
    min: number,
    max: number,
    above = false,
  ): void => {
    for (const v of typeof value === "number" ? [value] : value)
      if (!Number.isFinite(v) || v > max || (above ? v <= min : v < min))
        throw new Error(
          `${where}: ${name} must be finite and ${above ? `> ${min}` : `>= ${min}`} and <= ${max}, got ${v}.`,
        );
    if (typeof value !== "number" && value.length !== 2)
      throw new Error(`${where}: ${name} must be a number or [at 0, at 1].`);
  };
  if (spec.channel !== undefined && !spec.channel.trim())
    throw new Error(`${where}: channel must not be empty.`);
  if (spec.gain !== undefined) range("gain", spec.gain, 0, 16);
  const ids = new Set<string>();
  for (const [i, filter] of (spec.filters ?? []).entries()) {
    const name = `filters[${i}]`;
    if (!filter.id.trim() || ids.has(filter.id))
      throw new Error(
        `${where}: ${name}.id must be unique and not empty, got "${filter.id}".`,
      );
    ids.add(filter.id);
    if (!FILTER_KINDS.includes(filter.kind))
      throw new Error(
        `${where}: ${name}.kind must be one of ${FILTER_KINDS.join(", ")}, got "${String(filter.kind)}".`,
      );
    range(`${name}.frequency`, filter.frequency, 0, 24000, true);
    if (filter.q !== undefined) range(`${name}.q`, filter.q, 0.0001, 1000);
    if (filter.gainDb !== undefined)
      range(`${name}.gainDb`, filter.gainDb, -40, 40);
  }
  if (spec.voices.length === 0)
    throw new Error(`${where}: voices must not be empty.`);
  for (const [i, voice] of spec.voices.entries()) {
    const name = `voices[${i}]`;
    if (!voice.sound.trim())
      throw new Error(`${where}: ${name}.sound must not be empty.`);
    if (voice.volume !== undefined) range(`${name}.volume`, voice.volume, 0, 1);
    if (voice.speed !== undefined) {
      range(`${name}.speed`, voice.speed, 0, 16, true);
      for (const v of typeof voice.speed === "number"
        ? [voice.speed]
        : voice.speed)
        if (!(Math.fround(v) > 0))
          throw new Error(
            `${where}: ${name}.speed must be above 0 at Web Audio precision, got ${v}.`,
          );
    }
    if (voice.pan !== undefined) range(`${name}.pan`, voice.pan, -1, 1);
    if (voice.randomStart !== undefined)
      range(`${name}.randomStart`, voice.randomStart, 0, 3600);
  }
  const smoothing = spec.smoothing ?? 0.06;
  const fadeIn = spec.fadeIn ?? 0.05;
  const fadeOut = spec.fadeOut ?? 0.1;
  range("smoothing", smoothing, 0, 10);
  range("fadeIn", fadeIn, 0, 60);
  range("fadeOut", fadeOut, 0, 60);
  if (spec.tick !== undefined && typeof spec.tick !== "function")
    throw new Error(`${where}: tick must be a function.`);
  return Object.freeze({
    ...spec,
    filters: (spec.filters ?? []).map((f) => ({ ...f })),
    voices: spec.voices.map((v) => ({ ...v })),
    smoothing,
    fadeIn,
    fadeOut,
  });
}

/** Options for starting a `SynthLoop`. */
export interface SynthLoopOptions {
  /** The starting value, 0–1. Default 0. */
  value?: number;
  /** Records failures of the loop's `tick` hook. */
  errorBoundary?: ErrorBoundary;
}

let nextLoop = 1;

/**
 * One playing loop: a private child channel with the definition's filter
 * inserts, and its voices looping in it. `set(value)` moves gain, filters,
 * volumes and speeds together. Pausing the parent channel pauses the loop
 * and its `tick` hook. `stop()` fades out, then removes the channel once
 * every sound on it has ended, or at the end of the fade. When every voice
 * has ended some other way (such as `stopAll`), the loop counts as stopped
 * and removes the channel once every sound on it has ended; `stop()` can
 * still fade those sounds out and remove it sooner.
 */
export class SynthLoop {
  /** The loop's private channel: play one-shots here to stop them with the loop. */
  readonly channel: string;
  private readonly voiceHandles: SoundHandle[] = [];
  private readonly boundary: ErrorBoundary;
  private readonly unsubscribeTick: () => void;
  private readonly unsubscribePause: () => void;
  private current: number;
  private paused = false;
  private stopping = false;
  private removed = false;
  /** The end of the stop's fade on the loop channel's `channelTime`. */
  private fadeEnd: number | undefined;

  /**
   * Start `definition` on `audio`. Throws for a value out of range, an
   * unknown parent channel, a voice with no registered sound or a
   * `randomStart` not shorter than its sound, or a filter frequency above
   * half the audio sample rate, before anything is created.
   */
  constructor(
    private readonly audio: AudioManager,
    private readonly definition: SynthLoopDefinition,
    options: SynthLoopOptions = {},
  ) {
    const value = options.value ?? 0;
    assertLoopValue("SynthLoop", value);
    const parent = definition.channel ?? "sfx";
    if (!audio.getChannelNames().includes(parent))
      throw new Error(`SynthLoop: unknown parent channel "${parent}".`);
    for (const [i, voice] of definition.voices.entries()) {
      const duration = audio.getSoundDuration(voice.sound);
      if (duration === undefined)
        throw new Error(`SynthLoop: no sound registered as "${voice.sound}".`);
      const start = voice.randomStart ?? 0;
      if (start >= duration)
        throw new Error(
          `SynthLoop: voices[${i}].randomStart must be shorter than "${voice.sound}" (${duration} s), got ${start}.`,
        );
    }
    const nyquist = audio.sampleRate / 2;
    for (const [i, filter] of (definition.filters ?? []).entries())
      for (const frequency of typeof filter.frequency === "number"
        ? [filter.frequency]
        : filter.frequency)
        if (frequency > nyquist)
          throw new Error(
            `SynthLoop: filters[${i}].frequency must be <= ${nyquist} Hz, half the audio sample rate, got ${frequency}.`,
          );
    this.boundary = options.errorBoundary ?? new ErrorBoundary(new Logger());
    this.current = value;
    const names = audio.getChannelNames();
    let name: string;
    do name = `synth-loop-${nextLoop++}`;
    while (names.includes(name));
    this.channel = name;
    const settings = mapSynthLoop(definition, value);
    audio.createChannel(name, {
      parent,
      volume: definition.fadeIn > 0 ? 0 : 1,
      gain: settings.gain,
      inserts: (definition.filters ?? []).map((filter) => ({
        id: filter.id,
        type: "filter" as const,
        kind: filter.kind,
        ...settings.filters[filter.id]!,
      })),
    });
    if (definition.fadeIn > 0)
      audio.setChannelVolume(name, 1, { duration: definition.fadeIn });
    definition.voices.forEach((voice, i) => {
      const start = voice.randomStart ?? 0;
      this.voiceHandles.push(
        audio.play(voice.sound, {
          channel: name,
          loop: true,
          volume: settings.voices[i]!.volume,
          speed: settings.voices[i]!.speed,
          pan: voice.pan ?? 0,
          offset: start > 0 ? audio.random.range(0, start) : 0,
        }),
      );
    });
    this.unsubscribePause = audio.onChannelPause(name, (paused) => {
      this.paused = paused;
    });
    this.unsubscribeTick = audio.addScheduler((now) => this.onTick(now));
  }

  /** The current value, 0–1. */
  get value(): number {
    return this.current;
  }

  /** True once `stop()` was called, or once the loop ended some other way. */
  get stopped(): boolean {
    return this.stopping;
  }

  /** The loop's voices, in definition order. */
  get voices(): readonly SoundHandle[] {
    return this.voiceHandles;
  }

  /** The settings the loop has at `value`, without changing anything. */
  settingsAt(value: number): SynthLoopSettings {
    return mapSynthLoop(this.definition, value);
  }

  /**
   * Move every setting to `value` (0–1), ramping over `duration` seconds
   * (default: the definition's `smoothing`). Without a `duration`, the
   * current value changes nothing. A stopped loop ignores it; so does a loop
   * whose parent channel was removed or whose voices have all ended, which
   * then counts as stopped. Throws for a value or duration out of range.
   */
  set(value: number, duration?: number): void {
    assertLoopValue("SynthLoop.set", value);
    if (duration !== undefined) assertLoopDuration("SynthLoop.set", duration);
    if (this.stopping) return;
    if (!this.audio.getChannelNames().includes(this.channel)) {
      // The audio manager or the parent channel is already gone.
      this.stopping = true;
      this.release();
      return;
    }
    if (this.ended()) {
      this.stopping = true;
      this.removeWhenSilent();
      return;
    }
    if (duration === undefined && value === this.current) return;
    this.current = value;
    const settings = mapSynthLoop(this.definition, value);
    const ramp = { duration: duration ?? this.definition.smoothing };
    this.audio.setChannelGain(this.channel, settings.gain, ramp);
    for (const [id, values] of Object.entries(settings.filters))
      this.audio.setInsert(this.channel, id, values, ramp);
    this.voiceHandles.forEach((handle, i) => {
      if (!handle.playing) return;
      handle.setVolume(settings.voices[i]!.volume, ramp);
      handle.setSpeed(settings.voices[i]!.speed, ramp);
    });
  }

  /**
   * Fade out over `fade` seconds (default: the definition's `fadeOut`), then
   * remove the loop's channel once every sound on it has ended (its voices
   * and any one-shot played on `channel`), or at the end of the fade. A fade
   * of 0, or a stop while the loop's channel is paused (nothing is audible
   * to fade), removes it now. It also works after the voices ended from
   * outside, while sounds on the channel remain.
   *
   * A stop during a fade-out never restarts or extends it: the fade keeps
   * the earlier end. A shorter `fade` moves the end earlier; any other is
   * ignored, so calling `stop()` every frame still ends on time.
   */
  stop(fade = this.definition.fadeOut): void {
    if (!Number.isFinite(fade) || fade < 0)
      throw new Error(
        `SynthLoop.stop: fade must be finite and >= 0, got ${fade}.`,
      );
    // Voices that ended from outside leave the loop stopping but its channel
    // in place: stop() still fades out and removes what sounds there.
    if (this.removed) return;
    this.stopping = true;
    if (!this.audio.getChannelNames().includes(this.channel)) {
      // The audio manager or the parent channel is already gone.
      this.release();
      return;
    }
    if (fade === 0 || this.paused) {
      this.remove();
      return;
    }
    // A fade already under way keeps the earlier end: a later stop must not
    // push the end, or the sounds' booked stops, further away.
    const end = this.audio.channelTime(this.channel) + fade;
    if (this.fadeEnd !== undefined && end >= this.fadeEnd) return;
    // A voice paused on its own would never reach the stop below.
    for (const handle of this.voiceHandles)
      if (handle.playing && handle.paused) handle.stop();
    const at = this.audio.currentTime + fade;
    // Everything on the channel is silent once the fade ends, even a sound
    // that will never finish (paused on its own, or looping and played after
    // the stop), so the wait for the channel to empty ends there too.
    this.fadeEnd = end;
    this.audio.setChannelVolume(this.channel, 0, { duration: fade });
    this.audio.stopChannel(this.channel, at);
  }

  private onTick(now: number): void {
    // Every loop voice ended from outside: the loop is over.
    if (!this.stopping && this.ended()) this.stopping = true;
    if (this.stopping) {
      this.removeWhenSilent();
      return;
    }
    const tick = this.definition.tick;
    if (!tick || this.paused) return;
    this.boundary.wrapCallback(
      () => tick({ loop: this, audio: this.audio, now }),
      { kind: "Synth loop tick", event: this.channel },
    );
  }

  private ended(): boolean {
    return this.voiceHandles.every((handle) => !handle.playing);
  }

  /**
   * Remove the channel once nothing on it sounds any more (the loop's voices
   * and every one-shot played on `channel`, as the audio manager counts
   * them), or once a stop's fade has ended.
   */
  private removeWhenSilent(): void {
    if (
      this.audio.channelVoiceCount(this.channel) === 0 ||
      (this.fadeEnd !== undefined &&
        this.audio.channelTime(this.channel) >= this.fadeEnd)
    )
      this.remove();
  }

  private remove(): void {
    if (this.removed) return;
    this.release();
    if (this.audio.getChannelNames().includes(this.channel))
      this.audio.removeChannel(this.channel);
  }

  private release(): void {
    this.removed = true;
    this.unsubscribeTick();
    this.unsubscribePause();
  }
}

/** @internal Throw unless `value` is a loop value from 0 to 1. */
export function assertLoopValue(where: string, value: number): void {
  if (!Number.isFinite(value) || value < 0 || value > 1)
    throw new Error(
      `${where}: value must be a finite number from 0 to 1, got ${value}.`,
    );
}

/** @internal Throw unless `duration` is a ramp length in seconds. */
export function assertLoopDuration(where: string, duration: number): void {
  if (!Number.isFinite(duration) || duration < 0)
    throw new Error(
      `${where}: duration must be finite and >= 0, got ${duration}.`,
    );
}
