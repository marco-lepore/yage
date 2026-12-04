/**
 * A display object's pointer-consumption setting. `"inherit"` identifies UI
 * that uses the nearest ancestor's explicit setting, defaulting to true when
 * no ancestor specifies one. Unregistered display objects have no UI default.
 */
export type PointerConsumePolicy = boolean | "inherit";

/** Options for {@link markPointerConsumeContainer}. */
export interface PointerConsumeOptions {
  /**
   * The display object this surface claims the pointer for, when it blocks
   * the pointer on another element's behalf. The Inspector's pointer hit
   * reports it as `blocker`.
   */
  owner?: object;
}

interface Entry {
  readonly policy: PointerConsumePolicy;
  readonly owner: object | undefined;
}

const registry = new WeakMap<object, Entry>();

/**
 * Set a display object's pointer-consumption policy. The renderer resolves
 * the nearest explicit boolean on the hit path. This does not change hit
 * testing or pointer callbacks; custom containers must configure those too.
 */
export function markPointerConsumeContainer(
  container: object,
  policy: PointerConsumePolicy = true,
  options?: PointerConsumeOptions,
): void {
  registry.set(container, { policy, owner: options?.owner });
}

/** Remove this display object's policy, including its UI default. */
export function unmarkPointerConsumeContainer(container: object): void {
  registry.delete(container);
}

/** Read this display object's own policy without resolving its ancestors. */
export function getPointerConsumePolicy(
  container: object,
): PointerConsumePolicy | undefined {
  return registry.get(container)?.policy;
}

/** Whether this display object explicitly consumes input. */
export function isPointerConsumeContainer(container: object): boolean {
  return registry.get(container)?.policy === true;
}

/**
 * The display object a surface claims the pointer for, as passed to
 * {@link markPointerConsumeContainer}, or `undefined`.
 * @internal Read by the Inspector's pointer hit.
 */
export function getPointerConsumeOwner(container: object): object | undefined {
  return registry.get(container)?.owner;
}
