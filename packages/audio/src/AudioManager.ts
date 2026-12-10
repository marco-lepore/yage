import {
  globalRandom,
  type RandomService,
  type ErrorBoundary,
} from "@yagejs/core";
import { SoundHandle } from "./SoundHandle.js";
import { dbToGain } from "./levels.js";
import {
  getSound,
  getSoundMetadata as registeredMetadata,
  type SoundMetadata,
} from "./assets.js";
import { AudioTimeline } from "./AudioTimeline.js";
import {
  assertExponentialRamp,
  automationTiming,
} from "./internal/Automation.js";
import {
  createDuckState,
  duckLoop,
  duckTimeline,
  pruneEnded,
  validateDucks,
  type DuckSpan,
  type DuckState,
} from "./internal/ducks.js";
import {
  aliasOf,
  applyInsertValues,
  buildInsert,
  dropSilentVoices,
  insertControls,
  validateInsertValues,
  validateInserts,
  type InsertState,
} from "./internal/inserts.js";
import {
  assertFadeDuration,
  assertGain,
  assertRange,
  assertPan,
  assertPositive,
  assertSpeed,
  assertTime,
  assertVolume,
} from "./internal/validation.js";
import type {
  AudioAutomationOptions,
  AudioConfig,
  AudioCrossfadeOptions,
  AudioDiagnostics,
  AudioDuckOptions,
  AudioInsertDiagnostics,
  AudioPlayOptions,
  ChannelConfig,
  ChannelInsert,
  InsertValues,
  SoundRef,
  SoundRequestHandle,
  SoundRequestReleaseOptions,
} from "./types.js";
interface SoundRequestState {
  active: boolean;
  released: boolean;
  readonly onEnd: (() => void) | undefined;
}
interface SharedPlaybackState {
  readonly alias: string;
  readonly handle: SoundHandle;
  readonly requests: Set<SoundRequestState>;
  playOnceOwned: boolean;
  playOnceOnEnd: (() => void) | undefined;
}
interface ChannelState {
  muted: boolean;
  paused: boolean;
  pauseAt: number | undefined;
  /** Seconds the channel has spent paused, through its own or an ancestor's pause, up to its last resume. */
  pausedTotal: number;
  parent: string | undefined;
  /** Where voices and child channels connect: the first insert, else `node`. */
  input: AudioNode;
  inserts: InsertState[];
  /** The volume fader. */
  node: GainNode;
  /** The authored gain node, created once the channel's gain leaves 1. */
  gainNode: GainNode | undefined;
  /** Gain stages between the fader and the mute: the gain node and the ducks. */
  stages: GainNode[];
  /** Duck stages by rule id; `null` holds `duck()` calls. */
  ducks: Map<string | null, DuckStage>;
  mute: GainNode;
  automation: AudioTimeline;
  gain: AudioTimeline;
  /** Post-fader sends by target channel. */
  sends: Map<string, SendState>;
  handles: Set<SoundHandle>;
  shared: Map<string, SharedPlaybackState>;
  pauseListeners: Set<(paused: boolean) => void>;
}
/** What duck rules last counted for one voice. */
interface VoiceDuck {
  /** Its span as last counted; undefined while it cannot sound. */
  span: DuckSpan | undefined;
  /** The part that already sounded, extended while it stays contiguous. */
  piece: DuckSpan | undefined;
}
interface DuckStage {
  readonly node: GainNode;
  timeline: AudioTimeline;
}
interface SendState {
  readonly node: GainNode;
  readonly level: AudioTimeline;
}
/** Largest send level: +12 dB. */
const MAX_SEND = 4;

/**
 * Plays sounds through named channels on one Web Audio context. `AudioPlugin`
 * creates the live manager; resolve it with `this.use(AudioManagerKey)`.
 * `renderAudio` creates one over an offline context.
 */
export class AudioManager {
  private readonly _channels = new Map<string, ChannelState>();
  private readonly _random: RandomService;
  private readonly master: GainNode;
  /** Where channels connect: the first master insert, else `master`. */
  private readonly masterInput: AudioNode;
  private readonly masterInserts: InsertState[];
  private _masterVolume: number;
  private readonly masterGain: number;
  private _autoPause: boolean;
  private hostActive = true;
  private holding = false;
  private _errorBoundary: ErrorBoundary | undefined;
  private readonly unlockListeners = new Set<() => void>();
  /**
   * Runs the pending `onUnlock` listeners once the context is running. The
   * context reports every transition: the resume after the first gesture,
   * and the resume after a hold for an inactive host.
   */
  private readonly onStateChange = (): void => {
    if (!this.isUnlocked()) return;
    for (const callback of this.unlockListeners) {
      this.unlockListeners.delete(callback);
      this._runCallback(callback, "Audio unlock callback");
    }
  };
  private readonly schedulers = new Set<
    (now: number, horizon: number) => void
  >();
  private readonly duckRules = new Map<string, DuckState>();
  /** Each voice's span as ducks last counted it. */
  private readonly voiceDucks = new WeakMap<SoundHandle, VoiceDuck>();
  private nextId = 1;
  private disposed = false;
  private lateStarts = 0;
  private readonly failures: Array<{ operation: string; message: string }> = [];
  /** Seconds ahead of `currentTime` that schedulers book sounds. Default 0.12. */
  readonly lookahead: number;
  /** Seconds between scheduler ticks. Default 0.025. */
  readonly tickInterval: number;

