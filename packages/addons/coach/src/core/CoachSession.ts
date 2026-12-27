import { ErrorBoundary, Logger } from "@yagejs/core";
import { call, checkId, checkNumber } from "./checks.js";
import {
  dimTakesPointer,
  growRect,
  inside,
  pathPoints,
  type CoachGesture,
  type CoachInputKind,
  type CoachRect,
  type CoachText,
} from "./layout.js";

export type CoachDismissal =
  | { readonly kind: "action" }
  | { readonly kind: "tap" }
  | { readonly kind: "timeout"; readonly seconds: number };

export interface CoachEscape {
  /** Stop intercepting presses and clear the dim, or end as a timeout with end: true. */
  readonly releaseAfter: number;
  /** Shake the card once. Defaults to half the delay, null disables the nudge. */
  readonly nudgeAfter?: number | null;
  readonly end?: boolean;
}

export interface CoachPacing {
  /** Delay tap dismissal until the card has been visible this many seconds. */
  readonly armSeconds?: number;
  /** Wait before opening. Once shown, a step stays open even if the hold returns. */
  readonly holdWhile?: () => boolean;
  /** Fallback for blocking steps. A step can disable it with null. */
  readonly escape?: CoachEscape | null;
  /** Extra space in the spotlight and its pointer opening. Default 8 virtual pixels. */
  readonly spotPadding?: number;
}

export interface CoachStep extends CoachPacing {
  readonly id: string;
  readonly text: CoachText;
  /** All geometry is in virtual screen pixels. Read each frame. */
  readonly target?: () => CoachRect | null;
  readonly gesture?: () => CoachGesture | null;
  readonly cardNear?: () => CoachRect | null;
  readonly avoid?: () => readonly CoachRect[];
  /** Intercept new presses outside the spotlight. Tap steps block until release. */
  readonly blocking?: boolean;
  /** Override the presenter's dim opacity. Zero keeps the screen bright. */
  readonly dim?: number;
  /** Omit to wait for the game to call done(). */
  readonly dismissOn?: CoachDismissal;
}

export type CoachEvent =
  | {
      readonly kind: "show" | "hide" | "blocked" | "release" | "cancel";
      readonly step: CoachStep;
    }
  | {
      readonly kind: "dismiss";
      readonly step: CoachStep;
      readonly how: CoachDismissal["kind"];
    };

/** The same geometry drives rendering and pointer filtering. */
export interface CoachFrame {
  readonly step: CoachStep;
  readonly elapsed: number;
  readonly input: CoachInputKind;
  readonly spotlight: CoachRect | null;
  readonly gesture: CoachGesture | null;
  readonly cardNear: CoachRect | null;
  readonly avoid: readonly CoachRect[];
  readonly blocking: boolean;
  readonly released: boolean;
  /** Signed card offset in pixels. Ignore for reduced motion. */
  readonly nudge: number;
}

export interface CoachSessionOptions extends CoachPacing {
  readonly errorBoundary?: ErrorBoundary;
  readonly onEvent?: (event: CoachEvent) => void;
  readonly onFrame?: (frame: CoachFrame | null) => void;
}

function checkPacing(options: CoachPacing): void {
  checkNumber("armSeconds", options.armSeconds ?? 0, 0);
  checkNumber("spotPadding", options.spotPadding ?? 8, 0);
  if (options.escape) {
    checkNumber("releaseAfter", options.escape.releaseAfter, 0);
    checkNumber("nudgeAfter", options.escape.nudgeAfter ?? 0, 0);
  }
}

function checkRect(name: string, rect: CoachRect): void {
  checkNumber(`${name}.x`, rect.x);
  checkNumber(`${name}.y`, rect.y);
  checkNumber(`${name}.width`, rect.width, 0);
  checkNumber(`${name}.height`, rect.height, 0);
}

interface Request {
  step: CoachStep;
  elapsed: number;
  released: boolean;
  nudged: boolean;
  shake: number;
}

