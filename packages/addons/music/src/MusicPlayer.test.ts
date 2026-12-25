import { beforeEach, it, expect, vi } from "vitest";
import type {
  AudioManager,
  AudioPlayOptions,
  SoundHandle,
  SoundRef,
  ChannelConfig,
} from "@yagejs/audio";
import { AudioTimeline } from "@yagejs/audio";
import type { AudioAutomationOptions, SoundMetadata } from "@yagejs/audio";
import { MusicPlayer } from "./MusicPlayer.js";
import { MusicComponent } from "./MusicComponent.js";
import {
  ErrorBoundary,
  Logger,
  LogLevel,
  createMockEntity,
} from "@yagejs/core";
import { AudioManagerKey } from "@yagejs/audio";
import { compileSong, musicSwingBeat, musicBeatsPerBar } from "./core/score.js";
import { MusicPlanner, planMusic } from "./core/plan.js";
import type {
  MusicArrangedSong,
  MusicChordState,
  MusicSong,
} from "./core/types.js";
class AudioPort {
  currentTime = 0;
  lookahead = 0.12;
  outputLatency = 0;
  duck = vi.fn();
  volumeCalls: Array<{
    name: string;
    value: number;
    at: number | undefined;
    duration: number | undefined;
  }> = [];
  unlocked = true;
  channels = new Map<string, number>([["music", 0.7]]);
  notes: Array<{
    source: SoundRef;
    options: AudioPlayOptions;
    release: ReturnType<typeof vi.fn>;
    setSpeed: ReturnType<typeof vi.fn>;
    handleStop: ReturnType<typeof vi.fn>;
  }> = [];
  /** Every handle `play` returned; set `ended` to end one naturally. */
  handles: Array<{ ended: boolean }> = [];
  sends: Array<{ name: string; target: string; level: number; at?: number }> =
    [];
  scheduler: ((now: number, horizon: number) => void) | undefined;
  pauseListener: ((paused: boolean) => void) | undefined;
  timelines = new Map<string, AudioTimeline>();
  onChannelPause(
    _name: string,
    callback: (paused: boolean) => void,
  ): () => void {
    void _name;
    this.pauseListener = callback;
    callback(false);
    return () => {
      this.pauseListener = undefined;
    };
  }
  stopChannel = vi.fn();
  pauseChannel = vi.fn();
  resumeChannel = vi.fn();
  metadata = new Map<SoundRef, SoundMetadata>();
  hasSound(source: SoundRef): boolean {
    return source !== "missing";
  }
  getSoundMetadata(source: SoundRef): SoundMetadata | undefined {
    return this.metadata.get(source);
  }
  isUnlocked(): boolean {
    return this.unlocked;
  }
  addScheduler(cb: (now: number, horizon: number) => void): () => void {
    this.scheduler = cb;
    return () => {
      this.scheduler = undefined;
    };
  }
  createChannel(name: string, options: ChannelConfig): void {
    this.channels.set(name, options.volume ?? 1);
    this.timelines.set(name, new AudioTimeline(options.volume ?? 1));
  }
  setChannelVolume(
    name: string,
    value: number,
    options: AudioAutomationOptions = {},
  ): void {
    this.channels.set(name, value);
    this.volumeCalls.push({
      name,
      value,
      at: options.at,
      duration: options.duration,
    });
    this.timelines
      .get(name)
      ?.set(value, options.at ?? this.currentTime, options.duration ?? 0);
  }
  removeChannel(name: string): void {
    for (const key of this.channels.keys())
      if (key === name || key.startsWith(name + "/")) this.channels.delete(key);
  }
  getChannelNames(): readonly string[] {
    return [...this.channels.keys()];
  }
  setChannelSend(
    name: string,
    target: string,
    level: number,
    options: AudioAutomationOptions = {},
  ): void {
    this.sends.push({
      name,
      target,
      level,
      ...(options.at === undefined ? {} : { at: options.at }),
    });
  }
  play(source: SoundRef, options: AudioPlayOptions): SoundHandle {
    const release = vi.fn();
    const setSpeed = vi.fn();
    const handleStop = vi.fn();
    this.notes.push({ source, options, release, setSpeed, handleStop });
    const handle = {
      release,
      setSpeed,
      stop: handleStop,
      get playing() {
        return handleStop.mock.calls.length === 0 && !this.ended;
      },
      ended: false,
    };
    this.handles.push(handle);
    return handle as unknown as SoundHandle;
  }
  asManager(): AudioManager {
    return this as unknown as AudioManager;
  }
  tick(now: number, horizon = now + this.lookahead): void {
    this.currentTime = now;
    this.scheduler?.(now, horizon);
  }
}
let audio: AudioPort;
const song: MusicSong = {
  id: "waltz",
  bpm: 120,
  meter: [3, 4],
  swing: { subdivision: 0.5, amount: 1 / 3 },
  tracks: {
    keys: {
      source: "keys",
      parameter: "intensity",
      notes: [
        { beat: 0, note: 60 },
        { beat: 0.5, note: 64 },
        { beat: 2, note: 67 },
      ],
    },
  },
  harmony: [
    { beat: 0, chord: [60, 64, 67] },
    { beat: 2, chord: [62, 65, 69] },
  ],
};
beforeEach(() => {
  audio = new AudioPort();
});
it("uses actual three-beat measures and eighth-note swing", () => {
  expect(musicBeatsPerBar([7, 8])).toBe(3.5);
  expect(musicSwingBeat(0.5, song.swing)).toBeCloseTo(2 / 3);
  const p = new MusicPlayer(audio.asManager());
  p.play(song, { at: 0 });
  audio.tick(0, 1.6);
  expect(audio.notes.map((n) => n.options.at)).toEqual([0, 1 / 3, 1, 1.5]);
  expect(p.position(1.5)).toMatchObject({
    bar: 1,
    beatInBar: 0,
    beatsPerBar: 3,
    bpm: 120,
  });
});
it("waits for unlock, lets the latest play request replace pending intent, and cancels it on stop", () => {
  audio.unlocked = false;
  const p = new MusicPlayer(audio.asManager());
  p.play(song);
  p.play({ ...song, id: "new" });
  expect(p.getDiagnostics().state).toBe("pending");
  expect(audio.notes).toHaveLength(0);
  audio.unlocked = true;
  audio.tick(3);
  expect(audio.notes[0]?.options.at).toBe(3.03);
  expect(p.getDiagnostics().song).toBe("new");
  p.stop();
  expect(audio.channels.size).toBe(1);
});
it("maps named parameters to layer gains and rejects unknown names before mutation", () => {
  const p = new MusicPlayer(audio.asManager());
  p.play(song, { at: 0 });
  p.setParameter("intensity", 0.6);
  expect([...audio.channels.values()].at(-1)).toBe(0.6);
  expect(() => p.setParameter("typo", 0.5)).toThrow("typo");
  expect(() => p.setParameter("intensity", NaN)).toThrow();
  audio.currentTime = 0.05;
  expect(p.getDiagnostics().parameters).toEqual({ intensity: 0.6 });
});
it("accepts a configured parameter while stopped", () => {
  const p = new MusicPlayer(audio.asManager(), {
    parameters: { intensity: 0.2 },
  });
  p.setParameter("intensity", 0.9, { duration: 0 });
  expect(p.getDiagnostics().parameters).toEqual({ intensity: 0.9 });
  expect(() => p.setParameter("typo", 0.5)).toThrow("typo");
});
it("reports a cue before the song starts as missing music", () => {
  audio.unlocked = false;
  const p = new MusicPlayer(audio.asManager());
  p.play(song);
  expect(() => p.cue("keys", { note: 64, followHarmony: true })).toThrow(
    "start and unlock music",
  );
});
it("books the opening notes when play starts", () => {
  const p = new MusicPlayer(audio.asManager());
  p.play(song);
  // No scheduler tick has run; the first note is already booked.
  expect(audio.notes.map((n) => n.options.at)).toEqual([0.03]);
  audio.tick(0.05, 0.6);
  expect(audio.notes.map((n) => n.options.at)).toEqual([0.03, 0.03 + 1 / 3]);
  expect(p.getDiagnostics().droppedNotes).toBe(0);
});
it("tunes tracks and cues from the sound's registered root note", () => {
  audio.metadata.set("keys", { rootNote: 48 });
  const p = new MusicPlayer(audio.asManager());
  p.play(song, { at: 0 });
  audio.tick(0, 0.1);
  // Note 60 on a sample pitched at 48 plays an octave up.
  expect(audio.notes[0]?.options.speed).toBeCloseTo(2);
  audio.currentTime = 0.9;
  p.cue("keys", { note: 48 });
  expect(audio.notes.at(-1)?.options.speed).toBeCloseTo(1);
  p.cue("keys", { note: 48, rootNote: 60 });
  expect(audio.notes.at(-1)?.options.speed).toBeCloseTo(0.5);
});
it("keeps an explicit pause when a new song is requested", () => {
  const p = new MusicPlayer(audio.asManager());
  p.play(song, { at: 0 });
  audio.tick(0, 0.1);
  const booked = audio.notes.length;
  p.pause();
  p.play({ ...song, id: "next" });
  audio.tick(0.5, 0.7);
  expect(audio.notes.length).toBe(booked);
  expect(p.getDiagnostics()).toMatchObject({ state: "paused", song: "next" });
  expect(() => p.transition(song)).toThrow("resume");
  p.resume();
  audio.tick(0.6, 0.8);
  expect(audio.notes.length).toBeGreaterThan(booked);
  expect(p.getDiagnostics()).toMatchObject({ state: "playing", song: "next" });
});
it("keeps an explicit start time relative to the request when paused", () => {
  const p = new MusicPlayer(audio.asManager());
  p.play(song, { at: 0 });
  p.pause();
  audio.currentTime = 10;
  p.play({ ...song, id: "next" }, { at: 12 });
  audio.currentTime = 11;
  const booked = audio.notes.length;
  p.resume();
  audio.tick(11, 14);
  // Two seconds after the request, counted in unpaused time: 11 + 2.
  expect(audio.notes.slice(booked)[0]?.options.at).toBe(13);
});
it("quantizes cues and follows the harmony at their future time", () => {
  const p = new MusicPlayer(audio.asManager());
  p.play(song, { at: 0 });
  audio.currentTime = 0.9;
  p.cue("keys", { note: 64, followHarmony: true });
  expect(audio.notes.at(-1)?.options.at).toBe(1.25);
  expect(audio.notes.at(-1)?.options.speed).toBeCloseTo(2 ** (5 / 12));
});
it("transitions at the bar boundary and starts the destination at beat zero", () => {
  const p = new MusicPlayer(audio.asManager());
  p.play(song, { at: 0 });
  audio.currentTime = 0.2;
  expect(p.transition({ ...song, id: "second", bpm: 90 })).toBe(1.5);
  audio.tick(1.5, 1.6);
  expect(audio.notes.at(-1)?.options.at).toBe(1.5);
  expect(p.position()).toMatchObject({ beat: 0, bpm: 90 });
});
it("reproduces humanization and retains event identity after dropped notes", () => {
  const times = (late: boolean): number[] => {
    audio = new AudioPort();
    const p = new MusicPlayer(audio.asManager(), { seed: 42, humanize: 0.005 });
    p.play(song, { at: 0 });
    if (!late) audio.tick(0, 1.4);
    audio.tick(1.4, 3);
    return audio.notes.map((n) => n.options.at!).filter((t) => t >= 1.4);
  };
  expect(times(false)).toEqual(times(true));
});
it("books every chord note when humanize moves a later-listed note ahead", () => {
  const chords: MusicSong = {
    id: "chords",
    bpm: 120,
    meter: [4, 4],
    tracks: {
      keys: {
        source: "keys",
        notes: [
          { beat: 0, note: 60 },
          { beat: 0, note: 64 },
          { beat: 0, note: 67 },
          { beat: 2, note: 62 },
          { beat: 2, note: 65 },
          { beat: 2, note: 69 },
        ],
      },
    },
  };
  // Ticks 10 ms apart look 15 ms ahead, less than the 40 ms humanize spread.
  audio.lookahead = 0.015;
  const p = new MusicPlayer(audio.asManager(), { seed: 4, humanize: 0.02 });
  p.play(chords, { at: 0 });
  for (let tick = 1; tick <= 350; tick++) audio.tick(tick / 100);
  // Two bars of chords, 0 to 3 seconds; the next starts at 4 seconds.
  expect(audio.notes).toHaveLength(12);
  expect(p.getDiagnostics().droppedNotes).toBe(0);
});
it("does not count the notes a transition cancels as missed", () => {
  const p = new MusicPlayer(audio.asManager());
  p.play(song, { at: 0 });
  for (let tick = 0; tick <= 80; tick++) {
    if (tick === 8) {
      audio.currentTime = 0.2;
      p.transition({ ...song, id: "second" });
    }
    audio.tick(tick * 0.025);
  }
  expect(p.getDiagnostics().droppedNotes).toBe(0);
});
it("reports missed notes without playing a catch-up burst", () => {
  const p = new MusicPlayer(audio.asManager());
  p.play(song, { at: 0 });
  // play() books the opening note; the late tick skips the 29 notes after it.
  audio.tick(15, 15.1);
  expect(audio.notes.map((n) => n.options.at)).toEqual([0, 15]);
  expect(p.getDiagnostics().droppedNotes).toBe(29);
});
it("pauses at the same beat and cancels booked voices before resuming", () => {
  const p = new MusicPlayer(audio.asManager());
  p.play(song, { at: 0 });
  audio.tick(0, 0.5);
  audio.currentTime = 0.2;
  p.pause();
  audio.tick(5);
  expect(p.position()?.beat).toBeCloseTo(0.4);
  p.resume();
  expect(p.position()?.beat).toBeCloseTo(0.4);
  expect(audio.stopChannel).toHaveBeenCalled();
  audio.tick(5.1, 5.2);
  expect(audio.notes.at(-1)?.options.at).toBeCloseTo(5.133333333);
});
it("holds the current harmony and song while paused across a booked transition", () => {
  const p = new MusicPlayer(audio.asManager());
  p.play(
    {
      ...song,
      harmony: [
        { beat: 0, key: 0, chord: [60] },
        { beat: 1, key: 2, chord: [62] },
      ],
    },
    { at: 0 },
  );
  audio.currentTime = 0.2;
  const transition = p.transition({ ...song, id: "next" });
  p.pause();
  audio.tick(transition + 1);

  expect(p.keyAt()).toBe(0);
  expect(p.harmonyAt()).toEqual([60]);
  expect(p.getDiagnostics()).toMatchObject({ state: "paused", song: "waltz" });
  expect(p.keyAt(0.6)).toBe(2);
  expect(p.harmonyAt(0.6)).toEqual([62]);

  p.resume();
  expect(p.keyAt()).toBe(0);
  expect(p.getDiagnostics().song).toBe("waltz");
});
it("releases all channels and the scheduler when disposed", () => {
  const p = new MusicPlayer(audio.asManager());
  p.play(song, { at: 0 });
  p.dispose();
  expect(audio.scheduler).toBeUndefined();
  expect(audio.channels.size).toBe(1);
  expect(() => p.play(song)).toThrow("disposed");
});
it("validates the complete song before replacing playback", () => {
  const p = new MusicPlayer(audio.asManager());
  p.play(song, { at: 0 });
  expect(() =>
    p.play({
      ...song,
      tracks: { bad: { source: "missing", notes: [{ beat: 0 }] } },
    }),
  ).toThrow("missing");
  expect(p.getDiagnostics().song).toBe("waltz");
  for (const bad of [
    { ...song, bpm: NaN },
    { ...song, meter: [0, 4] as const },
    { ...song, swing: { subdivision: 0, amount: 0 } },
    { ...song, gain: Infinity },
  ])
    expect(() => compileSong(bad)).toThrow();
});
it("preserves future parameter ramps across a transition and range thresholds", () => {
  const p = new MusicPlayer(audio.asManager(), {
    parameters: { intensity: 0 },
  });
  p.play(song, { at: 0 });
  p.setParameter("intensity", 1, { at: 10, duration: 2 });
  expect(p.getDiagnostics().parameters.intensity).toBe(0);
  p.transition({
    ...song,
    tracks: { keys: { ...song.tracks.keys!, parameterRange: [0.5, 1] } },
  });
  const layer = [...audio.timelines.values()].at(-1)!;
  expect(layer.valueAt(2)).toBe(0);
  expect(layer.valueAt(11)).toBe(0);
  expect(layer.valueAt(11.5)).toBeCloseTo(0.5);
  expect(layer.valueAt(12)).toBe(1);
});
it("holds the transport when its parent channel pauses, including independent player pause", () => {
  const p = new MusicPlayer(audio.asManager());
  p.play(song, { at: 0 });
  audio.tick(0);
  audio.currentTime = 0.1;
  audio.pauseListener!(true);
  const count = audio.notes.length;
  audio.tick(5);
  expect(audio.notes).toHaveLength(count);
  expect(p.position()!.beat).toBeCloseTo(0.2);
  p.pause();
  audio.pauseListener!(false);
  audio.tick(6);
  expect(audio.notes).toHaveLength(count);
  p.resume();
  expect(p.position()!.beat).toBeCloseTo(0.2);
  audio.tick(6.2, 6.3);
  expect(audio.notes).toHaveLength(count + 1);
});
// ---------------------------------------------------------------------------
// Arranged songs
// ---------------------------------------------------------------------------
/** Three tempos, a kit without pitch, a two-root piano with variants, sends. */
function arranged(calls: number[] = []): MusicArrangedSong {
  return {
    id: "arranged",
    bpm: 120,
    meter: [4, 4],
    instruments: {
      piano: {
        samples: [
          { source: "c4a", rootNote: 60 },
          { source: "c4b", rootNote: 60 },
          { source: "c5", rootNote: 72 },
        ],
        gain: 0.8,
        velocityCurve: 2,
        maxHold: 0.4,
        release: 0.2,
        pan: -0.5,
      },
      kit: {
        samples: [
          { source: "kick", rootNote: 36 },
          { source: "snare", rootNote: 38 },
        ],
        pitched: false,
        humanize: 0,
      },
    },
    layers: { drums: { parameter: "intensity" } },
    arrange: (bar, parameters, random) => {
      calls.push(bar);
      const lift = random.int(0, 2);
      return {
        bpm: [120, 90, 150][bar % 3]!,
        harmony: [{ beat: 0, chord: bar % 2 ? [62, 65, 69] : [60, 64, 67] }],
        sends: { reverb: (bar % 4) / 4 },
        notes: [
          { beat: 0, instrument: "piano", note: 60 + lift, duration: 2 },
          { beat: 1, instrument: "piano", note: 61, velocity: 0.5 },
          { beat: 2, instrument: "piano", note: 70, bend: 2, bendTime: 0.5 },
          ...(parameters["intensity"]! > 0.5
            ? [{ beat: 3, instrument: "kit", note: 38, layer: "drums" }]
            : []),
          { beat: 0, instrument: "kit", note: 36, layer: "drums" },
        ],
      };
    },
  };
}
const SEED_OPTIONS = {
  seed: 7,
  humanize: 0.01,
  humanizeVelocity: 0.2,
  parameters: { intensity: 0.8 },
};
it("plans the same notes for the same seed and different ones for another", () => {
  const a = planMusic(arranged(), { bars: 6, ...SEED_OPTIONS });
  const b = planMusic(arranged(), { bars: 6, ...SEED_OPTIONS });
  expect(b).toEqual(a);
  expect(a.notes).toHaveLength(30);
  expect(
    planMusic(arranged(), { bars: 6, ...SEED_OPTIONS, seed: 8 }),
  ).not.toEqual(a);
});
it("plans per-bar tempo, nearest roots, variants, curves, holds and bends", () => {
  const plan = planMusic(arranged(), { bars: 3, seed: 7 });
  expect(plan.bars.map((b) => [b.start, b.bpm, b.beat])).toEqual([
    [0, 120, 0],
    [2, 90, 4],
    [2 + 8 / 3, 150, 8],
  ]);
  expect(plan.duration).toBeCloseTo(2 + 8 / 3 + 1.6);
  // Kick on the downbeat of bar 1, at 90 bpm, without pitch.
  expect(
    plan.notes.find((n) => n.bar === 1 && n.instrument === "kit"),
  ).toMatchObject({ time: 2, source: "kick", speed: 1 });
  const piano = plan.notes.filter((n) => n.instrument === "piano");
  // Note 61 is nearest root 60; 70 is nearest 72.
  expect(piano[1]).toMatchObject({ source: "c4b", speed: 2 ** (1 / 12) });
  expect(piano[2]).toMatchObject({ source: "c5", speed: 2 ** (-2 / 12) });
  // Root 60 alternates between its two variants.
  expect(
    piano
      .filter((n) => n.speed < 1.5 && n.source !== "c5")
      .map((n) => n.source)
      .slice(0, 4),
  ).toEqual(["c4a", "c4b", "c4a", "c4b"]);
  // Velocity 0.5 squared, beside the instrument's gain.
  expect(piano[1]!.volume).toBeCloseTo(0.25);
  expect(piano[1]!.gain).toBe(0.8);
  // Two beats at 120 bpm is one second, held for maxHold 0.4.
  expect(piano[0]!.releaseAt - piano[0]!.time).toBeCloseTo(0.4);
  expect(piano[2]!.bend).toEqual({
    speed: 2 ** (-2 / 12) * 2 ** (2 / 12),
    at: piano[2]!.time,
    duration: 0.25,
  });
  expect(
    plan.notes.some((n) => n.instrument === "kit" && n.layer !== "drums"),
  ).toBe(false);
});
it("books bar by bar exactly what planMusic plans", () => {
  const plan = planMusic(arranged(), {
    bars: 8,
    ...SEED_OPTIONS,
    rootNoteOf: (source) => audio.metadata.get(source)?.rootNote,
  });
  audio.channels.set("reverb", 1);
  const p = new MusicPlayer(audio.asManager(), SEED_OPTIONS);
  p.play(arranged(), { at: 0 });
  for (let t = 0; t < plan.duration; t += 0.025) audio.tick(t);
  // Humanize can book a later note first, so compare in time order.
  const booked = audio.notes
    .filter((n) => n.options.at! < plan.duration - 0.2)
    .sort((a, b) => a.options.at! - b.options.at!);
  const expected = plan.notes
    .filter((n) => n.time < plan.duration - 0.2)
    .sort((a, b) => a.time - b.time);
  expect(booked.length).toBe(expected.length);
  booked.forEach((n, i) => {
    const e = expected[i]!;
    expect(n.source).toBe(e.source);
    expect(n.options).toMatchObject({
      at: e.time,
      volume: e.volume,
      pan: e.pan,
      speed: e.speed,
      loop: e.loop,
    });
    expect(n.options.channel!.endsWith(`/${e.layer}`)).toBe(true);
    expect(n.release).toHaveBeenCalledWith({
      at: e.releaseAt,
      duration: e.release,
    });
    if (e.bend)
      expect(n.setSpeed).toHaveBeenCalledWith(e.bend.speed, {
        at: e.bend.at,
        duration: e.bend.duration,
      });
    else expect(n.setSpeed).not.toHaveBeenCalled();
  });
  // Each bar's sends start at the bar.
  expect(audio.sends.slice(0, 4).map((s) => [s.target, s.level, s.at])).toEqual(
    plan.bars.slice(0, 4).map((b) => ["reverb", b.sends!["reverb"], b.start]),
  );
  expect(p.getDiagnostics().droppedNotes).toBe(0);
});
it("arranges each bar once, in order, as booking reaches it", () => {
  const calls: number[] = [];
  audio.channels.set("reverb", 1);
  const p = new MusicPlayer(audio.asManager());
  p.play(arranged(calls), { at: 0 });
  for (let t = 0; t < 12; t += 0.025) audio.tick(t);
  expect(calls).toEqual([...calls.keys()]);
  // 12 s covers bars 0-4 (2 + 8/3 + 1.6 + 2 + 8/3 s) and part of bar 5.
  expect(calls).toHaveLength(6);
});
it("answers queries ahead of the booked bars without calling arrange", () => {
  const calls: number[] = [];
  audio.channels.set("reverb", 1);
  const p = new MusicPlayer(audio.asManager());
  p.play(arranged(calls), { at: 0 });
  audio.tick(0, 2.1);
  // Bars 0 and 1 are arranged; bar 1 is at 90 bpm in D minor.
  expect(calls).toEqual([0, 1]);
  // Further on, bars continue at bar 1's tempo and its chord holds.
  const barSeconds = 8 / 3;
  expect(p.position(3600)).toMatchObject({
    bar: 1 + Math.floor((3600 - 2) / barSeconds),
    bpm: 90,
  });
  expect(p.harmonyAt(3600)).toEqual([62, 65, 69]);
  expect(p.quantize(64, 0.5)).toBeCloseTo(2 + (60 * 60) / 90);
  expect(calls).toEqual([0, 1]);
  // Non-finite times give an undefined result, promptly and without a throw.
  const started = performance.now();
  expect(() => p.harmonyAt(Infinity)).not.toThrow();
  expect(() => p.harmonyAt(NaN)).not.toThrow();
  expect(() => p.quantize(1, Infinity)).not.toThrow();
  expect(() => p.position(NaN)).not.toThrow();
  expect(() => p.position(Infinity, { audible: true })).not.toThrow();
  expect(() => p.keyAt(Infinity)).not.toThrow();
  expect(performance.now() - started).toBeLessThan(100);
  expect(calls).toEqual([0, 1]);
  // Methods that book something still reject them.
  expect(() => p.cue("keys", { grid: Infinity })).toThrow(
    "MusicPlayer.cue.grid",
  );
  expect(() => p.transition(arranged(), { grid: NaN })).toThrow(
    "MusicPlayer.transition.grid",
  );
});
it("arranges the bars after a read-ahead with the parameters set later", () => {
  const seen: number[] = [];
  const p = new MusicPlayer(audio.asManager(), {
    parameters: { intensity: 0 },
  });
  p.play(
    {
      instruments: { piano: { samples: [{ source: "keys" }] } },
      arrange: (_bar, parameters) => {
        seen.push(parameters["intensity"]!);
        return { notes: [{ beat: 0, instrument: "piano", note: 60 }] };
      },
    },
    { at: 0 },
  );
  p.quantize(64, 0.5);
  p.setParameter("intensity", 1, { duration: 0 });
  for (let t = 0; t < 7; t += 0.025) audio.tick(t);
  expect(seen[0]).toBe(0);
  expect(seen.slice(1)).toEqual([1, 1, 1]);
});
it("keeps a bounded number of bars over a long song", () => {
  const p = new MusicPlayer(audio.asManager());
  p.play(song, { at: 0 });
  for (let t = 0; t < 600; t += 0.025) audio.tick(t);
  const sessions = (p as unknown as { sessions: { planner: MusicPlanner }[] })
    .sessions;
  // 400 bars have played; only the recent ones and the booked window stay.
  expect(sessions[0]!.planner.keptBars).toBeLessThanOrEqual(7);
  expect(p.position(599)).toMatchObject({ bar: 399 });
  expect(p.harmonyAt(599.4)).toEqual([60, 64, 67]);
});
it("retries the bar after a throwing arrange on the next tick", () => {
  const boundary = new ErrorBoundary(new Logger({ level: LogLevel.None }));
  let calls = 0;
  let broken = true;
  const p = new MusicPlayer(audio.asManager(), { errorBoundary: boundary });
  p.play(
    {
      instruments: { piano: { samples: [{ source: "keys" }] } },
      arrange: (bar) => {
        calls++;
        if (bar === 1 && broken) throw new Error("no bar 1");
        return { notes: [{ beat: 0, instrument: "piano", note: 60 }] };
      },
    },
    { at: 0 },
  );
  expect(() => audio.tick(1.95)).toThrow("no bar 1");
  expect(boundary.getCallbackErrors()).toHaveLength(1);
  expect(boundary.getCallbackErrors()[0]).toMatchObject({
    kind: "Music arrange",
    error: expect.stringContaining("no bar 1") as unknown,
  });
  // The song keeps playing; the next tick tries bar 1 again and fails again.
  expect(p.getDiagnostics().state).toBe("playing");
  expect(() => audio.tick(1.975)).toThrow("no bar 1");
  expect(calls).toBe(3);
  expect(boundary.getCallbackErrors()).toHaveLength(2);
  // Once the cause is gone, bar 1 is arranged and booked.
  broken = false;
  audio.tick(2);
  expect(calls).toBe(4);
  expect(audio.notes.map((n) => n.options.at)).toEqual([0, 2]);
});
it("records an invalid bar from arrange like a throw", () => {
  const boundary = new ErrorBoundary(new Logger({ level: LogLevel.None }));
  audio.channels.set("reverb", 1);
  const p = new MusicPlayer(audio.asManager(), { errorBoundary: boundary });
  expect(() =>
    p.play(
      {
        instruments: { piano: { samples: [{ source: "keys" }] } },
        arrange: () => ({ bpm: NaN, notes: [] }),
      },
      { at: 0 },
    ),
  ).toThrow("MusicBar 0.bpm");
  expect(boundary.getCallbackErrors()).toHaveLength(1);
  const own = new MusicPlayer(audio.asManager(), { errorBoundary: boundary });
  expect(() =>
    own.play(
      {
        instruments: { piano: { samples: [{ source: "keys" }] } },
        arrange: () => ({
          notes: [],
          sends: { [[...audio.channels.keys()].at(-1)!]: 0.5 },
        }),
      },
      { at: 0 },
    ),
  ).toThrow("one of the song's own channels");
  expect(audio.sends).toHaveLength(0);
  expect(() =>
    planMusic(
      {
        instruments: { piano: { samples: [{ source: "keys" }] } },
        arrange: () => ({ notes: [{ beat: 0, instrument: "harp" }] }),
      },
      { bars: 1 },
    ),
  ).toThrow('unknown instrument "harp"');
});
it("validates instruments, layers and plan options before playing", () => {
  const p = new MusicPlayer(audio.asManager());
  const base = arranged();
  expect(() =>
    p.play({ ...base, instruments: { piano: { samples: [] } } }),
  ).toThrow("at least one sample");
  expect(() =>
    p.play({
      ...base,
      instruments: { piano: { samples: [{ source: "missing" }] } },
    }),
  ).toThrow('MusicInstrument piano: missing sound "missing"');
  expect(() =>
    p.play({ ...base, layers: { drums: { parameterRange: [0, 1] } } }),
  ).toThrow("parameterRange requires a parameter");
  expect(() =>
    compileSong({
      ...base,
      instruments: {
        piano: { samples: [{ source: "keys" }], velocityCurve: 0 },
      },
    }),
  ).toThrow("velocityCurve");
  expect(() => planMusic(base, { bars: 0 })).toThrow("planMusic.bars");
  expect(p.getDiagnostics().state).toBe("stopped");
});
it("keeps a tight instrument on the grid while humanize moves the rest", () => {
  const plan = planMusic(arranged(), { bars: 4, seed: 3, humanize: 0.02 });
  const kit = plan.notes.filter((n) => n.instrument === "kit");
  const bars = plan.bars;
  for (const note of kit)
    if (note.speed === 1 && note.source === "kick")
      expect(note.time).toBe(bars[note.bar]!.start);
  expect(
    plan.notes.some(
      (n) => n.instrument === "piano" && n.time !== bars[n.bar]!.start,
    ),
  ).toBe(true);
});
it("plays a pattern song through the same planner", () => {
  const plan = planMusic(song, { bars: 2 });
  expect(plan.notes.map((n) => n.time)).toEqual([
    0,
    1 / 3,
    1,
    1.5,
    1.5 + 1 / 3,
    2.5,
  ]);
  // The one-bar pattern repeats its chords every bar.
  expect(plan.bars[1]!.harmony).toEqual(song.harmony);
  expect(planMusic({ ...song, bars: 2 }, { bars: 2 }).bars[1]!.harmony).toEqual(
    [],
  );
});
// ---------------------------------------------------------------------------
// Layers, phrases, key and audible position
// ---------------------------------------------------------------------------
/** A pad and a strings layer; bar n plays at bpms[n % length]. */
function layered(
  layer: MusicArrangedSong["layers"],
  bpms: readonly number[] = [120],
): MusicArrangedSong {
  return {
    id: "layered",
    instruments: { pad: { samples: [{ source: "keys", rootNote: 60 }] } },
    layers: layer ?? { strings: {} },
    arrange: (bar) => ({
      bpm: bpms[bar % bpms.length]!,
      harmony: [
        bar % 2
          ? { beat: 0, chord: [62, 65, 69], key: 2 }
          : { beat: 0, chord: [60, 64, 67] },
      ],
      notes: [
        { beat: 0, instrument: "pad", note: 60, layer: "strings" },
        { beat: 2, instrument: "pad", note: 64 },
      ],
    }),
  };
}
it("brings a layer in and out at its thresholds without flickering", () => {
  const p = new MusicPlayer(audio.asManager(), {
    parameters: { danger: 0 },
  });
  p.play(
    layered({
      strings: { parameter: "danger", on: 0.6, off: 0.4, fadeOut: 2 },
    }),
    { at: 0 },
  );
  const strings = [...audio.channels.keys()].find((n) =>
    n.endsWith("/strings"),
  )!;
  expect(audio.channels.get(strings)).toBe(0);
  const values = [0.55, 0.45, 0.62, 0.5, 0.45, 0.41, 0.35, 0.5, 0.59];
  values.forEach((value, i) => {
    const beat = (i + 1) * 0.5;
    audio.currentTime = beat - 0.3;
    p.setParameter("danger", value, { duration: 0 });
    audio.tick(beat - 0.1);
  });
  // In on the beat 0.62 is read, over one beat; out on the beat 0.35 is
  // read, over two beats. Values between the thresholds change nothing.
  expect(
    audio.volumeCalls
      .filter((c) => c.name === strings)
      .map((c) => [c.value, c.at, c.duration]),
  ).toEqual([
    [1, 1.5, 0.5],
    [0, 3.5, 1],
  ]);
});
it("moves an audible layer over one beat with move: beat", () => {
  const p = new MusicPlayer(audio.asManager(), {
    parameters: { danger: 1 },
  });
  p.play(
    layered({
      strings: { parameter: "danger", parameterRange: [0, 1], move: "beat" },
    }),
    { at: 0 },
  );
  const strings = [...audio.channels.keys()].find((n) =>
    n.endsWith("/strings"),
  )!;
  audio.currentTime = 0.2;
  p.setParameter("danger", 0.5, { duration: 0 });
  audio.tick(0.4);
  audio.currentTime = 0.7;
  p.setParameter("danger", 0, { duration: 0 });
  for (let t = 0.8; t < 3; t += 0.1) audio.tick(t);
  expect(
    audio.volumeCalls
      .filter((c) => c.name === strings)
      .map((c) => [c.value, c.at, c.duration]),
  ).toEqual([
    // Beat 0 reads danger 1 at the song's start and sets the layer at once.
    [1, 0, 0],
    [0.5, 0.5, 0.5],
    // Silence is a fade out: two bars of 4/4 at 120 bpm.
    [0, 1, 4],
  ]);
});
it("lands phrases on the song's grid over the chord and tempo there", () => {
  const p = new MusicPlayer(audio.asManager());
  p.play(layered(undefined, [120, 90]), { at: 0 });
  // Booking has arranged bar 1, which the phrase lands on.
  audio.tick(0, 2.05);
  audio.currentTime = 1.85;
  const seen: Array<[MusicChordState, number]> = [];
  const phrase = p.phrase(
    (harmony, secondsPerBeat) => {
      seen.push([harmony, secondsPerBeat]);
      return harmony.chord.map((note, i) => ({
        beat: i / 2,
        instrument: "pad",
        note: note + 12,
        duration: 0.5,
      }));
    },
    { grid: 4, duck: { amountDb: -6 } },
  );
  // Bar 1 starts at 2 s, in D minor at 90 bpm, with key D.
  expect(phrase.at).toBe(2);
  expect(seen).toEqual([[{ chord: [62, 65, 69], root: 2, key: 2 }, 60 / 90]]);
  const notes = audio.notes.slice(-3);
  expect(notes.map((n) => n.options.at)).toEqual([2, 2 + 1 / 3, 2 + 2 / 3]);
  expect(notes[0]!.options.speed).toBeCloseTo(2 ** (14 / 12));
  expect(notes[0]!.options.channel).toBe("music");
  expect(phrase.duration).toBeCloseTo(2 / 3 + 1 / 3 + 0.05);
  expect(audio.duck).toHaveBeenCalledWith(
    expect.stringMatching(/^music-player-\d+-\d+$/) as unknown,
    {
      amountDb: -6,
      at: 2,
      attack: 0.05,
      hold: phrase.duration - 0.05,
      release: 0.3,
    },
  );
  expect(p.keyAt(2.5)).toBe(2);
  expect(p.keyAt(1)).toBeNull();
  // The key holds into bar 2, whose chord sets none.
  expect(p.keyAt(2 + 8 / 3 + 0.1)).toBe(2);
});
it("plays a phrase with no song at its own tempo and harmony", () => {
  const p = new MusicPlayer(audio.asManager());
  audio.currentTime = 5;
  const phrase = p.phrase(
    (harmony) =>
      harmony.chord.map((note, beat) => ({ beat, instrument: "bell", note })),
    {
      bpm: 60,
      harmony: { chord: [62, 66, 69], key: 2 },
      instruments: { bell: { samples: [{ source: "keys", rootNote: 62 }] } },
      duck: { amountDb: -6 },
    },
  );
  expect(phrase.at).toBeCloseTo(5.12);
  expect(audio.notes.map((n) => n.options.at)).toEqual([5.12, 6.12, 7.12]);
  expect(audio.notes[1]!.options.speed).toBeCloseTo(2 ** (4 / 12));
  // Nothing to duck without a song or a target.
  expect(audio.duck).not.toHaveBeenCalled();
  expect(() =>
    p.phrase([{ beat: 0, instrument: "piano" }], {
      instruments: { bell: { samples: [{ source: "keys" }] } },
    }),
  ).toThrow('unknown instrument "piano"');
  expect(() => p.phrase([{ beat: 0, instrument: "bell" }])).toThrow(
    "pass instruments",
  );
  expect(() => p.phrase([], { harmony: { chord: [60], key: 12 } })).toThrow(
    "pitch class",
  );
  expect(audio.notes).toHaveLength(3);
});
it("holds the beat across a pause and transitions on bars of changing tempo", () => {
  const p = new MusicPlayer(audio.asManager());
  // Bar 0 at 120 bpm lasts 2 s; bar 1 at 60 bpm lasts 4 s.
  p.play(layered(undefined, [120, 60]), { at: 0 });
  for (let t = 0; t < 2.9; t += 0.025) audio.tick(t);
  audio.currentTime = 3;
  p.pause();
  expect(p.position()).toMatchObject({ bar: 1, beat: 5, bpm: 60 });
  audio.currentTime = 10;
  expect(p.position()).toMatchObject({ bar: 1, beat: 5 });
  p.resume();
  // The note at beat 2 of bar 1 (4 s) now plays 7 s later.
  for (let t = 10; t < 11.5; t += 0.025) audio.tick(t);
  expect(audio.notes.at(-1)!.options.at).toBeCloseTo(11);
  audio.currentTime = 11.2;
  // Bar 2 starts 4 s after bar 1, which started at 9 s after the pause.
  expect(p.transition(layered(undefined, [100]))).toBeCloseTo(13);
  audio.tick(13, 13.1);
  expect(p.position(13.05)).toMatchObject({ bar: 0, bpm: 100 });
});
it("reports the position the player hears", () => {
  audio.outputLatency = 0.1;
  const p = new MusicPlayer(audio.asManager());
  p.play(song, { at: 0 });
  audio.currentTime = 1;
  expect(p.position(undefined, { audible: true })).toEqual(p.position(0.9));
  expect(p.position(0.6, { audible: true })!.beat).toBeCloseTo(1);
  expect(p.position()!.beat).toBeCloseTo(2);
});
it("arranges bars at the same times with a quantized layer as without", () => {
  const times = (quantized: boolean): Array<[number, number]> => {
    audio = new AudioPort();
    const calls: Array<[number, number]> = [];
    const base = layered(
      quantized
        ? { strings: { parameter: "danger", on: 0.6, off: 0.4 } }
        : { strings: { parameter: "danger" } },
      [120, 90],
    );
    const p = new MusicPlayer(audio.asManager(), {
      parameters: { danger: 0 },
    });
    p.play(
      {
        ...base,
        arrange: (bar, parameters, random) => {
          calls.push([bar, audio.currentTime]);
          return base.arrange(bar, parameters, random);
        },
      },
      { at: 0 },
    );
    for (let t = 0; t < 6; t += 0.025) {
      if (Math.abs(t - 1) < 1e-6)
        p.transition({ ...base, id: "next" }, { grid: 64 });
      audio.tick(t);
    }
    return calls;
  };
  const plain = times(false);
  expect(plain.length).toBeGreaterThanOrEqual(3);
  expect(times(true)).toEqual(plain);
});
it("holds the audible position back by the latency while paused", () => {
  audio.outputLatency = 0.1;
  const p = new MusicPlayer(audio.asManager());
  p.play(song, { at: 0 });
  audio.currentTime = 1;
  const heard = p.position(undefined, { audible: true })!.beat;
  p.pause();
  audio.currentTime = 4;
  expect(p.position(undefined, { audible: true })!.beat).toBeCloseTo(heard);
  expect(heard).toBeCloseTo(1.8);
});
it("rejects a phrase on an unknown channel before booking", () => {
  const p = new MusicPlayer(audio.asManager());
  const channels = audio.channels.size;
  expect(() =>
    p.phrase([{ beat: 0, instrument: "bell" }], {
      channel: "stingers",
      instruments: { bell: { samples: [{ source: "keys" }] } },
    }),
  ).toThrow('MusicPlayer.phrase: unknown channel "stingers"');
  expect(audio.notes).toHaveLength(0);
  expect(audio.channels.size).toBe(channels);
});
it("stops a component's phrases when it is disabled, not when its song stops", () => {
  const { entity, context } = createMockEntity();
  context.register(AudioManagerKey, audio.asManager());
  const music = entity.add(new MusicComponent(song));
  const bell = { bell: { samples: [{ source: "keys" }] } };
  music.player.phrase([{ beat: 0, instrument: "bell" }], {
    instruments: bell,
  });
  music.player.stop();
  const phraseNote = audio.notes.at(-1)!;
  const stop = phraseNote.handleStop;
  expect(stop).not.toHaveBeenCalled();
  music.enabled = false;
  expect(stop).toHaveBeenCalled();
});
it("arranges a late bar with the parameter value at its start", () => {
  const seen: number[] = [];
  const p = new MusicPlayer(audio.asManager(), {
    parameters: { intensity: 0 },
  });
  p.play(
    {
      instruments: { piano: { samples: [{ source: "keys" }] } },
      arrange: (_bar, parameters) => {
        seen.push(parameters["intensity"]!);
        return { notes: [{ beat: 0, instrument: "piano", note: 60 }] };
      },
    },
    { at: 0 },
  );
  // The scheduler misses bar 1's start at 2 s; the game sets the value at
  // 2.1 s, before the late tick.
  audio.currentTime = 2.1;
  p.setParameter("intensity", 1, { duration: 0 });
  audio.tick(2.1);
  expect(seen).toEqual([0, 0]);
  audio.tick(4);
  expect(seen).toEqual([0, 0, 1]);
});
it("gives a phrase the instruments of the song playing at its start", () => {
  const p = new MusicPlayer(audio.asManager());
  const first = layered(undefined);
  p.play(first, { at: 0 });
  audio.tick(0, 0.5);
  audio.currentTime = 0.3;
  // The next song, with other instruments, starts on the next bar at 2 s.
  const next: MusicArrangedSong = {
    ...first,
    id: "next",
    instruments: { lead: { samples: [{ source: "keys" }] } },
    layers: {},
    arrange: () => ({ notes: [] }),
  };
  expect(p.transition(next)).toBe(2);
  const phrase = p.phrase([{ beat: 0, instrument: "pad", note: 60 }]);
  expect(phrase.at).toBe(0.5);
  expect(() => p.phrase([{ beat: 0, instrument: "lead" }])).toThrow(
    'unknown instrument "lead"',
  );
});
it("keeps a chord's root and key in planned bars", () => {
  const plan = planMusic(layered(undefined), { bars: 2 });
  expect(plan.bars[1]!.harmony).toEqual([
    { beat: 0, chord: [62, 65, 69], key: 2 },
  ]);
});
it("answers the audible position just after a cut transition", () => {
  audio.outputLatency = 0.1;
  const p = new MusicPlayer(audio.asManager());
  p.play(song, { at: 0 });
  audio.tick(0);
  audio.currentTime = 1.2;
  const at = p.transition({ ...song, id: "next" }, { fade: 0 });
  expect(at).toBe(1.5);
  audio.tick(1.51);
  // 1.55 s minus the latency is 1.45 s, still in the first song.
  expect(p.position(1.55, { audible: true })).toMatchObject({
    bar: 0,
    bpm: 120,
  });
  audio.tick(1.61);
  expect(p.position(1.65, { audible: true })!.beat).toBeCloseTo(0.1);
  expect(audio.channels.size).toBe(3);
});
it("judges a queued song's thresholds from its own first beat", () => {
  const p = new MusicPlayer(audio.asManager(), {
    parameters: { danger: 0.8 },
  });
  const threshold = {
    strings: { parameter: "danger", on: 0.6, off: 0.4 },
  };
  p.play(layered(threshold), { at: 0 });
  audio.tick(0);
  audio.currentTime = 0.3;
  // Queued while danger is 0.8; lowered to 0.5 before the song starts at 2 s.
  const at = p.transition({ ...layered(threshold), id: "next" });
  expect(at).toBe(2);
  const next = [...audio.channels.keys()].at(-1)!;
  expect(next.endsWith("/strings")).toBe(true);
  audio.currentTime = 1;
  p.setParameter("danger", 0.5, { duration: 0 });
  for (let t = 1; t < 3; t += 0.025) audio.tick(t);
  // 0.5 is below `on` for a layer that starts silent: it stays out.
  expect(audio.timelines.get(next)!.valueAt(2.5)).toBe(0);
  expect(
    audio.volumeCalls.filter((c) => c.name === next && c.value > 0),
  ).toEqual([]);
});
it("fails a phrase whose inherited sound is gone before booking any note", () => {
  const p = new MusicPlayer(audio.asManager());
  p.play(
    {
      instruments: {
        piano: {
          samples: [
            { source: "keys", rootNote: 60 },
            { source: "keys-high", rootNote: 72 },
          ],
        },
      },
      arrange: () => ({ notes: [] }),
    },
    { at: 0 },
  );
  audio.tick(0);
  const before = audio.notes.length;
  const hasSound = audio.hasSound.bind(audio);
  audio.hasSound = (source) => source !== "keys-high" && hasSound(source);
  expect(() =>
    p.phrase([
      { beat: 0, instrument: "piano", note: 60 },
      { beat: 1, instrument: "piano", note: 72 },
    ]),
  ).toThrow('MusicPlayer.phrase piano: missing sound "keys-high"');
  expect(audio.notes).toHaveLength(before);
  p.dispose();
  expect(audio.notes).toHaveLength(before);
});
it("lets a quantized layer read a beat the late tick has not reached", () => {
  const p = new MusicPlayer(audio.asManager(), {
    parameters: { danger: 0 },
  });
  p.play(layered({ strings: { parameter: "danger", on: 0.6, off: 0.4 } }), {
    at: 0,
  });
  const strings = [...audio.channels.keys()].find((n) =>
    n.endsWith("/strings"),
  )!;
  audio.tick(0);
  // Danger is 1 at beat 1 (0.5 s), but the next tick only runs at 0.7 s,
  // after danger has dropped to 0.5 (between off and on).
  audio.currentTime = 0.4;
  p.setParameter("danger", 1, { duration: 0 });
  audio.currentTime = 0.7;
  p.setParameter("danger", 0.5, { duration: 0 });
  audio.tick(0.7);
  // Beat 1 read 1, so the layer came in; 0.5 then keeps it playing.
  expect(
    audio.volumeCalls.filter((c) => c.name === strings).map((c) => c.value),
  ).toEqual([1]);
});
it("tracks a phrase until its voices end, across a pause", () => {
  const p = new MusicPlayer(audio.asManager());
  const bell = { bell: { samples: [{ source: "keys" }] } };
  const first = p.phrase([{ beat: 0, instrument: "bell" }], {
    instruments: bell,
  });
  const firstHandle = audio.notes.at(-1)!;
  // Paused during the phrase, resumed well after its booked end: the
  // audio manager moved the voice's end, so it still sounds.
  audio.currentTime = first.at + 0.1;
  p.pause();
  audio.currentTime = first.at + first.duration + 5;
  p.resume();
  p.phrase([{ beat: 0, instrument: "bell" }], { instruments: bell });
  p.stopPhrases();
  expect(firstHandle.handleStop).toHaveBeenCalled();
  // A phrase whose voices have ended is no longer tracked.
  p.phrase([{ beat: 0, instrument: "bell" }], { instruments: bell });
  const finished = audio.notes.at(-1)!;
  audio.handles.at(-1)!.ended = true;
  p.phrase([{ beat: 0, instrument: "bell" }], { instruments: bell });
  p.stopPhrases();
  expect(finished.handleStop).not.toHaveBeenCalled();
  expect(audio.notes.at(-1)!.handleStop).toHaveBeenCalled();
});
