import {
  EngineContext,
  ErrorBoundary,
  ErrorBoundaryKey,
  Logger,
  LogLevel,
} from "@yagejs/core";
import { flute } from "./instruments/flute.js";
import { blip, harp, hat, reed } from "./test-helpers.js";
import { AudioManager, AudioManagerKey } from "@yagejs/audio";
import { FakeAudioBuffer, FakeAudioContext } from "@yagejs/audio/testing";
import { defineRecipe } from "./core/recipes.js";
import { renderReverbImpulse } from "./core/reverb.js";
import { synthAlias, synthKeymap } from "./core/keymap.js";
import type { SynthInstrument } from "./core/instruments.js";
import type { SynthSoundEntry } from "./SynthPlugin.js";
const context = new EngineContext();
const boundary = new ErrorBoundary(new Logger({ level: LogLevel.None }));
context.register(ErrorBoundaryKey, boundary);
import { beforeEach, describe, expect, it, vi } from "vitest";
import { synthPresets } from "./core/presets.js";
import { SYNTH_SAMPLE_RATE } from "./core/render.js";
import { SynthPlugin } from "./SynthPlugin.js";
import { SynthCuePlayerKey } from "./SynthCuePlayer.js";

/** A real audio manager on the fake context, at `sampleRate`. */
function audioManagerAt(sampleRate = 44100): AudioManager {
  const fake = new FakeAudioContext();
  fake.sampleRate = sampleRate;
  return new AudioManager(fake.asContext());
}
context.register(AudioManagerKey, audioManagerAt());

// Spy on what the plugin hands to `@yagejs/audio`'s sound registry; the rest
// of the package is the real one.
const audio = vi.hoisted(() => ({
  registered: new Map<string, AudioBuffer>(),
  registerSound: vi.fn(),
  unregisterSound: vi.fn(),
}));

vi.mock("@yagejs/audio", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@yagejs/audio")>()),
  registerSound: audio.registerSound,
  unregisterSound: audio.unregisterSound,
}));

beforeEach(() => {
  context.unregister(SynthCuePlayerKey);
  vi.stubGlobal("AudioBuffer", FakeAudioBuffer);
  audio.registered.clear();
  audio.registerSound.mockReset();
  audio.unregisterSound.mockReset();
  audio.registerSound.mockImplementation(
    (alias: string, buffer: AudioBuffer) => {
      audio.registered.set(alias, buffer);
    },
  );
  audio.unregisterSound.mockImplementation((alias: string) => {
    audio.registered.delete(alias);
  });
});

