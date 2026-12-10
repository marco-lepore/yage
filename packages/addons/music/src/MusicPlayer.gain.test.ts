import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { AudioManager, registerSound, unregisterSound } from "@yagejs/audio";
import type { AudioPlayOptions, ChannelConfig } from "@yagejs/audio";
import { FakeAudioContext, fakeBuffer } from "@yagejs/audio/testing";
import { MusicPlayer } from "./MusicPlayer.js";
import { planMusic } from "./core/plan.js";
import type {
  MusicArrangedSong,
  MusicPatternSong,
  MusicSong,
} from "./core/types.js";

const SOUNDS = ["keys", "bass", "kick"];
let context: FakeAudioContext;
let audio: AudioManager;
/** Channel → parent, for every channel the manager was asked to create. */
let parents: Map<string, string | undefined>;
/** Every sound the manager was asked to play. */
let plays: Array<{ source: string; channel: string; volume: number }>;

beforeEach(() => {
  for (const alias of SOUNDS) registerSound(alias, fakeBuffer(2));
  context = new FakeAudioContext();
  audio = new AudioManager(context.asContext());
  parents = new Map();
  plays = [];
  const createChannel = audio.createChannel.bind(audio);
  audio.createChannel = (name: string, config: ChannelConfig = {}) => {
    createChannel(name, config);
    parents.set(name, config.parent);
  };
  const play = audio.play.bind(audio);
  audio.play = (source, options: AudioPlayOptions = {}) => {
    const handle = play(source, options);
    plays.push({
      source: typeof source === "string" ? source : source.path,
      channel: options.channel ?? "sfx",
      volume: options.volume ?? 1,
    });
    return handle;
  };
});
afterEach(() => {
  audio.dispose();
  for (const alias of SOUNDS) unregisterSound(alias);
});

/** A channel's volume times its gain, through every parent below `music`, at `time`. */
function channelLevel(channel: string, time: number): number {
  context.currentTime = time;
  let level = 1;
  for (
    let name: string | undefined = channel;
    name !== undefined && name !== "music";
    name = parents.get(name)
  )
    level *= audio.getChannelVolume(name) * audio.getChannelGain(name);
  return level;
}
/** The level a played sound reaches the `music` channel's output at. */
function level(played: (typeof plays)[number], time = 0): number {
  return played.volume * channelLevel(played.channel, time);
}
/** The song channel a played sound's channel belongs to. */
function songChannel(played: (typeof plays)[number]): string {
  let name = played.channel;
  while (parents.get(name) !== "music") name = parents.get(name)!;
  return name;
}
function tick(now: number): void {
  context.currentTime = now;
  audio.updateSchedule(now, now + audio.lookahead);
}

const pattern = (
  gain?: number,
  trackGain?: number,
  id = "pattern",
): MusicPatternSong => ({
  id,
  bpm: 120,
  ...(gain === undefined ? {} : { gain }),
  tracks: {
    keys: {
      source: "keys",
      ...(trackGain === undefined ? {} : { gain: trackGain }),
      notes: [{ beat: 0, note: 60 }],
    },
  },
});
/** Lead above 1, pad below, both through the `band` layer; bass on its own layer. */
const arranged = (): MusicArrangedSong => ({
  id: "arranged",
  bpm: 120,
  gain: 1.5,
  instruments: {
    lead: { samples: [{ source: "keys" }], gain: 4, velocityCurve: 2 },
    pad: { samples: [{ source: "keys" }], gain: 0.5 },
    bass: { samples: [{ source: "bass" }], gain: 2 },
  },
  layers: {
    band: { gain: 3, parameter: "intensity" },
    bass: { gain: 0.25 },
  },
  arrange: () => ({
    notes: [
      { beat: 0, instrument: "lead", layer: "band", velocity: 0.5 },
      { beat: 0, instrument: "pad", layer: "band", velocity: 0.8 },
      { beat: 0, instrument: "bass" },
      { beat: 0.25, instrument: "lead", layer: "band" },
      { beat: 0.25, instrument: "lead" },
    ],
  }),
});

