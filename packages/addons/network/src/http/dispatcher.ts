import { ErrorBoundary, Logger, LogLevel } from "@yagejs/core";
import {
  NetworkError,
  type Api,
  type Codec,
  type Operation,
  type Operations,
} from "../index.js";
import { invoke, invokeAsync } from "../invoke.js";
import { encode, requestKey } from "./common.js";
import type { Store, SyncStore, TransactionStore } from "./store.js";

export interface RequestContext<Tx> {
  db: Tx;
  playerId: string;
  now: number;
}

type Handler<Tx, I, O> = (context: RequestContext<Tx>, input: I) => O;
type SyncValue = null | boolean | number | string | (object & { then?: never });
const projected = Symbol("projectedCommand");

interface Projected<Tx, I, O, R> {
  readonly [projected]: true;
  readonly outcome: Codec<unknown>;
  readonly execute: Handler<Tx, I, R>;
  readonly project: (context: RequestContext<Tx>, saved: string, input: I) => O;
}

/** Commit a private outcome once and build a fresh public reply on each request. */
export function projectedCommand<
  Tx,
  I,
  Outcome,
  O,
  R extends Outcome | Promise<Outcome>,
>(options: {
  outcome: Codec<Outcome>;
  execute: Handler<Tx, I, R>;
  project: (
    context: RequestContext<Tx>,
    outcome: NoInfer<Outcome>,
    input: I,
  ) => O;
}): Projected<Tx, I, O, R> {
  if (
    typeof options.outcome?.parse !== "function" ||
    typeof options.execute !== "function" ||
    typeof options.project !== "function"
  )
    throw new TypeError(
      "projectedCommand requires an outcome codec, execute and project",
    );
  return {
    [projected]: true,
    outcome: options.outcome,
    execute: options.execute,
    project(context, saved, input) {
      const outcome = synchronous(options.outcome.parse(JSON.parse(saved)));
      return options.project(context, outcome, input);
    },
  };
}

type ResultOf<T, Sync extends boolean> = Sync extends true
  ? T & SyncValue
  : T | Promise<T>;
type Methods<A extends Operations, Tx, Sync extends boolean> = {
  [K in keyof A]: A[K] extends Operation<infer I, infer O, infer Kind>
    ?
        | Handler<Tx, I, ResultOf<O, Sync>>
        | (Kind extends "command"
            ? Projected<Tx, I, ResultOf<O, Sync>, ResultOf<unknown, Sync>>
            : never)
    : never;
};
export type Handlers<A extends Operations, Tx> = Methods<A, Tx, false>;
export type SyncHandlers<A extends Operations, Tx> = Methods<A, Tx, true>;

interface Options {
  now?: () => number;
  errorBoundary?: ErrorBoundary;
}
export interface DispatcherOptions<A extends Operations, Tx> extends Options {
  store: Store<Tx>;
  handlers: Handlers<A, Tx>;
}
export interface SyncDispatcherOptions<
  A extends Operations,
  Tx,
> extends Options {
  store: SyncStore<Tx>;
  handlers: SyncHandlers<A, Tx>;
}
export interface Dispatch {
  playerId: string;
  operation: string;
  input: unknown;
  requestId?: string | undefined;
}

function synchronous<T>(value: T): T {
  if (
    value != null &&
    typeof (value as { then?: unknown }).then === "function"
  ) {
    // Some lazy queries subclass Promise and start I/O on .then() or .catch().
    // Observe rejections directly through the native method without starting them.
    if (value instanceof Promise)
      void Promise.prototype.then.call(value, undefined, () => {});
    throw new TypeError("Expected synchronous network callback");
  }
  return value;
}

function serialize(codec: Codec<unknown>, value: unknown): string {
  return encode(synchronous(codec.parse(value)));
}

