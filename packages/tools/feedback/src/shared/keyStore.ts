/** URL fragment parameter that hands an access key to a page once. */
export const KEY_FRAGMENT = "yage-feedback-key";

/** Per-device memory of a hosted server's access key. */
export interface KeyStore {
  get(): string | undefined;
  /** Returns false when the key is kept only in memory until reload. */
  set(key: string): boolean;
  clear(): void;
}

// One memory fallback per server for the page, shared by every store, so a
// key read from the URL or the prompt reaches the plugin without storage.
const memories = new Map<string, { key?: string; unsaved: boolean }>();

/**
 * Remembers the key in localStorage under the server URL. When storage is
 * unavailable (private mode, blocked site data) the key lasts until reload.
 */
export function createKeyStore(server: string): KeyStore {
  const name = `${KEY_FRAGMENT}:${server}`;
  let memory = memories.get(name);
  if (!memory) {
    memory = { unsaved: false };
    memories.set(name, memory);
  }
  const state = memory;
  return {
    get: () => {
      // After a failed write, storage may still hold an older key; memory wins.
      if (state.unsaved) return state.key;
      try {
        const stored = localStorage.getItem(name);
        if (stored) return stored;
      } catch {
        // Fall back to memory below.
      }
      return state.key;
    },
    set: (key) => {
      state.key = key;
      try {
        localStorage.setItem(name, key);
        state.unsaved = false;
      } catch {
        state.unsaved = true;
      }
      return !state.unsaved;
    },
    clear: () => {
      delete state.key;
      try {
        localStorage.removeItem(name);
        state.unsaved = false;
      } catch {
        // A stored key may remain; keep reading memory, which is empty.
        state.unsaved = true;
      }
    },
  };
}

/** A key is printable ASCII without spaces; returns the trimmed key or undefined. */
export function parseKey(value: string): string | undefined {
  const key = value.trim();
  return /^[\x21-\x7e]+$/.test(key) ? key : undefined;
}

/**
 * Reads `#yage-feedback-key=KEY` from the address once and removes it from
 * the address bar, leaving any other fragment parameters in place.
 */
export function takeFragmentKey(): string | undefined {
  const hash = location.hash.replace(/^#/, "");
  if (!hash) return undefined;
  const parts = hash.split("&");
  const index = parts.findIndex((part) => part.startsWith(`${KEY_FRAGMENT}=`));
  const part = parts[index];
  if (part === undefined) return undefined;
  let key: string | undefined;
  try {
    key = parseKey(decodeURIComponent(part.slice(KEY_FRAGMENT.length + 1)));
  } catch {
    key = undefined;
  }
  parts.splice(index, 1);
  const rest = parts.join("&");
  history.replaceState(
    history.state,
    "",
    location.pathname + location.search + (rest ? `#${rest}` : ""),
  );
  return key;
}

/**
 * Adds `yage-feedback-key=KEY` to the address's fragment for the next load,
 * keeping any other fragment parameters the game uses.
 */
export function putFragmentKey(key: string): void {
  const parts = location.hash
    .replace(/^#/, "")
    .split("&")
    .filter((part) => part && !part.startsWith(`${KEY_FRAGMENT}=`));
  parts.push(`${KEY_FRAGMENT}=${encodeURIComponent(key)}`);
  history.replaceState(
    history.state,
    "",
    `${location.pathname}${location.search}#${parts.join("&")}`,
  );
}
