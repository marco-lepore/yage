import {
  Component,
  ErrorBoundaryKey,
  defineEvent,
  type Entity,
} from "@yagejs/core";
import { InputManagerKey } from "@yagejs/input";
import { call } from "./core/checks.js";
import {
  CoachSession,
  type CoachEvent,
  type CoachFrame,
  type CoachPacing,
} from "./core/CoachSession.js";

export const CoachStepEvent = defineEvent<CoachEvent>("coach:step");

export interface CoachPresenter {
  mount(host: Entity): void;
  /** Null clears the overlay and releases hit targets. */
  render(frame: CoachFrame | null): void;
  dispose(): void;
}

/** Subscribe for the enabled lifetime of the controller. Return the unsubscribe function. */
export type CoachInputBinding = (
  host: Entity,
  session: CoachSession,
) => () => void;

export interface CoachControllerOptions extends CoachPacing {
  readonly presenter?: CoachPresenter;
  /** Omit for mouse, touch, Enter and gamepad A. Set null for manual input. */
  readonly input?: CoachInputBinding | null;
  /** Receives events even on host destruction, when entity events no longer fire. */
  readonly onEvent?: (event: CoachEvent) => void;
}

/** Use the engine's pointer ownership and key edges. Only tap steps accept a continue key. */
export const coachControls: CoachInputBinding = (host, session) => {
  const input = host.scene.use(InputManagerKey);
  const live = (): boolean => host.isActive && !host.scene.isPaused;
  if (
    typeof window !== "undefined" &&
    window.matchMedia?.("(pointer: coarse)").matches
  )
    session.setInputKind("touch");
  const offPointer = input.onPointerDown(
    ({ id, type, screenPos: { x, y } }) => {
      if (!live()) return;
      session.setInputKind(type === "touch" ? "touch" : "mouse");
      if (input.isPointerConsumed(id)) return;
      // Claim before dismissal can remove the host. A released card just observes.
      if (session.blocksAt(x, y)) input.consumePointer(id);
      session.press(x, y);
    },
  );
  const offKey = input.onKeyDown("*", (code) => {
    if (!live() || code.startsWith("Mouse")) return;
    session.setInputKind(code.startsWith("Gamepad") ? "gamepad" : "keyboard");
    if (
      (code === "Enter" || code === "GamepadA") &&
      session.active?.dismissOn?.kind === "tap"
    )
      session.advance();
  });
  return () => {
    offPointer();
    offKey();
  };
};

/** One enabled lifetime owns one step session. The game's lesson progress can outlive it. */
export class CoachController extends Component {
  static inspectExclude = ["options", "instance", "unbind"];
  private instance: CoachSession | undefined;
  private unbind: (() => void) | undefined;

  constructor(private readonly options: CoachControllerOptions = {}) {
    super();
  }

  get session(): CoachSession {
    if (!this.instance)
      throw new Error("CoachController.session: requires an enabled host");
    return this.instance;
  }

  onEnable(): void {
    const boundary = this.use(ErrorBoundaryKey);
    const {
      presenter,
      input = coachControls,
      onEvent,
      ...pacing
    } = this.options;
    // Check the required service before a presenter can spawn its overlay.
    if (input === coachControls) this.use(InputManagerKey);
    const session = new CoachSession({
      ...pacing,
      errorBoundary: boundary,
      onFrame: (frame) => presenter?.render(frame),
      onEvent: (event) => {
        if (onEvent) call(boundary, "onEvent", () => onEvent(event));
        this.entity.emit(CoachStepEvent, event);
      },
    });
    this.instance = session;
    if (presenter)
      call(boundary, "presenter.mount", () => presenter.mount(this.entity));
    if (input && this.instance === session) {
      const unbind = call(boundary, "input.bind", () =>
        input(this.entity, session),
      );
      // A custom binding can synchronously disable or remove this component.
      if (this.instance === session) this.unbind = unbind;
      else call(boundary, "input.dispose", unbind);
    }
  }

  update(dt: number): void {
    this.instance?.update(dt);
  }

  onDisable(): void {
    const boundary = this.use(ErrorBoundaryKey);
    const unbind = this.unbind;
    const session = this.instance;
    this.unbind = undefined;
    this.instance = undefined;
    if (unbind) call(boundary, "input.dispose", unbind);
    session?.dispose();
    call(boundary, "presenter.dispose", () =>
      this.options.presenter?.dispose(),
    );
  }
}
