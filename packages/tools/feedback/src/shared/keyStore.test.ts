// @vitest-environment happy-dom
import { afterEach, expect, it, vi } from "vitest";
import {
  createKeyStore,
  parseKey,
  putFragmentKey,
  takeFragmentKey,
} from "./keyStore.js";

function blockStorage(writesOnly = false) {
  const real = localStorage;
  const fail = () => {
    throw new Error("blocked");
  };
  vi.stubGlobal("localStorage", {
    getItem: writesOnly ? (name: string) => real.getItem(name) : fail,
    setItem: fail,
    removeItem: fail,
  });
}
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  localStorage.clear();
  history.replaceState(null, "", "/");
});

it("reads the key from the fragment once and leaves other parameters", () => {
  history.replaceState(
    null,
    "",
    "/game/?level=2#yage-feedback-key=abc%2Bdef&tab=map",
  );
  expect(takeFragmentKey()).toBe("abc+def");
  expect(location.pathname + location.search + location.hash).toBe(
    "/game/?level=2#tab=map",
  );
  expect(takeFragmentKey()).toBeUndefined();
  history.replaceState(null, "", "/#yage-feedback-key=");
  expect(takeFragmentKey()).toBeUndefined();
  expect(location.hash).toBe("");
});

it("remembers keys per server and falls back to memory when storage throws", () => {
  const one = createKeyStore("https://a.test/");
  const two = createKeyStore("https://b.test/");
  one.set("key-one");
  expect(one.get()).toBe("key-one");
  expect(two.get()).toBeUndefined();
  expect(createKeyStore("https://a.test/").get()).toBe("key-one");
  one.clear();
  expect(one.get()).toBeUndefined();

  blockStorage();
  const memory = createKeyStore("https://c.test/");
  memory.set("in-memory");
  expect(memory.get()).toBe("in-memory");
  memory.clear();
  expect(memory.get()).toBeUndefined();
});

it("parses printable keys without spaces", () => {
  expect(parseKey("  abc  ")).toBe("abc");
  expect(parseKey("a b")).toBeUndefined();
  expect(parseKey("")).toBeUndefined();
});

it("reads the new key in memory when a write fails over an older stored key", () => {
  const store = createKeyStore("https://d.test/");
  store.set("old-key");
  blockStorage(true);
  store.set("new-key");
  expect(store.get()).toBe("new-key");
});

it("shares the memory fallback between stores for the same server", () => {
  blockStorage();
  const first = createKeyStore("https://shared.test/");
  expect(first.set("memory-key")).toBe(false);
  expect(createKeyStore("https://shared.test/").get()).toBe("memory-key");
  first.clear();
  expect(createKeyStore("https://shared.test/").get()).toBeUndefined();
});

it("adds the key to the fragment without erasing the game's own state", () => {
  history.replaceState(
    null,
    "",
    "/game/?level=2#route=map&yage-feedback-key=old",
  );
  putFragmentKey("new+key");
  expect(location.hash).toBe("#route=map&yage-feedback-key=new%2Bkey");
  expect(takeFragmentKey()).toBe("new+key");
  expect(location.hash).toBe("#route=map");
});
