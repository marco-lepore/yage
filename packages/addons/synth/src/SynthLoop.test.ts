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
import { FakeAudioContext, fakeBuffer } from "@yagejs/audio/testing";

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

  it("pauses its voices and tick hook with its parent channel", () => {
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
    audio.resumeChannel("sfx");
    audio.updateSchedule(0.6);
    expect(ticks).toBe(1);
  });

  it("removes itself at once when stopped while its channel is paused", () => {
    const before = audio.getChannelNames();
    const loop = new SynthLoop(audio, drill);
    audio.pauseChannel("sfx");
    context.currentTime = 1;
    loop.stop(0.2);
    expect(audio.getChannelNames()).toEqual(before);
    expect(context.filters[0]!.disconnected).toBe(true);
    expect(loop.voices.every((v) => !v.playing)).toBe(true);
    expect(audio.getDiagnostics().schedulerCount).toBe(0);
    const sources = context.sources.length;
    context.currentTime = 5;
    audio.resumeChannel("sfx");
    expect(context.sources).toHaveLength(sources);
    expect(audio.getDiagnostics().activeVoices).toBe(0);
  });

  it("stops and removes itself once every voice ended from outside", () => {
    const before = audio.getChannelNames();
    const loop = new SynthLoop(audio, drill);
    audio.stopAll();
    audio.updateSchedule(0.1);
    expect(loop.stopped).toBe(true);
    expect(audio.getChannelNames()).toEqual(before);
    expect(audio.getDiagnostics().schedulerCount).toBe(0);
    loop.set(1);
    expect(loop.value).toBe(0);
  });

  it("notices ended voices on set before the next tick", () => {
    const before = audio.getChannelNames();
    const loop = new SynthLoop(audio, drill);
    audio.stopAll();
    loop.set(1);
    expect(loop.stopped).toBe(true);
    expect(loop.value).toBe(0);
    expect(audio.getChannelNames()).toEqual(before);
  });

  it("does not recreate its channel when set after the parent channel is gone", () => {
    audio.createChannel("world");
    const loop = new SynthLoop(
      audio,
      defineLoop({ channel: "world", voices: [{ sound: "bed" }] }),
    );
    audio.removeChannel("world");
    loop.set(0.5);
    expect(audio.getChannelNames()).not.toContain(loop.channel);
    expect(loop.stopped).toBe(true);
    expect(audio.getDiagnostics().schedulerCount).toBe(0);
  });

  it("changes nothing when set to its current value without a duration", () => {
    const loop = new SynthLoop(audio, drill, { value: 0.5 });
    const events = context.filters[0]!.frequency.events.length;
    loop.set(0.5);
    expect(context.filters[0]!.frequency.events).toHaveLength(events);
    loop.set(0.5, 0.2);
    expect(context.filters[0]!.frequency.events.length).toBeGreaterThan(events);
  });

  it("checks randomStart against the sound's length and filters against the sample rate", () => {
    const channels = audio.getChannelNames();
    expect(
      () =>
        new SynthLoop(
          audio,
          defineLoop({ voices: [{ sound: "hum", randomStart: 2 }] }),
        ),
    ).toThrow(
      'SynthLoop: voices[0].randomStart must be shorter than "hum" (2 s), got 2.',
    );
    expect(
      () =>
        new SynthLoop(
          audio,
          defineLoop({
            voices: [{ sound: "bed" }],
            filters: [{ id: "air", kind: "highpass", frequency: [100, 23000] }],
          }),
        ),
    ).toThrow(
      "SynthLoop: filters[0].frequency must be <= 22050 Hz, half the audio sample rate, got 23000.",
    );
    expect(audio.getChannelNames()).toEqual(channels);
    expect(context.sources).toHaveLength(0);
    expect(context.filters).toHaveLength(0);
  });

  it("rejects a speed that is zero at Web Audio precision", () => {
    expect(() =>
      defineLoop({
        voices: [{ sound: "bed" }, { sound: "bed", speed: 1e-50 }],
      }),
    ).toThrow(
      "defineLoop: voices[1].speed must be above 0 at Web Audio precision",
    );
  });

  it("leaves no channel and no voice behind after a rejected start", () => {
    const channels = audio.getChannelNames();
    const rejected = [
      () => new SynthLoop(audio, drill, { value: 2 }),
      () => new SynthLoop(audio, defineLoop({ voices: [{ sound: "nope" }] })),
      () =>
        new SynthLoop(
          audio,
          defineLoop({
            voices: [{ sound: "bed" }, { sound: "hum", randomStart: 5 }],
          }),
        ),
      () =>
        new SynthLoop(
          audio,
          defineLoop({
            voices: [{ sound: "bed" }],
            filters: [{ id: "f", kind: "lowpass", frequency: [100, 23000] }],
          }),
        ),
    ];
    for (const start of rejected) {
      expect(start).toThrow();
      expect(audio.getChannelNames()).toEqual(channels);
      expect(audio.getDiagnostics().activeVoices).toBe(0);
    }
  });

  it("can reach the top of a filter range at half the sample rate", () => {
    const loop = new SynthLoop(
      audio,
      defineLoop({
        voices: [{ sound: "bed" }],
        filters: [{ id: "air", kind: "lowpass", frequency: [43, 22050] }],
      }),
    );
    expect(() => loop.set(1)).not.toThrow();
  });

  it("accepts every range at its extremes in both directions", () => {
    const extremes = {
      gain: [0, 16],
      frequency: [1e-320, 22050],
      q: [0.0001, 1000],
      gainDb: [-40, 40],
      volume: [0, 1],
      speed: [1e-45, 16],
    } as const;
    for (const [field, [low, high]] of Object.entries(extremes))
      for (const range of [
        [low, high],
        [high, low],
      ] as const) {
        const filter = { id: "f", kind: "peaking" as const, frequency: 1000 };
        const voice = { sound: "bed" };
        const definition = defineLoop({
          ...(field === "gain" ? { gain: range } : {}),
          filters: [
            field === "frequency" || field === "q" || field === "gainDb"
              ? { ...filter, [field]: range }
              : filter,
          ],
          voices: [
            field === "volume" || field === "speed"
              ? { ...voice, [field]: range }
              : voice,
          ],
        });
        const loop = new SynthLoop(audio, definition);
        expect(() => loop.set(1), `${field} ${String(range)}`).not.toThrow();
        expect(() => loop.set(0.5), `${field} ${String(range)}`).not.toThrow();
        loop.stop(0);
      }
  });

  it("updates a filter whose id is an object property name", () => {
    const loop = new SynthLoop(
      audio,
      defineLoop({
        voices: [{ sound: "bed" }],
        filters: [{ id: "__proto__", kind: "lowpass", frequency: [200, 3200] }],
      }),
    );
    expect(context.filters[0]!.frequency.value).toBe(200);
    loop.set(1);
    expect(context.filters[0]!.frequency.events.at(-1)).toMatchObject({
      value: 3200,
    });
    expect(loop.settingsAt(1).filters["__proto__"]).toEqual({
      frequency: 3200,
    });
  });

  it("lets a one-shot on the loop channel finish its fade before removing the channel", () => {
    const before = audio.getChannelNames();
    const loop = new SynthLoop(audio, drill);
    const shot = audio.play("bed", { channel: loop.channel });
    const shotSource = context.sources.at(-1)!;
    for (const voice of loop.voices) voice.paused = true;
    loop.stop(1);
    expect(loop.voices.every((v) => !v.playing)).toBe(true);
    context.currentTime = 0.5;
    audio.updateSchedule(0.5);
    // The one-shot is still fading out over the whole second.
    expect(audio.getChannelNames()).toContain(loop.channel);
    expect(shot.playing).toBe(true);
    expect(shotSource.stopTime).toBe(1);
    context.currentTime = 1;
    shotSource.end();
    audio.updateSchedule(1);
    expect(audio.getChannelNames()).toEqual(before);
    expect(audio.getDiagnostics().schedulerCount).toBe(0);
  });

  it("waits for a one-shot when its voices are stopped from outside", () => {
    const before = audio.getChannelNames();
    const loop = new SynthLoop(audio, drill);
    const shot = audio.play("bed", { channel: loop.channel });
    for (const voice of loop.voices) voice.stop();
    audio.updateSchedule(0.1);
    expect(loop.stopped).toBe(true);
    expect(audio.getChannelNames()).toContain(loop.channel);
    shot.stop();
    audio.updateSchedule(0.2);
    expect(audio.getChannelNames()).toEqual(before);
  });

  it("removes the channel at the end of the fade despite a self-paused one-shot", () => {
    const before = audio.getChannelNames();
    const loop = new SynthLoop(audio, drill);
    const shot = audio.play("bed", { channel: loop.channel });
    shot.paused = true;
    loop.stop(1);
    context.currentTime = 1;
    endSources();
    audio.updateSchedule(1);
    expect(audio.getChannelNames()).toEqual(before);
    expect(audio.getDiagnostics().schedulerCount).toBe(0);
  });

  it("removes the channel at the end of the fade despite a loop played after the stop", () => {
    const before = audio.getChannelNames();
    const loop = new SynthLoop(audio, drill);
    loop.stop(1);
    audio.play("bed", { channel: loop.channel, loop: true });
    context.currentTime = 0.5;
    audio.updateSchedule(0.5);
    expect(audio.getChannelNames()).toContain(loop.channel);
    context.currentTime = 1;
    for (const voice of loop.voices) voice.stop();
    audio.updateSchedule(1);
    expect(audio.getChannelNames()).toEqual(before);
    expect(audio.getDiagnostics().schedulerCount).toBe(0);
  });

  it("can still be stopped after its voices ended from outside", () => {
    const before = audio.getChannelNames();
    const loop = new SynthLoop(audio, drill);
    audio.play("bed", { channel: loop.channel, loop: true });
    for (const voice of loop.voices) voice.stop();
    audio.updateSchedule(0.1);
    expect(loop.stopped).toBe(true);
    expect(audio.getChannelNames()).toContain(loop.channel);
    loop.stop(0);
    expect(audio.getChannelNames()).toEqual(before);
    expect(audio.getDiagnostics().schedulerCount).toBe(0);
  });

  it("stops a voice paused on its own at once, so the loop still cleans up", () => {
    const before = audio.getChannelNames();
    const loop = new SynthLoop(audio, drill);
    loop.voices[0]!.paused = true;
    loop.stop(0.1);
    expect(loop.voices[0]!.playing).toBe(false);
    context.currentTime = 0.1;
    endSources();
    audio.updateSchedule(0.1);
    expect(audio.getChannelNames()).toEqual(before);
    expect(audio.getDiagnostics().schedulerCount).toBe(0);
  });

  it("ends on time when stop is called on every tick", () => {
    const before = audio.getChannelNames();
    const loop = new SynthLoop(audio, drill);
    const shot = audio.play("bed", { channel: loop.channel, loop: true });
    const shotSource = context.sources.at(-1)!;
    let removedAt: number | undefined;
    for (let frame = 0; frame <= 120; frame++) {
      const now = frame / 60;
      context.currentTime = now;
      loop.stop(1);
      // The browser ends each source once its booked stop has passed.
      for (const source of context.sources)
        if (source.stopTime !== undefined && source.stopTime <= now)
          source.end();
      audio.updateSchedule(now);
      if (
        removedAt === undefined &&
        !audio.getChannelNames().includes(loop.channel)
      )
        removedAt = now;
    }
    // The first stop books the end; later stops leave it where it is.
    expect(shotSource.stopTime).toBe(1);
    expect(removedAt).toBe(1);
    expect(shot.playing).toBe(false);
    expect(audio.getChannelNames()).toEqual(before);
    expect(audio.getDiagnostics().schedulerCount).toBe(0);
  });

  it("ends at the earlier time when a later stop has a shorter fade", () => {
    const before = audio.getChannelNames();
    const loop = new SynthLoop(audio, drill);
    loop.stop(1);
    loop.stop(0.2);
    expect(context.sources.map((s) => s.stopTime)).toEqual([0.2, 0.2]);
    // A longer fade after that changes nothing.
    loop.stop(1);
    expect(context.sources.map((s) => s.stopTime)).toEqual([0.2, 0.2]);
    context.currentTime = 0.1;
    audio.updateSchedule(0.1);
    expect(audio.getChannelNames()).toContain(loop.channel);
    context.currentTime = 0.2;
    endSources();
    audio.updateSchedule(0.2);
    expect(audio.getChannelNames()).toEqual(before);
    expect(audio.getDiagnostics().schedulerCount).toBe(0);
  });

  it("removes the channel at the end of the fade while a paused sound still counts", () => {
    const before = audio.getChannelNames();
    const loop = new SynthLoop(audio, drill);
    const shot = audio.play("bed", { channel: loop.channel });
    shot.paused = true;
    loop.stop(1);
    context.currentTime = 0.9;
    for (const voice of loop.voices) voice.stop();
    audio.updateSchedule(0.9);
    // The paused sound keeps its booked stop frozen and stays counted.
    expect(shot.playing).toBe(true);
    expect(audio.channelVoiceCount(loop.channel)).toBe(1);
    expect(audio.getChannelNames()).toContain(loop.channel);
    context.currentTime = 1;
    audio.updateSchedule(1);
    expect(shot.playing).toBe(false);
    expect(audio.getChannelNames()).toEqual(before);
    expect(audio.getDiagnostics().schedulerCount).toBe(0);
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

  it("checks a ramp duration before keeping a value", () => {
    const { entity, context: engine } = createMockEntity();
    engine.register(AudioManagerKey, audio);
    const sound = entity.add(new LoopSound(drill, { value: 0.2 }));
    expect(() => sound.set(0.9, Number.NaN)).toThrow(
      "LoopSound.set: duration must be finite and >= 0, got NaN.",
    );
    expect(sound.value).toBe(0.2);
    sound.enabled = false;
    expect(() => sound.set(0.9, -1)).toThrow("LoopSound.set: duration");
    expect(sound.value).toBe(0.2);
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
