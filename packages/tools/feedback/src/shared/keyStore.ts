/** URL fragment parameter that hands an access key to a page once. */
export const KEY_FRAGMENT = "yage-feedback-key";

/** Per-device memory of a hosted server's access key. */
export interface KeyStore {
  get(): string | undefined;
  set(key: string): void;
  clear(): void;
}

/**
 * Remembers the key in localStorage under the server URL. When storage is
 * unavailable (private mode, blocked site data) the key lasts until reload.
 */
export function createKeyStore(server: string): KeyStore {
  const name = `${KEY_FRAGMENT}:${server}`;
  let memory: string | undefined;
  // After a failed write, storage may still hold an older key; memory wins.
  let unsaved = false;
  return {
    get: () => {
      if (unsaved) return memory;
      try {
        const stored = localStorage.getItem(name);
        if (stored) return stored;
      } catch {
        // Fall back to memory below.
      }
      return memory;
    },
    set: (key) => {
      memory = key;
      try {
        localStorage.setItem(name, key);
        unsaved = false;
      } catch {
        unsaved = true;
      }
    },
    clear: () => {
      memory = undefined;
      try {
        localStorage.removeItem(name);
        unsaved = false;
      } catch {
        // A stored key may remain; keep reading memory, which is empty.
        unsaved = true;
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
