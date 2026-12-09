import { AudioManagerKey, registerSound, unregisterSound } from "@yagejs/audio";
import { ErrorBoundaryKey } from "@yagejs/core";
import type { EngineContext, Plugin } from "@yagejs/core";
import type {
  SynthBankNames,
  SynthInstrument,
  SynthInstrumentBank,
} from "./core/instruments.js";
import { impulseBuffer, sampleBuffer } from "./sample.js";
import {
  RenderBank,
  type RenderJob,
  type SynthRenderDiagnostics,
} from "./renderBank.js";
import type { SynthRecipeBank, SynthRecipeNames } from "./core/recipes.js";
import {
  isSynthInstrument,
  isSynthRecipe,
  SYNTH_SAMPLE_RATE,
} from "./core/render.js";
import {
  checkReverbSpec,
  renderReverbImpulse,
  type SynthReverbSpec,
} from "./core/reverb.js";
import { parseSynthSound } from "./core/parse.js";
import { checkSeed, offsetSeed } from "./core/result.js";
import { checkKeymap, synthAlias } from "./core/keymap.js";
import { midiFrequency } from "./core/dsp/util.js";
import { synthVariants } from "./core/variants.js";
import type { SynthSound } from "./core/types.js";
import {
  SynthCuePlayer,
  SynthCuePlayerKey,
  validateSynthCue,
  type SynthCue,
} from "./SynthCuePlayer.js";

/**
 * A sound with render options: several takes, a ladder or families of a
 * recipe, its own sample rate, and its place in the render order.
 */
export interface SynthVariantEntry<
  Name extends string = string,
  Recipe extends string = string,
> {
  sound: SynthSound<Name, Recipe>;
  /**
   * How many takes to render, under `alias.1` … `alias.n` (after any family
   * and step parts). Default: one take under the alias itself.
   */
  variants?: number;
  /** Pitch spread across the takes, as a fraction. Needs `variants`. Default 0.06 (±6%). */
  detune?: number;
  /**
   * Render a recipe once per ladder step, 1–256, under `alias.0` …
   * `alias.(steps-1)`. The recipe receives the step. Recipes only.
   */
  steps?: number;
  /**
   * Render a recipe once per family, under `alias.<family>`. The recipe
   * receives the family. Recipes only.
   */
  families?: readonly string[];
  /** Sample rate for this entry's buffers, 8000–96000. Default: the plugin's. */
  sampleRate?: number;
  /** Render order: lower renders first; equal priorities keep config order. Default 0. */
  priority?: number;
}

/**
 * A pitched instrument rendered at several roots, so a music player can pick
 * the nearest sample instead of stretching one far. Registers one alias per
 * root and variant: `alias.<root>` or `alias.<root>.<variant>`.
 * `synthKeymap(alias, roots, variants)` lists them as music samples.
 */
export interface SynthKeymapEntry<Name extends string = string> {
  sound: SynthInstrument<Name>;
  /** Distinct MIDI notes, integers 0–127, each within the instrument's frequency range. */
  roots: readonly number[];
  /** Takes per root, each with its own seed at the same pitch. Default: one, with no variant part. */
  variants?: number;
  /** Sample rate for this entry's buffers, 8000–96000. Default: the plugin's. */
  sampleRate?: number;
  /** Render order: lower renders first. Default 0. */
  priority?: number;
}

/**
 * A stereo reverb impulse response rendered at the audio context's sample
 * rate, for a `convolver` insert of `@yagejs/audio`.
 */
export interface SynthImpulseEntry {
  impulse: SynthReverbSpec;
  /** uint32 seed of the impulse's noise. Default 1. */
  seed?: number;
}

export type SynthSoundEntry<
  Name extends string = string,
  Recipe extends string = string,
> =
  | SynthSound<Name, Recipe>
  | SynthVariantEntry<Name, Recipe>
  | SynthKeymapEntry<Name>
  | SynthImpulseEntry;

/**
 * `SynthPlugin` configuration. Passing `instruments` and `recipes` as
 * literals checks every descriptor in `sounds` against them at compile time.
 */
