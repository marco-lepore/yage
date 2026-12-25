/** All fallible work is done before a change is returned. */
export interface PreparedChange {
  apply(): void;
  notify(): void;
}

/**
 * Atom — minimal reactive cell.
 *
 * Signal-shaped: `get`, `set`, `subscribe`. Identity-based change detection
 * (`Object.is`); subscribers are notified only when the value actually changes.
 */
export interface Atom<T> {
  get(): T;
  set(next: T): void;
  prepare(next: T): PreparedChange | undefined;
  subscribe(listener: (value: T) => void): () => void;
}

export function createAtom<T>(initial: T, invalidate?: () => void): Atom<T> {
  let value: T = initial;
  const listeners = new Set<(value: T) => void>();

  function apply(next: T): void {
    value = next;
    invalidate?.();
  }
  function notify(): void {
    for (const fn of listeners) fn(value);
  }

  return {
    get(): T {
      return value;
    },
    set(next: T): void {
      if (Object.is(value, next)) return;
      apply(next);
      notify();
    },
    prepare(next) {
      if (Object.is(value, next)) return undefined;
      return { apply: () => apply(next), notify };
    },
    subscribe(listener: (value: T) => void): () => void {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}
