import { defineEffect as defineRendererEffect } from "@yagejs/renderer";
import type { Effect, EffectDefinition, EffectHandle } from "@yagejs/renderer";

/**
 * The renderer's `defineEffect`, with every filter the preset builds set to
 * `resolution: "inherit"`. Pixi's filters default to resolution 1, and the
 * filter system draws a target at the lowest resolution among its filters,
 * so a preset left at the default would render at half density on a 2x
 * screen. "inherit" follows the renderer's resolution instead. Every preset
 * in this package is defined through this function; it has its own name so it
 * is never mistaken for the renderer's `defineEffect`.
 * @internal
 */
export function definePreset<H extends EffectHandle, O>(spec: {
  name: string;
  factory: (options: O) => Effect<H>;
}): EffectDefinition<H, O> {
  return defineRendererEffect<H, O>({
    name: spec.name,
    factory: (options) => {
      const effect = spec.factory(options);
      const filters = Array.isArray(effect.filter)
        ? effect.filter
        : [effect.filter];
      for (const filter of filters) filter.resolution = "inherit";
      return effect;
    },
  });
}
