import type { AudioManager, SoundHandle } from "@yagejs/audio";
import { ErrorBoundary, Logger, ServiceKey } from "@yagejs/core";
import type { RandomService } from "@yagejs/core";
import {
  cueStart,
  cueVoicesToSteal,
  pickCueVariant,
  resolveCuePitch,
  SYNTH_CUE_MAX_SEMITONES,
  type SynthCueLadder,
} from "./core/cues.js";

/** What a cue's `sound` function receives to name the alias of one play. */
export interface SynthCueSoundPick {
  /** The cue being played. */
  id: string;
  /** The variant picked for this play, from 1 to the cue's `variants`. */
  variant: number;
  /** The play's `step`, when it passed one. */
  step?: number;
  /** The play's `family`, when it passed one. */
  family?: string;
}

/** How one cue plays. Every field is optional. */
export interface SynthCue {
  /**
   * The registered sound to play: an alias, or a function that returns the
   * alias for one play. With a string and `variants` above 1, a play picks
   * `alias.1` … `alias.n`, the aliases a `SynthPlugin` variants entry
   * registers. Default: the cue's id.
   */
  sound?: string | ((pick: SynthCueSoundPick) => string);
  /** How many takes to pick between, never the same one twice in a row. Default 1. */
  variants?: number;
  /** Most voices sounding at once; a new play stops the oldest. Default 4. */
  voices?: number;
  /** Seconds; a play sooner than this after the previous start is dropped. Default 0. */
  minInterval?: number;
  /**
   * Seconds; plays that arrive together start this far apart instead of on
   * top of each other, up to a quarter second late. Default 0.
   */
  stagger?: number;
  /** ± semitones of random pitch per play, 0–12. Default 0. */
  pitchJitter?: number;
  /** ± fraction of random gain per play, 0–1. Default 0. */
  gainJitter?: number;
  /** The cue's level, 0–1. Default 1. */
  gain?: number;
  /** Channel to play through. Default `sfx`. */
  channel?: string;
  /** A pitch ladder that the play's `step` climbs. */
  ladder?: SynthCueLadder;
  /** Transpose by the player's `keyShift` at play time. Default false. */
  musical?: boolean;
}

/** Options for one `SynthCuePlayer.play`. */
export interface SynthCuePlayOptions {
  /** Ladder step, an integer counted from the ladder's `base`. */
  step?: number;
  /** Semitones to add, −24 to 24. Default 0. */
  pitch?: number;
  /** Level of this play, 0–1, multiplied with the cue's. Default 1. */
  gain?: number;
  /** Stereo position, −1 to 1. Default 0. */
  pan?: number;
  /** Passed to the cue's `sound` function; a string `sound` ignores it. */
  family?: string;
}

/** Options for a `SynthCuePlayer` built by hand. */
export interface SynthCuePlayerOptions {
  /** Cue id → how it plays. */
  cues: Readonly<Record<string, SynthCue>>;
  /** Semitones a `musical` cue is transposed by. Default: none. */
  keyShift?: () => number;
  /** Default: the audio manager's `random`. */
  random?: RandomService;
  /** Records failures of the game's `sound` and `keyShift` functions. */
  errorBoundary?: ErrorBoundary;
}

/** Resolves the cue player `SynthPlugin` registers. */
export const SynthCuePlayerKey = new ServiceKey<SynthCuePlayer>(
  "synthCuePlayer",
);

/** Seconds a stolen voice fades out over. */
const STEAL_FADE = 0.015;

interface CueVoice {
  handle: SoundHandle;
  /** Its booked start in the cue channel's `channelTime`. */
  start: number;
}

interface CueState {
  /** Voices of this cue that may still sound, oldest first; at most `voices`. */
  voices: CueVoice[];
  /** The most recent play, whose start spaces the next one. */
  last: CueVoice | undefined;
  /** The variant the most recent play picked, from 0. */
  variant: number | undefined;
}

