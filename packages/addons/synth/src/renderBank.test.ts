import { kick } from "./instruments/kick.js";
import { pad } from "./instruments/pad.js";
import type { SynthInstrumentBank } from "./core/instruments.js";
// Typed as a plain bank: the tests render sounds typed as any SynthSound.
const instruments: SynthInstrumentBank = { kick, pad };
import { afterEach, expect, it, vi } from "vitest";
import { ErrorBoundary, Logger, LogLevel } from "@yagejs/core";
import { RenderBank } from "./renderBank.js";
import { renderSynthSample } from "./core/sample.js";
import type { SynthWorkerRequest } from "./worker.js";
import type { SynthSound } from "./core/types.js";
import { defineRecipe } from "./core/recipes.js";
import { blip } from "./test-helpers.js";
class TestWorker extends EventTarget {
  requests: SynthWorkerRequest[] = [];
  terminate = vi.fn();
  postMessage(message: SynthWorkerRequest): void {
    this.requests.push(message);
  }
  asWorker(): Worker {
    return this as unknown as Worker;
  }
  answer(id: number): void {
    const request = this.requests[id]!;
    this.dispatchEvent(
      new MessageEvent("message", {
        data: {
          id,
          sample: renderSynthSample(
            request.sound,
            request.sampleRate,
            instruments,
          ),
        },
      }),
    );
  }
}
const sounds: SynthSound[] = [
  { instrument: "kick", seed: 42 },
  { instrument: "pad", seed: 9 },
];
const jobs = (list: readonly SynthSound[], sampleRate: number) =>
  list.map((sound) => ({ sound, sampleRate }));