describe("SynthPlugin", () => {
  it("depends on the audio plugin", () => {
    expect(new SynthPlugin({ sounds: {} }).dependencies).toEqual(["audio"]);
  });

  it("registers its cue player and removes it on destroy", async () => {
    const plugin = new SynthPlugin({
      sounds: { click: synthPresets.uiClick() },
      cues: { click: { voices: 2 }, door: { sound: "door.ogg" } },
    });
    await plugin.install(context);
    expect(context.resolve(SynthCuePlayerKey).ids).toEqual(["click", "door"]);
    plugin.onDestroy();
    expect(context.tryResolve(SynthCuePlayerKey)).toBeUndefined();
  });

  it("registers its cue player at once in a background install", async () => {
    const plugin = new SynthPlugin({
      startup: "background",
      sounds: { click: synthPresets.uiClick() },
      cues: { click: {} },
    });
    await plugin.install(context);
    expect(context.resolve(SynthCuePlayerKey).ids).toEqual(["click"]);
    await plugin.whenReady();
    plugin.onDestroy();
  });

  it("checks cue channels before registering any sound", async () => {
    const plugin = new SynthPlugin({
      sounds: { room: { impulse: {} }, click: synthPresets.uiClick() },
      cues: { click: { channel: "ui" } },
    });
    await expect(plugin.install(context)).rejects.toThrow(
      'SynthCuePlayer cue "click": unknown channel "ui".',
    );
    expect(audio.registerSound).not.toHaveBeenCalled();
    expect(context.tryResolve(SynthCuePlayerKey)).toBeUndefined();
  });

  it("checks its cues before rendering anything", () => {
    expect(
      () =>
        new SynthPlugin({
          sounds: { click: synthPresets.uiClick() },
          cues: { click: { stagger: -1 } },
        }),
    ).toThrow('SynthCuePlayer cue "click": stagger must be a finite number');
  });

  it("registers one mono buffer per configured sound", async () => {
    const plugin = new SynthPlugin({
      sounds: {
        blip: { frequency: 500, duration: 0.1 },
        boom: synthPresets.explosion(),
      },
    });
    await plugin.install(context);

    expect([...audio.registered.keys()]).toEqual(["blip", "boom"]);
    const blip = audio.registered.get("blip");
    expect(blip?.numberOfChannels).toBe(1);
    expect(blip?.sampleRate).toBe(SYNTH_SAMPLE_RATE);
    expect(blip?.length).toBe(0.1 * SYNTH_SAMPLE_RATE);
    // Rendered, not blank.
    expect(Math.max(...(blip?.getChannelData(0) ?? []))).toBeGreaterThan(0);
  });

  it("renders at the configured sample rate", async () => {
    const plugin = new SynthPlugin({
      sounds: { blip: { frequency: 500, duration: 0.1 } },
      sampleRate: 22050,
    });
    await plugin.install(context);

    const blip = audio.registered.get("blip");
    expect(blip?.sampleRate).toBe(22050);
    expect(blip?.length).toBe(2205);
  });

  it("registers a variants entry as alias.1 … alias.n, each one different", async () => {
    const plugin = new SynthPlugin({
      sounds: { shoot: { sound: synthPresets.shoot(), variants: 3 } },
    });
    await plugin.install(context);

    expect([...audio.registered.keys()]).toEqual([
      "shoot.1",
      "shoot.2",
      "shoot.3",
    ]);
    expect(audio.registered.get("shoot.1")?.getChannelData(0)).not.toEqual(
      audio.registered.get("shoot.3")?.getChannelData(0),
    );
  });

  it("rejects a config whose entries collide on an alias at construction, registering nothing", () => {
    expect(
      () =>
        new SynthPlugin({
          sounds: {
            shoot: { sound: synthPresets.shoot(), variants: 2 },
            "shoot.1": synthPresets.uiClick(),
          },
        }),
    ).toThrowError(/shoot\.1/);
    expect(audio.registerSound).not.toHaveBeenCalled();
  });

  it("rolls back what it registered when a later registration throws", async () => {
    audio.registerSound.mockImplementationOnce(
      (alias: string, buffer: AudioBuffer) => {
        audio.registered.set(alias, buffer);
      },
    );
    audio.registerSound.mockImplementationOnce(() => {
      throw new Error("alias already used by a loaded sound");
    });
    const plugin = new SynthPlugin({
      sounds: { a: synthPresets.uiClick(), b: synthPresets.uiBlip() },
    });
    await expect(plugin.install(context)).rejects.toThrowError(/loaded sound/);
    expect(plugin.aliases).toEqual([]);
    expect(audio.unregisterSound).toHaveBeenCalledWith("a");
  });

  it("refuses a second install while its aliases are registered", async () => {
    const plugin = new SynthPlugin({ sounds: { a: synthPresets.uiClick() } });
    await plugin.install(context);
    await expect(plugin.install(context)).rejects.toThrowError(/install/);
    plugin.onDestroy();
    await expect(plugin.install(context)).rejects.toThrow("disposed");
  });

  it("lists what it registered and gives it all back on destroy", async () => {
    const plugin = new SynthPlugin({
      sounds: {
        click: synthPresets.uiClick(),
        step: { sound: synthPresets.footstep(), variants: 2 },
      },
    });
    await plugin.install(context);
    expect(plugin.aliases).toEqual(["click", "step.1", "step.2"]);

    plugin.onDestroy();
    expect(audio.unregisterSound.mock.calls.map(([alias]) => alias)).toEqual([
      "click",
      "step.1",
      "step.2",
    ]);
    expect(audio.registered.size).toBe(0);
    expect(plugin.aliases).toEqual([]);
  });
});