/** @internal A cue with its defaults filled in. */
export type ResolvedCue = Required<
  Omit<SynthCue, "ladder" | "sound" | "channel" | "musical">
> &
  Pick<SynthCue, "ladder" | "sound" | "channel" | "musical">;

/**
 * Plays registered sounds by cue id with a policy per cue: takes picked at
 * random, a voice limit, a minimum interval, a stagger, random pitch and
 * gain, a pitch ladder and transposition into the music's key. It works for
 * any registered sound, synthesized or loaded from a file. The interval and
 * the stagger count on the cue channel's `channelTime`, so they hold still
 * while the channel is paused.
 */
export class SynthCuePlayer {
  /**
   * Semitones a `musical` cue is transposed by, read at each of its plays.
   * Must return a finite number.
   */
  keyShift: () => number;
  private readonly cues = new Map<string, ResolvedCue>();
  private readonly states = new Map<string, CueState>();
  private readonly random: RandomService;
  private readonly boundary: ErrorBoundary;
  private disposed = false;

  constructor(
    private readonly audio: AudioManager,
    options: SynthCuePlayerOptions,
  ) {
    const channels = audio.getChannelNames();
    for (const [id, cue] of Object.entries(options.cues)) {
      const resolved = validateSynthCue(id, cue);
      const channel = resolved.channel ?? "sfx";
      if (!channels.includes(channel))
        throw new Error(
          `SynthCuePlayer cue "${id}": unknown channel "${channel}".`,
        );
      this.cues.set(id, resolved);
    }
    this.keyShift = options.keyShift ?? (() => 0);
    this.random = options.random ?? audio.random;
    this.boundary = options.errorBoundary ?? new ErrorBoundary(new Logger());
  }

  /** Every cue id, in configuration order. */
  get ids(): readonly string[] {
    return [...this.cues.keys()];
  }

  /**
   * Play cue `id` and return its voice, or `undefined` when the cue's
   * `minInterval` or `stagger` drops this play. Throws for an unknown cue,
   * an option out of range, a `keyShift` that returns a non-finite number, or
   * an alias with no registered sound, before any voice changes. A play over
   * the voice limit fades the oldest voice out from the new voice's start; a
   * paused voice, or one booked to start no earlier, stops at once.
   */
  play(id: string, options: SynthCuePlayOptions = {}): SoundHandle | undefined {
    if (this.disposed)
      throw new Error("SynthCuePlayer.play: the player is disposed.");
    const cue = this.cues.get(id);
    if (!cue) throw new Error(`SynthCuePlayer.play: unknown cue "${id}".`);
    validatePlayOptions(options);
    const state = this.stateOf(id);
    state.voices = state.voices.filter((voice) => voice.handle.playing);
    const channel = cue.channel ?? "sfx";
    const now = this.audio.currentTime;
    const clock = this.audio.channelTime(channel);
    const last = state.last;
    // A voice stopped before its booked start never sounded: it spaces nothing.
    const lastStart =
      last && (last.handle.playing || last.start <= clock)
        ? last.start
        : undefined;
    const start = cueStart(clock, lastStart, cue.stagger, cue.minInterval);
    if (start === null) return undefined;
    const at = now + (start - clock);
    const keyShift = cue.musical ? this.readKeyShift() : 0;
    const variant =
      cue.variants > 1
        ? pickCueVariant(cue.variants, state.variant, this.random.float())
        : 0;
    const alias = this.aliasOf(id, cue, variant, options);
    const pitchJitter = cue.pitchJitter > 0 ? this.random.range(-1, 1) : 0;
    const gainJitter = cue.gainJitter > 0 ? this.random.range(-1, 1) : 0;
    const pitch = resolveCuePitch(
      cue.ladder,
      options.step,
      options.pitch ?? 0,
      keyShift,
      pitchJitter,
      cue.pitchJitter,
    );
    const volume = Math.min(
      1,
      Math.max(
        0,
        cue.gain *
          (options.gain ?? 1) *
          pitch.gain *
          (1 + gainJitter * cue.gainJitter),
      ),
    );
    for (
      let n = cueVoicesToSteal(state.voices.length, cue.voices);
      n > 0;
      n--
    ) {
      const oldest = state.voices.shift()!;
      // Nothing is audible to fade from a paused voice or one that would
      // only start once the new one has.
      if (oldest.handle.paused || oldest.start >= start) oldest.handle.stop();
      else oldest.handle.release({ at, duration: STEAL_FADE });
    }
    const handle = this.audio.play(alias, {
      channel,
      volume,
      speed: Math.pow(2, pitch.semitones / 12),
      pan: options.pan ?? 0,
      ...(at > now ? { at } : {}),
    });
    const voice = { handle, start };
    state.voices.push(voice);
    state.last = voice;
    state.variant = variant;
    return handle;
  }

