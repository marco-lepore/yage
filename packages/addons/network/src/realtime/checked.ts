export function checkCount(name: string, value: number) {
  if (!Number.isSafeInteger(value) || value < 1)
    throw new RangeError(
      `Network: expected positive integer ${name}, got ${value}`,
    );
}
