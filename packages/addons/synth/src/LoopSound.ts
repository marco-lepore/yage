import { Component, ErrorBoundaryKey } from "@yagejs/core";
import { AudioManagerKey } from "@yagejs/audio";
import { SynthLoop, type SynthLoopDefinition } from "./SynthLoop.js";

/** Options for `LoopSound`. */
export interface LoopSoundOptions {
  /** The starting value, 0–1. Default 0. */
  value?: number;
}

/**
 * Owns one loop for its entity. The loop starts when the component is
 * enabled and fades out when it is disabled or destroyed; the value is kept,
 * so a loop started again resumes from it.
 */
export class LoopSound extends Component {
  private playing: SynthLoop | undefined;
  private current: number;

  constructor(
    private readonly definition: SynthLoopDefinition,
    options: LoopSoundOptions = {},
  ) {
    super();
    const value = options.value ?? 0;
    assertValue("LoopSound", value);
    this.current = value;
  }

  /** The playing loop, or `undefined` while the component is disabled. */
  get loop(): SynthLoop | undefined {
    return this.playing;
  }

  /** The loop's value, 0–1. */
  get value(): number {
    return this.current;
  }

  /**
   * Move the loop to `value` (0–1), ramping over `duration` seconds (default:
   * the loop's `smoothing`). Kept while disabled.
   */
  set(value: number, duration?: number): void {
    assertValue("LoopSound.set", value);
    this.current = value;
    this.playing?.set(value, duration);
  }

  onEnable(): void {
    if (this.playing) return;
    const errorBoundary = this.context.tryResolve(ErrorBoundaryKey);
    this.playing = new SynthLoop(this.use(AudioManagerKey), this.definition, {
      value: this.current,
      ...(errorBoundary ? { errorBoundary } : {}),
    });
  }

  onDisable(): void {
    this.playing?.stop();
    this.playing = undefined;
  }

  onDestroy(): void {
    this.playing?.stop();
    this.playing = undefined;
  }
}

function assertValue(where: string, value: number): void {
  if (!Number.isFinite(value) || value < 0 || value > 1)
    throw new Error(
      `${where}: value must be a finite number from 0 to 1, got ${value}.`,
    );
}
