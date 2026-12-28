import type { ErrorBoundary } from "@yagejs/core";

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
