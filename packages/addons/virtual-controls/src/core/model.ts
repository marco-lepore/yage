import { LEAVE_SLOP, VirtualButton } from "./button.js";
import {
  normalizeControlsConfig,
  resolveButtonLayouts,
  resolveStickLayout,
} from "./layout.js";
import { VirtualStick } from "./stick.js";
import type {
  ClusterCorner,
  ControlPlacement,
  Point,
  ViewportRect,
  VirtualControlsConfig,
} from "./types.js";

/** Whether the player let go or the control lost its pointer. */
export type VirtualControlReleaseReason = "player" | "cancel";

/**
 * Observation hooks the host wires up (the component mirrors these onto the
 * `InputManager` and re-emits them as entity events). `onStickMove` fires on
 * every pointer move while engaged — and once per engaged stick on a
 * viewport change — so mirror work must be cheap per call.
 */
export interface VirtualControlsModelCallbacks {
  onStickEngage?(stick: VirtualStick): void;
  onStickMove?(stick: VirtualStick): void;
  onStickRelease?(
    stick: VirtualStick,
    reason: VirtualControlReleaseReason,
  ): void;
  onButtonPress?(button: VirtualButton): void;
  onButtonRelease?(
    button: VirtualButton,
    reason: VirtualControlReleaseReason,
  ): void;
  /**
   * Gate a `pressOnEnter` slide-in. On a roll from another button in this
   * model, the host has already claimed the pointer for these controls.
   * Without this callback all slide-ins are allowed.
   */
  canClaim?(pointerId: number, rolling: boolean): boolean;
}

/**
 * Headless aggregate of every control plus the multi-touch routing between
 * them: each pointer owns at most one control, buttons claim before sticks
 * (they're smaller and may sit inside a stick zone), and unclaimed down
 * pointers are tracked so `pressOnEnter` buttons can catch a thumb roll.
 *
 * The host feeds it pointer events in virtual px and a viewport rect;
 * `pointerDown` / `pointerMove` return `true` when that event claimed the
 * pointer, so the host can mark it consumed exactly once.
 */
export class VirtualControlsModel {
  readonly sticks: readonly VirtualStick[];
  readonly buttons: readonly VirtualButton[];

  private readonly cluster: ControlPlacement | ClusterCorner | undefined;
  private readonly cb: VirtualControlsModelCallbacks;
  private readonly owners = new Map<number, VirtualStick | VirtualButton>();
  private readonly pendingEnter = new Map<number, "stray" | "roll">();
  /** Last position per OWNING pointer — replayed on viewport changes so an
   *  engaged control re-evaluates against its new geometry. */
  private readonly ownerPos = new Map<number, Point>();
  private readonly wantsEnterTracking: boolean;
  private _viewport: ViewportRect = { x: 0, y: 0, width: 800, height: 600 };

  constructor(
    config: VirtualControlsConfig,
    callbacks: VirtualControlsModelCallbacks = {},
  ) {
    const norm = normalizeControlsConfig(config);
    this.sticks = norm.sticks.map((c) => new VirtualStick(c));
    this.buttons = norm.buttons.map((c) => new VirtualButton(c));
    this.cluster = norm.cluster;
    this.cb = callbacks;
    this.wantsEnterTracking = this.buttons.some((b) => b.config.pressOnEnter);
    this.applyLayout();
  }

  get viewport(): ViewportRect {
    return this._viewport;
  }

  /** Re-resolve all control geometry against a new viewport rect. */
  setViewport(rect: ViewportRect): void {
    for (const name of ["x", "y", "width", "height"] as const) {
      const value = rect[name];
      if (!Number.isFinite(value)) {
        throw new Error(
          `VirtualControlsModel.setViewport(): ${name} must be finite, got ${value}.`,
        );
      }
    }
    if (rect.width <= 0 || rect.height <= 0) {
      throw new Error(
        `VirtualControlsModel.setViewport(): width and height must be > 0, got ${rect.width}×${rect.height}.`,
      );
    }
    const v = this._viewport;
    if (
      v.x === rect.x &&
      v.y === rect.y &&
      v.width === rect.width &&
      v.height === rect.height
    ) {
      return;
    }
    this._viewport = rect;
    this.applyLayout();
  }

  /** First stick, or the one with the given id. */
  stick(id?: string): VirtualStick | undefined {
    if (id === undefined) return this.sticks[0];
    return this.sticks.find((s) => s.id === id);
  }

  button(id: string): VirtualButton | undefined {
    return this.buttons.find((b) => b.id === id);
  }

  /**
   * Show or hide one button without changing its layout slot. Hiding a held
   * button releases its pointer before returning.
   */
  setButtonVisible(id: string, visible: boolean): void {
    const button = this.requireButton(id);
    if (button.visible === visible) return;
    button.setVisible(visible);
    if (!visible) this.releaseButtonForStateChange(button);
  }

  /**
   * Enable or disable one button. Disabling a held button releases its
   * pointer before returning.
   */
  setButtonEnabled(id: string, enabled: boolean): void {
    const button = this.requireButton(id);
    if (button.enabled === enabled) return;
    button.setEnabled(enabled);
    if (!enabled) this.releaseButtonForStateChange(button);
  }

