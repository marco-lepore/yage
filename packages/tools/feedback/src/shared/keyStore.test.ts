// @vitest-environment happy-dom
import { afterEach, expect, it, vi } from "vitest";
import { createKeyStore, parseKey, takeFragmentKey } from "./keyStore.js";

afterEach(() => {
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

  vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
    throw new Error("blocked");
  });
  vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
    throw new Error("blocked");
  });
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
  vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
    throw new Error("quota");
  });
  store.set("new-key");
  expect(store.get()).toBe("new-key");
});