function dispatcher<Tx, Result>(
  api: Api<Operations>,
  options: Options & {
    store: TransactionStore<Tx, Result>;
    handlers: Record<string, unknown>;
  },
  call: (boundary: ErrorBoundary, name: string, work: () => unknown) => unknown,
  finish: (value: unknown, serialize: (value: unknown) => string) => Result,
) {
  const { store, now = Date.now } = options;
  const handlers = { ...options.handlers };
  // HTTP hosts choose how to report private errors in onError.
  const boundary =
    options.errorBoundary ??
    new ErrorBoundary(new Logger({ level: LogLevel.None }));
  for (const [name, def] of Object.entries(api.operations)) {
    const handler = handlers[name];
    if (!Object.hasOwn(handlers, name) || !handler)
      throw new Error("Missing handler for " + name);
    if (typeof handler === "function") continue;
    if (
      def.kind !== "command" ||
      typeof handler !== "object" ||
      !(projected in handler)
    )
      throw new Error("Invalid handler for " + name);
    if (typeof store.onceProjected !== "function")
      throw new Error("Store must implement onceProjected for " + name);
  }
  return ({ operation, playerId, input, requestId }: Dispatch): Result => {
    if (!playerId) throw new NetworkError("unauthorized", 401);
    const def = Object.hasOwn(api.operations, operation)
      ? api.operations[operation]
      : undefined;
    if (!def) throw new NetworkError("unknown_operation", 404);
    let parsed: unknown;
    try {
      if (def.input) parsed = synchronous(def.input.parse(input));
      else if (input !== null) throw new Error();
    } catch {
      throw new NetworkError("invalid_input", 400);
    }
    const handler = handlers[operation] as
      | Handler<Tx, unknown, unknown>
      | Projected<Tx, unknown, unknown, unknown>;
    let time: number | undefined;
    const context = (db: Tx) => {
      time ??= synchronous(now());
      if (!Number.isFinite(time))
        throw new Error("createDispatcher: expected finite time, got " + time);
      return { db, playerId, now: time };
    };
    const reply = (value: unknown) => serialize(def.output, value);
    if (def.kind === "query" && typeof handler === "function") {
      return store.read((db) =>
        finish(
          call(boundary, operation, () => handler(context(db), parsed)),
          reply,
        ),
      );
    }

    // A changed receipt format must never expose an outcome as a saved reply.
    const action = {
      api: api.name,
      playerId,
      requestId: requestKey(requestId),
      payload: encode(
        typeof handler === "function"
          ? [operation, parsed]
          : [operation, parsed, "projected"],
      ),
    };
    // A caller can reuse its input while the store queues the command. Give
    // each callback a fresh copy of the exact arguments used for the claim.
    const args = (): unknown => JSON.parse(action.payload)[1];
    if (typeof handler === "function")
      return store.once(action, (db) =>
        finish(
          call(boundary, operation, () => handler(context(db), args())),
          reply,
        ),
      );

    if (!store.onceProjected) throw new Error("Missing onceProjected");
    const save = (db: Tx) =>
      finish(
        call(boundary, operation, () => handler.execute(context(db), args())),
        (value) => serialize(handler.outcome, value),
      );
    let response: string | undefined;
    const project = (db: Tx, saved: string) =>
      finish(
        call(boundary, operation + " project", () =>
          handler.project(context(db), saved, args()),
        ),
        (value) => {
          response = reply(value);
          return response;
        },
      );
    // A custom store might accidentally return the private outcome.
    return finish(store.onceProjected(action, save, project), (json) => {
      if (response === undefined || json !== response)
        throw new Error("Expected the projected reply from onceProjected");
      return response;
    });
  };
}

/** For trusted hosts that already authenticated the player. */
export function createDispatcher<A extends Operations, Tx>(
  api: Api<A>,
  options: DispatcherOptions<A, Tx>,
) {
  const dispatch = dispatcher<Tx, Promise<string>>(
    api,
    options,
    invokeAsync,
    async (value, encode) => encode(await value),
  );
  return async (request: Dispatch): Promise<unknown> =>
    JSON.parse(await dispatch(request));
}

/** Complete all asynchronous work before entering a synchronous transaction. */
export function createSyncDispatcher<A extends Operations, Tx>(
  api: Api<A>,
  options: SyncDispatcherOptions<A, Tx>,
) {
  const dispatch = dispatcher<Tx, string>(
    api,
    options,
    invoke,
    (value, encode) => encode(synchronous(value)),
  );
  return (request: Dispatch): unknown =>
    JSON.parse(synchronous(dispatch(request)));
}
