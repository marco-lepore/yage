import { AudioTimeline } from "@yagejs/audio";
import type { AudioManager, SoundHandle, SoundRef } from "@yagejs/audio";
import { ErrorBoundary, Logger } from "@yagejs/core";
import {
  compileInstrument,
  compileSong,
  finite,
  musicLayerActive,
  musicLayerLevel,
  musicLayerQuantized,
  musicLayerShare,
  validateHarmony,
  validateMusicOptions,
  validateNote,
  type CompiledInstrument,
  type CompiledSong,
  type ValidBar,
} from "./core/score.js";
import { MusicPlanner, MusicVoicer, musicChordState } from "./core/plan.js";
import type {
  MusicBarNote,
  MusicChordState,
  MusicCueOptions,
  MusicPhrase,
  MusicPhraseNotes,
  MusicPhraseOptions,
  MusicPositionOptions,
  MusicDiagnostics,
  MusicLayer,
  MusicOptions,
  MusicPlayOptions,
  MusicPosition,
  MusicSong,
  MusicTransitionOptions,
} from "./core/types.js";
interface Session {
  score: CompiledSong;
  planner: MusicPlanner;
  channel: string;
  /** Layer name → channel. Its gain is the layer's, its volume the parameter's share. */
  layers: Record<string, string>;
  /**
   * Channels under a layer for instruments with a gain above 1, by layer and
   * instrument name. Each is created when the first such note is booked.
   */
  boosts: Map<string, string>;
  start: number;
  /** The first note not yet booked, counted from the song start. */
  cursor: number;
  /** Notes after `cursor` already booked: humanize can move a note ahead of an earlier one. */
  booked: Set<number>;
  /** The first bar whose sends are not applied yet. */
  sent: number;
  /** Beat-quantized layers: whether each plays and the volume it moves to. */
  quantized: Record<string, { active: boolean; level: number }>;
  /** The next beat line, from the song start, the quantized layers read. */
  layerBeat: number;
  end: number;
  removeAt: number;
}
let playerId = 0;
/** Entity-owned musical transport. Every node and timer belongs to AudioManager. */
export class MusicPlayer {
  private readonly namespace = `music-player-${++playerId}`;
  private sessionId = 0;
  private readonly sessions: Session[] = [];
  private readonly unsubscribe: () => void;
  private readonly parameters = new Map<string, AudioTimeline>();
  private readonly unsubscribePause: () => void;
  private readonly boundary: ErrorBoundary;
  private ownPaused = false;
  private channelPaused = false;
  private pending:
    | { score: CompiledSong; options: MusicPlayOptions }
    | undefined;
  private pauseTime: number | undefined;
  private disposed = false;
  private scheduled = 0;
  private dropped = 0;
  private transitionCount = 0;
  private phraseId = 0;
  /**
   * Phrases that may still sound, each with the channels made for its
   * instruments with a gain above 1; `dispose` stops them.
   */
  private readonly phrases = new Set<{
    handles: SoundHandle[];
    channels: string[];
  }>();
  constructor(
    private readonly audio: AudioManager,
    private readonly options: MusicOptions = {},
  ) {
    validateMusicOptions(options);
    this.options = { ...options };
    this.boundary = options.errorBoundary ?? new ErrorBoundary(new Logger());
    for (const [name, value] of Object.entries(options.parameters ?? {}))
      this.parameters.set(name, new AudioTimeline(value));
    this.unsubscribePause = audio.onChannelPause(
      options.channel ?? "music",
      (paused) => {
        this.channelPaused = paused;
        this.reconcilePause();
      },
    );
    this.unsubscribe = audio.addScheduler((now, horizon) =>
      this.tick(now, horizon),
    );
  }
  /**
   * Replace playback with `song` from beat zero. Without `at` it starts 30 ms
   * after audio unlocks; an explicit `at` is an absolute audio time. While the
   * player or its channel is paused, the song waits for resume. Throws for a
   * missing source or invalid song data before changing playback.
   */
  play(song: MusicSong, options: MusicPlayOptions = {}): void {
    this.assertActive();
    const score = this.prepare(song);
    if (options.at !== undefined)
      finite("MusicPlayer.play.at", options.at, this.audio.currentTime);
    finite("MusicPlayer.play.fade", options.fade ?? 0, 0, 30);
    this.stop();
    const pending = { ...options };
    // Resume shifts a pending start by the whole pause, so count `at` from
    // the paused position, as setParameter does.
    if (pending.at !== undefined)
      pending.at -= this.audio.currentTime - this.controlTime;
    this.pending = { score, options: pending };
    this.reconcilePause();
    if (
      this.pauseTime === undefined &&
      (this.audio.isUnlocked() || options.at !== undefined)
    ) {
      const now = this.audio.currentTime;
      this.startPending(now);
      // Book the first window now. A main-thread stall right after this call,
      // such as a scene's first render, would otherwise skip the opening notes.
      this.tick(now, now + this.audio.lookahead);
    }
  }
  /**
   * Start `song` at beat zero on the next bar (or `grid` beats) beyond the
   * lookahead, crossfading over `fade` seconds (default 0.25). Returns the
   * audio time of the change. With no song playing it starts `song` like
   * `play()`, without a fade, and returns the current audio time. Throws
   * while paused.
   */
  transition(song: MusicSong, options: MusicTransitionOptions = {}): number {
    this.assertActive();
    if (this.pauseTime !== undefined)
      throw new Error(
        "MusicPlayer.transition: resume music before transitioning.",
      );
    const score = this.prepare(song);
    const current =
      this.current(this.audio.currentTime) ?? this.sessions.at(-1);
    if (!current) {
      this.play(song);
      return this.audio.currentTime;
    }
    const grid =
      options.grid === "bar" || options.grid === undefined
        ? current.score.beatsPerBar
        : options.grid;
    finite("MusicPlayer.transition.grid", grid, 1 / 128, 1024);
    finite("MusicPlayer.transition.fade", options.fade ?? 0.25, 0, 30);
    const at = this.quantize(
      grid,
      this.audio.currentTime + this.audio.lookahead,
    );
    const fade = options.fade ?? 0.25;
    for (const session of this.sessions) {
      session.end = Math.min(session.end, at);
      session.removeAt = at + fade;
      this.audio.setChannelVolume(session.channel, 0, { at, duration: fade });
      this.audio.stopChannel(session.channel, at + fade);
    }
    this.begin(score, at, fade);
    this.transitionCount++;
    return at;
  }
  /**
   * Set a named 0–1 parameter, ramping over `duration` seconds (default 0.05).
   * Layers mapped to it, including notes already booked, follow the ramp.
   * Throws for a name no song or option declares.
   */
  setParameter(
    name: string,
    value: number,
    options: { at?: number; duration?: number } = {},
  ): void {
    this.assertActive();
    finite(`MusicPlayer.setParameter ${name}`, value, 0, 1);
    const now = this.audio.currentTime;
    const at = options.at ?? now;
    const duration = options.duration ?? 0.05;
    finite("MusicPlayer.setParameter.at", at, now);
    finite("MusicPlayer.setParameter.duration", duration, 0, 30);
    const declares = (score: CompiledSong | undefined): boolean =>
      Object.values(score?.layers ?? {}).some((l) => l.parameter === name);
    const known =
      this.parameters.has(name) ||
      this.sessions.some((s) => declares(s.score)) ||
      declares(this.pending?.score);
    if (!known)
      throw new Error(`MusicPlayer.setParameter: unknown parameter "${name}".`);
    const effectiveAt = at - (this.audio.currentTime - this.controlTime);
    const timeline = this.parameters.get(name) ?? new AudioTimeline(0);
    timeline.set(value, effectiveAt, duration);
    timeline.prune(this.historyNeededFrom());
    this.parameters.set(name, timeline);
    for (const session of this.sessions)
      for (const [id, layer] of Object.entries(session.score.layers))
        if (layer.parameter === name)
          if (!musicLayerQuantized(layer))
            this.applyParameter(session.layers[id]!, layer);
  }
  /**
   * The earliest time a reader of parameter history still needs: a bar not
   * yet arranged reads the value at its start, and a quantized layer the
   * value at its next unread beat. After a late tick either can be before
   * now. Every later time is still needed too, so history before this time
   * can go.
   */
  private historyNeededFrom(): number {
    let from = this.controlTime;
    for (const session of this.sessions) {
      from = Math.min(from, session.start + session.planner.end);
      if (Object.keys(session.quantized).length)
        from = Math.min(
          from,
          session.start + session.planner.timeOfBeat(session.layerBeat),
        );
    }
    return from;
  }
  private get controlTime(): number {
    return this.pauseTime ?? this.audio.currentTime;
  }
  private parameterValues(time = this.controlTime): Record<string, number> {
    return Object.fromEntries(
      [...this.parameters].map(([name, timeline]) => [
        name,
        timeline.valueAt(time),
      ]),
    );
  }
  private applyParameter(channel: string, layer: MusicLayer): void {
    if (layer.parameter === undefined) return;
    const timeline = this.parameters.get(layer.parameter);
    if (!timeline) return;
    const points = timeline.events(this.controlTime);
    const delta = this.audio.currentTime - this.controlTime;
    const gain = (value: number): number =>
      musicLayerShare(layer, { [layer.parameter!]: value });
    const first = points[0]!;
    this.audio.setChannelVolume(channel, gain(first.value), {
      at: Math.max(this.audio.currentTime, first.at + delta),
    });
    for (let i = 1; i < points.length; i++) {
      const previous = points[i - 1]!;
      const point = points[i]!;
      if (point.curve === "step") {
        this.audio.setChannelVolume(channel, gain(point.value), {
          at: Math.max(this.audio.currentTime, point.at + delta),
        });
        continue;
      }
      const [low, high] = layer.parameterRange ?? [0, 1];
      const crossings = [low, high]
        .filter(
          (value) =>
            value > Math.min(previous.value, point.value) &&
            value < Math.max(previous.value, point.value),
        )
        .map((value) => ({
          value,
          at:
            previous.at +
            ((point.at - previous.at) * (value - previous.value)) /
              (point.value - previous.value),
        }));
      crossings.push(point);
      crossings.sort((a, b) => a.at - b.at);
      let from = previous.at;
      for (const end of crossings) {
        this.audio.setChannelVolume(channel, gain(end.value), {
          at: Math.max(this.audio.currentTime, from + delta),
          duration: end.at - from,
        });
        from = end.at;
      }
    }
  }
  /** Schedule a source at the next musical grid line. */
  cue(source: SoundRef, options: MusicCueOptions = {}): SoundHandle {
    this.assertActive();
    if (this.pauseTime !== undefined)
      throw new Error("MusicPlayer.cue: resume music before scheduling a cue.");
    if (!this.audio.hasSound(source))
      throw new Error(
        `MusicPlayer.cue: missing sound "${typeof source === "string" ? source : source.path}".`,
      );
    finite("MusicPlayer.cue.grid", options.grid ?? 0.5, 1 / 128, 1024);
    finite("MusicPlayer.cue.volume", options.volume ?? 1, 0, 1);
    finite("MusicPlayer.cue.rootNote", options.rootNote ?? 60, 0, 127);
    if (options.note !== undefined)
      finite("MusicPlayer.cue.note", options.note, 0, 127);
    if (options.followHarmony && options.note === undefined)
      throw new Error("MusicPlayer.cue: followHarmony requires note.");
    if (!this.sessions.length)
      throw new Error(
        "MusicPlayer.cue: start and unlock music before scheduling a cue.",
      );
    const at = this.quantize(
      options.grid ?? 0.5,
      this.audio.currentTime + this.audio.lookahead,
    );
    const owner = (this.current(at) ?? this.sessions.at(-1))!;
    let note = options.note;
    if (options.followHarmony && note !== undefined) {
      const chord = this.harmonyAt(at);
      if (!chord.length)
        throw new Error(
          "MusicPlayer.cue: no authored harmony at the cue time.",
        );
      note = nearestTone(note, chord);
    }
    return this.audio.play(source, {
      channel: owner.channel,
      at,
      volume: options.volume ?? 1,
      speed:
        note === undefined
          ? 1
          : 2 ** ((note - this.rootNoteOf(source, options.rootNote)) / 12),
    });
  }
  /**
   * The first grid line, `grid` quarter-note beats apart, at or after `time`.
   * Grid lines count from the song start. Past the arranged bars the answer
   * is an estimate at the last arranged bar's tempo. Read-only: for a grid
   * that is not above 0, or a time or grid that is not finite, the result is
   * undefined.
   */
  quantize(grid = 1, time = this.audio.currentTime): number {
    const session = this.current(time) ?? this.sessions[0];
    if (!session) return time;
    const { planner } = session;
    const beat = planner.beatAt(time - session.start);
    const line = Math.max(0, Math.ceil(beat / grid - 1e-9)) * grid;
    return session.start + planner.timeOfBeat(line);
  }
  /**
   * Musical position at `time` (default now), or null before a song starts.
   * Frozen while paused. Past the arranged bars it is an estimate at the
   * last arranged bar's tempo. With `{ audible: true }` it is the position
   * the player hears: `audio.outputLatency` seconds earlier, also while
   * paused. Read-only: for a time that is not finite the result is
   * undefined.
   */
  position(
    time = this.audio.currentTime,
    options: MusicPositionOptions = {},
  ): MusicPosition | null {
    const latency = options.audible ? this.audio.outputLatency : 0;
    const t = Math.max(0, (this.pauseTime ?? time) - latency);
    const session = this.current(t);
    if (!session) return null;
    const bar = session.planner.barAt(t - session.start);
    const beat = session.planner.beatAt(t - session.start);
    return {
      beat,
      bar: bar.bar,
      beatInBar: beat - bar.beat,
      beatsPerBar: bar.beatsPerBar,
      phase: beat % 1,
      bpm: bar.bpm,
    };
  }
  /**
   * The chord at `time`, as MIDI pitches. Empty without harmony. Past the
   * arranged bars the last arranged chord holds. Read-only: for a time that
   * is not finite the result is undefined.
   */
  harmonyAt(time = this.audio.currentTime): readonly number[] {
    return [...this.chordAt(time).chord];
  }
  /**
   * The key at `time` (default now) as a pitch class, 0–11 (C = 0): the
   * `key` of the latest harmony entry that set one. Null without a song or
   * before any entry sets a key. Read-only: for a time that is not finite
   * the result is undefined.
   */
  keyAt(time = this.audio.currentTime): number | null {
    return this.chordAt(time).key;
  }
  private chordAt(time: number): MusicChordState {
    const session = this.current(time) ?? this.sessions[0];
    if (!session) return { chord: [], root: null, key: null };
    return session.planner.harmonyAt(time - session.start);
  }
  /**
   * Play a short phrase, such as a stinger, on the next `grid` line of the
   * playing song (default every beat), at the song's tempo. `notes` is a list
   * or a function of the harmony and seconds per beat at the phrase start;
   * beats count from the phrase start. With no song playing it starts after
   * the lookahead, at `options.bpm` over `options.harmony`. `duck` lowers the
   * song while the phrase sounds. Throws for invalid notes or options, an
   * unknown instrument, or while paused, before booking anything.
   */
  phrase(
    notes: MusicPhraseNotes,
    options: MusicPhraseOptions = {},
  ): MusicPhrase {
    this.assertActive();
    if (this.pauseTime !== undefined)
      throw new Error("MusicPlayer.phrase: resume music before a phrase.");
    const method = "MusicPlayer.phrase";
    finite(`${method}.grid`, options.grid ?? 1, 1 / 128, 1024);
    finite(`${method}.bpm`, options.bpm ?? 120, 20, 400);
    const fallback = options.harmony
      ? validateHarmony(
          `${method}.harmony`,
          [{ ...options.harmony, beat: 0 }],
          1,
          "phrase",
        )[0]
      : undefined;
    if (options.duck) {
      finite(`${method}.duck.amountDb`, options.duck.amountDb, -60, 0);
      finite(`${method}.duck.attack`, options.duck.attack ?? 0.05, 0, 30);
      finite(`${method}.duck.release`, options.duck.release ?? 0.3, 0, 30);
      const target = options.duck.target;
      if (
        target !== undefined &&
        !this.audio.getChannelNames().includes(target)
      )
        throw new Error(`${method}.duck: unknown channel "${target}".`);
    }
    if (
      options.channel !== undefined &&
      !this.audio.getChannelNames().includes(options.channel)
    )
      throw new Error(`${method}: unknown channel "${options.channel}".`);
    let instruments: CompiledSong["instruments"] | undefined;
    if (options.instruments) {
      const compiled: Record<string, CompiledInstrument> = {};
      for (const [name, instrument] of Object.entries(options.instruments)) {
        compiled[name] = compileInstrument(`${method} ${name}`, instrument);
        for (const { source } of instrument.samples)
          if (!this.audio.hasSound(source))
            throw new Error(
              `${method} ${name}: missing sound "${typeof source === "string" ? source : source.path}".`,
            );
      }
      instruments = compiled;
    }
    let at = this.audio.currentTime + this.audio.lookahead;
    let owner: Session | undefined;
    let secondsPerBeat = 60 / (options.bpm ?? 120);
    let harmony = musicChordState(fallback, null);
    if (this.sessions.length) {
      at = this.quantize(options.grid ?? 1, at);
      // The song playing at the phrase start, not one queued after it.
      const session = this.current(at) ?? this.sessions.at(-1)!;
      const bar = session.planner.barAt(at - session.start);
      secondsPerBeat = 60 / bar.bpm;
      harmony = session.planner.harmonyAt(at - session.start);
      owner = session;
    }
    instruments ??= owner?.score.instruments;
    if (!instruments)
      throw new Error(
        `${method}: pass instruments, or play a song whose instruments it uses.`,
      );
    const known = instruments;
    const list =
      typeof notes === "function" ? notes(harmony, secondsPerBeat) : notes;
    if (!Array.isArray(list))
      throw new Error(`${method}: notes must be an array.`);
    list.forEach((note: MusicBarNote, i) => {
      const label = `${method}.notes[${i}]`;
      finite(`${label}.beat`, note.beat, 0, 1024);
      if (!Object.hasOwn(known, note.instrument))
        throw new Error(`${label}: unknown instrument "${note.instrument}".`);
      validateNote(label, note);
    });
    const voicer = new MusicVoicer(
      instruments,
      (source) => this.audio.getSoundMetadata(source)?.rootNote,
    );
    const channel = options.channel ?? this.options.channel ?? "music";
    // Voice every note and check its sample before booking any, so a sound
    // removed since the song started fails the whole phrase up front.
    const voicedNotes = [...list]
      .sort((a, b) => a.beat - b.beat)
      .map((note) =>
        voicer.voice(
          note,
          at + note.beat * secondsPerBeat,
          secondsPerBeat,
          note.velocity ?? 1,
        ),
      );
    for (const voiced of voicedNotes)
      if (!this.audio.hasSound(voiced.source))
        throw new Error(
          `${method} ${voiced.instrument}: missing sound "${typeof voiced.source === "string" ? voiced.source : voiced.source.path}".`,
        );
    const handles: SoundHandle[] = [];
    // An instrument with a gain above 1 plays through a channel of its own
    // that carries the gain, for as long as the phrase may sound.
    const phraseId = ++this.phraseId;
    const boosts = new Map<string, string>();
    let end = at;
    for (const voiced of voicedNotes) {
      let voiceChannel = channel;
      if (voiced.gain !== 1) {
        const made = boosts.get(voiced.instrument);
        voiceChannel =
          made ?? `${this.namespace}-phrase-${phraseId}/${voiced.instrument}`;
        if (!made) {
          this.audio.createChannel(voiceChannel, {
            parent: channel,
            gain: voiced.gain,
          });
          boosts.set(voiced.instrument, voiceChannel);
        }
      }
      const handle = this.audio.play(voiced.source, {
        channel: voiceChannel,
        at: voiced.time,
        volume: voiced.volume,
        pan: voiced.pan,
        speed: voiced.speed,
        loop: voiced.loop,
      });
      if (voiced.bend)
        handle.setSpeed(voiced.bend.speed, {
          at: voiced.bend.at,
          duration: voiced.bend.duration,
        });
      handle.release({ at: voiced.releaseAt, duration: voiced.release });
      handles.push(handle);
      end = Math.max(end, voiced.releaseAt + voiced.release);
    }
    if (options.duck) {
      const targets = options.duck.target
        ? [options.duck.target]
        : owner
          ? [owner.channel]
          : [];
      const attack = options.duck.attack ?? 0.05;
      for (const target of targets)
        this.audio.duck(target, {
          amountDb: options.duck.amountDb,
          at,
          attack,
          hold: Math.max(0, end - at - attack),
          release: options.duck.release ?? 0.3,
        });
    }
    // A phrase stays tracked while any of its voices plays. A pause moves
    // their end, so the booked end time cannot tell.
    for (const phrase of this.phrases)
      if (!phrase.handles.some((handle) => handle.playing))
        this.forgetPhrase(phrase);
    const entry = { handles, channels: [...boosts.values()] };
    this.phrases.add(entry);
    return {
      at,
      duration: end - at,
      stop: () => {
        for (const handle of handles) handle.stop();
        this.forgetPhrase(entry);
      },
    };
  }
  /** Stop the sounding and booked notes and hold the beat until `resume()`. */
  pause(): void {
    this.ownPaused = true;
    this.reconcilePause();
  }
  /** Continue from the held beat with the next note. A channel pause still holds. */
  resume(): void {
    this.ownPaused = false;
    this.reconcilePause();
  }
  private reconcilePause(): void {
    const paused = this.ownPaused || this.channelPaused;
    if (paused && this.pauseTime === undefined) {
      this.pauseTime = this.audio.currentTime;
      for (const session of this.sessions) {
        this.audio.stopChannel(session.channel);
        this.audio.pauseChannel(session.channel);
      }
    } else if (!paused && this.pauseTime !== undefined) {
      const delta = this.audio.currentTime - this.pauseTime;
      for (const timeline of this.parameters.values())
        timeline.shift(this.pauseTime, delta);
      if (this.pending?.options.at !== undefined)
        this.pending.options.at += delta;
      this.pauseTime = undefined;
      for (const session of [...this.sessions]) {
        session.start += delta;
        session.end += delta;
        session.removeAt += delta;
        session.booked.clear();
        this.audio.resumeChannel(session.channel);
        session.cursor = session.planner.firstNoteAt(
          this.audio.currentTime - session.start,
        );
      }
    }
  }
  /**
   * Stop the song's notes and forget the song, including one waiting for
   * unlock. Phrases keep sounding; `stopPhrases()` ends them. An explicit
   * `pause()` stays in force: a later `play()` waits for `resume()`.
   */
  stop(): void {
    for (const session of this.sessions)
      this.audio.removeChannel(session.channel);
    this.sessions.length = 0;
    this.pending = undefined;
  }
  /** Stop every phrase that may still sound. */
  stopPhrases(): void {
    for (const phrase of [...this.phrases]) {
      for (const handle of phrase.handles) handle.stop();
      this.forgetPhrase(phrase);
    }
  }
  /** Stop tracking a phrase and remove the channels made for it. */
  private forgetPhrase(phrase: {
    handles: SoundHandle[];
    channels: string[];
  }): void {
    this.phrases.delete(phrase);
    for (const channel of phrase.channels) this.audio.removeChannel(channel);
  }
  /** Stop playback and phrases and release the scheduler and pause subscriptions. */
  dispose(): void {
    if (this.disposed) return;
    this.stop();
    this.stopPhrases();
    this.unsubscribe();
    this.unsubscribePause();
    this.disposed = true;
  }
  /** State, song id, position, parameters and note counters for inspection. */
  getDiagnostics(): MusicDiagnostics {
    return {
      state: this.disposed
        ? "disposed"
        : this.pauseTime !== undefined
          ? "paused"
          : this.pending
            ? "pending"
            : this.sessions.length
              ? "playing"
              : "stopped",
      song:
        (this.current(this.audio.currentTime) ?? this.sessions[0])?.score.id ??
        this.pending?.score.id ??
        null,
      position: this.position(),
      parameters: this.parameterValues(),
      scheduledNotes: this.scheduled,
      droppedNotes: this.dropped,
      transitions: this.transitionCount,
    };
  }
  private assertActive(): void {
    if (this.disposed) throw new Error("MusicPlayer: player is disposed.");
  }
  private prepare(song: MusicSong): CompiledSong {
    const score = compileSong(song);
    for (const [name, instrument] of Object.entries(score.instruments))
      for (const { source } of instrument.samples)
        if (!this.audio.hasSound(source))
          throw new Error(
            `${song.tracks ? "MusicTrack" : "MusicInstrument"} ${name}: missing sound "${typeof source === "string" ? source : source.path}".`,
          );
    return score;
  }
  /** The authored root note, else the sound's registered one, else middle C. */
  private rootNoteOf(source: SoundRef, authored: number | undefined): number {
    return authored ?? this.audio.getSoundMetadata(source)?.rootNote ?? 60;
  }
  private begin(score: CompiledSong, start: number, fade: number): void {
    const parent = this.options.channel ?? "music";
    const channel = `${this.namespace}-${++this.sessionId}`;
    // The channel's gain is the song's, which can be above 1. Its volume is
    // left for fades: 1 while the song plays, 0 before a fade-in and after a
    // transition.
    this.audio.createChannel(channel, {
      parent,
      volume: fade > 0 ? 0 : 1,
      gain: score.gain,
    });
    if (fade > 0)
      this.audio.setChannelVolume(channel, 1, {
        at: start,
        duration: fade,
      });
    const layers: Record<string, string> = {};
    const quantized: Session["quantized"] = {};
    const values = this.parameterValues();
    for (const [name, layer] of Object.entries(score.layers)) {
      const id = `${channel}/${name}`;
      layers[name] = id;
      let volume = musicLayerShare(layer, values);
      if (musicLayerQuantized(layer)) {
        // Silent until beat 0 reads the parameter at the song's start: a
        // queued song judges its layers from then, not from now.
        volume = 0;
        quantized[name] = { active: false, level: 0 };
      }
      this.audio.createChannel(id, {
        parent: channel,
        volume,
        gain: layer.gain ?? 1,
      });
      if (!quantized[name]) this.applyParameter(id, layer);
    }
    // The planner reads parameters at the session's start, which resume moves.
    const clock = { start };
    const planner = new MusicPlanner(
      score,
      {
        seed: this.options.seed ?? 1,
        humanize: this.options.humanize ?? 0,
        humanizeVelocity: this.options.humanizeVelocity ?? 0,
        rootNoteOf: (source) => this.audio.getSoundMetadata(source)?.rootNote,
      },
      (barStart) => this.parameterValues(clock.start + barStart),
      (run) => {
        let bar: ValidBar | undefined;
        this.boundary.wrapCallback(
          () => {
            bar = run();
          },
          { kind: "Music arrange", ...(score.id ? { event: score.id } : {}) },
        );
        return bar!;
      },
      (bar) => {
        if (!bar.sends) return;
        const channels = this.audio.getChannelNames();
        for (const target of Object.keys(bar.sends)) {
          if (!channels.includes(target))
            throw new Error(
              `MusicBar sends: unknown target channel "${target}".`,
            );
          if (target === channel || target.startsWith(`${channel}/`))
            throw new Error(
              `MusicBar sends: "${target}" is one of the song's own channels.`,
            );
        }
      },
    );
    const session: Session = {
      score,
      planner,
      channel,
      layers,
      boosts: new Map(),
      get start() {
        return clock.start;
      },
      set start(value: number) {
        clock.start = value;
      },
      cursor: 0,
      booked: new Set(),
      sent: 0,
      quantized,
      layerBeat: 0,
      end: Infinity,
      removeAt: Infinity,
    };
    this.sessions.push(session);
  }
  private startPending(now: number): void {
    if (!this.pending) return;
    const { score, options } = this.pending;
    this.begin(score, options.at ?? now + 0.03, options.fade ?? 0);
    this.pending = undefined;
  }
  private current(time: number): Session | undefined {
    return this.sessions
      .filter((s) => s.start <= time + 1e-9 && time < s.end)
      .at(-1);
  }
  private tick(now: number, horizon: number): void {
    if (this.pauseTime !== undefined) return;
    this.startPending(now);
    for (const session of [...this.sessions]) {
      // A song that ended stays listed for the output latency, so the
      // audible position can still read its last moments.
      if (now >= session.removeAt + this.audio.outputLatency) {
        this.audio.removeChannel(session.channel);
        this.sessions.splice(this.sessions.indexOf(session), 1);
        continue;
      }
      this.book(session, now, horizon);
    }
  }
  private book(session: Session, now: number, horizon: number): void {
    const { planner } = session;
    const jitter = this.options.humanize ?? 0;
    const limit = Math.min(horizon, session.end);
    // Every note whose earliest start falls before the horizon is arranged.
    // A throwing arrange ends this tick here; the next tick tries that bar
    // again.
    planner.ensureTime(limit + jitter - session.start);
    // Notes the session should have booked by now are missed. Notes after
    // its end belong to a transition, which cancelled them.
    const skip = planner.firstNoteAt(
      Math.min(now - jitter, session.end) - session.start,
    );
    const past = Math.min(session.cursor, skip);
    if (skip > session.cursor) {
      let missed = skip - session.cursor;
      for (const index of session.booked)
        if (index < skip) {
          session.booked.delete(index);
          missed--;
        }
      this.dropped += missed;
      session.cursor = skip;
    }
    this.applySends(session, now);
    this.updateLayers(session, now, limit);
    // Humanize moves each note by up to `jitter`, so a note can start
    // before the one listed ahead of it. Every note whose earliest start
    // falls before the horizon is checked, not only the notes up to the
    // first one a later tick owns.
    let guard = 0;
    for (let index = session.cursor; ; index++) {
      if (++guard > 100000)
        throw new Error(
          "MusicPlayer: scheduling horizon exceeds 100000 notes.",
        );
      const note = planner.note(index);
      if (!note || session.start + note.nominal - jitter >= limit) break;
      if (session.booked.has(index)) continue;
      const at = session.start + note.time;
      // A later tick owns this note.
      if (at >= horizon) continue;
      session.booked.add(index);
      if (at < now - 1e-6) {
        this.dropped++;
        continue;
      }
      if (at >= session.end) continue;
      const handle = this.audio.play(note.source, {
        channel:
          note.gain === 1
            ? session.layers[note.layer]!
            : this.boostChannel(
                session,
                note.layer,
                note.instrument,
                note.gain,
              ),
        at,
        volume: note.volume,
        pan: note.pan,
        speed: note.speed,
        loop: note.loop,
      });
      if (note.bend)
        handle.setSpeed(note.bend.speed, {
          at: session.start + note.bend.at,
          duration: note.bend.duration,
        });
      const releaseAt = session.start + note.releaseAt;
      handle.release({ at: releaseAt, duration: note.release });
      if (session.removeAt !== Infinity)
        handle.stop(Math.min(session.removeAt, releaseAt + note.release));
      this.scheduled++;
    }
    while (session.booked.delete(session.cursor)) session.cursor++;
    // Keep booked notes that have not started: resume books them again.
    planner.prune(past, now - session.start);
  }
  /**
   * The channel under `layer` that carries an instrument gain above 1. A
   * voice's volume stops at 1, so the notes of such an instrument play
   * through this channel instead of the layer's.
   */
  private boostChannel(
    session: Session,
    layer: string,
    instrument: string,
    gain: number,
  ): string {
    const key = `${layer}\u0000${instrument}`;
    let id = session.boosts.get(key);
    if (id) return id;
    const parent = session.layers[layer]!;
    id = `${parent}/${instrument}`;
    // A layer can be named like another layer followed by an instrument.
    const taken = this.audio.getChannelNames();
    while (taken.includes(id)) id += "+";
    this.audio.createChannel(id, { parent, gain });
    session.boosts.set(key, id);
    return id;
  }
  /**
   * Move beat-quantized layers. Each beat line before `limit`, inside the
   * arranged bars, reads the parameter at that beat: a layer comes in over
   * `fadeIn` beats, leaves over `fadeOut`, and moves between audible gains
   * over one beat (`"beat"`) or like a fade (`"fade"`). Beat lines count
   * whole quarter notes from the song start, as `quantize(1)` does.
   */
  private updateLayers(session: Session, now: number, limit: number): void {
    const names = Object.keys(session.quantized);
    const last = session.planner.arranged.at(-1);
    if (!names.length || !last) return;
    const arrangedEnd = last.beat + last.beatsPerBar;
    for (let guard = 0; guard < 100000; guard++) {
      // Only bars booking has arranged: a beat line never arranges a bar.
      if (session.layerBeat >= arrangedEnd - 1e-9) return;
      const offset = session.planner.timeOfBeat(session.layerBeat);
      const time = session.start + offset;
      if (time >= limit) return;
      const bar = session.planner.barAt(offset);
      const secondsPerBeat = 60 / bar.bpm;
      for (const name of names) {
        const layer = session.score.layers[name]!;
        const state = session.quantized[name]!;
        const value =
          this.parameters.get(layer.parameter ?? "")?.valueAt(time) ?? 0;
        const active = musicLayerActive(layer, value, state.active);
        const level = active ? musicLayerLevel(layer, value) : 0;
        state.active = active;
        if (Math.abs(level - state.level) < 1e-6) continue;
        // Beat 0 sets where the song starts, without a fade.
        const beats =
          session.layerBeat === 0
            ? 0
            : layer.move === "beat" && level > 0 && state.level > 0
              ? 1
              : level > state.level
                ? (layer.fadeIn ?? 1)
                : (layer.fadeOut ?? 2 * bar.beatsPerBar);
        this.audio.setChannelVolume(session.layers[name]!, level, {
          at: Math.max(now, time),
          duration: beats * secondsPerBeat,
        });
        state.level = level;
      }
      session.layerBeat++;
    }
  }
  /** Set each newly arranged bar's send levels at the bar start. */
  private applySends(session: Session, now: number): void {
    for (const bar of session.planner.arranged) {
      if (bar.bar < session.sent) continue;
      session.sent = bar.bar + 1;
      for (const [target, level] of Object.entries(bar.sends ?? {}))
        this.audio.setChannelSend(session.channel, target, level, {
          at: Math.max(now, session.start + bar.start),
        });
    }
  }
}
/** The chord tone, in any octave, nearest `note`. */
function nearestTone(note: number, chord: readonly number[]): number {
  let best = note;
  let distance = Infinity;
  for (const tone of chord) {
    const candidate = tone + 12 * Math.round((note - tone) / 12);
    const d = Math.abs(candidate - note);
    if (d < distance) {
      best = candidate;
      distance = d;
    }
  }
  return best;
}
