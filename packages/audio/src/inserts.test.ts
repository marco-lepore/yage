import { beforeEach, describe, expect, it } from "vitest";
import { AudioManager } from "./AudioManager.js";
import { clearRegisteredSounds, registerSound } from "./assets.js";
import { FakeAudioContext, fakeBuffer } from "./test-helpers.js";
import type { FakeNode } from "./test-helpers.js";
import { compressorMakeupGain, compressorTrim } from "./internal/inserts.js";
import { dbToGain } from "./levels.js";
import type { ChannelInsert } from "./types.js";

let context: FakeAudioContext;
let audio: AudioManager;
const fresh = (config = {}): AudioManager =>
  new AudioManager(context.asContext(), config);
beforeEach(() => {
  clearRegisteredSounds();
  registerSound("tone", fakeBuffer());
  context = new FakeAudioContext();
  audio = fresh({
    channels: {
      music: {
        volume: 0.7,
        inserts: [
          { id: "muffle", type: "filter", kind: "lowpass", frequency: 18000 },
          { id: "glue", type: "compressor", threshold: -18, ratio: 3 },
        ],
      },
    },
  });
});
/** The gain node a voice plays into: the last one created for it. */
const voiceOutput = (): FakeNode => context.gains.at(-1)!;

describe("insert chains", () => {
  it("routes voices and child channels through the inserts before the fader", () => {
    const [filter] = context.filters;
    const [compressor] = context.compressors;
    // master, sfx fader+mute, music fader+mute, compressor trim
    const [master, , , fader, mute, trim] = context.gains;
    expect(filter!.type).toBe("lowpass");
    expect(filter!.frequency.value).toBe(18000);
    expect(filter!.connections).toEqual([compressor]);
    expect(compressor!.connections).toEqual([trim]);
    expect(trim!.connections).toEqual([fader]);
    expect(fader!.connections).toEqual([mute]);
    expect(mute!.connections).toEqual([master]);
    audio.play("tone", { channel: "music" });
    expect(voiceOutput().connections).toEqual([filter]);
    audio.createChannel("stem", { parent: "music" });
    expect(context.gains.at(-1)!.connections).toEqual([filter]);
  });
  it("puts master inserts before the master volume", () => {
    context = new FakeAudioContext();
    fresh({
      master: {
        inserts: [
          {
            id: "limiter",
            type: "compressor",
            threshold: -1,
            ratio: 20,
            knee: 0,
            attack: 0.001,
          },
        ],
      },
    });
    const [master, trim, , sfxMute] = context.gains;
    const [limiter] = context.compressors;
    expect(master!.connections).toEqual([context.destination]);
    expect(limiter!.connections).toEqual([trim]);
    expect(trim!.connections).toEqual([master]);
    expect(sfxMute!.connections).toEqual([limiter]);
  });
  it("creates no filter or compressor nodes when none are configured", () => {
    context = new FakeAudioContext();
    fresh();
    expect(context.filters).toHaveLength(0);
    expect(context.compressors).toHaveLength(0);
    expect(context.gains).toHaveLength(5);
  });
});

describe("compressor makeup", () => {
  it("cancels the automatic makeup gain and adds the explicit makeup", () => {
    const trim = context.gains[5]!;
    expect(trim.gain.value).toBeCloseTo(1 / compressorMakeupGain(-18, 30, 3));
    expect(compressorTrim(-18, 30, 3, 6)).toBeCloseTo(
      dbToGain(6) / compressorMakeupGain(-18, 30, 3),
    );
  });
  it("adds no makeup without compression and more as the threshold drops", () => {
    expect(compressorMakeupGain(0, 0, 4)).toBeCloseTo(1);
    expect(compressorMakeupGain(-24, 30, 1)).toBeCloseTo(1, 1);
    const gentle = compressorMakeupGain(-12, 6, 4);
    const hard = compressorMakeupGain(-36, 6, 4);
    expect(gentle).toBeGreaterThan(1);
    expect(hard).toBeGreaterThan(gentle);
  });
});