afterEach(() => vi.useRealTimers());
it("returns worker samples in authored order with the same seeded samples and sustain region", async () => {
  const worker = new TestWorker();
  const bank = new RenderBank(worker.asWorker(), 500, instruments);
  const pending = bank.render(jobs(sounds, 8000));
  worker.answer(1);
  worker.answer(0);
  expect(await pending).toEqual(
    sounds.map((s) => renderSynthSample(s, 8000, instruments)),
  );
  expect(bank.progress).toMatchObject({
    mode: "worker",
    completed: 2,
    fallbackReason: null,
  });
  expect(worker.terminate).toHaveBeenCalledOnce();
});
it("falls back after a stalled worker and exposes the reason", async () => {
  vi.useFakeTimers();
  const worker = new TestWorker();
  const bank = new RenderBank(worker.asWorker(), 500, instruments);
  const pending = bank.render(jobs(sounds, 8000));
  worker.answer(0);
  await vi.advanceTimersByTimeAsync(500);
  expect(await pending).toEqual(
    sounds.map((s) => renderSynthSample(s, 8000, instruments)),
  );
  expect(bank.progress).toMatchObject({
    mode: "main",
    completed: 2,
    fallbackReason: "Worker render timed out.",
  });
});
it("reports transport failure before falling back", async () => {
  const worker = new TestWorker();
  const bank = new RenderBank(worker.asWorker(), 500, instruments);
  const pending = bank.render(jobs(sounds, 8000));
  worker.dispatchEvent(new Event("messageerror"));
  expect(await pending).toHaveLength(2);
  expect(bank.progress.fallbackReason).toBe("Worker messageerror");
});
it("rejects authored render errors instead of concealing them with fallback", async () => {
  const worker = new TestWorker();
  const bank = new RenderBank(worker.asWorker(), 500, instruments);
  const pending = bank.render(jobs(sounds, 8000));
  const assertion = expect(pending).rejects.toThrow("bad patch");
  worker.dispatchEvent(
    new MessageEvent("message", { data: { id: 0, error: "bad patch" } }),
  );
  await assertion;
  expect(bank.progress.fallbackReason).toBeNull();
});
it("records a game instrument that throws in the worker on the error boundary", async () => {
  const boundary = new ErrorBoundary(new Logger({ level: LogLevel.None }));
  const worker = new TestWorker();
  const bank = new RenderBank(worker.asWorker(), 500, instruments);
  const pending = bank.render(jobs(sounds, 8000), { boundary });
  const assertion = expect(pending).rejects.toThrow("render 1: broken pad");
  worker.dispatchEvent(
    new MessageEvent("message", { data: { id: 1, error: "broken pad" } }),
  );
  await assertion;
  expect(boundary.getCallbackErrors()).toEqual([
    {
      kind: "Synth instrument renderer",
      event: "pad",
      error: "SynthPlugin: render 1: broken pad",
    },
  ]);
});
it("cancels pending rendering on disposal", async () => {
  const worker = new TestWorker();
  const bank = new RenderBank(worker.asWorker(), 500, instruments);
  const pending = bank.render(jobs(sounds, 8000));
  const assertion = expect(pending).rejects.toThrow("disposed");
  bank.dispose();
  await assertion;
});
it("publishes nothing when a renderer disposes the bank", async () => {
  const ref: { bank?: RenderBank } = {};
  const killer = defineRecipe("killer", () => {
    ref.bank!.dispose();
    return new Float32Array([0.1]);
  });
  const bank = (ref.bank = new RenderBank(undefined, 500, {}, { killer }));
  const published: number[] = [];
  await expect(
    bank.render(jobs([killer.sound()], 8000), {
      onSample: (index) => published.push(index),
    }),
  ).rejects.toThrow("disposed during rendering");
  expect(published).toEqual([]);
});
it("rejects a missing fallback instrument before sending worker messages", async () => {
  const worker = new TestWorker();
  const bank = new RenderBank(worker.asWorker(), 500, { kick });
  await expect(bank.render(jobs(sounds, 8000))).rejects.toThrow(
    '"pad" is not registered',
  );
  expect(worker.requests).toHaveLength(0);
  bank.dispose();
});
it("keeps what the worker finished and renders only the rest after a fallback", async () => {
  vi.useFakeTimers();
  const worker = new TestWorker();
  const bank = new RenderBank(worker.asWorker(), 500, instruments);
  const finished: number[] = [];
  const pending = bank.render(jobs(sounds, 8000), {
    onSample: (index) => finished.push(index),
  });
  worker.answer(0);
  await vi.advanceTimersByTimeAsync(500);
  await pending;
  expect(finished).toEqual([0, 1]);
});
it("renders each job at its own sample rate", async () => {
  const bank = new RenderBank(undefined, 500, instruments);
  const samples = await bank.render([
    { sound: sounds[0]!, sampleRate: 8000 },
    { sound: sounds[1]!, sampleRate: 16000 },
  ]);
  expect(samples.map((sample) => sample.sampleRate)).toEqual([8000, 16000]);
});
it("yields before each main-thread render in the background", async () => {
  const bank = new RenderBank(undefined, 500, {}, { blip });
  const finished: number[] = [];
  const pending = bank.render(
    jobs([blip.sound({ seed: 1 }), blip.sound({ seed: 2 })], 8000),
    { background: true, onSample: (index) => finished.push(index) },
  );
  await Promise.resolve();
  expect(finished).toEqual([]);
  expect(bank.progress.completed).toBe(0);
  await pending;
  expect(finished).toEqual([0, 1]);
});
it("stops background rendering when disposed between renders", async () => {
  const bank = new RenderBank(undefined, 500, {}, { blip });
  const pending = bank.render(jobs([blip.sound(), blip.sound()], 8000), {
    background: true,
  });
  bank.dispose();
  await expect(pending).rejects.toThrow("disposed during rendering");
});
it("records a recipe that throws, on the main thread or in the worker", async () => {
  const boundary = new ErrorBoundary(new Logger({ level: LogLevel.None }));
  const broken = defineRecipe("broken", () => {
    throw new Error("no samples today");
  });
  const main = new RenderBank(undefined, 500, {}, { broken });
  await expect(
    main.render(jobs([broken.sound()], 8000), { boundary }),
  ).rejects.toThrow("no samples today");
  const worker = new TestWorker();
  const inWorker = new RenderBank(worker.asWorker(), 500, {}, { broken });
  const pending = inWorker.render(jobs([broken.sound()], 8000), { boundary });
  const assertion = expect(pending).rejects.toThrow("render 0: no samples");
  worker.dispatchEvent(
    new MessageEvent("message", { data: { id: 0, error: "no samples" } }),
  );
  await assertion;
  expect(boundary.getCallbackErrors()).toEqual([
    {
      kind: "Synth recipe renderer",
      event: "broken",
      error: "no samples today",
    },
    {
      kind: "Synth recipe renderer",
      event: "broken",
      error: "SynthPlugin: render 0: no samples",
    },
  ]);
});
it("rejects a missing recipe before sending worker messages", async () => {
  const worker = new TestWorker();
  const bank = new RenderBank(worker.asWorker(), 500, instruments);
  await expect(bank.render(jobs([blip.sound()], 8000))).rejects.toThrow(
    'recipe "blip" is not registered',
  );
  expect(worker.requests).toHaveLength(0);
  bank.dispose();
});