  constructor(
    private readonly context: BaseAudioContext,
    config: AudioConfig = {},
    random: RandomService = globalRandom,
  ) {
    assertVolume("AudioManager.masterVolume", config.masterVolume ?? 1);
    this.lookahead = config.lookahead ?? 0.12;
    this.tickInterval = config.tickInterval ?? 0.025;
    assertPositive("AudioManager.lookahead", this.lookahead);
    assertPositive("AudioManager.tickInterval", this.tickInterval);
    if (this.tickInterval >= this.lookahead)
      throw new Error(
        "AudioManager: tickInterval must be shorter than lookahead.",
      );
    // One plain copy of each channel's configuration, read once: the
    // channels are built from exactly what was validated here.
    const definitions: Record<string, ChannelConfig> = Object.fromEntries(
      Object.entries({
        sfx: { volume: 1 },
        music: { volume: 0.7 },
        ...config.channels,
      }).map(([name, definition]): [string, ChannelConfig] => {
        const copy: ChannelConfig = { ...definition };
        assertVolume(`AudioManager channel ${name}`, copy.volume ?? 1);
        assertGain(`AudioManager channel ${name}`, copy.gain ?? 1);
        if (copy.sends) copy.sends = { ...copy.sends };
        if (copy.inserts)
          copy.inserts = validateInserts(
            `AudioManager channel ${name}`,
            copy.inserts,
            context.sampleRate,
          );
        return [name, copy];
      }),
    );
    for (const [name, definition] of Object.entries(definitions)) {
      for (const [target, level] of Object.entries(definition.sends ?? {})) {
        assertRange(
          `AudioManager channel ${name}`,
          `send to "${target}"`,
          level,
          0,
          MAX_SEND,
        );
        if (!Object.hasOwn(definitions, target))
          throw new Error(
            `AudioManager channel ${name}: send to unknown channel "${target}".`,
          );
      }
    }
    const cycle = findCycle(
      Object.entries(definitions).map(([name, definition]) => [
        name,
        [
          ...(definition.parent === undefined ? [] : [definition.parent]),
          ...Object.keys(definition.sends ?? {}),
        ],
      ]),
    );
    if (cycle)
      throw new Error(
        `AudioManager: channel sends form a cycle: ${cycle.join(" -> ")}.`,
      );
    validateDucks(
      "AudioManager.ducks",
      config.ducks ?? [],
      (name) => Object.hasOwn(definitions, name),
      (name) =>
        Object.hasOwn(definitions, name)
          ? definitions[name]?.parent
          : undefined,
    );
    for (const rule of config.ducks ?? [])
      this.duckRules.set(rule.id, createDuckState(rule));
    this.masterGain = config.master?.gain ?? 1;
    assertGain("AudioManager.master", this.masterGain);
    const masterInserts = validateInserts(
      "AudioManager.master",
      config.master?.inserts ?? [],
      context.sampleRate,
    );
    this._random = random;
    this._masterVolume = config.masterVolume ?? 1;
    this._autoPause = config.autoPause ?? true;
    context.addEventListener("statechange", this.onStateChange);
    this.master = context.createGain();
    this.master.gain.value = this._masterVolume * this.masterGain;
    this.master.connect(context.destination);
    this.masterInserts = this.buildChain(masterInserts, this.master);
    this.masterInput = this.masterInserts[0]?.input ?? this.master;
    // Sends may name channels configured later, so they connect afterwards.
    for (const [name, definition] of Object.entries(definitions)) {
      const channel = { ...definition };
      delete channel.sends;
      this.createChannel(name, channel);
    }
    for (const [name, definition] of Object.entries(definitions))
      for (const [target, level] of Object.entries(definition.sends ?? {}))
        if (level !== 0)
          this.ensureSend(this._channels.get(name)!, target, level);
  }
  /** The audio clock in seconds. It stops while the context is suspended. */
  get currentTime(): number {
    return this.context.currentTime;
  }
  /**
   * The random service `playRandom` picks with: the engine's global one for
   * live audio, or the one an offline render passes. Addons that vary
   * playback draw from it, so a seeded offline render repeats their picks.
   */
  get random(): RandomService {
    return this._random;
  }
  /** Output samples per second of the audio context. */
  get sampleRate(): number {
    return this.context.sampleRate;
  }
  /** Volume multiplier for all playback owned by this manager. Default: 1. */
  get masterVolume(): number {
    return this._masterVolume;
  }
  set masterVolume(volume: number) {
    assertVolume("AudioManager.masterVolume", volume);
    this._masterVolume = volume;
    this.master.gain.setValueAtTime(volume * this.masterGain, this.currentTime);
  }
  /**
   * Seconds between the audio clock and the speakers, as the browser reports
   * it: `AudioContext.outputLatency`, else `baseLatency`, else 0. An offline
   * render reports 0. Add it to `currentTime` to line a visual up with what
   * the player hears.
   */
  get outputLatency(): number {
    const context = this.context as Partial<AudioContext>;
    const reported = context.outputLatency;
    if (reported !== undefined && Number.isFinite(reported) && reported >= 0)
      return reported;
    const base = context.baseLatency;
    if (base !== undefined && Number.isFinite(base) && base >= 0) return base;
    return 0;
  }
  /**
   * Pause all audio while the host is inactive (`Host.active` is `false`): the
   * app is in the background, the page is hidden, or the window is unfocused.
   * Default: `true`. The audio clock stops and continues from where it
   * stopped; channel and handle volume, mute and pause stay as the game set
   * them.
   */
  get autoPause(): boolean {
    return this._autoPause;
  }
  set autoPause(value: boolean) {
    this.assertActive();
    this._autoPause = value;
    this.applyHostPause();
  }
  /**
   * Whether the audio context is running, which is when audio plays. It is
   * `false` before the first user gesture, which every browser requires;
   * while audio is held for an inactive host; and until the context has
   * resumed after the host becomes active again.
   */
  isUnlocked(): boolean {
    return this.context.state === "running";
  }
  /**
   * Whether a sound is registered under `ref`'s alias, preloaded with
   * `sound(...)` or added with `registerSound()`. `play` throws on the same
   * check, so this is the guard for an alias the game assembles at runtime.
   * It reports nothing about whether audio can be heard.
   */
  hasSound(ref: SoundRef): boolean {
    return getSound(aliasOf(ref)) !== undefined;
  }
  /**
   * The length in seconds of the sound registered under `ref`'s alias, or
   * `undefined` when nothing is registered under it. Read it to keep an
   * `offset` or a loop point inside the sound.
   */
  getSoundDuration(ref: SoundRef): number | undefined {
    return getSound(aliasOf(ref))?.duration;
  }
  /**
   * A copy of the loop points and root note registered with a sound, or
   * `undefined` when nothing is registered under its alias.
   */
  getSoundMetadata(ref: SoundRef): SoundMetadata | undefined {
    return registeredMetadata(aliasOf(ref));
  }

