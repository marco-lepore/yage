import { resolveShortcuts } from "../shared/shortcuts.js";
import type {
  FeedbackShortcuts,
  ResolvedFeedbackShortcuts,
} from "../shared/shortcuts.js";
import type { EngineContext, Plugin } from "@yagejs/core";
import type { Json } from "../shared/protocol.js";
import { FeedbackClient } from "../client/FeedbackClient.js";
import { FeedbackSession } from "./session/FeedbackSession.js";
import { RuntimeFeedbackHost } from "./runtime/RuntimeFeedbackHost.js";
import { FeedbackPanel } from "./ui/FeedbackPanel.js";
import { KeyPrompt } from "./ui/KeyPrompt.js";
import {
  createKeyStore,
  takeFragmentKey,
  KEY_FRAGMENT,
} from "../shared/keyStore.js";
import type { KeyStore } from "../shared/keyStore.js";
import { FeedbackRequestError } from "../shared/errors.js";

/** A deployed build saving to a hosted feedback server that needs an access key. */
export interface FeedbackHostedOptions {
  /**
   * Read the key from `#yage-feedback-key=KEY` in the page address once, then
   * remove it from the address bar. Defaults to true.
   */
  keyFromUrl?: boolean;
}

export interface FeedbackOptions {
  /** Use the same debug flag supplied to Engine. Disabled plugins mount no UI. */
  enabled: boolean;
  /** Full API base URL. Defaults to dev-server metadata, then localhost:5212. Required with `hosted`. */
  server?: string;
  /**
   * The server is hosted and needs an access key. Without a key on this
   * device the plugin shows nothing; the game opens the key prompt with
   * `promptKey()` or `open()`. Controls are sized for touch.
   */
  hosted?: boolean | FeedbackHostedOptions;
  /** Defaults to F8/F9 for feedback/freeze and F10/Shift+F10 for stepping. Override individual bindings or pass false to disable all. */
  shortcuts?: boolean | FeedbackShortcuts;
  context?: () => Json;
}
/** Composes the runtime adapter, session, transport, and DOM interface. */
export class FeedbackPlugin implements Plugin {
  readonly name = "feedback";
  readonly version = "0.0.0";
  readonly dependencies = ["renderer", "debug"] as const;
  private context: EngineContext | undefined;
  private panel: FeedbackPanel | undefined;
  private session: FeedbackSession | undefined;
  private prompt: KeyPrompt | undefined;
  private readonly client: FeedbackClient;
  private readonly shortcuts: ResolvedFeedbackShortcuts;
  private readonly keys: KeyStore | undefined;
  constructor(private readonly options: FeedbackOptions) {
    this.shortcuts = resolveShortcuts(options.shortcuts);
    if (options.hosted && options.server === undefined)
      throw new Error(
        "FeedbackPlugin: hosted requires server, the hosted API URL such as https://feedback.example.com/.",
      );
    const configured =
      typeof document === "undefined"
        ? undefined
        : document.querySelector<HTMLMetaElement>(
            'meta[name="yage-feedback-server"]',
          )?.content;
    this.client = new FeedbackClient(
      options.server ??
        (configured ? new URL(configured, location.href).href : undefined),
      { key: () => this.keys?.get() },
    );
    if (options.hosted) {
      this.keys = createKeyStore(this.client.server);
      const fromUrl =
        options.hosted === true || options.hosted.keyFromUrl !== false;
      const key =
        fromUrl && typeof location !== "undefined"
          ? takeFragmentKey()
          : undefined;
      if (key) this.keys.set(key);
    }
  }
  /** Hosted mode: true when this device remembers an access key. */
  get hasKey(): boolean {
    return this.keys?.get() !== undefined;
  }
  install(context: EngineContext): void {
    this.context = context;
  }
  onStart(): void {
    if (!this.options.enabled || !this.context) return;
    const host = new RuntimeFeedbackHost(this.context, this.options.context);
    this.session = new FeedbackSession(host, this.client);
    if (!this.keys || this.hasKey) this.mount();
  }
  /**
   * Opens comment mode. In hosted mode without a key, opens the key prompt
   * first. Does nothing when the plugin is disabled.
   */
  open(): void {
    if (!this.started()) return;
    if (this.keys && !this.hasKey) this.askKey(() => this.panel?.open());
    else this.panel?.open();
  }
  /**
   * Hosted mode: asks for the access key, for example from the game's own
   * menu on a device without a keyboard. Does nothing when disabled.
   */
  promptKey(): void {
    if (!this.keys)
      throw new Error(
        "FeedbackPlugin.promptKey: the plugin is not in hosted mode; set hosted: true.",
      );
    if (this.started()) this.askKey();
  }
  private askKey(then?: () => void): void {
    const keys = this.keys;
    if (!keys || this.prompt?.open) return;
    this.prompt = new KeyPrompt(
      {
        verify: async (key) => {
          const probe = new FeedbackClient(this.client.server, {
            key: () => key,
          });
          try {
            await probe.list();
          } catch (error) {
            if (error instanceof FeedbackRequestError && error.unauthorized)
              throw new Error("The feedback server rejected this key.", {
                cause: error,
              });
            throw new Error(
              `Could not reach the feedback server: ${error instanceof Error ? error.message : String(error)}`,
              { cause: error },
            );
          }
        },
        accept: (key) => {
          keys.set(key);
          this.mount();
          then?.();
        },
        ...(this.hasKey ? { forget: () => this.forgetKey() } : {}),
        closed: () => {
          this.prompt = undefined;
        },
      },
      this.panel?.isOpen
        ? "The draft is kept. Saving retries with the new key."
        : undefined,
    );
  }
  /** Hosted mode: removes the key from this device and hides the controls. */
  forgetKey(): void {
    if (!this.keys)
      throw new Error(
        "FeedbackPlugin.forgetKey: the plugin is not in hosted mode; set hosted: true.",
      );
    this.keys.clear();
    this.panel?.destroy();
    this.panel = undefined;
  }
  onDestroy(): void {
    this.prompt?.close();
    this.panel?.destroy();
    this.panel = undefined;
    this.session = undefined;
  }
  private started(): boolean {
    if (!this.options.enabled) return false;
    if (!this.session)
      throw new Error(
        "FeedbackPlugin: call open() or promptKey() after engine.start().",
      );
    return true;
  }
  private mount(): void {
    if (this.panel || !this.session) return;
    const keys = this.keys;
    this.panel = new FeedbackPanel(
      this.session,
      this.shortcuts,
      keys
        ? () =>
            `${this.client.galleryUrl}#${KEY_FRAGMENT}=${encodeURIComponent(keys.get() ?? "")}`
        : this.client.galleryUrl,
      keys ? { changeKey: () => this.promptKey() } : undefined,
    );
  }
}