describe("setInsert", () => {
  it("ramps filter settings on the audio clock", () => {
    audio.setInsert(
      "music",
      "muffle",
      { frequency: 600, q: 2 },
      { at: 1, duration: 0.5, curve: "exponential" },
    );
    const filter = context.filters[0]!;
    expect(filter.frequency.events.at(-1)).toEqual({
      kind: "exponential",
      value: 600,
      time: 1.5,
    });
    expect(filter.Q.events.at(-1)).toEqual({
      kind: "exponential",
      value: 2,
      time: 1.5,
    });
  });
  it("steps compressor settings and recomputes the makeup trim", () => {
    audio.setInsert(
      "music",
      "glue",
      { threshold: -30, makeupDb: 3 },
      { at: 2 },
    );
    const compressor = context.compressors[0]!;
    expect(compressor.threshold.events.at(-1)).toEqual({
      kind: "set",
      value: -30,
      time: 2,
    });
    expect(context.gains[5]!.gain.events.at(-1)).toEqual({
      kind: "set",
      value: compressorTrim(-30, 30, 3, 3),
      time: 2,
    });
  });
  it("keeps the makeup trim in step with every later compressor change", () => {
    audio.setInsert("music", "glue", { threshold: -30 }, { at: 5 });
    audio.setInsert("music", "glue", { makeupDb: 3 }, { at: 2 });
    const trim = context.gains[5]!.gain.events;
    expect(trim.filter((e) => e.time === 2).at(-1)?.value).toBeCloseTo(
      compressorTrim(-18, 30, 3, 3),
    );
    expect(trim.filter((e) => e.time === 5).at(-1)?.value).toBeCloseTo(
      compressorTrim(-30, 30, 3, 3),
    );
  });
  it("rejects inherited object keys as settings", () => {
    const filter = context.filters[0]!;
    const before = filter.frequency.events.length;
    expect(() =>
      audio.setInsert("music", "muffle", { toString: 3 } as never),
    ).toThrow('filter insert "muffle" has no setting "toString"');
    expect(() =>
      audio.setInsert("music", "glue", { constructor: 3 } as never),
    ).toThrow('compressor insert "glue" has no setting "constructor"');
    expect(() =>
      audio.createChannel("bad", {
        inserts: [
          {
            id: "lp",
            type: "filter",
            kind: "lowpass",
            frequency: 500,
            toString: 3,
          } as never,
        ],
      }),
    ).toThrow('filter insert "lp" has no setting "toString"');
    expect(filter.frequency.events).toHaveLength(before);
  });
  it("applies only the settings it validated: own properties", () => {
    const filter = context.filters[0]!;
    const before = filter.frequency.events.length;
    const values = Object.create({ q: NaN }) as { frequency?: number };
    values.frequency = 500;
    audio.setInsert("music", "muffle", values);
    expect(filter.frequency.events.at(-1)).toMatchObject({ value: 500 });
    expect(filter.frequency.events.length).toBeGreaterThan(before);
    expect(filter.Q.value).toBe(1);
    const inherited = Object.create({ frequency: 3 }) as object;
    context.currentTime = 1;
    audio.setInsert("music", "muffle", inherited);
    expect(filter.frequency.events.at(-1)).toMatchObject({ value: 500 });
    const config = Object.create({ q: NaN }) as Record<string, unknown>;
    Object.assign(config, {
      id: "lp",
      type: "filter",
      kind: "lowpass",
      frequency: 300,
    });
    audio.createChannel("own", { inserts: [config as never] });
    expect(context.filters.at(-1)!.Q.value).toBe(1);
  });
  it("rejects a configuration object as settings before changing anything", () => {
    const filter = context.filters[0]!;
    const before = filter.frequency.events.length;
    expect(() =>
      audio.setInsert("music", "muffle", {
        frequency: 500,
        id: "muffle",
        type: "filter",
        kind: "lowpass",
      } as never),
    ).toThrow('filter insert "muffle" has no setting "id"');
    expect(filter.frequency.events).toHaveLength(before);
  });
  it("holds insert automation while the channel is paused", () => {
    audio.setInsert("music", "muffle", { frequency: 1000 }, { duration: 2 });
    context.currentTime = 1;
    audio.pauseChannel("music");
    const filter = context.filters[0]!;
    expect(filter.frequency.events.at(-1)?.kind).toBe("set");
    context.currentTime = 4;
    audio.resumeChannel("music");
    expect(filter.frequency.events.at(-1)).toEqual({
      kind: "linear",
      value: 1000,
      time: 5,
    });
  });
  it("changes master inserts with setMasterInsert", () => {
    context = new FakeAudioContext();
    const manager = fresh({
      master: {
        inserts: [
          { id: "tone", type: "filter", kind: "highshelf", frequency: 8000 },
        ],
      },
    });
    manager.setMasterInsert("tone", { gainDb: -6 });
    expect(context.filters[0]!.gain.value).toBe(-6);
  });
  it("rejects unknown targets, settings and ranges before changing anything", () => {
    const filter = context.filters[0]!;
    const before = filter.frequency.events.length;
    expect(() => audio.setInsert("missing", "muffle", {})).toThrow(
      'AudioManager.setInsert: unknown channel "missing".',
    );
    expect(audio.getChannelNames()).not.toContain("missing");
    expect(() => audio.setInsert("music", "nope", {})).toThrow(
      'AudioManager.setInsert: unknown insert "nope".',
    );
    expect(() => audio.setInsert("music", "muffle", { threshold: -3 })).toThrow(
      'filter insert "muffle" has no setting "threshold"',
    );
    expect(() =>
      audio.setInsert("music", "muffle", { frequency: 30000 }),
    ).toThrow("frequency must be a finite number from 0 to 22050, got 30000");
    expect(() => audio.setInsert("music", "muffle", { q: NaN })).toThrow(
      "got NaN",
    );
    expect(() =>
      audio.setInsert("music", "glue", { ratio: 4 }, { duration: 1 }),
    ).toThrow("compressor settings step, so duration must be 0, got 1");
    expect(() => audio.setMasterInsert("nope", {})).toThrow(
      'AudioManager.setMasterInsert: unknown insert "nope".',
    );
    expect(() =>
      audio.setInsert(
        "music",
        "muffle",
        { frequency: 500, gainDb: -3 },
        { duration: 1, curve: "exponential" },
      ),
    ).toThrow(
      "an exponential ramp needs positive start and target values, got 0 to -3",
    );
    expect(filter.frequency.events).toHaveLength(before);
    expect(context.compressors[0]!.ratio.value).toBe(3);
  });
});

