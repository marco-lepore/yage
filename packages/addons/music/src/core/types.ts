import type { SoundRef } from "@yagejs/audio";
import type { ErrorBoundary, RandomService } from "@yagejs/core";
/** One note of a track. */
export interface MusicNote {
  /** Quarter-note beats from the pattern start. Fractional beats are allowed. */
  beat: number;
  /** MIDI pitch. Omit to play a recording at its original rate. */
  note?: number;
  /** Held quarter-note beats. Default 1. */
  duration?: number;
  /**
   * How hard the note is played, 0..1, shaped by the instrument's
   * `velocityCurve`. Default 1. To make notes louder than velocity 1, raise a
   * gain.
   */
  velocity?: number;
  /** Semitones the pitch glides by after the note starts, -48 to 48. Default 0. */
  bend?: number;
  /** Quarter-note beats the bend takes. Default: the note's duration. */
  bendTime?: number;
}
/** How an instrument plays its notes; shared by tracks and instruments. */
export interface MusicVoicing {
  /** Stereo position, -1 to 1. Default 0. */
  pan?: number;
  /** Loop the sample's registered sustain region while the note is held. */
  sustain?: boolean;
  /** Seconds to fade out after the held duration. Default 0.05. */
  release?: number;
  /** Longest a note is held, in seconds, whatever its duration. Default: no limit. */
  maxHold?: number;
  /**
   * Exponent from note velocity to volume, 0.25–4. Above 1 soft notes get
   * quieter; below 1 they get louder. Default 1.
   */
  velocityCurve?: number;
  /**
   * Share of the player's `humanize` this instrument gets, 0–1. Use a small
   * value for drums that must stay tight. Default 1.
   */
  humanize?: number;
}
/**
 * One layer of a pattern song: a source played at the track's notes. Its
 * gain, parameter and fade fields work as a `MusicLayer`'s.
 */
export interface MusicTrack extends MusicVoicing, MusicLayer {
  /** Recorded or registered sound the notes play. */
  source: SoundRef;
  /** Notes inside one pattern; the pattern repeats. */
  notes: readonly MusicNote[];
  /**
   * MIDI pitch the source sounds at its original rate. Default: the root note
   * registered with the sound (a synth instrument, or `sound(path, { rootNote })`),
   * else 60.
   */
  rootNote?: number;
}
/** One recording of an instrument. */
export interface MusicSample {
  /** Recorded or registered sound. */
  source: SoundRef;
  /**
   * MIDI pitch the sample sounds at its original rate. Default: the root note
   * registered with the sound, else 60.
   */
  rootNote?: number;
}
/**
 * An instrument of an arranged song: one or more samples. A note plays the
 * sample whose root note is nearest its pitch. Samples that share a root note
 * are variants of it and take turns, in order.
 */
