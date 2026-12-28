import {
  Component,
  ErrorBoundaryKey,
  LoggerKey,
  isDev,
  defineEvent,
  type Entity,
} from "@yagejs/core";
import { InputManagerKey } from "@yagejs/input";
import { coachControls, type InputBinding } from "./controls.js";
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

export interface CoachControllerOptions extends CoachPacing {
  readonly presenter?: CoachPresenter;
  /** Omit for pointers and the coach-continue action. Set null for manual input. */
  readonly input?: InputBinding | null;
  /** Receives events even on host destruction, when entity events no longer fire. */
  readonly onEvent?: (event: CoachEvent) => void;
}

/** One enabled lifetime owns one step session. The game's lesson progress can outlive it. */
export class CoachController extends Component {
  static inspectExclude = ["options", "instance", "binding"];
  private instance: CoachSession | undefined;
  private binding: InputBinding | undefined;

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
      input = coachControls(),
      onEvent,
      ...pacing
    } = this.options;
    // Check the required service before a presenter can spawn its overlay.
    const manager = input ? this.use(InputManagerKey) : undefined;
    if (manager && input && isDev()) {
      const names = call(
        boundary,
        "input.actionNames",
        () => input.actionNames?.() ?? [],
      );
      if (names.length && !names.some((name) => manager.hasAction(name))) {
        this.context
          .tryResolve(LoggerKey)
          ?.warn(
            "coach",
            `Unmapped Coach actions (${names.join(", ")}). Include COACH_ACTION_MAP or supply a mapped action to coachControls().`,
          );
      }
    }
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
    if (input && manager && this.instance === session) {
      const isInteractive = () =>
        this.instance === session &&
        this.entity.isActive &&
        !this.scene.isPaused;
      call(boundary, "input.bind", () =>
        input.bind(manager, session, isInteractive),
      );
      // A custom binding can synchronously disable or remove this component.
      if (this.instance === session) this.binding = input;
      else call(boundary, "input.dispose", () => input.dispose());
    }
  }

  update(dt: number): void {
    const session = this.instance;
    const binding = this.binding;
    if (binding && this.entity.isActive && !this.scene.isPaused)
      call(this.use(ErrorBoundaryKey), "input.poll", () => binding.poll());
    if (this.instance === session) session?.update(dt);
  }

  onDisable(): void {
    const boundary = this.use(ErrorBoundaryKey);
    const binding = this.binding;
    const session = this.instance;
    this.binding = undefined;
    this.instance = undefined;
    if (binding) call(boundary, "input.dispose", () => binding.dispose());
    session?.dispose();
    call(boundary, "presenter.dispose", () =>
      this.options.presenter?.dispose(),
    );
  }
}