describe("gains above 1", () => {
  it("plays a song with gain 2 twice as loud as one with gain 1", () => {
    const levels = [1, 2].map((gain) => {
      const player = new MusicPlayer(audio);
      player.play(pattern(gain), { at: 0 });
      const played = plays.at(-1)!;
      // The sound's own volume stays inside 0–1; the song's channel carries the gain.
      expect(played.volume).toBe(1);
      expect(audio.getChannelGain(songChannel(played))).toBe(gain);
      const result = level(played);
      player.dispose();
      return result;
    });
    expect(levels).toEqual([1, 2]);
  });
  it("plays a track with gain 3 three times as loud", () => {
    const player = new MusicPlayer(audio);
    player.play(pattern(1, 3), { at: 0 });
    const played = plays.at(-1)!;
    expect(played.volume).toBe(1);
    expect(audio.getChannelGain(played.channel)).toBe(3);
    expect(level(played)).toBe(3);
    player.dispose();
  });
  it("multiplies song, layer and instrument gains", () => {
    const player = new MusicPlayer(audio, { parameters: { intensity: 0.5 } });
    player.play(arranged(), { at: 0 });
    tick(0.05);
    expect(plays).toHaveLength(5);
    const [lead, pad, bass, loud, own] = plays as [
      (typeof plays)[number],
      (typeof plays)[number],
      (typeof plays)[number],
      (typeof plays)[number],
      (typeof plays)[number],
    ];
    // song 1.5 × layer 3 at half its parameter × instrument 4 × velocity 0.5².
    expect(lead.volume).toBeCloseTo(0.25);
    expect(level(lead)).toBeCloseTo(1.5 * 3 * 0.5 * 4 * 0.25);
    // An instrument gain below 1 stays in the sound's volume.
    expect(pad.volume).toBeCloseTo(0.4);
    expect(pad.channel).toBe(parents.get(lead.channel));
    expect(level(pad)).toBeCloseTo(1.5 * 3 * 0.5 * 0.5 * 0.8);
    expect(level(bass)).toBeCloseTo(1.5 * 0.25 * 2);
    // The same instrument on the same layer reuses its channel.
    expect(loud.channel).toBe(lead.channel);
    expect(level(loud)).toBeCloseTo(1.5 * 3 * 0.5 * 4);
    // On its own layer the instrument's gain applies once.
    expect(own.channel).not.toBe(lead.channel);
    expect(level(own)).toBeCloseTo(1.5 * 4);
    for (const played of plays) expect(played.volume).toBeLessThanOrEqual(1);
    // The parameter moves the layer's volume, not its gain.
    player.setParameter("intensity", 1, { duration: 0 });
    expect(level(lead, 0.06)).toBeCloseTo(1.5 * 3 * 4 * 0.25);
    expect(audio.getChannelGain(pad.channel)).toBe(3);
    expect(audio.getChannelVolume(pad.channel)).toBe(1);
    player.stop();
    for (const played of plays)
      expect(audio.getChannelNames()).not.toContain(played.channel);
    player.dispose();
  });
  it("keeps an instrument's channel apart from a layer of the same name", () => {
    const player = new MusicPlayer(audio);
    player.play(
      {
        instruments: { lead: { samples: [{ source: "keys" }], gain: 2 } },
        layers: { band: {}, "band/lead": { gain: 0.5 } },
        arrange: () => ({
          notes: [
            { beat: 0, instrument: "lead", layer: "band" },
            { beat: 0, instrument: "lead", layer: "band/lead" },
          ],
        }),
      },
      { at: 0 },
    );
    expect(plays.map((played) => level(played))).toEqual([2, 1]);
    expect(new Set(plays.map((played) => played.channel)).size).toBe(2);
    player.dispose();
  });
  it("brings a beat-quantized layer in at its gain", () => {
    const player = new MusicPlayer(audio, { parameters: { heat: 1 } });
    player.play(
      {
        bpm: 120,
        tracks: {
          keys: {
            source: "keys",
            gain: 3,
            parameter: "heat",
            on: 0.5,
            off: 0.25,
            notes: [{ beat: 0 }],
          },
        },
      },
      { at: 0 },
    );
    const played = plays.at(-1)!;
    expect(audio.getChannelVolume(played.channel)).toBe(1);
    expect(level(played)).toBe(3);
    // It leaves over two bars: the volume falls and the gain stays.
    player.setParameter("heat", 0, { duration: 0 });
    tick(0.45);
    expect(level(played, 0.5 + 2)).toBeCloseTo(1.5);
    expect(level(played, 0.5 + 4)).toBeCloseTo(0);
    expect(audio.getChannelGain(played.channel)).toBe(3);
    player.dispose();
  });
  it("fades a song in to its gain", () => {
    const player = new MusicPlayer(audio);
    player.play(pattern(4), { at: 1, fade: 2 });
    tick(0.95);
    const played = plays.at(-1)!;
    expect(level(played, 1)).toBe(0);
    expect(level(played, 2)).toBeCloseTo(2);
    expect(level(played, 3)).toBeCloseTo(4);
    expect(level(played, 5)).toBeCloseTo(4);
    player.dispose();
  });
  it("crossfades between songs with gains above 1 at their own levels", () => {
    const player = new MusicPlayer(audio);
    player.play(pattern(2, 3, "first"), { at: 0 });
    const first = plays.at(-1)!;
    tick(0.5);
    const at = player.transition(pattern(4, 1.5, "second"), { fade: 1 });
    expect(at).toBe(2);
    tick(at - 0.05);
    const second = plays.at(-1)!;
    expect(songChannel(second)).not.toBe(songChannel(first));
    // Before the change the first song is at 2 × 3 and the second is silent.
    expect(level(first, at)).toBeCloseTo(6);
    expect(level(second, at)).toBeCloseTo(0);
    expect(level(first, at + 0.5)).toBeCloseTo(3);
    expect(level(second, at + 0.5)).toBeCloseTo(3);
    expect(level(first, at + 1)).toBeCloseTo(0);
    // After it the second song is at 4 × 1.5.
    expect(level(second, at + 1)).toBeCloseTo(6);
    for (const played of [first, second]) {
      expect(played.volume).toBe(1);
      expect(audio.getChannelGain(played.channel)).toBeGreaterThan(1);
    }
    expect(audio.getChannelGain(songChannel(first))).toBe(2);
    expect(audio.getChannelGain(songChannel(second))).toBe(4);
    player.dispose();
  });
  it("ducks a song with a gain above 1 from its level", () => {
    const player = new MusicPlayer(audio);
    player.play(pattern(2), { at: 0 });
    const played = plays.at(-1)!;
    tick(0.05);
    player.phrase([{ beat: 0, instrument: "keys" }], {
      duck: { amountDb: -6, attack: 0 },
    });
    context.currentTime = 0.6;
    const channel = audio
      .getDiagnostics()
      .channels.find((c) => c.name === songChannel(played))!;
    expect(channel.gain).toBe(2);
    expect(channel.volume).toBe(1);
    expect(channel.ducks[0]!.gain).toBeCloseTo(10 ** (-6 / 20));
    player.dispose();
  });
  it("plays a phrase instrument with gain above 1 through a channel it removes", () => {
    const player = new MusicPlayer(audio);
    const phrase = player.phrase(
      [
        { beat: 0, instrument: "bell", velocity: 0.5 },
        { beat: 1, instrument: "bell" },
        { beat: 0, instrument: "soft" },
      ],
      {
        instruments: {
          bell: { samples: [{ source: "keys" }], gain: 8 },
          soft: { samples: [{ source: "keys" }], gain: 0.5 },
        },
      },
    );
    const [bell, soft, second] = plays as [
      (typeof plays)[number],
      (typeof plays)[number],
      (typeof plays)[number],
    ];
    expect(parents.get(bell.channel)).toBe("music");
    expect(audio.getChannelGain(bell.channel)).toBe(8);
    expect(bell.volume).toBe(0.5);
    expect(level(bell)).toBe(4);
    expect(second.channel).toBe(bell.channel);
    expect(soft.channel).toBe("music");
    expect(soft.volume).toBe(0.5);
    phrase.stop();
    expect(audio.getChannelNames()).not.toContain(bell.channel);
    // stopPhrases and dispose remove a later phrase's channel too.
    player.phrase([{ beat: 0, instrument: "bell" }], {
      instruments: { bell: { samples: [{ source: "keys" }], gain: 2 } },
    });
    const later = plays.at(-1)!.channel;
    expect(audio.getChannelNames()).toContain(later);
    player.dispose();
    expect(audio.getChannelNames()).not.toContain(later);
  });
});

