import type { CallbackErrorInfo, ErrorBoundary } from "@yagejs/core";
/* Worker readiness and background yields use wall time because no scene clock runs during plugin installation. */
/* eslint-disable no-restricted-globals */
import { resolveSynthInstrument } from "./core/instruments.js";
import type { SynthInstrumentBank } from "./core/instruments.js";
import type { SynthSample } from "./core/instruments.js";
import { resolveSynthRecipe, type SynthRecipeBank } from "./core/recipes.js";
import type { SynthSound } from "./core/types.js";
import { renderSynthSample } from "./core/sample.js";
import { isSynthInstrument, isSynthRecipe } from "./core/render.js";
import type { SynthWorkerResponse } from "./worker.js";

export interface SynthRenderDiagnostics {
  state: "idle" | "rendering" | "ready" | "failed" | "disposed";
  mode: "main" | "worker";
  completed: number;
  total: number;
  fallbackReason: string | null;
  failure: string | null;
}

/** @internal What `RenderBank` tracks: progress, not the lifecycle. */
export type RenderProgress = Omit<SynthRenderDiagnostics, "state" | "failure">;

/** @internal One sample to render. */
export interface RenderJob {
  readonly sound: SynthSound;
  readonly sampleRate: number;
}

/** @internal How `RenderBank.render` runs. */
export interface RenderOptions {
  readonly boundary?: ErrorBoundary | undefined;
  /** Called with each sample as it finishes. A throw stops rendering. */
  readonly onSample?: (index: number, sample: SynthSample) => void;
  /** Yield to the event loop before each main-thread render. */
  readonly background?: boolean;
}

/** How a game renderer appears in the error boundary's records, or undefined for built-in sounds. */
function gameCode(sound: SynthSound): CallbackErrorInfo | undefined {
  if (isSynthInstrument(sound))
    return { kind: "Synth instrument renderer", event: sound.instrument };
  if (isSynthRecipe(sound))
    return { kind: "Synth recipe renderer", event: sound.recipe };
  return undefined;
}

function nextTask(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

/** @internal Worker ownership and readiness for one plugin install. */
export class RenderBank {
  /** Rendering progress; the plugin owns the lifecycle state. */
  readonly progress: RenderProgress = {
    mode: "main",
    completed: 0,
    total: 0,
    fallbackReason: null,
  };
  private cancel: (() => void) | undefined;
  private disposed = false;
  constructor(
    private readonly worker: Worker | undefined,
    private readonly timeout: number,
    private readonly instruments: SynthInstrumentBank = {},
    private readonly recipes: SynthRecipeBank = {},
  ) {}

  /** Throw for a descriptor naming an instrument or recipe that isn't supplied. */
  check(sounds: readonly SynthSound[]): void {
    for (const sound of sounds)
      if (isSynthInstrument(sound))
        resolveSynthInstrument(sound, this.instruments);
      else if (isSynthRecipe(sound)) resolveSynthRecipe(sound, this.recipes);
  }

  /**
   * Render every job, in order, and return the samples in job order. A
   * worker renders them when there is one; anything it doesn't finish
   * renders on the main thread.
   */
  async render(
    jobs: readonly RenderJob[],
    options: RenderOptions = {},
  ): Promise<SynthSample[]> {
    this.check(jobs.map((job) => job.sound));
    this.progress.total = jobs.length;
    const done = new Map<number, SynthSample>();
    if (this.worker && jobs.length) {
      this.progress.mode = "worker";
      await this.inWorker(jobs, options, done);
    }
    if (done.size < jobs.length) this.progress.mode = "main";
    for (const [index, job] of jobs.entries()) {
      if (done.has(index)) continue;
      if (options.background) {
        await nextTask();
        this.live();
      }
      let sample: SynthSample | undefined;
      const render = (): void => {
        sample = renderSynthSample(
          job.sound,
          job.sampleRate,
          this.instruments,
          this.recipes,
        );
      };
      const info = gameCode(job.sound);
      if (options.boundary && info) options.boundary.wrapCallback(render, info);
      else render();
      // A renderer may have destroyed the plugin before returning.
      this.live();
      done.set(index, sample!);
      this.progress.completed = done.size;
      options.onSample?.(index, sample!);
    }
    return jobs.map((_, index) => done.get(index)!);
  }

  /**
   * Send every job to the worker and collect what it returns into `done`.
   * Resolves when all are back, or early, leaving the rest to the main
   * thread, when the worker fails or stalls.
   */
  private inWorker(
    jobs: readonly RenderJob[],
    options: RenderOptions,
    done: Map<number, SynthSample>,
  ): Promise<void> {
    const worker = this.worker!;
    return new Promise((resolve, reject) => {
      let timer: ReturnType<typeof setTimeout>;
      const cleanup = (): void => {
        clearTimeout(timer);
        worker.removeEventListener("message", message);
        worker.removeEventListener("error", failure);
        worker.removeEventListener("messageerror", failure);
        worker.terminate();
        this.cancel = undefined;
      };
      const fallback = (reason: string): void => {
        cleanup();
        this.progress.fallbackReason = reason;
        resolve();
      };
      const failure = (event: Event): void =>
        fallback(
          "message" in event ? String(event.message) : `Worker ${event.type}`,
        );
      const message = (event: MessageEvent<SynthWorkerResponse>): void => {
        const data = event.data;
        if (
          !Number.isInteger(data.id) ||
          data.id < 0 ||
          data.id >= jobs.length ||
          done.has(data.id)
        ) {
          fallback("Worker sent an invalid or duplicate result id.");
          return;
        }
        if ("error" in data) {
          cleanup();
          const info = gameCode(jobs[data.id]!.sound);
          // The renderer threw inside the worker. Raise its error here as the
          // main-thread path does, so the boundary records the game code.
          const raise = (): never => {
            throw new Error(`SynthPlugin: render ${data.id}: ${data.error}`);
          };
          try {
            if (options.boundary && info)
              options.boundary.wrapCallback(raise, info);
            else raise();
          } catch (error) {
            reject(error);
          }
          return;
        }
        done.set(data.id, data.sample);
        this.progress.completed = done.size;
        try {
          options.onSample?.(data.id, data.sample);
        } catch (error) {
          cleanup();
          reject(error);
          return;
        }
        clearTimeout(timer);
        if (done.size === jobs.length) {
          cleanup();
          resolve();
        } else
          timer = setTimeout(
            () => fallback("Worker render timed out."),
            this.timeout,
          );
      };
      timer = setTimeout(
        () => fallback("Worker render timed out."),
        this.timeout,
      );
      this.cancel = () => {
        cleanup();
        reject(new Error("SynthPlugin: disposed during rendering."));
      };
      worker.addEventListener("message", message);
      worker.addEventListener("error", failure);
      worker.addEventListener("messageerror", failure);
      try {
        jobs.forEach(({ sound, sampleRate }, id) =>
          worker.postMessage({ id, sound, sampleRate }),
        );
      } catch (error) {
        fallback(error instanceof Error ? error.message : String(error));
      }
    });
  }
  /** Throw if the bank was disposed while control was away. */
  private live(): void {
    if (this.disposed)
      throw new Error("SynthPlugin: disposed during rendering.");
  }

  /** Cancel rendering for good. Only the plugin's destroy calls it. */
  dispose(): void {
    this.disposed = true;
    this.cancel?.();
    this.worker?.terminate();
  }
}