  /**
   * Route a pointer press. Returns `true` when a control claimed the pointer
   * (the host should consume it so the press stays out of gameplay actions).
   */
  pointerDown(id: number, x: number, y: number): boolean {
    if (this.owners.has(id)) return false;
    for (const b of this.buttons) {
      if (b.visible && b.enabled && !b.pressed && b.hitTest(x, y)) {
        this.claim(id, b, x, y);
        b.press(id);
        this.cb.onButtonPress?.(b);
        return true;
      }
    }
    if (this.engageStick(id, x, y)) return true;
    if (this.wantsEnterTracking) this.pendingEnter.set(id, "stray");
    return false;
  }

  /** Engage an idle stick from a held touch, without pressing a button. */
  adoptStick(id: number, x: number, y: number): boolean {
    if (
      this.owners.has(id) ||
      this.buttons.some((b) => b.visible && b.hitTest(x, y))
    )
      return false;
    return this.engageStick(id, x, y);
  }

  private engageStick(id: number, x: number, y: number): boolean {
    for (const s of this.sticks) {
      if (!s.active && s.hitTest(x, y)) {
        this.claim(id, s, x, y);
        s.engage(id, x, y);
        this.cb.onStickEngage?.(s);
        return true;
      }
    }
    return false;
  }

  /**
   * Route a pointer move. Returns `true` when the move claimed the pointer —
   * only possible via a `pressOnEnter` button catching a slide-in.
   */
  pointerMove(id: number, x: number, y: number): boolean {
    const owner = this.owners.get(id);
    if (owner instanceof VirtualStick) {
      this.ownerPos.set(id, { x, y });
      owner.move(x, y);
      this.cb.onStickMove?.(owner);
      return false;
    }
    if (owner instanceof VirtualButton) {
      this.ownerPos.set(id, { x, y });
      if (!owner.config.releaseOnLeave || owner.hitTest(x, y, LEAVE_SLOP)) {
        return false;
      }
      // A single move can both leave one button and reach the next.
      this.leaveButton(id, "player");
    }
    const pending = this.pendingEnter.get(id);
    if (!pending) return false;
    for (const b of this.buttons) {
      if (
        b.visible &&
        b.enabled &&
        b.config.pressOnEnter &&
        !b.pressed &&
        b.hitTest(x, y)
      ) {
        if (this.cb.canClaim && !this.cb.canClaim(id, pending === "roll"))
          return false;
        this.claim(id, b, x, y);
        b.press(id);
        this.cb.onButtonPress?.(b);
        return true;
      }
    }
    return false;
  }

  /** Route a pointer lift, or pass `"cancel"` when the gesture was interrupted. */
  pointerUp(id: number, reason: VirtualControlReleaseReason = "player"): void {
    this.pendingEnter.delete(id);
    this.releaseOwner(id, reason);
  }

  private releaseOwner(id: number, reason: VirtualControlReleaseReason): void {
    const owner = this.owners.get(id);
    if (!owner) return;
    this.owners.delete(id);
    this.ownerPos.delete(id);
    owner.release();
    if (owner instanceof VirtualStick) {
      this.cb.onStickRelease?.(owner, reason);
    } else {
      this.cb.onButtonRelease?.(owner, reason);
    }
  }

  /**
   * Release every engaged control (fires the release callbacks, so mirrored
   * actions and axes reset). Used when the overlay hides or is destroyed.
   */
  releaseAll(): void {
    for (const id of [...this.owners.keys()]) {
      this.pointerUp(id, "cancel");
    }
    this.pendingEnter.clear();
  }

  private applyLayout(): void {
    for (const s of this.sticks) {
      s.setLayout(resolveStickLayout(s.config, this._viewport));
    }
    const layouts = resolveButtonLayouts(
      this.buttons.map((b) => b.config),
      this.cluster,
      this._viewport,
    );
    this.buttons.forEach((b, i) => {
      const layout = layouts[i];
      if (layout) b.setLayout(layout);
    });
    // Mid-gesture relayout (rotation, resize, fit change): a stationary
    // finger emits no pointermove, so replay each owner's last position
    // against the new geometry — sticks recompute deflection (and the host
    // re-mirrors via onStickMove), buttons re-run the leave test.
    for (const [id, pos] of this.ownerPos) {
      const owner = this.owners.get(id);
      if (owner instanceof VirtualStick) {
        owner.move(pos.x, pos.y);
        this.cb.onStickMove?.(owner);
      } else if (owner instanceof VirtualButton) {
        if (
          owner.config.releaseOnLeave &&
          !owner.hitTest(pos.x, pos.y, LEAVE_SLOP)
        ) {
          this.leaveButton(id, "cancel");
        }
      }
    }
  }

  /** Take ownership of a pointer and remember where it last was. */
  private claim(
    id: number,
    control: VirtualStick | VirtualButton,
    x: number,
    y: number,
  ): void {
    this.pendingEnter.delete(id);
    this.owners.set(id, control);
    this.ownerPos.set(id, { x, y });
  }

  /** Leaving a button keeps the same finger eligible for a roll until lift. */
  private leaveButton(id: number, reason: VirtualControlReleaseReason): void {
    if (this.wantsEnterTracking) this.pendingEnter.set(id, "roll");
    this.releaseOwner(id, reason);
  }

  private releaseButtonForStateChange(button: VirtualButton): void {
    const pointerId = button.pointerId;
    if (pointerId === null) return;
    this.pointerUp(pointerId, "cancel");
  }

  private requireButton(id: string): VirtualButton {
    const button = this.button(id);
    if (!button) {
      throw new Error(`VirtualControls: unknown button id "${id}".`);
    }
    return button;
  }
}
