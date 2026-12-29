import type { FixedRoom, LatestRoom, RoomContract } from "../index.js";
import { checkCount } from "./checked.js";

export interface Frame<V> {
  /** Server fixed-step index. */
  readonly tick: number;
  /** Last processed input for this seat. Zero for latest-mode rooms. */
  readonly ack: number;
  readonly view: V;
}
export interface RoomLink<V> {
  readonly status: "connected" | "closed";
  readonly frame: Frame<V>;
  readonly view: V;
  leave(): Promise<void>;
}
export interface FixedConnection<I, V> extends RoomLink<V> {
  /** Sequence assigned on success. Undefined means the sample was not sent. */
  sendStep(input: I): number | undefined;
}
export interface RoomConnection<I, V> extends RoomLink<V> {
  sendInput(input: I): boolean;
}

export interface Step<I> {
  readonly seq: number;
  readonly input: I;
}
export interface RoomTransport<T> {
  /** Return false when the packet could not be enqueued. */
  send(packet: T): boolean;
  leave(): void | Promise<void>;
  maxPending?: number;
}

export interface Receiver {
  /** Install a new complete snapshot. Returns false on stale frames. */
  receive(packet: unknown): boolean;
  /** Mark the connection closed after a transport failure. */
  close(): void;
}

/** Start a fresh stream with a validated baseline. Never reuse history across joins. */
export function createRoomLink<I, V>(
  contract: FixedRoom<I, V>,
  baseline: unknown,
  transport: RoomTransport<Step<I>>,
): FixedConnection<I, V> & Receiver;
export function createRoomLink<I, V>(
  contract: LatestRoom<I, V>,
  baseline: unknown,
  transport: RoomTransport<I>,
): RoomConnection<I, V> & Receiver;
export function createRoomLink<I, V>(
  contract: RoomContract<I, V>,
  baseline: unknown,
  transport: RoomTransport<I | Step<I>>,
): (RoomConnection<I, V> | FixedConnection<I, V>) & Receiver;
export function createRoomLink<I, V>(
  contract: RoomContract<I, V>,
  baseline: unknown,
  transport: RoomTransport<I | Step<I>>,
) {
  const limit = transport.maxPending ?? 32;
  checkCount("maxPending", limit);
  let latest: Frame<V>;
  let closed = false;
  let sent = 0;
  function receive(packet: unknown) {
    if (closed) return false;
    const { tick, ack, view } = packet as Frame<unknown>;
    if (
      !Number.isSafeInteger(tick) ||
      tick < 0 ||
      !Number.isSafeInteger(ack) ||
      ack < 0 ||
      ack > sent
    )
      throw new Error("Invalid network frame tick or acknowledgement");
    if (latest && (tick <= latest.tick || ack < latest.ack)) return false;
    latest = { tick, ack, view: contract.view.parse(structuredClone(view)) };
    return true;
  }
  receive(baseline);
  const link = {
    get status(): "closed" | "connected" {
      return closed ? "closed" : "connected";
    },
    get view() {
      return latest.view;
    },
    get frame() {
      return latest;
    },
    receive,
    close() {
      closed = true;
    },
    async leave() {
      if (closed) return;
      closed = true;
      await transport.leave();
    },
  };
  if (contract.inputMode === "fixed") {
    return Object.assign(link, {
      sendStep(input: I) {
        if (closed || sent - latest.ack >= limit) return;
        const sample = contract.input.parse(input);
        // An in-process transport may deliver the server frame inside send().
        const seq = ++sent;
        try {
          if (transport.send({ seq, input: sample })) return seq;
        } catch (error) {
          closed = true;
          throw error;
        }
        sent--;
        return undefined;
      },
    });
  }
  return Object.assign(link, {
    sendInput(input: I) {
      return !closed && transport.send(contract.input.parse(input));
    },
  });
}
