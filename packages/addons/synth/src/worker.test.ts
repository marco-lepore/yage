import { afterEach, expect, it, vi } from "vitest";
import { serveSynthWorker } from "./worker.js";
import { flute } from "./instruments/flute.js";
import {
  gong,
  hatOpen,
  punchKick,
  scratch,
  snare,
  supersaw,
  synthInstruments,
} from "./instruments.js";
import { blip, hat } from "./test-helpers.js";
import { renderSynthSample } from "./core/sample.js";

const post = vi.fn();
afterEach(() => vi.unstubAllGlobals());
function request(sound: unknown): void {
  vi.stubGlobal("postMessage", post);
  vi.stubGlobal("onmessage", null);
  post.mockClear();
  serveSynthWorker({ flute });
  const handler: (event: MessageEvent) => void = globalThis.onmessage!;
  handler(
    new MessageEvent("message", {
      data: { id: 7, sampleRate: 8000, sound },
    }),
  );
}
it("renders a supplied instrument in the worker and transfers its sample buffer", () => {
  const sound = flute.sound({ seed: 19 });
  request(sound);
  const sample = flute.render({ seed: 19 }, 8000);
  expect(post).toHaveBeenCalledWith({ id: 7, sample }, [
    expect.any(ArrayBuffer),
  ]);
});
it("reports an instrument missing from the worker's set", () => {
  request({ instrument: "banjo" });
  expect(post).toHaveBeenCalledWith({
    id: 7,
    error: 'renderSynthInstrument: instrument "banjo" is not registered.',
  });
});
it("renders a custom instrument the worker was given", () => {
  vi.stubGlobal("postMessage", post);
  vi.stubGlobal("onmessage", null);
  post.mockClear();
  serveSynthWorker({ hat });
  const handler: (event: MessageEvent) => void = globalThis.onmessage!;
  handler(
    new MessageEvent("message", {
      data: { id: 3, sampleRate: 8000, sound: hat.sound({ seed: 5 }) },
    }),
  );
  expect(post).toHaveBeenCalledWith(
    { id: 3, sample: hat.render({ seed: 5 }, 8000) },
    [expect.any(ArrayBuffer)],
  );
});
it("renders a recipe in the worker with the same samples as the main thread", () => {
  vi.stubGlobal("postMessage", post);
  vi.stubGlobal("onmessage", null);
  post.mockClear();
  serveSynthWorker({}, { blip });
  const handler: (event: MessageEvent) => void = globalThis.onmessage!;
  const sound = blip.sound({ seed: 77, step: 5, family: "soft" });
  handler(
    new MessageEvent("message", { data: { id: 2, sampleRate: 22050, sound } }),
  );
  const main = renderSynthSample(sound, 22050, {}, { blip });
  expect(post).toHaveBeenCalledWith({ id: 2, sample: main }, [
    expect.any(ArrayBuffer),
  ]);
  expect(main.samples.some((value) => value !== 0)).toBe(true);
});
it("reports a recipe missing from the worker's set", () => {
  request({ recipe: "blip" });
  expect(post).toHaveBeenCalledWith({
    id: 7,
    error: 'renderSynthRecipe: recipe "blip" is not registered.',
  });
});
it("renders the percussion and electronic instruments in the worker with the main thread's samples", () => {
  for (const definition of [
    snare,
    hatOpen,
    gong,
    punchKick,
    scratch,
    supersaw,
  ]) {
    vi.stubGlobal("postMessage", post);
    vi.stubGlobal("onmessage", null);
    post.mockClear();
    serveSynthWorker(synthInstruments);
    const handler: (event: MessageEvent) => void = globalThis.onmessage!;
    handler(
      new MessageEvent("message", {
        data: {
          id: 3,
          sampleRate: 16000,
          sound: definition.sound({ seed: 9 }),
        },
      }),
    );
    expect(post).toHaveBeenCalledWith(
      { id: 3, sample: definition.render({ seed: 9 }, 16000) },
      [expect.any(ArrayBuffer)],
    );
  }
});
