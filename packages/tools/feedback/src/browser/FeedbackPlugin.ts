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
import { KEY_FRAGMENT } from "../shared/keyStore.js";
import type { KeyStore } from "../shared/keyStore.js";
import type { KeyPrompt } from "./ui/KeyPrompt.js";
import { keyStoreFor, openKeyPrompt } from "./access.js";
import type { FeedbackKeyOptions } from "./access.js";

/** Options for a hosted server that needs an access key. */
export type FeedbackHostedOptions = FeedbackKeyOptions;

export interface FeedbackOptions {
  /** Use the same debug flag supplied to Engine. Disabled plugins mount no UI. */
  enabled: boolean;
  /** Full API base URL. Defaults to dev-server metadata, then localhost:5212. Required with `hosted`. */
  server?: string;
  /**
   * The server is hosted and needs an access key. Requests carry the key
   * stored on this device; a rejected or missing key opens the key prompt.
   * Only the data flow changes; the UI is the same as in local mode.
   */
  hosted?: boolean | FeedbackHostedOptions;
  /** Defaults to F8/F9 for feedback/freeze and F10/Shift+F10 for stepping. Override individual bindings or pass false to disable all. */
  shortcuts?: boolean | FeedbackShortcuts;
  context?: () => Json;
}

/** Vite injects a relative path even when a phone opens the game over LAN.
 * Let the transport validate the resolved URL before enabling local feedback. */
function discoverClient(): FeedbackClient | undefined {
  const configured =
    typeof document === "undefined"
      ? undefined
      : document.querySelector<HTMLMetaElement>(
          'meta[name="yage-feedback-server"]',
        )?.content;
  if (!configured) return new FeedbackClient();
  try {
    return new FeedbackClient(new URL(configured, location.href).href);
  } catch {
    console.warn(
      "FeedbackPlugin: the discovered server is unavailable on this page. Feedback is disabled. Use a loopback HTTP address or configure an HTTPS server.",
    );
    return undefined;
  }
}

/** Composes the runtime adapter, session, transport, and DOM interface. */
export class FeedbackPlugin implements Plugin {
  readonly name = "feedback";
  readonly version = "0.0.0";
  readonly dependencies = ["renderer", "debug"] as const;
  private context: EngineContext | undefined;
  private panel: FeedbackPanel | undefined;
  private prompt: KeyPrompt | undefined;
  private readonly client: FeedbackClient | undefined;
  private readonly shortcuts: ResolvedFeedbackShortcuts;
  private readonly keys: KeyStore | undefined;
  constructor(private readonly options: FeedbackOptions) {
    this.shortcuts = resolveShortcuts(options.shortcuts);
    if (options.hosted && options.server === undefined)
      throw new Error(
        "FeedbackPlugin: hosted requires server, the hosted API URL such as https://feedback.example.com/.",
      );
    if (options.server === undefined) {
      if (options.enabled) this.client = discoverClient();
      return;
    }
    this.client = new FeedbackClient(options.server, {
      key: () => this.keys?.get(),
    });
    if (options.hosted)
      this.keys = keyStoreFor(
        this.client.server,
        options.hosted === true ? {} : options.hosted,
      );
  }
  /** Hosted mode: true when this device remembers an access key. */
  get hasKey(): boolean {
    return this.keys?.get() !== undefined;
  }
  install(context: EngineContext): void {
    this.context = context;
  }
  onStart(): void {
    const client = this.client;
    if (!this.options.enabled || !this.context || !client) return;
    const host = new RuntimeFeedbackHost(this.context, this.options.context);
    const keys = this.keys;
    this.panel = new FeedbackPanel(
      new FeedbackSession(host, client),
      this.shortcuts,
      keys
        ? () =>
            `${client.galleryUrl}#${KEY_FRAGMENT}=${encodeURIComponent(keys.get() ?? "")}`
        : client.galleryUrl,
      keys ? { changeKey: () => this.promptKey() } : undefined,
    );
  }
  /** Opens comment mode, as the launcher does. Does nothing when disabled. */
  open(): void {
    if (this.startedClient()) this.panel?.open();
  }
  /**
   * Hosted mode: shows the access-key prompt, for example from the game's own
   * menu. Does nothing when disabled.
   */
  promptKey(): void {
    const keys = this.requireKeys("promptKey");
    const client = this.startedClient();
    if (!client || this.prompt) return;
    this.prompt = openKeyPrompt(
      client.server,
      keys,
      {
        closed: () => {
          this.prompt = undefined;
        },
      },
      this.panel?.isOpen
        ? "The draft is kept. Saving retries with the new key."
        : undefined,
    );
  }
  /** Hosted mode: removes the access key from this device. */
  forgetKey(): void {
    this.requireKeys("forgetKey").clear();
  }
  onDestroy(): void {
    this.prompt?.close();
    this.panel?.destroy();
    this.panel = undefined;
  }
  private requireKeys(method: string): KeyStore {
    if (!this.keys)
      throw new Error(
        `FeedbackPlugin.${method}: the plugin is not in hosted mode; set hosted: true.`,
      );
    return this.keys;
  }
  private startedClient(): FeedbackClient | undefined {
    if (!this.options.enabled || !this.client) return undefined;
    if (!this.panel)
      throw new Error(
        "FeedbackPlugin: call open() or promptKey() after engine.start().",
      );
    return this.client;
  }
}
