import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createRandomService } from "@yagejs/core";
import { renderAudio } from "./offline.js";
import { clearRegisteredSounds, registerSound } from "./assets.js";
import { FakeAudioContext, fakeBuffer } from "./test-helpers.js";
import type { SoundHandle } from "./SoundHandle.js";

/**
 * An offline context that runs its suspensions in time order. Like a browser,
 * it pauses only on 128-frame block boundaries, rounding a time up.
 */
class FakeOfflineContext extends FakeAudioContext {
  static last: FakeOfflineContext | undefined;
  private readonly suspensions: Array<{ time: number; resolve: () => void }> =
    [];
  private resumeNext: (() => void) | undefined;
  constructor(
    readonly channels: number,
    readonly length: number,
    rate: number,
  ) {
    super();
    this.sampleRate = rate;
    FakeOfflineContext.last = this;
  }
  override suspend(time = 0): Promise<void> {
    return new Promise((resolve) => this.suspensions.push({ time, resolve }));
  }
  override resume(): Promise<void> {
    this.resumeNext?.();
    return Promise.resolve();
  }
  async startRendering(): Promise<AudioBuffer> {
    for (const suspension of [...this.suspensions].sort(
      (a, b) => a.time - b.time,
    )) {
      this.currentTime =
        (Math.ceil((suspension.time * this.sampleRate) / 128) * 128) /
        this.sampleRate;
      const resumed = new Promise<void>((resolve) => {
        this.resumeNext = resolve;
      });
      suspension.resolve();
      await resumed;
    }
    this.currentTime = this.length / this.sampleRate;
    return { length: this.length } as AudioBuffer;
  }
}

beforeEach(() => {
  clearRegisteredSounds();
  registerSound("a", fakeBuffer());
  registerSound("b", fakeBuffer());
  vi.stubGlobal("OfflineAudioContext", FakeOfflineContext);
});
afterEach(() => {
  vi.unstubAllGlobals();
});

describe("renderAudio", () => {
  it("renders a sound's gain above 1", async () => {
    let handle: SoundHandle | undefined;
    const levels: number[] = [];
    let reached = false;
    await renderAudio({ duration: 1 }, (audio) => {
      handle = audio.play("a", { gain: 4, volume: 0.5 });
      expect(() => audio.play("a", { gain: 17 })).toThrow(
        "AudioManager.play.gain: gain must be a finite number from 0 to 16, got 17.",
      );
      // The source reaches the output through a node at 4 and one at 0.5.
      const context = FakeOfflineContext.last!;
      expect(context.sources).toHaveLength(1);
      for (
        let node = context.sources[0]!.connections[0];
        node;
        node = node.connections[0]
      ) {
        levels.push(node.gain.value);
        reached ||= node === context.destination;
      }
    });
    expect(handle!.gain).toBe(4);
    expect(reached).toBe(true);
    expect(levels).toContain(4);
    expect(levels.reduce((a, b) => a * b, 1)).toBeCloseTo(2);
  });
  it("picks with the given random service", async () => {
    const picks = async (seed: number): Promise<string[]> => {
      const aliases: string[] = [];
      await renderAudio(
        { duration: 1, random: createRandomService(seed) },
        (audio) => {
          for (let i = 0; i < 8; i++)
            aliases.push(audio.playRandom(["a", "b"]).alias);
        },
      );
      return aliases;
    };
    expect(await picks(3)).toEqual(await picks(3));
  });
  it("runs each checkpoint at its audio time, where stop() acts", async () => {
    let voice: SoundHandle | undefined;
    const seen: Array<[number, number, boolean]> = [];
    await renderAudio(
      {
        duration: 2,
        checkpoints: [0.5, 1.25],
        onCheckpoint: (audio, time) => {
          seen.push([time, audio.currentTime, voice!.playing]);
          if (time === 0.5) voice!.stop();
        },
      },
      (audio) => {
        voice = audio.play("a", { loop: true });
      },
    );
    const boundary = (time: number): number =>
      (Math.ceil((time * 44100) / 128) * 128) / 44100;
    expect(seen).toEqual([
      [0.5, boundary(0.5), true],
      [1.25, boundary(1.25), false],
    ]);
    expect(boundary(0.2)).toBeCloseTo(0.20027, 5);
  });
  it("rejects with the plan's error, and renders nothing after it", async () => {
    FakeOfflineContext.last = undefined;
    let rendered = false;
    const render = vi
      .spyOn(FakeOfflineContext.prototype, "startRendering")
      .mockImplementation(() => {
        rendered = true;
        return Promise.resolve({} as AudioBuffer);
      });
    await expect(
      renderAudio({ duration: 1 }, () => {
        throw new Error("plan failed");
      }),
    ).rejects.toThrow("plan failed");
    expect(rendered).toBe(false);
    render.mockRestore();
  });
  it("rejects the render when a checkpoint throws", async () => {
    await expect(
      renderAudio(
        {
          duration: 1,
          checkpoints: [0.5],
          onCheckpoint: () => {
            throw new Error("checkpoint failed");
          },
        },
        () => {},
      ),
    ).rejects.toThrow("checkpoint failed");
  });
  it("rejects invalid checkpoints before creating a context", async () => {
    FakeOfflineContext.last = undefined;
    const onCheckpoint = (): void => {};
    for (const [checkpoints, message] of [
      [[1], "checkpoint 1 rounds up to sample 44160"],
      [[-0.1], "got -0.1"],
      [[NaN], "got NaN"],
      [[0.5, 0.2], "got 0.2 after 0.5"],
      [[0.5, 0.501], "got 0.501 after 0.5"],
      [[127 / 44100, 128 / 44100], `got ${128 / 44100} after ${127 / 44100}`],
      [[0.9995], "0.9995 rounds up to sample 44160, at or past the end"],
    ] as const)
      await expect(
        renderAudio({ duration: 1, checkpoints, onCheckpoint }, () => {}),
      ).rejects.toThrow(message);
    await expect(
      renderAudio({ duration: 1, checkpoints: [0.5] }, () => {}),
    ).rejects.toThrow("renderAudio: checkpoints require onCheckpoint.");
    expect(FakeOfflineContext.last).toBeUndefined();
  });
});
