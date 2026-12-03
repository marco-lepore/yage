import { EventBusKey, System, Phase, QueryCacheKey } from "@yagejs/core";
import { fontsLoaded } from "@yagejs/ui";
import type { EngineContext, QueryResult } from "@yagejs/core";
import { UIRoot } from "./UIRoot.js";

/**
 * Runs Yoga layout / anchor positioning for every `UIRoot`. Lives in
 * `LateUpdate` so `Transform` writes from `Phase.Update` components (e.g.
 * `ScreenFollow`) are visible. The scene's floating overlay is re-anchored
 * separately by `@yagejs/ui`'s `FloatingOverlaySystem` (priority `201`,
 * after this system at `200`), so floats read up-to-date trigger geometry
 * whether or not a `UIRoot` is present.
 */
export class UIRootLayoutSystem extends System {
  readonly phase = Phase.LateUpdate;
  readonly priority = 200;

  private rootQuery!: QueryResult;
  private stopFontWatch: (() => void) | undefined;

  onRegister(context: EngineContext): void {
    const queryCache = context.resolve(QueryCacheKey);
    this.rootQuery = queryCache.register([UIRoot]);
    // A face that loads changes the size of the texts that name it.
    this.stopFontWatch = context
      .resolve(EventBusKey)
      .on("fonts:loaded", ({ families }) => {
        for (const entity of this.rootQuery) {
          for (const element of entity.get(UIRoot)._rootElements()) {
            fontsLoaded(element, families);
          }
        }
      });
  }

  onUnregister(): void {
    this.stopFontWatch?.();
    this.stopFontWatch = undefined;
  }

  update(): void {
    for (const entity of this.rootQuery) {
      const root = entity.get(UIRoot);
      if (!root.enabled) continue;
      root._layoutAndAnchor();
    }
  }
}
