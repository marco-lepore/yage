import { beforeEach, describe, expect, it } from "vitest";
import { AudioManager } from "./AudioManager.js";
import { clearRegisteredSounds, registerSound } from "./assets.js";
import { FakeAudioContext, fakeBuffer } from "./test-helpers.js";
import { dbToGain } from "./levels.js";
import type { AudioConfig, DuckRule } from "./types.js";

let context: FakeAudioContext;
let audio: AudioManager;
const FLOOR = dbToGain(-12);
const rule: DuckRule = {
  id: "voice-over",
  source: "voice",
  target: "music",
  amountDb: -12,
  attack: 0.1,
  release: 0.5,
  hold: 0.2,
};
const fresh = (config: AudioConfig): AudioManager =>
  new AudioManager(context.asContext(), config);
/** The music channel's duck gain at audio time `time`. */
const duckAt = (time: number, channel = "music", manager = audio): number => {
  context.currentTime = time;
  return manager
    .getDiagnostics()
    .channels.find((c) => c.name === channel)!
    .ducks.reduce((gain, duck) => gain * duck.gain, 1);
};
beforeEach(() => {
  clearRegisteredSounds();
  registerSound("line", fakeBuffer(2));
  context = new FakeAudioContext();
  audio = fresh({ channels: { voice: {} }, ducks: [rule] });
});

describe("duck rules", () => {
  it("adds one duck stage to each target between its fader and mute", () => {
    // master, sfx (2), music fader, music mute, music duck, voice (2)
    const [master, , , fader, mute, duck] = context.gains;
    expect(fader!.connections).toEqual([duck]);
    expect(duck!.connections).toEqual([mute]);
    expect(mute!.connections).toEqual([master]);
    expect(context.gains).toHaveLength(8);
    expect(
      audio.getDiagnostics().channels.find((c) => c.name === "music")!.ducks,
    ).toEqual([{ rule: "voice-over", gain: 1 }]);
    expect(audio.getDiagnostics().channels[0]!.ducks).toEqual([]);
  });
  it("lowers the target while a source sound plays, holds, then releases", () => {
    audio.play("line", { channel: "voice", at: 1 });
    expect(duckAt(0.5)).toBe(1);
    expect(duckAt(1.05)).toBeCloseTo(1 - (1 - FLOOR) / 2);
    expect(duckAt(2)).toBeCloseTo(FLOOR);
    expect(duckAt(3.1)).toBeCloseTo(FLOOR); // the sound ends at 3; hold 0.2
    expect(duckAt(3.45)).toBeCloseTo(FLOOR + (1 - FLOOR) / 2);
    expect(duckAt(3.8)).toBe(1);
    const duck = context.gains[5]!;
    expect(duck.gain.events.at(-1)).toEqual({
      kind: "linear",
      value: 1,
      time: 3.7,
    });
  });
  it("begins lowering `lead` seconds before a booked start", () => {
    audio = fresh({
      channels: { voice: {} },
      ducks: [{ ...rule, lead: 0.3 }],
    });
    audio.play("line", { channel: "voice", at: 1 });
    expect(duckAt(0.69)).toBe(1);
    expect(duckAt(0.8)).toBeCloseTo(FLOOR);
  });
  it("counts sounds of the source's child channels and merges overlaps", () => {
    audio.createChannel("voice/npc", { parent: "voice" });
    audio.play("line", { channel: "voice/npc", at: 0 });
    audio.play("line", { channel: "voice", at: 1.5 });
    expect(duckAt(2.5)).toBeCloseTo(FLOOR);
    expect(duckAt(3.6)).toBeCloseTo(FLOOR);
    expect(duckAt(4.5)).toBe(1);
  });
  it("counts a numeric window from each start", () => {
    audio = fresh({
      channels: { voice: {} },
      ducks: [{ ...rule, window: 0.5 }],
    });
    audio.play("line", { channel: "voice" });
    expect(duckAt(0.6)).toBeCloseTo(FLOOR);
    expect(duckAt(1.2)).toBe(1);
  });
  it("moves a numeric window with a pause", () => {
    audio = fresh({
      channels: { voice: {} },
      ducks: [{ ...rule, window: 0.5 }],
    });
    const line = audio.play("line", { channel: "voice", at: 1 });
    line.paused = true;
    context.currentTime = 5;
    line.paused = false;
    // The booked start moves from 1 to 6 with the pause.
    expect(duckAt(5.5)).toBe(1);
    expect(duckAt(6.3)).toBeCloseTo(FLOOR);
    expect(duckAt(7.3)).toBe(1);
  });
  it("rejects re-creating a target under its rule's source", () => {
    audio.removeChannel("music");
    const count = context.gains.length;
    expect(() => audio.createChannel("music", { parent: "voice" })).toThrow(
      'AudioManager.createChannel: duck "voice-over": target "music" plays through its source "voice", so it would duck its own trigger.',
    );
    expect(context.gains).toHaveLength(count);
    expect(audio.getChannelNames()).not.toContain("music");
  });
  it("lowers every listed target", () => {
    audio = fresh({
      channels: { voice: {} },
      ducks: [{ ...rule, target: ["music", "sfx"] }],
    });
    audio.play("line", { channel: "voice" });
    expect(duckAt(1)).toBeCloseTo(FLOOR);
    expect(duckAt(1, "sfx")).toBeCloseTo(FLOOR);
  });
});