  /**
   * Play a preloaded or registered sound. Accepts the alias or the handle
   * `sound()` returned. Throws when the alias resolves to nothing, which is a
   * typo or playback before the asset was preloaded.
   */
  play(ref: SoundRef, options: AudioPlayOptions = {}): SoundHandle {
    return this._startPlayback(this._preparePlay(ref, options), true).handle;
  }
  /** Play one of `aliases`, picked with the manager's random service. */
  playRandom(aliases: SoundRef[], options?: AudioPlayOptions): SoundHandle {
    if (!aliases.length)
      throw new Error("AudioManager.playRandom: aliases must not be empty.");
    return this.play(this._random.pick(aliases), options);
  }
  /**
   * Start `next` at zero volume and fade it to `options.volume` (default 1)
   * while `outgoing` fades to zero and stops. Both fades are linear and share
   * `options.at`. Returns the incoming handle.
   */
  crossfade(
    outgoing: SoundHandle,
    next: SoundRef,
    options: AudioCrossfadeOptions,
  ): SoundHandle {
    if (!outgoing.playing)
      throw new Error("AudioManager.crossfade: outgoing sound has finished.");
    if (!this._channels.get(outgoing.channel)?.handles.has(outgoing))
      throw new Error(
        "AudioManager.crossfade: outgoing handle does not belong to this manager.",
      );
    assertFadeDuration("AudioManager.crossfade", options.duration);
    const target = options.volume ?? 1;
    assertVolume("AudioManager.crossfade", target);
    const now = this.currentTime;
    if (options.at !== undefined && options.at < now)
      throw new Error(
        `AudioManager.crossfade: at must be at or after audio time ${now}, got ${options.at}.`,
      );
    const { at } = automationTiming("AudioManager.crossfade", now, options);
    const incoming = this.play(next, {
      ...options,
      channel: options.channel ?? outgoing.channel,
      volume: 0,
    });
    incoming.fadeTo(target, { at, duration: options.duration });
    outgoing.fadeTo(0, {
      at,
      duration: options.duration,
      stopOnComplete: true,
    });
    return incoming;
  }
  /** Stop one sound now. */
  stop(handle: SoundHandle): void {
    handle.stop();
  }
  /** Stop every sound in a channel and its child channels, now or at audio time `at`. */
  stopChannel(channel: string, at?: number): void {
    if (at !== undefined) assertTime("AudioManager.stopChannel.at", at);
    for (const state of this.descendants(channel))
      for (const handle of [...state.handles]) handle.stop(at);
  }
  /** Stop every sound of this manager. */
  stopAll(): void {
    for (const channel of this._channels.values())
      for (const handle of [...channel.handles]) handle.stop();
  }
  /** Fresh snapshot of configured and created channels, in creation order. */
  getChannelNames(): readonly string[] {
    return [...this._channels.keys()];
  }
  /**
   * Add a channel, optionally mixed through an existing `parent` channel.
   * Throws for an empty or existing name, an unknown parent, or a volume or
   * gain out of range.
   */
  createChannel(name: string, config: ChannelConfig = {}): void {
    this.assertActive();
    if (!name.trim() || this._channels.has(name))
      throw new Error(
        `AudioManager.createChannel: channel "${name}" is empty or already exists.`,
      );
    const volume = config.volume ?? 1;
    assertVolume("AudioManager.createChannel", volume);
    const gain = config.gain ?? 1;
    assertGain("AudioManager.createChannel", gain);
    const insertSettings = validateInserts(
      "AudioManager.createChannel",
      config.inserts ?? [],
      this.context.sampleRate,
    );
    for (const [target, level] of Object.entries(config.sends ?? {})) {
      assertRange(
        "AudioManager.createChannel",
        `send to "${target}"`,
        level,
        0,
        MAX_SEND,
      );
      if (!this._channels.has(target))
        throw new Error(
          `AudioManager.createChannel: send to unknown channel "${target}".`,
        );
    }
    const parent =
      config.parent === undefined
        ? undefined
        : this._channels.get(config.parent);
    if (config.parent !== undefined && !parent)
      throw new Error(
        `AudioManager.createChannel: unknown parent "${config.parent}".`,
      );
    // A channel created under a parent must not close a duck loop: a target
    // under its rule's source, or a source under one of its rule's targets.
    const parentOf = (channel: string): string | undefined =>
      channel === name ? config.parent : this._channels.get(channel)?.parent;
    for (const rule of this.duckRules.values())
      for (const target of rule.targets) {
        if (target !== name && rule.source !== name) continue;
        const trigger = duckLoop(rule.source, target, parentOf);
        if (trigger)
          throw new Error(
            `AudioManager.createChannel: duck "${rule.id}": ${trigger}`,
          );
      }
    const node = this.context.createGain();
    const mute = this.context.createGain();
    node.gain.value = volume;
    node.connect(mute);
    mute.connect(parent?.input ?? this.masterInput);
    const inserts = this.buildChain(insertSettings, node);
    const state: ChannelState = {
      parent: config.parent,
      input: inserts[0]?.input ?? node,
      inserts,
      node,
      gainNode: undefined,
      stages: [],
      ducks: new Map(),
      mute,
      automation: new AudioTimeline(volume),
      gain: new AudioTimeline(gain),
      sends: new Map(),
      muted: false,
      paused: false,
      pauseAt: undefined,
      pausedTotal: 0,
      handles: new Set(),
      shared: new Map(),
      pauseListeners: new Set(),
    };
    if (gain !== 1) this.ensureGainNode(state);
    this._channels.set(name, state);
    for (const rule of this.duckRules.values())
      if (rule.targets.includes(name)) this.ensureDuckStage(state, rule);
    // A new channel has no incoming edges, so its sends cannot form a cycle.
    for (const [target, level] of Object.entries(config.sends ?? {}))
      if (level !== 0) this.ensureSend(state, target, level);
    this.reconcilePauses();
  }
  /** Observe effective channel pause, including parent pause. Called immediately and on changes. */
  onChannelPause(
    name: string,
    callback: (paused: boolean) => void,
  ): () => void {
    const state = this._ensureChannel(name);
    state.pauseListeners.add(callback);
    this._runCallback(
      () => callback(state.pauseAt !== undefined),
      "Audio channel pause callback",
    );
    return () => state.pauseListeners.delete(callback);
  }
  /**
   * The audio clock with this channel's paused time removed: `currentTime`
   * minus every second the channel spent paused, by its own pause or an
   * ancestor's, including a pause in progress. It holds still while the
   * channel is paused and stops with the audio clock. It never goes
   * backwards for a name: a removed and recreated channel, or an unknown
   * one, has no paused time and reads `currentTime`. Spacing measured on it
   * follows pauses. Reading does not create the channel.
   */
  channelTime(name: string): number {
    const state = this._channels.get(name);
    if (!state) return this.currentTime;
    return (state.pauseAt ?? this.currentTime) - state.pausedTotal;
  }
  /**
   * How many sounds of a channel and its child channels are playing, paused
   * or booked. A sound leaves the count when it finishes, so after
   * `stopChannel(name, at)` the count drops once those sounds finish. A
   * paused sound stays counted until it is resumed and finishes, or is
   * stopped without a time. Unknown channels report 0; reading does not
   * create them.
   */
  channelVoiceCount(name: string): number {
    let count = 0;
    for (const state of this.descendants(name)) count += state.handles.size;
    return count;
  }
  /** Stop and remove a channel and every child channel. */
  removeChannel(name: string): void {
    this.stopChannel(name);
    for (const [key, channel] of [...this._channels].reverse())
      if (this.belongsTo(key, name)) {
        disconnectChannel(channel);
        this._channels.delete(key);
      }
    for (const channel of this._channels.values())
      for (const [target, send] of channel.sends)
        if (!this._channels.has(target)) {
          channel.mute.disconnect(send.node);
          send.node.disconnect();
          channel.sends.delete(target);
        }
  }
  /**
   * Send part of a channel's output to another channel, such as a shared
   * reverb, now or ramped with automation options. `level` is a linear gain
   * from 0 to 4 (+12 dB), taken after the channel's volume, gain and mute.
   * Creates an unknown source channel, except that a level of 0 on a send that
   * does not exist does nothing. Throws for an unknown target or a send that
   * would feed a channel back into itself through parents and sends.
   */
  setChannelSend(
    name: string,
    target: string,
    level: number,
    options?: AudioAutomationOptions,
  ): void {
    this.assertActive();
    assertRange("AudioManager.setChannelSend", "level", level, 0, MAX_SEND);
    const timing = automationTiming(
      "AudioManager.setChannelSend",
      this.currentTime,
      options,
    );
    if (!this._channels.has(target))
      throw new Error(
        `AudioManager.setChannelSend: unknown target channel "${target}".`,
      );
    const existing = this._channels.get(name)?.sends.get(target);
    if (!existing) {
      if (target === name || this.reaches(target, name))
        throw new Error(
          `AudioManager.setChannelSend: a send from "${name}" to "${target}" would feed "${name}" back into itself.`,
        );
      if (level === 0) return;
    }
    const source = this._channels.get(name);
    assertExponentialRamp(
      "AudioManager.setChannelSend",
      timing,
      this.rampStart(source, existing?.level, timing, 0),
      level,
    );
    const state = this._ensureChannel(name);
    const send = existing ?? this.ensureSend(state, target, 0);
    this.automateChannel(state, send.level, send.node.gain, level, timing);
  }
  /** The current level of a send. A channel or send that does not exist reports 0. */
  getChannelSend(name: string, target: string): number {
    const state = this._channels.get(name);
    const send = state?.sends.get(target);
    if (!state || !send) return 0;
    return send.level.valueAt(state.pauseAt ?? this.currentTime);
  }
  /**
   * Set a channel's volume now or ramp it with automation options. Creates an
   * unknown channel. A paused channel keeps the ramp for when it resumes.
   */
  setChannelVolume(
    name: string,
    volume: number,
    options?: AudioAutomationOptions,
  ): void {
    assertVolume("AudioManager.setChannelVolume", volume);
    const timing = automationTiming(
      "AudioManager.setChannelVolume",
      this.currentTime,
      options,
    );
    const existing = this._channels.get(name);
    assertExponentialRamp(
      "AudioManager.setChannelVolume",
      timing,
      this.rampStart(existing, existing?.automation, timing, 1),
      volume,
    );
    const state = this._ensureChannel(name);
    this.automateChannel(
      state,
      state.automation,
      state.node.gain,
      volume,
      timing,
    );
  }
  /** The channel's current volume. Unknown channels report 1; reading does not create them. */
  getChannelVolume(name: string): number {
    const state = this._channels.get(name);
    return state?.automation.valueAt(state.pauseAt ?? this.currentTime) ?? 1;
  }
  /**
   * Set a channel's authored gain, a linear trim from 0 to 16 (+24 dB) applied
   * with its volume, now or ramped with automation options. Volume is the
   * player's 0–1 setting; gain is the level the game's mix gives the channel.
   * Creates an unknown channel. A paused channel keeps the ramp for when it
   * resumes.
   */
  setChannelGain(
    name: string,
    gain: number,
    options?: AudioAutomationOptions,
  ): void {
    assertGain("AudioManager.setChannelGain", gain);
    const timing = automationTiming(
      "AudioManager.setChannelGain",
      this.currentTime,
      options,
    );
    const existing = this._channels.get(name);
    assertExponentialRamp(
      "AudioManager.setChannelGain",
      timing,
      this.rampStart(existing, existing?.gain, timing, 1),
      gain,
    );
    const state = this._ensureChannel(name);
    // A channel without a gain node is at unity gain, so 1 changes nothing.
    if (!state.gainNode && gain === 1) return;
    const gainNode = this.ensureGainNode(state);
    this.automateChannel(state, state.gain, gainNode.gain, gain, timing);
  }
  /** The channel's current authored gain. Unknown channels report 1; reading does not create them. */
  getChannelGain(name: string): number {
    const state = this._channels.get(name);
    return state?.gain.valueAt(state.pauseAt ?? this.currentTime) ?? 1;
  }
  /**
   * Change settings of the insert `id` on `channel`, now or at
   * `automation.at`. A filter ramps `frequency`, `q` and `gainDb` with the
   * automation's duration and curve. A compressor's settings step at `at`;
   * a duration throws. A convolver loads `impulse` into a new convolver
   * and crossfades to it, linearly over the duration. Throws for an unknown channel or insert, or a setting
   * the insert does not have or out of its range, before anything changes.
   * A paused channel keeps the change for when it resumes.
   */
  setInsert(
    channel: string,
    id: string,
    values: InsertValues,
    automation?: AudioAutomationOptions,
  ): void {
    this.assertActive();
    const state = this._channels.get(channel);
    if (!state)
      throw new Error(`AudioManager.setInsert: unknown channel "${channel}".`);
    this.applyInsert(
      "AudioManager.setInsert",
      state.inserts,
      state.pauseAt,
      id,
      values,
      automation,
    );
  }
  /** `setInsert` for an insert on the master output. */
  setMasterInsert(
    id: string,
    values: InsertValues,
    automation?: AudioAutomationOptions,
  ): void {
    this.assertActive();
    this.applyInsert(
      "AudioManager.setMasterInsert",
      this.masterInserts,
      undefined,
      id,
      values,
      automation,
    );
  }
  /** Silence a channel without changing its volume. */
  muteChannel(name: string): void {
    const state = this._ensureChannel(name);
    state.muted = true;
    state.mute.gain.setValueAtTime(0, this.currentTime);
  }
  /** Undo `muteChannel`. */
  unmuteChannel(name: string): void {
    const state = this._ensureChannel(name);
    state.muted = false;
    state.mute.gain.setValueAtTime(1, this.currentTime);
  }
  /**
   * Pause a channel and its children. Sounds keep their position and remaining
   * fades, and pause-aware sequencers such as the music addon hold their beat.
   */
  pauseChannel(name: string): void {
    this._ensureChannel(name).paused = true;
    this.reconcilePauses();
  }
  /** Undo `pauseChannel`. A child stays paused while its own pause or a parent's holds. */
  resumeChannel(name: string): void {
    this._ensureChannel(name).paused = false;
    this.reconcilePauses();
  }
  /** Mute every channel. */
  muteAll(): void {
    for (const name of this._channels.keys()) this.muteChannel(name);
  }
  /** Unmute every channel. */
  unmuteAll(): void {
    for (const name of this._channels.keys()) this.unmuteChannel(name);
  }

