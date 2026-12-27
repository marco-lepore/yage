export { createCoach } from "./core/lessons.js";
export type { Coach, CoachOptions, Lesson } from "./core/lessons.js";
export { CoachSession } from "./core/CoachSession.js";
export type {
  CoachDismissal,
  CoachEscape,
  CoachEvent,
  CoachFrame,
  CoachPacing,
  CoachSessionOptions,
  CoachStep,
} from "./core/CoachSession.js";
export {
  coachGestureBounds,
  coachGesturePose,
  placeCoachCard,
  cardLines as coachCardLines,
} from "./core/layout.js";
export type {
  CoachCardPlacement,
  CoachCardSide,
  CoachGesture,
  CoachGesturePose,
  CoachInputKind,
  CoachInsets,
  CoachRect,
  CoachText,
} from "./core/layout.js";
export {
  COACH_ACTION_MAP,
  coachControls,
  type InputBinding,
} from "./controls.js";
export { CoachController, CoachStepEvent } from "./CoachController.js";
export type {
  CoachControllerOptions,
  CoachPresenter,
} from "./CoachController.js";
