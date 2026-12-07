// @vitest-environment happy-dom
import { afterEach, expect, it, vi } from "vitest";
import { hasFeedbackKey, keyStoreFor } from "./access.js";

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
  history.replaceState(null, "", "/");
});

it("hands a URL key to the plugin's store even when storage is blocked", () => {
  blockStorage();
  history.replaceState(null, "", "/#yage-feedback-key=url-key");
  expect(hasFeedbackKey("https://blocked.test/api")).toBe(true);
  expect(location.hash).toBe("");
  // The plugin normalizes the same server URL and creates its own store.
  expect(keyStoreFor("https://blocked.test/api/").get()).toBe("url-key");
});
