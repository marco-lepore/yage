/**
 * Both peers validate each value. Parse synchronously, reject invalid data
 * and preserve the same JSON value across repeated parses.
 */
export interface Codec<T> {
  parse(data: unknown): T;
}

export type Authenticate = (
  token: string,
) => string | null | Promise<string | null>;

export interface RoomContract<I, V> {
  readonly name: string;
  readonly input: Codec<I>;
  readonly view: Codec<V>;
  readonly inputMode?: "latest" | "fixed";
}
export type LatestRoom<I, V> = RoomContract<I, V> & {
  readonly inputMode?: "latest";
};
export type FixedRoom<I, V> = RoomContract<I, V> & {
  readonly inputMode: "fixed";
};

function checkName(name: string) {
  if (
    typeof name !== "string" ||
    !/^[a-zA-Z][a-zA-Z0-9_-]{0,79}$/.test(name) ||
    name === "then" ||
    Object.hasOwn(Object.prototype, name)
  ) {
    throw new Error(`Invalid network name: ${name}`);
  }
}

/** Version the name when peers can no longer agree on the input or view. */
export function defineRoom<I, V>(
  name: string,
  config: Omit<FixedRoom<I, V>, "name">,
): FixedRoom<I, V>;
export function defineRoom<I, V>(
  name: string,
  config: Omit<LatestRoom<I, V>, "name">,
): LatestRoom<I, V>;
export function defineRoom<I, V>(
  name: string,
  config: Omit<RoomContract<I, V>, "name">,
): RoomContract<I, V> {
  checkName(name);
  return Object.freeze({ ...config, name });
}

export interface Operation<I, O, K extends "query" | "command"> {
  readonly kind: K;
  readonly input: Codec<I> | null;
  readonly output: Codec<O>;
}
export type Operations = Record<
  string,
  Operation<unknown, unknown, "query" | "command">
>;
export interface Api<A extends Operations> {
  readonly name: string;
  readonly operations: Readonly<A>;
}

/** A read. Omit the input codec to generate a method taking no arguments. */
export function query<O>(
  output: Codec<O>,
): Operation<undefined, O, "query"> & { readonly input: null };
export function query<I, O>(
  input: Codec<I>,
  output: Codec<O>,
): Operation<I, O, "query">;
export function query(first: Codec<unknown>, second?: Codec<unknown>) {
  return {
    kind: "query" as const,
    input: second ? first : null,
    output: second ?? first,
  };
}

/** A write. The caller supplies one stable requestId per intended action. */
export function command<I, O>(
  input: Codec<I>,
  output: Codec<O>,
): Operation<I, O, "command"> {
  return { kind: "command", input, output };
}

export function defineApi<A extends Operations>(
  name: string,
  operations: A,
): Api<A> {
  checkName(name);
  for (const key of Object.keys(operations)) checkName(key);
  return { name, operations: Object.freeze({ ...operations }) };
}

/** Only use public error codes here. The HTTP adapter sends them to the caller. */
export class NetworkError extends Error {
  constructor(
    public readonly code: string,
    public readonly status: number,
  ) {
    super(code);
    this.name = "NetworkError";
  }
}
