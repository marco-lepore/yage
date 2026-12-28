import type { Vec2Like } from "@yagejs/core";

export interface GestureRecognizerOptions {
  /** Travel in CSS pixels that starts a drag. Default: 8. */
  dragPx?: number;
  /** Time before a stationary press becomes a hold. Default: 0.45 seconds. */
  holdSeconds?: number;
  /** Minimum CSS-pixel displacement of a swipe. Default: 48. */
  swipePx?: number;
  /** Maximum press duration of a swipe. Default: 0.35 seconds. */
  swipeSeconds?: number;
}

/** The fields used from an InputManager pointer event. */
export interface GesturePointer {
  readonly id: number;
  readonly generation: number;
  readonly screenPos: Vec2Like;
  /** On button edges, 0 is the main button and -1 cancels a press. */
  readonly button?: number;
}

type Identity = Pick<GesturePointer, "id" | "generation">;
type Contact = Omit<GesturePointer, "button">;

export interface GestureSingleEvent extends Contact {
  readonly type:
    | "tap"
    | "hold"
    | "holdEnd"
    | "dragStart"
    | "drag"
    | "dragEnd"
    | "swipe"
    | "cancel";
  readonly origin: Vec2Like;
  /** Seconds since the press. */
  readonly elapsed: number;
}

export interface GesturePinchEvent {
  readonly type: "pinchStart" | "pinch" | "pinchEnd" | "pinchCancel";
  readonly first: Contact;
  readonly second: Contact;
  readonly center: Vec2Like;
  /** Current distance divided by the first nonzero distance. */
  readonly scale: number;
}

export type GestureEvent = GestureSingleEvent | GesturePinchEvent;

interface Single {
  first: Contact;
  origin: Vec2Like;
  elapsed: number;
  mode: "pending" | "hold" | "drag";
  held: boolean;
}

interface Pair {
  first: Contact;
  second: Contact;
  baseline: number;
}

function copy(p: Contact): Contact {
  const {
    id,
    generation,
    screenPos: { x, y },
  } = p;
  if (
    !Number.isSafeInteger(id) ||
    !Number.isSafeInteger(generation) ||
    generation < 0 ||
    !Number.isFinite(x) ||
    !Number.isFinite(y)
  )
    throw new Error(
      `GestureRecognizer: invalid pointer ${id} generation ${generation} at (${x}, ${y}).`,
    );
  return { id, generation, screenPos: { x, y } };
}

function matches(contact: Identity, p: Identity): boolean {
  return contact.id === p.id && contact.generation === p.generation;
}

function single(
  s: Single,
  type: GestureSingleEvent["type"],
): GestureSingleEvent {
  return {
    ...copy(s.first),
    type,
    origin: { x: s.origin.x, y: s.origin.y },
    elapsed: s.elapsed,
  };
}

/** One gesture surface. Process pointer edges in order and advance its clock once per update. */
export class GestureRecognizer {
  private readonly config: Required<GestureRecognizerOptions>;
  private active: Single | Pair | undefined;
  private sx = 1;
  private sy = 1;

  constructor(options: GestureRecognizerOptions = {}) {
    this.config = {
      dragPx: options.dragPx ?? 8,
      holdSeconds: options.holdSeconds ?? 0.45,
      swipePx: options.swipePx ?? 48,
      swipeSeconds: options.swipeSeconds ?? 0.35,
    };
    for (const [key, value] of Object.entries(this.config)) {
      if (!Number.isFinite(value) || value <= 0)
        throw new Error(
          `GestureRecognizer: ${key} must be finite and positive, got ${value}.`,
        );
    }
  }