  /**
   * Call `callback` once audio is running: now if it already is, otherwise
   * when the context next starts running, after the first user gesture or
   * when audio held for an inactive host resumes. Returns a disposer.
   */
  onUnlock(callback: () => void): () => void {
    if (this.isUnlocked()) this._runCallback(callback, "Audio unlock callback");
    else this.unlockListeners.add(callback);
    return () => this.unlockListeners.delete(callback);
  }
  /** Remove a listener registered with `onUnlock`. */
  offUnlock(callback: () => void): void {
    this.unlockListeners.delete(callback);
  }
  /** Subscribe to engine-owned lookahead ticks, independent of scene/game time. */
  addScheduler(callback: (now: number, horizon: number) => void): () => void {
    this.assertActive();
    this.schedulers.add(callback);
    return () => this.schedulers.delete(callback);
  }
  /**
   * Advance booked work. AudioPlugin calls this on its timer; offline plans
   * call it explicitly. It also releases convolvers whose reverb has faded
   * out after an impulse change.
   */
  updateSchedule(now = this.currentTime, horizon = now + this.lookahead): void {
    assertTime("AudioManager.updateSchedule.now", now);
    assertTime("AudioManager.updateSchedule.horizon", horizon);
    if (horizon < now)
      throw new Error("AudioManager.updateSchedule: horizon must be >= now.");
    this.assertActive();
    this.dropSilentConvolvers();
    for (const callback of this.schedulers)
      this._runCallback(
        () => callback(now, horizon),
        "Audio scheduler callback",
      );
  }
  /**
   * Context state, clock, voice counts, scheduler count, late starts, channels
   * and the most recent callback failures. The Inspector `audio` extension
   * returns the same data.
   */
  getDiagnostics(): AudioDiagnostics {
    const channels = [...this._channels];
    const handles = channels.flatMap(([, c]) => [...c.handles]);
    return {
      state: this.context.state,
      currentTime: this.currentTime,
      activeVoices: handles.length,
      scheduledVoices: handles.filter((h) => h.scheduled).length,
      schedulerCount: this.schedulers.size,
      lateStarts: this.lateStarts,
      channels: channels.map(([name, c]) => ({
        name,
        volume: this.getChannelVolume(name),
        gain: this.getChannelGain(name),
        muted: c.muted,
        paused: c.paused,
        voices: c.handles.size,
        inserts: c.inserts.map(insertDiagnostics),
        ducks: [...c.ducks].map(([rule, stage]) => ({
          rule,
          gain: stage.timeline.valueAt(this.currentTime),
        })),
        sends: Object.fromEntries(
          [...c.sends.keys()].map((target) => [
            target,
            this.getChannelSend(name, target),
          ]),
        ),
      })),
      master: {
        volume: this._masterVolume,
        gain: this.masterGain,
        inserts: this.masterInserts.map(insertDiagnostics),
      },
      failures: this.failures.map((f) => ({ ...f })),
    };
  }
  /** Follow the host's activity. @internal */
  _setHostActive(active: boolean): void {
    this.hostActive = active;
    this.applyHostPause();
  }
  /** Whether audio is held for an inactive host. @internal */
  _isHeld(): boolean {
    return this.holding;
  }
  /**
   * Suspend the context while the host is inactive, and resume it when the
   * hold ends. The resume runs even when the context was not running as the
   * hold began: a resume or a gesture can still be pending then. The browser
   * keeps a context no gesture has unlocked suspended, and the resume then
   * waits for that gesture. Only `AudioPlugin`'s live `AudioContext` reports
   * host activity, so the context here is never an offline one.
   */
  private applyHostPause(): void {
    const hold = this._autoPause && !this.hostActive;
    if (hold === this.holding) return;
    this.holding = hold;
    const context = this.context as AudioContext;
    if (hold) {
      void context.suspend().catch((error: unknown) => {
        this._reportFailure("Audio suspend", error);
        throw error;
      });
    } else {
      void context.resume().catch((error: unknown) => {
        this._reportFailure("Audio resume", error);
        throw error;
      });
    }
  }
  /** @internal */
  _setErrorBoundary(boundary: ErrorBoundary | undefined): void {
    this._errorBoundary = boundary;
  }
  /** @internal */
  _reportFailure(operation: string, error: unknown): void {
    this.failures.push({
      operation,
      message: error instanceof Error ? error.message : String(error),
    });
    if (this.failures.length > 50) this.failures.shift();
    this._errorBoundary?.reportLifecycleError(error, { kind: operation });
  }
  /** Stop every sound and disconnect every node. `AudioPlugin` calls it on destroy. */
  dispose(): void {
    if (this.disposed) return;
    this.stopAll();
    this.schedulers.clear();
    this.unlockListeners.clear();
    this.context.removeEventListener("statechange", this.onStateChange);
    for (const state of this._channels.values()) disconnectChannel(state);
    this._channels.clear();
    for (const insert of this.masterInserts)
      for (const node of insert.nodes) node.disconnect();
    this.master.disconnect();
    this.disposed = true;
  }
  private assertActive(): void {
    if (this.disposed) throw new Error("AudioManager: manager is disposed.");
  }
  private _runCallback(callback: () => void, kind: string): void {
    try {
      if (this._errorBoundary)
        this._errorBoundary.wrapCallback(callback, { kind });
      else callback();
    } catch (error) {
      this.failures.push({
        operation: kind,
        message: error instanceof Error ? error.message : String(error),
      });
      if (this.failures.length > 50) this.failures.shift();
      throw error;
    }
  }
  private _ensureChannel(name: string): ChannelState {
    this.assertActive();
    if (!this._channels.has(name)) this.createChannel(name);
    return this._channels.get(name)!;
  }
  private belongsTo(name: string, parent: string): boolean {
    let current: string | undefined = name;
    while (current !== undefined) {
      if (current === parent) return true;
      current = this._channels.get(current)?.parent;
    }
    return false;
  }
  private descendants(name: string): ChannelState[] {
    return [...this._channels]
      .filter(([key]) => this.belongsTo(key, name))
      .map(([, state]) => state);
  }
  private isChannelPaused(name: string): boolean {
    let state = this._channels.get(name);
    while (state) {
      if (state.paused) return true;
      state =
        state.parent === undefined
          ? undefined
          : this._channels.get(state.parent);
    }
    return false;
  }
  /** Add a gain node between the channel's last stage and its mute. */
  private appendStage(state: ChannelState): GainNode {
    const node = this.context.createGain();
    const previous = state.stages.at(-1) ?? state.node;
    previous.disconnect(state.mute);
    previous.connect(node);
    node.connect(state.mute);
    state.stages.push(node);
    return node;
  }
  private ensureDuckStage(
    state: ChannelState,
    rule: DuckState | null,
  ): DuckStage {
    const key = rule?.id ?? null;
    const existing = state.ducks.get(key);
    if (existing) return existing;
    const stage = {
      node: this.appendStage(state),
      timeline: new AudioTimeline(1),
    };
    state.ducks.set(key, stage);
    // A re-created target picks up where the rule's duck stands.
    if (rule) this.applyDuck(rule, true);
    return stage;
  }
  /**
   * Start counting `handle` for the duck rules whose source it plays
   * through, and recount whenever its span changes or it ends. Runs before
   * the game's `onEnd` is attached, so a throwing `onEnd` cannot skip it.
   */
  private trackVoice(handle: SoundHandle): void {
    const rules = this.rulesFor(handle.channel);
    if (!rules.length) return;
    handle._onTimingChange(() => this.voiceChanged(handle, false));
    handle._onFinish(() => this.voiceChanged(handle, true));
    this.voiceDucks.set(handle, {
      span: this.spanOf(handle),
      piece: undefined,
    });
    for (const rule of rules) this.applyDuck(rule);
  }
  private spanOf(handle: SoundHandle): DuckSpan | undefined {
    const window = handle._window();
    return (
      window && {
        ...window,
        bookedStart: handle._bookedStart,
        fixed: false,
        from: this.currentTime,
      }
    );
  }
  private rulesFor(channel: string): DuckState[] {
    return [...this.duckRules.values()].filter((rule) =>
      this.belongsTo(channel, rule.source),
    );
  }
  /**
   * Keep the part of the voice's previous span that was already counted,
   * extending the piece kept last time when it continues it, then count its
   * new span and rebuild the ducks it drives.
   */
  private voiceChanged(handle: SoundHandle, finished: boolean): void {
    const record = this.voiceDucks.get(handle);
    if (!record) return;
    const now = this.currentTime;
    const previous = record.span;
    const rules = this.rulesFor(handle.channel);
    if (previous && previous.from < now) {
      const end = Math.min(previous.end, now);
      const piece = record.piece;
      if (piece && piece.end >= previous.start) {
        piece.end = Math.max(piece.end, end);
        for (const rule of rules)
          if (!rule.ended.includes(piece)) rule.ended.push(piece);
      } else {
        record.piece = { ...previous, end };
        for (const rule of rules) rule.ended.push(record.piece);
      }
    }
    record.span = finished ? undefined : this.spanOf(handle);
    if (finished) this.voiceDucks.delete(handle);
    for (const rule of rules) this.applyDuck(rule);
  }
  /**
   * Rebuild a rule's duck from every span it counts and schedule it on its
   * targets, unless the windows are the ones already scheduled.
   */
  private applyDuck(rule: DuckState, force = false): void {
    const now = this.currentTime;
    pruneEnded(rule, now);
    const spans: DuckSpan[] = [...rule.ended, ...rule.holds];
    for (const [name, state] of this._channels)
      if (this.belongsTo(name, rule.source))
        for (const handle of state.handles) {
          const span = this.voiceDucks.get(handle)?.span;
          if (span) spans.push(span);
        }
    const { timeline, key } = duckTimeline(rule, spans);
    if (!force && key === rule.scheduled) return;
    rule.scheduled = key;
    for (const target of rule.targets) {
      const stage = this._channels.get(target)?.ducks.get(rule.id);
      if (!stage) continue;
      stage.timeline = timeline;
      timeline.apply(stage.node.gain, now);
    }
  }
  /**
   * Lower `target` by `options.amountDb`: ramp down over `attack` (default
   * 0.05 s) from `at` (default now), stay down for `hold` seconds, then
   * recover over `release` (default 0.3 s). The duck runs on the audio
   * clock, also while the target is paused. A later call on the same target
   * replaces the rest of an earlier one from its own `at`. Throws for an
   * unknown target or an out-of-range value before anything changes.
   */
  duck(target: string, options: AudioDuckOptions): void {
    this.assertActive();
    const method = "AudioManager.duck";
    const state = this._channels.get(target);
    if (!state) throw new Error(`${method}: unknown channel "${target}".`);
    assertRange(method, "amountDb", options.amountDb, -60, 0);
    const attack = options.attack ?? 0.05;
    const release = options.release ?? 0.3;
    assertTime(`${method}.attack`, attack);
    assertTime(`${method}.hold`, options.hold);
    assertTime(`${method}.release`, release);
    const { at } = automationTiming(method, this.currentTime, {
      ...(options.at === undefined ? {} : { at: options.at }),
      duration: attack + options.hold + release,
    });
    const stage = this.ensureDuckStage(state, null);
    stage.timeline.set(dbToGain(options.amountDb), at, attack);
    stage.timeline.set(1, at + attack + options.hold, release);
    stage.timeline.prune(this.currentTime);
    stage.timeline.apply(stage.node.gain, this.currentTime);
  }
  /**
   * Hold the duck rule `ruleId` down as if one of its source's sounds played
   * until the returned function is called; then its `hold` and `release`
   * follow. For a duck no sound can trigger, such as dialogue shown as text.
   * Throws for an unknown rule.
   */
  holdDuck(ruleId: string): () => void {
    this.assertActive();
    const rule = this.duckRules.get(ruleId);
    if (!rule)
      throw new Error(`AudioManager.holdDuck: unknown duck rule "${ruleId}".`);
    const now = this.currentTime;
    const span: DuckSpan = {
      start: now,
      end: Infinity,
      bookedStart: now,
      fixed: true,
      from: now,
    };
    rule.holds.add(span);
    this.applyDuck(rule);
    return () => {
      if (!rule.holds.delete(span) || this.disposed) return;
      rule.ended.push({ ...span, end: Math.max(span.start, this.currentTime) });
      this.applyDuck(rule);
    };
  }
  /**
   * Create the channel's gain node before its mute, holding its gain
   * automation. Returns the existing one.
   */
  private ensureGainNode(state: ChannelState): GainNode {
    if (state.gainNode) return state.gainNode;
    const gainNode = this.appendStage(state);
    state.gainNode = gainNode;
    if (state.pauseAt === undefined)
      state.gain.apply(gainNode.gain, this.currentTime);
    else
      gainNode.gain.setValueAtTime(
        state.gain.valueAt(state.pauseAt),
        this.currentTime,
      );
    return gainNode;
  }
  /** Create the send node from `state` to `target` at a constant `level`. */
  private ensureSend(
    state: ChannelState,
    target: string,
    level: number,
  ): SendState {
    const node = this.context.createGain();
    node.gain.value = level;
    state.mute.connect(node);
    node.connect(this._channels.get(target)!.input);
    const send = { node, level: new AudioTimeline(level) };
    state.sends.set(target, send);
    return send;
  }
  /** Whether audio from channel `from` reaches channel `to` through parents and sends. */
  private reaches(from: string, to: string): boolean {
    const seen = new Set<string>();
    const pending = [from];
    while (pending.length) {
      const name = pending.pop()!;
      if (name === to) return true;
      if (seen.has(name)) continue;
      seen.add(name);
      const state = this._channels.get(name);
      if (!state) continue;
      if (state.parent !== undefined) pending.push(state.parent);
      pending.push(...state.sends.keys());
    }
    return false;
  }
  /**
   * The value a channel control ramps from at `timing.at`: where its
   * timeline stands at that time (relative to a pause), or `fallback` for a
   * control that does not exist yet.
   */
  private rampStart(
    state: ChannelState | undefined,
    timeline: AudioTimeline | undefined,
    timing: { at: number },
    fallback: number,
  ): number {
    if (!state || !timeline) return fallback;
    const at =
      state.pauseAt === undefined
        ? timing.at
        : timing.at - (this.currentTime - state.pauseAt);
    return timeline.valueAt(at);
  }
  /**
   * Write `value` into one of the channel's automated controls. A paused
   * channel books it relative to where its automation stopped.
   */
  private automateChannel(
    state: ChannelState,
    timeline: AudioTimeline,
    param: AudioParam,
    value: number,
    timing: ReturnType<typeof automationTiming>,
  ): void {
    this.automate(state.pauseAt, timeline, param, value, timing);
  }
  /**
   * Write `value` into `timeline` and its parameter. `pauseAt` is where a
   * paused owner's automation stopped; the write is booked relative to it.
   */
  private automate(
    pauseAt: number | undefined,
    timeline: AudioTimeline,
    param: AudioParam | undefined,
    value: number,
    timing: ReturnType<typeof automationTiming>,
  ): void {
    const { at, duration, curve } = timing;
    const effectiveAt =
      pauseAt === undefined ? at : at - (this.currentTime - pauseAt);
    timeline.set(value, effectiveAt, duration, curve);
    timeline.prune(pauseAt ?? this.currentTime);
    if (param && pauseAt === undefined) timeline.apply(param, this.currentTime);
  }
  /** Disconnect convolvers whose impulse has faded out for good. */
  private dropSilentConvolvers(): void {
    for (const state of this._channels.values())
      for (const insert of state.inserts)
        if (insert.type === "convolver" && insert.voices.length > 1)
          dropSilentVoices(insert, state.pauseAt ?? this.currentTime);
    for (const insert of this.masterInserts)
      if (insert.type === "convolver" && insert.voices.length > 1)
        dropSilentVoices(insert, this.currentTime);
  }
  /** Build validated inserts in order, the last one feeding `output`. */
  private buildChain(
    inserts: readonly ChannelInsert[],
    output: AudioNode,
  ): InsertState[] {
    const built = inserts.map((insert) => buildInsert(this.context, insert));
    built.forEach((insert, i) =>
      insert.output.connect(built[i + 1]?.input ?? output),
    );
    return built;
  }
  private applyInsert(
    method: string,
    inserts: readonly InsertState[],
    pauseAt: number | undefined,
    id: string,
    values: InsertValues,
    automation: AudioAutomationOptions | undefined,
  ): void {
    const insert = inserts.find((candidate) => candidate.id === id);
    if (!insert) throw new Error(`${method}: unknown insert "${id}".`);
    const settings = validateInsertValues(
      method,
      insert,
      values,
      this.context.sampleRate,
    );
    const timing = automationTiming(method, this.currentTime, automation);
    const now = this.currentTime;
    applyInsertValues(this.context, method, insert, settings, timing, {
      at: pauseAt === undefined ? timing.at : timing.at - (now - pauseAt),
      now: pauseAt ?? now,
      write: (timeline, param, value, at) =>
        this.automate(pauseAt, timeline, param, value, at),
      commit: (timeline, param) => {
        timeline.prune(pauseAt ?? now);
        if (pauseAt === undefined) timeline.apply(param, now);
      },
    });
  }
  private reconcilePauses(): void {
    for (const [name, state] of this._channels) {
      const paused = this.isChannelPaused(name);
      const changed = paused !== (state.pauseAt !== undefined);
      if (paused && state.pauseAt === undefined) {
        state.pauseAt = this.currentTime;
        for (const [timeline, param] of automatedParams(state)) {
          if (!param) continue;
          const value = timeline.valueAt(this.currentTime);
          param.cancelScheduledValues(this.currentTime);
          param.setValueAtTime(value, this.currentTime);
        }
      } else if (!paused && state.pauseAt !== undefined) {
        const delta = this.currentTime - state.pauseAt;
        state.pausedTotal += delta;
        for (const [timeline, param] of automatedParams(state)) {
          timeline.shift(state.pauseAt, delta);
          if (param) timeline.apply(param, this.currentTime);
        }
        state.pauseAt = undefined;
      }
      for (const handle of state.handles) handle._setChannelPaused(paused);
      if (changed)
        for (const callback of state.pauseListeners)
          this._runCallback(
            () => callback(paused),
            "Audio channel pause callback",
          );
    }
  }
  /**
   * Check a play request and fill in the sound's registered loop points.
   * Throws for an unknown alias or an option out of range. Every entry that
   * plays calls it first, before it looks at shared playback or changes
   * anything.
   */
  private _preparePlay(
    ref: SoundRef,
    options: AudioPlayOptions = {},
  ): PreparedPlay {
    this.assertActive();
    const alias = aliasOf(ref);
    const buffer = getSound(alias);
    if (!buffer)
      throw new Error(
        `AudioManager.play: no sound registered as "${alias}". Preload sound(...) or registerSound().`,
      );
    const { loopStart, loopEnd } = registeredMetadata(alias)!;
    options =
      options.loop && loopStart !== undefined && loopEnd !== undefined
        ? { loopStart, loopEnd, ...options }
        : { ...options };
    validatePlay(options, buffer.duration);
    return { alias, buffer, options };
  }
  private _startPlayback(
    { alias, buffer, options }: PreparedPlay,
    attachOnEnd: boolean,
  ) {
    const channelName = options.channel ?? "sfx";
    const channel = this._ensureChannel(channelName);
    if (options.at !== undefined && options.at < this.currentTime)
      this.lateStarts++;
    const handle = new SoundHandle(
      this.nextId++,
      channelName,
      alias,
      this.context,
      buffer,
      options,
      channel.input,
    );
    channel.handles.add(handle);
    handle._onFinish(() => channel.handles.delete(handle));
    this.trackVoice(handle);
    if (attachOnEnd && options.onEnd)
      handle._onFinish((natural) => {
        if (natural) this._runCallback(options.onEnd!, "Audio onEnd callback");
      });
    if (this.isChannelPaused(channelName)) handle._setChannelPaused(true);
    return { alias, channel, handle };
  }
  private _startSharedPlayback(prepared: PreparedPlay): SharedPlaybackState {
    const started = this._startPlayback(prepared, false);
    const playback: SharedPlaybackState = {
      alias: started.alias,
      handle: started.handle,
      requests: new Set(),
      playOnceOwned: false,
      playOnceOnEnd: undefined,
    };
    started.channel.shared.set(started.alias, playback);
    started.handle._onFinish((natural) =>
      this._finishSharedPlayback(started.channel, playback, natural),
    );
    return playback;
  }
  /**
   * Play one shared instance per alias and channel. Repeated calls retain the
   * same implicit owner, so callers may ignore the returned sound handle.
   * Every call checks its options as `play` does and throws before it
   * changes anything. A call that finds the sound already playing returns it
   * as it is: the volume, gain, speed and other options of that call are
   * not applied.
   */
  playOnce(ref: SoundRef, options?: AudioPlayOptions): SoundHandle {
    const prepared = this._preparePlay(ref, options);
    const { alias } = prepared;
    const channel = this._channels.get(options?.channel ?? "sfx");
    const existing = channel?.shared.get(alias);
    if (existing) {
      if (!existing.playOnceOwned) {
        existing.playOnceOwned = true;
        existing.playOnceOnEnd = options?.onEnd;
      }
      return existing.handle;
    }

    const playback = this._startSharedPlayback(prepared);
    playback.playOnceOwned = true;
    playback.playOnceOnEnd = options?.onEnd;
    return playback.handle;
  }

