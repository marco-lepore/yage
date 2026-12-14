import { beforeEach, describe, it, expect, vi } from "vitest";
import { ErrorBoundary, Logger, createRandomService } from "@yagejs/core";
import { AudioManager } from "./AudioManager.js";
import { registerSound, clearRegisteredSounds, sound } from "./assets.js";
import { FakeAudioContext, fakeBuffer } from "./test-helpers.js";
import { dbToGain, gainToDb } from "./levels.js";
let context: FakeAudioContext;
let audio: AudioManager;
beforeEach(() => {
  clearRegisteredSounds();
  context = new FakeAudioContext();
  audio = new AudioManager(context.asContext());
  registerSound("tone", fakeBuffer());
});
describe("scheduled playback and mixer ownership", () => {
  it("books precise source times, offsets and stops", () => {
    const h = audio.play(sound("tone"), {
      at: 1.125,
      offset: 0.4,
      stopAt: 1.8,
      pan: -0.5,
      speed: 2,
    });
    expect(context.sources[0]).toMatchObject({
      startTime: 1.125,
      offset: 0.4,
      stopTime: 1.8,
    });
    expect(h.scheduled).toBe(true);
    expect(audio.getDiagnostics().scheduledVoices).toBe(1);
  });
  it("counts a voice paused before its start as scheduled", () => {
    audio.play("tone", { at: 1 });
    context.currentTime = 0.5;
    audio.pauseChannel("sfx");
    context.currentTime = 2;
    expect(audio.getDiagnostics().scheduledVoices).toBe(1);
    audio.resumeChannel("sfx");
    context.currentTime = 2.6;
    expect(audio.getDiagnostics().scheduledVoices).toBe(0);
    expect(audio.getDiagnostics().activeVoices).toBe(1);
  });
  it("cancels a future voice immediately and releases ownership", () => {
    const end = vi.fn();
    const h = audio.play("tone", { at: 10, onEnd: end });
    h.stop();
    expect(h.playing).toBe(false);
    expect(context.sources[0]!.disconnected).toBe(true);
    expect(audio.getDiagnostics().activeVoices).toBe(0);
    expect(end).not.toHaveBeenCalled();
  });
  it("routes booked voices through shared channel gain and independent voice mute", () => {
    const h = audio.play("tone", { at: 1, volume: 0.5, channel: "music" });
    audio.setChannelVolume("music", 0.4);
    audio.masterVolume = 0.6;
    h.muted = true;
    audio.muteChannel("music");
    audio.unmuteChannel("music");
    expect(h.muted).toBe(true);
    expect(h.volume).toBe(0.5);
    expect(audio.getChannelVolume("music")).toBe(0.4);
    expect(context.gains[0]!.gain.value).toBe(0.6);
  });
  it("owns child channels recursively without affecting other managers", () => {
    audio.createChannel("layer", { parent: "music" });
    const h = audio.play("tone", { channel: "layer" });
    const other = new AudioManager(context.asContext());
    const separate = other.play("tone");
    audio.removeChannel("music");
    expect(h.playing).toBe(false);
    expect(audio.getChannelNames()).not.toContain("layer");
    expect(separate.playing).toBe(true);
  });
  it("preserves explicit voice pause across channel pause and resume", () => {
    const h = audio.play("tone");
    h.paused = true;
    audio.pauseChannel("sfx");
    audio.resumeChannel("sfx");
    expect(h.paused).toBe(true);
    h.paused = false;
    expect(h.paused).toBe(false);
  });
  it("applies an inherited channel pause to new voices", () => {
    audio.createChannel("layer", { parent: "music" });
    audio.pauseChannel("music");
    expect(audio.play("tone", { channel: "layer" }).paused).toBe(true);
  });
  it("keeps independent request owners and a playOnce owner", () => {
    const a = audio.requestOnce("tone");
    const b = audio.requestOnce("tone");
    expect(context.sources).toHaveLength(1);
    a.release();
    expect(b.active).toBe(true);
    const h = audio.playOnce("tone");
    b.release();
    expect(h.playing).toBe(true);
    audio.stopAll();
    expect(h.playing).toBe(false);
  });
  it("checks the options of a repeated shared call before adding an owner", () => {
    const first = audio.requestOnce("tone", { gain: 2 });
    for (const gain of [NaN, 17, -1]) {
      const message = `AudioManager.play.gain: gain must be a finite number from 0 to 16, got ${gain}.`;
      expect(() => audio.requestOnce("tone", { gain })).toThrow(message);
      expect(() => audio.playOnce("tone", { gain })).toThrow(message);
    }
    // Every option play checks is checked, not only the gain.
    for (const options of [
      { volume: 2 },
      { speed: 0 },
      { pan: 3 },
      { offset: -1 },
    ]) {
      expect(() => audio.requestOnce("tone", options)).toThrow(
        "AudioManager.play",
      );
      expect(() => audio.playOnce("tone", options)).toThrow(
        "AudioManager.play",
      );
    }
    expect(() => audio.requestOnce("nope")).toThrow("no sound registered");
    expect(context.sources).toHaveLength(1);
    // No rejected call became an owner: the first request is still the only one.
    expect(audio.channelVoiceCount("sfx")).toBe(1);
    first.release();
    expect(audio.channelVoiceCount("sfx")).toBe(0);
  });
  it("keeps a shared sound's gain when a valid call joins it", () => {
    const handle = audio.playOnce("tone", { gain: 2, volume: 0.5 });
    expect(audio.playOnce("tone", { gain: 4, volume: 1 })).toBe(handle);
    const request = audio.requestOnce("tone", { gain: 8 });
    expect(request.active).toBe(true);
    expect(handle.gain).toBe(2);
    expect(handle.volume).toBe(0.5);
    expect(context.sources).toHaveLength(1);
  });
  it("starts nothing for a first shared call with an option out of range", () => {
    for (const gain of [NaN, 17, -1]) {
      expect(() => audio.requestOnce("tone", { gain })).toThrow("gain");
      expect(() => audio.playOnce("tone", { gain })).toThrow("gain");
    }
    expect(context.sources).toHaveLength(0);
    expect(audio.channelVoiceCount("sfx")).toBe(0);
  });
  it("keeps the final fading request active and starts a fresh shared recording", () => {
    const a = audio.requestOnce("tone");
    a.release({ fadeOut: 0.5 });
    const b = audio.requestOnce("tone");
    expect(context.sources).toHaveLength(2);
    expect(a.active).toBe(true);
    context.currentTime = 0.5;
    context.sources[0]!.end();
    expect(a.active).toBe(false);
    expect(b.active).toBe(true);
  });
  it("calls only active owners on natural completion, never explicit stop", () => {
    const a = vi.fn();
    const b = vi.fn();
    audio.requestOnce("tone", { onEnd: a }).release();
    audio.requestOnce("tone", { onEnd: b });
    context.sources.at(-1)!.end();
    expect(a).not.toHaveBeenCalled();
    expect(b).toHaveBeenCalledOnce();
  });
  it("holds locked voices on the context clock and dispatches unlock once", () => {
    context.state = "suspended";
    audio.play("tone", { at: 0.2 });
    const cb = vi.fn();
    audio.onUnlock(cb);
    expect(cb).not.toHaveBeenCalled();
    context.setState("running");
    context.setState("running");
    expect(cb).toHaveBeenCalledOnce();
    expect(context.sources[0]!.startTime).toBe(0.2);
  });
  it("reports and rethrows callback errors, ending fan-out", () => {
    const boundary = new ErrorBoundary(new Logger({ output: () => {} }));
    audio._setErrorBoundary(boundary);
    context.state = "suspended";
    const after = vi.fn();
    audio.onUnlock(() => {
      throw new Error("unlock failed");
    });
    audio.onUnlock(after);
    expect(() => context.setState("running")).toThrow("unlock failed");
    expect(after).not.toHaveBeenCalled();
    expect(boundary.getCallbackErrors()[0]?.kind).toBe("Audio unlock callback");
    expect(audio.getDiagnostics().failures[0]?.message).toBe("unlock failed");
  });
  it("attributes scheduler and completion failures without swallowing", () => {
    const boundary = new ErrorBoundary(new Logger({ output: () => {} }));
    audio._setErrorBoundary(boundary);
    audio.addScheduler(() => {
      throw new Error("arrangement");
    });
    expect(() => audio.updateSchedule()).toThrow("arrangement");
    audio.play("tone", {
      onEnd: () => {
        throw new Error("end");
      },
    });
    expect(() => context.sources[0]!.end()).toThrow("end");
    expect(boundary.getCallbackErrors().map((e) => e.kind)).toEqual([
      "Audio scheduler callback",
      "Audio onEnd callback",
    ]);
  });
  it("disposes voices, pending unlock and scheduler subscriptions", () => {
    const cb = vi.fn();
    audio.addScheduler(cb);
    audio.play("tone");
    audio.dispose();
    expect(audio.getDiagnostics().activeVoices).toBe(0);
    expect(audio.getDiagnostics().schedulerCount).toBe(0);
    expect(() => audio.play("tone")).toThrow("disposed");
  });
  it("rejects invalid inputs before creating voices or channels", () => {
    for (const options of [
      { volume: NaN },
      { speed: 0 },
      { speed: Infinity },
      { speed: Number.MAX_VALUE },
      { speed: Number.MIN_VALUE },
      { pan: 2 },
      { at: -1 },
      { offset: 2 },
      { loop: true, loopStart: 1, loopEnd: 0.5 },
      { stopAt: 1, at: 2 },
    ])
      expect(() =>
        audio.play("tone", { ...options, channel: "invalid" }),
      ).toThrow();
    expect(context.sources).toHaveLength(0);
    expect(audio.getChannelNames()).not.toContain("invalid");
    expect(() => audio.play("missing")).toThrow('"missing"');
  });
  it("validates a crossfade before changing outgoing playback", () => {
    const h = audio.play("tone");
    expect(() => audio.crossfade(h, "missing", { duration: 1 })).toThrow(
      "missing",
    );
    expect(h.volume).toBe(1);
  });
});
it("rejects a past crossfade time without starting another source", () => {
  const outgoing = audio.play("tone", { loop: true });
  context.currentTime = 2;
  expect(() =>
    audio.crossfade(outgoing, "tone", { at: 1, duration: 1 }),
  ).toThrow();
  expect(context.sources).toHaveLength(1);
  expect(outgoing.volume).toBe(1);
});
it("reports natural completion even when the ended event arrives after a later booked stop", () => {
  const end = vi.fn();
  audio.play("tone", { speed: 2, stopAt: 2, onEnd: end });
  context.currentTime = 3;
  context.sources[0]!.end();
  expect(end).toHaveBeenCalledOnce();
});
it("does not report natural completion for a stop before the buffer ends", () => {
  const end = vi.fn();
  audio.play("tone", { speed: 0.5, stopAt: 2, onEnd: end });
  context.currentTime = 5;
  context.sources[0]!.end();
  expect(end).not.toHaveBeenCalled();
});
it("holds channel gain automation at the paused audio position", () => {
  audio.setChannelVolume("music", 0, { duration: 2 });
  context.currentTime = 1;
  audio.pauseChannel("music");
  context.currentTime = 9;
  expect(audio.getChannelVolume("music")).toBeCloseTo(0.35);
  audio.setChannelVolume("music", 1, { at: 9, duration: 1 });
  audio.resumeChannel("music");
  context.currentTime = 9.5;
  expect(audio.getChannelVolume("music")).toBeCloseTo(0.675);
});
it("does not count playback after a scheduled stop when its event is delayed", () => {
  const end = vi.fn();
  const voice = audio.play("tone", { stopAt: 1, onEnd: end });
  context.currentTime = 3;
  voice.setSpeed(2);
  context.sources[0]!.end();
  expect(end).not.toHaveBeenCalled();
});
it("accepts immediate crossfades when audio time advances during node creation", () => {
  const outgoing = audio.play("tone", { loop: true });
  const create = context.createGain.bind(context);
  vi.spyOn(context, "createGain").mockImplementation(() => {
    context.currentTime += 0.005;
    return create();
  });
  expect(() =>
    audio.crossfade(outgoing, "tone", { duration: 0.1 }),
  ).not.toThrow();
});
describe("lookup, random choice and global mute", () => {
  it("reports registration for aliases and handles alike", () => {
    expect(audio.hasSound("tone")).toBe(true);
    expect(audio.hasSound(sound("tone"))).toBe(true);
    expect(audio.hasSound("missing")).toBe(false);
    registerSound("pitched", fakeBuffer(), { rootNote: 57 });
    expect(audio.getSoundMetadata("pitched")).toEqual({ rootNote: 57 });
    expect(audio.getSoundMetadata("missing")).toBeUndefined();
  });
  it("picks a random alias with the injected generator and rejects an empty list", () => {
    registerSound("other", fakeBuffer());
    const picks = (seed: number): string[] => {
      const manager = new AudioManager(
        new FakeAudioContext().asContext(),
        {},
        createRandomService(seed),
      );
      return Array.from(
        { length: 8 },
        () => manager.playRandom(["tone", "other"]).alias,
      );
    };
    expect(picks(7)).toEqual(picks(7));
    expect(new Set(picks(7))).toEqual(new Set(["tone", "other"]));
    expect(() => audio.playRandom([])).toThrow("must not be empty");
  });
  it("reports a registered sound's length", () => {
    registerSound("short", fakeBuffer(0.75));
    expect(audio.getSoundDuration("short")).toBe(0.75);
    expect(audio.getSoundDuration(sound("short"))).toBe(0.75);
    expect(audio.getSoundDuration("missing")).toBeUndefined();
  });
  it("exposes the random service it picks with", () => {
    const random = createRandomService(3);
    const manager = new AudioManager(
      new FakeAudioContext().asContext(),
      {},
      random,
    );
    expect(manager.random).toBe(random);
  });
  it("mutes and unmutes every channel without touching its volume", () => {
    audio.setChannelVolume("music", 0.4);
    audio.muteAll();
    expect(audio.getDiagnostics().channels.every((c) => c.muted)).toBe(true);
    audio.unmuteAll();
    const channels = audio.getDiagnostics().channels;
    expect(channels.some((c) => c.muted)).toBe(false);
    expect(channels.find((c) => c.name === "music")?.volume).toBe(0.4);
  });
});
describe("autoPause", () => {
  it("defaults to on and takes the value the config gives", () => {
    expect(audio.autoPause).toBe(true);
    expect(
      new AudioManager(new FakeAudioContext().asContext(), { autoPause: false })
        .autoPause,
    ).toBe(false);
  });
  it("suspends the context while the host is inactive and resumes it after", async () => {
    audio._setHostActive(false);
    expect(audio._isHeld()).toBe(true);
    await context.settled();
    expect(context.state).toBe("suspended");
    audio._setHostActive(true);
    expect(audio._isHeld()).toBe(false);
    await context.settled();
    expect(context.state).toBe("running");
  });
  it("takes effect the moment it is switched on or off", async () => {
    audio._setHostActive(false);
    await context.settled();
    audio.autoPause = false;
    await context.settled();
    expect(context.state).toBe("running");
    audio.autoPause = true;
    await context.settled();
    expect(context.state).toBe("suspended");
    audio._setHostActive(true);
    await context.settled();
    expect(context.state).toBe("running");
  });
  it("resumes when the hold ends even if a resume was pending as it began", async () => {
    context.state = "suspended";
    audio._setHostActive(false);
    audio.autoPause = false;
    // The resume has not applied yet when the hold begins again.
    audio.autoPause = true;
    expect(context.state).toBe("suspended");
    audio._setHostActive(true);
    await context.settled();
    expect(context.state).toBe("running");
  });
  it("throws when switched on a disposed manager", () => {
    audio.dispose();
    expect(() => {
      audio.autoPause = false;
    }).toThrow("disposed");
  });
  it("leaves channel and handle state as the game set it", () => {
    const music = audio.play("tone", { channel: "music" });
    const held = audio.play("tone", { channel: "sfx" });
    audio.pauseChannel("music");
    audio.muteChannel("sfx");
    held.paused = true;
    audio._setHostActive(false);
    audio._setHostActive(true);
    expect(music.paused).toBe(true);
    expect(held.paused).toBe(true);
    expect(
      audio.getDiagnostics().channels.find((c) => c.name === "sfx")?.muted,
    ).toBe(true);
  });
  it("fires a listener registered while audio is held when the hold ends", async () => {
    audio._setHostActive(false);
    await context.settled();
    const cb = vi.fn();
    audio.onUnlock(cb);
    expect(cb).not.toHaveBeenCalled();
    audio._setHostActive(true);
    await context.settled();
    expect(cb).toHaveBeenCalledOnce();
  });
  it("stops following the context once disposed", () => {
    context.state = "suspended";
    const cb = vi.fn();
    audio.onUnlock(cb);
    audio.dispose();
    context.setState("running");
    expect(cb).not.toHaveBeenCalled();
  });
});
describe("channel gain", () => {
  it("builds a fader and a mute per channel when no gain is set", () => {
    // master, then sfx and music: fader and mute each.
    expect(context.gains).toHaveLength(5);
    const [master, fader, mute] = context.gains;
    expect(fader!.connections).toEqual([mute]);
    expect(mute!.connections).toEqual([master]);
    audio.setChannelGain("sfx", 1);
    expect(context.gains).toHaveLength(5);
    expect(audio.getDiagnostics().channels[0]!.gain).toBe(1);
  });
  it("puts a configured gain between the fader and the mute", () => {
    const manager = new AudioManager(new FakeAudioContext().asContext(), {
      channels: { voice: { volume: 0.5, gain: 4 } },
    });
    const ctx = (manager as unknown as { context: FakeAudioContext }).context;
    const [, , , , , fader, mute, trim] = ctx.gains;
    expect(fader!.connections).toEqual([trim]);
    expect(trim!.connections).toEqual([mute]);
    expect(trim!.gain.value).toBe(4);
    expect(manager.getChannelGain("voice")).toBe(4);
    expect(manager.getChannelVolume("voice")).toBe(0.5);
    expect(
      manager.getDiagnostics().channels.find((c) => c.name === "voice")?.gain,
    ).toBe(4);
  });
  it("ramps gain on the audio clock and keeps volume separate", () => {
    audio.setChannelGain("music", 2, { at: 1, duration: 2 });
    const trim = context.gains[5]!;
    expect(context.gains[3]!.connections).toEqual([trim]);
    expect(trim.gain.events[0]).toEqual({ kind: "set", value: 1, time: 0 });
    expect(trim.gain.events.at(-1)).toEqual({
      kind: "linear",
      value: 2,
      time: 3,
    });
    context.currentTime = 2;
    expect(audio.getChannelGain("music")).toBeCloseTo(1.5);
    expect(audio.getChannelVolume("music")).toBe(0.7);
    expect(audio.getChannelGain("missing")).toBe(1);
    expect(audio.getChannelNames()).not.toContain("missing");
  });
  it("holds gain automation while the channel is paused", () => {
    audio.setChannelGain("music", 3, { duration: 2 });
    context.currentTime = 1;
    audio.pauseChannel("music");
    context.currentTime = 5;
    expect(audio.getChannelGain("music")).toBeCloseTo(2);
    audio.resumeChannel("music");
    context.currentTime = 5.5;
    expect(audio.getChannelGain("music")).toBeCloseTo(2.5);
    expect(context.gains[5]!.gain.events.at(-1)).toEqual({
      kind: "linear",
      value: 3,
      time: 6,
    });
  });
  it("multiplies master volume by the master gain", () => {
    const ctx = new FakeAudioContext();
    const manager = new AudioManager(ctx.asContext(), {
      masterVolume: 0.5,
      master: { gain: 4 },
    });
    expect(ctx.gains[0]!.gain.value).toBe(2);
    manager.masterVolume = 0.25;
    expect(ctx.gains[0]!.gain.value).toBe(1);
    expect(manager.masterVolume).toBe(0.25);
  });
  it("rejects gains outside 0 to 16 before creating anything", () => {
    for (const gain of [-0.1, 16.5, NaN, Infinity]) {
      expect(() => audio.createChannel("bad", { gain })).toThrow(
        `AudioManager.createChannel: gain must be a finite number from 0 to 16, got ${gain}.`,
      );
      expect(() => audio.setChannelGain("other", gain)).toThrow(
        "AudioManager.setChannelGain: gain must",
      );
      expect(
        () =>
          new AudioManager(new FakeAudioContext().asContext(), {
            channels: { bad: { gain } },
          }),
      ).toThrow("AudioManager channel bad: gain must");
      expect(
        () =>
          new AudioManager(new FakeAudioContext().asContext(), {
            master: { gain },
          }),
      ).toThrow("AudioManager.master: gain must");
    }
    expect(audio.getChannelNames()).toEqual(["sfx", "music"]);
    expect(context.gains).toHaveLength(5);
  });
  it("rejects an exponential ramp from or to 0 before creating anything", () => {
    for (const call of [
      () =>
        audio.setChannelGain("fresh", 0, { duration: 1, curve: "exponential" }),
      () =>
        audio.setChannelVolume("fresh", 0, {
          duration: 1,
          curve: "exponential",
        }),
    ])
      expect(call).toThrow(
        "an exponential ramp needs positive start and target values, got 1 to 0.",
      );
    audio.setChannelVolume("music", 0);
    expect(() =>
      audio.setChannelVolume("music", 1, { duration: 1, curve: "exponential" }),
    ).toThrow("AudioManager.setChannelVolume: an exponential ramp");
    expect(audio.getChannelNames()).toEqual(["sfx", "music"]);
    expect(context.gains).toHaveLength(5);
  });
  it("disconnects the gain node with its channel", () => {
    audio.createChannel("voice", { gain: 2 });
    const trim = context.gains.at(-1)!;
    audio.removeChannel("voice");
    expect(trim.disconnected).toBe(true);
  });
});
describe("levels and latency", () => {
  it("converts between decibels and linear gain", () => {
    expect(dbToGain(0)).toBe(1);
    expect(dbToGain(-6)).toBeCloseTo(0.501, 3);
    expect(dbToGain(24)).toBeCloseTo(15.85, 2);
    expect(dbToGain(-Infinity)).toBe(0);
    expect(gainToDb(1)).toBe(0);
    expect(gainToDb(0.5)).toBeCloseTo(-6.02, 2);
    expect(gainToDb(0)).toBe(-Infinity);
    expect(gainToDb(dbToGain(-12))).toBeCloseTo(-12);
    expect(() => dbToGain(NaN)).toThrow("dbToGain: db must");
    expect(() => dbToGain(Infinity)).toThrow("got Infinity");
    expect(() => dbToGain(7000)).toThrow(
      "dbToGain: db must give a finite gain, got 7000.",
    );
    expect(() => gainToDb(-1)).toThrow("gainToDb: gain must");
    expect(() => gainToDb(NaN)).toThrow("got NaN");
  });
  it("reports the context's output latency, else its base latency, else 0", () => {
    expect(audio.outputLatency).toBe(0);
    const ctx = context as unknown as {
      outputLatency?: number;
      baseLatency?: number;
    };
    ctx.baseLatency = 0.01;
    expect(audio.outputLatency).toBe(0.01);
    ctx.outputLatency = 0.04;
    expect(audio.outputLatency).toBe(0.04);
  });
});
describe("channel time", () => {
  it("removes a channel's paused time, its own and its parents', from the clock", () => {
    context.currentTime = 1;
    audio.createChannel("world");
    audio.createChannel("steps", { parent: "world" });
    context.currentTime = 3;
    expect(audio.channelTime("steps")).toBe(3);
    audio.pauseChannel("world");
    context.currentTime = 5;
    // The pause in progress counts.
    expect(audio.channelTime("steps")).toBe(3);
    audio.pauseChannel("steps");
    context.currentTime = 6;
    audio.resumeChannel("world");
    // Still held by its own pause.
    context.currentTime = 7;
    expect(audio.channelTime("steps")).toBe(3);
    expect(audio.channelTime("world")).toBe(4);
    audio.resumeChannel("steps");
    context.currentTime = 8.5;
    expect(audio.channelTime("steps")).toBe(4.5);
    expect(audio.channelTime("world")).toBe(5.5);
  });
  it("never goes backwards for a name when the channel is recreated", () => {
    audio.createChannel("ui");
    context.currentTime = 2;
    audio.pauseChannel("ui");
    context.currentTime = 10;
    audio.resumeChannel("ui");
    context.currentTime = 12;
    const before = audio.channelTime("ui");
    expect(before).toBe(4);
    audio.removeChannel("ui");
    audio.createChannel("ui");
    expect(audio.channelTime("ui")).toBe(12);
    expect(audio.channelTime("ui")).toBeGreaterThanOrEqual(before);
  });
  it("reads the audio clock for an unknown channel without creating it", () => {
    context.currentTime = 4;
    expect(audio.channelTime("nowhere")).toBe(4);
    expect(audio.getChannelNames()).not.toContain("nowhere");
  });
});
describe("channel voice count", () => {
  it("counts a channel's and its children's sounds until each ends", () => {
    audio.createChannel("world");
    audio.createChannel("steps", { parent: "world" });
    expect(audio.channelVoiceCount("world")).toBe(0);
    const near = audio.play("tone", { channel: "world" });
    const step = audio.play("tone", { channel: "steps", at: 5 });
    expect(audio.channelVoiceCount("world")).toBe(2);
    expect(audio.channelVoiceCount("steps")).toBe(1);
    step.paused = true;
    expect(audio.channelVoiceCount("steps")).toBe(1);
    near.stop();
    step.stop();
    expect(audio.channelVoiceCount("world")).toBe(0);
  });
  it("reports 0 for an unknown channel without creating it", () => {
    expect(audio.channelVoiceCount("nowhere")).toBe(0);
    expect(audio.getChannelNames()).not.toContain("nowhere");
  });
});
