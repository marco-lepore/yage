import { beforeEach, describe, expect, it } from "vitest";
import { AudioManager } from "./AudioManager.js";
import { clearRegisteredSounds, registerSound } from "./assets.js";
import {
  FakeAudioBuffer,
  FakeAudioContext,
  fakeBuffer,
} from "./test-helpers.js";
import type { FakeNode } from "./test-helpers.js";
import type { AudioConfig } from "./types.js";

let context: FakeAudioContext;
const fresh = (config: AudioConfig = {}): AudioManager =>
  new AudioManager(context.asContext(), config);
beforeEach(() => {
  clearRegisteredSounds();
  registerSound("tone", fakeBuffer());
  registerSound("hall", fakeBuffer(1));
  registerSound("cave", fakeBuffer(1.5));
  context = new FakeAudioContext();
});
/** The mute node of a channel: the node its sends hang from. */
const muteOf = (audio: AudioManager, name: string): FakeNode =>
  (
    audio as unknown as {
      _channels: Map<string, { mute: FakeNode; input: FakeNode }>;
    }
  )._channels.get(name)!.mute;
const inputOf = (audio: AudioManager, name: string): FakeNode =>
  (
    audio as unknown as {
      _channels: Map<string, { mute: FakeNode; input: FakeNode }>;
    }
  )._channels.get(name)!.input;

describe("sends", () => {
  it("sends post-fader into the target's input, including targets configured later", () => {
    const audio = fresh({
      channels: {
        sfx: { sends: { reverb: 0.5 } },
        reverb: { inserts: [{ id: "room", type: "convolver" }] },
      },
    });
    const send = muteOf(audio, "sfx").connections[1]!;
    expect(send.gain.value).toBe(0.5);
    expect(send.connections).toEqual([inputOf(audio, "reverb")]);
    expect(audio.getChannelSend("sfx", "reverb")).toBe(0.5);
    expect(
      audio.getDiagnostics().channels.find((c) => c.name === "sfx")!.sends,
    ).toEqual({ reverb: 0.5 });
  });
  it("creates no send nodes without sends or for a zero level", () => {
    const audio = fresh();
    const count = context.gains.length;
    audio.setChannelSend("sfx", "music", 0);
    expect(context.gains).toHaveLength(count);
    expect(audio.getChannelSend("sfx", "music")).toBe(0);
    expect(audio.getDiagnostics().channels[0]!.sends).toEqual({});
  });
  it("ramps a send on the audio clock and holds it while paused", () => {
    const audio = fresh({ channels: { reverb: {} } });
    audio.setChannelSend("music", "reverb", 2, { duration: 2 });
    const send = muteOf(audio, "music").connections[1]!;
    expect(send.gain.events.at(-1)).toEqual({
      kind: "linear",
      value: 2,
      time: 2,
    });
    context.currentTime = 1;
    audio.pauseChannel("music");
    context.currentTime = 3;
    expect(audio.getChannelSend("music", "reverb")).toBeCloseTo(1);
    audio.resumeChannel("music");
    expect(send.gain.events.at(-1)).toEqual({
      kind: "linear",
      value: 2,
      time: 4,
    });
  });
  it("rejects unknown targets, levels and feedback before creating anything", () => {
    const audio = fresh({
      channels: { reverb: { sends: { delay: 1 } }, delay: {} },
    });
    audio.createChannel("stem", { parent: "music" });
    const count = context.gains.length;
    expect(() => audio.setChannelSend("sfx", "nope", 1)).toThrow(
      'AudioManager.setChannelSend: unknown target channel "nope".',
    );
    expect(() => audio.setChannelSend("sfx", "reverb", 5)).toThrow(
      "AudioManager.setChannelSend: level must be a finite number from 0 to 4, got 5.",
    );
    expect(() => audio.setChannelSend("delay", "reverb", 1)).toThrow(
      'a send from "delay" to "reverb" would feed "delay" back into itself',
    );
    expect(() => audio.setChannelSend("music", "stem", 1)).toThrow(
      "back into itself",
    );
    expect(() => audio.setChannelSend("sfx", "sfx", 1)).toThrow(
      "back into itself",
    );
    expect(() => audio.createChannel("bad", { sends: { nope: 1 } })).toThrow(
      'AudioManager.createChannel: send to unknown channel "nope".',
    );
    expect(() => audio.createChannel("bad", { sends: { sfx: NaN } })).toThrow(
      'send to "sfx" must be a finite number from 0 to 4, got NaN',
    );
    expect(() =>
      audio.setChannelSend("sfx", "reverb", 1, {
        duration: 1,
        curve: "exponential",
      }),
    ).toThrow(
      "an exponential ramp needs positive start and target values, got 0 to 1",
    );
    expect(context.gains).toHaveLength(count);
    expect(audio.getChannelNames()).not.toContain("bad");
  });
  it("rejects a configured cycle and an unknown configured target before any node", () => {
    expect(() =>
      fresh({ channels: { a: { sends: { b: 1 } }, b: { sends: { a: 1 } } } }),
    ).toThrow("AudioManager: channel sends form a cycle: a -> b -> a.");
    expect(() =>
      fresh({
        channels: { a: { parent: "music" }, music: { sends: { a: 1 } } },
      }),
    ).toThrow("form a cycle");
    expect(() => fresh({ channels: { a: { sends: { b: 1 } } } })).toThrow(
      'AudioManager channel a: send to unknown channel "b".',
    );
    expect(context.gains).toHaveLength(0);
  });
  it("disconnects sends with their source and their target", () => {
    const audio = fresh({
      channels: {
        reverb: {},
        a: { sends: { reverb: 1 } },
        b: { sends: { reverb: 1 } },
      },
    });
    const fromA = muteOf(audio, "a").connections[1]!;
    const fromB = muteOf(audio, "b").connections[1]!;
    audio.removeChannel("a");
    expect(fromA.disconnected).toBe(true);
    audio.removeChannel("reverb");
    expect(fromB.disconnected).toBe(true);
    expect(muteOf(audio, "b").connections).not.toContain(fromB);
    expect(audio.getChannelSend("b", "reverb")).toBe(0);
  });
});