describe("duck recomputation", () => {
  it("releases after hold when a sound stops early", () => {
    const line = audio.play("line", { channel: "voice" });
    context.currentTime = 1;
    line.stop();
    expect(duckAt(1.15)).toBeCloseTo(FLOOR);
    expect(duckAt(1.7)).toBe(1);
  });
  it("follows a booked stop and a release fade", () => {
    const line = audio.play("line", { channel: "voice" });
    line.release({ at: 1, duration: 0.2 });
    expect(duckAt(1.3)).toBeCloseTo(FLOOR);
    expect(duckAt(1.9)).toBe(1);
  });
  it("follows a speed change", () => {
    const line = audio.play("line", { channel: "voice" });
    context.currentTime = 0.5;
    line.setSpeed(3); // 1.5 s of recording left at 3x: ends at 1
    expect(duckAt(1.1)).toBeCloseTo(FLOOR);
    expect(duckAt(1.7)).toBe(1);
  });
  it("finds the end under automated speed", () => {
    const line = audio.play("line", { channel: "voice" });
    line.setSpeed(2, { at: 1, duration: 0 }); // 1 s at 1x, then 1 s at 2x
    expect(duckAt(1.6)).toBeCloseTo(FLOOR);
    expect(duckAt(2.25)).toBe(1);
  });
  it("treats pausing the source as the sound ending and resuming as a new start", () => {
    audio.play("line", { channel: "voice" });
    context.currentTime = 0.5;
    audio.pauseChannel("voice");
    expect(duckAt(0.65)).toBeCloseTo(FLOOR);
    expect(duckAt(1.3)).toBe(1);
    context.currentTime = 5;
    audio.resumeChannel("voice");
    expect(duckAt(5.2)).toBeCloseTo(FLOOR);
    // 1.5 s of the recording were left at the pause.
    expect(duckAt(6.6)).toBeCloseTo(FLOOR);
    expect(duckAt(7.3)).toBe(1);
  });
  it("keeps the hold after a sound ends on its own", () => {
    audio.play("line", { channel: "voice" });
    context.currentTime = 2;
    context.sources[0]!.end();
    expect(duckAt(2.1)).toBeCloseTo(FLOOR);
    expect(duckAt(2.8)).toBe(1);
  });
  it("leaves the duck on the audio clock while the target is paused", () => {
    audio.play("line", { channel: "voice" });
    context.currentTime = 1;
    audio.pauseChannel("music");
    expect(duckAt(4)).toBe(1);
    expect(context.gains[5]!.gain.events.at(-1)).toEqual({
      kind: "linear",
      value: 1,
      time: 2.7,
    });
  });
});

