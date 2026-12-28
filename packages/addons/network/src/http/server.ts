import {
  NetworkError,
  type Api,
  type Authenticate,
  type Operation,
  type Operations,
} from "../index.js";
import { encode, requestKey } from "./common.js";
import type { Store } from "./store.js";
export { createMemoryStore, type Store, type Action } from "./store.js";

export interface RequestContext<Tx> {
  db: Tx;
  playerId: string;
  now: number;
}
export type Handlers<A extends Operations, Tx> = {
  [K in keyof A]: A[K] extends Operation<infer I, infer O, "query" | "command">
    ? (context: RequestContext<Tx>, input: I) => O | Promise<O>
    : never;
};

export interface DispatcherOptions<A extends Operations, Tx> {
  store: Store<Tx>;
  handlers: Handlers<A, Tx>;
  now?: () => number;
}
export interface Dispatch {
  playerId: string;
  operation: string;
  input: unknown;
  requestId?: string | undefined;
}

/** For trusted hosts that already authenticated the player. */
export function createDispatcher<A extends Operations, Tx>(
  api: Api<A>,
  options: DispatcherOptions<A, Tx>,
) {
  for (const name of Object.keys(api.operations)) {
    if (
      !Object.hasOwn(options.handlers, name) ||
      typeof options.handlers[name] !== "function"
    ) {
      throw new Error("Missing handler for " + name);
    }
  }
  const now = options.now ?? Date.now;
  return async ({
    operation,
    playerId,
    input,
    requestId,
  }: Dispatch): Promise<unknown> => {
    if (!playerId) throw new NetworkError("unauthorized", 401);
    const def = Object.hasOwn(api.operations, operation)
      ? api.operations[operation]
      : undefined;
    if (!def) throw new NetworkError("unknown_operation", 404);
    let parsed: unknown;
    try {
      if (def.input) parsed = def.input.parse(input);
      else if (input !== null) throw new Error();
    } catch {
      throw new NetworkError("invalid_input", 400);
    }
    const handler = options.handlers[operation] as (
      ctx: RequestContext<Tx>,
      data: unknown,
    ) => unknown;
    const run = async (db: Tx) => {
      const time = now();
      if (!Number.isFinite(time))
        throw new Error("createDispatcher: expected finite time, got " + time);
      const value = await handler({ db, playerId, now: time }, parsed);
      // Validate and serialize here so a broken reply rolls back game writes.
      return encode(def.output.parse(value));
    };
    const json =
      def.kind === "query"
        ? await options.store.read(run)
        : await options.store.once(
            {
              api: api.name,
              playerId,
              requestId: requestKey(requestId),
              payload: encode([operation, parsed]),
            },
            run,
          );
    return JSON.parse(json);
  };
}

export interface HttpServerOptions<
  A extends Operations,
  Tx,
> extends DispatcherOptions<A, Tx> {
  authenticate: Authenticate;
  /** Bytes before parsing. Defaults to 64 KiB. */
  maxBodyBytes?: number;
  /** Mount under a path such as /api. */
  basePath?: string;
  onError?: (error: unknown) => void;
}

async function parseBody(request: Request, limit: number): Promise<unknown> {
  const reader = request.body?.getReader();
  if (!reader) throw new NetworkError("invalid_input", 400);
  let size = 0;
  let text = "";
  const decoder = new TextDecoder("utf-8", { fatal: true });
  try {
    for (;;) {
      const chunk = await reader.read();
      if (chunk.done) break;
      size += chunk.value.byteLength;
      if (size > limit) {
        void reader.cancel().catch(() => {});
        throw new NetworkError("body_too_large", 413);
      }
      text += decoder.decode(chunk.value, { stream: true });
    }
    return JSON.parse(text + decoder.decode());
  } catch (error) {
    if (error instanceof NetworkError) throw error;
    throw new NetworkError("invalid_input", 400);
  } finally {
    reader.releaseLock();
  }
}

/** A Fetch handler. Mount in an existing server or call directly in tests. */
export function createHttpServer<A extends Operations, Tx>(
  api: Api<A>,
  options: HttpServerOptions<A, Tx>,
) {
  const limit = options.maxBodyBytes ?? 65536;
  if (!Number.isSafeInteger(limit) || limit < 1)
    throw new RangeError("Invalid maxBodyBytes: " + limit);
  const dispatch = createDispatcher(api, options);
  const prefix =
    (options.basePath ?? "").replace(/\/$/, "") + "/" + api.name + "/";
  return async (request: Request): Promise<Response> => {
    try {
      if (request.method !== "POST") throw new NetworkError("method", 405);
      const path = new URL(request.url).pathname;
      if (!path.startsWith(prefix))
        throw new NetworkError("unknown_operation", 404);
      const token = request.headers
        .get("authorization")
        ?.match(/^Bearer (.+)$/i)?.[1];
      const playerId = token && (await options.authenticate(token));
      if (!playerId) throw new NetworkError("unauthorized", 401);
      const result = await dispatch({
        operation: path.slice(prefix.length),
        playerId,
        input: await parseBody(request, limit),
        requestId: request.headers.get("idempotency-key") ?? undefined,
      });
      return Response.json(result, {
        headers: { "cache-control": "no-store" },
      });
    } catch (error) {
      if (
        error instanceof NetworkError &&
        Number.isInteger(error.status) &&
        error.status >= 400 &&
        error.status < 600
      )
        return Response.json({ code: error.code }, { status: error.status });
      options.onError?.(error);
      return Response.json({ code: "internal" }, { status: 500 });
    }
  };
}
