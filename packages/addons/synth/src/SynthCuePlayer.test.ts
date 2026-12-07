import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { AudioManager, registerSound, unregisterSound } from "@yagejs/audio";
import {
  createRandomService,
  ErrorBoundary,
  Logger,
  LogLevel,
} from "@yagejs/core";
import { SynthCuePlayer, type SynthCue } from "./SynthCuePlayer.js";
import { FakeAudioContext, fakeBuffer } from "@yagejs/audio/testing";

const ALIASES = ["hit", "coin", "step.1", "step.2", "step.3", "chime", "tick"];
let context: FakeAudioContext;
let audio: AudioManager;

beforeEach(() => {
  for (const alias of ALIASES)
    registerSound(alias, fakeBuffer(alias === "tick" ? 0.01 : 1));
  context = new FakeAudioContext();
  audio = new AudioManager(context.asContext(), {}, createRandomService(1));
});
afterEach(() => {
  audio.dispose();
  for (const alias of ALIASES) unregisterSound(alias);
});

const player = (
  cues: Record<string, SynthCue>,
  options: { keyShift?: () => number; errorBoundary?: ErrorBoundary } = {},
): SynthCuePlayer => new SynthCuePlayer(audio, { cues, ...options });

describe("SynthCuePlayer", () => {
  it("plays the cue's sound on its channel with its level", () => {
    audio.createChannel("ui");
    const cues = player({ hit: { gain: 0.5, channel: "ui" } });
    const handle = cues.play("hit", { gain: 0.5, pan: -0.25 })!;
    expect(handle.alias).toBe("hit");
    expect(handle.channel).toBe("ui");
    expect(handle.volume).toBe(0.25);
    expect(handle.pan).toBe(-0.25);
    expect(handle.speed).toBe(1);
  });

  it("plays a recorded or synthesized alias named by the cue or a function", () => {
    const cues = player({
      bonk: { sound: "coin" },
      surface: {
        sound: ({ family }) => (family === "metal" ? "chime" : "hit"),
      },
    });
    expect(cues.play("bonk")!.alias).toBe("coin");
    expect(cues.play("surface", { family: "metal" })!.alias).toBe("chime");
    expect(cues.play("surface")!.alias).toBe("hit");
  });

  it("pitches by ladder step and transposes musical cues by keyShift", () => {
    let key = 3;
    const cues = player(
      {
        coin: { ladder: { semitones: [0, 12] }, voices: 8 },
        chime: { musical: true, voices: 8 },
      },
      { keyShift: () => key },
    );
    expect(cues.play("coin", { step: 1 })!.speed).toBeCloseTo(2, 9);
    expect(cues.play("chime")!.speed).toBeCloseTo(2 ** (3 / 12), 9);
    key = -12;
    expect(cues.play("chime")!.speed).toBeCloseTo(0.5, 9);
    // keyShift only moves musical cues.
    expect(cues.play("coin", { step: 0 })!.speed).toBe(1);
  });

  it("reproduces its random picks from the engine's random source", () => {
    const run = (seed: number) => {
      const manager = new AudioManager(
        new FakeAudioContext().asContext(),
        {},
        createRandomService(seed),
      );
      const cues = new SynthCuePlayer(manager, {
        cues: {
          step: { variants: 3, pitchJitter: 2, gainJitter: 0.5, gain: 0.5 },
        },
      });
      const plays = Array.from({ length: 12 }, () => {
        const handle = cues.play("step")!;
        return [handle.alias, handle.speed, handle.volume];
      });
      manager.dispose();
      return plays;
    };
    expect(run(42)).toEqual(run(42));
    expect(run(42)).not.toEqual(run(43));
    const aliases = run(42).map(([alias]) => alias);
    expect(new Set(aliases)).toEqual(new Set(["step.1", "step.2", "step.3"]));
    // Never the same take twice in a row.
    for (let i = 1; i < aliases.length; i++)
      expect(aliases[i]).not.toBe(aliases[i - 1]);
  });

  it("stops the oldest voice when a play goes over the voice limit", () => {
    const cues = player({ hit: { voices: 2 } });
    const first = cues.play("hit")!;
    context.currentTime = 0.1;
    const second = cues.play("hit")!;
    context.currentTime = 0.2;
    const third = cues.play("hit")!;
    expect(cues.getVoices("hit")).toEqual([second, third]);
    // The oldest fades out over 15 ms and its source is told to stop then.
    const firstSource = context.sources[0]!;
    expect(firstSource.stopTime).toBeCloseTo(0.215, 9);
    expect(context.sources[1]!.stopTime).toBeUndefined();
    expect(context.sources[2]!.stopTime).toBeUndefined();
    firstSource.end();
    expect(first.playing).toBe(false);
    expect(second.playing).toBe(true);
  });

  it("drops plays within the minimum interval", () => {
    const cues = player({ hit: { minInterval: 0.1 } });
    expect(cues.play("hit")).toBeDefined();
    context.currentTime = 0.05;
    expect(cues.play("hit")).toBeUndefined();
    context.currentTime = 0.1;
    expect(cues.play("hit")).toBeDefined();
  });

  it("staggers plays that arrive together", () => {
    const cues = player({ coin: { stagger: 0.05, voices: 8 } });
    const plays = Array.from({ length: 7 }, () => cues.play("coin"));
    expect(context.sources.map((s) => +s.startTime.toFixed(6))).toEqual([
      0, 0.05, 0.1, 0.15, 0.2, 0.25,
    ]);
    // A seventh would start more than a quarter second late.
    expect(plays[6]).toBeUndefined();
  });

  it("keeps a stagger across a channel pause on the audio manager's timing", () => {
    const cues = player({ coin: { stagger: 0.05 } });
    cues.play("coin");
    context.currentTime = 0.01;
    audio.pauseChannel("sfx");
    context.currentTime = 5;
    // Paused 0.01 s after the first start: the next waits 0.04 s of playing.
    expect(cues.play("coin")).toBeDefined();
    context.currentTime = 9;
    audio.resumeChannel("sfx");
    expect(context.sources.at(-1)!.startTime).toBeCloseTo(9.04, 9);
  });

  it("holds the minimum interval still while the channel is paused", () => {
    const cues = player({ hit: { minInterval: 0.1 } });
    cues.play("hit");
    context.currentTime = 0.02;
    audio.pauseChannel("sfx");
    context.currentTime = 30;
    // Thirty seconds have passed on the clock, 0.02 s of them playing.
    expect(cues.play("hit")).toBeUndefined();
    audio.resumeChannel("sfx");
    context.currentTime = 30.05;
    expect(cues.play("hit")).toBeUndefined();
    context.currentTime = 30.08;
    expect(cues.play("hit")).toBeDefined();
  });

  it("holds the interval across a pause after the last voice has ended", () => {
    const cues = player({ tick: { minInterval: 0.1 } });
    cues.play("tick");
    context.currentTime = 0.01;
    context.sources[0]!.end();
    context.currentTime = 0.02;
    audio.pauseChannel("sfx");
    context.currentTime = 30;
    expect(cues.play("tick")).toBeUndefined();
    audio.resumeChannel("sfx");
    context.currentTime = 30.08;
    expect(cues.play("tick")).toBeDefined();
  });

  it("is not held back by a voice the game paused itself", () => {
    const cues = player({ hit: { minInterval: 0.1 } });
    const first = cues.play("hit")!;
    context.currentTime = 0.01;
    first.paused = true;
    context.currentTime = 0.2;
    expect(cues.play("hit")).toBeDefined();
  });

  it("does not space plays from a booked voice that was stopped before it started", () => {
    const cues = player({ coin: { stagger: 0.05 } });
    cues.play("coin");
    cues.play("coin");
    cues.play("coin");
    cues.stop("coin", 0);
    cues.play("coin");
    expect(context.sources.at(-1)!.startTime).toBe(0);
  });

  it("lets every voice of a staggered burst sound before it is stolen", () => {
    const cues = player({ coin: { stagger: 0.04, voices: 4 } });
    for (let i = 0; i < 6; i++) cues.play("coin");
    const [first, second, third] = context.sources;
    // The fifth and sixth plays fade the first two out from their own starts.
    expect(first!.stopTime).toBeCloseTo(0.175, 9);
    expect(second!.startTime).toBeCloseTo(0.04, 9);
    expect(second!.stopTime).toBeCloseTo(0.215, 9);
    expect(third!.stopTime).toBeUndefined();
  });

  it("keeps the voice limit while the channel is paused", () => {
    const cues = player({ hit: { voices: 2 } });
    audio.pauseChannel("sfx");
    for (let i = 0; i < 100; i++) cues.play("hit");
    expect(audio.getDiagnostics().activeVoices).toBeLessThanOrEqual(2);
    expect(cues.getVoices("hit")).toHaveLength(2);
  });

  it("keeps the spacing of a sounding voice when a later booked one is cancelled", () => {
    const cues = player({ coin: { stagger: 0.1, minInterval: 0.1 } });
    cues.play("coin");
    const second = cues.play("coin")!;
    second.stop();
    context.currentTime = 0.05;
    cues.play("coin");
    expect(context.sources.at(-1)!.startTime).toBeCloseTo(0.1, 9);
  });

  it("reaches a stolen voice that is still fading when stopped while paused", () => {
    const cues = player({ hit: { voices: 1 } });
    cues.play("hit");
    context.currentTime = 0.1;
    cues.play("hit"); // the first fades until 0.115
    context.currentTime = 0.105;
    audio.pauseChannel("sfx");
    cues.stop("hit", 0);
    expect(audio.getDiagnostics().activeVoices).toBe(0);
  });

  it("changes nothing when a play is rejected", () => {
    let key = 0;
    const cues = player(
      {
        surface: {
          voices: 1,
          stagger: 0.05,
          sound: ({ family }) => (family === "bad" ? "missing" : "hit"),
        },
        chime: { voices: 1, stagger: 0.05, musical: true },
      },
      { keyShift: () => key },
    );
    const surface = cues.play("surface")!;
    expect(() => cues.play("surface", { family: "bad" })).toThrow(
      "no registered sound",
    );
    expect(surface.playing).toBe(true);
    expect(context.sources[0]!.stopTime).toBeUndefined();
    expect(cues.getVoices("surface")).toEqual([surface]);
    cues.play("surface");
    expect(context.sources.at(-1)!.startTime).toBeCloseTo(0.05, 9);

    const chime = cues.play("chime")!;
    const chimeSource = context.sources.at(-1)!;
    key = Number.NaN;
    expect(() => cues.play("chime")).toThrow("keyShift");
    expect(chime.playing).toBe(true);
    expect(chimeSource.stopTime).toBeUndefined();
    expect(cues.getVoices("chime")).toEqual([chime]);
    key = 0;
    cues.play("chime");
    expect(context.sources.at(-1)!.startTime).toBeCloseTo(0.05, 9);
  });

  it("stops stolen voices that are still fading or booked", () => {
    const cues = player({ coin: { voices: 1, stagger: 0.1 } });
    const handles = [
      cues.play("coin")!,
      cues.play("coin")!,
      cues.play("coin")!,
    ];
    cues.stop("coin", 0);
    expect(handles.map((h) => h.playing)).toEqual([false, false, false]);
  });

  it("does not space plays from voices stopped before they sounded", () => {
    const cues = player({ coin: { stagger: 0.2, minInterval: 0.2 } });
    cues.play("coin");
    cues.play("coin");
    cues.stop("coin", 0);
    context.currentTime = 0.21;
    expect(cues.play("coin")).toBeDefined();
    expect(context.sources.at(-1)!.startTime).toBeCloseTo(0.21, 9);
  });

  it("keeps playing after its channel is removed and recreated", () => {
    audio.createChannel("ui");
    const cues = player({ hit: { channel: "ui", minInterval: 0.1 } });
    context.currentTime = 100;
    expect(cues.play("hit")).toBeDefined();
    context.currentTime = 100.2;
    audio.removeChannel("ui");
    audio.createChannel("ui");
    expect(cues.play("hit")).toBeDefined();
  });

  it("staggers from the last start across a recreated channel", () => {
    audio.createChannel("ui");
    const cues = player({ coin: { channel: "ui", stagger: 0.05 } });
    context.currentTime = 100;
    cues.play("coin");
    context.currentTime = 100.02;
    audio.removeChannel("ui");
    audio.createChannel("ui");
    expect(cues.play("coin")).toBeDefined();
    expect(context.sources.at(-1)!.startTime).toBeCloseTo(100.05, 9);
  });

  it("rejects holes in ladder semitones and gains", () => {
    // eslint-disable-next-line no-sparse-arrays
    const semitones = [0, , 7] as number[];
    expect(() => player({ coin: { ladder: { semitones } } })).toThrow(
      'SynthCuePlayer cue "coin": ladder.semitones[1] must be a finite number from -24 to 24, got undefined.',
    );
    const gains = new Array<number>(2);
    gains[0] = 1;
    expect(() => player({ coin: { ladder: { gains } } })).toThrow(
      "ladder.gains[1] must be a finite number from 0 to 2, got undefined.",
    );
  });

  it("plays cues whose ids are object property names", () => {
    registerSound("__proto__", fakeBuffer(1));
    registerSound("constructor", fakeBuffer(1));
    try {
      const cues = player(
        JSON.parse(
          '{"__proto__": {"gain": 0.5}, "constructor": {"voices": 1}}',
        ) as Record<string, SynthCue>,
      );
      expect(cues.ids).toEqual(["__proto__", "constructor"]);
      expect(cues.play("__proto__")!.volume).toBe(0.5);
      expect(cues.play("constructor")!.alias).toBe("constructor");
    } finally {
      unregisterSound("__proto__");
      unregisterSound("constructor");
    }
  });

  it("checks that each cue's channel exists", () => {
    expect(() => player({ hit: { channel: "ui" } })).toThrow(
      'SynthCuePlayer cue "hit": unknown channel "ui".',
    );
  });

  it("fades out every voice of a cue on stop", () => {
    const cues = player({ hit: {} });
    cues.play("hit");
    cues.play("hit");
    cues.stop("hit", 0.2);
    expect(cues.getVoices("hit")).toEqual([]);
    expect(context.sources.map((s) => s.stopTime)).toEqual([0.2, 0.2]);
  });

  it("checks cues and play options before anything plays", () => {
    expect(() => player({ hit: { voices: 0 } })).toThrow(
      'SynthCuePlayer cue "hit": voices must be an integer >= 1, got 0.',
    );
    expect(() => player({ hit: { gain: Number.NaN } })).toThrow(
      "gain must be a finite number from 0 to 1, got NaN",
    );
    expect(() =>
      player({ hit: { ladder: { semitones: [0, 2], wrap: 3 } } }),
    ).toThrow("ladder.wrap must not exceed the 2 semitone rungs");
    const cues = player({ hit: {}, nothing: { sound: "missing" } });
    expect(() => cues.play("hat")).toThrow('unknown cue "hat"');
    expect(() => cues.play("hit", { step: 1.5 })).toThrow(
      "step must be an integer, got 1.5",
    );
    expect(() => cues.play("hit", { pitch: Infinity })).toThrow(
      "pitch must be a finite number from -24 to 24, got Infinity",
    );
    expect(() => cues.play("hit", { pan: 2 })).toThrow("pan");
    expect(() => cues.play("nothing")).toThrow(
      'cue "nothing" names "missing", which has no registered sound',
    );
    expect(context.sources).toHaveLength(0);
  });

  it("rejects a non-finite keyShift and records a throwing one", () => {
    const boundary = new ErrorBoundary(new Logger({ level: LogLevel.None }));
    const cues = player(
      { chime: { musical: true } },
      { keyShift: () => Number.NaN, errorBoundary: boundary },
    );
    expect(() => cues.play("chime")).toThrow(
      "SynthCuePlayer.keyShift: must return a finite number of semitones, got NaN.",
    );
    cues.keyShift = () => {
      throw new Error("no key");
    };
    expect(() => cues.play("chime")).toThrow("no key");
    expect(boundary.getCallbackErrors().at(-1)?.kind).toBe(
      "Synth cue keyShift",
    );
    expect(context.sources).toHaveLength(0);
  });

  it("keeps at most its voice limit per cue", () => {
    const cues = player({ hit: { voices: 3 } });
    for (let i = 0; i < 200; i++) {
      context.currentTime = i * 0.01;
      cues.play("hit");
    }
    expect(cues.getVoices("hit")).toHaveLength(3);
  });
});
