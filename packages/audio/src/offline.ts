import type { RandomService } from "@yagejs/core";
import { AudioManager } from "./AudioManager.js";
import type { AudioConfig } from "./types.js";
import { assertPositive } from "./internal/validation.js";

/** Sample statistics of a rendered buffer. */
export interface AudioMeasurements {
  readonly duration: number;
  /** Largest absolute sample value. */
  readonly samplePeak: number;
  readonly rms: number;
  /** Samples with an absolute value of 1 or more. */
  readonly clippedSamples: number;
  readonly nonFiniteSamples: number;
}
/** Options for `renderAudio`. */
export interface OfflineAudioOptions {
  /** Seconds to render. */
  duration: number;
  /** Default 44100. */
  sampleRate?: number;
  /** Output channels, 1–32. Default 2. */
  channels?: number;
  /** Master and channel levels; use the live configuration to match the game. */
  mix?: AudioConfig;
  /**
   * The random service `playRandom` picks with. Pass a seeded one, such as
   * `createRandomService(seed)`, to render the same picks every time.
   * Default: the engine's global random service.
   */
  random?: RandomService;
  /**
   * Audio times, in increasing order, at which the render pauses and calls
   * `onCheckpoint`. Each must be from 0 to below `duration`, and no two may
   * fall in the same 128-sample render block.
   */
  checkpoints?: readonly number[];
  /**
   * Called at each checkpoint with the manager, whose `currentTime` is the
   * checkpoint's time, so `stop()`, `release()` and other "now" calls act
   * there. A throw rejects the render.
   */
  onCheckpoint?: (audio: AudioManager, time: number) => void;
}
/**
 * Render the same voice/channel graph as live audio. The plan runs at audio
 * time 0 and books every operation before rendering; a "now" call such as
 * `stop()` acts at time 0. Use `checkpoints` to act at later times.
 */
export async function renderAudio(
  options: OfflineAudioOptions,
  plan: (audio: AudioManager) => void,
): Promise<AudioBuffer> {
  assertPositive("renderAudio.duration", options.duration);
  const sampleRate = options.sampleRate ?? 44100;
  assertPositive("renderAudio.sampleRate", sampleRate);
  const channels = options.channels ?? 2;
  if (!Number.isInteger(channels) || channels < 1 || channels > 32)
    throw new Error(
      `renderAudio: channels must be an integer from 1 to 32, got ${channels}.`,
    );
  const checkpoints = options.checkpoints ?? [];
  validateCheckpoints(checkpoints, options.duration, sampleRate);
  if (checkpoints.length && !options.onCheckpoint)
    throw new Error("renderAudio: checkpoints require onCheckpoint.");
  const context = new OfflineAudioContext(
    channels,
    Math.ceil(options.duration * sampleRate),
    sampleRate,
  );
  const audio = new AudioManager(context, options.mix, options.random);
  // No interval, unlock or browser listeners are installed in an offline render.
  plan(audio);
  const buffer = await new Promise<AudioBuffer>((resolve, reject) => {
    for (const time of checkpoints)
      context
        .suspend(time)
        .then(() => {
          audio._runCallback(
            () => options.onCheckpoint!(audio, time),
            "Audio checkpoint callback",
          );
          return context.resume();
        })
        // A failed checkpoint leaves the render suspended; it never settles.
        .catch(reject);
    context.startRendering().then(resolve, reject);
  }).finally(() => audio.dispose());
  return buffer;
}

function validateCheckpoints(
  checkpoints: readonly number[],
  duration: number,
  sampleRate: number,
): void {
  let previousBlock = -1;
  let previous = 0;
  for (const time of checkpoints) {
    if (!Number.isFinite(time) || time < 0 || time >= duration)
      throw new Error(
        `renderAudio: checkpoints must be finite, >= 0 and below duration ${duration}, got ${time}.`,
      );
    const block = Math.floor((time * sampleRate) / 128);
    if (block <= previousBlock)
      throw new Error(
        `renderAudio: checkpoints must increase by at least one 128-sample block, got ${time} after ${previous}.`,
      );
    previousBlock = block;
    previous = time;
  }
}
/** Sample statistics, not a perceptual-quality or true-peak measurement. */
export function measureAudio(
  channels: readonly Float32Array[],
  sampleRate: number,
): AudioMeasurements {
  assertPositive("measureAudio.sampleRate", sampleRate);
  let peak = 0;
  let square = 0;
  let count = 0;
  let clipped = 0;
  let nonFinite = 0;
  for (const channel of channels)
    for (const value of channel) {
      count++;
      if (!Number.isFinite(value)) {
        nonFinite++;
        continue;
      }
      peak = Math.max(peak, Math.abs(value));
      square += value * value;
      if (Math.abs(value) >= 1) clipped++;
    }
  return {
    duration: (channels[0]?.length ?? 0) / sampleRate,
    samplePeak: peak,
    rms: count ? Math.sqrt(square / count) : 0,
    clippedSamples: clipped,
    nonFiniteSamples: nonFinite,
  };
}
