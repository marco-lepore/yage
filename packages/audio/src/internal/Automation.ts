import type { AudioAutomationOptions } from "../types.js";
import { assertTime } from "./validation.js";

export function automationTiming(
  context: string,
  now: number,
  options: AudioAutomationOptions = {},
): { at: number; duration: number; curve: "linear" | "exponential" } {
  const at = options.at ?? now;
  const duration = options.duration ?? 0;
  assertTime(`${context}.at`, at);
  assertTime(`${context}.duration`, duration);
  assertTime(`${context}.end`, at + duration);
  return { at: Math.max(at, now), duration, curve: options.curve ?? "linear" };
}

/**
 * Throw before any change when an exponential ramp would start or end at a
 * value that is not positive, which Web Audio rejects.
 */
export function assertExponentialRamp(
  context: string,
  timing: { curve: "linear" | "exponential" },
  from: number,
  to: number,
): void {
  if (timing.curve === "exponential" && !(from > 0 && to > 0))
    throw new Error(
      `${context}: an exponential ramp needs positive start and target values, got ${from} to ${to}.`,
    );
}
