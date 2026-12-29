# @yagejs/lighting

## 0.13.0

### Minor Changes

- [#419](https://github.com/marco-lepore/yage/pull/419) [`5ffc62f`](https://github.com/marco-lepore/yage/commit/5ffc62f0cb8a73c92880a09c2101d52cedfdaf03) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Report what the graphics context can do, and bring YAGE's drawing back after a lost context.
  - `Breaking:` `shaderLighting()` with no `fallback` draws a WebGL 1 context with `overlayLighting()`, in the same layer and order and with the same `resolutionScale` when one is set. A game that wants another outcome there passes its own `fallback`, or reads `renderer.capabilities.backend` and picks a renderer itself.
  - A WebGL 2 driver that refuses to build the light program gets the fallback too. The renderer compiles and links that program once per graphics context, which takes a few milliseconds and leaves the result in the browser's own cache for the draw that follows. A WebGPU device is not tested: its shader errors arrive after a scene has started drawing.
  - Bounce `"max"` is drawn as `"mix"` where `renderer.capabilities.blendMinMax` is `"unsupported"`, which is a WebGL 1 context without `EXT_blend_minmax`. A development build warns once per scene that the blend was substituted, and a context that replaces a lost one is read again, so the picture follows what that context can blend.
  - `Breaking:` `LightingCompositeOptions` takes the scene's `world`, which a renderer factory is handed. The composite reports the bounce blend it draws to that world, and the `"lighting"` extension reads it there. A scene whose renderer builds no composite reports the blend its graphics context implies.
  - The light buffers keep the display's pixel ratio, so a window moved to a display with another ratio redraws them at the new density. The lighting pass also redraws after a lost graphics context is restored.
  - With an Inspector installed, the `"lighting"` extension answers `scenes()` with one entry per live scene: the configured renderer it asked for, why a fallback drew it, and the bounce blend asked for beside the one drawn. The types are `LightingDiagnostics`, `LightingSceneDiagnostics` and `LightingFallbackReason`.
  - `Breaking:` requires `pixi.js` 8.22.0 or later.

- [#516](https://github.com/marco-lepore/yage/pull/516) [`3afbcb9`](https://github.com/marco-lepore/yage/commit/3afbcb9cbda4c7a563fa33dbadae0bd7ea8f6d7d) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Lighting is opt-in per scene.
  - Breaking: `LightingPlugin` creates a lighting world and a renderer only for a scene that declares `lighting`. `Scene.lighting` is `true | SceneLightingOptions`: `readonly lighting = true` lights a scene with the plugin's `defaultRenderer` and `bounce`, and an options object overrides either; any other value, such as `false` or `null`, throws when the scene enters. A scene that declares none, such as a HUD, a pause menu or the `DebugPlugin` overlay, is not lit, so a `transparentBelow` scene drawn over a lit one no longer multiplies its own ambient-only light buffer over the screen.
  - An unlit scene has no lighting world: adding a `LightSource` or `LightOccluder`, or resolving `LightingWorldKey`, throws a "not registered" error whose hint says to declare `readonly lighting = true`, and `LightingWorldManager.getWorld(scene)` returns `undefined`. `LightingWorldManager.getOrCreateWorld(scene)` returns `LightingWorld | undefined` and creates nothing for such a scene. The `"lighting"` Inspector extension lists lit scenes only.
  - `defaultRenderer` is the renderer a lit scene gets when it names none, and `ambient` and `bounce` apply to lit scenes.
  - Migration: add `readonly lighting = true` to every scene that has lights, occluders or light queries (or keep its existing `lighting` object). A game that configured a `null` renderer as `defaultRenderer` only to keep overlay scenes dark can remove that entry and leave those scenes without `lighting`.

### Patch Changes

- [#517](https://github.com/marco-lepore/yage/pull/517) [`733bcda`](https://github.com/marco-lepore/yage/commit/733bcdabafcd32c2fd56cb48de884475df201282) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Pointer world positions use the scene's camera with no setup. `getPointerPosition()`, `tryGetPointerPosition()` and `PointerPressInfo.worldPos` go through the primary camera of the topmost scene on the stack that has an enabled camera, paused or not, so a HUD overlay or a pause menu without a camera of its own reads through the level's camera under it.
  - **Behaviour change:** a game that spawns a `CameraEntity` but never called `input.setCamera` now reads world coordinates from these APIs instead of screen coordinates. A scene that called `setCamera(cam)` in `onEnter` and `clearCamera()` in `onExit` gets the same camera without those calls while it is the topmost scene with a camera, including while a pause menu covers it.
  - `input.setCamera(camera)` is now an override for a projection of your own, kept until `input.clearCamera()`, which returns to the default camera.
  - `@yagejs/renderer`: one rule picks a scene's primary camera: the effectively enabled camera with the highest `priority`, and among equal priorities the one whose entity was created last. `primaryCamera(cameras)` and `compareCameras(a, b)` are exported, and `RendererPlugin.pointerCamera()` returns the pointer camera.
  - **Behaviour change (renderer, lighting):** cameras on shared layers are applied in that order, and lighting renders with that camera. Among equal priorities the newest camera entity now wins, where it used to depend on query order, which changed when an entity was deactivated and reactivated.
  - `@yagejs/core`: `RendererAdapter` gains an optional `pointerCamera()` and exports `RendererPointerCamera`; input's `CameraLike` is now an alias of it.

- [#604](https://github.com/marco-lepore/yage/pull/604) [`d33de36`](https://github.com/marco-lepore/yage/commit/d33de364da54dfa754cbd303c99bababed239c09) Thanks [@marco-lepore](https://github.com/marco-lepore)! - `LightingWorld.levelAt` and `levelGridInto` check light bounds and shadow settings before reading occluders. Both queries still reflect moved walls immediately.

- [#424](https://github.com/marco-lepore/yage/pull/424) [`3c00174`](https://github.com/marco-lepore/yage/commit/3c00174714e220f5069230c562d9821fc1a66354) Thanks [@marco-lepore](https://github.com/marco-lepore)! - The package documentation names all three built-in renderers: `overlayLighting()`, `shaderLighting()`, and `surfaceLighting()`.
  - The README describes `surfaceLighting()` beside the other two renderers and says a `LightOccluder` blocks light in all three.
  - The JSDoc of `OverlayLightingRendererOptions` and `overlayLighting()` names the overlay renderer.
  - The JSDoc of `OverlayLightingRenderer` and `ShaderLightingRenderer` says the overlay and shader renderers share `LightingComposite`.
  - `AmbientLightOptions.color` is documented as the tint of ambient light in the drawn picture.

- [#412](https://github.com/marco-lepore/yage/pull/412) [`cd014b8`](https://github.com/marco-lepore/yage/commit/cd014b818f2f97c10825552d6e4feccca77fb640) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Add sprite materials with normal maps, specular highlights, and emission.
  - `surfaceLighting()` is a lighting backend that lights each sprite on a world layer individually, with its normal map, specular highlights, and emission, before the sprite blends with what is behind it. It uses the scene's ambient light, lights, cones, and occluders. It requires WebGL2 or WebGPU and rejects bounce. Graphics, text, tilemaps, and particles keep their own colors under it.
  - `LightSource.height` places a light above the sprite plane in pixels, default 64. It changes the direction of surface lighting only, not light-level queries or shadows.
  - `shaderLighting()` spends less GPU time on the shadows of point lights (`size: 0`), and skips occluder edges that cannot block a pixel's view of a finite lamp.
  - A lighting buffer that runs out of room names the buffer and its capacity in its error.

- [#528](https://github.com/marco-lepore/yage/pull/528) [`9d3957b`](https://github.com/marco-lepore/yage/commit/9d3957b163d5b468a412436fb3e6216918bde9be) Thanks [@marco-lepore](https://github.com/marco-lepore)! - The lighting renderers create their overlay layer with `group: "world"`, so the light is part of the scene's world picture: `tree.world.fx` effects cover it, and a HUD drawn above it stays in the UI group. A layer declared with `group: "ui"` must draw above the lighting layer (order 900 unless configured), or creating the lighting layer throws, naming both layers. A scene that declares the lighting layer itself must put it in the world group (`group: "world"`, or a world layer above it); otherwise the renderer throws, naming the layer, instead of drawing the light outside `tree.world`.

- Updated dependencies [[`3f8cfec`](https://github.com/marco-lepore/yage/commit/3f8cfeceb883f41fc3a19afc4865d2af16d23229), [`a87e2c9`](https://github.com/marco-lepore/yage/commit/a87e2c9fff481bccb473eb49efdc291d222e6e97), [`e26bb25`](https://github.com/marco-lepore/yage/commit/e26bb252286c83cb6cec5a745420a1458b717bad), [`8d6aaf4`](https://github.com/marco-lepore/yage/commit/8d6aaf48d1729efb4a196aaa65063f9686c128f0), [`50b2571`](https://github.com/marco-lepore/yage/commit/50b257162a4455b7ad3c27385c613b9fa649f7e3), [`dc3a4e8`](https://github.com/marco-lepore/yage/commit/dc3a4e8b5e8575f401272f4a8eaeea8fc3480a08), [`f1fd135`](https://github.com/marco-lepore/yage/commit/f1fd135688ad66a23b7ed49caebc8574c8fc877f), [`a3f9820`](https://github.com/marco-lepore/yage/commit/a3f98209aa06572323ff7f4f6b3e94b418d2dc0a), [`04603a7`](https://github.com/marco-lepore/yage/commit/04603a7a620a14876336c6054471f6dbd2d8a117), [`4e9028d`](https://github.com/marco-lepore/yage/commit/4e9028d589e43a157600b157a7605493fd63972b), [`3ad2ead`](https://github.com/marco-lepore/yage/commit/3ad2eadc2426245c50422328e1ec02472d827dbd), [`462d172`](https://github.com/marco-lepore/yage/commit/462d172b1b52b0ca9d50cd07607dd020be3f3079), [`3bd9fec`](https://github.com/marco-lepore/yage/commit/3bd9fec2ea419bc21a423c3802451e0ca80d2599), [`5317ff3`](https://github.com/marco-lepore/yage/commit/5317ff39cc3046753bc8284cac461cb58b25568d), [`8b3b135`](https://github.com/marco-lepore/yage/commit/8b3b1358e8592d82447927fecf9b842520f90007), [`c3569e2`](https://github.com/marco-lepore/yage/commit/c3569e248607d88c82a6307b6594629e6e3dbf3c), [`8b972f0`](https://github.com/marco-lepore/yage/commit/8b972f07b27d476de6b1c617fd1adc001dfb5e8e), [`77859c8`](https://github.com/marco-lepore/yage/commit/77859c8b19ce7bb86d74e318912fa48da7cfa75e), [`d9f1119`](https://github.com/marco-lepore/yage/commit/d9f1119186459f25786af0e78509f9fb4b21bdc3), [`ba82273`](https://github.com/marco-lepore/yage/commit/ba822735627cf5350a844c7052e7c184bba0ac62), [`6dc14e6`](https://github.com/marco-lepore/yage/commit/6dc14e6aeea0b8d3e8fb17677017b44985971206), [`b804d22`](https://github.com/marco-lepore/yage/commit/b804d226cd8be730c6a2519d92789e929f7dc526), [`3efa6db`](https://github.com/marco-lepore/yage/commit/3efa6db3b9ed7deb90d777f91be89a39df2e0303), [`f3f2d71`](https://github.com/marco-lepore/yage/commit/f3f2d7163c1d8f3f67c402771a8ad297f64a0a83), [`f3f2d71`](https://github.com/marco-lepore/yage/commit/f3f2d7163c1d8f3f67c402771a8ad297f64a0a83), [`da918bb`](https://github.com/marco-lepore/yage/commit/da918bbb3042779088e082875dfb93ba45380a6a), [`73d6c1c`](https://github.com/marco-lepore/yage/commit/73d6c1c0104a8feec4dc4609ba444e8e3dd0863a), [`54dda37`](https://github.com/marco-lepore/yage/commit/54dda3729915eceed989fa031a19a55190aa5afb), [`1a0500d`](https://github.com/marco-lepore/yage/commit/1a0500d0b9e7d48d0e0d1c494e17d733b08c4bc8), [`68e2ce5`](https://github.com/marco-lepore/yage/commit/68e2ce5134d9962b637b735204a5446987be5d1f), [`2b18682`](https://github.com/marco-lepore/yage/commit/2b186820083790ad1c0a7e6c8bb43df54ed8c70e), [`a5cd7a6`](https://github.com/marco-lepore/yage/commit/a5cd7a655dccbbf935234b38f0a2e3516d8c4544), [`5ffc62f`](https://github.com/marco-lepore/yage/commit/5ffc62f0cb8a73c92880a09c2101d52cedfdaf03), [`5ffc62f`](https://github.com/marco-lepore/yage/commit/5ffc62f0cb8a73c92880a09c2101d52cedfdaf03), [`05bdeb6`](https://github.com/marco-lepore/yage/commit/05bdeb644ef30f539a6bb89086bacdb8f22223da), [`590c7d2`](https://github.com/marco-lepore/yage/commit/590c7d2f0a024c27dc3c37e2272c90a59c8e1b0f), [`590c7d2`](https://github.com/marco-lepore/yage/commit/590c7d2f0a024c27dc3c37e2272c90a59c8e1b0f), [`590c7d2`](https://github.com/marco-lepore/yage/commit/590c7d2f0a024c27dc3c37e2272c90a59c8e1b0f), [`45e268e`](https://github.com/marco-lepore/yage/commit/45e268e7bd934980173f18ea1de02a08f01684de), [`733bcda`](https://github.com/marco-lepore/yage/commit/733bcdabafcd32c2fd56cb48de884475df201282), [`5b4ecaf`](https://github.com/marco-lepore/yage/commit/5b4ecaf3c19098e2f9d9e85c1246a3769994de7f), [`ed846ec`](https://github.com/marco-lepore/yage/commit/ed846ec53445ac77bf356b08e87a2184038dc171), [`86f16a8`](https://github.com/marco-lepore/yage/commit/86f16a83127becd0d6fa8d10b869acaa4116cb9f), [`2b20ff6`](https://github.com/marco-lepore/yage/commit/2b20ff64d381f0194835c17ec89275a6825333d3), [`3aae2f1`](https://github.com/marco-lepore/yage/commit/3aae2f10761263a32d2790b86665941335566239), [`8ad84c6`](https://github.com/marco-lepore/yage/commit/8ad84c6b8a52acd3921bff3edd82866b43dc1903), [`c6b3fe2`](https://github.com/marco-lepore/yage/commit/c6b3fe22637c5ecaa659818977f54bc6d29f3d74), [`351cb63`](https://github.com/marco-lepore/yage/commit/351cb63eb280860fc903237c33d9b1d37d4b9751), [`207d373`](https://github.com/marco-lepore/yage/commit/207d373f73e3b6aff8a1cbe36b5ae4097a2ff5d1), [`20fb06e`](https://github.com/marco-lepore/yage/commit/20fb06e5c808da0c1ef42e45526432ed675765f2), [`bea7218`](https://github.com/marco-lepore/yage/commit/bea7218cd64809a68f77d9ac6dddb6e9ae059326), [`500c988`](https://github.com/marco-lepore/yage/commit/500c988f0a51937b5d3301daa79137cc68a4e4da), [`dd25e67`](https://github.com/marco-lepore/yage/commit/dd25e671e45e45efa25dd0d3d1d14724fb5474cf), [`56285cd`](https://github.com/marco-lepore/yage/commit/56285cd0cdd59e95c8bde39128f180a281adf08d), [`400d631`](https://github.com/marco-lepore/yage/commit/400d631250a7139da20b6e8235d83cce01f03355), [`baf2d43`](https://github.com/marco-lepore/yage/commit/baf2d4317e36f284787de78422ecf20b9bdb3d75), [`0d13328`](https://github.com/marco-lepore/yage/commit/0d13328ede51c248a2826c703e1363c9e3c0c98b), [`d20459f`](https://github.com/marco-lepore/yage/commit/d20459f155720c165d1a58fbea95245d3ae34a56), [`1bdcdc6`](https://github.com/marco-lepore/yage/commit/1bdcdc629ca5d6219baa95c4cc75e217f377fa07), [`1d233ff`](https://github.com/marco-lepore/yage/commit/1d233ff1530c9bab8ae32d4ad5423318835397b0), [`285deae`](https://github.com/marco-lepore/yage/commit/285deaef0802d99db4344212becb5159cf953330), [`cd014b8`](https://github.com/marco-lepore/yage/commit/cd014b818f2f97c10825552d6e4feccca77fb640), [`bc74a98`](https://github.com/marco-lepore/yage/commit/bc74a98ea2fc9af59f2828645919c3a0c9b43840), [`fe80a11`](https://github.com/marco-lepore/yage/commit/fe80a11e58ac70d99663c86f63aa75600d69ce02), [`fdda394`](https://github.com/marco-lepore/yage/commit/fdda394efd47114e097a569e28b3952cd0b5305a), [`474c65c`](https://github.com/marco-lepore/yage/commit/474c65c21b077ae40870869f82cfc953e693d242), [`fe37e81`](https://github.com/marco-lepore/yage/commit/fe37e817348b7dc6b636eee3638f47a094304c73), [`162ce3f`](https://github.com/marco-lepore/yage/commit/162ce3fe615dcb03e64a5dc6a050d32e734249ad), [`6b50108`](https://github.com/marco-lepore/yage/commit/6b50108c3fac00459f14d60c4f4079708fb905e3), [`b4b7da5`](https://github.com/marco-lepore/yage/commit/b4b7da5aacb69e700f56efd7383fc6a2ed9caf41), [`0bb4f74`](https://github.com/marco-lepore/yage/commit/0bb4f74b1dd5fddb8fee69ddaed2b7bbb1256023), [`66f812e`](https://github.com/marco-lepore/yage/commit/66f812e4ec6b3a25a6ec08b4d6ac027d94d9c98b), [`5b4ecaf`](https://github.com/marco-lepore/yage/commit/5b4ecaf3c19098e2f9d9e85c1246a3769994de7f), [`837fe35`](https://github.com/marco-lepore/yage/commit/837fe3579c5268ab591b380fcea23257ec919f68), [`1f0f90f`](https://github.com/marco-lepore/yage/commit/1f0f90f442a66fd6ebaf7e36e75a3ebc830e104d), [`28532d4`](https://github.com/marco-lepore/yage/commit/28532d4fe5c8d853d465c7e8f373783d4ab83bd6), [`9d3957b`](https://github.com/marco-lepore/yage/commit/9d3957b163d5b468a412436fb3e6216918bde9be)]:
  - @yagejs/core@0.13.0
  - @yagejs/renderer@0.13.0

## 0.12.0

### Minor Changes

- [#380](https://github.com/marco-lepore/yage/pull/380) [`ae2002c`](https://github.com/marco-lepore/yage/commit/ae2002c497ff793a81ab3c73267143cc3b35202e) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Configure lighting renderers under names, let a scene pick one, and add bounced light.

  **Breaking:** `LightingConfig.renderer` is replaced by `renderers`, a map from a name to a renderer factory, plus `defaultRenderer`. `renderer: overlayLighting(opts)` becomes `renderers: { overlay: overlayLighting(opts) }` with `defaultRenderer: "overlay"`, and `renderer: null` becomes a `null` entry, such as `renderers: { none: null }` with `defaultRenderer: "none"`. Leave `renderers` out for `{ overlay: overlayLighting() }` under the default name `"overlay"`. Set `renderers` and `defaultRenderer` is required, naming one of the entries: the plugin throws at install when it is missing or names something else, listing the configured names.

  `LightingRendererContext` carries a required `bounce` field, so anything that builds that context by hand — a custom renderer's own tests — has to pass it. `LightingWorldManager`'s constructor takes an options object rather than positional ambient and factory arguments.

  A scene chooses its renderer and its bounced light through a `lighting` property this package adds to core's `Scene`:

  ```ts
  class CaveScene extends Scene {
    readonly name = "cave";
    readonly lighting = {
      renderer: "overlay",
      bounce: { strength: 0.8, radius: 90 },
    };
  }

  engine.use(
    new LightingPlugin({
      renderers: { overlay: overlayLighting(), none: null },
      defaultRenderer: "overlay",
      bounce: { strength: 0.4, radius: 40 },
    }),
  );
  ```

  The property is read once, when the scene is entered and its lighting world is created, so a live scene keeps what it entered with. An unknown renderer name throws there naming the scene and the configured renderers, and so does a bounce setting outside its range. A `null` renderer entry keeps `levelAt()` and draws nothing.

  Bounced light combines the finished light buffer with a blurred, low-resolution copy of itself, so light creeps past shadow edges and around corners. `blend` picks how: `"max"`, the default, keeps the brighter of the two, so lit areas and shadow borders stay as drawn and only the dark is lifted; `"mix"` blends the whole picture toward the blurred copy, which keeps the scene's overall brightness and softens every shadow edge. `strength` runs from 0 to 1 and says how strongly the copy shows, and `radius` is how far the blur reaches in screen pixels, independent of the renderer's `resolutionScale`. A scene that leaves `bounce` out takes `LightingConfig.bounce`, which the plugin checks at install; `bounce: null` on the scene leaves that scene without any; bounce is off when neither sets one. The pass costs one more offscreen buffer per scene and runs only on frames where the light buffer was redrawn. It is a visual treatment — `levelAt()` never sees it, so raise `ambient.level` when gameplay should agree that a shadow is not pitch black.

  `LightingComposite` is the step that owns a scene's light buffer, multiplies it over the scene and applies `bounce`. The built-in overlay finishes with it, and a custom renderer that draws its light into a container can reuse it; the scene's resolved bounce reaches a renderer through `bounce` on its factory context.

- [#375](https://github.com/marco-lepore/yage/pull/375) [`7bf5d5d`](https://github.com/marco-lepore/yage/commit/7bf5d5dafc35682e6b42982afab9804b2c03de9d) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Occluders block light, in the gameplay query and in the built-in overlay renderer.
  - A light contributes to a point only when the straight line between them misses every enabled occluder. Touching an edge or a corner counts as blocked, an occluder containing a light does not block it, a point inside an occluder is dark for every light outside it, and shadows are hard. `LightingWorld.levelAt(x, y)` keeps its signature and answers by that rule, so a scene with occluders reads darker where a wall stands in the way.
  - `OverlayLightingRenderer` draws each light through an inverse mask covering what its occluders hide, so the drawn picture and the query agree. The renderer redraws a light's shadows when the light, an occluder or the camera moves.
  - `LightSource` takes `castShadows`, default `true`. Set it to `false` for a light that reaches through walls.
  - `LightOccluder` follows the entity's world scale: a uniform positive scale resizes the shape, any other scale turns it into a scaled outline, matching how a physics collider follows entity scale. `LightOccluder.scale` reports it.
  - `LightingWorld.levelGridInto(out, grid)` samples a rectangular grid of world points into a caller-owned `Float32Array`, row-major, one sample per cell centre, each equal to `levelAt` at that centre. Each source is summed only over the cells its radius reaches and against the occluders within that radius. The new `LightGrid` type describes the region.
  - The overlay scales a light's drawn radius by the camera's effective zoom, so a zoom modifier moves the drawn light and its position together.

### Patch Changes

- [#388](https://github.com/marco-lepore/yage/pull/388) [`32daae7`](https://github.com/marco-lepore/yage/commit/32daae7686eff5ac5ea5578c7d87c5db866f76f4) Thanks [@marco-lepore](https://github.com/marco-lepore)! - The README quick starts put consequences in components instead of `onEnter` closures. The inventory quick start keeps the `Inventory` in a `Backpack` component on a `Player` entity subclass rather than at module level; virtual controls use a `TouchControls` entity subclass and a component that listens for button presses; the lighting README's `Torch` is an entity subclass, and its `RendererPlugin` sample passes the required config.

- [#403](https://github.com/marco-lepore/yage/pull/403) [`1520781`](https://github.com/marco-lepore/yage/commit/15207819383c8f9ea7ea299bf46aba07a0ee1a53) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Control drawing during automated play.

  Keep both the light buffer and bounced-light pass pending during suppressed drawing, including while the source is hidden, so captures show current lighting.

- [#379](https://github.com/marco-lepore/yage/pull/379) [`b77ea72`](https://github.com/marco-lepore/yage/commit/b77ea726c4b5cb165b1cd6602f1790de44b90802) Thanks [@marco-lepore](https://github.com/marco-lepore)! - A light has a size and can be narrowed into a spotlight.
  - `LightSource` takes `size`, the lamp's diameter in world pixels, default `0`. A lamp wider than a point is partly hidden behind a blocker's edge, so a partly covered point is dimmed by the share of the lamp it can still see rather than switched off, and the shadow's border widens with the distance from the blocker. `light.size` reads and sets it.
  - `LightingWorld.levelAt(x, y)` and `levelGridInto(out, grid)` scale each source's contribution by that share. The lamp is a line of width `size` centred on the light and square to the direction from the point to it; every occluder's outline is projected onto that line from the point, the projections are merged, and the unblocked share is what is left. At `size: 0` the share is 1 or 0 and the answer is the straight-line test. A wide lamp costs several times more to query, so keep `size` at `0` where a soft border is not wanted.
  - `LightSource` takes `cone: { angle }`, the full spotlight spread in radians, aimed along the entity's world rotation. A cone limits where direct light lands, in the query as well as in the picture. `light.coneAngle` reads and sets it, and a whole turn is the default. `LightSource.rotation` reports the world rotation the cone points along.
  - `OverlayLightingRenderer` draws a light with a cone as a pie slice turned by its entity.
  - Shadow edges in the built-in overlay stay hard whatever a light's `size` says. At `size: 0` the picture is exactly what `levelAt()` reports; above it the drawn edge runs along the middle of the soft border the query answers with. The query is the truth whichever renderer a scene uses.

- [#391](https://github.com/marco-lepore/yage/pull/391) [`c156b12`](https://github.com/marco-lepore/yage/commit/c156b127ceaa5d0c3ee625f83f3bbe7ff49cc530) Thanks [@marco-lepore](https://github.com/marco-lepore)! - The `LightOccluder` documentation says both built-in renderers, `overlayLighting()` and `shaderLighting()`, and the light-level queries treat an enabled occluder as opaque to shadow-casting lights, instead of naming only the overlay renderer.

- [#380](https://github.com/marco-lepore/yage/pull/380) [`5fd8c19`](https://github.com/marco-lepore/yage/commit/5fd8c19075e19ac5fa138ea1bc9e1502b8e99bde) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Add a second built-in renderer that draws shadow borders and soft cone edges.

  `shaderLighting()` returns a renderer factory beside `overlayLighting()`. It draws each light as one quad whose fragment shader works out, for every pixel that quad covers, how much of the lamp the occluders leave visible there. That is the sum `LightingWorld.levelAt()` does, so a crate's shadow is crisp against the floor it stands on and blurred several metres behind it, a lamp wider than a post lights around the post, and a spotlight's edge fades.

  ```ts
  import {
    LightingPlugin,
    overlayLighting,
    shaderLighting,
  } from "@yagejs/lighting";

  engine.use(
    new LightingPlugin({
      renderers: { soft: shaderLighting(), hard: overlayLighting() },
      defaultRenderer: "soft",
    }),
  );

  class CaveScene extends Scene {
    readonly name = "cave";
    readonly lighting = { renderer: "soft" };
  }
  ```

  `ShaderLightingRendererOptions` takes `layer`, `order`, `resolutionScale` and `fallback`. `resolutionScale` starts at `1`, where the drawn light lands on the same pixel grid `levelAt()` is asked about; the overlay's starts at `0.5`. The drawn picture equals what the query reports up to two sources of rounding: the shader divides a lamp into 128 slots and rounds each hidden stretch out to whole slots at both ends, which is 2/128 of that light's contribution for each separate stretch hidden from a pixel, and the light buffer holds 8 bits per channel. The overlay keeps its single hard edge, through the middle of that border.

  Which one a scene wants: the overlay builds a shape and a shadow mask per light and rebuilds them when a light or an occluder moves, so its cost grows with moving lights and with occluder outline in reach. The shader renderer spends nothing on shapes and walks the shapes in reach for every lit pixel, so its cost grows with lit screen area times shapes nearby.

  `LightConeOptions` takes `softness`, from 0 to 1, with a `coneSoftness` accessor on `LightSource`. It says how much of the cone's spread the light fades over at its edge, and it defaults to `0`, a cone that ends on a line. The fade is part of `levelAt()`, so a guard half-way into a soft edge reads as half lit; `shaderLighting()` draws it and `overlayLighting()` draws one hard edge through the middle of it.

  Occluder shapes reach the shader through one data texture per scene, so nothing caps how much outline a light may reach and nothing is dropped. A WebGL shader and a WebGPU shader ship together, drawing the same picture from the same uniforms and the same occluder data.

  `fallback` takes another renderer factory and is built instead when the browser hands Pixi a WebGL 1 context, whose shader language has none of what this renderer is written in. That is the one device limit the renderer reads before drawing; a scene on such a context with no `fallback` throws as it is entered, naming the option. A shader a driver refuses on a context that does have the language is a different case and `fallback` does not cover it, because the refusal goes to the browser console rather than to anything the engine can read. A game that wants a cheaper renderer on weaker devices configures both under names and picks one per scene.

- Updated dependencies [[`a1d07ae`](https://github.com/marco-lepore/yage/commit/a1d07ae42d858cf8e94f4bb8414096bdd4a09c16), [`0c90d77`](https://github.com/marco-lepore/yage/commit/0c90d774bdbda47f5a95c92ab7aef11d7a19e7b9), [`1f45e38`](https://github.com/marco-lepore/yage/commit/1f45e38d108b17e37a807c209b5d84159b88867c), [`6888d06`](https://github.com/marco-lepore/yage/commit/6888d06c6fdf2361f41c5521ebdda83dc833b6c4), [`a7fd74e`](https://github.com/marco-lepore/yage/commit/a7fd74e75347a7a1b56ab18fcfb55f2f5cf4da46), [`1520781`](https://github.com/marco-lepore/yage/commit/15207819383c8f9ea7ea299bf46aba07a0ee1a53), [`1520781`](https://github.com/marco-lepore/yage/commit/15207819383c8f9ea7ea299bf46aba07a0ee1a53), [`0f9d0bc`](https://github.com/marco-lepore/yage/commit/0f9d0bce27dd933d562fa6c9c66696b647574e69), [`0f9d0bc`](https://github.com/marco-lepore/yage/commit/0f9d0bce27dd933d562fa6c9c66696b647574e69), [`8e2ea03`](https://github.com/marco-lepore/yage/commit/8e2ea031ab3dd93c2ae09177eb833e8ccd9a2681), [`908622a`](https://github.com/marco-lepore/yage/commit/908622adcf1a401251539e9edd081ad7ffc7e642), [`082897e`](https://github.com/marco-lepore/yage/commit/082897ef31a1e663dea482c77848101cbc0c5af1), [`ce75bb9`](https://github.com/marco-lepore/yage/commit/ce75bb9f245266f5f382232c25b9e77b66c25b0a), [`ce75bb9`](https://github.com/marco-lepore/yage/commit/ce75bb9f245266f5f382232c25b9e77b66c25b0a), [`3bab027`](https://github.com/marco-lepore/yage/commit/3bab0271c916cd65f7e7dbe17388f7f7cedf20ff), [`851310c`](https://github.com/marco-lepore/yage/commit/851310c54e04f5cdb52819050ca0a50f36b8e4c3), [`ba12b2f`](https://github.com/marco-lepore/yage/commit/ba12b2f0f851c2472abed23878b9598e57024d5f), [`847ce80`](https://github.com/marco-lepore/yage/commit/847ce80baad0ed2a18569db9f28f185c61ab7c35), [`3bab027`](https://github.com/marco-lepore/yage/commit/3bab0271c916cd65f7e7dbe17388f7f7cedf20ff), [`5efe5f6`](https://github.com/marco-lepore/yage/commit/5efe5f6de138b71048e6f4752ed74647a9fc3e76), [`d6b8138`](https://github.com/marco-lepore/yage/commit/d6b813836696a1b8afd8f6cdf7ae1ddaf83f94e8), [`d6b8138`](https://github.com/marco-lepore/yage/commit/d6b813836696a1b8afd8f6cdf7ae1ddaf83f94e8), [`7ac9d9d`](https://github.com/marco-lepore/yage/commit/7ac9d9d0fd806e5ebd552b92ef9df7eb9b897210), [`7aba1d9`](https://github.com/marco-lepore/yage/commit/7aba1d91bef7d4172a18cb8e88092cbebab3d09b), [`7aba1d9`](https://github.com/marco-lepore/yage/commit/7aba1d91bef7d4172a18cb8e88092cbebab3d09b)]:
  - @yagejs/core@0.12.0
  - @yagejs/renderer@0.12.0

## 0.11.0

### Minor Changes

- [#304](https://github.com/marco-lepore/yage/pull/304) [`daa8214`](https://github.com/marco-lepore/yage/commit/daa821458a69d14176f5c5aebc3f4204348ddb0c) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Remove automatic serialization from light sources and occluders. Store durable
  lighting values in an explicit game save root and rebuild components with the
  scene.

- [#342](https://github.com/marco-lepore/yage/pull/342) [`72c2d67`](https://github.com/marco-lepore/yage/commit/72c2d6752afd33de8e616626d436b4b85d4512bf) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Raise the PixiJS peer floor from `^8.5.0` to `^8.8.0`.

  **Breaking:** a game on PixiJS 8.5 to 8.7 must upgrade to 8.8 or newer.

  `textureSpace`, the Graphics fill property that selects how a texture or a
  gradient maps onto a shape, does not exist before PixiJS 8.8.0. Older versions
  ignore it, so the `space` option on `linearGradient` and `radialGradient` has
  no effect there and the gradient renders in whichever mapping that version
  applies. The old floor admitted versions the engine has never supported.

### Patch Changes

- [#329](https://github.com/marco-lepore/yage/pull/329) [`8d7b5e3`](https://github.com/marco-lepore/yage/commit/8d7b5e3fe395898c7f4cbde0b352acc2713e6559) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Add caller-owned vector buffers and coordinate reads without Vec2 construction.
  - Add `getPositionInto` to light sources and occluders.
  - Reuse coordinate buffers in light-level queries and overlay camera projection.

- Updated dependencies [[`d2adfed`](https://github.com/marco-lepore/yage/commit/d2adfedb0e5d15269fe941a3a24f23ddb0126aa4), [`d951322`](https://github.com/marco-lepore/yage/commit/d951322da3dff3adfc532732f1578cc6f1149fa7), [`dc42ba4`](https://github.com/marco-lepore/yage/commit/dc42ba40cd3bbd04c8ff27bf4e8721f274dde034), [`dc42ba4`](https://github.com/marco-lepore/yage/commit/dc42ba40cd3bbd04c8ff27bf4e8721f274dde034), [`56570ae`](https://github.com/marco-lepore/yage/commit/56570ae539b98d2eefa000898c71eabea28df571), [`daa8214`](https://github.com/marco-lepore/yage/commit/daa821458a69d14176f5c5aebc3f4204348ddb0c), [`daa8214`](https://github.com/marco-lepore/yage/commit/daa821458a69d14176f5c5aebc3f4204348ddb0c), [`c105024`](https://github.com/marco-lepore/yage/commit/c105024b5402c11dc36da52b08f6ab39354da8a5), [`c8ad215`](https://github.com/marco-lepore/yage/commit/c8ad215530681caeb63484cc07b118cd977a5ba5), [`08b0d06`](https://github.com/marco-lepore/yage/commit/08b0d06b63a44a51bd6f8e8308574fd41c96af59), [`08b0d06`](https://github.com/marco-lepore/yage/commit/08b0d06b63a44a51bd6f8e8308574fd41c96af59), [`33d00e3`](https://github.com/marco-lepore/yage/commit/33d00e37801a300710cc10de0352b1aa1b1ba2f1), [`1b12043`](https://github.com/marco-lepore/yage/commit/1b120433e9570b21f5748c8cfaaf98bc781c4a62), [`7275620`](https://github.com/marco-lepore/yage/commit/7275620756183b22de3df1009e1e07615db9b40e), [`4bab66f`](https://github.com/marco-lepore/yage/commit/4bab66f0e34a387155bbc7168b048dcac167525f), [`cfde97d`](https://github.com/marco-lepore/yage/commit/cfde97de2c94416cb5bbab26a12f9c290e6b66cf), [`47bf729`](https://github.com/marco-lepore/yage/commit/47bf7297056a506d5d21cbedaa3568a363d22051), [`9b9fe07`](https://github.com/marco-lepore/yage/commit/9b9fe07d7f32219c0e9aa37265b526cdc5924ce8), [`9e194ec`](https://github.com/marco-lepore/yage/commit/9e194ec386a74c0f1ad5699c3c0db183aa86f1b1), [`9e194ec`](https://github.com/marco-lepore/yage/commit/9e194ec386a74c0f1ad5699c3c0db183aa86f1b1), [`05492cb`](https://github.com/marco-lepore/yage/commit/05492cb8e27f89fe82fedd6e307afa2f90d1f68f), [`05492cb`](https://github.com/marco-lepore/yage/commit/05492cb8e27f89fe82fedd6e307afa2f90d1f68f), [`56570ae`](https://github.com/marco-lepore/yage/commit/56570ae539b98d2eefa000898c71eabea28df571), [`aed53f7`](https://github.com/marco-lepore/yage/commit/aed53f7f5679f824846dee3c55c0342f7f07cf98), [`72c2d67`](https://github.com/marco-lepore/yage/commit/72c2d6752afd33de8e616626d436b4b85d4512bf), [`ba57361`](https://github.com/marco-lepore/yage/commit/ba5736175e8b3e06157e680b4b66d10eb8d06823), [`aa5b78e`](https://github.com/marco-lepore/yage/commit/aa5b78e18b56d17bdca4ffb8299c8ea83979e05a), [`439d0e2`](https://github.com/marco-lepore/yage/commit/439d0e205228bee15d8d79607abdba5731b0873b), [`1b12043`](https://github.com/marco-lepore/yage/commit/1b120433e9570b21f5748c8cfaaf98bc781c4a62), [`56570ae`](https://github.com/marco-lepore/yage/commit/56570ae539b98d2eefa000898c71eabea28df571), [`aaf1279`](https://github.com/marco-lepore/yage/commit/aaf1279455bc655681cf15c8edc64b1407b2a823), [`8064fa6`](https://github.com/marco-lepore/yage/commit/8064fa64099feeb1d164360b668e0721a14b7bbe), [`8064fa6`](https://github.com/marco-lepore/yage/commit/8064fa64099feeb1d164360b668e0721a14b7bbe), [`8f11936`](https://github.com/marco-lepore/yage/commit/8f119362281bf31ab59b8b907816886922aaf18f), [`b087462`](https://github.com/marco-lepore/yage/commit/b087462ab2ae27bebb7ce274402c9e278f6d472a), [`8bb9e0b`](https://github.com/marco-lepore/yage/commit/8bb9e0b905017ac724f70fc8fe55014605563e88), [`8d7b5e3`](https://github.com/marco-lepore/yage/commit/8d7b5e3fe395898c7f4cbde0b352acc2713e6559), [`8d7b5e3`](https://github.com/marco-lepore/yage/commit/8d7b5e3fe395898c7f4cbde0b352acc2713e6559), [`b64cd45`](https://github.com/marco-lepore/yage/commit/b64cd453a65a83899b9e8d5fecf4ad43bf1eb3d4), [`ff52a8a`](https://github.com/marco-lepore/yage/commit/ff52a8a4816b18f7de5309ab08606183db67e071)]:
  - @yagejs/renderer@0.11.0
  - @yagejs/core@0.11.0

## 0.10.4

### Patch Changes

- Updated dependencies [[`7a0d56e`](https://github.com/marco-lepore/yage/commit/7a0d56e3540e246673353b7b6facfeebedb2a51f), [`753050b`](https://github.com/marco-lepore/yage/commit/753050b08270af8a73f694e27ca886613c1b57fa)]:
  - @yagejs/core@0.10.4
  - @yagejs/renderer@0.10.4

## 0.10.3

### Patch Changes

- Updated dependencies [[`3cb9d19`](https://github.com/marco-lepore/yage/commit/3cb9d190e4720816c7ba83a1e6fafd4b05d2684e), [`6dc493e`](https://github.com/marco-lepore/yage/commit/6dc493e32c8a20e928621490c1308f99324e7208), [`d337ce3`](https://github.com/marco-lepore/yage/commit/d337ce3a0a8eddce46117d7ff17eabbb6f2d03b3), [`f106e5d`](https://github.com/marco-lepore/yage/commit/f106e5d3bcc0f8a6a8aa449fee9a0f9c187b4d35), [`6eaad69`](https://github.com/marco-lepore/yage/commit/6eaad6992b0923ec194e3d5e5c3f1eb812afbee8), [`83c9993`](https://github.com/marco-lepore/yage/commit/83c999385c645f158dc3ef7a8cdd995fd9f2b37c), [`31d6435`](https://github.com/marco-lepore/yage/commit/31d6435fd4260363988603fdc2e292478247e314)]:
  - @yagejs/core@0.10.3
  - @yagejs/renderer@0.10.3

## 0.10.2

### Patch Changes

- Updated dependencies [[`97ace87`](https://github.com/marco-lepore/yage/commit/97ace87237bc63accd0b0ffb840e03c51a2bb5b6), [`ef27ea3`](https://github.com/marco-lepore/yage/commit/ef27ea3d1ff31faea4fa77fd6538bd8cadabe606), [`e30b114`](https://github.com/marco-lepore/yage/commit/e30b114d416a211144463540fc6577e6abc6c1e9), [`e30b114`](https://github.com/marco-lepore/yage/commit/e30b114d416a211144463540fc6577e6abc6c1e9), [`7f0b764`](https://github.com/marco-lepore/yage/commit/7f0b76494d72bd94866436ee46a5669c08d60372), [`b29d234`](https://github.com/marco-lepore/yage/commit/b29d2342218cc899a3d286f964bb7876f81ae49d), [`7002ce8`](https://github.com/marco-lepore/yage/commit/7002ce8d35e7a10c384496fcef166884fed5e0b4)]:
  - @yagejs/renderer@0.10.2
  - @yagejs/core@0.10.2

## 0.10.1

### Patch Changes

- Updated dependencies [[`d3a730b`](https://github.com/marco-lepore/yage/commit/d3a730b1dfae45338a53ddcc1267ae3e4102a34a), [`ccc0d71`](https://github.com/marco-lepore/yage/commit/ccc0d71c7f1ae4197b56a5469f61ae4145045391), [`50cc882`](https://github.com/marco-lepore/yage/commit/50cc8825c4365165a5ebfafbb6353c26660daa23)]:
  - @yagejs/core@0.10.1
  - @yagejs/renderer@0.10.1

## 0.10.0

### Minor Changes

- [#221](https://github.com/marco-lepore/yage/pull/221) [`83733d8`](https://github.com/marco-lepore/yage/commit/83733d8b2af4251b8765c2cbe015d27c9d3c4325) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Add the optional `@yagejs/lighting` engine package.
  - Add serializable radial light and occluder components with per-scene ownership.
  - Add continuous additive `levelAt()` queries for gameplay.
  - Add a soft multiply-overlay renderer, configurable query-only mode, and a per-scene custom renderer contract.

### Patch Changes

- Updated dependencies [[`34d45fd`](https://github.com/marco-lepore/yage/commit/34d45fd690d747b7d8dd36a5972ef20d21d574da), [`f48983d`](https://github.com/marco-lepore/yage/commit/f48983dbb4e43c25b455ac3f96e7d8684266bbc3), [`f48983d`](https://github.com/marco-lepore/yage/commit/f48983dbb4e43c25b455ac3f96e7d8684266bbc3), [`042755b`](https://github.com/marco-lepore/yage/commit/042755b5649a90e99c8840747349255fbb3f95be), [`042755b`](https://github.com/marco-lepore/yage/commit/042755b5649a90e99c8840747349255fbb3f95be), [`f1048ab`](https://github.com/marco-lepore/yage/commit/f1048ab756feee84e593609521c3a58fcfc1c1a7), [`4a5b3b6`](https://github.com/marco-lepore/yage/commit/4a5b3b639ddcbb285b6a4733b89d27bcee14c50c), [`d459026`](https://github.com/marco-lepore/yage/commit/d4590265b9aa5297fb99d20b92bb5a2f19cac0c5), [`8400b55`](https://github.com/marco-lepore/yage/commit/8400b5519cb3401a0ad91ab1be511e3d885cc203), [`81eafe0`](https://github.com/marco-lepore/yage/commit/81eafe04c3b362832e2dc873bea996f36f4601fd)]:
  - @yagejs/core@0.10.0
  - @yagejs/renderer@0.10.0