  /** Capture the CSS scale on the first press. Results stay in the supplied screen coordinates. */
  down(
    p: GesturePointer,
    cssPixelsPerUnit: number | Vec2Like = 1,
  ): readonly GestureEvent[] {
    if (p.button !== undefined && p.button !== 0) return [];
    const current = this.active;
    const previous =
      current?.first.id === p.id
        ? current.first
        : current && "second" in current && current.second.id === p.id
          ? current.second
          : undefined;
    if (previous && previous.generation >= p.generation) return [];
    if (!previous && current && "second" in current) return [];

    const point = copy(p);
    if (!previous && current && !("second" in current)) {
      const pair = { first: current.first, second: point, baseline: 0 };
      this.active = pair;
      const start = this.pinch(pair, "pinchStart");
      return current.mode === "pending"
        ? [start]
        : [single(current, "cancel"), start];
    }
    const sx =
      typeof cssPixelsPerUnit === "number"
        ? cssPixelsPerUnit
        : cssPixelsPerUnit.x;
    const sy =
      typeof cssPixelsPerUnit === "number"
        ? cssPixelsPerUnit
        : cssPixelsPerUnit.y;
    if (!Number.isFinite(sx) || sx <= 0 || !Number.isFinite(sy) || sy <= 0)
      throw new Error(
        `GestureRecognizer.down: expected positive finite cssPixelsPerUnit, got (${sx}, ${sy}).`,
      );
    const events = this.cancel();
    this.sx = sx;
    this.sy = sy;
    this.active = {
      first: point,
      origin: point.screenPos,
      elapsed: 0,
      mode: "pending",
      held: false,
    };
    return events;
  }

  /** Feed motion, including moves whose button is -1. */
  move(p: GesturePointer): readonly GestureEvent[] {
    return this.track(p, false);
  }

  /** Feed the final position, even for a press and release in the same frame. */
  up(p: GesturePointer): readonly GestureEvent[] {
    if (p.button === -1) return this.cancel(p);
    if (p.button !== undefined && p.button !== 0) return [];
    return this.track(p, true);
  }

  /** Cancel a matching press, or the whole surface on input reset or disable. */
  cancel(p?: Identity): readonly GestureEvent[] {
    const s = this.active;
    if (
      !s ||
      (p && !matches(s.first, p) && !("second" in s && matches(s.second, p)))
    )
      return [];
    this.active = undefined;
    return ["second" in s ? this.pinch(s, "pinchCancel") : single(s, "cancel")];
  }

  /** Advance the gesture clock in seconds. A hold fires once. */
  advance(dt: number): readonly GestureEvent[] {
    if (!Number.isFinite(dt) || dt < 0)
      throw new Error(
        `GestureRecognizer.advance: expected finite seconds >= 0, got ${dt}.`,
      );
    const s = this.active;
    if (!s || "second" in s) return [];
    s.elapsed = Math.min(Number.MAX_VALUE, s.elapsed + dt);
    if (s.mode !== "pending" || s.elapsed < this.config.holdSeconds) return [];
    s.mode = "hold";
    s.held = true;
    return [single(s, "hold")];
  }

  private distance(a: Vec2Like, b: Vec2Like): number {
    return Math.hypot((a.x - b.x) * this.sx, (a.y - b.y) * this.sy);
  }

  private pinch(
    pair: Pair,
    type: GesturePinchEvent["type"],
  ): GesturePinchEvent {
    const a = pair.first.screenPos;
    const b = pair.second.screenPos;
    const distance = this.distance(a, b);
    if (pair.baseline === 0) pair.baseline = distance;
    return {
      type,
      first: copy(pair.first),
      second: copy(pair.second),
      center: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 },
      scale: pair.baseline === 0 ? 1 : distance / pair.baseline,
    };
  }

  private track(p: GesturePointer, release: boolean): readonly GestureEvent[] {
    const s = this.active;
    if (!s) return [];
    if (matches(s.first, p)) s.first = copy(p);
    else if ("second" in s && matches(s.second, p)) s.second = copy(p);
    else return [];

    if (release) this.active = undefined;
    if ("second" in s) return [this.pinch(s, release ? "pinchEnd" : "pinch")];

    const events: GestureEvent[] = [];
    const travel = this.distance(s.origin, s.first.screenPos);
    if (s.mode !== "drag" && travel >= this.config.dragPx) {
      if (s.mode === "hold") events.push(single(s, "holdEnd"));
      s.mode = "drag";
      events.push(single(s, "dragStart"));
    } else if (s.mode === "drag" && !release) {
      events.push(single(s, "drag"));
    }
    if (release) {
      if (s.mode === "pending") events.push(single(s, "tap"));
      else if (s.mode === "hold") events.push(single(s, "holdEnd"));
      else {
        events.push(single(s, "dragEnd"));
        if (
          !s.held &&
          travel >= this.config.swipePx &&
          s.elapsed <= this.config.swipeSeconds
        )
          events.push(single(s, "swipe"));
      }
    }
    return events;
  }
}