describe("insert validation", () => {
  const cases: Array<[ChannelInsert[], string]> = [
    [
      [
        { id: "a", type: "filter", kind: "lowpass", frequency: 100 },
        { id: "a", type: "filter", kind: "lowpass", frequency: 100 },
      ],
      'duplicate insert id "a"',
    ],
    [
      [{ id: "", type: "filter", kind: "lowpass", frequency: 100 }],
      "insert id must be a non-empty string",
    ],
    [
      [{ id: "a", type: "filter", kind: "comb" as "lowpass", frequency: 100 }],
      "kind must be one of",
    ],
    [
      [{ id: "a", type: "filter", kind: "lowpass" } as ChannelInsert],
      'filter insert "a" needs frequency',
    ],
    [
      [{ id: "a", type: "compressor", threshold: 3, ratio: 2 }],
      "threshold must be a finite number from -100 to 0, got 3",
    ],
    [
      [{ id: "a", type: "compressor", threshold: -3, ratio: 2, attack: -1 }],
      "attack must be a finite number from 0 to 1, got -1",
    ],
    [
      [{ id: "a", type: "reverb" } as unknown as ChannelInsert],
      'insert "a" type must be',
    ],
  ];
  it("reads each configured insert setting once", () => {
    const flaky = (values: number[]) => {
      const insert = { id: "lp", type: "filter", kind: "lowpass" };
      Object.defineProperty(insert, "frequency", {
        enumerable: true,
        get: () => values.shift() ?? NaN,
      });
      return insert as unknown as ChannelInsert;
    };
    const ctx = new FakeAudioContext();
    const manager = new AudioManager(ctx.asContext(), {
      channels: { a: { inserts: [flaky([500, NaN])] } },
    });
    expect(ctx.filters[0]!.frequency.value).toBe(500);
    expect(manager.getChannelNames()).toContain("a");
    const bad = new FakeAudioContext();
    expect(
      () =>
        new AudioManager(bad.asContext(), {
          channels: { a: { inserts: [flaky([NaN, 500])] } },
        }),
    ).toThrow(
      'AudioManager channel a: filter insert "lp": frequency must be a finite number',
    );
    expect(bad.gains).toHaveLength(0);
    expect(bad.filters).toHaveLength(0);
  });
  it("throws an authored error before creating any node", () => {
    for (const [inserts, message] of cases) {
      const ctx = new FakeAudioContext();
      expect(
        () =>
          new AudioManager(ctx.asContext(), { channels: { a: { inserts } } }),
      ).toThrow(`AudioManager channel a: `);
      expect(
        () =>
          new AudioManager(ctx.asContext(), { channels: { a: { inserts } } }),
      ).toThrow(message);
      expect(
        () => new AudioManager(ctx.asContext(), { master: { inserts } }),
      ).toThrow(`AudioManager.master: `);
      expect(ctx.gains).toHaveLength(0);
      expect(() => audio.createChannel("bad", { inserts })).toThrow(message);
    }
    expect(audio.getChannelNames()).not.toContain("bad");
    expect(context.filters).toHaveLength(1);
  });
});

describe("insert diagnostics and disposal", () => {
  it("lists inserts with the compressor's gain reduction", () => {
    context.compressors[0]!.reduction = -4.5;
    const music = audio
      .getDiagnostics()
      .channels.find((c) => c.name === "music")!;
    expect(music.inserts).toEqual([
      { id: "muffle", type: "filter" },
      { id: "glue", type: "compressor", reduction: -4.5 },
    ]);
    expect(audio.getDiagnostics().master).toEqual({
      volume: 1,
      gain: 1,
      inserts: [],
    });
  });
  it("disconnects insert nodes with the channel and the manager", () => {
    audio.removeChannel("music");
    expect(context.filters[0]!.disconnected).toBe(true);
    expect(context.compressors[0]!.disconnected).toBe(true);
    context = new FakeAudioContext();
    const manager = fresh({
      master: {
        inserts: [
          { id: "lp", type: "filter", kind: "lowpass", frequency: 500 },
        ],
      },
    });
    manager.dispose();
    expect(context.filters[0]!.disconnected).toBe(true);
  });
});
