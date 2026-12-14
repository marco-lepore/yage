import { ServiceKey, type AssetHandle } from "@yagejs/core";
import type { AudioManager } from "./AudioManager.js";
/** Resolves the engine's `AudioManager`. */
export const AudioManagerKey = new ServiceKey<AudioManager>("audioManager");
/** A sound alias, or the handle `sound()` returned for it. */
export type SoundRef = string | AssetHandle<AudioBuffer>;

/** `AudioPlugin` configuration. */
export interface AudioConfig {
  /** Initial master volume, 0–1: the player's overall setting. Default 1. */
  masterVolume?: number;
  /** The master output's authored settings. */
  master?: MasterConfig;
  /** Rules that lower channels while another channel's sounds play. */
  ducks?: readonly DuckRule[];
  /** Extra channels. The `sfx` (1) and `music` (0.7) defaults remain. */
  channels?: Record<string, ChannelConfig>;
  /**
   * Pause all audio while the host is inactive (`Host.active` is `false`): the
   * app is in the background, the page is hidden, or the window is unfocused.
   * Default: `true`.
   */
  autoPause?: boolean;
  /** Scheduler horizon in audio seconds. Default 0.12. */
  lookahead?: number;
  /** Timer interval in seconds. Default 0.025; must be shorter than lookahead. */
  tickInterval?: number;
}
/** Authored settings of the master output. */
export interface MasterConfig {
  /**
   * Authored linear gain from 0 to 16 (+24 dB), applied with `masterVolume`.
   * Default 1.
   */
  gain?: number;
  /**
   * Inserts on the master output, in signal order, before `masterVolume`: a
   * limiter or a glue compressor.
   */
  inserts?: readonly ChannelInsert[];
}
/** Response shape of a filter insert. */
export type FilterKind =
  | "lowpass"
  | "highpass"
  | "bandpass"
  | "peaking"
  | "lowshelf"
  | "highshelf"
  | "notch";
/** A biquad filter in a channel's or the master's insert chain. */
export interface FilterInsert {
  /** Unique within its chain; `setInsert` names the insert by it. */
  id: string;
  type: "filter";
  kind: FilterKind;
  /** Cutoff or center frequency in Hz, from 0 to half the sample rate. */
  frequency: number;
  /** Resonance or bandwidth, 0.0001–1000. Default 1. */
  q?: number;
  /** Boost or cut in dB for peaking and shelf kinds, −40 to 40. Default 0. */
  gainDb?: number;
}
/**
 * A dynamics compressor in a channel's or the master's insert chain. Levels
 * below the threshold pass at unity: YAGE cancels the automatic makeup gain
 * the browser's compressor adds. A limiter is a compressor with a high ratio,
 * no knee and a fast attack.
 */
export interface CompressorInsert {
  /** Unique within its chain; `setInsert` names the insert by it. */
  id: string;
  type: "compressor";
  /** Level in dBFS where compression starts, −100 to 0. */
  threshold: number;
  /** Input dB over the threshold per output dB, 1–20. */
  ratio: number;
  /** dB range over which the curve bends into the ratio, 0–40. Default 30. */
  knee?: number;
  /** Seconds to reduce gain by 10 dB, 0–1. Default 0.003. */
  attack?: number;
  /** Seconds to recover by 10 dB, 0–1. Default 0.25. */
  release?: number;
  /** Explicit makeup gain in dB after compression, −24 to 24. Default 0. */
  makeupDb?: number;
}
/**
 * A convolution reverb in a channel's or the master's insert chain. Its
 * output is the reverberated sound only, so it usually sits on a channel that
 * other channels send to. Changing the impulse crossfades from the old
 * reverb to the new one.
 */
export interface ConvolverInsert {
  /** Unique within its chain; `setInsert` names the insert by it. */
  id: string;
  type: "convolver";
  /**
   * A registered impulse response at the context's sample rate. Without one
   * the insert is silent.
   */
  impulse?: SoundRef;
}
/** One processing stage in a channel's or the master's insert chain. */
export type ChannelInsert = FilterInsert | CompressorInsert | ConvolverInsert;
/** Filter settings `setInsert` ramps. */
export type FilterInsertValues = Partial<
  Pick<FilterInsert, "frequency" | "q" | "gainDb">