it("registers only supplied instruments with their sustain and pitch metadata", async () => {
  const plugin = new SynthPlugin({
    instruments: { flute },
    sounds: { lead: flute.sound({ seed: 9, frequency: 440 }) },
    sampleRate: 8000,
  });
  await plugin.install(context);
  const sample = flute.render({ seed: 9, frequency: 440 }, 8000);
  expect(audio.registered.get("lead")?.getChannelData(0)).toEqual(
    sample.samples,
  );
  expect(audio.registerSound).toHaveBeenCalledWith(
    "lead",
    expect.any(FakeAudioBuffer),
    expect.objectContaining({
      loopStart: sample.loopStart,
      loopEnd: sample.loopEnd,
      rootNote: 69,
    }),
  );
});
it("registers custom instruments with their pitch, and leaves unpitched ones without one", async () => {
  // The typo also fails at construction, before anything is registered.
  expect(
    () =>
      new SynthPlugin({
        instruments: { harp, hat },
        sounds: {
          pluck: harp.sound({ frequency: 220 }),
          tick: hat.sound(),
          // @ts-expect-error not an instrument of this literal bank
          typo: { instrument: "harpp" },
        },
        sampleRate: 8000,
      }),
  ).toThrow('"harpp"');
  expect(audio.registerSound).not.toHaveBeenCalled();

  const valid = new SynthPlugin({
    instruments: { harp, hat, reed },
    sounds: {
      pluck: harp.sound({ frequency: 220 }),
      tick: hat.sound(),
      hold: reed.sound(),
    },
    sampleRate: 8000,
  });
  await valid.install(context);
  const sustained = reed.render({}, 8000);
  expect(audio.registerSound).toHaveBeenCalledWith(
    "hold",
    expect.any(FakeAudioBuffer),
    expect.objectContaining({
      loopStart: sustained.loopStart,
      loopEnd: sustained.loopEnd,
      rootNote: 60,
    }),
  );
  expect(audio.registerSound).toHaveBeenCalledWith(
    "pluck",
    expect.any(FakeAudioBuffer),
    expect.objectContaining({ rootNote: 57 }),
  );
  const [, , tick] = audio.registerSound.mock.calls.find(
    ([alias]) => alias === "tick",
  )!;
  expect((tick as { rootNote?: number }).rootNote).toBeUndefined();
  valid.onDestroy();
});
it("rejects a missing instrument at construction, before registering any sounds", () => {
  expect(
    () =>
      new SynthPlugin({
        sounds: { blip: { frequency: 440 }, lead: flute.sound() },
      }),
  ).toThrow('"flute" is not registered');
  expect(audio.registerSound).not.toHaveBeenCalled();
});
it("attributes a throwing instrument renderer and stops rendering", async () => {
  const render = vi.fn(() => {
    throw new Error("broken flute");
  });
  const plugin = new SynthPlugin({
    instruments: { flute: { ...flute, render } },
    sounds: { first: flute.sound(), second: flute.sound() },
  });
  await expect(plugin.install(context)).rejects.toThrow("broken flute");
  expect(render).toHaveBeenCalledOnce();
  expect(audio.registerSound).not.toHaveBeenCalled();
  expect(boundary.getCallbackErrors()).toContainEqual({
    kind: "Synth instrument renderer",
    event: "flute",
    error: "broken flute",
  });
});

