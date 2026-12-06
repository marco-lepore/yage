/**
 * Input checks for the theory helpers. Each message starts with the name of
 * the function and argument that was called, then states the constraint in
 * words: `generateMelody.high: must be ..., got 70.`
 */

export function fail(name: string, constraint: string, value: unknown): Error {
  return new Error(`${name}: must be ${constraint}, got ${String(value)}.`);
}

export function finiteNumber(name: string, value: number): void {
  if (!Number.isFinite(value)) throw fail(name, "a finite number", value);
}

export function wholeNumber(name: string, value: number): void {
  if (!Number.isInteger(value)) throw fail(name, "a whole number", value);
}

export function wholeNumbers(name: string, values: readonly number[]): void {
  for (let i = 0; i < values.length; i++)
    wholeNumber(`${name}[${i}]`, values[i]!);
}

export function notEmpty(name: string, values: readonly unknown[]): void {
  if (values.length === 0) throw new Error(`${name}: must not be empty.`);
}

export function range(name: string, low: number, high: number): void {
  finiteNumber(`${name}.low`, low);
  finiteNumber(`${name}.high`, high);
  if (high < low) throw fail(`${name}.high`, `at least low (${low})`, high);
}
