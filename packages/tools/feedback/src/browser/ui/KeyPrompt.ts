import { parseKey } from "../../shared/keyStore.js";
import { CSS } from "./styles.js";

export interface KeyPromptActions {
  /** Resolves when the server accepts the key; rejects with a user-facing error otherwise. */
  verify(key: string): Promise<void>;
  /** Stores an accepted key. */
  accept(key: string): void;
  /** Present only when a key is stored. */
  forget?: () => void;
  closed?: () => void;
}

/** Modal dialog that asks for a hosted server's access key. */
export class KeyPrompt {
  readonly dialog = document.createElement("dialog");
  // Without a key no panel is mounted, so the prompt brings its own styles.
  private readonly style = document.createElement("style");
  private verifying: AbortController | undefined;
  private done = false;
  constructor(
    private readonly actions: KeyPromptActions,
    message?: string,
  ) {
    const dialog = this.dialog;
    this.style.textContent = CSS;
    document.head.append(this.style);
    dialog.className = "yage-feedback yage-feedback-touch yage-feedback-key";
    dialog.setAttribute("aria-label", "Feedback access key");
    dialog.innerHTML = `<form method="dialog"><h2>Feedback access key</h2>
      <p>Enter the key for this feedback server. It is remembered on this device.</p>
      <label>Access key<input type="password" name="key" autocomplete="off" autocapitalize="off" spellcheck="false" required></label>
      <p class="status" role="status"></p>
      <div class="actions"><button type="submit" data-save>Save key</button><button type="button" data-forget hidden>Forget key</button><button type="button" data-cancel>Cancel</button></div></form>`;
    const query = <T extends Element>(selector: string): T => {
      const element = dialog.querySelector<T>(selector);
      if (!element) throw new Error(`Feedback UI element missing: ${selector}`);
      return element;
    };
    const form = query<HTMLFormElement>("form");
    const input = query<HTMLInputElement>("input");
    const status = query<HTMLElement>(".status");
    const save = query<HTMLButtonElement>("[data-save]");
    const forget = query<HTMLButtonElement>("[data-forget]");
    status.textContent = message ?? "";
    if (actions.forget) {
      const remove = actions.forget;
      forget.hidden = false;
      forget.onclick = () => {
        remove();
        this.close();
      };
    }
    query<HTMLButtonElement>("[data-cancel]").onclick = () => this.close();
    dialog.oncancel = (event) => {
      event.preventDefault();
      this.close();
    };
    form.onsubmit = (event) => {
      event.preventDefault();
      const key = parseKey(input.value);
      if (!key) {
        status.textContent =
          "Enter the key: printable characters without spaces.";
        return;
      }
      const abort = new AbortController();
      this.verifying = abort;
      save.disabled = true;
      status.textContent = "Checking key…";
      actions.verify(key).then(
        () => {
          if (abort.signal.aborted) return;
          actions.accept(key);
          this.close();
        },
        (error: unknown) => {
          if (abort.signal.aborted) return;
          save.disabled = false;
          status.textContent =
            error instanceof Error ? error.message : String(error);
        },
      );
    };
    // Keep typing and taps from reaching the game's input listeners.
    for (const type of [
      "keydown",
      "keyup",
      "pointerdown",
      "pointerup",
      "pointermove",
      "mousedown",
      "mouseup",
      "click",
      "wheel",
    ])
      dialog.addEventListener(type, (event) => event.stopPropagation());
    document.body.append(dialog);
    dialog.showModal();
    input.focus();
  }
  get open(): boolean {
    return !this.done;
  }
  close(): void {
    if (this.done) return;
    this.done = true;
    this.verifying?.abort();
    if (this.dialog.open) this.dialog.close();
    this.dialog.remove();
    this.style.remove();
    this.actions.closed?.();
  }
}
