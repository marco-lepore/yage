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
   * `onCheckpoint`. A render pauses only on 128-sample block boundaries, so
   * each checkpoint lands on the first boundary at or after its time. That
   * boundary must come before the end of the render, and no two checkpoints
   * may land on the same one.
   */
  checkpoints?: readonly number[];
  /**
   * Called at each checkpoint with the manager and the checkpoint's time as
   * listed. `audio.currentTime` is the block boundary the checkpoint landed
   * on, so `stop()`, `release()` and other "now" calls act there. A throw
   * rejects the render.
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
  const length = Math.ceil(options.duration * sampleRate);
  const checkpoints = options.checkpoints ?? [];
  const frames = checkpointFrames(checkpoints, length, sampleRate);
  const onCheckpoint = options.onCheckpoint;
  if (checkpoints.length && !onCheckpoint)
    throw new Error("renderAudio: checkpoints require onCheckpoint.");
  const context = new OfflineAudioContext(channels, length, sampleRate);
  const audio = new AudioManager(context, options.mix, options.random);
  // No interval, unlock or browser listeners are installed in an offline render.
  plan(audio);
  const buffer = await new Promise<AudioBuffer>((resolve, reject) => {
    checkpoints.forEach((time, i) => {
      if (!onCheckpoint) return;
      // Half a sample before the boundary, so floating-point error in the
      // browser's own rounding up cannot carry it to the next block.
      context
        .suspend(Math.max(0, (frames[i] ?? 0) - 0.5) / sampleRate)
        .then(() => {
          onCheckpoint(audio, time);
          return context.resume();
        })
        // A failed checkpoint leaves the render suspended; it never settles.
        .catch(reject);
    });
    context.startRendering().then(resolve, reject);
  });
  audio.dispose();
  return buffer;
}

/**
 * The frame each checkpoint runs at: the first 128-frame block boundary at or
 * after its time, where an offline render can pause. Throws an authored error
 * for a time that is not finite or negative, boundaries out of order or
 * repeated, and a boundary at or past the end of the render.
 */
function checkpointFrames(
  checkpoints: readonly number[],
  length: number,
  sampleRate: number,
): number[] {
  const frames: number[] = [];
  let previous: number | undefined;
  for (const time of checkpoints) {
    if (!Number.isFinite(time) || time < 0)
      throw new Error(
        `renderAudio: checkpoints must be finite and >= 0, got ${time}.`,
      );
    const frame = Math.ceil((time * sampleRate) / 128) * 128;
    if (frame >= length)
      throw new Error(
        `renderAudio: checkpoint ${time} rounds up to sample ${frame}, at or past the end of the render (${length} samples).`,
      );
    const last = frames.at(-1);
    if (last !== undefined && frame <= last)
      throw new Error(
        `renderAudio: checkpoints must round up to increasing 128-sample block boundaries, got ${time} after ${previous}.`,
      );
    frames.push(frame);
    previous = time;
  }
  return frames;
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