>;
/** Compressor settings `setInsert` steps. */
export type CompressorInsertValues = Partial<
  Omit<CompressorInsert, "id" | "type">
>;
/** The impulse `setInsert` crossfades a convolver to. */
export interface ConvolverInsertValues {
  impulse?: SoundRef;
}
/** Settings for `setInsert`; each must belong to the insert's type. */
export type InsertValues =
  | FilterInsertValues
  | CompressorInsertValues
  | ConvolverInsertValues;
/**
 * Lower `target` channels by `amountDb` while sounds of the `source` channel,
 * or of its child channels, play. Computed from each sound's booked start and
 * end on the audio clock, so it renders offline too.
 */
export interface DuckRule {
  /** Unique among the rules; `holdDuck` names the rule by it. */
  id: string;
  /** The channel whose sounds trigger the duck, including its child channels. */
  source: string;
  /**
   * The channel or channels to lower. None may be the source, under it, or
   * above it: the source must not play through a target.
   */
  target: string | readonly string[];
  /** How far to lower the targets in dB, −60 to 0. */
  amountDb: number;
  /** Seconds to reach `amountDb` once a sound starts. */
  attack: number;
  /** Seconds to recover once the last sound ends and `hold` passes. */
  release: number;
  /** Seconds to stay lowered after the last sound ends. Default 0. */
  hold?: number;
  /** Seconds before a booked start to begin lowering. Default 0. */
  lead?: number;
  /**
   * How long each sound counts: `"sound"` (default) for as long as it plays,
   * or a number of seconds from its start, cut short if it ends sooner.
   */
  window?: "sound" | number;
}
/** Options for `AudioManager.duck`. */
export interface AudioDuckOptions {
  /** How far to lower the channel in dB, −60 to 0. */
  amountDb: number;
  /** Absolute audio time the duck starts. Default: now. */
  at?: number;
  /** Seconds to reach `amountDb`. Default 0.05. */
  attack?: number;
  /** Seconds to stay lowered once `amountDb` is reached. */
  hold: number;
  /** Seconds to recover. Default 0.3. */
  release?: number;
}
/** Options for a configured or created channel. */
export interface ChannelConfig {
  /** Channel volume, 0–1: the player's setting for this channel. Default 1. */
  volume?: number;
  /**
   * Authored linear gain from 0 to 16 (+24 dB), applied with `volume`: the
   * level the game's mix gives this channel. Default 1.
   */
  gain?: number;
  /**
   * Processing stages in signal order, before the channel's volume: filters
   * and compressors. Fixed when the channel is created; `setInsert` changes
   * their settings.
   */
  inserts?: readonly ChannelInsert[];
  /**
   * Post-fader sends: target channel name → linear level from 0 to 4
   * (+12 dB). Targets must exist, and no channel may feed back into itself
   * through parents and sends.
   */
  sends?: Readonly<Record<string, number>>;
  /** Existing channel through which this channel is mixed. */
  parent?: string;
}
/** When and how a volume, speed or pan change happens. */
export interface AudioAutomationOptions {
  /** Absolute AudioManager.currentTime seconds. Defaults to now. */
  at?: number;
  /** Ramp length in audio seconds. Default 0 (a step). */
  duration?: number;
  /** Ramp shape. Default linear; exponential needs positive values. */
  curve?: "linear" | "exponential";
}
/** Options for `AudioManager.play` and its variants. */
export interface AudioPlayOptions {
  /** Channel to play through. Default `sfx`; an unknown name creates it. */
  channel?: string;
  /** Per-sound volume, 0–1. Default 1. */
  volume?: number;
  /**
   * Authored linear gain from 0 to 16 (+24 dB), multiplied with `volume` and
   * fixed for the sound's life. Use it to raise a quiet recording above its
   * original level. Default 1.
   */
  gain?: number;
  /** Playback rate. Default 1. */
  speed?: number;
  /** Stereo position, -1 to 1. Default 0. */
  pan?: number;
  /** Repeat the loop region, or the whole sound. Default false. */
  loop?: boolean;
  /** Loop region in source seconds. Requires loop: true. */
  loopStart?: number;
  /** Loop region end in source seconds. Default: the sound's sustain loop, else its duration. */
  loopEnd?: number;
  /** Absolute audio-clock start. Omit for immediate playback. */
  at?: number;
  /** Position in the recording, in source seconds. Default 0. */
  offset?: number;
  /** Absolute audio-clock stop. */
  stopAt?: number;
  /** Fires only for natural buffer completion, never for explicit stop. */
  onEnd?: () => void;
}
/** Options for `SoundHandle.fadeTo`. */
export interface AudioFadeOptions extends AudioAutomationOptions {
  /** Fade length in seconds, greater than 0. */
  duration: number;
  /** Stop the sound when a fade to 0 completes. Default false. */
  stopOnComplete?: boolean;
}
/** Play options for the incoming sound of `AudioManager.crossfade`. */
export interface AudioCrossfadeOptions extends AudioPlayOptions {
  /** Length of both linear fades in seconds, greater than 0. */
  duration: number;
}
/** Options for `SoundHandle.release`. */
export interface SoundReleaseOptions {
  /** Absolute audio-clock time the fade starts. Default: now. */
  at?: number;
  /** Fade length in seconds. Default 0.05; 0 stops without a fade. */
  duration?: number;
}
/** Options for `SoundRequestHandle.release`. */
export interface SoundRequestReleaseOptions {
  /** Seconds to fade out when the final owner releases. Default 0 (stop now). */
  fadeOut?: number;
}
/** One owner of a sound shared through `AudioManager.requestOnce`. */
export interface SoundRequestHandle {
  /** False once released (after any fade) or once the sound has ended. */
  readonly active: boolean;
  /** Give up this request; the sound stops when no owner remains. */
  release(options?: SoundRequestReleaseOptions): void;
}
/** Options for `SoundComponent`. */
export interface SoundComponentOptions {
  alias: string;
  channel?: string;
  playOnAdd?: boolean;
  loop?: boolean;
  volume?: number;
}
/** One insert in `AudioDiagnostics`. */
export interface AudioInsertDiagnostics {
  readonly id: string;
  readonly type: ChannelInsert["type"];
  /** A compressor's current gain reduction in dB (0 or negative). */
  readonly reduction?: number;
  /** A convolver's most recently booked impulse alias, if it has one. */
  readonly impulse?: string;
}
/** Snapshot returned by `AudioManager.getDiagnostics`. */
export interface AudioDiagnostics {
  readonly state: AudioContextState;
  readonly currentTime: number;
  /** Sounds playing, paused or booked. */
  readonly activeVoices: number;
  /**
   * Sounds waiting for a booked start that is still ahead
   * (`SoundHandle.scheduled`), including ones paused before it.
   */
  readonly scheduledVoices: number;
  /** Callbacks registered with `addScheduler`. */
  readonly schedulerCount: number;
  /** Plays booked for a time that had already passed; they started late. */
  readonly lateStarts: number;
  readonly channels: readonly {
    name: string;
    volume: number;
    gain: number;
    muted: boolean;
    paused: boolean;
    voices: number;
    inserts: readonly AudioInsertDiagnostics[];
    /** Send levels by target channel. */
    sends: Readonly<Record<string, number>>;
    /**
     * The ducks on this channel and their current gain: one per rule that
     * targets it (`rule` is its id) and one for `duck()` calls (`rule` null).
     */
    ducks: readonly { rule: string | null; gain: number }[];
  }[];
  /** The master output's gain and inserts. */
  readonly master: {
    volume: number;
    gain: number;
    inserts: readonly AudioInsertDiagnostics[];
  };
  /** The most recent callback and context failures, up to 50. */
  readonly failures: readonly { operation: string; message: string }[];
}
