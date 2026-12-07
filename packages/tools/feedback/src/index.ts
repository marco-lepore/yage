export { FeedbackPlugin } from "./browser/FeedbackPlugin.js";
export { hasFeedbackKey, promptFeedbackKey } from "./browser/access.js";
export type { FeedbackKeyOptions } from "./browser/access.js";
export type {
  FeedbackOptions,
  FeedbackHostedOptions,
} from "./browser/FeedbackPlugin.js";
export type {
  AuthoredComment,
  FeedbackStatus,
  FeedbackAction,
  FeedbackTransition,
  FeedbackHistoryEntry,
  FeedbackCapture,
  FeedbackComment,
  FeedbackDetail,
  FeedbackEntity,
  FeedbackTarget,
  Json,
  Rect,
} from "./shared/protocol.js";
export type {
  FeedbackShortcut,
  FeedbackShortcuts,
} from "./shared/shortcuts.js";