  /**
   * Own one request for playback shared by alias and channel. Releasing the
   * request stops the sound only after every request is gone and no `playOnce`
   * owner remains. Every call checks its options as `play` does and throws
   * before it adds an owner. A request that joins a sound already playing
   * leaves it as it is: the volume, gain, speed and other options of that
   * call are not applied.
   */
  requestOnce(ref: SoundRef, options?: AudioPlayOptions): SoundRequestHandle {
    const prepared = this._preparePlay(ref, options);
    const channel = this._channels.get(options?.channel ?? "sfx");
    const playback =
      channel?.shared.get(prepared.alias) ??
      this._startSharedPlayback(prepared);
    const request: SoundRequestState = {
      active: true,
      released: false,
      onEnd: options?.onEnd,
    };
    playback.requests.add(request);
    return {
      get active(): boolean {
        return request.active;
      },
      release: (options) => this._releaseRequest(playback, request, options),
    };
  }

  private _releaseRequest(
    playback: SharedPlaybackState,
    request: SoundRequestState,
    options?: SoundRequestReleaseOptions,
  ): void {
    const fadeOut = options?.fadeOut ?? 0;
    if (!Number.isFinite(fadeOut) || fadeOut < 0) {
      throw new Error(
        `SoundRequestHandle.release: fadeOut must be a finite number >= 0 in seconds, got ${fadeOut}.`,
      );
    }
    if (!request.active || request.released) return;
    const lastOwner = playback.requests.size === 1 && !playback.playOnceOwned;
    if (lastOwner && fadeOut > 0) {
      playback.handle.fadeTo(0, { duration: fadeOut, stopOnComplete: true });
      request.released = true;
      // A new owner starts at full volume while this recording finishes fading.
      this._channels
        .get(playback.handle.channel)
        ?.shared.delete(playback.alias);
      return;
    }
    request.released = true;
    request.active = false;
    playback.requests.delete(request);
    if (playback.requests.size === 0 && !playback.playOnceOwned) {
      playback.handle.stop();
    }
  }

