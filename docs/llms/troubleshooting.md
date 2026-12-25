# YAGE Troubleshooting

Dev-mode warnings YAGE emits to flag silent failure modes. All warnings are
prefixed with `[yage]` and gated on `process.env.NODE_ENV !== "production"`,
so they don't appear in production builds. The gate reads the bare
`process.env.NODE_ENV` expression, and bundlers replace that expression at
build time. The packages must therefore go through a bundler. Loading them in
a browser without one is not supported and throws
`ReferenceError: process is not defined`.

## Multiple copies of @yagejs/renderer are loaded

More than one renderer module instance is present in the same page. This can
make `instanceof` checks fail and can surface Pixi errors far from the
dependency problem.

Deduplicate `@yagejs/renderer` and `pixi.js` in the package-manager tree.
If an addon brings its own copies, it should declare the YAGE renderer and
Pixi as peer dependencies instead of regular dependencies. Linking the engine
from a local clone without linking `pixi.js` from the same clone can leave the
game with a second Pixi, a failure this warning does not report —
`llms/local-engine.md` has the link set.

## Component.use(...) called before the component is bound to an entity

`this.use(Key)` reads `this.entity.scene` eagerly, which crashes when called
from a field initializer — field initializers run before `entity.add(...)`
binds the component to its entity.

```ts
import { Component } from "@yagejs/core";
import { InputManagerKey, type InputManager } from "@yagejs/input";

// ❌ Throws on construction
class EagerInput extends Component {
  readonly input = this.use(InputManagerKey);
}

// ✅ Resolves lazily on first access
class LazyInput extends Component {
  readonly input = this.service(InputManagerKey);
}

// ✅ Resolves at lifecycle time
class HookInput extends Component {
  private input!: InputManager;
  onAdd() {
    this.input = this.use(InputManagerKey);
  }
}
```

## ColliderComponent at &lt;entity&gt;: sensor: true colliders fire onTrigger, not onCollision

Sensor colliders never fire `onCollision`; non-sensor colliders never fire
`onTrigger`. The warning flags a handler attached to the wrong channel.

```ts yage-context="entity"
import { ColliderComponent } from "@yagejs/physics";

const col = entity.add(
  new ColliderComponent({
    shape: { type: "box", width: 32, height: 32 },
    sensor: true,
  }),
);
col.onTrigger(({ other, entered }) => {
  /* ... */
});
```

## Asymmetric collision masks

Rapier's pair filter is symmetric: a contact only fires when
`A.layers & B.mask` AND `B.layers & A.mask` are both non-zero. Setting one
side's mask without the matching membership on the other side produces a
trigger that silently never fires. Update either side's `layers` or `mask`
so both checks pass.

## Layer 'ui' is the canonical UI layer name

`@yagejs/ui` auto-provisions a screen-space layer called `"ui"` if the scene
does not declare one. Declaring a layer with `name: "ui"` and no explicit
`space` defaults to `"world"`, which overrides the auto-provisioned screen
layer with a world-space one — UI then scrolls and zooms with the camera.

```ts
import { Scene } from "@yagejs/core";

class GameScene extends Scene {
  readonly name = "game";
  readonly layers = [{ name: "ui", order: 1000, space: "screen" as const }];
}
```

## Entity "&lt;name&gt;" renders on layer "&lt;layer&gt;" which scene "&lt;scene&gt;" does not declare

A visual component (`SpriteComponent`, `GraphicsComponent`, `AnimatedSpriteComponent`,
`TextComponent`, `SplitTextComponent`, or a custom `LayerRenderable`) asked for a
`layer` name the scene never declared in its `layers`. The component falls back to
the `"default"` layer so it still renders — but on the wrong layer, which usually
looks like a missing or mis-ordered sprite. Common cause: a layer added to one scene
file but forgotten on a sibling scene that uses the same component.

Fix: add the layer to the scene's `layers`.

```ts
import { Scene } from "@yagejs/core";

class SiblingScene extends Scene {
  readonly name = "sibling";
  readonly layers = [
    { name: "default", order: 0 },
    { name: "fx", order: 10 }, // declare the layer the component targets
  ];
}
```

## Polygon collider with N input vertices reduced to M after convex hull

A `polygon` collider uses the convex hull of its vertices. To preserve a
concave outline, split the polygon into convex pieces and pass each piece as
a `{ shape }` entry in the `parts` array of one `ColliderComponent`. For a
static outline with no filled interior, use a `polyline` shape.
