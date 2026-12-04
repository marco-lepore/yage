import {
  EngineContext,
  ErrorBoundary,
  ErrorBoundaryKey,
  EventBus,
  EventBusKey,
  Logger,
  LogLevel,
  Scene,
  Transform,
} from "@yagejs/core";
import type { EngineEvents } from "@yagejs/core";
import { FloatingOverlayKey, UIFocusStackKey } from "@yagejs/ui";
import type { UIFocusStack } from "@yagejs/ui";
import { RendererKey, SceneRenderTreeKey } from "@yagejs/renderer";
import { UIRoot } from "./UIRoot.js";
import type { UIRootOptions } from "./UIRoot.js";
import { UIReactPlugin, UIReactPluginKey } from "./UIReactPlugin.js";

class TestScene extends Scene {
  readonly name = "test-scene";
}

/**
 * Test helper: a `UIRoot` on an entity named `entityName`, in a scene whose
 * render layer is `layer` (a stand-in Pixi container) and whose focus stack is
 * `focusStack` when one is given. The caller destroys the root.
 */
export function mountTestUIRoot(
  layer: object,
  entityName: string,
  opts?: UIRootOptions,
  focusStack?: UIFocusStack,
): UIRoot {
  const context = new EngineContext();
  context.register(
    ErrorBoundaryKey,
    new ErrorBoundary(new Logger({ level: LogLevel.Debug })),
  );
  context.register(UIReactPluginKey, new UIReactPlugin());
  context.register(EventBusKey, new EventBus<EngineEvents>());
  // The viewport an anchored root lays its tree out in.
  context.register(RendererKey, {
    virtualSize: { width: 800, height: 600 },
  } as never);

  const scene = new TestScene();
  scene._setContext(context);
  scene.registerScoped(SceneRenderTreeKey, {
    tryGet: () => ({ container: layer }),
  } as never);
  scene.registerScoped(FloatingOverlayKey, {} as never);
  if (focusStack) scene.registerScoped(UIFocusStackKey, focusStack);

  const entity = scene.spawn(entityName);
  // A root pinned to its entity reads the entity's Transform.
  if (opts?.positioning === "transform") entity.add(new Transform());
  return entity.add(new UIRoot(opts));
}

/** Give the keys to the scope shown most recently and run one frame. */
export function driveFocus(stack: UIFocusStack): void {
  stack._observe();
  stack._drive(null);
}