describe("SynthPlugin recipes, ladders and families", () => {
  it("renders a recipe entry once per family, step and variant, under alias parts", async () => {
    const seen: Array<{
      family: string | undefined;
      step: number;
      seed: number;
    }> = [];
    const tap = defineRecipe("tap", ({ family, step, seed }) => {
      seen.push({ family, step, seed });
      return new Float32Array([0.1, 0.2]);
    });
    const plugin = new SynthPlugin({
      recipes: { tap },
      sounds: {
        tap: {
          sound: tap.sound({ seed: 5 }),
          families: ["wood", "stone"],
          steps: 2,
          variants: 2,
        },
      },
      sampleRate: 8000,
    });
    await plugin.install(context);
    expect(plugin.aliases).toEqual([
      "tap.wood.0.1",
      "tap.wood.0.2",
      "tap.wood.1.1",
      "tap.wood.1.2",
      "tap.stone.0.1",
      "tap.stone.0.2",
      "tap.stone.1.1",
      "tap.stone.1.2",
    ]);
    expect(plugin.aliases[5]).toBe(
      synthAlias("tap", { family: "stone", step: 0, variant: 2 }),
    );
    expect(seen.slice(0, 4)).toEqual([
      { family: "wood", step: 0, seed: 5 },
      { family: "wood", step: 0, seed: 6 },
      { family: "wood", step: 1, seed: 5 },
      { family: "wood", step: 1, seed: 6 },
    ]);
  });

  it("registers a recipe's samples unchanged, at the entry's own sample rate", async () => {
    const plugin = new SynthPlugin({
      recipes: { blip },
      sounds: {
        coin: { sound: blip.sound({ seed: 3 }), steps: 3, sampleRate: 22050 },
        click: blip.sound(),
      },
      sampleRate: 8000,
    });
    await plugin.install(context);
    const step2 = audio.registered.get("coin.2")!;
    expect(step2.sampleRate).toBe(22050);
    expect(step2.getChannelData(0)).toEqual(
      blip.render({ seed: 3, step: 2 }, 22050).samples,
    );
    expect(audio.registered.get("click")!.sampleRate).toBe(8000);
  });

  it("renders in priority order, lower first, and registers in config order", async () => {
    const order: number[] = [];
    const mark = defineRecipe("mark", ({ seed }) => {
      order.push(seed);
      return new Float32Array(1);
    });
    const plugin = new SynthPlugin({
      recipes: { mark },
      sounds: {
        late: { sound: mark.sound({ seed: 3 }), priority: 5 },
        first: { sound: mark.sound({ seed: 1 }), priority: -1 },
        middle: mark.sound({ seed: 2 }),
      },
    });
    await plugin.install(context);
    expect(order).toEqual([1, 2, 3]);
    expect(plugin.aliases).toEqual(["late", "first", "middle"]);
  });

  it.each([
    [
      { sound: { frequency: 440 }, steps: 2 },
      "steps and families need a recipe sound",
    ],
    [
      { sound: { frequency: 440 }, families: ["a"] },
      "steps and families need a recipe sound",
    ],
    [
      { sound: { recipe: "blip" }, steps: 0 },
      ".steps must be an integer from 1 to 256, got 0",
    ],
    [
      { sound: { recipe: "blip" }, families: [] },
      ".families must list at least one family",
    ],
    [
      { sound: { recipe: "blip" }, families: ["a", "a"] },
      '.families lists "a" twice',
    ],
    [{ sound: { recipe: "blip" }, detune: 0.1 }, "detune needs variants"],
    [
      { sound: { recipe: "blip" }, priority: Number.NaN },
      ".priority must be a finite number, got NaN",
    ],
    [
      { sound: { recipe: "blip" }, sampleRate: 200000 },
      ".sampleRate must be 8000..96000, got 200000",
    ],
  ])("rejects the entry %o at construction", (entry, message) => {
    expect(
      () =>
        new SynthPlugin({
          recipes: { blip },
          sounds: { x: entry as SynthSoundEntry<string, "blip"> },
        }),
    ).toThrow(message);
  });

  it("rejects a bad plugin sample rate or startup mode at construction", () => {
    expect(() => new SynthPlugin({ sounds: {}, sampleRate: 0 })).toThrow(
      "SynthPlugin: sampleRate must be 8000..96000, got 0.",
    );
    expect(
      () =>
        new SynthPlugin({
          sounds: {},
          startup: "later" as "await",
        }),
    ).toThrow(
      'SynthPlugin: startup must be "await" or "background", got later.',
    );
  });

  it("records a throwing recipe on the error boundary and registers nothing", async () => {
    const broken = defineRecipe("broken", () => {
      throw new Error("recipe failed");
    });
    const plugin = new SynthPlugin({
      recipes: { broken },
      sounds: { a: broken.sound(), b: broken.sound() },
    });
    const ready = plugin.whenReady();
    await expect(plugin.install(context)).rejects.toThrow("recipe failed");
    await expect(ready).rejects.toThrow("recipe failed");
    expect(audio.registerSound).not.toHaveBeenCalled();
    expect(boundary.getCallbackErrors()).toContainEqual({
      kind: "Synth recipe renderer",
      event: "broken",
      error: "recipe failed",
    });
    expect(plugin.getDiagnostics()).toMatchObject({
      state: "failed",
      failure: "recipe failed",
    });
  });
});

