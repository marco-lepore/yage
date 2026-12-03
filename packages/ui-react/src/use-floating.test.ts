// @vitest-environment happy-dom
import { act } from "react";
import { createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

const { mocks } = vi.hoisted(() => {
  const handle = {
    container: {},
    setReference: vi.fn(),
    setConfig: vi.fn(),
    setElements: vi.fn(),
    setActive: vi.fn(),
    bringToFront: vi.fn(),
    release: vi.fn(),
  };
  return { mocks: { handle } };
});

vi.mock("./reconciler.js", () => ({
  createPortal: vi.fn(() => null),
  getRootInstances: vi.fn(() => []),
}));

import { FloatingOverlayCtx } from "./floating.js";
import { useFloating } from "./use-floating.js";

beforeAll(() => {
  (
    globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }
  ).IS_REACT_ACT_ENVIRONMENT = true;
});

afterEach(() => {
  vi.clearAllMocks();
  document.body.replaceChildren();
});

describe("useFloating", () => {
  it("refreshes overlay config when floating content changes", () => {
    const overlay = {
      acquire: () => mocks.handle,
    };
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);

    function Probe({ content }: { content: string }) {
      const floating = useFloating({ open: true });
      floating.renderFloating(content);
      return null;
    }

    act(() => {
      root.render(
        createElement(
          FloatingOverlayCtx.Provider,
          { value: overlay as never },
          createElement(Probe, { content: "first" }),
        ),
      );
    });
    expect(mocks.handle.setConfig).toHaveBeenCalledTimes(1);

    act(() => {
      root.render(
        createElement(
          FloatingOverlayCtx.Provider,
          { value: overlay as never },
          createElement(Probe, { content: "updated" }),
        ),
      );
    });
    expect(mocks.handle.setConfig).toHaveBeenCalledTimes(2);

    act(() => root.unmount());
  });

  it("shows the portaled roots as the float's content", async () => {
    const { getRootInstances } = await import("./reconciler.js");
    const overlay = {
      acquire: () => mocks.handle,
    };
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);

    function Probe() {
      useFloating({ open: true });
      return null;
    }

    act(() => {
      root.render(
        createElement(
          FloatingOverlayCtx.Provider,
          { value: overlay as never },
          createElement(Probe),
        ),
      );
    });
    const call = mocks.handle.setElements.mock.calls[0] as unknown[];
    const elements = call[0] as () => unknown[];
    const portaled = [{}];
    vi.mocked(getRootInstances).mockReturnValueOnce(portaled as never);
    expect(elements()).toBe(portaled);
    expect(getRootInstances).toHaveBeenLastCalledWith(mocks.handle.container);

    act(() => root.unmount());
  });
});