export interface SynthPluginConfig<
  Bank extends SynthInstrumentBank = SynthInstrumentBank,
  Recipes extends SynthRecipeBank = SynthRecipeBank,
> {
  /** Instrument definitions the sounds may name. Default: none. */
  instruments?: Bank;
  /** Recipe definitions the sounds may name. Default: none. */
  recipes?: Recipes;
  /** Alias → the sound to render under it. */
  sounds: Record<
    string,
    SynthSoundEntry<SynthBankNames<Bank>, SynthRecipeNames<Recipes>>
  >;
  /** Sample rate for the rendered buffers, 8000–96000. Default 44100. Impulses ignore it. */
  sampleRate?: number;
  /**
   * `"await"` (default): engine startup waits for every sound. `"background"`:
   * startup continues while sounds render in priority order, each alias
   * registering as it finishes; `whenReady` says when.
   */
  startup?: "await" | "background";
  /** Optional dedicated module worker; the plugin owns and terminates it. */
  worker?: Worker;
  /** Worker inactivity timeout in milliseconds. Default 5000. */
  workerTimeout?: number;
  /**
   * Cue id → how it plays, for the `SynthCuePlayer` registered under
   * `SynthCuePlayerKey`. A cue may play any registered sound. Default: none.
   */
  cues?: Readonly<Record<string, SynthCue>>;
}

interface Take extends RenderJob {
  readonly alias: string;
  readonly priority: number;
  /** The MIDI root of a keymap take. */
  readonly root?: number;
}
interface Impulse {
  readonly alias: string;
  readonly spec: SynthReverbSpec;
  readonly seed: number;
}
interface Waiter {
  readonly remaining: Set<string>;
  readonly resolve: () => void;
  readonly reject: (error: Error) => void;
}

/**
 * Renders every configured sound and registers the buffers with
 * `@yagejs/audio`, so the aliases play through `AudioManager` like preloaded
 * files — same channels, volumes, mute, and automatic pause.
 *
 * ```ts
 * engine.use(new AudioPlugin());
 * engine.use(
 *   new SynthPlugin({
 *     sounds: {
 *       shoot: { sound: synthPresets.shoot(), variants: 4 },
 *       explosion: synthPresets.explosion(),
 *     },
 *   }),
 * );
 *
 * // From a Component, Entity, or Scene:
 * const audio = this.use(AudioManagerKey);
 * audio.play("explosion");
 * audio.playRandom(synthVariantAliases("shoot", 4));
 * ```
 *
 * By default installation awaits rendering, which needs no running
 * `AudioContext` and can finish before the browser's first-gesture unlock.
 * With `startup: "background"` it returns at once and `whenReady` resolves
 * as aliases register. Nothing is saved: the plugin re-registers from its
 * config on every boot, so a snapshot only ever holds the alias.
 */
export class SynthPlugin<
  Bank extends SynthInstrumentBank = SynthInstrumentBank,
  Recipes extends SynthRecipeBank = SynthRecipeBank,
