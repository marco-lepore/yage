/**
 * Convert decibels to a linear gain: `10 ** (db / 20)`. `-Infinity` returns 0.
 * Throws for `NaN` and `Infinity`.
 */
export function dbToGain(db: number): number {
  if (Number.isNaN(db) || db === Infinity)
    throw new Error(`dbToGain: db must be a number below Infinity, got ${db}.`);
  return 10 ** (db / 20);
}
/**
 * Convert a linear gain to decibels: `20 * log10(gain)`. A gain of 0 returns
 * `-Infinity`. Throws for a negative or non-finite gain.
 */
export function gainToDb(gain: number): number {
  if (!Number.isFinite(gain) || gain < 0)
    throw new Error(
      `gainToDb: gain must be a finite number >= 0, got ${gain}.`,
    );
  return 20 * Math.log10(gain);
}