export interface MusicInstrument extends MusicVoicing {
  /** At least one sample. */
  samples: readonly MusicSample[];
  /** Linear gain of every note, 0 to 16 (+24 dB). Default 1. */
  gain?: number;
  /**
   * Transpose samples to the note's pitch. `false` plays every sample at its
   * original rate and uses the pitch only to choose the sample, as in a drum
   * kit. Default true.
   */
  pitched?: boolean;
}
/** A channel of the song whose gain follows a gameplay parameter. */
export interface MusicLayer {
  /** Linear gain, 0 to 16 (+24 dB). Default 1. */
  gain?: number;
  /** Named 0..1 gameplay parameter controlling this layer. Defaults to 0. */
  parameter?: string;
  /** Parameter endpoints for silent and full gain. Default [0, 1]. */
  parameterRange?: readonly [number, number];
  /**
   * Parameter value, 0..1, at which a silent layer comes in. Requires `off`.
   * With `on` and `off` the layer plays at full `gain` (or along
   * `parameterRange`, when set) until the parameter falls below `off`.
   */
  on?: number;
  /** Parameter value below which a playing layer leaves, 0..`on`. Requires `on`. */
  off?: number;
  /** Quarter-note beats a layer takes to come in, 0–64. Default 1. */
  fadeIn?: number;
  /** Quarter-note beats a layer takes to leave, 0–64. Default two bars. */
  fadeOut?: number;
  /**
   * How a playing layer moves to another audible gain: `"beat"` over one beat,
   * `"fade"` like coming in (a rise, over `fadeIn`) or leaving (a fall, over
   * `fadeOut`). Default `"fade"`.
   */
  move?: "beat" | "fade";
}
/** A chord that holds from `beat` until the next chord. */
export interface MusicHarmony {
  /**
   * Quarter-note position: in the repeating pattern of a pattern song, or in
   * the bar of an arranged song.
   */
  beat: number;
  /** MIDI pitches. Cues can choose the nearest chord tone. */
  chord: readonly number[];
  /** Pitch class of the chord's root, 0–11 (C = 0). Default: the lowest chord tone's. */
  root?: number;
  /**
   * Pitch class of the key from this chord on, 0–11 (C = 0). It holds until a
   * later entry sets another; `MusicPlayer.keyAt` reports it.
   */
  key?: number;
}
/** The harmony at one time, as `phrase` passes it to a note function. */
export interface MusicChordState {
  /** MIDI pitches; empty without harmony. */
  chord: readonly number[];
  /** Pitch class of the root, or null without harmony. */
  root: number | null;
  /** Pitch class of the key, or null when no harmony entry has set one. */
  key: number | null;
}
/** One note of an arranged bar. */
export interface MusicBarNote extends MusicNote {
  /** Quarter-note beats from the start of the bar, before the bar's end. */
  beat: number;
  /** Name of an instrument of the song. */
  instrument: string;
  /** Layer the note plays through. Default: the instrument's name. */
  layer?: string;
}
/** Swing: delay alternate subdivisions by `amount * subdivision`. */
export interface MusicSwing {
  /** Quarter-note beats per subdivision; 0.5 swings eighth notes. */
  subdivision: number;
  /** 0–0.75; 1/3 gives a 2:1 ratio. */
  amount: number;
}
/** The notes and settings `arrange` returns for one bar. */
export interface MusicBar {
  /** Quarter notes per minute for this bar, 20–400. Default: the song's bpm. */
  bpm?: number;
  /** Swing for this bar. Default: the song's swing. */
  swing?: MusicSwing;
  /** Chords that start in this bar. Without one, the previous chord holds. */
  harmony?: readonly MusicHarmony[];
  /** Notes that start in this bar. */
  notes: readonly MusicBarNote[];
  /**
   * Send levels of the song's channel from the start of this bar: target
   * channel → linear level, 0–4. A level holds until a later bar changes it.
   */
  sends?: Readonly<Record<string, number>>;
}
/**
 * Returns bar `bar` (zero-based) of an arranged song. `parameters` holds every
 * named parameter at the bar's start. `random` is a generator seeded from the
 * player's seed and the bar index, so the same seed gives the same song.
 */
