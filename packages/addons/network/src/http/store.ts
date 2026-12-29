import { NetworkError } from "../index.js";

export interface Action {
  readonly api: string;
  readonly playerId: string;
  readonly requestId: string;
  /** Canonical JSON identifying the operation, validated arguments and receipt format. */
  readonly payload: string;
}

/**
 * Serialize identical keys, reject mismatched payloads and store the returned
 * JSON alongside game writes in one transaction. A thrown error rolls back.
 */
export interface TransactionStore<Tx, Result> {
  read(run: (db: Tx) => Result): Result;
  once(action: Action, run: (db: Tx) => Result): Result;
  /**
   * Store only run's outcome. Return project(db, outcome) inside the same
   * transaction on both first execution and replay. Never run twice.
   */
  onceProjected?(
    action: Action,
    run: (db: Tx) => Result,
    project: (db: Tx, outcome: string) => Result,
  ): Result;
}

export type Store<Tx> = TransactionStore<Tx, Promise<string>>;
export type SyncStore<Tx> = TransactionStore<Tx, string>;

/** In-process development store. Use structured-cloneable game data only. */
export function createMemoryStore<State>(initial: State): Store<State> {
  let state = structuredClone(initial);
  let tail = Promise.resolve();
  const receipts = new Map<string, { payload: string; reply: string }>();
  function once(
    action: Action,
    run: (db: State) => Promise<string>,
    project?: (db: State, outcome: string) => Promise<string>,
  ) {
    const key = JSON.stringify([action.api, action.playerId, action.requestId]);
    const payload = action.payload;
    const result = tail.then(async () => {
      const saved = receipts.get(key);
      if (saved) {
        if (saved.payload !== payload)
          throw new NetworkError("request_id_reused", 409);
        return project
          ? project(structuredClone(state), saved.reply)
          : saved.reply;
      }
      const draft = structuredClone(state);
      const reply = await run(draft);
      const next = structuredClone(draft);
      const response = project ? await project(draft, reply) : reply;
      state = next;
      receipts.set(key, { payload, reply });
      return response;
    });
    tail = result.then(
      () => {},
      () => {},
    );
    return result;
  }
  return {
    read: (run) => run(structuredClone(state)),
    once,
    onceProjected: once,
  };
}
