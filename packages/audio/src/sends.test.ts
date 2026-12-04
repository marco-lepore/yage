import { beforeEach, describe, expect, it } from "vitest";
import { AudioManager } from "./AudioManager.js";
import { clearRegisteredSounds, registerSound } from "./assets.js";
import { FakeAudioContext, fakeBuffer } from "./test-helpers.js";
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
    expect(inputOf(audio, "reverb")).toBe(
      context.gains.find((g) => g.connections.includes(context.convolvers[0]!)),
    );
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
  it("loads its impulse into one of two convolvers", () => {
    const audio = room();
    const [a, b] = context.convolvers;
    expect(a!.buffer?.duration).toBe(1);
    expect(b!.buffer).toBeNull();
    expect(
      audio.getDiagnostics().channels.find((c) => c.name === "reverb")!.inserts,
    ).toEqual([{ id: "room", type: "convolver", impulse: "hall" }]);
  });
  it("crossfades to a new impulse on the idle convolver", () => {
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
    const wetA = a!.connections[0]!;
    const wetB = b!.connections[0]!;
    expect(wetA.gain.events.at(-1)).toEqual({
      kind: "linear",
      value: 0,
      time: 1.5,
    });
    expect(wetB.gain.events.at(-1)).toEqual({
      kind: "linear",
      value: 1,
      time: 1.5,
    });
    audio.setInsert("reverb", "room", { impulse: "hall" }, { duration: 0.5 });
    expect(wetA.gain.events.at(-1)).toEqual({
      kind: "linear",
      value: 1,
      time: 0.5,
    });
    expect(
      audio.getDiagnostics().channels.find((c) => c.name === "reverb")!
        .inserts[0]!.impulse,
    ).toBe("hall");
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
    registerSound("odd", {
      ...fakeBuffer(1),
      sampleRate: 48000,
      duration: 1,
    } as AudioBuffer);
    const audio = room();
    expect(() => audio.setInsert("reverb", "room", { impulse: "odd" })).toThrow(
      'impulse "odd" must be at the context sample rate 44100, got 48000',
    );
    expect(() =>
      audio.setInsert("reverb", "room", { frequency: 3 } as never),
    ).toThrow('convolver insert "room" has no setting "frequency"');
    expect(context.convolvers[1]!.buffer).toBeNull();
  });
});