export type MusicArranger = (
  bar: number,
  parameters: Readonly<Record<string, number>>,
  random: RandomService,
) => MusicBar;
interface MusicSongBase {
  /** Name reported by diagnostics. */
  id?: string;
  /** Quarter notes per minute, 20–400. Default 120. */
  bpm?: number;
  /** Numerator and denominator. Default [4, 4]. BPM always counts quarter notes. */
  meter?: readonly [number, number];
  /** Linear gain for the whole song, 0 to 16 (+24 dB). Default 1. */
  gain?: number;
  /** Delay alternate subdivisions by amount * subdivision. 1/3 gives a 2:1 ratio. */
  swing?: MusicSwing;
}
/** A repeating pattern of tracks with its tempo, meter and harmony. */
export interface MusicPatternSong extends MusicSongBase {
  /** Pattern length in bars. Default 1. */
  bars?: number;
  /** Track name → track. Names appear in channel names and diagnostics. */
  tracks: Readonly<Record<string, MusicTrack>>;
  /** Chords for harmony-following cues. The first starts at beat 0. */
  harmony?: readonly MusicHarmony[];
  arrange?: never;
  instruments?: never;
  layers?: never;
}
/** A song that `arrange` writes one bar at a time, in order. */
export interface MusicArrangedSong extends MusicSongBase {
  /** Instrument name → instrument. Notes name these. */
  instruments: Readonly<Record<string, MusicInstrument>>;
  /**
   * Layer name → layer. Every instrument also has a layer of its own name,
   * which an entry with that name configures.
   */
  layers?: Readonly<Record<string, MusicLayer>>;
  /** Called once per bar, in order, shortly before the bar plays. */
  arrange: MusicArranger;
  tracks?: never;
  bars?: never;
  harmony?: never;
}
/** A pattern of tracks, or a song arranged bar by bar. */
export type MusicSong = MusicPatternSong | MusicArrangedSong;
/** Options for `MusicPlayer` and `MusicComponent`. */
export interface MusicOptions {
  /** Parent channel for the song's channels. Default `music`. */
  channel?: string;
  /** Reproducible uint32 seed. Default 1. */
  seed?: number;
  /** Maximum onset jitter in seconds. Default 0, limited to 0.02. */
  humanize?: number;
  /** Largest share a note's velocity varies by, 0–1. Default 0. */
  humanizeVelocity?: number;
  /** Initial 0..1 values of named parameters. */
  parameters?: Readonly<Record<string, number>>;
  /**
   * Records a throwing `arrange`. `MusicComponent` passes the engine's.
   * Default: a boundary of the player's own that logs to the console.
   */
  errorBoundary?: ErrorBoundary;
}
/** Options for `planMusic`. */
export interface MusicPlanOptions {
  /** Bars to arrange, from bar 0. An integer 1–100000. */
  bars: number;
  /** 0..1 values of named parameters, constant over the plan. */
  parameters?: Readonly<Record<string, number>>;
  /** As `MusicOptions.seed`. Default 1. */
  seed?: number;
  /** As `MusicOptions.humanize`. Default 0. */
  humanize?: number;
  /** As `MusicOptions.humanizeVelocity`. Default 0. */
  humanizeVelocity?: number;
  /**
   * The registered root note of a source, for samples without `rootNote`.
   * Pass `(source) => audio.getSoundMetadata(source)?.rootNote` to match a
   * player. Default: none, so those samples count as MIDI 60.
   */
  rootNoteOf?: (source: SoundRef) => number | undefined;
}
/** A pitch glide on a planned note. */
export interface MusicPlannedBend {
  /** Playback rate at the end of the glide. */
  speed: number;
  /** Seconds from the song start the glide begins. */
  at: number;
  /** Seconds the glide takes. */
  duration: number;
}
/** One note as the player books it. Times count seconds from the song start. */
export interface MusicPlannedNote {
  /** Zero-based bar the note starts in. */
  bar: number;
  /** Position among every note of the song, from 0. */
  index: number;
  /** Start, timing humanize included. */
  time: number;
  instrument: string;
  layer: string;
  /** The sample chosen for the note's pitch and turn. */
  source: SoundRef;
  /**
   * The volume the note's sound plays at, 0–1: velocity, its humanize and the
   * curve, times the instrument gain up to 1.
   */
  volume: number;
  /**
   * The instrument gain above 1, which the player sets on the channel the
   * note plays through. 1 for an instrument gain of 1 or less. The note's
   * level before its layer and song is `volume * gain`.
   */
  gain: number;
  pan: number;
  /** Playback rate at the start. */
  speed: number;
  bend?: MusicPlannedBend;
  /** When the release starts: the held duration after `time`. */
  releaseAt: number;
  /** Release length in seconds. */
  release: number;
  /** Whether the sample's sustain region loops while held. */
  loop: boolean;
}
/** One bar as the player plays it. */
export interface MusicPlannedBar {
  /** Zero-based bar index. */
  bar: number;
  /** Seconds from the song start. */
  start: number;
  bpm: number;
  /** Quarter-note beats from the song start to this bar. */
  beat: number;
  beatsPerBar: number;
  /** Chords that start in the bar; beats count from the bar start. */
  harmony: readonly MusicHarmony[];
  /** Send levels set at the bar start. */
  sends?: Readonly<Record<string, number>>;
}
/** What `planMusic` returns. */
export interface MusicPlan {
  bars: readonly MusicPlannedBar[];
  /** Every note, in booking order. */
  notes: readonly MusicPlannedNote[];
  /** Seconds from the song start to the end of the last bar. */
  duration: number;
}
/** A phrase's notes: beats count from the phrase start. */
export type MusicPhraseNotes =
  | readonly MusicBarNote[]
  | ((
      harmony: MusicChordState,
      secondsPerBeat: number,
    ) => readonly MusicBarNote[]);