/** One transient tutorial card. The game decides which dismissals earn lesson credit. */
export class CoachSession {
  private readonly boundary: ErrorBoundary;
  private current: Request | null = null;
  private visible: CoachFrame | null = null;
  private input: CoachInputKind = "mouse";
  private disposed = false;

  constructor(private readonly options: CoachSessionOptions = {}) {
    checkPacing(options);
    this.boundary = options.errorBoundary ?? new ErrorBoundary(new Logger());
  }

  get active(): CoachStep | null {
    return this.visible?.step ?? null;
  }
  get pending(): CoachStep | null {
    return this.visible ? null : (this.current?.step ?? null);
  }
  get frame(): CoachFrame | null {
    return this.visible;
  }
  get armed(): boolean {
    return (
      !!this.visible &&
      this.visible.elapsed >=
        (this.visible.step.armSeconds ?? this.options.armSeconds ?? 0)
    );
  }

  setInputKind(input: CoachInputKind): void {
    this.input = input;
  }

  /** Replace the card. Swap keeps a single lesson open across two visible cards. */
  show(step: CoachStep, options: { swap?: boolean } = {}): void {
    if (this.disposed)
      throw new Error("CoachSession.show: session is disposed");
    checkId(step.id);
    checkPacing(step);
    checkNumber("dim", step.dim ?? 0, 0, 1);
    if (step.dismissOn?.kind === "timeout")
      checkNumber("timeout seconds", step.dismissOn.seconds, 0);
    const previous = this.current;
    const held = this.held(step);
    if (this.current !== previous || this.disposed) return;
    const request = {
      step,
      elapsed: 0,
      released: false,
      nudged: false,
      shake: 0,
    };
    const frame = held ? null : this.readFrame(request);
    if (this.current !== previous || this.disposed) return;
    const continuous = options.swap && !!this.visible && !held;
    if (this.current && !continuous) {
      this.close(options.swap ? undefined : "cancel");
      // A listener can start a different step or remove the host during teardown.
      if (this.current || this.disposed) return;
    }
    this.current = request;
    if (frame) this.present(request, frame, !continuous);
  }

  /** Give a held step a chance to open, then advance only time spent visible. */
  update(dt: number): void {
    checkNumber("dt", dt, 0);
    const request = this.current;
    if (!request) return;
    if (!this.visible) {
      if (!this.held(request.step) && this.current === request)
        this.present(request, this.readFrame(request), true);
      return;
    }
    checkNumber("elapsed", request.elapsed + dt, 0);
    request.elapsed += dt;
    request.shake = Math.max(0, request.shake - dt);
    if (!this.expire(request)) this.refresh(request);
  }

  /** End an action step, even while queued. */
  done(): void {
    if ((this.current?.step.dismissOn?.kind ?? "action") === "action")
      this.complete();
  }

  /** Credit an early action even on a tap or timed step. */
  complete(): void {
    this.close("action");
  }

  /** Host-driven continue. Tap advancement always respects the arming delay. */
  advance(how: CoachDismissal["kind"] = "tap"): void {
    if (this.visible && (how !== "tap" || this.armed)) this.close(how);
  }

  hide(): void {
    this.close("cancel");
  }

  dispose(): void {
    this.disposed = true;
    this.hide();
  }

  nudge(): void {
    if (this.current && this.visible) this.current.shake = 0.4;
  }

  /** Test only the down edge. A drag already in progress keeps its owner. */
  blocksAt(x: number, y: number): boolean {
    return (
      !!this.visible &&
      dimTakesPointer(this.visible.blocking, this.visible.spotlight, x, y)
    );
  }

  /** Return true if the game must ignore the press. Released tap cards can close without claiming it. */
  press(x: number, y: number): boolean {
    if (!this.visible) return false;
    const { step, spotlight, blocking } = this.visible;
    if (spotlight && inside(spotlight, x, y)) return false;
    if (step.dismissOn?.kind === "tap") this.advance();
    else if (blocking) this.emit({ kind: "blocked", step });
    return blocking;
  }

