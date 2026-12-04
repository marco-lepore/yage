import type { SceneLightingOptions } from "./types.js";

declare module "@yagejs/core" {
  interface Scene {
    /**
     * Whether this scene is lit, and how: which of the plugin's configured
     * renderers, and how much light bounces. A scene without it has no
     * lighting world, so lights, occluders and light queries are unavailable
     * there and nothing darkens it. `{}` lights the scene with the plugin's
     * `defaultRenderer`. Read once, when the scene is entered.
     */
    readonly lighting?: SceneLightingOptions;
  }
}

export {};
