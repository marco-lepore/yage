import type { SynthSample } from "./core/instruments.js";
import type { SynthImpulse } from "./core/reverb.js";

/** Wrap a rendered sample in a mono `AudioBuffer`. */
export function sampleBuffer(sample: SynthSample): AudioBuffer {
  const buffer = new AudioBuffer({
    numberOfChannels: 1,
    length: sample.samples.length,
    sampleRate: sample.sampleRate,
  });
  buffer.getChannelData(0).set(sample.samples);
  return buffer;
}

/**
 * Wrap a rendered impulse in a stereo `AudioBuffer`, ready for
 * `registerSound` and a `convolver` insert.
 */
export function impulseBuffer(impulse: SynthImpulse): AudioBuffer {
  const [left, right] = impulse.channels;
  const buffer = new AudioBuffer({
    numberOfChannels: 2,
    length: left.length,
    sampleRate: impulse.sampleRate,
  });
  buffer.getChannelData(0).set(left);
  buffer.getChannelData(1).set(right);
  return buffer;
}
