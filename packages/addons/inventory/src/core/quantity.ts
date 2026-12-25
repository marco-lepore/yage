/** Adding or removing one unit must change the quantity exactly. */
export function isQuantity(value: number): boolean {
  return Number.isSafeInteger(value) && value >= 1;
}

export function assertQuantity(value: number, name: string): void {
  if (!isQuantity(value)) {
    throw new Error(
      `${name} must be a positive integer no greater than ${Number.MAX_SAFE_INTEGER}, got ${value}`,
    );
  }
}
