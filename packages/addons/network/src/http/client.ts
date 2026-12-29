import {
  NetworkError,
  type Api,
  type Operation,
  type Operations,
} from "../index.js";
import { encode, requestKey } from "./common.js";

export interface RequestOptions {
  signal?: AbortSignal;
}
export interface CommandOptions extends RequestOptions {
  requestId: string;
}
export type ApiClient<A extends Operations> = {
  [K in keyof A]: A[K] extends Operation<infer I, infer O, infer Kind>
    ? Kind extends "command"
      ? (input: I, options: CommandOptions) => Promise<O>
      : A[K]["input"] extends null
        ? (options?: RequestOptions) => Promise<O>
        : (input: I, options?: RequestOptions) => Promise<O>
    : never;
};

export interface Call {
  api: string;
  operation: string;
  input: unknown;
  requestId: string | undefined;
  signal: AbortSignal | undefined;
}
export interface HttpClientOptions {
  endpoint: string;
  token: string | (() => string | Promise<string>);
  fetch?: typeof globalThis.fetch;
}

/** Bind the typed calls to a custom transport, such as a worker or a test host. */
export function createClient<A extends Operations>(
  api: Api<A>,
  send: (call: Call) => Promise<unknown>,
): ApiClient<A> {
  const calls: Record<string, unknown> = Object.create(null);
  for (const [operation, def] of Object.entries(api.operations)) {
    calls[operation] = async (
      first?: unknown,
      second?: Partial<CommandOptions>,
    ) => {
      const options = def.input
        ? second
        : (first as RequestOptions | undefined);
      const reply = await send({
        api: api.name,
        operation,
        input: def.input ? def.input.parse(first) : null,
        requestId:
          def.kind === "command" ? requestKey(second?.requestId) : undefined,
        signal: options?.signal,
      });
      return def.output.parse(reply);
    };
  }
  return calls as ApiClient<A>;
}

export function createHttpClient<A extends Operations>(
  api: Api<A>,
  options: HttpClientOptions,
): ApiClient<A> {
  const url = options.endpoint.replace(/\/$/, "") + "/" + api.name + "/";
  return createClient(api, async (call) => {
    const token =
      typeof options.token === "string" ? options.token : await options.token();
    if (!token) throw new NetworkError("unauthorized", 401);
    const response = await (options.fetch ?? globalThis.fetch)(
      url + call.operation,
      {
        method: "POST",
        signal: call.signal ?? null,
        redirect: "error",
        headers: {
          "content-type": "application/json",
          authorization: "Bearer " + token,
          ...(call.requestId && { "idempotency-key": call.requestId }),
        },
        body: encode(call.input),
      },
    );
    if (!response.ok) {
      const error: unknown = await response.json().catch(() => null);
      const code =
        error &&
        typeof error === "object" &&
        "code" in error &&
        typeof error.code === "string"
          ? error.code
          : "http_error";
      throw new NetworkError(code, response.status);
    }
    return response.json();
  });
}
