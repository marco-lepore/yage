import { ErrorBoundary, Logger } from "@yagejs/core";
import { call, checkId, checkNumber } from "./checks.js";

export interface Lesson<C = unknown> {
  readonly id: string;
  /** Omit to make the lesson eligible as soon as its prerequisites are done. */
  readonly when?: (context: C) => boolean;
  readonly after?: readonly string[];
  /** Higher values run first. Ties keep declaration order. Default 0. */
  readonly priority?: number;
}

export interface CoachOptions {
  readonly errorBoundary?: ErrorBoundary;
  /** Report once after this many starts without completion. Default 3. */
  readonly loopAfter?: number;
  readonly onLoop?: (id: string, starts: number) => void;
}

export interface Coach<C = unknown> {
  readonly active: Lesson<C> | null;
  readonly finished: boolean;
  /** Peek at the next eligible lesson, excluding the active one. */
  next(context: C): Lesson<C> | null;
  /** Start one lesson. Returns null while busy or when none is due. */
  begin(context: C): Lesson<C> | null;
  /** Mark even a lesson the player already knows before it comes up. */
  complete(id: string): boolean;
  cancel(): void;
  isDone(id: string): boolean;
  /** Skip tutorials, including lessons added in later versions. */
  skipAll(): void;
  reset(): void;
  /** Save completed ids. Active lessons and retry counts are transient. */
  snapshot(): string[];
  restore(saved: Iterable<string>): void;
}

function catalog<C>(lessons: readonly Lesson<C>[]): Map<string, Lesson<C>> {
  const byId = new Map<string, Lesson<C>>();
  for (const lesson of lessons) {
    checkId(lesson.id);
    checkNumber(`priority of "${lesson.id}"`, lesson.priority ?? 0);
    if (byId.has(lesson.id))
      throw new Error(`createCoach: duplicate lesson "${lesson.id}"`);
    byId.set(
      lesson.id,
      Object.freeze({
        ...lesson,
        after: Object.freeze([...(lesson.after ?? [])]),
      }),
    );
  }
  const visiting = new Set<string>();
  const visited = new Set<string>();
  function visit(id: string): void {
    if (visited.has(id)) return;
    if (visiting.has(id))
      throw new Error(`createCoach: cyclic prerequisite at "${id}"`);
    visiting.add(id);
    for (const required of byId.get(id)?.after ?? []) {
      if (!byId.has(required))
        throw new Error(
          `createCoach: lesson "${id}" needs unknown lesson "${required}"`,
        );
      visit(required);
    }
    visiting.delete(id);
    visited.add(id);
  }
  for (const id of byId.keys()) visit(id);
  return byId;
}

export function createCoach<C = unknown>(
  lessons: readonly Lesson<C>[],
  saved: Iterable<string> = [],
  options: CoachOptions = {},
): Coach<C> {
  const byId = catalog(lessons);
  const order = [...byId.values()].sort(
    (a, b) => (b.priority ?? 0) - (a.priority ?? 0),
  );
  const {
    loopAfter = 3,
    onLoop,
    errorBoundary = new ErrorBoundary(new Logger()),
  } = options;
  if (!Number.isSafeInteger(loopAfter) || loopAfter < 2)
    throw new RangeError(
      `createCoach: loopAfter must be an integer >= 2, got ${loopAfter}`,
    );
  const starts = new Map<string, number>();
  let active: Lesson<C> | null = null;
  let completed = new Set<string>();

  function restore(ids: Iterable<string>): void {
    if (typeof ids === "string" || typeof ids?.[Symbol.iterator] !== "function")
      throw new Error("Coach.restore: expected a collection of lesson ids");
    // Validate before replacing progress. Keep ids from other scenes or versions.
    const restored = new Set<string>();
    for (const id of ids) {
      if (id !== "*") checkId(id);
      restored.add(id);
    }
    completed = restored;
    active = null;
    starts.clear();
  }
  restore(saved);
  const isDone = (id: string): boolean =>
    completed.has("*") || completed.has(id);
  function next(context: C): Lesson<C> | null {
    for (const lesson of order) {
      if (
        lesson === active ||
        isDone(lesson.id) ||
        lesson.after?.some((id) => !isDone(id))
      )
        continue;
      const when = lesson.when;
      if (
        !when ||
        call(errorBoundary, `when (${lesson.id})`, () => when(context))
      )
        return lesson;
    }
    return null;
  }

  return {
    next,
    begin(context) {
      if (active) return null;
      active = next(context);
      if (active && onLoop) {
        const { id } = active;
        const count = (starts.get(id) ?? 0) + 1;
        starts.set(id, count);
        if (count === loopAfter)
          call(errorBoundary, "onLoop", () => onLoop(id, count));
      }
      return active;
    },
    get active() {
      return active;
    },
    complete(id) {
      if (!byId.has(id))
        throw new Error(`Coach.complete: unknown lesson "${id}"`);
      if (isDone(id)) return false;
      if (active?.id === id) active = null;
      starts.delete(id);
      completed.add(id);
      return true;
    },
    cancel() {
      active = null;
    },
    isDone,
    snapshot: () => [...completed],
    restore,
    skipAll() {
      restore([...completed, "*", ...byId.keys()]);
    },
    reset() {
      restore([]);
    },
    get finished() {
      return order.every((lesson) => isDone(lesson.id));
    },
  };
}