/** Options for `MusicPlayer.phrase`. */
export interface MusicPhraseOptions {
  /** Quarter-note grid of the song the phrase starts on. Default 1. */
  grid?: number;
  /** Channel the notes play through. Default: the player's channel. */
  channel?: string;
  /**
   * Instruments the notes name. Default: the playing song's instruments (a
   * pattern song's tracks).
   */
  instruments?: Readonly<Record<string, MusicInstrument>>;
  /** Tempo with no song playing, 20–400. Default 120. */
  bpm?: number;
  /** Harmony with no song playing: chord, and optional root and key pitch classes. */
  harmony?: Omit<MusicHarmony, "beat">;
  /**
   * Lower the playing song while the phrase sounds: `audio.duck` on the
   * song's channel, or on `target`, held for the phrase's length.
   */
  duck?: {
    /** How far to lower, −60 to 0 dB. */
    amountDb: number;
    /** Seconds to reach the level. Default 0.05. */
    attack?: number;
    /** Seconds to recover. Default 0.3. */
    release?: number;
    /** Channel to duck. Default: the playing song's channel. */
    target?: string;
  };
}
/** A phrase booked by `MusicPlayer.phrase`. */
export interface MusicPhrase {
  /** Absolute audio time the phrase starts. */
  at: number;
  /** Seconds from `at` to the end of the last note's release. */
  duration: number;
  /** Stop the phrase's notes. */
  stop(): void;
}
/** Options for `MusicPlayer.position`. */
export interface MusicPositionOptions {
  /**
   * Report what the player hears: the position `audio.outputLatency` seconds
   * earlier, also while paused. Use it to line visuals up with the beat.
   * Default false.
   */
  audible?: boolean;
}
/** Options for `MusicPlayer.play`. */
export interface MusicPlayOptions {
  /** Absolute audio time to start. Default: 30 ms after unlock. */
  at?: number;
  /** Fade-in seconds. Default 0. */
  fade?: number;
}
/** Options for `MusicPlayer.transition`. */
export interface MusicTransitionOptions {
  /** Quarter-note grid for the change, or `"bar"`. Default `"bar"`. */
  grid?: number | "bar";
  /** Crossfade seconds. Default 0.25. */
  fade?: number;
}
/** Options for `MusicPlayer.cue`. */
export interface MusicCueOptions {
  /** Grid in quarter-note beats the cue snaps to. Default 0.5. */
  grid?: number;
  /** MIDI pitch to play. Omit to play the source at its original rate. */
  note?: number;
  /** MIDI pitch of the source. Default: its registered root note, else 60. */
  rootNote?: number;
  /** Linear gain, 0..1. Default 1. */
  volume?: number;
  /** Transpose to the nearest chord tone at the cue time. */
  followHarmony?: boolean;
}
/** Musical position of the playing song. */
export interface MusicPosition {
  /** Quarter-note beats since the song started. */
  beat: number;
  /** Zero-based bar since the song started. */
  bar: number;
  /** Quarter-note beats since the start of the current bar. */
  beatInBar: number;
  /** Quarter-note beats in one bar of the song's meter. */
  beatsPerBar: number;
  /** Fraction of the current beat, 0 to 1. */
  phase: number;
  /** Tempo of the current bar. */
  bpm: number;
}
/** Snapshot returned by `MusicPlayer.getDiagnostics`. */
export interface MusicDiagnostics {
  /** `pending` waits for unlock; `paused` holds the beat. */
  state: "stopped" | "pending" | "playing" | "paused" | "disposed";
  song: string | null;
  position: MusicPosition | null;
  parameters: Readonly<Record<string, number>>;
  /** Notes booked since the player was created. */
  scheduledNotes: number;
  /** Notes skipped because scheduling fell behind. */
  droppedNotes: number;
  /** Calls to `transition` that changed song. */
  transitions: number;
}
