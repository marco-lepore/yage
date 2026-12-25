// @vitest-environment happy-dom
import { Engine, InspectorKey, installInspector } from "@yagejs/core";
import { afterEach, expect, it, onTestFinished, vi } from "vitest";
import { FeedbackPlugin } from "./FeedbackPlugin.js";

const lan = "http://192.0.2.1:5173";

function devPage(origin: string): void {
  vi.stubGlobal("location", new URL(origin));
  const meta = document.createElement("meta");
  meta.name = "yage-feedback-server";
  meta.content = "/game/__yage/feedback/api/";
  document.head.append(meta);
  onTestFinished(() => meta.remove());
}

function start(plugin: FeedbackPlugin): void {
  const { context } = new Engine();
  const uninstall = installInspector(context);
  context.resolve(InspectorKey).attachTimeController({
    isFrozen: false,
    freeze() {},
    thaw() {},
    stepFrames() {},
    setDelta() {},
  });
  onTestFinished(() => {
    plugin.onDestroy();
    uninstall();
  });
  plugin.install(context);
  plugin.onStart();
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it("skips discovery when disabled", () => {
  devPage(lan);
  const query = vi.spyOn(document, "querySelector");
  const plugin = new FeedbackPlugin({ enabled: false });
  expect(query).not.toHaveBeenCalled();
  start(plugin);
  plugin.open();
  expect(document.querySelector(".yage-feedback-launch")).toBeNull();
});

it("leaves a game on a non-loopback HTTP page running without local feedback", () => {
  devPage(lan);
  const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
  const plugin = new FeedbackPlugin({ enabled: true });
  start(plugin);
  plugin.open();
  expect(document.querySelector(".yage-feedback-launch")).toBeNull();
  expect(warn).toHaveBeenCalledWith(
    expect.stringMatching(/FeedbackPlugin.*loopback/),
  );
});

it.each([
  [
    "http://localhost:5173",
    {},
    "http://localhost:5173/game/__yage/feedback/api/gallery/",
  ],
  [
    lan,
    { server: "https://feedback.example.org/review/" },
    "https://feedback.example.org/review/gallery/",
  ],
] as const)("uses the eligible server on %s", (origin, options, gallery) => {
  devPage(origin);
  const open = vi.spyOn(window, "open").mockReturnValue(null);
  start(new FeedbackPlugin({ enabled: true, ...options }));
  const button = Array.from(document.querySelectorAll("button")).find(
    (node) => node.textContent === "Feedback gallery",
  );
  button?.click();
  expect(open).toHaveBeenCalledWith(gallery, "_blank", "noopener,noreferrer");
});

it("still rejects unsafe explicit servers and incomplete hosted options", () => {
  devPage(lan);
  expect(() => new FeedbackPlugin({ enabled: true, server: lan })).toThrow(
    /loopback/,
  );
  expect(() => new FeedbackPlugin({ enabled: true, hosted: true })).toThrow(
    /hosted requires server/,
  );
});