describe("SynthPlugin startup and readiness", () => {
  it("resolves whenReady after an awaited install, and throws for an alias it doesn't render", async () => {
    const plugin = new SynthPlugin({
      sounds: { a: synthPresets.uiClick(), b: synthPresets.uiBlip() },
    });
    expect(() => plugin.whenReady(["a", "c"])).toThrow(
      'SynthPlugin.whenReady: "c" is not an alias this plugin renders.',
    );
    let ready = false;
    const pending = plugin.whenReady().then(() => (ready = true));
    await Promise.resolve();
    expect(ready).toBe(false);
    await plugin.install(context);
    await pending;
    expect(ready).toBe(true);
    await expect(plugin.whenReady(["b"])).resolves.toBeUndefined();
  });

  it("returns from a background install before rendering, then registers in priority order", async () => {
    let renders = 0;
    const count = defineRecipe("count", ({ seed }) => {
      renders++;
      return new Float32Array([seed / 10]);
    });
    const plugin = new SynthPlugin({
      startup: "background",
      recipes: { count },
      sounds: {
        music: { sound: count.sound({ seed: 3 }), priority: 2 },
        ui: { sound: count.sound({ seed: 1 }), priority: 0 },
        hits: { sound: count.sound({ seed: 2 }), priority: 1, variants: 2 },
      },
    });
    const resolved: string[] = [];
    const wait = (aliases: string[]) =>
      plugin.whenReady(aliases).then(() => resolved.push(aliases.join()));
    const waits = [wait(["music"]), wait(["hits.1", "hits.2"]), wait(["ui"])];
    await plugin.install(context);
    expect(renders).toBe(0);
    expect(plugin.aliases).toEqual([]);
    expect(plugin.getDiagnostics()).toMatchObject({
      state: "rendering",
      completed: 0,
      total: 4,
    });
    await Promise.all(waits);
    expect(resolved).toEqual(["ui", "hits.1,hits.2", "music"]);
    expect(plugin.aliases).toEqual(["ui", "hits.1", "hits.2", "music"]);
    await plugin.whenReady();
    expect(plugin.getDiagnostics().state).toBe("ready");
  });

  it("reports a background failure through the error boundary and rejects whenReady", async () => {
    const reportBoundary = new ErrorBoundary(
      new Logger({ level: LogLevel.None }),
    );
    const reportContext = new EngineContext();
    reportContext.register(ErrorBoundaryKey, reportBoundary);
    reportContext.register(AudioManagerKey, audioManagerAt());
    const broken = defineRecipe("broken", () => {
      throw new Error("late failure");
    });
    const plugin = new SynthPlugin({
      startup: "background",
      recipes: { broken, blip },
      sounds: {
        early: { sound: blip.sound(), priority: -1 },
        bad: broken.sound(),
        never: blip.sound(),
      },
    });
    await plugin.install(reportContext);
    await expect(plugin.whenReady(["early"])).resolves.toBeUndefined();
    await expect(plugin.whenReady(["never"])).rejects.toThrow("late failure");
    // Recorded once, against the recipe; the earlier alias stays registered.
    expect(reportBoundary.getCallbackErrors()).toEqual([
      { kind: "Synth recipe renderer", event: "broken", error: "late failure" },
    ]);
    expect(plugin.aliases).toEqual(["early"]);
    expect(plugin.getDiagnostics().state).toBe("failed");
  });

  it("reports a background failure outside game code under the plugin", async () => {
    const reportBoundary = new ErrorBoundary(
      new Logger({ level: LogLevel.None }),
    );
    const reportContext = new EngineContext();
    reportContext.register(ErrorBoundaryKey, reportBoundary);
    reportContext.register(AudioManagerKey, audioManagerAt());
    audio.registerSound.mockImplementationOnce(() => {
      throw new Error("alias already used by a loaded sound");
    });
    const plugin = new SynthPlugin({
      startup: "background",
      sounds: { bad: { frequency: 440 } },
    });
    await plugin.install(reportContext);
    await expect(plugin.whenReady()).rejects.toThrow("loaded sound");
    expect(reportBoundary.getCallbackErrors()).toEqual([
      expect.objectContaining({ kind: "SynthPlugin background render" }),
    ]);
  });

  it("rejects pending whenReady calls when destroyed during a background install", async () => {
    const plugin = new SynthPlugin({
      startup: "background",
      recipes: { blip },
      sounds: { a: blip.sound(), b: blip.sound() },
    });
    const ready = plugin.whenReady();
    await plugin.install(context);
    plugin.onDestroy();
    await expect(ready).rejects.toThrow("disposed");
    await expect(plugin.whenReady()).rejects.toThrow("disposed");
    // Give the cancelled render a chance to run: nothing registers.
    await new Promise((resolve) => setTimeout(resolve, 5));
    expect(audio.registerSound).not.toHaveBeenCalled();
  });
});