describe("gain limits", () => {
  const withInstrumentGain = (gain: number): MusicSong => ({
    instruments: { lead: { samples: [{ source: "keys" }], gain } },
    arrange: () => ({ notes: [] }),
  });
  const withLayerGain = (gain: number): MusicSong => ({
    instruments: { lead: { samples: [{ source: "keys" }] } },
    layers: { lead: { gain } },
    arrange: () => ({ notes: [] }),
  });
  const cases: Array<[string, (gain: number) => MusicSong]> = [
    ["MusicSong.gain", (gain) => pattern(gain)],
    ["MusicTrack keys.gain", (gain) => pattern(1, gain)],
    ["MusicLayer lead.gain", withLayerGain],
    ["MusicInstrument lead.gain", withInstrumentGain],
  ];
  it("accepts every gain from 0 to 16", () => {
    for (const [, build] of cases)
      for (const gain of [0, 1, 16])
        expect(() => planMusic(build(gain), { bars: 1 })).not.toThrow();
  });
  it("throws for a gain above 16, below 0 or not finite, naming the field", () => {
    const player = new MusicPlayer(audio);
    player.play(pattern(2, 2, "playing"), { at: 0 });
    const channels = [...audio.getChannelNames()];
    for (const [field, build] of cases)
      for (const gain of [17, 16.001, -1, NaN, Infinity]) {
        const message = `${field}: must be finite and from 0 to 16, got ${gain}.`;
        expect(() => player.play(build(gain))).toThrow(message);
        expect(() => player.transition(build(gain))).toThrow(message);
        expect(() => planMusic(build(gain), { bars: 1 })).toThrow(message);
      }
    // A rejected song changes nothing: the first one still plays.
    expect(player.getDiagnostics()).toMatchObject({
      state: "playing",
      song: "playing",
      transitions: 0,
    });
    expect(audio.getChannelNames()).toEqual(channels);
    player.dispose();
  });
  it("throws for a phrase instrument gain out of range before booking", () => {
    const player = new MusicPlayer(audio);
    for (const gain of [17, -1, NaN])
      expect(() =>
        player.phrase([{ beat: 0, instrument: "bell" }], {
          instruments: { bell: { samples: [{ source: "keys" }], gain } },
        }),
      ).toThrow(
        `MusicPlayer.phrase bell.gain: must be finite and from 0 to 16, got ${gain}.`,
      );
    expect(plays).toHaveLength(0);
    player.dispose();
  });
  it("keeps note velocity inside 0 to 1", () => {
    const loud = (velocity: number): MusicSong => ({
      tracks: { keys: { source: "keys", notes: [{ beat: 0, velocity }] } },
    });
    expect(() => planMusic(loud(1), { bars: 1 })).not.toThrow();
    for (const velocity of [1.5, 2, -0.1, NaN])
      expect(() => planMusic(loud(velocity), { bars: 1 })).toThrow(
        `MusicTrack keys.velocity: must be finite and from 0 to 1, got ${velocity}.`,
      );
  });
});

