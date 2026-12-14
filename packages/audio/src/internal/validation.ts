export function assertVolume(context: string, volume: number): void {
  if (!Number.isFinite(volume) || volume < 0 || volume > 1) {
    throw new Error(
      `${context}: volume must be a finite number from 0 to 1, got ${volume}.`,
    );
  }
}

export function assertFadeDuration(context: string, duration: number): void {
  if (!Number.isFinite(duration) || duration <= 0) {
    throw new Error(
      `${context}: duration must be a finite number > 0 in seconds, got ${duration}.`,
    );
  }
}

export function assertTime(context: string, value: number): void {
  if (!Number.isFinite(value) || value < 0)
    throw new Error(`${context}: must be finite and >= 0, got ${value}.`);
}
export function assertPositive(context: string, value: number): void {
  if (!Number.isFinite(value) || value <= 0)
    throw new Error(`${context}: must be finite and > 0, got ${value}.`);
}
export function assertSpeed(context: string, value: number): void {
  const nativeValue = Math.fround(value);
  if (!Number.isFinite(nativeValue) || nativeValue <= 0)
    throw new Error(
      `${context}: speed must be positive and finite at Web Audio precision, got ${value}.`,
    );
}
export function assertPan(context: string, value: number): void {
  if (!Number.isFinite(value) || value < -1 || value > 1)
    throw new Error(
      `${context}: pan must be finite and from -1 to 1, got ${value}.`,
    );
}
/** Throw unless `value` is finite and from `min` to `max`, naming `name`. */
export function assertRange(
  context: string,
  name: string,
  value: number,
  min: number,
  max: number,
): void {
  if (!Number.isFinite(value) || value < min || value > max)
    throw new Error(
      `${context}: ${name} must be a finite number from ${min} to ${max}, got ${value}.`,
    );
}
/** Largest authored gain of a sound, a channel or the master output: 16, which is +24 dB. */
export const MAX_GAIN = 16;
export function assertGain(context: string, value: number): void {
  assertRange(context, "gain", value, 0, MAX_GAIN);
}