describe("SynthPlugin keymaps", () => {
  it("registers one alias per root and variant with that root's note", async () => {
    const plugin = new SynthPlugin({
      instruments: { harp },
      sounds: {
        harp: { sound: harp.sound({ seed: 4 }), roots: [48, 60], variants: 2 },
      },
      sampleRate: 8000,
    });
    await plugin.install(context);
    const samples = synthKeymap("harp", [48, 60], 2);
    expect(plugin.aliases).toEqual(samples.map((sample) => sample.source));
    for (const { source, rootNote } of samples) {
      const [, , metadata] = audio.registerSound.mock.calls.find(
        ([alias]) => alias === source,
      )!;
      expect((metadata as { rootNote: number }).rootNote).toBe(rootNote);
    }
    // Variants of one root differ by seed, not pitch.
    expect(audio.registered.get("harp.60.2")?.getChannelData(0)).toEqual(
      harp.render({ seed: 5, frequency: 261.6255653005986 }, 8000).samples,
    );
  });

  it("rejects roots on a sound that is not a pitched instrument", () => {
    expect(
      () =>
        new SynthPlugin({
          instruments: { hat },
          sounds: { hat: { sound: hat.sound(), roots: [60] } },
        }),
    ).toThrow('instrument "hat" is unpitched');
    expect(
      () =>
        new SynthPlugin({
          sounds: {
            lead: {
              sound: { frequency: 440 } as unknown as SynthInstrument,
              roots: [60],
            },
          },
        }),
    ).toThrow("roots need an instrument sound");
    expect(
      () =>
        new SynthPlugin({
          instruments: { harp },
          sounds: { harp: { sound: harp.sound(), roots: [60, 60] } },
        }),
    ).toThrow("root 60 is listed twice");
  });
});

describe("SynthPlugin impulses", () => {
  it("renders an impulse entry at the audio context's sample rate, in stereo", async () => {
    const audioContext = new EngineContext();
    audioContext.register(ErrorBoundaryKey, boundary);
    audioContext.register(AudioManagerKey, audioManagerAt(48000));
    const plugin = new SynthPlugin({
      sounds: {
        hall: { impulse: { seconds: 0.5 }, seed: 9 },
        click: synthPresets.uiClick(),
      },
      sampleRate: 22050,
    });
    await plugin.install(audioContext);
    const hall = audio.registered.get("hall")!;
    expect(hall.sampleRate).toBe(48000);
    expect(hall.numberOfChannels).toBe(2);
    const expected = renderReverbImpulse({ seconds: 0.5 }, 48000, 9);
    expect(hall.getChannelData(0)).toEqual(expected.channels[0]);
    expect(hall.getChannelData(1)).toEqual(expected.channels[1]);
    expect(audio.registered.get("click")!.sampleRate).toBe(22050);
    expect(plugin.aliases).toEqual(["hall", "click"]);
  });

  it("registers impulses at once in a background install", async () => {
    const audioContext = new EngineContext();
    audioContext.register(ErrorBoundaryKey, boundary);
    audioContext.register(AudioManagerKey, audioManagerAt(44100));
    const plugin = new SynthPlugin({
      startup: "background",
      sounds: { room: { impulse: {} }, click: synthPresets.uiClick() },
    });
    await plugin.install(audioContext);
    expect(plugin.aliases).toEqual(["room"]);
    await plugin.whenReady();
    expect(plugin.aliases).toEqual(["room", "click"]);
  });

  it("rejects a bad impulse seed at construction and a spec past the context's rate at install, before registering", async () => {
    expect(
      () => new SynthPlugin({ sounds: { room: { impulse: {}, seed: -1 } } }),
    ).toThrow('SynthPlugin: sounds["room"]: seed must be uint32, got -1.');
    const audioContext = new EngineContext();
    audioContext.register(ErrorBoundaryKey, boundary);
    audioContext.register(AudioManagerKey, audioManagerAt(44100));
    const plugin = new SynthPlugin({
      sounds: {
        room: { impulse: { lowpass: 30000 } },
        click: synthPresets.uiClick(),
      },
    });
    await expect(plugin.install(audioContext)).rejects.toThrow(
      "renderReverbImpulse: lowpass must be greater than 0 and below half the sample rate (22050), got 30000.",
    );
    expect(audio.registerSound).not.toHaveBeenCalled();
  });
});

