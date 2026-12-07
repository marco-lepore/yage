import { FeedbackClient } from "../client/FeedbackClient.js";
import { FeedbackRequestError } from "../shared/errors.js";
import {
  createKeyStore,
  KEY_FRAGMENT,
  takeFragmentKey,
} from "../shared/keyStore.js";
import type { KeyStore } from "../shared/keyStore.js";
import { KeyPrompt } from "./ui/KeyPrompt.js";

export interface FeedbackKeyOptions {
  /**
   * Read the key from `#yage-feedback-key=KEY` in the page address once, then
   * remove it from the address bar. Defaults to true.
   */
  keyFromUrl?: boolean;
}

/** The device's key store for one hosted server, keyed by its normalized URL. */
export function keyStoreFor(
  server: string,
  options: FeedbackKeyOptions = {},
): KeyStore {
  const keys = createKeyStore(new FeedbackClient(server).server);
  if (options.keyFromUrl !== false && typeof location !== "undefined") {
    const key = takeFragmentKey();
    if (key) keys.set(key);
  }
  return keys;
}

/**
 * True when this device has an access key for the hosted feedback server,
 * including one just handed over in the page URL. Call it before creating the
 * engine to turn feedback (and debug mode) on only on devices with a key.
 */
export function hasFeedbackKey(
  server: string,
  options: FeedbackKeyOptions = {},
): boolean {
  return keyStoreFor(server, options).get() !== undefined;
}

/**
 * Shows the access-key prompt for a hosted feedback server, for example from
 * the game's own menu before feedback is enabled. Resolves true once the
 * server accepted the key and it is stored, false when the prompt closes.
 * When storage is blocked, the key is also put in the page URL's fragment, so
 * a reload hands it to `hasFeedbackKey` the way a key link does.
 */
export function promptFeedbackKey(server: string): Promise<boolean> {
  return new Promise((resolve) => {
    let accepted = false;
    openKeyPrompt(server, keyStoreFor(server, { keyFromUrl: false }), {
      accepted: (key, persisted) => {
        accepted = true;
        if (!persisted)
          history.replaceState(
            history.state,
            "",
            `${location.pathname}${location.search}#${KEY_FRAGMENT}=${encodeURIComponent(key)}`,
          );
      },
      closed: () => resolve(accepted),
    });
  });
}

/** Opens the prompt; the key is checked against the server before it is stored. */
export function openKeyPrompt(
  server: string,
  keys: KeyStore,
  events: {
    accepted?: (key: string, persisted: boolean) => void;
    forgot?: () => void;
    closed?: () => void;
  },
  message?: string,
): KeyPrompt {
  return new KeyPrompt(
    {
      verify: async (key) => {
        try {
          await new FeedbackClient(server, { key: () => key }).list();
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
        const persisted = keys.set(key);
        events.accepted?.(key, persisted);
      },
      ...(keys.get() !== undefined
        ? {
            forget: () => {
              keys.clear();
              events.forgot?.();
            },
          }
        : {}),
      ...(events.closed ? { closed: events.closed } : {}),
    },
    message,
  );
}
