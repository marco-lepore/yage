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

/** Await the returned value in the caller's transaction, including on failure. */
export async function invokeAsync<T>(
  boundary: ErrorBoundary,
  name: string,
  fn: () => T,
): Promise<Awaited<T>> {
  const result = invoke(boundary, name, fn);
  try {
    return await result;
  } catch (error) {
    boundary.reportLifecycleError(error, { kind: "Network " + name });
    throw error;
  }
}
