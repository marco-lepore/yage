import { NetworkError } from "../index.js";

export interface Action {
  readonly api: string;
  readonly playerId: string;
  readonly requestId: string;
  /** Canonical JSON of the operation and its validated arguments. */
  readonly payload: string;
}

/**
 * Serialize identical keys, reject mismatched payloads and store the returned
 * JSON alongside game writes in one transaction. A thrown error rolls back.
 */
export interface Store<Tx> {
  read(run: (db: Tx) => Promise<string>): Promise<string>;
  once(action: Action, run: (db: Tx) => Promise<string>): Promise<string>;
}

/** In-process development store. Use structured-cloneable game data only. */
export function createMemoryStore<State>(initial: State): Store<State> {
  let state = structuredClone(initial);
  let tail = Promise.resolve();
  const receipts = new Map<string, { payload: string; reply: string }>();
  return {
    read: (run) => run(structuredClone(state)),
    once(action, run) {
      const key = JSON.stringify([
        action.api,
        action.playerId,
        action.requestId,
      ]);
      const payload = action.payload;
      const result = tail.then(async () => {
        const saved = receipts.get(key);
        if (saved) {
          if (saved.payload !== payload)
            throw new NetworkError("request_id_reused", 409);
          return saved.reply;
        }
        const draft = structuredClone(state);
        const reply = await run(draft);
        state = structuredClone(draft);
        receipts.set(key, { payload, reply });
        return reply;
      });
      tail = result.then(
        () => {},
        () => {},
      );
      return result;
    },
  };
}