> implements Plugin {
  readonly name = "synth";
  readonly version = "0.1.0";
  readonly dependencies = ["audio"] as const;

  private readonly startup: "await" | "background";
  private readonly _aliases: string[] = [];
  private readonly ready = new Set<string>();
  private readonly bank: RenderBank;
  /** Every alias in config order, and the takes in render order. */
  private readonly planned: readonly string[];
  private readonly plannedSet: ReadonlySet<string>;
  private readonly takes: readonly Take[];
  private readonly impulses: readonly Impulse[];
  private readonly cues: Readonly<Record<string, SynthCue>>;
  private cuePlayer: SynthCuePlayer | undefined;
  private context: EngineContext | undefined;
  private waiters: Waiter[] = [];
  /**
   * The lifecycle: idle → rendering → ready, or → failed; any state but
   * disposed → disposed. Only `install`, `finish`, `fail` and `onDestroy`
   * write it; failed and disposed are terminal.
   */
  private state: SynthRenderDiagnostics["state"] = "idle";
  /** Set once, by the move to "failed". */
  private failure: Error | undefined;

  getDiagnostics(): Readonly<SynthRenderDiagnostics> {
    return {
      ...this.bank.progress,
      state: this.state,
      failure: this.failure?.message ?? null,
    };
  }

  constructor(config: SynthPluginConfig<Bank, Recipes>) {
    const timeout = config.workerTimeout ?? 5000;
    if (!Number.isFinite(timeout) || timeout <= 0)
      throw new Error(
        `SynthPlugin: workerTimeout must be finite and > 0, got ${timeout}.`,
      );
    const startup = config.startup ?? "await";
    if (startup !== "await" && startup !== "background")
      throw new Error(
        `SynthPlugin: startup must be "await" or "background", got ${String(startup)}.`,
      );
    this.startup = startup;
    // Check every cue before anything renders or registers.
    for (const [id, cue] of Object.entries(config.cues ?? {}))
      validateSynthCue(id, cue);
    this.cues = { ...config.cues };
    const sampleRate = config.sampleRate ?? SYNTH_SAMPLE_RATE;
    checkRate("SynthPlugin: sampleRate", sampleRate);

    // Expand every entry to its final aliases before rendering anything: a
    // collision (a variants entry "shoot" next to an explicit "shoot.1")
    // fails here with nothing rendered or registered.
    const owners = new Map<string, string>();
    const planned: string[] = [];
    const takes: Take[] = [];
    const impulses: Impulse[] = [];
    const claim = (alias: string, owner: string): void => {
      const other = owners.get(alias);
      if (other === owner)
        throw new Error(
          `SynthPlugin: config entry "${owner}" produces the alias "${alias}" twice.`,
        );
      if (other !== undefined)
        throw new Error(
          `SynthPlugin: config entries "${other}" and "${owner}" both ` +
            `produce the alias "${alias}" — rename one.`,
        );
      owners.set(alias, owner);
      planned.push(alias);
    };
    const instruments: SynthInstrumentBank = config.instruments ?? {};
    for (const [alias, entry] of Object.entries(config.sounds)) {
      if (isImpulseEntry(entry)) {
        const seed = entry.seed ?? 1;
        checkSeed(`SynthPlugin: sounds["${alias}"]`, seed);
        prefixed(`SynthPlugin: sounds["${alias}"].impulse`, () =>
          checkReverbSpec(entry.impulse),
        );
        claim(alias, alias);
        impulses.push({ alias, spec: entry.impulse, seed });
        continue;
      }
      const options: { sampleRate?: number; priority?: number } =
        isKeymapEntry(entry) || isVariantEntry(entry) ? entry : {};
      const rate = options.sampleRate ?? sampleRate;
      checkRate(`SynthPlugin: sounds["${alias}"].sampleRate`, rate);
      const priority = options.priority ?? 0;
      if (!Number.isFinite(priority))
        throw new Error(
          `SynthPlugin: sounds["${alias}"].priority must be a finite number, got ${priority}.`,
        );
      const add = (
        takeAlias: string,
        sound: SynthSound,
        root?: number,
      ): void => {
        claim(takeAlias, alias);
        takes.push({
          alias: takeAlias,
          sound,
          sampleRate: rate,
          priority,
          ...(root === undefined ? {} : { root }),
        });
      };
      if (isKeymapEntry(entry)) {
        const where = `SynthPlugin: sounds["${alias}"]`;
        if (["steps", "families", "detune"].some((key) => key in entry))
          throw new Error(
            `${where}: steps, families and detune don't apply to a keymap; its takes differ by root and seed.`,
          );
        checkKeymap(where, entry.roots, entry.variants);
        if (!isSynthInstrument(entry.sound))
          throw new Error(
            `${where}: roots need an instrument sound, such as flute.sound().`,
          );
        const name = entry.sound.instrument;
        const definition = Object.values(instruments).find(
          (candidate) => candidate.name === name,
        );
        if (definition && !definition.pitched)
          throw new Error(
            `${where}: instrument "${name}" is unpitched; roots need a pitched instrument.`,
          );
        for (const root of entry.roots) {
          const sound = { ...entry.sound, frequency: midiFrequency(root) };
          if (entry.variants === undefined)
            add(synthAlias(alias, { root }), sound, root);
          else
            for (let variant = 1; variant <= entry.variants; variant++)
              add(
                synthAlias(alias, { root, variant }),
                {
                  ...sound,
                  seed: offsetSeed(where, sound.seed ?? 1, variant - 1),
                },
                root,
              );
        }
        continue;
      }
      if (!isVariantEntry(entry)) {
        add(alias, entry);
        continue;
      }
      const where = `SynthPlugin: sounds["${alias}"]`;
      const { steps, families } = entry;
      if (
        (steps !== undefined || families !== undefined) &&
        !isSynthRecipe(entry.sound)
      )
        throw new Error(
          `${where}: steps and families need a recipe sound, such as coin.sound().`,
        );
      if (
        steps !== undefined &&
        (!Number.isInteger(steps) || steps < 1 || steps > 256)
      )
        throw new Error(
          `${where}.steps must be an integer from 1 to 256, got ${steps}.`,
        );
      if (families !== undefined) {
        if (!Array.isArray(families) || families.length === 0)
          throw new Error(`${where}.families must list at least one family.`);
        const seen = new Set<string>();
        for (const family of families) {
          if (typeof family !== "string" || family.length === 0)
            throw new Error(
              `${where}.families must hold non-empty strings, got ${String(family)}.`,
            );
          if (family.includes("."))
            throw new Error(
              `${where}.families must not contain ".", the alias separator, got "${family}".`,
            );
          if (seen.has(family))
            throw new Error(`${where}.families lists "${family}" twice.`);
          seen.add(family);
        }
      }
      const descriptor = entry.sound;
      if (isSynthRecipe(descriptor)) {
        if (steps !== undefined && descriptor.step !== undefined)
          throw new Error(
            `${where}: steps would replace the step ${descriptor.step} its sound already sets; remove one.`,
          );
        if (families !== undefined && descriptor.family !== undefined)
          throw new Error(
            `${where}: families would replace the family "${descriptor.family}" its sound already sets; remove one.`,
          );
      }
      if (entry.detune !== undefined && entry.variants === undefined)
        throw new Error(`${where}: detune needs variants.`);
      for (const family of families ?? [undefined]) {
        const stepList =
          steps === undefined
            ? [undefined]
            : Array.from({ length: steps }, (_, step) => step);
        for (const step of stepList) {
          const takeAlias = synthAlias(alias, {
            ...(family === undefined ? {} : { family }),
            ...(step === undefined ? {} : { step }),
          });
          const sound: SynthSound = isSynthRecipe(entry.sound)
            ? {
                ...entry.sound,
                ...(family === undefined ? {} : { family }),
                ...(step === undefined ? {} : { step }),
              }
            : entry.sound;
          if (entry.variants === undefined) add(takeAlias, sound);
          else
            for (const take of synthVariants(
              takeAlias,
              sound,
              entry.variants,
              entry.detune,
            ))
              add(take.alias, take.sound);
        }
      }
    }
    // Check every take's data now, so a bad descriptor fails here rather
    // than at render, where a background install would report it late.
    const recipes: SynthRecipeBank = config.recipes ?? {};
    const bank = new RenderBank(
      config.worker,
      timeout,
      { ...instruments },
      { ...recipes },
    );
    for (const take of takes) {
      const where = `SynthPlugin: sounds["${owners.get(take.alias)}"] (alias "${take.alias}")`;
      prefixed(where, () => {
        bank.check([take.sound]);
        parseSynthSound(take.sound, instruments, recipes);
      });
      if (isSynthInstrument(take.sound)) {
        const frequency = take.sound.frequency ?? 261.625565;
        const top = Math.min(4000, take.sampleRate / 4);
        if (frequency > top) {
          // Rounded: the exact float of a computed pitch can differ in its
          // last digits between platforms.
          const pitch =
            take.root === undefined
              ? `frequency ${frequency.toFixed(2)} Hz`
              : `root ${take.root} (${frequency.toFixed(2)} Hz)`;
          throw new Error(
            `${where}: ${pitch} is outside 20..${top} Hz for instrument "${take.sound.instrument}" at ${take.sampleRate} Hz.`,
          );
        }
      }
    }
    this.bank = bank;
    this.planned = planned;
    this.plannedSet = new Set(planned);
    // Array sort is stable: equal priorities keep config order.
    this.takes = takes.sort((a, b) => a.priority - b.priority);
    this.impulses = impulses;
  }

  /** Every alias this plugin registered so far, variant suffixes included. */
  get aliases(): readonly string[] {
    return this._aliases;
  }

  /**
   * Resolves once every alias in `aliases` (default: every alias this plugin
   * renders) is registered and playable. Rejects if rendering fails before
   * they register, or the plugin is destroyed first. Throws at once for an
   * alias the config doesn't produce.
   */
  whenReady(aliases?: readonly string[]): Promise<void> {
    const names = aliases ?? this.planned;
    for (const name of names)
      if (!this.plannedSet.has(name))
        throw new Error(
          `SynthPlugin.whenReady: "${name}" is not an alias this plugin renders.`,
        );
    if (this.state === "disposed") return Promise.reject(disposedError());
    const remaining = new Set(names.filter((name) => !this.ready.has(name)));
    if (remaining.size === 0) return Promise.resolve();
    if (this.state === "failed") return Promise.reject(this.failure!);
    return new Promise((resolve, reject) =>
      this.waiters.push({ remaining, resolve, reject }),
    );
  }

  async install(context: EngineContext): Promise<void> {
    if (this.state !== "idle")
      throw new Error(
        `SynthPlugin.install: the plugin is ${this.state}; a plugin installs once.`,
      );
    this.state = "rendering";
    try {
      await this.installSounds(context);
    } catch (error) {
      this.fail(asError(error));
      throw error;
    }
  }

  private async installSounds(context: EngineContext): Promise<void> {
    const boundary = context.resolve(ErrorBoundaryKey);
    // The cue player checks its channels against the audio manager, so it is
    // built before anything registers.
    const cuePlayer = new SynthCuePlayer(context.resolve(AudioManagerKey), {
      cues: this.cues,
      errorBoundary: boundary,
    });
    // Impulses run no game code: render them now, synchronously, at the rate
    // a convolver on this context needs.
    let impulses: Array<{ alias: string; buffer: AudioBuffer }> = [];
    if (this.impulses.length > 0) {
      const rate = context.resolve(AudioManagerKey).sampleRate;
      impulses = this.impulses.map(({ alias, spec, seed }) => ({
        alias,
        buffer: impulseBuffer(renderReverbImpulse(spec, rate, seed)),
      }));
    }

    if (this.startup === "background") {
      this.registerCuePlayer(context, cuePlayer);
      this.registerAll(impulses);
      this.notify();
      void this.bank
        .render(this.takes, {
          boundary,
          background: true,
          onSample: (index, sample) => {
            this.registerAll([
              {
                alias: this.takes[index]!.alias,
                buffer: sampleBuffer(sample),
                metadata: sample,
              },
            ]);
            this.notify();
          },
        })
        .then(
          () => this.finish(),
          (error: unknown) => {
            // Destroy wins: a rejection after it reports nothing.
            if (this.state !== "rendering") return;
            const failure = asError(error);
            // Startup has already finished, so the failure is reported here;
            // an instrument or recipe that threw is already recorded.
            boundary.reportLifecycleError(failure, {
              kind: "SynthPlugin background render",
            });
            this.fail(failure);
          },
        );
      return;
    }

    const samples = await this.bank.render(this.takes, { boundary });
    if (this.state !== "rendering")
      throw new Error("SynthPlugin: disposed during rendering.");
    const buffers = new Map<
      string,
      { buffer: AudioBuffer; metadata?: object }
    >();
    for (const { alias, buffer } of impulses) buffers.set(alias, { buffer });
    for (const [i, take] of this.takes.entries()) {
      const sample = samples[i]!;
      buffers.set(take.alias, {
        buffer: sampleBuffer(sample),
        metadata: sample,
      });
    }
    // Register in config order, as one unit.
    this.registerAll(
      this.planned.map((alias) => ({ alias, ...buffers.get(alias)! })),
    );
    this.registerCuePlayer(context, cuePlayer);
    this.finish();
  }

  private registerCuePlayer(
    context: EngineContext,
    cuePlayer: SynthCuePlayer,
  ): void {
    context.register(SynthCuePlayerKey, cuePlayer);
    this.cuePlayer = cuePlayer;
    this.context = context;
  }

  onDestroy(): void {
    if (this.state === "disposed") return;
    this.state = "disposed";
    this.cuePlayer?.dispose();
    this.cuePlayer = undefined;
    this.context?.unregister(SynthCuePlayerKey);
    this.context = undefined;
    this.bank.dispose();
    for (const alias of this._aliases) unregisterSound(alias);
    this._aliases.length = 0;
    this.ready.clear();
    this.rejectWaiters(disposedError());
  }

  /**
   * Register buffers as one unit: if the audio package rejects an alias
   * (already used by a loaded file asset), roll the earlier ones back.
   */
  private registerAll(
    entries: ReadonlyArray<{
      alias: string;
      buffer: AudioBuffer;
      metadata?: object;
    }>,
  ): void {
    const added: string[] = [];
    try {
      for (const { alias, buffer, metadata } of entries) {
        // registerSound keeps only the loop points and rootNote.
        registerSound(alias, buffer, metadata);
        added.push(alias);
      }
    } catch (error) {
      for (const alias of added) unregisterSound(alias);
      throw error;
    }
    for (const alias of added) {
      this._aliases.push(alias);
      this.ready.add(alias);
    }
  }

  /** Resolve every waiter whose aliases have all registered, in call order. */
  private notify(): void {
    const waiting: Waiter[] = [];
    for (const waiter of this.waiters) {
      for (const alias of waiter.remaining)
        if (this.ready.has(alias)) waiter.remaining.delete(alias);
      if (waiter.remaining.size === 0) waiter.resolve();
      else waiting.push(waiter);
    }
    this.waiters = waiting;
  }

  /** rendering → ready, once every take is registered. */
  private finish(): void {
    if (this.state !== "rendering") return;
    this.state = "ready";
    this.notify();
  }

  /** rendering → failed, for good. Registered aliases stay until destroy. */
  private fail(error: Error): void {
    if (this.state !== "rendering") return;
    this.state = "failed";
    this.failure = error;
    this.rejectWaiters(error);
  }

  private rejectWaiters(error: Error): void {
    const waiters = this.waiters;
    this.waiters = [];
    for (const waiter of waiters) waiter.reject(error);
  }
}

function asError(error: unknown): Error {
  return error instanceof Error ? error : new Error(String(error));
}

function disposedError(): Error {
  return new Error("SynthPlugin: plugin is disposed.");
}

/** Run `check`, prefixing any error it throws with `where`. */
function prefixed(where: string, check: () => void): void {
  try {
    check();
  } catch (error) {
    throw new Error(
      `${where}: ${error instanceof Error ? error.message : String(error)}`,
      { cause: error },
    );
  }
}

function checkRate(where: string, rate: number): void {
  if (!Number.isFinite(rate) || rate < 8000 || rate > 96000)
    throw new Error(`${where} must be 8000..96000, got ${rate}.`);
}

function isImpulseEntry(entry: SynthSoundEntry): entry is SynthImpulseEntry {
  return !Array.isArray(entry) && "impulse" in entry;
}

function isKeymapEntry(entry: SynthSoundEntry): entry is SynthKeymapEntry {
  return !Array.isArray(entry) && "roots" in entry;
}

function isVariantEntry(entry: SynthSoundEntry): entry is SynthVariantEntry {
  return !Array.isArray(entry) && "sound" in entry;
}
