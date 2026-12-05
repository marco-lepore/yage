# @yagejs/lighting

Radial 2D lights, light-level queries, and interchangeable lighting renderers
for [YAGE](https://yage.dev).

```ts yage-group="readme"
import {
  Component,
  Engine,
  Entity,
  Scene,
  Transform,
  Vec2,
} from "@yagejs/core";
import {
  LightSource,
  LightingPlugin,
  LightingWorldKey,
} from "@yagejs/lighting";
import { RendererPlugin } from "@yagejs/renderer";

const engine = new Engine();
engine.use(new RendererPlugin({ width: 640, height: 360 }));
engine.use(
  new LightingPlugin({
    ambient: { level: 0.2, color: 0xb0b8cc },
  }),
);

/** A warm light at a point in the level. */
class Torch extends Entity {
  setup(params: { x: number; y: number }): void {
    this.add(new Transform({ position: new Vec2(params.x, params.y) }));
    this.add(
      new LightSource({
        radius: 180,
        intensity: 0.9,
        color: 0xffb060,
      }),
    );
  }
}

class Cave extends Scene {
  readonly name = "cave";
  readonly lighting = true; // lighting is opt-in per scene

  onEnter(): void {
    this.spawn(Torch, { x: 320, y: 180 });
  }
}
```

Three renderers ship with the package. `overlayLighting()`, the default, draws
coloured light over an ambient floor with one hard edge per shadow.
`shaderLighting()` draws the same lights with shadow borders that widen with
the distance from the blocker and with a spotlight edge that fades.
`surfaceLighting()` lights each sprite on a world layer individually, with its
normal map, specular highlights, and emission. A scene picks one by name.

Lighting is opt-in per scene. A scene that declares `lighting` gets a lighting
world and a renderer; one that declares none, such as a HUD, a pause menu or
the debug overlay, has neither, so it never darkens the scenes below it.

Use the scene-scoped `LightingWorldKey` for gameplay queries:

```ts yage-group="readme"
class LightSensor extends Component {
  private readonly lighting = this.service(LightingWorldKey);

  levelAt(x: number, y: number): number {
    return this.lighting.levelAt(x, y);
  }
}
```

`levelAt()` adds the ambient level and every light contribution, then clamps
the result to `0..1`. A `LightOccluder` blocks light in the query and in
`overlayLighting()`, `shaderLighting()`, and `surfaceLighting()` alike, so a
wall casts a shadow in the picture and in the answer. Occluder data is renderer-neutral and available to custom renderers.

See [yage.dev/guides/lighting](https://yage.dev/guides/lighting) for setup,
configuration, and custom renderer details.