  private held(step: CoachStep): boolean {
    const hold = step.holdWhile ?? this.options.holdWhile;
    return hold ? call(this.boundary, "holdWhile", hold) : false;
  }

  private emit(event: CoachEvent): void {
    const listener = this.options.onEvent;
    if (listener) call(this.boundary, event.kind, () => listener(event));
  }

  private render(frame: CoachFrame | null): void {
    this.visible = frame;
    const render = this.options.onFrame;
    if (render) call(this.boundary, "onFrame", () => render(frame));
  }

  private refresh(request: Request): void {
    const frame = this.readFrame(request);
    // Geometry belongs to the game. Reading it can close or replace the step.
    if (this.current === request) this.render(frame);
  }

  private present(request: Request, frame: CoachFrame, opening: boolean): void {
    if (this.current !== request) return;
    this.render(frame);
    if (opening && this.current === request)
      this.emit({ kind: "show", step: request.step });
    // A zero timeout or escape also applies to a visible swap.
    if (this.current === request) this.expire(request);
  }

  private close(how?: CoachDismissal["kind"] | "cancel"): void {
    if (!this.current) return;
    const { step } = this.current;
    this.current = null;
    if (this.visible) {
      this.render(null);
      this.emit({ kind: "hide", step });
    }
    if (how === "cancel") this.emit({ kind: "cancel", step });
    else if (how) this.emit({ kind: "dismiss", step, how });
  }

  private expire(request: Request): boolean {
    const { step, elapsed } = request;
    if (
      step.dismissOn?.kind === "timeout" &&
      elapsed >= step.dismissOn.seconds
    ) {
      this.close("timeout");
      return true;
    }
    const escape =
      step.escape === undefined ? this.options.escape : step.escape;
    if (
      !escape ||
      request.released ||
      !(step.blocking || step.dismissOn?.kind === "tap")
    )
      return false;
    const { releaseAfter, nudgeAfter = releaseAfter / 2 } = escape;
    if (!request.nudged && nudgeAfter !== null && elapsed >= nudgeAfter) {
      request.nudged = true;
      this.nudge();
    }
    if (elapsed < releaseAfter) return false;
    request.released = true;
    if (!escape.end) this.refresh(request);
    if (this.current === request) this.emit({ kind: "release", step });
    if (escape.end && this.current === request) this.close("timeout");
    return true;
  }

  private readFrame(request: Request): CoachFrame {
    const { step, elapsed, released, shake } = request;
    const target = step.target
      ? call(this.boundary, "target", step.target)
      : null;
    const cardNear = step.cardNear
      ? call(this.boundary, "cardNear", step.cardNear)
      : null;
    const avoid = step.avoid ? call(this.boundary, "avoid", step.avoid) : [];
    const gesture = step.gesture
      ? call(this.boundary, "gesture", step.gesture)
      : null;
    if (cardNear) checkRect("cardNear", cardNear);
    for (const rect of avoid) checkRect("avoid", rect);
    if (target) checkRect("target", target);
    if (gesture)
      for (const point of pathPoints(gesture)) {
        checkNumber("gesture.x", point.x);
        checkNumber("gesture.y", point.y);
      }
    const spotlight = target
      ? growRect(target, step.spotPadding ?? this.options.spotPadding ?? 8)
      : null;
    if (spotlight) checkRect("spotlight", spotlight);
    return {
      step,
      elapsed,
      released,
      spotlight,
      cardNear,
      avoid,
      gesture,
      input: this.input,
      blocking:
        !released && (!!step.blocking || step.dismissOn?.kind === "tap"),
      nudge: Math.sin(shake * 90) * 8 * (shake / 0.4),
    };
  }
}