  /**
   * Fade out every voice of cue `id` over `fade` seconds (default 0.05; 0
   * stops at once). Throws for an unknown cue or a negative fade.
   */
  stop(id: string, fade = 0.05): void {
    if (!this.cues.has(id))
      throw new Error(`SynthCuePlayer.stop: unknown cue "${id}".`);
    if (!Number.isFinite(fade) || fade < 0)
      throw new Error(
        `SynthCuePlayer.stop: fade must be finite and >= 0, got ${fade}.`,
      );
    const state = this.states.get(id);
    if (!state) return;
    for (const { handle } of state.voices)
      if (handle.playing) handle.release({ duration: fade });
    state.voices = [];
  }

  /**
   * The voices of cue `id` that may still sound, oldest first. An unknown id
   * returns an empty list.
   */
  getVoices(id: string): readonly SoundHandle[] {
    return (this.states.get(id)?.voices ?? [])
      .map((voice) => voice.handle)
      .filter((handle) => handle.playing);
  }

  /** Forget every voice. Voices already playing continue. */
  dispose(): void {
    this.disposed = true;
    this.states.clear();
  }

  private stateOf(id: string): CueState {
    let state = this.states.get(id);
    if (!state) {
      state = { voices: [], last: undefined, variant: undefined };
      this.states.set(id, state);
    }
    return state;
  }

  private readKeyShift(): number {
    let shift = 0;
    this.boundary.wrapCallback(
      () => {
        shift = this.keyShift();
      },
      { kind: "Synth cue keyShift" },
    );
    if (!Number.isFinite(shift))
      throw new Error(
        `SynthCuePlayer.keyShift: must return a finite number of semitones, got ${shift}.`,
      );
    return shift;
  }

  private aliasOf(
    id: string,
    cue: ResolvedCue,
    variant: number,
    options: SynthCuePlayOptions,
  ): string {
    const sound = cue.sound ?? id;
    let alias: unknown;
    if (typeof sound === "string")
      alias = cue.variants > 1 ? `${sound}.${variant + 1}` : sound;
    else {
      const pick: SynthCueSoundPick = { id, variant: variant + 1 };
      if (options.step !== undefined) pick.step = options.step;
      if (options.family !== undefined) pick.family = options.family;
      this.boundary.wrapCallback(
        () => {
          alias = sound(pick);
        },
        { kind: "Synth cue sound", event: id },
      );
    }
    if (typeof alias !== "string" || !this.audio.hasSound(alias))
      throw new Error(
        `SynthCuePlayer.play: cue "${id}" names ${JSON.stringify(alias)}, which has no registered sound.`,
      );
    return alias;
  }
}

/**
 * Check one cue and return it with its defaults filled in. Throws naming the
 * cue and the field for a value out of range.
 */
