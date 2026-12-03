import { describe, it, expect, vi } from "vitest";
import { EventBus, EventBusKey, QueryCacheKey } from "@yagejs/core";
import type { EngineContext, EngineEvents } from "@yagejs/core";
import type { UIElement } from "@yagejs/ui";
import { UIRootLayoutSystem } from "./UIRootLayoutSystem.js";

describe("UIRootLayoutSystem", () => {
  it("tells every root's elements when faces load, until unregistered", () => {
    const label = {
      _fontsLoaded: vi.fn(),
    } as unknown as UIElement & { _fontsLoaded: ReturnType<typeof vi.fn> };
    const panel = { children: [label] } as unknown as UIElement;
    const entity = { get: () => ({ _rootElements: () => [panel] }) };
    const bus = new EventBus<EngineEvents>();
    const context = {
      resolve: (key: unknown) => {
        if (key === EventBusKey) return bus;
        if (key === QueryCacheKey) return { register: () => [entity] };
        throw new Error("unexpected key");
      },
    } as unknown as EngineContext;
    const system = new UIRootLayoutSystem();
    system.onRegister(context);

    bus.emit("fonts:loaded", { families: ["inter"] });
    expect(label._fontsLoaded).toHaveBeenCalledWith(["inter"]);

    system.onUnregister();
    bus.emit("fonts:loaded", { families: ["inter"] });
    expect(label._fontsLoaded).toHaveBeenCalledTimes(1);
  });
});
