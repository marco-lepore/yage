import { ErrorBoundary, Logger } from "@yagejs/core";
import type { FixedConnection, Step } from "./link.js";
import { checkCount } from "./checked.js";

export interface PredictionModel<I, V> {
  restore(view: V): void;
  /** Synchronous, deterministic. Only emit local effects on the first pass. */
  step(input: I, pass: "predict" | "replay"): void;
  maxPending?: number;
  errorBoundary?: ErrorBoundary;
}
export interface Prediction<I> {
  readonly pending: number;
  readonly acknowledged: number;
  /** Rebase without sending new input, e.g. while waiting for the next step. */
  reconcile(): boolean;
  /** Reconcile, send and predict a single fixed step. False on backpressure or disconnect. */
  advance(input: I): boolean;
}

/** Owns the sole input writer for a newly joined connection. */
export function createPrediction<I, V>(
  link: Pick<FixedConnection<I, V>, "status" | "frame" | "sendStep">,
  model: PredictionModel<I, V>,
): Prediction<I> {
  const pending: Step<I>[] = [];
  const max = model.maxPending ?? 32;
  checkCount("maxPending", max);
  const boundary = model.errorBoundary ?? new ErrorBoundary(new Logger());
  let tick = -1,
    ack = 0,
    lastSent = 0;
  function apply(input: I, pass: "predict" | "replay") {
    boundary.wrapCallback(() => model.step(structuredClone(input), pass), {
      kind: "Network " + pass,
    });
  }
  function reconcile() {
    const frame = link.frame;
    if (frame.tick <= tick || frame.ack < ack || link.status === "closed")
      return false;
    if (frame.ack > lastSent)
      throw new Error("Input stream does not belong to this predictor");
    boundary.wrapCallback(() => model.restore(structuredClone(frame.view)), {
      kind: "Network restore",
    });
    for (const entry of pending)
      if (entry.seq > frame.ack) apply(entry.input, "replay");
    tick = frame.tick;
    ack = frame.ack;
    while (pending[0] && pending[0].seq <= ack) pending.shift();
    return true;
  }
  reconcile();
  return {
    reconcile,
    get pending() {
      return pending.length;
    },
    get acknowledged() {
      return ack;
    },
    advance(input: I) {
      reconcile();
      if (link.status === "closed" || pending.length >= max) return false;
      const copy = structuredClone(input);
      const seq = link.sendStep(input);
      if (seq === undefined) return false;
      if (seq !== lastSent + 1) throw new Error("One input writer required");
      lastSent = seq;
      pending.push({ seq, input: copy });
      apply(copy, "predict");
      return true;
    },
  };
}