describe("convolver insert", () => {
  const room = (): AudioManager =>
    fresh({
      channels: {
        reverb: {
          inserts: [{ id: "room", type: "convolver", impulse: "hall" }],
        },
      },
    });
  const roomOf = (audio: AudioManager) =>
    audio.getDiagnostics().channels.find((c) => c.name === "reverb")!
      .inserts[0]!;
  it("loads its impulse into a convolver; none without one", () => {
    const audio = room();
    expect(context.convolvers).toHaveLength(1);
    expect(context.convolvers[0]!.buffer?.duration).toBe(1);
    expect(roomOf(audio)).toEqual({
      id: "room",
      type: "convolver",
      impulse: "hall",
    });
    fresh({ channels: { dry: { inserts: [{ id: "r", type: "convolver" }] } } });
    expect(context.convolvers).toHaveLength(1);
  });
  it("crossfades to a new impulse on a new convolver", () => {
    const audio = room();
    audio.setInsert(
      "reverb",
      "room",
      { impulse: "cave" },
      { at: 1, duration: 0.5 },
    );
    const [a, b] = context.convolvers;
    expect(a!.buffer?.duration).toBe(1);
    expect(b!.buffer?.duration).toBe(1.5);
    expect(a!.connections[0]!.gain.events.at(-1)).toEqual({
      kind: "linear",
      value: 0,
      time: 1.5,
    });
    expect(b!.connections[0]!.gain.events.at(-1)).toEqual({
      kind: "linear",
      value: 1,
      time: 1.5,
    });
    expect(roomOf(audio).impulse).toBe("cave");
  });
  it("never replaces a buffer that is still to be heard", () => {
    const audio = room();
    audio.setInsert(
      "reverb",
      "room",
      { impulse: "cave" },
      { at: 1, duration: 0.5 },
    );
    audio.setInsert(
      "reverb",
      "room",
      { impulse: "hall" },
      { at: 3, duration: 0.5 },
    );
    const [a, b, c] = context.convolvers;
    expect([a, b, c].map((n) => n!.buffer?.duration)).toEqual([1, 1.5, 1]);
    expect(b!.connections[0]!.gain.events.at(-1)).toEqual({
      kind: "linear",
      value: 0,
      time: 3.5,
    });
    // Once both earlier impulses have faded out, the next change drops them.
    context.currentTime = 5;
    audio.setInsert("reverb", "room", { impulse: "cave" }, { duration: 0.5 });
    expect(a!.disconnected).toBe(true);
    expect(b!.disconnected).toBe(true);
    expect(c!.disconnected).toBe(false);
    expect(context.convolvers).toHaveLength(4);
  });
  it("books nothing for the impulse it is already fading to", () => {
    const audio = room();
    audio.setInsert(
      "reverb",
      "room",
      { impulse: "cave" },
      { at: 1, duration: 0.5 },
    );
    context.currentTime = 1.2;
    audio.setInsert("reverb", "room", { impulse: "cave" }, { duration: 0.5 });
    audio.setInsert("reverb", "room", { impulse: "cave" }, { duration: 0.5 });
    expect(context.convolvers).toHaveLength(2);
    expect(context.convolvers[1]!.connections[0]!.gain.events.at(-1)).toEqual({
      kind: "linear",
      value: 1,
      time: 1.5,
    });
  });
  it("disconnects faded-out convolvers on the next schedule update", () => {
    const audio = room();
    audio.setInsert("reverb", "room", { impulse: "cave" }, { duration: 0.5 });
    context.currentTime = 0.3;
    audio.updateSchedule();
    expect(context.convolvers[0]!.disconnected).toBe(false);
    context.currentTime = 1;
    audio.updateSchedule();
    expect(context.convolvers[0]!.disconnected).toBe(true);
    expect(context.convolvers[1]!.disconnected).toBe(false);
  });
  it("books an impulse again after a pause moved the earlier booking", () => {
    const audio = room();
    audio.setInsert("reverb", "room", { impulse: "cave" }, { at: 10 });
    audio.pauseChannel("reverb");
    context.currentTime = 20;
    audio.resumeChannel("reverb");
    audio.setInsert("reverb", "room", { impulse: "cave" });
    expect(context.convolvers).toHaveLength(3);
    expect(context.convolvers[2]!.connections[0]!.gain.events.at(-1)).toEqual({
      kind: "set",
      value: 1,
      time: 20,
    });
  });
  it("rejects an impulse with a channel count a convolver cannot take", () => {
    registerSound(
      "surround",
      new FakeAudioBuffer({
        numberOfChannels: 3,
        length: 44100,
        sampleRate: 44100,
      }).asBuffer(),
    );
    const audio = room();
    const hall = context.convolvers[0]!.connections[0]!;
    const events = hall.gain.events.length;
    expect(() =>
      audio.setInsert(
        "reverb",
        "room",
        { impulse: "surround" },
        { duration: 1 },
      ),
    ).toThrow(
      'AudioManager.setInsert: convolver insert "room" impulse "surround" must have 1, 2 or 4 channels, got 3.',
    );
    expect(hall.gain.events).toHaveLength(events);
    expect(context.convolvers).toHaveLength(1);
    expect(() =>
      fresh({
        channels: {
          wet: {
            inserts: [{ id: "r", type: "convolver", impulse: "surround" }],
          },
        },
      }),
    ).toThrow('impulse "surround" must have 1, 2 or 4 channels, got 3');
  });
  it("rejects an unregistered impulse or one at another sample rate", () => {
    expect(() =>
      fresh({
        channels: {
          reverb: {
            inserts: [{ id: "room", type: "convolver", impulse: "nope" }],
          },
        },
      }),
    ).toThrow('convolver insert "room" impulse "nope" is not registered');
    registerSound(
      "odd",
      new FakeAudioBuffer({ length: 48000, sampleRate: 48000 }).asBuffer(),
    );
    const audio = room();
    expect(() => audio.setInsert("reverb", "room", { impulse: "odd" })).toThrow(
      'impulse "odd" must be at the context sample rate 44100, got 48000',
    );
    expect(() =>
      audio.setInsert("reverb", "room", { frequency: 3 } as never),
    ).toThrow('convolver insert "room" has no setting "frequency"');
    expect(context.convolvers).toHaveLength(1);
  });
});

describe("configured send targets", () => {
  it("does not take inherited object keys for channels", () => {
    expect(() =>
      fresh({ channels: { a: { sends: { constructor: 1 } } } }),
    ).toThrow('AudioManager channel a: send to unknown channel "constructor".');
  });
});
