import type { ErrorBoundary } from "@yagejs/core";

export function checkCount(name: string, value: number) {
  if (!Number.isSafeInteger(value) || value < 1)
    throw new RangeError(
      `Network: expected positive integer ${name}, got ${value}`,
    );
}

export function invoke<T>(
  boundary: ErrorBoundary,
  name: string,
  fn: () => T,
): T {
  let result!: T;
  boundary.wrapCallback(
    () => {
      result = fn();
    },
    { kind: "Network " + name },
  );
  return result;
}