describe("planMusic with gains above 1", () => {
  it("reports the volume and gain the player books", () => {
    const options = {
      seed: 7,
      humanizeVelocity: 0.3,
      parameters: { intensity: 1 },
    };
    const plan = planMusic(arranged(), { bars: 2, ...options });
    const player = new MusicPlayer(audio, options);
    player.play(arranged(), { at: 0 });
    for (let now = 0; now < plan.duration; now += 0.1) tick(now);
    // The last tick's window reaches into the bar after the plan.
    expect(plays.length).toBeGreaterThanOrEqual(plan.notes.length);
    expect(plan.notes.map((note) => note.gain)).toEqual([
      4, 1, 2, 4, 4, 4, 1, 2, 4, 4,
    ]);
    plan.notes.forEach((note, i) => {
      const played = plays[i]!;
      expect(played.source).toBe(note.source);
      expect(played.volume).toBe(note.volume);
      expect(note.volume).toBeLessThanOrEqual(1);
      // A note with a gain plays through a channel under its layer that
      // carries it; any other note plays through the layer's channel.
      const layer =
        note.gain === 1 ? played.channel : parents.get(played.channel)!;
      expect(layer.endsWith(`/${note.layer}`)).toBe(true);
      if (note.gain !== 1)
        expect(audio.getChannelGain(played.channel)).toBe(note.gain);
      const layerGain = { band: 3, bass: 0.25, lead: 1 }[note.layer]!;
      expect(level(played, 0)).toBeCloseTo(
        1.5 * layerGain * note.gain * note.volume,
      );
    });
    player.dispose();
  });
  it("leaves the plan of an instrument gain of 1 or less as it was", () => {
    const plan = planMusic(
      {
        instruments: {
          pad: { samples: [{ source: "keys" }], gain: 0.5 },
          lead: { samples: [{ source: "keys" }] },
        },
        arrange: () => ({
          notes: [
            { beat: 0, instrument: "pad", velocity: 0.5 },
            { beat: 1, instrument: "lead" },
          ],
        }),
      },
      { bars: 1 },
    );
    expect(plan.notes.map((note) => [note.volume, note.gain])).toEqual([
      [0.25, 1],
      [1, 1],
    ]);
  });
});
