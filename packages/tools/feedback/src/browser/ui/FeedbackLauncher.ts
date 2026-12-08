import { shortcutLabel, shortcutActions } from "../../shared/shortcuts.js";
import type { ResolvedFeedbackShortcuts } from "../../shared/shortcuts.js";
import { touchQuery } from "./touch.js";

export interface FeedbackLauncherActions {
  open(): void;
  toggleFreeze(): boolean;
  canStep(): boolean;
  step(frames: 1 | 10): void;
}

/** Present when the plugin keeps an access key for a hosted server. */
export interface FeedbackLauncherAccess {
  changeKey(): void;
}

const CORNERS = ["bottom-right", "bottom-left", "top-left", "top-right"];
const CORNER_STORAGE = "yage-feedback-corner";

/** Compact DOM controls and shortcuts; no engine or network access. */
export class FeedbackLauncher {
  readonly element = document.createElement("nav");
  private readonly feedback = document.createElement("button");
  private readonly freeze = document.createElement("button");
  private readonly stepFrame = document.createElement("button");
  private readonly stepTenFrames = document.createElement("button");
  private readonly timer: number;
  private readonly controls = document.createElement("div");
  private readonly bar = document.createElement("div");
  private readonly toggleButton = document.createElement("button");
  private readonly extras: HTMLButtonElement[] = [];
  private readonly move = document.createElement("button");
  private readonly query = touchQuery();
  private readonly layout = (): void => {
    const touch = this.query?.matches ?? false;
    this.element.classList.toggle("yage-feedback-touch", touch);
    if (touch) {
      // Folded panel; Freeze / resume stays one tap away beside the toggle.
      this.controls.replaceChildren(
        this.feedback,
        this.stepFrame,
        this.stepTenFrames,
        ...this.extras,
        this.move,
      );
      this.bar.replaceChildren(this.freeze, this.toggleButton);
      this.element.replaceChildren(this.controls, this.bar);
      this.expanded(false);
    } else
      this.element.replaceChildren(
        this.feedback,
        this.freeze,
        this.stepFrame,
        this.stepTenFrames,
        ...this.extras,
      );
  };
  private readonly sync = (): void => {
    const disabled =
      !!document.querySelector("dialog[open]") || !this.actions.canStep();
    this.stepFrame.disabled = disabled;
    this.stepTenFrames.disabled = disabled;
  };
  private readonly consumed = new Set<string>();
  private readonly blur = (): void => {
    this.consumed.clear();
  };
  private readonly keyboard = (event: KeyboardEvent): void => {
    if (this.consumed.has(event.code)) {
      event.preventDefault();
      event.stopImmediatePropagation();
      if (event.type === "keyup") this.consumed.delete(event.code);
      return;
    }
    if (
      event.type !== "keydown" ||
      event.repeat ||
      event.isComposing ||
      document.querySelector("dialog[open]") ||
      (event.target instanceof HTMLElement &&
        (event.target.isContentEditable ||
          ["INPUT", "TEXTAREA", "SELECT"].includes(event.target.tagName)))
    )
      return;
    const action = shortcutActions.find((key) => {
      const binding = this.shortcuts[key];
      return (
        binding &&
        event.code === binding.code &&
        event.ctrlKey === binding.ctrl &&
        event.altKey === binding.alt &&
        event.shiftKey === binding.shift &&
        event.metaKey === binding.meta
      );
    });
    if (!action) return;
    this.consumed.add(event.code);
    event.preventDefault();
    event.stopImmediatePropagation();
    if (action === "feedback") this.actions.open();
    else if (action === "freeze") this.toggle();
    else if (this.actions.canStep()) this.step(action === "stepFrame" ? 1 : 10);
  };
  constructor(
    private readonly actions: FeedbackLauncherActions,
    private readonly shortcuts: ResolvedFeedbackShortcuts,
    galleryUrl?: string | (() => string),
    access?: FeedbackLauncherAccess,
  ) {
    this.element.className = "yage-feedback-launch";
    this.element.setAttribute("aria-label", "Feedback controls");
    this.feedback.textContent = "Leave feedback";
    const feedbackKey = shortcutLabel(shortcuts.feedback);
    this.feedback.title = feedbackKey
      ? `Leave feedback (${feedbackKey})`
      : "Leave feedback";
    this.freeze.textContent = "Freeze / resume";
    const freezeKey = shortcutLabel(shortcuts.freeze);
    this.freeze.title = freezeKey
      ? `Freeze / resume (${freezeKey})`
      : "Freeze / resume";
    this.feedback.onclick = () => this.actions.open();
    this.freeze.onclick = () => this.toggle();
    this.stepFrame.textContent = "+1 frame";
    this.stepTenFrames.textContent = "+10 frames";
    for (const [button, binding] of [
      [this.stepFrame, shortcuts.stepFrame],
      [this.stepTenFrames, shortcuts.stepTenFrames],
    ] as const) {
      const label = shortcutLabel(binding);
      button.title = label
        ? `${button.textContent} (${label})`
        : (button.textContent ?? "");
    }
    this.stepFrame.onclick = () => this.step(1);
    this.stepTenFrames.onclick = () => this.step(10);
    if (galleryUrl) {
      const gallery = document.createElement("button");
      gallery.textContent = "Feedback gallery";
      gallery.onclick = () => {
        window.open(
          typeof galleryUrl === "string" ? galleryUrl : galleryUrl(),
          "_blank",
          "noopener,noreferrer",
        );
      };
      this.extras.push(gallery);
    }
    if (access) {
      const key = document.createElement("button");
      key.textContent = "Access key";
      key.onclick = () => access.changeKey();
      this.extras.push(key);
    }
    this.folding();
    this.layout();
    this.query?.addEventListener("change", this.layout);
    for (const type of [
      "keydown",
      "keyup",
      "pointerdown",
      "pointerup",
      "click",
    ])
      this.element.addEventListener(type, (event) => event.stopPropagation());
    window.addEventListener("keydown", this.keyboard, true);
    window.addEventListener("keyup", this.keyboard, true);
    window.addEventListener("blur", this.blur);
    document.body.append(this.element);
    this.sync();
    // Query the host because other debug tools can change clock ownership.
    this.timer = window.setInterval(this.sync, 200);
  }
  /** The toggle and Move used by the touch layout. */
  private folding(): void {
    this.controls.className = "controls";
    this.bar.className = "bar";
    this.toggleButton.className = "toggle";
    this.toggleButton.onclick = () => this.expanded(this.controls.hidden);
    this.move.textContent = "Move";
    this.move.title = "Move these controls to the next corner";
    let corner = CORNERS[0]!;
    try {
      const stored = localStorage.getItem(CORNER_STORAGE);
      if (stored && CORNERS.includes(stored)) corner = stored;
    } catch {
      // Default corner.
    }
    this.element.dataset["corner"] = corner;
    this.move.onclick = () => {
      corner = CORNERS[(CORNERS.indexOf(corner) + 1) % CORNERS.length]!;
      this.element.dataset["corner"] = corner;
      try {
        localStorage.setItem(CORNER_STORAGE, corner);
      } catch {
        // The corner lasts until reload.
      }
    };
  }
  private expanded(open: boolean): void {
    this.controls.hidden = !open;
    this.toggleButton.setAttribute("aria-expanded", String(open));
    this.toggleButton.textContent = open ? "Close" : "Feedback";
  }
  private toggle(): void {
    try {
      this.freeze.setAttribute(
        "aria-pressed",
        String(this.actions.toggleFreeze()),
      );
      this.reset();
    } catch (error) {
      this.error(error);
    }
  }
  private step(frames: 1 | 10): void {
    try {
      if (document.querySelector("dialog[open]")) return;
      this.actions.step(frames);
      this.reset();
    } catch (error) {
      this.error(error);
    }
    this.sync();
  }
  error(error: unknown): void {
    if (this.element.classList.contains("yage-feedback-touch"))
      this.expanded(true);
    this.feedback.textContent =
      error instanceof Error ? error.message : String(error);
  }
  reset(): void {
    this.feedback.textContent = "Leave feedback";
    this.sync();
  }
  focus(): void {
    this.feedback.focus();
  }
  destroy(): void {
    window.removeEventListener("keydown", this.keyboard, true);
    window.removeEventListener("keyup", this.keyboard, true);
    window.removeEventListener("blur", this.blur);
    this.query?.removeEventListener("change", this.layout);
    this.consumed.clear();
    window.clearInterval(this.timer);
    this.element.remove();
  }
}
