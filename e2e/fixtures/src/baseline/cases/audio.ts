import { Entity, Transform, Vec2, createRandomService } from "@yagejs/core";
import type { AssetHandle, EngineContext } from "@yagejs/core";
import {
  AudioManagerKey,
  measureAudio,
  registerSound,
  renderAudio,
  sound,
} from "@yagejs/audio";
import type {
  AudioConfig,
  AudioManager,
  OfflineAudioOptions,
} from "@yagejs/audio";
import { SynthPlugin, impulseBuffer } from "@yagejs-addons/synth";
import { renderReverbImpulse } from "@yagejs-addons/synth/render";
import type { BaselineScene } from "../cases.js";
import { CaseProbe } from "../probe.js";
import type { CaseReading } from "../probe.js";

const Coin = sound("assets/coin.wav");

/** The assets this case needs loaded before it mounts. */
export const assets: readonly AssetHandle<unknown>[] = [Coin];

/** Measurements of one offline render of the mix. */
export interface MixMeasurement {
  /** Largest absolute sample after `from` seconds. */
  peak: number;
  rms: number;
  /** RMS of the sample-to-sample difference: rises with high-band energy. */
  edgeRms: number;
}

/** What the audio case reports. */
export interface AudioReading extends CaseReading {
  unlocked: boolean;
  played: boolean;
  refusal: string | null;
  /** Offline renders of mix features, by name; null until they finish. */
  mix: Record<string, MixMeasurement> | null;
  mixFailure: string | null;
}

const RATE = 44100;

/** Deterministic noise and a sine, registered as runtime sounds. */
function registerTestSignals(): void {
  const length = RATE;
  const noise = new AudioBuffer({ length, sampleRate: RATE });
  const data = noise.getChannelData(0);
  let seed = 12345;
  for (let i = 0; i < length; i++) {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    data[i] = (seed / 0xffffffff) * 1.6 - 0.8;
  }
  registerSound("baseline/noise", noise);
  const sine = new AudioBuffer({ length, sampleRate: RATE });
  const tone = sine.getChannelData(0);
  for (let i = 0; i < length; i++)
    tone[i] = 0.9 * Math.sin((2 * Math.PI * 220 * i) / RATE);
  registerSound("baseline/sine", sine);
  // A half-second impulse response: noise under an exponential decay.
  const impulse = new AudioBuffer({ length: RATE / 2, sampleRate: RATE });
  const response = impulse.getChannelData(0);
  for (let i = 0; i < response.length; i++)
    response[i] = (data[i]! / 0.8) * Math.exp((-6 * i) / response.length);
  registerSound("baseline/room", impulse);
  // A generated stereo room at the render's sample rate.
  registerSound(
    "baseline/synth-room",
    impulseBuffer(renderReverbImpulse({ seconds: 0.5 }, RATE, 7)),
  );
}

/** Render `plan` offline and measure it from `from` seconds on. */
async function measureMix(
  mix: AudioConfig,
  plan: (audio: AudioManager) => void,
  duration = 0.5,
  from = 0.05,
  until = duration,
  extra: Partial<OfflineAudioOptions> = {},
): Promise<MixMeasurement> {
  const buffer = await renderAudio(
    { ...extra, duration, sampleRate: RATE, channels: 1, mix },
    plan,
  );
  const samples = buffer
    .getChannelData(0)
    .subarray(Math.round(from * RATE), Math.round(until * RATE));
  const edges = new Float32Array(samples.length - 1);
  for (let i = 1; i < samples.length; i++)
    edges[i - 1] = samples[i]! - samples[i - 1]!;
  const level = measureAudio([samples], RATE);
  return {
    peak: level.samplePeak,
    rms: level.rms,
    edgeRms: measureAudio([edges], RATE).rms,
  };
}