describe("SynthPlugin review round: validation at construction", () => {
  it("rejects a keymap root outside the instrument's range at the entry's sample rate", () => {
    expect(
      () =>
        new SynthPlugin({
          instruments: { harp },
          sounds: { harp: { sound: harp.sound(), roots: [60, 100] } },
          sampleRate: 8000,
        }),
    ).toThrow(
      'SynthPlugin: sounds["harp"] (alias "harp.100"): root 100 (2637.02 Hz) is outside 20..2000 Hz for instrument "harp" at 8000 Hz.',
    );
    expect(
      () =>
        new SynthPlugin({
          instruments: { harp },
          sounds: { pluck: harp.sound({ frequency: 3000 }) },
          sampleRate: 8000,
        }),
    ).toThrow(
      'SynthPlugin: sounds["pluck"] (alias "pluck"): frequency 3000.00 Hz is outside 20..2000 Hz for instrument "harp" at 8000 Hz.',
    );
  });

  it("rejects a bad recipe seed and a bad patch number before install", () => {
    expect(
      () =>
        new SynthPlugin({
          recipes: { blip },
          sounds: { tick: blip.sound({ seed: -1 }) },
        }),
    ).toThrow(
      'SynthPlugin: sounds["tick"] (alias "tick"): parseSynthSound.seed',
    );
    expect(
      () => new SynthPlugin({ sounds: { zap: { frequency: Number.NaN } } }),
    ).toThrow(
      'SynthPlugin: sounds["zap"] (alias "zap"): parseSynthSound.frequency',
    );
  });

  it("rejects an instrument or recipe missing from the config's sets", () => {
    expect(() => new SynthPlugin({ sounds: { lead: flute.sound() } })).toThrow(
      '"flute" is not registered',
    );
    expect(() => new SynthPlugin({ sounds: { tick: blip.sound() } })).toThrow(
      '"blip" is not registered',
    );
  });

  it("rejects impulse spec fields that don't depend on the sample rate", () => {
    expect(
      () => new SynthPlugin({ sounds: { room: { impulse: { seconds: 20 } } } }),
    ).toThrow(
      'SynthPlugin: sounds["room"].impulse: renderReverbImpulse: seconds must be 0.05..10, got 20.',
    );
    expect(
      () =>
        new SynthPlugin({
          sounds: { room: { impulse: { early: { count: -1 } } } },
        }),
    ).toThrow("early.count must be an integer from 0 to 64, got -1");
  });

  it.each([
    [
      { sound: { instrument: "harp" }, roots: [60], steps: 2 },
      "steps, families and detune don't apply to a keymap",
    ],
    [
      { sound: { instrument: "harp" }, roots: [60], detune: 0.1 },
      "steps, families and detune don't apply to a keymap",
    ],
    [
      { sound: { recipe: "blip", step: 1 }, steps: 2 },
      "steps would replace the step 1 its sound already sets",
    ],
    [
      { sound: { recipe: "blip", family: "wood" }, families: ["stone"] },
      'families would replace the family "wood" its sound already sets',
    ],
    [
      { sound: { recipe: "blip" }, families: ["a.b"] },
      'families must not contain ".", the alias separator, got "a.b"',
    ],
  ])("rejects options that don't apply: %o", (entry, message) => {
    expect(
      () =>
        new SynthPlugin({
          instruments: { harp },
          recipes: { blip },
          sounds: { x: entry as SynthSoundEntry<"harp", "blip"> },
        }),
    ).toThrow(message);
  });
});

describe("SynthPlugin review round: failed installs", () => {
  it("rejects a whenReady made before start when install throws", async () => {
    const audioContext = new EngineContext();
    audioContext.register(ErrorBoundaryKey, boundary);
    audioContext.register(AudioManagerKey, audioManagerAt(22050));
    const plugin = new SynthPlugin({
      sounds: { room: { impulse: { lowpass: 15000 } } },
    });
    const ready = plugin.whenReady();
    await expect(plugin.install(audioContext)).rejects.toThrow(
      "lowpass must be greater than 0 and below half the sample rate (11025)",
    );
    await expect(ready).rejects.toThrow("lowpass");
  });

  it("fails for good: a second install rejects and the failure stays", async () => {
    audio.registerSound.mockImplementationOnce(() => {
      throw new Error("alias already used by a loaded sound");
    });
    const plugin = new SynthPlugin({ sounds: { a: synthPresets.uiClick() } });
    await expect(plugin.install(context)).rejects.toThrow("loaded sound");
    await expect(plugin.install(context)).rejects.toThrow(/installs once/);
    expect(plugin.getDiagnostics()).toMatchObject({
      state: "failed",
      failure: "alias already used by a loaded sound",
    });
    expect(plugin.aliases).toEqual([]);
  });
});

