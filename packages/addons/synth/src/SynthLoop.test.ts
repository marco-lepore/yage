import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  AudioManager,
  AudioManagerKey,
  registerSound,
  unregisterSound,
} from "@yagejs/audio";
import {
  createMockEntity,
  createRandomService,
  ErrorBoundary,
  Logger,
  LogLevel,
} from "@yagejs/core";
import { defineLoop, SynthLoop, type SynthLoopTick } from "./SynthLoop.js";
import { LoopSound } from "./LoopSound.js";
import { FakeAudioContext, fakeBuffer } from "./test-audio.js";

let context: FakeAudioContext;
let audio: AudioManager;

beforeEach(() => {
  registerSound("bed", fakeBuffer(4));
  registerSound("hum", fakeBuffer(2));
  registerSound("bubble", fakeBuffer(0.2));
  context = new FakeAudioContext();
  audio = new AudioManager(context.asContext(), {}, createRandomService(5));
});
afterEach(() => {
  audio.dispose();
  for (const alias of ["bed", "hum", "bubble"]) unregisterSound(alias);
});

const drill = defineLoop({
  gain: [0.5, 2],
  filters: [
    { id: "tone", kind: "lowpass", frequency: [200, 3200], q: [0.7, 4] },
  ],
  voices: [
    { sound: "bed", volume: [0.2, 1], randomStart: 3 },
    { sound: "hum", speed: [1, 4], pan: 0.5 },
  ],
  smoothing: 0.1,
});

/** End every source the context has created, as the browser does once each stops. */
const endSources = (): void => {
  for (const source of context.sources) source.end();
};

describe("loop value mapping", () => {
  it("sets the channel gain, the filter and the voice speeds from the value", () => {
    const loop = new SynthLoop(audio, drill, { value: 0 });
    const channel = audio
      .getDiagnostics()
      .channels.find((c) => c.name === loop.channel)!;
    expect(channel.gain).toBe(0.5);
    expect(context.filters[0]!.frequency.value).toBe(200);
    expect(loop.voices.map((v) => [v.volume, v.speed])).toEqual([
      [0.2, 1],
      [1, 1],
    ]);
    loop.set(1);
    context.currentTime = 0.1;
    expect(audio.getChannelGain(loop.channel)).toBeCloseTo(2, 9);
    expect(context.filters[0]!.frequency.events.at(-1)).toMatchObject({
      value: 3200,
      time: 0.1,
    });
    expect(loop.voices[0]!.volume).toBeCloseTo(1, 9);
    expect(loop.voices[1]!.speed).toBeCloseTo(4, 9);
    expect(loop.value).toBe(1);
  });

  it("starts noise beds at a random point drawn from the audio manager's random", () => {
    const offsets = (seed: number): number[] => {
      const fake = new FakeAudioContext();
      const manager = new AudioManager(
        fake.asContext(),
        {},
        createRandomService(seed),
      );
      new SynthLoop(manager, drill);
      new SynthLoop(manager, drill);
      const result = fake.sources.map((s) => s.offset);
      manager.dispose();
      return result;
    };
    const first = offsets(9);
    expect(first).toEqual(offsets(9));
    expect(first[0]).toBeGreaterThan(0);
    expect(first[0]).toBeLessThan(3);
    expect(first[2]).not.toBe(first[0]);
    expect(first[1]).toBe(0); // no randomStart
  });
});