/** The renders the mix features are checked against. */
async function measureMixFeatures(): Promise<Record<string, MixMeasurement>> {
  registerTestSignals();
  const noise = (audio: AudioManager): void => {
    audio.play("baseline/noise", { channel: "music", volume: 0.5 });
  };
  // Two loud sines through a +12 dB gain: far over full scale without a limiter.
  const loud = (audio: AudioManager): void => {
    audio.play("baseline/sine", { channel: "sfx" });
    audio.play("baseline/sine", { channel: "sfx" });
  };
  const loudMix: AudioConfig = { channels: { sfx: { gain: 4 } } };
  // A 50 ms burst, measured from 150 ms on: silence unless a reverb rings.
  const burst = (audio: AudioManager): void => {
    audio.play("baseline/noise", { channel: "sfx", stopAt: 0.05 });
  };
  // Music under a muted voice line from 0.2 s to 0.5 s: the line still
  // triggers the duck, so only the music is measured.
  const duckMix: AudioConfig = {
    channels: { voice: {} },
    ducks: [
      {
        id: "voice-over",
        source: "voice",
        target: "music",
        amountDb: -12,
        attack: 0.02,
        hold: 0.1,
        release: 0.05,
      },
    ],
  };
  const ducked = (audio: AudioManager): void => {
    audio.play("baseline/sine", { channel: "music", loop: true });
    audio.muteChannel("voice");
    audio.play("baseline/noise", { channel: "voice", at: 0.2, stopAt: 0.5 });
  };
  // Eight picks of a seeded random service, one every 50 ms.
  const picks = (audio: AudioManager): void => {
    for (let i = 0; i < 8; i++)
      audio.playRandom(["baseline/noise", "baseline/sine"], {
        at: i * 0.05,
        stopAt: i * 0.05 + 0.05,
      });
  };
  const seeded = (seed: number): Partial<OfflineAudioOptions> => ({
    random: createRandomService(seed),
  });
  // A loop stopped "now" at a 0.2 s checkpoint is silent after it.
  let loop: ReturnType<AudioManager["play"]> | undefined;
  const looped = (audio: AudioManager): void => {
    loop = audio.play("baseline/sine", { loop: true });
  };
  const stopAtCheckpoint: Partial<OfflineAudioOptions> = {
    checkpoints: [0.2],
    onCheckpoint: () => loop!.stop(),
  };
  const room = (send: number, impulse = "baseline/room"): AudioConfig => ({
    channels: {
      sfx: { sends: { reverb: send } },
      reverb: {
        inserts: [{ id: "room", type: "convolver", impulse }],
      },
    },
  });
  return {
    dry: await measureMix({}, noise),
    lowpass: await measureMix(
      {
        channels: {
          music: {
            inserts: [
              { id: "lp", type: "filter", kind: "lowpass", frequency: 500 },
            ],
          },
        },
      },
      noise,
    ),
    unlimited: await measureMix(loudMix, loud),
    limited: await measureMix(
      {
        ...loudMix,
        master: {
          inserts: [
            {
              id: "limiter",
              type: "compressor",
              threshold: -3,
              ratio: 20,
              knee: 0,
              attack: 0.001,
              release: 0.1,
            },
          ],
        },
      },
      loud,
    ),
    duckBefore: await measureMix(duckMix, ducked, 1, 0.05, 0.15),
    duckDuring: await measureMix(duckMix, ducked, 1, 0.3, 0.5),
    duckHold: await measureMix(duckMix, ducked, 1, 0.52, 0.59),
    duckAfter: await measureMix(duckMix, ducked, 1, 0.8, 0.95),
    seededA: await measureMix({}, picks, 0.4, 0, 0.4, seeded(7)),
    seededB: await measureMix({}, picks, 0.4, 0, 0.4, seeded(7)),
    beforeCheckpoint: await measureMix(
      {},
      looped,
      0.5,
      0.05,
      0.19,
      stopAtCheckpoint,
    ),
    afterCheckpoint: await measureMix(
      {},
      looped,
      0.5,
      0.21,
      0.5,
      stopAtCheckpoint,
    ),
    burstDry: await measureMix(room(0), burst, 0.4, 0.15),
    burstSent: await measureMix(room(1), burst, 0.4, 0.15),
    burstSynthRoom: await measureMix(
      room(1, "baseline/synth-room"),
      burst,
      0.4,
      0.15,
    ),
  };
}

/**
 * The documented reverb path: a `SynthPlugin` impulse entry rendered at the
 * audio context's rate, loaded into a convolver insert with `setInsert`, and
 * a burst sent to it. The fixture's engine is already running, so the
 * plugin installs into its context directly.
 */
async function measurePluginRoom(
  context: EngineContext,
  audio: AudioManager,
): Promise<MixMeasurement> {
  const synth = new SynthPlugin({
    sounds: {
      "baseline/plugin-room": { impulse: { seconds: 0.5 }, seed: 7 },
    },
  });
  await synth.install(context);
  const rate = audio.sampleRate;
  const buffer = await renderAudio(
    {
      duration: 0.4,
      sampleRate: rate,
      channels: 1,
      mix: {
        channels: {
          sfx: { sends: { reverb: 1 } },
          reverb: { inserts: [{ id: "room", type: "convolver" }] },
        },
      },
    },
    (offline) => {
      offline.setInsert("reverb", "room", {
        impulse: "baseline/plugin-room",
      });
      offline.play("baseline/noise", { channel: "sfx", stopAt: 0.05 });
    },
  );
  synth.onDestroy();
  const samples = buffer.getChannelData(0).subarray(Math.round(0.15 * rate));
  const level = measureAudio([samples], rate);
  return { peak: level.samplePeak, rms: level.rms, edgeRms: 0 };
}

/**
 * Plays one sound at boot and reports whether the host let it through. A host
 * that holds audio until a gesture reads `unlocked` false, which is an
 * observation about the host rather than a failure.
 */
export class AudioProbe extends CaseProbe {
  private readonly audio = this.service(AudioManagerKey);
  private played = false;
  private refusal: string | null = null;
  private mix: Record<string, MixMeasurement> | null = null;
  private mixFailure: string | null = null;
  private done = false;
  private mixDone = false;

  onAdd(): void {
    try {
      this.audio.play(Coin, { channel: "sfx" });
      this.played = true;
    } catch (error) {
      this.refusal = (error as Error).message;
    }
    this.done = true;
    // The offline renders take a few seconds on a slow machine, so only a
    // page that reads them asks for them (the `audioMix` launch flag).
    if (!(this.scene as BaselineScene).measurements.audioMix) {
      this.mixDone = true;
      return;
    }
    measureMixFeatures()
      .then(async (mix) => ({
        ...mix,
        pluginRoom: await measurePluginRoom(this.scene.context, this.audio),
      }))
      .then(
        (mix) => {
          this.mix = mix;
          this.mixDone = true;
        },
        (error: unknown) => {
          this.mixFailure = (error as Error).message;
          this.mixDone = true;
        },
      );
  }

  get settled(): boolean {
    return this.done && this.mixDone;
  }

  reading(): AudioReading {
    return {
      unlocked: this.audio.isUnlocked(),
      played: this.played,
      refusal: this.refusal,
      mix: this.mix,
      mixFailure: this.mixFailure,
    };
  }
}

/** One sound effect, played once at boot. */
export class AudioCase extends Entity {
  setup(): void {
    this.add(new Transform({ position: new Vec2(600, 40) }));
    this.add(new AudioProbe());
  }
}