describe("SynthPlugin lifecycle (review round 2)", () => {
  it("registers nothing when a recipe destroys the plugin during a background render", async () => {
    const ref: { plugin?: SynthPlugin } = {};
    const killer = defineRecipe("killer", () => {
      ref.plugin!.onDestroy();
      return new Float32Array([0.1]);
    });
    const plugin = (ref.plugin = new SynthPlugin({
      startup: "background",
      recipes: { killer },
      sounds: { a: killer.sound() },
    }));
    await plugin.install(context);
    await new Promise((resolve) => setTimeout(resolve, 5));
    expect(audio.registerSound).not.toHaveBeenCalled();
    expect(plugin.aliases).toEqual([]);
    expect(plugin.getDiagnostics()).toMatchObject({
      state: "disposed",
      failure: null,
    });
  });

  it("stops an awaited render when a recipe destroys the plugin", async () => {
    const ref: { plugin?: SynthPlugin } = {};
    let counted = 0;
    const killer = defineRecipe("killer", () => {
      ref.plugin!.onDestroy();
      return new Float32Array([0.1]);
    });
    const counter = defineRecipe("counter", () => {
      counted++;
      return new Float32Array([0.1]);
    });
    const plugin = (ref.plugin = new SynthPlugin({
      recipes: { killer, counter },
      sounds: { a: killer.sound(), b: counter.sound() },
    }));
    await expect(plugin.install(context)).rejects.toThrow("disposed");
    expect(counted).toBe(0);
    expect(audio.registerSound).not.toHaveBeenCalled();
    expect(plugin.getDiagnostics().state).toBe("disposed");
  });

  it("reports no failure after a destroy in either mode", async () => {
    const awaited = new SynthPlugin({ sounds: { a: synthPresets.uiClick() } });
    await awaited.install(context);
    awaited.onDestroy();
    awaited.onDestroy();
    expect(awaited.getDiagnostics()).toMatchObject({
      state: "disposed",
      failure: null,
    });
    const background = new SynthPlugin({
      startup: "background",
      sounds: { a: synthPresets.uiClick(), b: synthPresets.uiBlip() },
    });
    await background.install(context);
    background.onDestroy();
    await new Promise((resolve) => setTimeout(resolve, 5));
    expect(background.getDiagnostics()).toMatchObject({
      state: "disposed",
      failure: null,
    });
  });

  it("refuses to install a destroyed plugin with the state in the message", async () => {
    const plugin = new SynthPlugin({ sounds: {} });
    plugin.onDestroy();
    await expect(plugin.install(context)).rejects.toThrow(
      "SynthPlugin.install: the plugin is disposed; a plugin installs once.",
    );
  });
});

describe("SynthPlugin variant seeds (review round 2)", () => {
  it("wraps variant seeds past uint32 for patches and jingles", () => {
    expect(
      () =>
        new SynthPlugin({
          sounds: {
            n: { sound: { wave: "noise", seed: 0xffffffff }, variants: 2 },
            j: {
              sound: { notes: [440], voice: { seed: 0xffffffff } },
              variants: 2,
            },
          },
        }),
    ).not.toThrow();
  });

  it.each([
    [
      "an instrument",
      { sound: { instrument: "harp", seed: 1.5 }, variants: 2 },
    ],
    ["a recipe", { sound: { recipe: "blip", seed: 2 ** 32 }, variants: 2 }],
    [
      "a keymap",
      {
        sound: { instrument: "harp", seed: Number.NaN },
        roots: [60],
        variants: 2,
      },
    ],
  ])("rejects an invalid base seed on %s with variants", (_kind, entry) => {
    expect(
      () =>
        new SynthPlugin({
          instruments: { harp },
          recipes: { blip },
          sounds: { x: entry as SynthSoundEntry<"harp", "blip"> },
        }),
    ).toThrow(/seed must be uint32/);
  });
});

it("accepts every preset in the config's construction checks", () => {
  const sounds = Object.fromEntries(
    Object.entries(synthPresets).map(([name, preset]) => [
      name,
      (preset as () => SynthSoundEntry)(),
    ]),
  );
  expect(() => new SynthPlugin({ sounds })).not.toThrow();
});