describe("loop lifecycle", () => {
  it("dispatches its tick hook through the error boundary", () => {
    const boundary = new ErrorBoundary(new Logger({ level: LogLevel.None }));
    const ticks: SynthLoopTick[] = [];
    const loop = new SynthLoop(
      audio,
      defineLoop({
        voices: [{ sound: "bed" }],
        tick: (tick) => {
          ticks.push(tick);
          if (tick.now > 1) throw new Error("bubble failed");
          tick.audio.play("bubble", { channel: tick.loop.channel });
        },
      }),
      { errorBoundary: boundary },
    );
    audio.updateSchedule(0.5);
    expect(ticks).toEqual([{ loop, audio, now: 0.5 }]);
    expect(audio.getDiagnostics().channels.at(-1)!.voices).toBe(2);
    expect(() => audio.updateSchedule(2)).toThrow("bubble failed");
    expect(boundary.getCallbackErrors().at(-1)).toMatchObject({
      kind: "Synth loop tick",
      error: "bubble failed",
    });
    // Nothing is disabled: the next tick calls the hook again.
    expect(() => audio.updateSchedule(3)).toThrow("bubble failed");
    expect(ticks).toHaveLength(3);
  });

  it("removes its channel after the fade-out, leaving no connected nodes", () => {
    const before = audio.getChannelNames();
    const loop = new SynthLoop(audio, drill);
    const filter = context.filters[0]!;
    context.currentTime = 1;
    loop.stop(0.2);
    expect(context.sources.map((s) => s.stopTime)).toEqual([1.2, 1.2]);
    audio.updateSchedule(1.1);
    expect(audio.getChannelNames()).toContain(loop.channel);
    context.currentTime = 1.2;
    endSources();
    audio.updateSchedule(1.2);
    expect(audio.getChannelNames()).toEqual(before);
    expect(filter.disconnected).toBe(true);
    expect(loop.voices.every((v) => !v.playing)).toBe(true);
    expect(audio.getDiagnostics().schedulerCount).toBe(0);
    // A stopped loop ignores new values.
    loop.set(1);
    expect(loop.value).toBe(0);
  });

  it("removes its channel at once with a fade of 0", () => {
    const loop = new SynthLoop(audio, drill);
    loop.stop(0);
    expect(audio.getChannelNames()).not.toContain(loop.channel);
    expect(context.filters[0]!.disconnected).toBe(true);
    expect(audio.getDiagnostics().schedulerCount).toBe(0);
  });

  it("pauses with its parent channel: voices, fade and tick hook", () => {
    let ticks = 0;
    const loop = new SynthLoop(
      audio,
      defineLoop({
        voices: [{ sound: "bed" }],
        tick: () => {
          ticks++;
        },
      }),
    );
    audio.pauseChannel("sfx");
    expect(loop.voices[0]!.paused).toBe(true);
    audio.updateSchedule(0.5);
    expect(ticks).toBe(0);
    context.currentTime = 1;
    loop.stop(0.2);
    context.currentTime = 10;
    audio.updateSchedule(10);
    // The fade waits for the resume.
    expect(audio.getChannelNames()).toContain(loop.channel);
    audio.resumeChannel("sfx");
    expect(context.sources.at(-1)!.stopTime).toBeCloseTo(10.2, 9);
    context.currentTime = 10.2;
    endSources();
    audio.updateSchedule(10.2);
    expect(audio.getChannelNames()).not.toContain(loop.channel);
  });

  it("checks the definition, the value and the sounds before creating anything", () => {
    expect(() => defineLoop({ voices: [] })).toThrow(
      "defineLoop: voices must not be empty.",
    );
    expect(() =>
      defineLoop({
        voices: [{ sound: "bed" }],
        filters: [{ id: "a", kind: "lowpass", frequency: [0, 100] }],
      }),
    ).toThrow("defineLoop: filters[0].frequency must be finite and > 0");
    expect(() =>
      defineLoop({ voices: [{ sound: "bed", volume: [0, Number.NaN] }] }),
    ).toThrow("voices[0].volume must be finite");
    const channels = audio.getChannelNames();
    expect(() => new SynthLoop(audio, drill, { value: 2 })).toThrow(
      "SynthLoop: value must be a finite number from 0 to 1, got 2.",
    );
    expect(
      () => new SynthLoop(audio, defineLoop({ voices: [{ sound: "nope" }] })),
    ).toThrow('SynthLoop: no sound registered as "nope".');
    expect(
      () =>
        new SynthLoop(
          audio,
          defineLoop({ channel: "ambience", voices: [{ sound: "bed" }] }),
        ),
    ).toThrow('SynthLoop: unknown parent channel "ambience".');
    expect(audio.getChannelNames()).toEqual(channels);
    expect(context.sources).toHaveLength(0);
    const loop = new SynthLoop(audio, drill);
    expect(() => loop.set(Number.NaN)).toThrow("value must be a finite number");
  });
});

describe("LoopSound", () => {
  it("owns one loop for its entity and stops it on destroy", () => {
    const { entity, context: engine } = createMockEntity();
    engine.register(AudioManagerKey, audio);
    const sound = entity.add(new LoopSound(drill, { value: 0.5 }));
    const loop = sound.loop!;
    expect(loop.value).toBe(0.5);
    sound.set(1);
    expect(loop.value).toBe(1);
    entity.destroy();
    expect(loop.stopped).toBe(true);
    expect(sound.loop).toBeUndefined();
    context.currentTime = 0.1;
    endSources();
    audio.updateSchedule(0.1);
    expect(audio.getChannelNames()).not.toContain(loop.channel);
  });

  it("fades out when disabled and starts again from its value", () => {
    const { entity, context: engine } = createMockEntity();
    engine.register(AudioManagerKey, audio);
    const sound = entity.add(new LoopSound(drill));
    const first = sound.loop!;
    sound.enabled = false;
    expect(first.stopped).toBe(true);
    sound.set(0.8);
    sound.enabled = true;
    expect(sound.loop).not.toBe(first);
    expect(sound.loop!.value).toBe(0.8);
  });
});