describe("lead and the time a sound is booked", () => {
  const leadRule = (lead: number): AudioConfig => ({
    channels: { voice: {} },
    ducks: [{ ...rule, lead }],
  });
  it("starts from the play call for a sound that plays now", () => {
    audio = fresh(leadRule(0.3));
    context.currentTime = 1;
    audio.play("line", { channel: "voice" });
    expect(duckAt(1)).toBe(1);
    expect(duckAt(1.05)).toBeCloseTo(1 - (1 - FLOOR) / 2);
  });
  it("starts from the call for holdDuck", () => {
    audio = fresh(leadRule(0.3));
    context.currentTime = 1;
    audio.holdDuck("voice-over");
    expect(duckAt(1)).toBe(1);
    expect(duckAt(1.2)).toBeCloseTo(FLOOR);
  });
  it("starts from the resume for a resumed sound", () => {
    audio = fresh(leadRule(0.3));
    const line = audio.play("line", { channel: "voice" });
    context.currentTime = 0.5;
    line.paused = true;
    context.currentTime = 5;
    line.paused = false;
    expect(duckAt(5)).toBe(1);
    expect(duckAt(5.2)).toBeCloseTo(FLOOR);
  });
  it("keeps the lead already applied when a booked sound is cancelled", () => {
    audio = fresh(leadRule(0.5));
    const line = audio.play("line", { channel: "voice", at: 2 });
    context.currentTime = 1.8;
    line.stop();
    expect(duckAt(1.8)).toBeCloseTo(FLOOR);
    expect(duckAt(1.95)).toBeCloseTo(FLOOR); // hold 0.2
    expect(duckAt(2.25)).toBeCloseTo(FLOOR + (1 - FLOOR) / 2);
    expect(duckAt(2.6)).toBe(1);
  });
  it("ducks a sound played into a paused source once it resumes", () => {
    audio = fresh({
      channels: { voice: {} },
      ducks: [{ ...rule, window: 0.3 }],
    });
    audio.pauseChannel("voice");
    audio.play("line", { channel: "voice", loop: true });
    context.currentTime = 5;
    audio.resumeChannel("voice");
    expect(duckAt(5.2)).toBeCloseTo(FLOOR);
    expect(duckAt(6.1)).toBe(1);
  });
});

describe("duck bookkeeping", () => {
  it("still counts a sound's end when its onEnd throws", () => {
    const line = audio.play("line", {
      channel: "voice",
      onEnd: () => {
        throw new Error("boom");
      },
    });
    context.currentTime = 2;
    expect(() => context.sources[0]!.end()).toThrow("boom");
    expect(line.playing).toBe(false);
    expect(audio.getDiagnostics().activeVoices).toBe(0);
    expect(duckAt(2.1)).toBeCloseTo(FLOOR);
    expect(duckAt(2.8)).toBe(1);
    // A later sound ducks and releases on its own span only.
    audio.play("line", { channel: "voice", at: 10 });
    expect(duckAt(9.5)).toBe(1);
    expect(duckAt(11)).toBeCloseTo(FLOOR);
    expect(duckAt(12.8)).toBe(1);
  });
  it("reschedules nothing for per-frame speed changes on a loop", () => {
    const line = audio.play("line", { channel: "voice", loop: true });
    const duck = context.gains[5]!;
    const events = duck.gain.events.length;
    for (let i = 1; i <= 600; i++) {
      context.currentTime = i / 60;
      line.speed = 1 + (i % 5) * 0.01;
    }
    expect(duck.gain.events).toHaveLength(events);
    expect(duckAt(10)).toBeCloseTo(FLOOR);
  });
  it("reschedules nothing when a one-shot's unchanged speed is set every frame", () => {
    // 2 s of recording at 0.7x ends at about 2.857 s.
    const line = audio.play("line", { channel: "voice", speed: 0.7 });
    const duck = context.gains[5]!;
    const events = duck.gain.events.length;
    for (let i = 1; i <= 120; i++) {
      context.currentTime = i / 60 + i * 1e-7;
      line.speed = 0.7;
    }
    expect(duck.gain.events).toHaveLength(events);
    expect(duckAt(2.95)).toBeCloseTo(FLOOR);
    expect(duckAt(3.6)).toBe(1);
  });
  it("rejects re-creating a source under its rule's target", () => {
    audio.removeChannel("voice");
    const count = context.gains.length;
    expect(() => audio.createChannel("voice", { parent: "music" })).toThrow(
      'AudioManager.createChannel: duck "voice-over": source "voice" plays through its target "music", so it would duck its own trigger.',
    );
    expect(context.gains).toHaveLength(count);
    expect(audio.getChannelNames()).not.toContain("voice");
  });
});