  private _finishSharedPlayback(
    channel: ChannelState,
    playback: SharedPlaybackState,
    endedNaturally: boolean,
  ): void {
    if (channel.shared.get(playback.alias) === playback) {
      channel.shared.delete(playback.alias);
    }

    const callbacks: Array<() => void> = [];
    if (endedNaturally && playback.playOnceOnEnd) {
      callbacks.push(playback.playOnceOnEnd);
    }
    playback.playOnceOwned = false;
    playback.playOnceOnEnd = undefined;
    for (const request of playback.requests) {
      request.active = false;
      if (endedNaturally && !request.released && request.onEnd) {
        callbacks.push(request.onEnd);
      }
    }
    playback.requests.clear();

    for (const callback of callbacks) {
      this._runCallback(callback, "Audio onEnd callback");
    }
  }
}

/** Each automated control of a channel with the parameter it drives. */
function automatedParams(
  state: ChannelState,
): Array<readonly [AudioTimeline, AudioParam | undefined]> {
  const params: Array<readonly [AudioTimeline, AudioParam | undefined]> = [
    [state.automation, state.node.gain],
  ];
  if (state.gainNode) params.push([state.gain, state.gainNode.gain]);
  for (const insert of state.inserts) params.push(...insertControls(insert));
  for (const send of state.sends.values())
    params.push([send.level, send.node.gain]);
  return params;
}
function insertDiagnostics(insert: InsertState): AudioInsertDiagnostics {
  switch (insert.type) {
    case "compressor":
      return {
        id: insert.id,
        type: insert.type,
        reduction: insert.node.reduction,
      };
    case "convolver":
      return insert.impulse === undefined
        ? { id: insert.id, type: insert.type }
        : { id: insert.id, type: insert.type, impulse: insert.impulse };
    case "filter":
      return { id: insert.id, type: insert.type };
  }
}
/** The first cycle in a directed graph of channel edges, or undefined. */
function findCycle(
  edges: ReadonlyArray<readonly [string, readonly string[]]>,
): string[] | undefined {
  const graph = new Map(edges);
  const done = new Set<string>();
  const visit = (name: string, path: string[]): string[] | undefined => {
    const loop = path.indexOf(name);
    if (loop >= 0) return [...path.slice(loop), name];
    if (done.has(name)) return undefined;
    for (const next of graph.get(name) ?? []) {
      const cycle = visit(next, [...path, name]);
      if (cycle) return cycle;
    }
    done.add(name);
    return undefined;
  };
  for (const name of graph.keys()) {
    const cycle = visit(name, []);
    if (cycle) return cycle;
  }
  return undefined;
}
function disconnectChannel(state: ChannelState): void {
  for (const send of state.sends.values()) send.node.disconnect();
  for (const insert of state.inserts)
    for (const node of insert.nodes) node.disconnect();
  state.node.disconnect();
  for (const stage of state.stages) stage.disconnect();
  state.mute.disconnect();
}
/** A play request that passed its checks. */
interface PreparedPlay {
  alias: string;
  buffer: AudioBuffer;
  options: AudioPlayOptions;
}
function validatePlay(options: AudioPlayOptions, duration: number): void {
  assertVolume("AudioManager.play.volume", options.volume ?? 1);
  assertGain("AudioManager.play.gain", options.gain ?? 1);
  assertSpeed("AudioManager.play.speed", options.speed ?? 1);
  assertPan("AudioManager.play.pan", options.pan ?? 0);
  assertTime("AudioManager.play.at", options.at ?? 0);
  const offset = options.offset ?? 0;
  assertTime("AudioManager.play.offset", offset);
  if (offset >= duration)
    throw new Error(
      `AudioManager.play: offset must be < ${duration}, got ${offset}.`,
    );
  if (options.stopAt !== undefined) {
    assertTime("AudioManager.play.stopAt", options.stopAt);
    if (options.stopAt < (options.at ?? 0))
      throw new Error("AudioManager.play: stopAt must be >= at.");
  }
  const start = options.loopStart ?? 0;
  const end = options.loopEnd ?? duration;
  assertTime("AudioManager.play.loopStart", start);
  assertPositive("AudioManager.play.loopEnd", end);
  if (start >= end || end > duration)
    throw new Error(
      "AudioManager.play: loop requires 0 <= loopStart < loopEnd <= buffer duration.",
    );
  if (
    !options.loop &&
    (options.loopStart !== undefined || options.loopEnd !== undefined)
  )
    throw new Error("AudioManager.play: loop points require loop: true.");
}