export function validateSynthCue(id: string, cue: SynthCue): ResolvedCue {
  const where = `SynthCuePlayer cue "${id}"`;
  const integer = (name: string, value: number, min: number): void => {
    if (!Number.isInteger(value) || value < min)
      throw new Error(
        `${where}: ${name} must be an integer >= ${min}, got ${value}.`,
      );
  };
  const range = (name: string, value: number, min: number, max: number) => {
    if (!Number.isFinite(value) || value < min || value > max)
      throw new Error(
        `${where}: ${name} must be a finite number from ${min} to ${max}, got ${value}.`,
      );
  };
  const resolved: ResolvedCue = {
    variants: cue.variants ?? 1,
    voices: cue.voices ?? 4,
    minInterval: cue.minInterval ?? 0,
    stagger: cue.stagger ?? 0,
    pitchJitter: cue.pitchJitter ?? 0,
    gainJitter: cue.gainJitter ?? 0,
    gain: cue.gain ?? 1,
  };
  integer("variants", resolved.variants, 1);
  integer("voices", resolved.voices, 1);
  range("minInterval", resolved.minInterval, 0, 60);
  range("stagger", resolved.stagger, 0, 0.25);
  range("pitchJitter", resolved.pitchJitter, 0, 12);
  range("gainJitter", resolved.gainJitter, 0, 1);
  range("gain", resolved.gain, 0, 1);
  if (cue.sound !== undefined) {
    if (typeof cue.sound === "string" && !cue.sound.trim())
      throw new Error(`${where}: sound must not be empty.`);
    resolved.sound = cue.sound;
  }
  if (cue.channel !== undefined) {
    if (!cue.channel.trim())
      throw new Error(`${where}: channel must not be empty.`);
    resolved.channel = cue.channel;
  }
  if (cue.musical !== undefined) resolved.musical = cue.musical;
  if (cue.ladder) {
    const ladder = cue.ladder;
    const copy: SynthCueLadder = {};
    if (ladder.base !== undefined) {
      integer("ladder.base", ladder.base, -1024);
      copy.base = ladder.base;
    }
    if (ladder.semitones !== undefined) {
      ladder.semitones.forEach((value, i) =>
        range(
          `ladder.semitones[${i}]`,
          value,
          -SYNTH_CUE_MAX_SEMITONES,
          SYNTH_CUE_MAX_SEMITONES,
        ),
      );
      copy.semitones = [...ladder.semitones];
    }
    if (ladder.wrap !== undefined) {
      integer("ladder.wrap", ladder.wrap, 0);
      if (ladder.wrap > (ladder.semitones?.length ?? 0))
        throw new Error(
          `${where}: ladder.wrap must not exceed the ${ladder.semitones?.length ?? 0} semitone rungs, got ${ladder.wrap}.`,
        );
      copy.wrap = ladder.wrap;
    }
    if (ladder.gains !== undefined) {
      ladder.gains.forEach((value, i) =>
        range(`ladder.gains[${i}]`, value, 0, 2),
      );
      copy.gains = [...ladder.gains];
    }
    resolved.ladder = copy;
  }
  return resolved;
}

function validatePlayOptions(options: SynthCuePlayOptions): void {
  const where = "SynthCuePlayer.play";
  if (options.step !== undefined && !Number.isInteger(options.step))
    throw new Error(`${where}: step must be an integer, got ${options.step}.`);
  const range = (name: string, value: number, min: number, max: number) => {
    if (!Number.isFinite(value) || value < min || value > max)
      throw new Error(
        `${where}: ${name} must be a finite number from ${min} to ${max}, got ${value}.`,
      );
  };
  if (options.pitch !== undefined)
    range(
      "pitch",
      options.pitch,
      -SYNTH_CUE_MAX_SEMITONES,
      SYNTH_CUE_MAX_SEMITONES,
    );
  if (options.gain !== undefined) range("gain", options.gain, 0, 1);
  if (options.pan !== undefined) range("pan", options.pan, -1, 1);
}