describe("duck() and holdDuck()", () => {
  it("ducks a channel for a hold on the audio clock", () => {
    audio.duck("sfx", {
      amountDb: -6,
      at: 1,
      attack: 0.1,
      hold: 0.5,
      release: 0.4,
    });
    expect(duckAt(0.9, "sfx")).toBe(1);
    expect(duckAt(1.3, "sfx")).toBeCloseTo(dbToGain(-6));
    expect(duckAt(2.1, "sfx")).toBe(1);
    expect(
      audio.getDiagnostics().channels.find((c) => c.name === "sfx")!.ducks,
    ).toEqual([{ rule: null, gain: 1 }]);
  });
  it("holds a rule down until released, then holds and releases", () => {
    const release = audio.holdDuck("voice-over");
    expect(duckAt(5)).toBeCloseTo(FLOOR);
    release();
    release();
    expect(duckAt(5.15)).toBeCloseTo(FLOOR);
    expect(duckAt(5.75)).toBe(1);
  });
  it("rejects unknown channels, rules and out-of-range values before changing anything", () => {
    const count = context.gains.length;
    expect(() => audio.duck("nope", { amountDb: -6, hold: 1 })).toThrow(
      'AudioManager.duck: unknown channel "nope".',
    );
    expect(() => audio.duck("sfx", { amountDb: 3, hold: 1 })).toThrow(
      "AudioManager.duck: amountDb must be a finite number from -60 to 0, got 3.",
    );
    expect(() => audio.duck("sfx", { amountDb: -6, hold: NaN })).toThrow(
      "AudioManager.duck.hold: must be finite and >= 0, got NaN.",
    );
    expect(() => audio.holdDuck("nope")).toThrow(
      'AudioManager.holdDuck: unknown duck rule "nope".',
    );
    expect(context.gains).toHaveLength(count);
  });
});

describe("duck rule validation", () => {
  const cases: Array<[Partial<DuckRule>, string]> = [
    [{ id: "" }, "duck id must be a non-empty string"],
    [{ source: "nope" }, 'duck "voice-over": unknown source channel "nope"'],
    [{ target: ["music", "nope"] }, 'unknown target channel "nope"'],
    [{ target: [] }, "needs a target channel"],
    [
      { target: undefined as unknown as string },
      'duck "voice-over": target must be a channel name or a list of channel names, got undefined.',
    ],
    [
      { target: [3] as unknown as string[] },
      "target must be a channel name or a list of channel names",
    ],
    [
      { source: "voice/npc", target: "voice" },
      'source "voice/npc" plays through its target "voice"',
    ],
    [{ target: "toString" }, 'unknown target channel "toString"'],
    [{ target: "voice/npc" }, "would duck its own trigger"],
    [
      { amountDb: -61 },
      "amountDb must be a finite number from -60 to 0, got -61",
    ],
    [{ attack: -1 }, "attack: must be finite and >= 0, got -1"],
    [{ release: Infinity }, "release: must be finite"],
    [{ window: 0 }, 'window must be "sound" or a finite number > 0, got 0'],
  ];
  it("throws an authored error before creating any node", () => {
    for (const [change, message] of cases) {
      const ctx = new FakeAudioContext();
      expect(
        () =>
          new AudioManager(ctx.asContext(), {
            channels: { voice: {}, "voice/npc": { parent: "voice" } },
            ducks: [{ ...rule, ...change }],
          }),
      ).toThrow(message);
      expect(ctx.gains).toHaveLength(0);
    }
    expect(
      () =>
        new AudioManager(new FakeAudioContext().asContext(), {
          channels: { voice: {} },
          ducks: [rule, rule],
        }),
    ).toThrow('AudioManager.ducks: duplicate duck id "voice-over".');
  });
});

it("creates no duck stages without rules and disconnects them on removal", () => {
  context = new FakeAudioContext();
  fresh({});
  expect(context.gains).toHaveLength(5);
  context = new FakeAudioContext();
  const manager = fresh({ channels: { voice: {} }, ducks: [rule] });
  const duck = context.gains[5]!;
  manager.removeChannel("music");
  expect(duck.disconnected).toBe(true);
  manager.createChannel("music");
  manager.play("line", { channel: "voice" });
  expect(duckAt(1, "music", manager)).toBeCloseTo(FLOOR);
});
