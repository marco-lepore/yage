import type { ErrorBoundary } from "@yagejs/core";

export function call<T>(boundary: ErrorBoundary, name: string, fn: () => T): T {
  let result!: T;
  boundary.wrapCallback(() => (result = fn()), { kind: `Coach ${name}` });
  return result;
}

export function checkNumber(
  name: string,
  value: number,
  min = -Infinity,
  max = Infinity,
): void {
  if (!Number.isFinite(value) || value < min || value > max) {
    const range =
      max < Infinity
        ? ` between ${min} and ${max}`
        : min > -Infinity
          ? ` >= ${min}`
          : "";
    throw new RangeError(`Coach: ${name} must be finite${range}, got ${value}`);
  }
}

export function checkId(id: string): void {
  if (typeof id !== "string" || !id.trim() || id === "*")
    throw new Error(`Coach: invalid or reserved id "${id}"`);
}
