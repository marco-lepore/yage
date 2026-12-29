# @yagejs/renderer

## 0.13.0

### Minor Changes

- [#450](https://github.com/marco-lepore/yage/pull/450) [`50b2571`](https://github.com/marco-lepore/yage/commit/50b257162a4455b7ad3c27385c613b9fa649f7e3) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Add `ContainerComponent`, a visual made of several parts that one entity moves, sorts, fades and destroys as one.
  - A Pixi v8 `Graphics` takes no children and an entity takes one component per class, so a figure with several layers (a body and what it holds, a stamp with lettering, a strip of drawn chunks) had no home on one entity.
  - `addDrawing`, `addText`, `addSprite` and `addGroup` return parts (`DrawingPart`, `TextPart`, `SpritePart`, `GroupPart`) with their own `position`, `rotation`, `scale`, `alpha`, `visible`, `tint`, `zIndex` and `blendMode`, plus `setMask`, `onPointer` and `destroy`. Groups nest. No Pixi import is needed.
  - The container follows the entity's `Transform`, layer, sort, visual modifiers, masks and effects like the other visuals. Destroying the component destroys every part; using a destroyed part throws.

- [#488](https://github.com/marco-lepore/yage/pull/488) [`c3569e2`](https://github.com/marco-lepore/yage/commit/c3569e248607d88c82a6307b6594629e6e3dbf3c) Thanks [@marco-lepore](https://github.com/marco-lepore)! - A scene can own the textures it bakes: `createTexture(draw, options?)` on the scene's render tree (`this.use(SceneRenderTreeKey)`) bakes like `RendererPlugin.createTexture` and destroys the texture when that scene exits, so a scene that bakes its art on every visit no longer leaks a texture per bake.
  - `SceneRenderTree.createTexture` is new. The scene destroys its bakes after its render tree is torn down, so nothing it drew can still draw them. A scene paused under another keeps them. A code-built `SceneRenderTree` (a test double) needs the new member.
  - Destroying a registered texture now unregisters every key that still holds it, for every registered texture: a `createTexture` result, a render target's texture or any other. A key registered again with another texture since stays with that texture. Previously the key kept resolving the destroyed texture.
  - `texture.destroy()` on a `createTexture` result now also frees its GPU texture. Before, `destroy()` without `true` freed the drawing but kept the texture's source.

- [#454](https://github.com/marco-lepore/yage/pull/454) [`8b972f0`](https://github.com/marco-lepore/yage/commit/8b972f07b27d476de6b1c617fd1adc001dfb5e8e) Thanks [@marco-lepore](https://github.com/marco-lepore)! - `RendererPlugin.createTexture` takes a `resolutionScale` option: the texel density as a multiple of the renderer's resolution, as on `RenderTargetOptions`. A texture shown larger than one canvas pixel per texel (a scaled-up sprite, a camera zoom, a fit scale above 1) can be baked denser instead of soft, and the redraw after a lost graphics context keeps the same density.
  - `CreateTextureOptions` gains `resolutionScale?: number` (default `1`); it throws unless finite and above zero.
  - `width` and `height` are now optional so `resolutionScale` can be given without a size; they still come together, and one without the other throws.

- [#429](https://github.com/marco-lepore/yage/pull/429) [`ba82273`](https://github.com/marco-lepore/yage/commit/ba822735627cf5350a844c7052e7c184bba0ac62) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Drawing callbacks receive a `DrawContext`, which holds Pixi's drawing vocabulary and nothing else.
  - `GraphicsComponent.draw`, `RendererPlugin.createTexture` and `graphicsMask` pass their callback a `DrawContext`: shapes, paths, `fill` and `stroke`, `texture`, `cut`, `clear`, the transform stack and `save` / `restore`. The Pixi `Graphics` itself is passed, so nothing is wrapped.
  - Breaking: `GraphicsContext` is removed. A helper that draws for a callback takes a `DrawContext`, and `GraphicsComponent.renderObject` is typed `DisplayGraphics`. Code that called `addChild`, set `position`, `alpha` or `visible`, or called `destroy` on the callback's parameter changes the visual through the component instead.
  - `DrawFill`, `DrawStroke`, `DrawPath`, `DrawMatrix` and `DrawRoundedPoint` name the types the drawing methods take.

- [#423](https://github.com/marco-lepore/yage/pull/423) [`b804d22`](https://github.com/marco-lepore/yage/commit/b804d226cd8be730c6a2519d92789e929f7dc526) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Visual components carry their own draw order, and a layer's depth-key function reads a `SortItem` built by the renderer.
  - Breaking: `LayerSortFn` is `(item: SortItem) => number`. `SortItem` holds the child's `x` and `y`, the owning component's `sortOffset`, and its `entity` (`undefined` for a container no component owns). A custom sort written as `(c) => c.position.y` becomes `(item) => item.y`.
  - Breaking: `ySortBy` is removed. Set `sortOffset` on the visual and use `ySort`, which keys a child at `y + sortOffset`.
  - `VisualComponent` has `zIndex` and `sortOffset`, as accessors and as options on every visual. `zIndex` orders a visual among its siblings on a layer without `sort` and inside a `SortGroupComponent` without `innerSort`; on a sorted layer it logs one development warning. Both throw on a non-finite value.
  - `setLayer`, and a `SortGroupComponent` gathering or releasing its members, re-apply each visual's `zIndex`, so a visual leaving a sorted layer does not keep its last depth key as its draw order.
  - A `SortGroupComponent` keys off its owner's visual including that visual's `sortOffset`.

- [#611](https://github.com/marco-lepore/yage/pull/611) [`68e2ce5`](https://github.com/marco-lepore/yage/commit/68e2ce5134d9962b637b735204a5446987be5d1f) Thanks [@marco-lepore](https://github.com/marco-lepore)! - `fitText` finds the largest readable font size for a box and returns a style ready to draw. It measures canvas and bitmap text, wraps at each size and reports overflow if the text still exceeds the limits at the minimum size.

- [#617](https://github.com/marco-lepore/yage/pull/617) [`2b18682`](https://github.com/marco-lepore/yage/commit/2b186820083790ad1c0a7e6c8bb43df54ed8c70e) Thanks [@marco-lepore](https://github.com/marco-lepore)! - `UIText`, string button labels and their React components accept `fit` to size the text to its layout box. Choose a minimum and preferred size, optionally limit the number of lines, and read `UIText.fitResult` to check for overflow. Combine with `truncate` to shorten a one-line label only after it reaches the minimum. With or without fitting, truncation now stops at an explicit line break and preserves grapheme boundaries. Ellipsis marks an omitted second line even in a wide slot.

- [#419](https://github.com/marco-lepore/yage/pull/419) [`5ffc62f`](https://github.com/marco-lepore/yage/commit/5ffc62f0cb8a73c92880a09c2101d52cedfdaf03) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Report what the graphics context can do, and bring YAGE's drawing back after a lost context.
  - `Breaking:` the renderer draws with WebGL or WebGPU only. On a browser that offers neither, `engine.start()` rejects with Pixi's `No available renderer for the current environment`. `pixi.preference` takes `"webgl"`, `"webgpu"` or an array of the two, so `"canvas"` fails to compile, and a value that reaches the plugin's constructor at run time throws. Pixi's Canvas 2D renderer draws no light, skips every filter and ignores inverse masks, so a game that reached it ran half-drawn without saying so.
  - `Breaking:` requires `pixi.js` 8.22.0 or later. Pixi 8.21.0 throws when nested filters draw after the renderer resizes, and 8.16.0 to 8.17.1 corrupt filters and render textures on iOS 18.0 and 18.1. Pixi 8.22 turns on its accessibility layer when the player presses Tab on a fresh page, so the renderer passes `accessibilityOptions.activateOnTab: false` and Tab reaches the game's input; `pixi: { accessibilityOptions: { activateOnTab: true } }` turns it back on.
  - `renderer.capabilities` is one frozen snapshot of the graphics context the renderer draws with: `backend`, the texture, render-target and viewport limits, the sample count of an antialiased render target, fragment precision, min/max blending, and sample, filter and render support for the two float colour formats. `GraphicsCapabilities`, `GraphicsBackend` and `GraphicsFormatSupport` are exported from the package and from the `@yagejs/renderer/api` entry, which loads no Pixi.
  - `renderer.contextLost` and the `graphics:context` event report a lost context and its restore. Each event arrives in the next frame the game loop runs, at the start of its `Render` phase, where `DisplaySystem` emits it before copying transforms. A handler that throws stops the loop like any error that escapes a frame. Both members are readable from the renderer's install to `engine.destroy()`; outside that span each fails with `RendererPlugin.<member>: the graphics context is only known from the renderer's install to engine.destroy().`
  - After a restore, every live render target draws from its source again at the next frame, inputs before the targets that sample them, and every `createTexture` result draws from the drawing it keeps. Destroying such a texture frees the drawing with it.
  - `engine.destroy()` detaches every live `createRenderTarget` handle and `createTexture` result from the renderer and leaves its texture to the game, so `handle.destroy()` and `texture.destroy()` free it without a throw after the engine is gone, as in a hot reload or a test teardown.
  - `RenderTargetOptions.followResolution` (default `false`) re-allocates a buffer at the renderer's new resolution and redraws it at the next frame, for a buffer that should stay as sharp as the canvas.
  - `antialias` on a render target has no effect where `capabilities.maxSamples` is `0`, and the buffer is allocated without it rather than with Pixi's per-buffer console warning.
  - With an Inspector installed, the `"graphics"` extension answers `capabilities()` and `contextLost()`. Its type is `GraphicsDiagnostics`.

- [#419](https://github.com/marco-lepore/yage/pull/419) [`590c7d2`](https://github.com/marco-lepore/yage/commit/590c7d2f0a024c27dc3c37e2272c90a59c8e1b0f) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Report fullscreen and screen orientation through one display contract that a host can supply.
  - `Breaking:` `isFullscreen`, `orientation`, `requestFullscreen()` and `exitFullscreen()` are available from the renderer's `onStart` to `engine.destroy()`, like the other display members, because which application supplies the state is settled as the engine starts. A plugin that reads one in its own `onStart` is registered after `RendererPlugin`. Outside that span each one fails with `RendererPlugin.<member>: the display is only available from the renderer's onStart to engine.destroy(). A plugin that reads it in its own onStart must be registered after RendererPlugin.`
  - A host adapter registers a `HostDisplay` under `HostDisplayKey` in its `install`, with a `fullscreen` part, an `orientation` part, or both. A part it leaves out comes from the page. `HostDisplay`, `HostFullscreen`, `HostOrientation` and `OrientationLock` are exported, and the key and the four types are also on the `@yagejs/renderer/api` entry, which loads no Pixi. `TestHostDisplay` is a fake with both parts, for tests.
  - `fullscreenSupport` answers whether a request can change how the game is presented: `"unsupported"` on iPhone, in a frame from another origin without `allow="fullscreen"`, and in an app that already opens fullscreen. `orientationLockSupport`, `lockOrientation(lock)` and `unlockOrientation()` cover the orientation lock; a lock resolves with the orientation the host reports afterwards, which can differ from what was asked for when the device does not turn.
  - `exitFullscreen()` resolves without asking the host when the game is not fullscreen, so another element's fullscreen is left alone.
  - `screen:fullscreen` and `screen:orientation` are emitted once per change, and before the promise of a request the game made resolves.
  - The last fullscreen call wins. A request made while a request is pending shares its promise. One made while an exit is pending waits for the exit to settle and then moves in the direction of the latest call, and the reverse; every call made in the meantime shares that run. A call a later one overrode resolves when the final transition settles, so exit, request, exit leaves the game out of fullscreen with all three promises resolved.
  - Without a `resolution` setting the canvas follows the display's pixel ratio, so a window moved to a display with another ratio, and a browser zoom, resize the backing store. A configured `resolution`, at the top level or in `pixi`, is held fixed.

- [#517](https://github.com/marco-lepore/yage/pull/517) [`733bcda`](https://github.com/marco-lepore/yage/commit/733bcdabafcd32c2fd56cb48de884475df201282) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Pointer world positions use the scene's camera with no setup. `getPointerPosition()`, `tryGetPointerPosition()` and `PointerPressInfo.worldPos` go through the primary camera of the topmost scene on the stack that has an enabled camera, paused or not, so a HUD overlay or a pause menu without a camera of its own reads through the level's camera under it.
  - **Behaviour change:** a game that spawns a `CameraEntity` but never called `input.setCamera` now reads world coordinates from these APIs instead of screen coordinates. A scene that called `setCamera(cam)` in `onEnter` and `clearCamera()` in `onExit` gets the same camera without those calls while it is the topmost scene with a camera, including while a pause menu covers it.
  - `input.setCamera(camera)` is now an override for a projection of your own, kept until `input.clearCamera()`, which returns to the default camera.
  - `@yagejs/renderer`: one rule picks a scene's primary camera: the effectively enabled camera with the highest `priority`, and among equal priorities the one whose entity was created last. `primaryCamera(cameras)` and `compareCameras(a, b)` are exported, and `RendererPlugin.pointerCamera()` returns the pointer camera.
  - **Behaviour change (renderer, lighting):** cameras on shared layers are applied in that order, and lighting renders with that camera. Among equal priorities the newest camera entity now wins, where it used to depend on query order, which changed when an entity was deactivated and reactivated.
  - `@yagejs/core`: `RendererAdapter` gains an optional `pointerCamera()` and exports `RendererPointerCamera`; input's `CameraLike` is now an alias of it.

- [#432](https://github.com/marco-lepore/yage/pull/432) [`5b4ecaf`](https://github.com/marco-lepore/yage/commit/5b4ecaf3c19098e2f9d9e85c1246a3769994de7f) Thanks [@marco-lepore](https://github.com/marco-lepore)! - `LayerDef` is either an `OnScreenLayerDef`, which draws on screen at its `order`, or a `RenderTargetLayerDef`, which draws into a texture and has no `order` or `space`.
  - Breaking: `LayerDef` is a union type. Code that reads `order` from a `LayerDef` gets `number | undefined`; type the value `OnScreenLayerDef` when it always draws on screen. An interface cannot extend `LayerDef`; extend `OnScreenLayerDef` instead.
  - `RenderLayer.order` is `0` on a render-target layer, where it has no effect.

- [#616](https://github.com/marco-lepore/yage/pull/616) [`86f16a8`](https://github.com/marco-lepore/yage/commit/86f16a83127becd0d6fa8d10b869acaa4116cb9f) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Change pixel density during play with `renderer.setResolution(1)` or follow the display again with `renderer.setResolution("auto")`. Read `renderer.resolution` for the current value. Render targets that follow density changes now retain their requested size across a round trip through fractional density.

- [#474](https://github.com/marco-lepore/yage/pull/474) [`2b20ff6`](https://github.com/marco-lepore/yage/commit/2b20ff64d381f0194835c17ec89275a6825333d3) Thanks [@marco-lepore](https://github.com/marco-lepore)! - **Breaking:** `measureWrappedText` takes the drawn text's `style`, so measuring and drawing agree. `MeasureTextOptions` is now `{ style?, wordWrapWidth?, bitmap? }`: the top-level `fontFamily`, `fontSize` and `lineHeight` options are removed. Move them into `style`:

  ```ts
  import { measureWrappedText } from "@yagejs/renderer";

  // before: measureWrappedText(text, { fontFamily: "Inter", fontSize: 16, wordWrapWidth: 200 })
  measureWrappedText("Hello", {
    style: { fontFamily: "Inter", fontSize: 16 },
    wordWrapWidth: 200,
  });
  ```

  Pass the same `TextStyle` a `TextComponent` or `UIText` takes as `style`, and its weight, slant, letter spacing, stroke, word breaking and white-space handling count in the measured size. `wordWrapWidth` overrides the style's wrap width (`<= 0` measures one line). When it is omitted the text wraps as it draws: when `wordWrap` is on in `style` or the `RendererPlugin` `defaultTextStyle`, at the `wordWrapWidth` either one sets. Before, a `defaultTextStyle` with `wordWrap` on was ignored by the measure.

  Measuring the same style again no longer misses Pixi's metrics cache when the style has a `stroke`, `fill` or `dropShadow`.

- [#423](https://github.com/marco-lepore/yage/pull/423) [`3aae2f1`](https://github.com/marco-lepore/yage/commit/3aae2f10761263a32d2790b86665941335566239) Thanks [@marco-lepore](https://github.com/marco-lepore)! - `NineSliceComponent` draws a stretchable textured frame as a scene visual.
  - `new NineSliceComponent({ texture, insets, width, height, anchor?, ...visual options })` places the frame with the entity's `Transform`; `setSize(width, height)` stretches it. Sizes and insets throw when negative or non-finite.
  - Breaking: `createNineSlice` and `NineSliceOptions` are not exported. Add a `NineSliceComponent` to an entity instead of parenting a raw nine-slice sprite into another visual.

- [#429](https://github.com/marco-lepore/yage/pull/429) [`207d373`](https://github.com/marco-lepore/yage/commit/207d373f73e3b6aff8a1cbe36b5ae4097a2ff5d1) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Visual components hand out their Pixi object under one name, `renderObject`.
  - Breaking: `SpriteComponent.sprite`, `AnimatedSpriteComponent.animatedSprite`, `GraphicsComponent.graphics`, `TextComponent.text` and `SplitTextComponent.splitText` are removed. Change a visual through its component: `visible`, `alpha`, `tint`, `setText`, `mergeStyle`, `draw`. `content` reads a text's string.

- [#482](https://github.com/marco-lepore/yage/pull/482) [`dd25e67`](https://github.com/marco-lepore/yage/commit/dd25e671e45e45efa25dd0d3d1d14724fb5474cf) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Draw text in a font face that loads after the text was first drawn, and load CSS-declared faces before the first frame.
  - Canvas text no longer stays in the fallback face for good when its face finishes loading later. Every canvas text whose `fontFamily` names the loaded face is measured and drawn again at its new size: `TextComponent`, `UIText`, a `UICheckbox` label, and the texts in render-target sources (those targets redraw). Text first measured in the fallback is no longer cut off at the fallback's size.
  - `SplitTextComponent` and `UISplitText` split again when their face loads, which replaces their segments. A truncated `UIText` is cut again from its full string. UI on a dormant entity and floats in a paused scene are updated too, once per font load.
  - New `fonts:loaded` engine event (`{ families: readonly string[] }`, unquoted and lower case), emitted after the redraw, and `fontFamilyNames(fontFamily)` to compare a style's families with it. Code that sizes things from its own measurement (`measureWrappedText`) measures again on it; `measureWrappedText` no longer returns a measurement cached before the face loaded.
  - New `RendererConfig.fonts: { family, weight?, style? }[]`: the renderer loads each face (for example one an `@fontsource` stylesheet declares) and `engine.start()` waits for them for at most 3 seconds. A face that fails to load, that no `@font-face` rule declares, or that is still loading after 3 seconds logs a dev warning and the engine starts anyway. `weight` is a number from 1 to 1000 or a `TextStyle` `fontWeight`, `style` a `TextStyle` `fontStyle`; any other value, or an empty family, throws when the plugin is constructed, naming `fonts[i]` and the field. Ignored where the page has no `document.fonts`.
  - Breaking: `FloatingHandle.setLayout(fn)` and `invalidateLayout()` are removed. Delete the calls. The overlay lays a float out again whenever its content changes, including a text whose font loaded while a tooltip was open.

- [#452](https://github.com/marco-lepore/yage/pull/452) [`56285cd`](https://github.com/marco-lepore/yage/commit/56285cd0cdd59e95c8bde39128f180a281adf08d) Thanks [@marco-lepore](https://github.com/marco-lepore)! - `RendererConfig.backgroundColor` accepts `"transparent"`: the canvas is cleared to transparent pixels, so under `letterbox` the page behind the canvas (a CSS background, a texture, a frame around the play area) shows in the bars. The play area is cleared too, so a scene paints its own background. An explicit `pixi.backgroundAlpha` still wins. A `backgroundColor` that is neither a finite number nor `"transparent"` now throws when the plugin is constructed, naming the value.

- [#612](https://github.com/marco-lepore/yage/pull/612) [`fe80a11`](https://github.com/marco-lepore/yage/commit/fe80a11e58ac70d99663c86f63aa75600d69ce02) Thanks [@marco-lepore](https://github.com/marco-lepore)! - `GraphicsBudget` recommends a graphics level from recent frame times. It drops a level on sustained slow frames and recovers after a cooldown. Games choose which details to change and when to suspend sampling.

- [#429](https://github.com/marco-lepore/yage/pull/429) [`fdda394`](https://github.com/marco-lepore/yage/commit/fdda394efd47114e097a569e28b3952cd0b5305a) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Split text hands out its characters, words and lines as `TextSegment`s.
  - `TextSegment` holds what a game animates on a segment: `x`, `y`, `position`, `rotation`, `scale`, `alpha`, `tint` and `visible`.
  - Breaking: `SplitTextComponent.chars`, `words` and `lines` return `readonly TextSegment[]`. Code that used a glyph's Pixi `Text`, `BitmapText` or `Container` API (`addChild`, `style`, `getBounds`) reads the Pixi glyphs through `renderObject.chars`.

- [#622](https://github.com/marco-lepore/yage/pull/622) [`474c65c`](https://github.com/marco-lepore/yage/commit/474c65c21b077ae40870869f82cfc953e693d242) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Estimate texture memory on demand with the Inspector's `graphics.textureBudget()`. Compare live texture sources by ID, backing size and owner across scene changes.

- [#429](https://github.com/marco-lepore/yage/pull/429) [`162ce3f`](https://github.com/marco-lepore/yage/commit/162ce3fe615dcb03e64a5dc6a050d32e734249ad) Thanks [@marco-lepore](https://github.com/marco-lepore)! - A custom scene transition changes each scene through its `SceneRenderTree` and covers the swap with a transition overlay, without a Pixi object.
  - `SceneRenderTree` has `alpha`, `visible` and `setOffset(x, y)` with a matching `offset`, in virtual pixels. All three apply to the scene's world, screen and canvas layers, and a held offset keeps the canvas layers in place when the canvas resizes. A non-finite alpha or offset throws.
  - `getSceneRenderTree(ctx, scene)` returns a scene's render tree inside a transition.
  - `createTransitionOverlay(ctx, { coverScreen? })` returns a `TransitionOverlay`: a drawing above every scene's world and screen layers, with `area`, `draw`, `alpha`, `visible`, `setMask`, `clearMask` and `destroy`. Without `coverScreen` its `area` is in virtual pixels, the letterbox bars stay visible, and canvas layers draw above it. With `coverScreen: true` it covers the whole canvas, canvas layers included, in canvas pixels.
  - `SceneRenderTree.setTransitionMask(factory)` masks a scene for a transition. The scene's own `setMask` mask is set aside, not destroyed, and comes back when the returned handle is removed, so a scene keeps its mask after `chessboard` and `irisReveal`.
  - The built-in transitions use the same helpers.
  - Breaking: `getSceneContainer` is removed. A transition that faded, hid or moved the Pixi root uses `getSceneRenderTree` with `alpha`, `visible` or `setOffset`, and one that added its own `Graphics` to the stage uses `createTransitionOverlay`.
  - Breaking: a hand-written `SceneRenderTree`, such as a test fake, implements `alpha`, `visible`, `offset`, `setOffset` and `setTransitionMask`.

- [#481](https://github.com/marco-lepore/yage/pull/481) [`0bb4f74`](https://github.com/marco-lepore/yage/commit/0bb4f74b1dd5fddb8fee69ddaed2b7bbb1256023) Thanks [@marco-lepore](https://github.com/marco-lepore)! - `unregisterTexture(key, texture?)` takes the texture its caller registered: with it, the key is removed only while it still holds that texture, so an owner's cleanup leaves a later owner's registration in place. It returns whether it removed the key.
  - A scene replaced by a fresh instance of itself with a transition registers its keys before the old instance exits. The old instance's `unregisterTexture(key)` used to remove the new instance's textures, and the next lookup threw `Texture "<key>" is not loaded`. Passing the texture fixes that.
  - In development, `unregisterTexture(key)` without a texture logs a warning when it removes a key that was registered again with a different texture since it was last unregistered, because it then removes the newer owner's texture. Re-registering a key itself does not warn.

- [#619](https://github.com/marco-lepore/yage/pull/619) [`66f812e`](https://github.com/marco-lepore/yage/commit/66f812e4ec6b3a25a6ec08b4d6ac027d94d9c98b) Thanks [@marco-lepore](https://github.com/marco-lepore)! - `screen:resize` reports the CSS canvas size and the visible rectangle in virtual pixels after the fit changes either. Components can keep a paused scene's overlays aligned when the window resizes or the game enters fullscreen.

- [#423](https://github.com/marco-lepore/yage/pull/423) [`28532d4`](https://github.com/marco-lepore/yage/commit/28532d4fe5c8d853d465c7e8f373783d4ab83bd6) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Visual components report their size and take pointer listeners, and a texture can mask any visual.
  - `VisualComponent.localBounds` returns the box a visual draws in its own pixels, before position, rotation and scale, including while it is hidden.
  - `VisualComponent.onPointer(event, fn)` calls `fn` for `"down"`, `"up"`, `"tap"`, `"over"` or `"out"` on the visual, records a throw on the `ErrorBoundary`, and returns a function that removes the listener.
  - `textureMask(texture, options)` clips to a texture's alpha channel. The mask owns the sprite that draws the texture.
  - Breaking: `spriteMask` is removed. Replace `setMask(spriteMask(sprite))` with `setMask(textureMask(key))`.

- [#528](https://github.com/marco-lepore/yage/pull/528) [`9d3957b`](https://github.com/marco-lepore/yage/commit/9d3957b163d5b468a412436fb3e6216918bde9be) Thanks [@marco-lepore](https://github.com/marco-lepore)! - A scene's world has its own effect scope: `tree.world.fx` grades, blurs or distorts every world layer in one filter pass and leaves the HUD above it alone, in the same scene.
  - Each scene's on-screen layers split into two groups. Every layer at or below the topmost world layer is in the world group; every layer above it is in the UI group. A world layer is one with `space: "world"` and no `group`, or one with the new `LayerDef.group: "world"`. `group: "ui"` keeps a world-space layer out of the world group; a `"ui"` layer at or below a world layer throws at creation, naming both. A screen-space layer without a `group` that draws between world layers is in the world group, with one development warning per layer, whether it was declared there or a world layer created later landed above it. `ensureLayer` keeps an existing layer's group and warns in development when the requested `group` differs. `RenderLayer.group` reports the group; canvas and render-target layers are in neither and throw when given one. `LayerGroup` is exported, and `CreateLayerOptions` and `EnsureLayerOptions` take `group`.
  - `SceneRenderTree.world` (`SceneWorldLayers`): `fx` (scope `"world"`) puts one filter on the world group's container, so an effect covers every world layer in one pass with no seams where layers overlap; `setMask` / `clearMask` clip the world group; `layers` lists it. Filters apply in the order component, layer, world, scene, screen. `EffectScope` gains `"world"`.
  - Breaking: `SceneRenderTree.addLayerEffect` is removed. Use `tree.world.fx.addEffect(...)` for an effect over the world layers, or `tree.get(name).fx.addEffect(...)` for one layer.
  - Breaking: `tree.root`'s children are now the two group containers, which hold the layers' containers. Code that walked `tree.root.children` for layers should use `tree.getAll()`. A code-built `SceneRenderTree` (a test double) needs `world` instead of `addLayerEffect`.
  - A custom lighting renderer, or any screen-space overlay that belongs to the world picture above the gameplay layers, should create its layer with `group: "world"` so world-scope effects cover it.

### Patch Changes

- [#429](https://github.com/marco-lepore/yage/pull/429) [`e26bb25`](https://github.com/marco-lepore/yage/commit/e26bb252286c83cb6cec5a745420a1458b717bad) Thanks [@marco-lepore](https://github.com/marco-lepore)! - A layer declared with `space: "canvas"` draws in canvas pixels, outside the responsive fit and its letterbox clip, so content reaches the letterbox bars.
  - Each scene keeps its canvas layers in a second root above every scene's world and screen layers. The root is hidden, reordered and destroyed with its scene.
  - No camera binds a canvas layer. A camera whose `bindings` names one throws when the camera is added, naming the camera and the layer; a binding to a canvas layer created later is skipped. The scene's `fx` and `setMask` do not cover it, and `renderAboveEffects` leaves a node on it in place, also after `setLayer` moves the node there.
  - A sprite on a canvas layer gets no scene-default lit material, and a lit material on one throws, as on a screen layer.

- [#489](https://github.com/marco-lepore/yage/pull/489) [`dc3a4e8`](https://github.com/marco-lepore/yage/commit/dc3a4e8b5e8575f401272f4a8eaeea8fc3480a08) Thanks [@marco-lepore](https://github.com/marco-lepore)! - A `fontFamily` array passed to `TextComponent`, `SplitTextComponent`, `UIText`, `measureWrappedText` or a `defaultTextStyle` is no longer rewritten. Pixi quotes the entries of the array it is given in place when it builds the canvas font string, so a game's `["Inter Display", "sans-serif"]` turned into `['"Inter Display"', "sans-serif"]`. The renderer now hands Pixi a copy.

- [#429](https://github.com/marco-lepore/yage/pull/429) [`6dc14e6`](https://github.com/marco-lepore/yage/commit/6dc14e6aeea0b8d3e8fb17677017b44985971206) Thanks [@marco-lepore](https://github.com/marco-lepore)! - `VisualComponent.drawInactive(shown)` draws a visual whose entity is inactive, which `DisplaySystem` skips. It places the visual at the pose its `Transform` composes, with its transform modifiers, and shows it when `shown` and the component's own `enabled` and `visible` allow it. It throws for an active entity.

- [#506](https://github.com/marco-lepore/yage/pull/506) [`3efa6db`](https://github.com/marco-lepore/yage/commit/3efa6db3b9ed7deb90d777f91be89a39df2e0303) Thanks [@marco-lepore](https://github.com/marco-lepore)! - The `Entity "X" already has component Y.` error from `entity.add()` now says what to do instead. It names a child entity (`entity.spawnChild(name)`) for the second component. It notes that a subclass beside the base works only for a component that runs its own update, because a system that looks a component up by its class finds the base instance. The message starts with the same sentence as before, and an entity still holds one component per exact class.
  - `@yagejs/core`: new optional `static duplicateHint?: string` on `Component`. The error appends the class's hint; subclasses inherit it.
  - `@yagejs/renderer`: `VisualComponent` sets a hint pointing to one `ContainerComponent` for several parts on one layer and a child entity for a visual on another layer.
  - `@yagejs/particles`: `ParticleEmitterComponent` sets a hint pointing to one child entity per emitter.

- [#419](https://github.com/marco-lepore/yage/pull/419) [`f3f2d71`](https://github.com/marco-lepore/yage/commit/f3f2d7163c1d8f3f67c402771a8ad297f64a0a83) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Run YAGE games in Electron with a host adapter and a locked-down shell.
  - `RendererPlugin` draws on a page whose content security policy forbids turning strings into code: it loads PixiJS's prebuilt shader and uniform code itself, before it creates the Pixi application. A page that allows string evaluation keeps PixiJS's generated code.
  - Under such a policy on WebGPU, PixiJS writes integer uniforms as floats, so `motionBlur` from `@yagejs/effects` draws nothing there. WebGL, which the renderer asks for first, draws it.

- [#555](https://github.com/marco-lepore/yage/pull/555) [`a5cd7a6`](https://github.com/marco-lepore/yage/commit/a5cd7a655dccbbf935234b38f0a2e3516d8c4544) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Gradient stops with a very small alpha no longer throw, and stop values are validated.
  - `linearGradient` and `radialGradient` accept any stop `alpha` from 0 to 1. An alpha above 0 and below 1e-6 used to throw `Unable to convert color rgba(...)`. This also fixed the overlay lighting renderer, which threw every frame while a `LightSource.intensity` was that small.
  - Behaviour change: both factories now throw a `RangeError` naming the value before anything is created.
    - A stop's `offset` or `alpha` must be a finite number from 0 to 1, for example `radialGradient: stops[1].alpha must be a finite number from 0 to 1, got 2`. An alpha above 1 or below 0 used to be clamped, and a `NaN` alpha threw an error that did not name the stop.
    - A stop's `color` must be an integer from `0x000000` to `0xffffff`. A larger value used to lose its high bits, so `0x1000000` drew black, and a fractional color was truncated.
    - `start`, `end`, `center` and `outerCenter` must have a finite `x` and `y`, and `innerRadius` and `outerRadius` must be finite numbers of 0 or more, for example `radialGradient: outerRadius must be a finite number ≥ 0, got NaN`. These values used to reach the gradient unchecked.
  - Values in range draw the same colors as before.

- [#621](https://github.com/marco-lepore/yage/pull/621) [`ed846ec`](https://github.com/marco-lepore/yage/commit/ed846ec53445ac77bf356b08e87a2184038dc171) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Keep factory masks in a sibling container for Pixi leaves. Masks follow transforms and layer moves without adding children to sprites, graphics or text.

- [#516](https://github.com/marco-lepore/yage/pull/516) [`8ad84c6`](https://github.com/marco-lepore/yage/commit/8ad84c6b8a52acd3921bff3edd82866b43dc1903) Thanks [@marco-lepore](https://github.com/marco-lepore)! - A sprite given a lit material in a scene with no lighting renderer (one that declares no `lighting`, or selects a `null` renderer) throws an error that says to declare `readonly lighting = true` and make `surfaceLighting()` the scene's renderer, instead of only asking for `surfaceLighting()`.

- [#429](https://github.com/marco-lepore/yage/pull/429) [`20fb06e`](https://github.com/marco-lepore/yage/commit/20fb06e5c808da0c1ef42e45526432ed675765f2) Thanks [@marco-lepore](https://github.com/marco-lepore)! - A layer declared with `renderTarget` draws into a texture, not the screen, so game code fills a texture with ordinary visual components.
  - Declare the layer on the scene, or create it at runtime from the entity that needs it with `ensureLayer`; the texture lives as long as the scene either way. Visuals from any entity join the layer with `layer: name` and follow their entity's `Transform`, in the texture's pixels. `texture: key` registers the texture while the scene lives, for a `SpriteComponent` to show; scene exit destroys the texture and unregisters the key.
  - `refresh: "every-frame"` (the default) redraws the texture each frame, after every visual has taken its pose. `refresh: "on-demand"` redraws it only after `layer.renderTarget.invalidate()` or `resize()`.
  - `RenderLayer.renderTarget` holds the layer's `LayerRenderTarget`: its texture, size, resolution, `invalidate` and `resize`.
  - `RenderLayer.space` reads `"texture"` on a render-target layer, typed `RenderLayerSpace`. No camera binds such a layer, and a camera whose `bindings` names one throws when the camera is added.
  - A render-target layer takes no `order` or `space`, the `"default"` layer cannot be one, its size must be positive, and its texture key cannot be one another layer of the scene registers. A scene's declared layers are all checked when it enters, before any is created, so a bad declaration leaves no texture or key behind.
  - When two live scenes register the same texture key, the key resolves the later scene's texture and goes back to the earlier one's when the later scene exits.

- [#429](https://github.com/marco-lepore/yage/pull/429) [`bea7218`](https://github.com/marco-lepore/yage/commit/bea7218cd64809a68f77d9ac6dddb6e9ae059326) Thanks [@marco-lepore](https://github.com/marco-lepore)! - `RendererPlugin.backend` reports the graphics API Pixi picked, `"webgl"` or `"webgpu"`, typed `RendererBackend`.

- [#614](https://github.com/marco-lepore/yage/pull/614) [`500c988`](https://github.com/marco-lepore/yage/commit/500c988f0a51937b5d3301daa79137cc68a4e4da) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Pass `{ reinsert: true }` to a visual's `setLayer` to restore insertion order when reusing it on the same layer. The visual draws after its siblings at equal depth.

- [#595](https://github.com/marco-lepore/yage/pull/595) [`d20459f`](https://github.com/marco-lepore/yage/commit/d20459f155720c165d1a58fbea95245d3ae34a56) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Use `Scene.registerScoped` and `Scene.tryResolveScoped` throughout the engine. Plugins that called the internal `_registerScoped` or `_resolveScoped` aliases must use those methods instead. Scoped lookup still returns `undefined` when the service is absent.

- [#412](https://github.com/marco-lepore/yage/pull/412) [`cd014b8`](https://github.com/marco-lepore/yage/commit/cd014b818f2f97c10825552d6e4feccca77fb640) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Add sprite materials with normal maps, specular highlights, and emission.
  - `SpriteComponent` and `AnimatedSpriteComponent` accept companion `maps` (normal, specular, emission) and a `material`. `litMaterial()` and `unlitMaterial()` create immutable, shareable definitions; `setMaterial()` replaces one sprite's.
  - In a scene whose lighting backend shades sprites individually, every sprite on a world layer is lit, with or without maps. `unlitMaterial()` opts a sprite out. Elsewhere, a sprite without a material draws through Pixi's ordinary sprite path.
  - `dataTexture()` loads PNG images whose channels are numbers, without color conversion or premultiplied alpha, for normal and specular maps.
  - Grid sheets and single-page atlas animations carry their maps in the frame source. `AnimatedSpriteComponent.setSource()` replaces frames and maps together, and `AnimationController` switches both on every transition.
  - Lit sprites keep their tint, alpha, blend mode, masks, effects, and draw order. Adjacent sprites with matching settings share a draw call.
  - `AnimatedSpriteComponent` and `AnimationController` release the frame views they slice from a grid sheet when replaced or destroyed.
  - `RendererPlugin.captureCanvas()` returns the rendered pixels on WebGPU devices whose canvas format differs from the render target's, such as Linux.

- [#606](https://github.com/marco-lepore/yage/pull/606) [`bc74a98`](https://github.com/marco-lepore/yage/commit/bc74a98ea2fc9af59f2828645919c3a0c9b43840) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Apply only the winning camera transform to each layer so a stationary camera no longer makes Pixi update every sprite on that layer each frame.

- [#572](https://github.com/marco-lepore/yage/pull/572) [`fe37e81`](https://github.com/marco-lepore/yage/commit/fe37e817348b7dc6b636eee3638f47a094304c73) Thanks [@marco-lepore](https://github.com/marco-lepore)! - `textureMask` clips by the texture's alpha. Opaque pixels keep the masked image visible regardless of their color, including after toggling the inverse or resuming a scene mask.

- [#432](https://github.com/marco-lepore/yage/pull/432) [`5b4ecaf`](https://github.com/marco-lepore/yage/commit/5b4ecaf3c19098e2f9d9e85c1246a3769994de7f) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Setting `alpha` on a visual component, or passing the `alpha` option, throws on a non-finite value, naming the component class. The previous alpha stays in place.

- [#429](https://github.com/marco-lepore/yage/pull/429) [`837fe35`](https://github.com/marco-lepore/yage/commit/837fe3579c5268ab591b380fcea23257ec919f68) Thanks [@marco-lepore](https://github.com/marco-lepore)! - A visual's anchor and pivot can be read and moved after construction.
  - `SpriteComponent`, `AnimatedSpriteComponent`, `TextComponent` and `NineSliceComponent` have an `anchor` getter and setter, and `GraphicsComponent` a `pivot` getter and setter. A read returns a new `{ x, y }`.
  - `SplitTextComponent.anchor` reads and moves the block anchor. It reads `undefined` until one is set, and assigning `undefined` puts the text's layout origin back on the entity.
  - The `anchor` and `pivot` options and setters throw on a non-finite coordinate, and so does an `AnimationController` constructed with a non-finite `anchor` in an animation, naming that animation.

- [#476](https://github.com/marco-lepore/yage/pull/476) [`1f0f90f`](https://github.com/marco-lepore/yage/commit/1f0f90f442a66fd6ebaf7e36e75a3ebc830e104d) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Warn in development builds when a visual's render object was moved, rotated or scaled outside its entity's `Transform`. `DisplaySystem` overwrites the render object's pose from the `Transform` every frame, so such a write (including setting the Pixi object's `width` or `height`) was silently lost. The warning fires once per component, names what changed, and points to `modifiers.addTransform()` for a render-only offset. Production builds skip the check.

- Updated dependencies [[`3f8cfec`](https://github.com/marco-lepore/yage/commit/3f8cfeceb883f41fc3a19afc4865d2af16d23229), [`a87e2c9`](https://github.com/marco-lepore/yage/commit/a87e2c9fff481bccb473eb49efdc291d222e6e97), [`8d6aaf4`](https://github.com/marco-lepore/yage/commit/8d6aaf48d1729efb4a196aaa65063f9686c128f0), [`f1fd135`](https://github.com/marco-lepore/yage/commit/f1fd135688ad66a23b7ed49caebc8574c8fc877f), [`a3f9820`](https://github.com/marco-lepore/yage/commit/a3f98209aa06572323ff7f4f6b3e94b418d2dc0a), [`04603a7`](https://github.com/marco-lepore/yage/commit/04603a7a620a14876336c6054471f6dbd2d8a117), [`4e9028d`](https://github.com/marco-lepore/yage/commit/4e9028d589e43a157600b157a7605493fd63972b), [`3ad2ead`](https://github.com/marco-lepore/yage/commit/3ad2eadc2426245c50422328e1ec02472d827dbd), [`462d172`](https://github.com/marco-lepore/yage/commit/462d172b1b52b0ca9d50cd07607dd020be3f3079), [`3bd9fec`](https://github.com/marco-lepore/yage/commit/3bd9fec2ea419bc21a423c3802451e0ca80d2599), [`5317ff3`](https://github.com/marco-lepore/yage/commit/5317ff39cc3046753bc8284cac461cb58b25568d), [`8b3b135`](https://github.com/marco-lepore/yage/commit/8b3b1358e8592d82447927fecf9b842520f90007), [`77859c8`](https://github.com/marco-lepore/yage/commit/77859c8b19ce7bb86d74e318912fa48da7cfa75e), [`d9f1119`](https://github.com/marco-lepore/yage/commit/d9f1119186459f25786af0e78509f9fb4b21bdc3), [`3efa6db`](https://github.com/marco-lepore/yage/commit/3efa6db3b9ed7deb90d777f91be89a39df2e0303), [`f3f2d71`](https://github.com/marco-lepore/yage/commit/f3f2d7163c1d8f3f67c402771a8ad297f64a0a83), [`da918bb`](https://github.com/marco-lepore/yage/commit/da918bbb3042779088e082875dfb93ba45380a6a), [`73d6c1c`](https://github.com/marco-lepore/yage/commit/73d6c1c0104a8feec4dc4609ba444e8e3dd0863a), [`54dda37`](https://github.com/marco-lepore/yage/commit/54dda3729915eceed989fa031a19a55190aa5afb), [`1a0500d`](https://github.com/marco-lepore/yage/commit/1a0500d0b9e7d48d0e0d1c494e17d733b08c4bc8), [`5ffc62f`](https://github.com/marco-lepore/yage/commit/5ffc62f0cb8a73c92880a09c2101d52cedfdaf03), [`05bdeb6`](https://github.com/marco-lepore/yage/commit/05bdeb644ef30f539a6bb89086bacdb8f22223da), [`590c7d2`](https://github.com/marco-lepore/yage/commit/590c7d2f0a024c27dc3c37e2272c90a59c8e1b0f), [`590c7d2`](https://github.com/marco-lepore/yage/commit/590c7d2f0a024c27dc3c37e2272c90a59c8e1b0f), [`45e268e`](https://github.com/marco-lepore/yage/commit/45e268e7bd934980173f18ea1de02a08f01684de), [`733bcda`](https://github.com/marco-lepore/yage/commit/733bcdabafcd32c2fd56cb48de884475df201282), [`c6b3fe2`](https://github.com/marco-lepore/yage/commit/c6b3fe22637c5ecaa659818977f54bc6d29f3d74), [`351cb63`](https://github.com/marco-lepore/yage/commit/351cb63eb280860fc903237c33d9b1d37d4b9751), [`dd25e67`](https://github.com/marco-lepore/yage/commit/dd25e671e45e45efa25dd0d3d1d14724fb5474cf), [`400d631`](https://github.com/marco-lepore/yage/commit/400d631250a7139da20b6e8235d83cce01f03355), [`baf2d43`](https://github.com/marco-lepore/yage/commit/baf2d4317e36f284787de78422ecf20b9bdb3d75), [`0d13328`](https://github.com/marco-lepore/yage/commit/0d13328ede51c248a2826c703e1363c9e3c0c98b), [`d20459f`](https://github.com/marco-lepore/yage/commit/d20459f155720c165d1a58fbea95245d3ae34a56), [`1bdcdc6`](https://github.com/marco-lepore/yage/commit/1bdcdc629ca5d6219baa95c4cc75e217f377fa07), [`1d233ff`](https://github.com/marco-lepore/yage/commit/1d233ff1530c9bab8ae32d4ad5423318835397b0), [`285deae`](https://github.com/marco-lepore/yage/commit/285deaef0802d99db4344212becb5159cf953330), [`6b50108`](https://github.com/marco-lepore/yage/commit/6b50108c3fac00459f14d60c4f4079708fb905e3), [`b4b7da5`](https://github.com/marco-lepore/yage/commit/b4b7da5aacb69e700f56efd7383fc6a2ed9caf41), [`66f812e`](https://github.com/marco-lepore/yage/commit/66f812e4ec6b3a25a6ec08b4d6ac027d94d9c98b)]:
  - @yagejs/core@0.13.0

## 0.12.0

### Minor Changes

- [#403](https://github.com/marco-lepore/yage/pull/403) [`1520781`](https://github.com/marco-lepore/yage/commit/15207819383c8f9ea7ea299bf46aba07a0ee1a53) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Control drawing during automated play.

  Add `drawingEnabled`, `render()` and `captureCanvas()`. Suppressed frames keep pointer transforms and stacking order current without consuming pending graphics updates. Requested render targets defer drawing until the next stage draw or capture. Set a target's `dependsOn` option to wait for its input targets before drawing.

- [#400](https://github.com/marco-lepore/yage/pull/400) [`7aba1d9`](https://github.com/marco-lepore/yage/commit/7aba1d91bef7d4172a18cb8e88092cbebab3d09b) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Inherit UI input consumption through the display tree.

  Resolve UI pointer and wheel consumption from the nearest explicit boolean on the hit path. A nearer `false` overrides a consuming ancestor. Inheriting UI defaults to consuming when no explicit ancestor exists; ordinary unregistered display objects do not consume.

### Patch Changes

- [#391](https://github.com/marco-lepore/yage/pull/391) [`1f45e38`](https://github.com/marco-lepore/yage/commit/1f45e38d108b17e37a807c209b5d84159b88867c) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Include the required `order` field in the default-layer examples in the `LayerDef` documentation.

- [#377](https://github.com/marco-lepore/yage/pull/377) [`a7fd74e`](https://github.com/marco-lepore/yage/commit/a7fd74e75347a7a1b56ab18fcfb55f2f5cf4da46) Thanks [@marco-lepore](https://github.com/marco-lepore)! - `GraphicsComponent` takes a `pivot` option: the point of the drawing, in the drawing's own pixels, that sits on the entity position and that rotation and scale act about.

  ```ts
  // The circle's centre sits on the entity, so the barrel rolls in place.
  entity.add(
    new GraphicsComponent({ layer: "world", pivot: { x: 0, y: -24 } }).draw(
      (g) => {
        g.circle(0, -24, 24).fill(0x8b5a2b);
      },
    ),
  );
  ```

  It is the Graphics counterpart of the `anchor` that Sprite, AnimatedSprite, Text and SplitText take, measured in pixels rather than as a fraction because a drawing has no texture size. Both numbers must be finite; a `NaN` throws naming the component and the coordinate. The default, `{ x: 0, y: 0 }`, is the origin the `draw` callback draws around.

  The renderer and core documentation state which point a rotation acts about: the entity's own position, for the entity's own space and for every descendant, with `anchor` or `pivot` choosing which point of the art lands there.

- [#365](https://github.com/marco-lepore/yage/pull/365) [`0f9d0bc`](https://github.com/marco-lepore/yage/commit/0f9d0bce27dd933d562fa6c9c66696b647574e69) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Deliver pointer events and report what the user-interface hit test found.

  `dispatchPointerEvent(type, point, button?)` sends a press, a release or a
  move at a virtual-space point through Pixi's own event system, so a
  `@yagejs/ui` button runs its `onClick` and stacking order, a disabled button's
  pointer mode and clipping all apply. The event goes to the canvas and bubbles,
  so `@yagejs/input` receives it too and applies it at the next drain. A move
  carries whichever buttons an earlier press left held. Throws when no frame has
  been drawn yet: the event boundary hit-tests against the last object rendered
  and drops every event until one exists.

  `hitTestUIPath(x, y)` returns the hit container and its ancestors, innermost
  first, plus whether the chain crosses a pointer-consume surface. A caller that
  needs to name the element under a point — matching it against an Inspector
  snapshot, for one — reads the chain; `hitTestUI(x, y)` keeps its boolean
  answer for callers that only need the claim.

  `hasRenderedFrame()` reports whether a frame has been drawn.

- [#398](https://github.com/marco-lepore/yage/pull/398) [`082897e`](https://github.com/marco-lepore/yage/commit/082897ef31a1e663dea482c77848101cbc0c5af1) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Keep blur and glow margins visible as effect hosts scale.
  - Include child filter padding in parent effect bounds so layer, scene, and screen effects preserve nested halos and blur.
  - Leave ordinary bounds queries and local layout bounds unchanged and remove the bounds integration when the last owned effect is removed. Custom filters contribute their declared padding while sharing a host with an effect.

- [#392](https://github.com/marco-lepore/yage/pull/392) [`ce75bb9`](https://github.com/marco-lepore/yage/commit/ce75bb9f245266f5f382232c25b9e77b66c25b0a) Thanks [@marco-lepore](https://github.com/marco-lepore)! - `RendererPlugin` registers its render facet with the Inspector in `onStart` instead of `install`, so it finds an Inspector installed by a plugin registered after it, such as `DebugPlugin`.

- [#366](https://github.com/marco-lepore/yage/pull/366) [`851310c`](https://github.com/marco-lepore/yage/commit/851310c54e04f5cdb52819050ca0a50f36b8e4c3) Thanks [@marco-lepore](https://github.com/marco-lepore)! - A `SplitTextComponent` given an empty string renders nothing instead of throwing. Pixi's split of an empty string produces no line containers, and the split then called `addChild` with no arguments, which threw a `TypeError` naming Pixi internals. Mounting with an empty label, and clearing a label and setting it again, both work now; the empty state leaves `chars`, `words` and `lines` empty.

- [#374](https://github.com/marco-lepore/yage/pull/374) [`ba12b2f`](https://github.com/marco-lepore/yage/commit/ba12b2f0f851c2472abed23878b9598e57024d5f) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Three additions: a size for `createTexture`, texture handles in a sheet frame source, and a `speed` option on `AnimatedSpriteComponent`.

  `createTexture(draw, { width, height })` bakes exactly that region of the drawing, measured from `(0, 0)`. Without a size the texture is the drawn bounds, so its top-left corner is the first pixel drawn and a four-cell strip of circles bakes narrower than the cells it is sliced into. A non-finite or zero dimension throws naming the dimension.

  ```ts
  const strip = renderer.createTexture(
    (g) => {
      for (let i = 0; i < 4; i++)
        g.circle(i * 32 + 16, 16, 6 + i * 2).fill(0xffcc00);
    },
    { width: 128, height: 32 },
  );
  ```

  `SheetFrameSource.sheet` takes a `TextureRef`: an asset key, or the handle `texture(path)` returns. That is the pair `SpriteComponent`'s `texture` accepts, so a preload declaration flows into a frame source without reaching for its `path`. A grid error names the handle's key. `AtlasFrameSource.atlas` stays a key, because an atlas resolves as a `Spritesheet` and not as a texture.

  `AnimatedSpriteComponent` takes `speed` at construction, applied before the first `play()`, matching the `speed` accessor and `play({ speed })`. A non-finite value throws naming the component and the option.

  The documentation for texture fills and runtime textures carries two facts that go with the size option: a baked texture's origin without a size, and the alpha a standalone `g.texture(...)` call draws at.

- [#367](https://github.com/marco-lepore/yage/pull/367) [`d6b8138`](https://github.com/marco-lepore/yage/commit/d6b813836696a1b8afd8f6cdf7ae1ddaf83f94e8) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Support editing tilemaps in Tiled with automatic preview refresh.

  Return Pixi asset cleanup completion to the asset manager so a reload waits for texture, spritesheet and bitmap-font resources to be released.

- Updated dependencies [[`a1d07ae`](https://github.com/marco-lepore/yage/commit/a1d07ae42d858cf8e94f4bb8414096bdd4a09c16), [`0c90d77`](https://github.com/marco-lepore/yage/commit/0c90d774bdbda47f5a95c92ab7aef11d7a19e7b9), [`6888d06`](https://github.com/marco-lepore/yage/commit/6888d06c6fdf2361f41c5521ebdda83dc833b6c4), [`1520781`](https://github.com/marco-lepore/yage/commit/15207819383c8f9ea7ea299bf46aba07a0ee1a53), [`0f9d0bc`](https://github.com/marco-lepore/yage/commit/0f9d0bce27dd933d562fa6c9c66696b647574e69), [`8e2ea03`](https://github.com/marco-lepore/yage/commit/8e2ea031ab3dd93c2ae09177eb833e8ccd9a2681), [`908622a`](https://github.com/marco-lepore/yage/commit/908622adcf1a401251539e9edd081ad7ffc7e642), [`ce75bb9`](https://github.com/marco-lepore/yage/commit/ce75bb9f245266f5f382232c25b9e77b66c25b0a), [`3bab027`](https://github.com/marco-lepore/yage/commit/3bab0271c916cd65f7e7dbe17388f7f7cedf20ff), [`847ce80`](https://github.com/marco-lepore/yage/commit/847ce80baad0ed2a18569db9f28f185c61ab7c35), [`3bab027`](https://github.com/marco-lepore/yage/commit/3bab0271c916cd65f7e7dbe17388f7f7cedf20ff), [`5efe5f6`](https://github.com/marco-lepore/yage/commit/5efe5f6de138b71048e6f4752ed74647a9fc3e76), [`d6b8138`](https://github.com/marco-lepore/yage/commit/d6b813836696a1b8afd8f6cdf7ae1ddaf83f94e8), [`7ac9d9d`](https://github.com/marco-lepore/yage/commit/7ac9d9d0fd806e5ebd552b92ef9df7eb9b897210), [`7aba1d9`](https://github.com/marco-lepore/yage/commit/7aba1d91bef7d4172a18cb8e88092cbebab3d09b)]:
  - @yagejs/core@0.12.0

## 0.11.0

### Minor Changes

- [#347](https://github.com/marco-lepore/yage/pull/347) [`d951322`](https://github.com/marco-lepore/yage/commit/d951322da3dff3adfc532732f1578cc6f1149fa7) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Add a `speed` accessor to `AnimatedSpriteComponent`.
  - `speed` (get/set) is the playback rate the component already accepted through `play({ speed })`: frames advanced per tick at 60 fps, default `1`. Writing it retimes the clip that is already running, without restarting playback or moving the current frame. `0` holds the current frame while `isPlaying` stays `true`, and a negative value plays backwards.
  - With an `AnimationController` on the entity, `speed` reads the rate the sprite is actually running at, which is the animation definition's `speed` times `controller.speed` times the `playOneShot({ speed })` factor. The controller writes the rate again at its next animation switch and whenever `controller.speed` is written; a running one-shot's lock keeps the duration computed when it started. Use `AnimationController.speed` to retime every animation on the controller, and the component's `speed` to retime only the clip on screen.
  - Both entries now reject a non-finite rate: `speed = NaN` and `play({ speed: NaN })` throw naming the offending value, before the write, so the previous rate survives. `play({ speed: Infinity, loop: false })` previously jumped to the last frame and stopped; use `gotoFrame(last)` for that jump.

- [#340](https://github.com/marco-lepore/yage/pull/340) [`56570ae`](https://github.com/marco-lepore/yage/commit/56570ae539b98d2eefa000898c71eabea28df571) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Explicit camera `bindings` override the auto-bound world layers instead of replacing them, so giving one layer its own parallax ratio no longer means restating every other layer in the scene.

  A camera binds every `space: "world"` layer at full strength. Each entry in `bindings` replaces the binding for the layer it names; an entry naming a screen-space layer, or a layer the scene tree does not hold yet, is added. Bindings resolve once per camera per frame, so a world layer created after the camera spawned is bound on the next frame.

  `CameraComponentOptions.autoBind` and `CameraEntityParams.autoBind` (default `true`) restore exact-list binding: with `autoBind: false` the camera drives the layers `bindings` names and nothing else. That is the only way to leave a world-space layer untransformed — a binding with `translateRatio`, `rotateRatio` and `scaleRatio` all at `0` stops the layer following the camera but puts its origin at the viewport centre.

  A camera that was given a partial `bindings` list to restrict which layers it drives now also drives every other world-space layer. Add `autoBind: false` to that camera to keep the old result.

- [#304](https://github.com/marco-lepore/yage/pull/304) [`daa8214`](https://github.com/marco-lepore/yage/commit/daa821458a69d14176f5c5aebc3f4204348ddb0c) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Remove component snapshot methods, snapshot data types, runtime effect and mask
  restoration registries, and the optional `@yagejs/save` integration. Rebuild
  renderer resources from explicit game state when constructing a scene.

  Add `TextComponent.content` and `SplitTextComponent.content`, which read the
  displayed string back — `.text` / `.splitText` hold the pixi display object, so
  these are what the Inspector reports for those components.

  `addEffect(factory)` no longer takes an attachment-options argument, and the
  `restoreMask` export is gone.

- [#294](https://github.com/marco-lepore/yage/pull/294) [`9b9fe07`](https://github.com/marco-lepore/yage/commit/9b9fe07d7f32219c0e9aa37265b526cdc5924ce8) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Add composable game-feel cues with visual, time, camera, audio, filter, and
  particle effects.
  - Add independently removable visual modifiers for position, rotation, scale,
    opacity, and visibility.
  - Add camera modifiers for position, rotation, and zoom, and expose effective
    camera values to rendering and coordinate conversion.
  - Make built-in camera shake contribute through the camera modifier host.
  - Let effect attachments opt out of save snapshots for owner-managed runtime
    pulses.

- [#328](https://github.com/marco-lepore/yage/pull/328) [`05492cb`](https://github.com/marco-lepore/yage/commit/05492cb8e27f89fe82fedd6e307afa2f90d1f68f) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Keep diagnostic frames, clock control, and scene state consistent.
  - Export `syncCameraTransform(target, camera?, binding?)` to apply an effective camera pose and optional binding ratios. Renderer layers and scene debug drawing use the same camera transform.

- [#342](https://github.com/marco-lepore/yage/pull/342) [`72c2d67`](https://github.com/marco-lepore/yage/commit/72c2d6752afd33de8e616626d436b4b85d4512bf) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Raise the PixiJS peer floor from `^8.5.0` to `^8.8.0`.

  **Breaking:** a game on PixiJS 8.5 to 8.7 must upgrade to 8.8 or newer.

  `textureSpace`, the Graphics fill property that selects how a texture or a
  gradient maps onto a shape, does not exist before PixiJS 8.8.0. Older versions
  ignore it, so the `space` option on `linearGradient` and `radialGradient` has
  no effect there and the gradient renders in whichever mapping that version
  applies. The old floor admitted versions the engine has never supported.

- [#311](https://github.com/marco-lepore/yage/pull/311) [`aa5b78e`](https://github.com/marco-lepore/yage/commit/aa5b78e18b56d17bdca4ffb8299c8ea83979e05a) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Signal interrupted one-shots, validate animation names and sheet grids, and stop forcing nearest sampling.
  - Add `onCancel` to `playOneShot` options on `AnimationController` and
    `LayeredAnimationController`. Exactly one of `onComplete` and `onCancel`
    runs per one-shot: `onComplete` when the lock plays out, `onCancel` when a
    second one-shot, `forcePlay()`, `unlock()` or destroying the component ends
    it first. A game can now release what the one-shot was holding instead of
    losing the callback silently. A cancel callback runs after the new state is
    installed, so calling `playOneShot` from inside it takes effect.
  - `play`, `playOneShot`, `forcePlay` and `calcDuration` throw naming the
    method, the unknown name and the defined set instead of failing with a
    `TypeError` and leaving the controller reporting an animation it is not
    drawing. Add `AnimationController.has(name)` to ask first when names come
    from data.
  - `LayeredAnimationController.play`, `playOneShot` and `forcePlay` throw
    naming the layer that lacks the animation before any layer switches, so the
    layers can no longer end up on different animations. `playOneShot` checks the shared
    `startFrame` and `speed` against every layer the same way, an explicit
    duration included, which matters when layers define the same name with
    different frame counts.
  - Add `startFrame` and `speed` to `playOneShot` (and to `calcDuration`). The
    automatic lock duration is derived from the frames that will actually play,
    so the lock and the visible clip end together.
  - Add `AnimatedSpriteComponent.onFrameChange(listener)`, a multi-subscriber
    subscription returning an unsubscribe function. It owns Pixi's single
    frame-change slot, which one raw assignment used to take for itself.
  - `AnimatedSpriteComponent.play()` owns its `onComplete`: a play without one
    clears the previous callback, and an animation switch clears it too, so it
    cannot fire for an animation its author never saw.
  - Move the grid validation into the step every slicing entry shares.
    `sliceGrid`, `sliceSheet` and `sliceTextureFrames` now check that each field
    is a finite number at or above its minimum, that `columns` and `count` are
    whole numbers, and that the grid fits inside the texture, throwing naming
    the function and the offending field. A
    `frameWidth` of 0 previously derived an infinite frame count and looped
    forever; an oversize grid produced frames that read past the image.
  - Sheet slicing no longer switches the shared texture source to nearest
    sampling. That mutation re-sampled every other sprite cut from the same
    file, including smooth art. Turn on `pixelArtPreset` in the renderer config
    for nearest sampling.
  - An atlas animation with no frames throws naming the atlas and the animation,
    instead of failing inside Pixi's `AnimatedSprite` constructor.
  - Re-baking a bitmap font clears the previous bake's bold/italic
    registrations even when the new bake supplies no variants, so a stale
    emphasis atlas no longer keeps resolving.
  - Route the animation callbacks the engine invokes — `onComplete`, `onCancel`
    and frame listeners — through the error boundary, so a throw is recorded
    against the callback in `Inspector.getErrors().callbackErrors`.

- [#310](https://github.com/marco-lepore/yage/pull/310) [`8064fa6`](https://github.com/marco-lepore/yage/commit/8064fa64099feeb1d164360b668e0721a14b7bbe) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Component lookup and queries match subclasses, so a base class can name a family.
  - `DisplaySystem` runs one query on `[Transform, VisualComponent]` instead of
    one per concrete visual class. Every `VisualComponent` subclass is synced,
    including subclasses declared in other packages, and an entity carrying
    several visuals of different classes has all of them synced and modified
    rather than only the first.
  - The sync and modifier passes gate on `effectiveEnabled`, so a visual on a
    dormant entity is skipped. The `innerSort` pass skips a disabled sort group,
    matching its sibling passes.
  - Add `FollowTarget` — an `Entity`, a `Transform`, a world point, or a
    function returning one — shared by `CameraFollow`, `CameraComponent.follow`,
    `CameraEntity.follow` and `ScreenFollow`. Entity and Transform targets are
    read through `worldPosition`, so a camera following a target parented under
    a moving platform tracks where the target actually is.
  - Breaking: the structural `{ position: Vec2Like }` follow target no longer
    compiles. Pass the `Transform` itself, the entity, or a point.
  - `CameraBoundsComponent` declares `static updatePriority = 10`, so the bounds
    clamp sees this frame's position and zoom. An animated zoom-out at a level
    edge no longer shows a few pixels beyond the bounds each frame.
  - `setFit({ mode })` keeps the element the fit currently observes instead of
    re-resolving the default host.
  - Reading a destroyed `RenderTargetHandle` throws
    `RenderTargetHandle.<member>: the handle is destroyed.` instead of a bare
    `Cannot read properties of null` from inside Pixi.
  - `CameraFollow.start`, `CameraZoom.start` and `CameraEntity`'s `fitTo` reject
    a non-finite or out-of-range number at the call, naming the input, instead
    of writing it into camera state where nothing recovers it.
  - A throwing layer depth-key function, sort-group `innerSort`, follow-target
    function, zoom easing, transition easing, or mask draw callback is attributed
    to that callback in `Inspector.getErrors().callbackErrors` and rethrown.
  - Docs: under `letterbox` every scene layer is clipped to the virtual rect, so
    `extendedVirtualRects` only reports where the bars are — bar content is
    parented on the Pixi stage in canvas pixels. `screenToWorld` /
    `worldToScreen` use the camera's transform, not a layer's. Shake intensity,
    follow offset and deadzone are world pixels; mask coordinates are the masked
    object's local space. There is no `document.body` fit fallback, and the
    default blend mode is `"inherit"`.

### Patch Changes

- [#327](https://github.com/marco-lepore/yage/pull/327) [`d2adfed`](https://github.com/marco-lepore/yage/commit/d2adfedb0e5d15269fe941a3a24f23ddb0126aa4) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Clarify addon composition and lifecycle contracts.
  - Warn in development when `ensureLayer` requests an order different from an existing layer. Preserve the host's layer and order, and report each scene-tree, layer-name, requested-order mismatch only once.

- [#315](https://github.com/marco-lepore/yage/pull/315) [`dc42ba4`](https://github.com/marco-lepore/yage/commit/dc42ba40cd3bbd04c8ff27bf4e8721f274dde034) Thanks [@marco-lepore](https://github.com/marco-lepore)! - `texture(path, { scaleMode })` sets how one image is sampled.

  `texture("tiles.png", { scaleMode: "nearest" })` loads that sheet with
  nearest-neighbour sampling, for pixel art in a project that is otherwise
  smooth; `pixelArtPreset` remains the switch for a whole project. The setting
  applies to the loaded image, so every sprite drawing from it samples the same
  way.

- [#300](https://github.com/marco-lepore/yage/pull/300) [`08b0d06`](https://github.com/marco-lepore/yage/commit/08b0d06b63a44a51bd6f8e8308574fd41c96af59) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Fix a `linearGradient` doc comment that pointed at the removed `Component.onRemove` hook — destroy a gradient's backing texture in `onDestroy()` instead.

- [#344](https://github.com/marco-lepore/yage/pull/344) [`47bf729`](https://github.com/marco-lepore/yage/commit/47bf7297056a506d5d21cbedaa3568a363d22051) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Scope an effect to a set of layers, or lift one visual out of every effect.
  - `tree.addLayerEffect(factory, layers)` attaches one effect to several named layers and returns one handle for all of them: methods fan out, values come from the first listed layer. The factory runs once per layer, so this costs one filter pass per listed layer. Throws on an empty list or an unknown layer name, before attaching anything.
  - `VisualComponentOptions.renderAboveEffects` (and a matching runtime setter on every visual component) draws a visual after the scene's layers, outside every layer- and scene-scope effect, `setMask`, and the `irisReveal` / `chessboard` transition masks, while its logical parent still drives position, alpha, visibility, and camera. Screen-scope effects still cover it, and hit testing follows the logical tree. `tree.renderAboveEffects(node)` / `tree.renderWithEffects(node)` do the same for a display object the game parents in itself.

  Together these cover the common "grade the world but not the HUD" case, which previously needed one `addEffect` call per layer.

- [#296](https://github.com/marco-lepore/yage/pull/296) [`9e194ec`](https://github.com/marco-lepore/yage/commit/9e194ec386a74c0f1ad5699c3c0db183aa86f1b1) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Expand timing and animation support for feedback cues.
  - Apply live speed changes to active sprites and automatically timed one-shot locks. Layered controllers share the first controller's retimed lock and provide one speed multiplier for every layer.

- [#312](https://github.com/marco-lepore/yage/pull/312) [`439d0e2`](https://github.com/marco-lepore/yage/commit/439d0e205228bee15d8d79607abdba5731b0873b) Thanks [@marco-lepore](https://github.com/marco-lepore)! - `registerTexture`'s doc comment names the particle emitter's `texture` option as the key-based surface it feeds; the emitter's separate `textureKey` option is gone.

- [#346](https://github.com/marco-lepore/yage/pull/346) [`1b12043`](https://github.com/marco-lepore/yage/commit/1b120433e9570b21f5748c8cfaaf98bc781c4a62) Thanks [@marco-lepore](https://github.com/marco-lepore)! - `slidePush` and `irisReveal` type their `easing` option as `EasingFunction` and
  take their defaults from `@yagejs/core`'s published easings (`easeOutCubic` and
  `easeLinear`). The curves are unchanged and the type is structurally identical
  to the inline signature it replaces, so no call site changes; naming the type
  is what points a reader from a transition's options to the easing table.

- [#329](https://github.com/marco-lepore/yage/pull/329) [`8d7b5e3`](https://github.com/marco-lepore/yage/commit/8d7b5e3fe395898c7f4cbde0b352acc2713e6559) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Add caller-owned vector buffers and coordinate reads without Vec2 construction.
  - Add effective-position and coordinate-projection Into queries to cameras.
  - Reuse coordinate buffers for display synchronization, sort groups, follow targets, and shared camera transforms.

- [#338](https://github.com/marco-lepore/yage/pull/338) [`b64cd45`](https://github.com/marco-lepore/yage/commit/b64cd453a65a83899b9e8d5fecf4ad43bf1eb3d4) Thanks [@marco-lepore](https://github.com/marco-lepore)! - `VisualComponent.setLayer(name)` moves a visual to another render layer.
  - The render object is detached and re-parented through the same resolution the
    initial add uses, so a `SortGroupComponent` on the new layer claims it. Called
    before the component reaches an entity, it records the name and moves nothing.
  - The visual joins its new parent last, which on a layer with no `sort` means it
    draws in front of everything already there.
  - `layerName` is now a getter over the same value; it was a readonly field.

- Updated dependencies [[`dc42ba4`](https://github.com/marco-lepore/yage/commit/dc42ba40cd3bbd04c8ff27bf4e8721f274dde034), [`daa8214`](https://github.com/marco-lepore/yage/commit/daa821458a69d14176f5c5aebc3f4204348ddb0c), [`c105024`](https://github.com/marco-lepore/yage/commit/c105024b5402c11dc36da52b08f6ab39354da8a5), [`c8ad215`](https://github.com/marco-lepore/yage/commit/c8ad215530681caeb63484cc07b118cd977a5ba5), [`08b0d06`](https://github.com/marco-lepore/yage/commit/08b0d06b63a44a51bd6f8e8308574fd41c96af59), [`33d00e3`](https://github.com/marco-lepore/yage/commit/33d00e37801a300710cc10de0352b1aa1b1ba2f1), [`1b12043`](https://github.com/marco-lepore/yage/commit/1b120433e9570b21f5748c8cfaaf98bc781c4a62), [`7275620`](https://github.com/marco-lepore/yage/commit/7275620756183b22de3df1009e1e07615db9b40e), [`4bab66f`](https://github.com/marco-lepore/yage/commit/4bab66f0e34a387155bbc7168b048dcac167525f), [`cfde97d`](https://github.com/marco-lepore/yage/commit/cfde97de2c94416cb5bbab26a12f9c290e6b66cf), [`9e194ec`](https://github.com/marco-lepore/yage/commit/9e194ec386a74c0f1ad5699c3c0db183aa86f1b1), [`05492cb`](https://github.com/marco-lepore/yage/commit/05492cb8e27f89fe82fedd6e307afa2f90d1f68f), [`56570ae`](https://github.com/marco-lepore/yage/commit/56570ae539b98d2eefa000898c71eabea28df571), [`aed53f7`](https://github.com/marco-lepore/yage/commit/aed53f7f5679f824846dee3c55c0342f7f07cf98), [`ba57361`](https://github.com/marco-lepore/yage/commit/ba5736175e8b3e06157e680b4b66d10eb8d06823), [`56570ae`](https://github.com/marco-lepore/yage/commit/56570ae539b98d2eefa000898c71eabea28df571), [`aaf1279`](https://github.com/marco-lepore/yage/commit/aaf1279455bc655681cf15c8edc64b1407b2a823), [`8064fa6`](https://github.com/marco-lepore/yage/commit/8064fa64099feeb1d164360b668e0721a14b7bbe), [`8f11936`](https://github.com/marco-lepore/yage/commit/8f119362281bf31ab59b8b907816886922aaf18f), [`b087462`](https://github.com/marco-lepore/yage/commit/b087462ab2ae27bebb7ce274402c9e278f6d472a), [`8bb9e0b`](https://github.com/marco-lepore/yage/commit/8bb9e0b905017ac724f70fc8fe55014605563e88), [`8d7b5e3`](https://github.com/marco-lepore/yage/commit/8d7b5e3fe395898c7f4cbde0b352acc2713e6559), [`ff52a8a`](https://github.com/marco-lepore/yage/commit/ff52a8a4816b18f7de5309ab08606183db67e071)]:
  - @yagejs/core@0.11.0

## 0.10.4

### Patch Changes

- Updated dependencies [[`7a0d56e`](https://github.com/marco-lepore/yage/commit/7a0d56e3540e246673353b7b6facfeebedb2a51f), [`753050b`](https://github.com/marco-lepore/yage/commit/753050b08270af8a73f694e27ca886613c1b57fa)]:
  - @yagejs/core@0.10.4

## 0.10.3

### Patch Changes

- [#283](https://github.com/marco-lepore/yage/pull/283) [`6dc493e`](https://github.com/marco-lepore/yage/commit/6dc493e32c8a20e928621490c1308f99324e7208) Thanks [@marco-lepore](https://github.com/marco-lepore)! - An engine peer range names the one engine minor the package was built and tested against.
  - The optional `@yagejs/save` peer range is `>=0.10.2 <0.11.0`. It admitted every save from 0.3.0 up to 1.0.0 before, which npm read as a promise that any of them would work. `RendererPlugin` and `RendererSnapshotContributor` are typed against `SnapshotContributor`, which a save below 0.4.0 does not export, and the rest of that window was never built or run.
  - A game holding renderer and save on different minors now gets a version conflict from npm at install time. The previous range let that install succeed silently and resolve two copies of `@yagejs/core`, one under each package, each with its own service container and class identities.
  - The peer stays optional, so a game that installs no save package is unaffected.

- Updated dependencies [[`3cb9d19`](https://github.com/marco-lepore/yage/commit/3cb9d190e4720816c7ba83a1e6fafd4b05d2684e), [`d337ce3`](https://github.com/marco-lepore/yage/commit/d337ce3a0a8eddce46117d7ff17eabbb6f2d03b3), [`f106e5d`](https://github.com/marco-lepore/yage/commit/f106e5d3bcc0f8a6a8aa449fee9a0f9c187b4d35), [`6eaad69`](https://github.com/marco-lepore/yage/commit/6eaad6992b0923ec194e3d5e5c3f1eb812afbee8), [`83c9993`](https://github.com/marco-lepore/yage/commit/83c999385c645f158dc3ef7a8cdd995fd9f2b37c), [`31d6435`](https://github.com/marco-lepore/yage/commit/31d6435fd4260363988603fdc2e292478247e314)]:
  - @yagejs/core@0.10.3

## 0.10.2

### Patch Changes

- [#253](https://github.com/marco-lepore/yage/pull/253) [`97ace87`](https://github.com/marco-lepore/yage/commit/97ace87237bc63accd0b0ffb840e03c51a2bb5b6) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Give `AnimatedSpriteComponent` direct frame control.
  - `gotoFrame(index)` stops playback and holds the chosen frame, so a sheet can supply static poses that are not animations of their own. It throws when `index` falls outside the source's frames.
  - `frame` reads the current frame index.
  - `play({ fromStart: true })` starts at frame 0 instead of resuming. A completed non-looping animation replays in full rather than showing only its last frame. A bare `play()` still resumes from the current frame.

- [#244](https://github.com/marco-lepore/yage/pull/244) [`e30b114`](https://github.com/marco-lepore/yage/commit/e30b114d416a211144463540fc6577e6abc6c1e9) Thanks [@marco-lepore](https://github.com/marco-lepore)! - A followed camera can start on its target instead of gliding in from the world origin.
  - `snap: true` on `CameraEntity` params and on `CameraFollowOptions` places the camera on the follow target as following starts, offset included. Any `smoothing` below `1` eases from the camera's current position, so a camera that spawns without an explicit `position` opens the scene with a visible glide from `(0, 0)` to the player.
  - `snapToTarget()` on `CameraEntity`, `CameraComponent`, and `CameraFollow` does the same cut on demand — for a room change or a respawn, where easing across the map is the wrong look. It does nothing when no target is set.
  - Both skip the deadzone for that one move, centring the target. The deadzone applies again from the next frame, and camera bounds clamp on the next frame as they do for any other camera move.

- [#244](https://github.com/marco-lepore/yage/pull/244) [`e30b114`](https://github.com/marco-lepore/yage/commit/e30b114d416a211144463540fc6577e6abc6c1e9) Thanks [@marco-lepore](https://github.com/marco-lepore)! - `CameraShakeOptions.decay` is documented against the curve it actually produces.
  - `decay` scales how far the shake fades across its duration, measured against elapsed progress rather than per frame. `0` (the default) holds full intensity until the shake ends, `1` fades linearly to zero over the duration, and values above `1` reach zero earlier — at `2` the camera stops moving halfway through.
  - The reference entry described a `0..1` factor applied per frame in which `1` stopped the shake instantly. That matched neither the range nor the curve, so anything written against it is worth rechecking: `decay: 1` is a fade over the full duration, not an immediate stop.

- [#258](https://github.com/marco-lepore/yage/pull/258) [`b29d234`](https://github.com/marco-lepore/yage/commit/b29d2342218cc899a3d286f964bb7876f81ae49d) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Letterbox fit clips rendering to the virtual rect, so the bars stay blank.
  - Under `fit: { mode: "letterbox" }`, the default, content drawn outside the virtual rect no longer appears in the letterbox or pillarbox bars. Any game whose world extends past its virtual size showed that content in the bars whenever the host's aspect ratio did not match. A side-scroller wider than the viewport is the common case.
  - `expand`, `cover`, and `stretch` are unaffected. `expand` still lets the game draw into the bars deliberately, and the other two already cover the canvas.
  - A mask assigned to the fit container before fit starts still takes precedence, and stays in place when fit stops.

- [#259](https://github.com/marco-lepore/yage/pull/259) [`7002ce8`](https://github.com/marco-lepore/yage/commit/7002ce8d35e7a10c384496fcef166884fed5e0b4) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Carry through the parts of a Tiled map the package used to drop, and report the forms it cannot render.
  - Export `VisualComponent`, `visualOptionsFromData`, and the `VisualComponentOptions` / `VisualComponentData` / `VisualInteractiveOptions` types. The base behind the five built-in visual components is now public, so a component in another package can join it and pick up the render-layer field, effects host, mask lifecycle, and the shared visible/tint/alpha/blend-mode vocabulary. `@yagejs/tilemap`'s `TilemapComponent` is the first such consumer.

- Updated dependencies [[`ef27ea3`](https://github.com/marco-lepore/yage/commit/ef27ea3d1ff31faea4fa77fd6538bd8cadabe606), [`7f0b764`](https://github.com/marco-lepore/yage/commit/7f0b76494d72bd94866436ee46a5669c08d60372)]:
  - @yagejs/core@0.10.2

## 0.10.1

### Patch Changes

- Updated dependencies [[`d3a730b`](https://github.com/marco-lepore/yage/commit/d3a730b1dfae45338a53ddcc1267ae3e4102a34a), [`ccc0d71`](https://github.com/marco-lepore/yage/commit/ccc0d71c7f1ae4197b56a5469f61ae4145045391), [`50cc882`](https://github.com/marco-lepore/yage/commit/50cc8825c4365165a5ebfafbb6353c26660daa23)]:
  - @yagejs/core@0.10.1

## 0.10.0

### Minor Changes

- [#213](https://github.com/marco-lepore/yage/pull/213) [`f48983d`](https://github.com/marco-lepore/yage/commit/f48983dbb4e43c25b455ac3f96e7d8684266bbc3) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Add whole-block anchoring to `SplitTextComponent` and a common `EffectHandle.setIntensity()` method.

  Development builds now also warn when the page loads multiple copies of `@yagejs/renderer`.

- [#214](https://github.com/marco-lepore/yage/pull/214) [`042755b`](https://github.com/marco-lepore/yage/commit/042755b5649a90e99c8840747349255fbb3f95be) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Entities can now be turned off and reused instead of destroyed and respawned: `entity.setActive(false)` puts an entity and its whole subtree to sleep, and components get `onEnable` / `onDisable` to release and reacquire live resources.
  - The five visual components hide their display object while the entity is dormant and show it again on reactivation.
  - `visible` now stores what you set and reads it back unchanged; the Pixi flag is that value combined with the component being effectively enabled. Hiding a sprite by hand survives a deactivate/reactivate cycle, and a snapshot taken while the entity is dormant records your value rather than `false`.
  - Setting `component.enabled = false` hides the display object instead of leaving it painted in place.

- [#218](https://github.com/marco-lepore/yage/pull/218) [`81eafe0`](https://github.com/marco-lepore/yage/commit/81eafe04c3b362832e2dc873bea996f36f4601fd) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Offscreen render targets and a `blendMode` option on every visual component — the two pieces needed to composite objects against each other before they reach the screen.
  - **`renderer.createRenderTarget(source, options)`** draws a container into a texture your game owns and redraws on a schedule you control: `invalidate()` marks it stale, `renderIfNeeded()` draws only when something changed, `render()` forces a draw. `resolutionScale` trades texels for cost, so a half-scale light or blur buffer is a one-line change. It is the repeatable counterpart of `createTexture`, which bakes a texture once. Content is drawn in the source container's own coordinate space — the camera and the responsive `fit` transform do not reach it, so a buffer that must follow the camera positions its own children through `camera.worldToScreen()`.
  - **`blendMode`** on `SpriteComponent`, `AnimatedSpriteComponent`, `GraphicsComponent`, `TextComponent`, and `SplitTextComponent`, as both a constructor option and a live accessor. It is typed as `BlendMode` from `@yagejs/renderer`, so reaching the raw Pixi display object for the mode union is no longer necessary. Pixi constructs display objects at `"inherit"` rather than `"normal"`, and the two differ under a non-normal parent, so `serialize()` omits the field only when it is `"inherit"` and an explicit `"normal"` survives a round trip. The photoshop-style modes (`"darken"`, `"overlay"`, `"color-dodge"`, ...) need `import "pixi.js/advanced-blend-modes"` in the game's entry file; the GPU-native ones, `"erase"` included, need nothing.

  `"erase"` composites against whatever framebuffer it is drawn into, so cutting a hole in one object rather than the whole scene means drawing both into a render target. Blend behaviour inside a render target is verified on the WebGL backend and unmeasured on WebGPU.

### Patch Changes

- [#204](https://github.com/marco-lepore/yage/pull/204) [`8400b55`](https://github.com/marco-lepore/yage/commit/8400b5519cb3401a0ad91ab1be511e3d885cc203) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Correct JSDoc code examples so editor tooltips and the generated API reference match the shipped API. `@yagejs/renderer`: camera `shake`/`zoomTo` example durations are in seconds, and `defaultTextStyle` no longer lists `resolution` (it is a `TextComponent` constructor option, not a style property). `@yagejs/ui-react`: the `SplitText` reveal examples use `Tween.custom` setters instead of `Tween.to`, which only accepts a plain `Record<string, number>`.

- Updated dependencies [[`34d45fd`](https://github.com/marco-lepore/yage/commit/34d45fd690d747b7d8dd36a5972ef20d21d574da), [`f48983d`](https://github.com/marco-lepore/yage/commit/f48983dbb4e43c25b455ac3f96e7d8684266bbc3), [`042755b`](https://github.com/marco-lepore/yage/commit/042755b5649a90e99c8840747349255fbb3f95be), [`f1048ab`](https://github.com/marco-lepore/yage/commit/f1048ab756feee84e593609521c3a58fcfc1c1a7), [`4a5b3b6`](https://github.com/marco-lepore/yage/commit/4a5b3b639ddcbb285b6a4733b89d27bcee14c50c), [`d459026`](https://github.com/marco-lepore/yage/commit/d4590265b9aa5297fb99d20b92bb5a2f19cac0c5)]:
  - @yagejs/core@0.10.0

## 0.9.0

### Minor Changes

- [#188](https://github.com/marco-lepore/yage/pull/188) [`c62453b`](https://github.com/marco-lepore/yage/commit/c62453b48a5f5dbebdb26c6bab495cc7d5b64195) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Make animated sprite playback follow scene and entity time scaling.

  `AnimatedSpriteComponent` animations freeze while their scene is paused, while
  `scene.timeScale` is `0`, or while the component is disabled. Other scene and
  entity time-scale values compose with Pixi's `animationSpeed`.

- [#196](https://github.com/marco-lepore/yage/pull/196) [`22c05c8`](https://github.com/marco-lepore/yage/commit/22c05c8a561d6361ca3489eaa2d0a0ea5caf2492) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Explicit programmatic-texture path: runtime-created textures now register under asset keys.
  - New `registerTexture(key, texture)` / `unregisterTexture(key)`: put a runtime-created texture (e.g. from `RendererPlugin.createTexture`) into the global asset cache under a key, so every key-based surface resolves it like a preloaded asset — `SpriteComponent`'s `texture`, `FrameSource.sheet` strips, and particles' `textureKey`. Registering over a loaded asset's key throws; unregistering never destroys the texture (the creator owns it).
  - New `TextureRef` type (`string | TextureHandle`) — the serializable texture reference serialized components accept.
  - Breaking: `SpriteComponentOptions.texture` and `setTexture()` narrow from `TextureInput` to `TextureRef` — raw `Texture` objects are no longer accepted. `serialize()` always returns full `SpriteData` (the null-with-console.warn path is gone) and `SpriteData.textureKey` is non-null. Reference runtime textures by registered key instead.
  - Breaking: resolving a texture key that is neither preloaded nor registered now throws an error naming the key (`resolveTextureInput`, `sliceSheet`, and every component built on them) instead of producing an empty texture or an obscure downstream `TypeError`.

- [#159](https://github.com/marco-lepore/yage/pull/159) [`9b637bc`](https://github.com/marco-lepore/yage/commit/9b637bcd832476a6c47eb4dacb8cf33e9c5139b0) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Change the engine time unit from milliseconds to seconds.

  `Component.update(dt)` / `fixedUpdate(dt)` now receive seconds (~0.0167 at 60fps) instead of milliseconds. `EngineConfig.fixedTimestep` defaults to `1/60` and is expressed in seconds. All duration-based APIs follow: `Process.delay`, `ProcessSlot`/`ProcessComponent.slot` durations, `Tween`/`Sequence.wait`/`Tween.stagger` step, `KeyframeTrack` keyframe `time`, `LoadingScene.minDuration`, scene-transition durations (`fade`/`flash`/`crossFade`/`iris`/`irisReveal`/`chessboard`/`slidePush`), `CameraComponent.shake`/`zoomTo`, `AnimationController.playOneShot`, and effect durations/fades (`hitFlash`, `shockwave`, `fadeIn`/`fadeOut`) are all in seconds.

  Migration: drop any `dt / 1000` conversion in your `update`/`fixedUpdate` code, and pass durations in seconds (e.g. `300` ms becomes `0.3`).

- [#190](https://github.com/marco-lepore/yage/pull/190) [`3fbbe3d`](https://github.com/marco-lepore/yage/commit/3fbbe3d3c936f636d5069e296a4ca228b7511c86) Thanks [@marco-lepore](https://github.com/marco-lepore)! - `FrameSource` sheet slicing covers multi-row grid sheets: the sheet variant (renamed `SheetFrameSource`, with `isSheetSource`; previously `StripFrameSource`/`isStripSource`) gains the full uniform-grid options (`count`, `columns`, `startX`, `startY`, `gapX`, `gapY`), so `AnimatedSpriteComponent` and `AnimationController` can address any frame grid serializably — a plain `{ sheet, frameWidth }` still reads the single top row. The shared slicer is exported as `sliceGrid(texture, options)`; `sliceSheet` and `sliceTextureFrames` delegate to it unchanged.

- [#158](https://github.com/marco-lepore/yage/pull/158) [`0735a9a`](https://github.com/marco-lepore/yage/commit/0735a9a3a1fa6e3f7b8549887b9b87d43674df98) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Warn and fall back to the default layer when a renderable targets an undeclared layer.
  - A visual component (`SpriteComponent`, `GraphicsComponent`, `AnimatedSpriteComponent`, `TextComponent`, `SplitTextComponent`, or a custom `LayerRenderable`) whose `layer` names a layer the scene never declared now emits a dev-mode `[yage]` warning — naming the entity, the missing layer, and the scene — and renders into the `"default"` layer, instead of failing with an opaque `RenderLayer not found` error and a silently missing sprite. The warning is tree-shaken from production builds.
  - Clarified that `RendererAdapter.hitTestUI` only detects surfaces marked via `markPointerConsumeContainer` (`@yagejs/ui` primitives and `Sprite` / `AnimatedSprite` components), not raw-Pixi UI such as the dialogue addon's box; dialogue-aware callers should gate on `DialogueController.isActive()` / `isChoosing()`.

- [#178](https://github.com/marco-lepore/yage/pull/178) [`82db867`](https://github.com/marco-lepore/yage/commit/82db867c0176208d5968ae3aa68296db3d724955) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Unify the five visual components' options, delete the raw-texture escape
  hatches, and stop leaking raw `pixi.js` types from public signatures.
  - `SpriteComponent`, `AnimatedSpriteComponent`, `GraphicsComponent`,
    `TextComponent`, and `SplitTextComponent` all accept the same
    `visible?`, `tint?: ColorValue`, `alpha?: number`, and
    `interactive?: { eventMode?, consumeOnInteraction? }` options, with
    matching `visible`/`tint`/`alpha` runtime accessors — `GraphicsComponent`
    previously had none of these, and `SplitTextComponent` previously had no
    effects/mask support (`fx`, `setMask`, `clearMask`) at all; both now
    match the other three.
  - **Breaking:** `AnimatedSpriteComponentOptions.textures` and
    `AnimationDef.frames` are removed — `source` (a `FrameSource`) is now
    required on both `AnimatedSpriteComponent` and `AnimationController`, so
    every controller/sprite is always fully serializable (no more
    `serialize(): null` + warn path for raw frames). The AnimatedSprite
    tuple anchor form (`[x, y]`) is also removed — use `{ x, y }`.
  - **Breaking:** `RendererConfig.pixi` is now `Partial<ApplicationOptions>`
    instead of `Record<string, unknown>` — a misspelled Pixi Application
    option now fails typecheck instead of being silently dropped.
  - **Breaking:** no exported field, parameter, or return type in
    `@yagejs/renderer` uses a raw `pixi.js` type anymore — every one goes
    through this package's own alias layer (`DisplayContainer`,
    `DisplaySprite`, `DisplayAnimatedSprite`, `DisplaySplitText`,
    `DisplaySplitBitmapText`, `GraphicsContext`, `NineSliceSprite`, `Filter`,
    `ParticleContainer`, `Application`, `ApplicationOptions`, ...). The
    aliases are transparent type equalities, so this is type-only — no
    runtime behavior changes, and every escape hatch (`.sprite`, `.graphics`,
    `RendererPlugin.application`, ...) still returns the real Pixi object.

### Patch Changes

- [#182](https://github.com/marco-lepore/yage/pull/182) [`a5c8be9`](https://github.com/marco-lepore/yage/commit/a5c8be9527ce31a5a8f0ce6b6d94a830d2322c83) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Close the raw `pixi.js` type positions that survived the type-alias sweep.
  - New `DestroyOptions` alias in the public type vocabulary (exported from
    the barrel) — the visual components' protected `destroyOptions()` hook no
    longer names a raw `pixi.js` type in the public `.d.ts`.

- [#192](https://github.com/marco-lepore/yage/pull/192) [`f6c2fa8`](https://github.com/marco-lepore/yage/commit/f6c2fa8e508620fb5356b8e4481a199115a73a45) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Snapshot restore order is now driven by a `restorePriority` static on each component class.
  - `VisualComponent` declares priority 30 (inherited by all visual components) and `AnimationController` declares 40, so on restore the animated sprite exists before the controller's `onAdd()` drives it.

- Updated dependencies [[`0574e44`](https://github.com/marco-lepore/yage/commit/0574e44d68df2568c57d0275aff139bddebb06da), [`3f7a367`](https://github.com/marco-lepore/yage/commit/3f7a367edc5af8d0d78e6e95bcc709bd8b77d783), [`a5d7d53`](https://github.com/marco-lepore/yage/commit/a5d7d5370fb8db567f4ceb39934574ab5c37a174), [`22f8534`](https://github.com/marco-lepore/yage/commit/22f8534e8dbc9ef054c23a570ab851f8710db68f), [`da97f10`](https://github.com/marco-lepore/yage/commit/da97f10ba7cb7627f48efccf3bfe1836bfac3dbc), [`f6c2fa8`](https://github.com/marco-lepore/yage/commit/f6c2fa8e508620fb5356b8e4481a199115a73a45), [`10d3ac5`](https://github.com/marco-lepore/yage/commit/10d3ac5ec3f3dca593f35728b175df3bfd073bb6), [`8a933db`](https://github.com/marco-lepore/yage/commit/8a933db95eedb908ad98e95631d5022fe1e0ef28), [`9b637bc`](https://github.com/marco-lepore/yage/commit/9b637bcd832476a6c47eb4dacb8cf33e9c5139b0), [`9b02d02`](https://github.com/marco-lepore/yage/commit/9b02d024fe54ea30efef01a109387b839266b791), [`8156b6d`](https://github.com/marco-lepore/yage/commit/8156b6dcc8429b738c3efeb949fafd1cce245330), [`8d061c5`](https://github.com/marco-lepore/yage/commit/8d061c54eb0bbf3aed75b2b943fef1affdce7667)]:
  - @yagejs/core@0.9.0

## 0.8.0

### Minor Changes

- [#121](https://github.com/marco-lepore/yage/pull/121) [`62da81f`](https://github.com/marco-lepore/yage/commit/62da81f67076fccaff3a8af6c805dd919c6a687f) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Reference-count shared assets so a font or texture held by more than one owner survives until the last release.
  - Add `uninstallBitmapFont(name)`, the symmetric teardown for `installBitmapFont` — it frees the baked atlas (and every emphasis variant) plus the source face. Previously an install-once bitmap font had no teardown and leaked until the page unloaded.
  - Baked bitmap fonts are now reference-counted by family name, so a family shared by an `installBitmapFont` and a `webFont({ bitmap })` (or by two web-font loads) is `BitmapFont.uninstall`ed only once the last owner releases it. Unloading one `webFont` no longer wipes the atlas and variant registry out from under another consumer (review follow-up to [#116](https://github.com/marco-lepore/yage/issues/116)).

- [#119](https://github.com/marco-lepore/yage/pull/119) [`cc29414`](https://github.com/marco-lepore/yage/commit/cc29414877a074688a411d93f7ecf6781ca82ea2) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Add synthetic bold/italic for bitmap fonts via `installBitmapFont({ variants })`.

  `installBitmapFont` now accepts a `variants` array (`BitmapFontVariant[]`) that bakes weight/style emphasis atlases from the same source `.ttf` alongside the base font. A `BitmapText` whose `style.fontWeight` / `fontStyle` asks for bold or italic then renders from the matching atlas automatically — previously those props were honoured only by canvas `Text` and silently ignored by `BitmapText`.

  All baked variants are baseline-aligned to the base atlas (`baseLineOffset` + `lineHeight` normalized at bake time), so a bold span and regular text sit on one shared baseline with no vertical drift when mixed on a line.

- [#106](https://github.com/marco-lepore/yage/pull/106) [`2982d21`](https://github.com/marco-lepore/yage/commit/2982d21facc865261e258ee02dc6b8000f226e9f) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Let the auto-created `"default"` render layer be configured and sorted.
  - Declaring a `LayerDef` named `"default"` now configures the pre-created order-0 layer (its `sort`, `space`, `isRenderGroup`) instead of being silently ignored — so `{ name: "default", sort: ySort }` depth-sorts the layer entities already render on, with no per-component `layer` wiring. The declared `order` is still pinned to 0.
  - Added `RenderLayer.setSort(fn)` to opt a layer into (or out of) a depth-key at runtime; it flips `container.sortableChildren` to match. Pass `undefined` to revert to insertion order.

- [#114](https://github.com/marco-lepore/yage/pull/114) [`555a868`](https://github.com/marco-lepore/yage/commit/555a86888ec3aedca42587fab7eb3ec5f0c6eeb8) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Add a derived rendered-geometry / visibility facet to the Inspector snapshot, wired through a generic facet-contributor seam so `@yagejs/core` stays renderer-agnostic.
  - `@yagejs/core`: the Inspector gains a generic facet seam — `registerFacetContributor()` lets a plugin attach a namespaced facet (`InspectorFacetContributor`) to component and entity snapshots, surfaced under an open `facets?: InspectorFacets` map on `WorldEntitySnapshot` and `ComponentStateSnapshot`. Core knows nothing about rendering: it just invokes each registered contributor per component (tolerating an absent or throwing hook), lets the contributor pick an entity-level facet, attaches results under their namespace, and keeps everything out of `serialize()`. This mirrors the contributor pattern already used by `DebugContributor` and save's `SnapshotContributor`. No Pixi or renderer concept leaks into core.
  - `@yagejs/renderer`: now owns the render facet end-to-end. Exports `RenderFacetSnapshot<Extra>` (moved out of core) and a `RenderFacetContributor` that `RendererPlugin` registers with the Inspector on install (removed on teardown). The contributor duck-types `inspectRender()` off each graphical component and surfaces the first painted component at the entity level. `SpriteComponent`, `AnimatedSpriteComponent`, `GraphicsComponent`, `TextComponent`, and `SplitTextComponent` expose `inspectRender()` — a compute-on-demand, read-only method deriving the live display object's world-space bounds and visibility from `getLocalBounds()` (leaving the scene graph's cached transforms untouched). `SplitTextComponent` additionally reports per-glyph visibility (`glyphs`) and the visible substring (`visibleText`), so a typewriter reveal is observable from the public Inspector API. Read the facet at `snapshot.entities[].facets?.render` / `component.facets?.render`; `bounds` are world-space pixels measured from the geometry itself (a sized-but-hidden object still reports its real box; `null` only for genuinely empty/zero-area geometry, with `visible` carrying the hidden/shown state).

- [#122](https://github.com/marco-lepore/yage/pull/122) [`664748f`](https://github.com/marco-lepore/yage/commit/664748fdf3c6a9527981746d0c5bd2528db4402d) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Add `measureWrappedText(text, options)` + `MeasureTextOptions` / `MeasuredText` — a wrap-aware text-metrics primitive that returns `{ width, height, lineCount }` without constructing a live text node. Reach for it to size a panel to its text (e.g. a content-sized dialogue bubble) instead of importing `pixi.js` directly — the same escape-hatch rationale as `createNineSlice`. Wrap-aware on both paths: canvas via `CanvasTextMetrics`, bitmap via `BitmapFontManager` with the atlas's base-unit metrics scaled to `fontSize` (matching what a `BitmapText` renders at). Measurement resolves the engine-level `defaultTextStyle` under the given options — the same merge the render path applies — and reuses one internal `TextStyle` so identical repeated measures can hit pixi's metrics cache.

- [#122](https://github.com/marco-lepore/yage/pull/122) [`664748f`](https://github.com/marco-lepore/yage/commit/664748fdf3c6a9527981746d0c5bd2528db4402d) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Add a nine-slice primitive: `createNineSlice(options)` + `NineSliceOptions`, and re-export the `NineSliceSprite` type. Resolves a `TextureInput` and returns a configured stretchable frame whose corners stay crisp at any size — the same raw-display-object escape hatch as `resolveTexture`. Lets addons and games build textured panels/frames/buttons through `@yagejs/renderer` instead of importing `pixi.js` directly.

- [#120](https://github.com/marco-lepore/yage/pull/120) [`cafa74c`](https://github.com/marco-lepore/yage/commit/cafa74cbe90ec1143c60dcfd782a0a76c8d859dd) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Add `SortGroupComponent` — render a multi-part entity as one depth unit under a layer sort.
  - Under a layer `sort` (e.g. `ySort`) every visual is keyed independently, so a multi-part entity — a body plus offset child sprites, or a parent plus child entities — splits when an unrelated entity's depth key lands between its parts. `SortGroupComponent` gives the entity its own stacking context: its visuals sort among themselves inside an owned sub-container while the group sorts as a single unit against the rest of the layer (the same idea as Unity's `SortingGroup`).
  - The group sorts at the owning entity's own sprite (so `ySort` / `ySortBy` read a real position and offset), falling back to its `Transform` position when the entity renders nothing itself. Members keep insertion order and honour a manually-set `zIndex` by default; pass `innerSort` to depth-sort members among themselves. Only paint order changes — positions, rotation, and scale stay composed by the ECS `Transform`.
  - Added a `renderObject` getter to `SpriteComponent`, `GraphicsComponent`, `AnimatedSpriteComponent`, `TextComponent`, and `SplitTextComponent` for uniform access to the underlying Pixi display object.

- [#98](https://github.com/marco-lepore/yage/pull/98) [`3991288`](https://github.com/marco-lepore/yage/commit/39912883cf191cd065ef0b5779f1b65b53bcbea8) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Add split text for per-glyph / animated text — typewriter reveals, per-letter colour / wave, staggered line entrances.

  Wraps Pixi v8's experimental `SplitText` / `SplitBitmapText` and exposes the text as arrays of individually transformable display objects — `chars` (per-glyph `Text` / `BitmapText`), `words`, and `lines`.
  - **`@yagejs/renderer` — `SplitTextComponent`** (free-positioned, Transform-synced, layer-attached like `TextComponent`). `chars` / `words` / `lines` getters, `setText` / `setStyle`, `charAnchor` / `wordAnchor` / `lineAnchor` segment pivots, `resplit()` for batching under `autoSplit: false`, `tint` / `alpha`, the underlying `splitText` escape hatch, and the `bitmap` discriminator. Serializable.
  - **`@yagejs/ui` — `UISplitText`** (Yoga-laid-out UI element). Same segment API plus an `onSplit` subscription that fires whenever a re-split invalidates `chars`. Measures its natural size via Pixi's text metrics (stable under per-glyph animation). No `truncate` / word-wrap — pre-break with `\n` or use `UIText` for flowing paragraphs.
  - **`@yagejs/ui-react` — `<SplitText>` + `useSplitText`**. `useSplitText()` returns a `[ref, controls]` tuple: live `chars` / `words` / `lines` / `segments` accessors, `resplit()`, and `run(process | process[])`. `run` enqueues on a scene-scoped process queue (pauses with the scene; cancelled on unmount and on re-split so a tween never targets a destroyed glyph) and returns a `{ cancel() }` handle for that batch. Animate imperatively from any handler rather than binding up front.
  - **`@yagejs/core` — `Tween.stagger(items, factory, stepMs)`**. Maps a `Process` factory over an array, staggering each item's start by `stepMs` (the factory runs at start time, so a `Tween.to` reads its `from` then). Pairs with `useSplitText`'s `run` to cascade a tween across `chars` / `words` / `lines`.

  `SplitText` is flagged experimental in Pixi and re-lays-out on every `text` / `style` change — prefer `TextComponent` / `UIText` for static or simple dynamic strings.

- [#97](https://github.com/marco-lepore/yage/pull/97) [`23e357f`](https://github.com/marco-lepore/yage/commit/23e357f605957cc24e58ec2e504a82d4ebdcc9a0) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Web-font asset handle, engine-level default text style, and bitmap-font DX.
  - New `webFont(path, { family })` asset factory (wired as the renderer `"web-font"` loader) — a declarative `AssetHandle` for loading a plain `.ttf`/`.woff`/`.woff2` as a canvas `Text` font, resolvable through `Scene.preload` (the canvas sibling of `bitmapFont`). The `family` registers the `@font-face`; omit it to let Pixi derive it from the file name. To carry that metadata, `AssetHandle` gains an optional third `data` argument, forwarded to `AssetLoader.load(path, data)` (backward-compatible — existing loaders ignore it).
  - Engine-level default text style: `RendererConfig.defaultTextStyle` sets an app-wide base under every `TextComponent` / `UIText` `style`, and `UIPlugin({ defaultTextStyle })` layers a UI-only override on top. Precedence: per-text `style` → `UIPlugin` default → `RendererPlugin` default → Pixi default. Re-applied on `setStyle` so a recolour keeps it — no more importing `pixi.js` to touch `TextStyle.defaultTextStyle`. The renderer-level mutation is captured/restored on plugin destroy, like `pixelArtPreset`.
  - `bitmap` is now a plain `boolean` on `TextComponent` / `UIText` / `<Text>` / `UIButton` (**breaking**: the `{ font, size }` object form is removed, and the `BitmapTextOption` type is no longer exported). The bitmap font is a normal style property — pass the installed/baked font name as `style.fontFamily` (and the glyph size as `style.fontSize`) alongside `bitmap: true`. `installBitmapFont` still returns that name.
  - New `mergeStyle(style)` on `TextComponent` / `UIText`: patches the current style instead of replacing it, so an imperative recolour (`mergeStyle({ fill })`) keeps the font, size, weight, etc. `setStyle` remains a full replace (the semantics the React reconciler relies on).
  - `bitmap` DX: passing `bitmap` nested inside `style` (a silent no-op before) now emits a dev-mode warning, surfaced on every construction and `setStyle` path. `UIButton` and the React `<Button>` forward a `bitmap` boolean to their auto-wrapped string label (no effect when the child is a composed element). `UIButton.update()` refreshes the cached `bitmap` flag and `textStyle` before promoting a not-yet-created label (so a `bitmap`/`textStyle`-before-`children` two-step reconcile builds the label with the right class and style), and warns when a `bitmap` change can't apply to an existing label, mirroring `UIText`.
  - `UIPlugin` now captures and restores the UI default text-style singleton on destroy (like `RendererPlugin`), so the default no longer leaks across engine lifecycles.
  - Bitmap text no longer loses its font on re-render / recolour ([#86](https://github.com/marco-lepore/yage/issues/86)): the font now lives in `style.fontFamily` (a normal style property carried on every re-apply), and `mergeStyle` preserves it on an imperative recolour — superseding the construction-time `bitmap.font → fontFamily` fold.
  - `installBitmapFont` bakes glyphs **white** by default ([#87](https://github.com/marco-lepore/yage/issues/87)) instead of Pixi's black `TextStyle` default, so a per-text `fill` / `tint` (a multiply over the atlas) recolours them out of the box — `black × tint = black` otherwise. An explicit `style.fill` still wins.

- [#116](https://github.com/marco-lepore/yage/pull/116) [`68e7243`](https://github.com/marco-lepore/yage/commit/68e72436209f7e03f0e8ad0bde94f3d23562bcbe) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Add a declarative `bitmap` option to `webFont` so one declared font is usable as both canvas `Text` and `BitmapText` under a single family. Pass `bitmap: true` (or a `WebFontBakeOptions` object — `{ size?, chars?, resolution?, padding?, style?, variants? }`) to bake a glyph atlas from the loaded face during `preload`; the canvas face and baked atlas share the font's `family` across Pixi's separate registries. Unloading the web font uninstalls every baked atlas alongside the canvas face. Closes [#101](https://github.com/marco-lepore/yage/issues/101).

### Patch Changes

- Updated dependencies [[`62da81f`](https://github.com/marco-lepore/yage/commit/62da81f67076fccaff3a8af6c805dd919c6a687f), [`8e2ab0b`](https://github.com/marco-lepore/yage/commit/8e2ab0b301748c2ac5f3d90224d3a2cc92393865), [`face78b`](https://github.com/marco-lepore/yage/commit/face78ba63f9ef6eb52d8a677fc1d8b1457212e6), [`555a868`](https://github.com/marco-lepore/yage/commit/555a86888ec3aedca42587fab7eb3ec5f0c6eeb8), [`4627c80`](https://github.com/marco-lepore/yage/commit/4627c80e409226ff58c2214c2e1bb76e9e1d769f), [`3991288`](https://github.com/marco-lepore/yage/commit/39912883cf191cd065ef0b5779f1b65b53bcbea8), [`23e357f`](https://github.com/marco-lepore/yage/commit/23e357f605957cc24e58ec2e504a82d4ebdcc9a0)]:
  - @yagejs/core@0.8.0

## 0.7.0

### Minor Changes

- [#67](https://github.com/marco-lepore/yage/pull/67) [`a6dda59`](https://github.com/marco-lepore/yage/commit/a6dda59d9328666980c17c937f1ec7bd023efc40) Thanks [@marco-lepore](https://github.com/marco-lepore)! - `AnimatedSpriteComponent` now accepts `anchor` and `tint` options.

  `AnimatedSpriteComponentOptions` gained:
  - `anchor?: Vec2Like | readonly [number, number]` — component-level default anchor, applied during setup. Per-`AnimationDef.anchor` overrides this when set.
  - `tint?: number | string` — forwarded to `AnimatedSprite.tint` (Pixi v8 accepts both numeric colors and color strings).

  Both options are now persisted: `AnimatedSpriteData` gained optional `anchor` and `tint` fields and `serialize()` / `fromSnapshot()` round-trip them — matching `SpriteComponent` / `SpriteData` so save/load doesn't silently revert the component to defaults.

  Brings `AnimatedSpriteComponent` to parity with the equivalent setters on `SpriteComponent` so swapping between the two needs no extra boilerplate.

- [#77](https://github.com/marco-lepore/yage/pull/77) [`8d80f18`](https://github.com/marco-lepore/yage/commit/8d80f1856ac897e8dcaa28543d57ff16750e97f3) Thanks [@marco-lepore](https://github.com/marco-lepore)! - BitmapText path for pixel-art text + per-text `resolution`.
  - `TextComponent` and `UIText` accept a new `bitmap?: boolean | { font?: string; size?: number }` option. `true` bakes a dynamic bitmap font from the text's own `style`; the object form renders with an installed/loaded font by name (`size` overrides the glyph size). Canvas-rasterised Pixi `Text` is bilinear-sampled and goes blurry at non-integer scale on non-Retina displays — `BitmapText` draws crisp pre-baked glyph quads instead. Yoga measurement (the PR [#67](https://github.com/marco-lepore/yage/issues/67) word-wrap / `truncate` semantics) is unchanged on the bitmap path.
  - New `bitmapFont(path)` asset factory (wired into the renderer asset pipeline as the `"bitmap-font"` loader) for BMFont `.fnt`/`.xml` + atlas descriptors, plus an async `installBitmapFont(source, opts)` helper that loads a `.ttf` and bakes a glyph atlas via Pixi v8's `BitmapFont.install`, returning the registered font name.
  - New `resolution?: number` constructor option on `TextComponent` / `UIText` (and the React `<Text>` wrapper). Pixi v8 `resolution` is a `Text` constructor option, NOT a `TextStyle` property — this is the only way to get crisp canvas text without a prototype patch. Ignored when `bitmap` is set (bitmap resolution is fixed at font-bake time).
  - `TextComponent` serialization round-trips `bitmap` and `resolution`. `@yagejs/ui-react`'s `TextProps` gains the same two props.
  - `bitmap` / `resolution` are construction-only — Pixi v8 can't morph `Text`↔`BitmapText` or change `resolution` in place. `UIText.update()` (the React reconciler path) emits a dev-mode warning when either changes instead of silently dropping it; remount the element (e.g. change its React `key`) to switch.

- [#73](https://github.com/marco-lepore/yage/pull/73) [`069d41e`](https://github.com/marco-lepore/yage/commit/069d41e711aeb6218c1438f52a2b098ff8946526) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Core lifecycle ergonomics: animation fan-out, Transform first-read, scene reentrancy.

  **`@yagejs/renderer` — `LayeredAnimationController`**

  New helper component for multi-layer characters (head + body + outfit). Takes
  a list of sibling `AnimationController` instances and fans `play()` /
  `playOneShot()` across all of them with a single shared lock timer. The
  shared duration is computed once (from the first controller, or an explicit
  `duration` option) and passed to each child as `options.duration`, so every
  layer unlocks on the same frame regardless of per-layer frame counts. The
  master `onComplete` fires exactly once.

  `AnimationController.playOneShot` now accepts a per-call `duration` override
  on solo controllers too (the auto-computed wall-clock value is still the
  default). Doc comment clarifies the canonical pattern for narrowing
  `AnimationController<T>` through `entity.get()` / `sibling()`.

  **`@yagejs/core` — `KeyframeAnimator`**

  `KeyframeAnimationDef.setter` is now optional — omit it for pure-timeline
  tracks that fire only keyframe `event` callbacks (cutscene beats, audio
  cues). Also declared with method syntax so a
  `Record<string, KeyframeAnimationDef<number>>` literal flows into the
  constructor unchanged, without per-key `as` casts or builder helpers
  (previously failed on setter parameter contravariance under
  `strictFunctionTypes`).

  **`@yagejs/core` — `Transform`**

  The constructor leaves `_dirty = true` so the first `worldPosition` /
  `worldRotation` / `worldScale` read recomputes against whatever parent chain
  `addChild` has established by then. Previously, an unparented read before
  parenting completed would lock in a stale local-as-world value.

  **`@yagejs/core` — `SceneManager` reentrancy**

  `push`, `pop`, `replace`, and `popAll` are now safe to call from inside a
  scene lifecycle hook (`onEnter`, `onExit`, `onPause`, `onResume`,
  `beforeEnter`, `afterExit`). The call is queued on the manager's internal
  pending chain and runs after the current mutation finishes; the returned
  promise resolves when the deferred op completes. The previous throw is
  replaced with a dev-only `console.warn` so the smell still surfaces in
  development without breaking the (legitimate) "skip the title scene if a
  save exists" pattern.

- [#69](https://github.com/marco-lepore/yage/pull/69) [`90e4d30`](https://github.com/marco-lepore/yage/commit/90e4d3064d9c2804549d62844067cf487d592f0a) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Dev-mode warnings for common silent-failure modes:
  - `Component.use(Key)` now throws a named error when called at field-init
    time (before the component is bound to an entity), pointing at
    `this.service(Key)` as the lazy alternative.
  - `ColliderComponent.onCollision` on a sensor collider (or `onTrigger` on a
    non-sensor) emits a one-shot dev warning.
  - Asymmetric collision-mask pairs (where Rapier silently drops events) emit
    a one-shot dev warning per `(layers, mask)` tuple.
  - Declaring a scene layer named `"ui"` without `space: "screen"` warns that
    the auto-provisioned UI layer is being shadowed by a world-space layer.
  - A polygon collider whose convex hull drops vertices (concave input) warns
    so the developer can decompose or switch to a polyline.

  All warnings gate on `process.env.NODE_ENV !== "production"` via a new
  `isDev()` / `devWarn()` helper exported from `@yagejs/core` (`@internal`).

- [#66](https://github.com/marco-lepore/yage/pull/66) [`57a6441`](https://github.com/marco-lepore/yage/commit/57a6441f9ef8b5f7140959d6393930c2326d70e0) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Two layer-semantics fixes for scene + layer isolation.

  `LayerDef.isRenderGroup` (renderer): opt-in flag that promotes a layer's container to a Pixi v8 render group, giving it its own uniform scope. Set it on layers that host filtered content AND on any sibling layer whose pipe reads `globalUniforms` directly (`@pixi/tilemap`'s `TilemapPipe.execute` pulls `_activeUniforms.at(-1)`, so a filter elsewhere in the tree can leak its `uWorldTransformMatrix` into the tilemap draw and visibly drift the canopy). Default: `false`.

  `Scene.transparentBelow = false` (the default) is now actually enforced (core + renderer). Pushing an opaque scene on top of a stack hides every below-stack scene tree — world layers AND screen-space UI/HUD. The flag composes through the stack: a below scene stays visible only while every scene above it has `transparentBelow: true`. While a scene transition is running, both the outgoing and incoming scenes render regardless so `crossFade` and friends keep working; the chain is reapplied on `scene:transition:ended`. Previously the flag was documented but no code path enforced it, so UI from scenes below the active scene bled through.

  Breaking: games that relied on the old (unenforced) behavior — below-stack UI continuing to paint through a pushed scene — must either set `transparentBelow = true` on the pushed scene or restructure as a `replace` instead of a `push`.

- [#71](https://github.com/marco-lepore/yage/pull/71) [`0e9f86c`](https://github.com/marco-lepore/yage/commit/0e9f86cc42bb632d38a67c22aa31b6dd21cf82e7) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Renderer ergonomics: `RendererConfig.pixelArtPreset`, `CameraEntity.fitTo`, and `LayerDef.sort` + `ySort` / `ySortBy` helpers.
  - **`RendererConfig.pixelArtPreset?: boolean`** (default `false`). One flag flips `TextureStyle.defaultOptions.scaleMode = "nearest"`, `roundPixels: true` on the Pixi `Application`, and `image-rendering: pixelated` (with a `-webkit-optimize-contrast` Safari fallback) on the canvas element. Composes with `pixi: {...}` — explicit user overrides win. The `TextureStyle` global is captured on install and restored on destroy so the mutation stays scoped to the plugin's lifetime.
  - **`CameraEntityParams.fitTo?: { x; y; width; height }`**. Frames an axis-aligned world rectangle by setting both `position` (the rect's centre) and `zoom` (`contain` semantics — `min(viewportW / rect.w, viewportH / rect.h)`) at setup. Overrides explicit `position` / `zoom` when supplied. The right primitive for fixed-camera scenes (puzzle boards, arcade levels, dialog-scene insets) where the framed area is known up front and zoom matters as much as position.
  - **`LayerDef.sort?: (c: Container) => number`**. Per-frame **depth-key** function. `DisplaySystem` writes `child.zIndex = sort(child)` on every direct child of the layer, and the layer container's `sortableChildren` is flipped to `true` so Pixi's render pipeline orders by zIndex. Layers without a `sort` keep insertion order. Composes with manual `child.zIndex` writes — a depth-key fn handles the bulk; individual sprites can still write their own zIndex between frames for one-off bias.
  - **`ySort` / `ySortBy`** exported from `@yagejs/renderer`. `ySort` is `(c) => c.position.y` for the classic top-down 2D depth rule; `ySortBy(offsetOf)` adds a per-container offset to the depth key (Godot's `y_sort_origin` pattern) so anchored-at-top sprites can advertise their visual "footprint".
  - **Removed** `LayerDef.sortableChildren` — subsumed by `sort` (which enables auto-sort internally). Game code that wants Pixi's pure zIndex auto-sort without a depth-key fn can write `tree.get(name).container.sortableChildren = true` directly; the redundant declarative field is gone.

### Patch Changes

- [#67](https://github.com/marco-lepore/yage/pull/67) [`a6dda59`](https://github.com/marco-lepore/yage/commit/a6dda59d9328666980c17c937f1ec7bd023efc40) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Fix Pixi v8 deprecation warning in the `iris()` scene transition.

  `iris()` was constructing `new Graphics()` and adding the mask geometry as a child — Pixi v8 logs a deprecation because `Graphics` is no longer a `Container`. The overlay is now a real `Container` that holds the color fill `Graphics` plus the mask `Graphics`, so the warning goes away while the transition renders identically.

- Updated dependencies [[`069d41e`](https://github.com/marco-lepore/yage/commit/069d41e711aeb6218c1438f52a2b098ff8946526), [`90e4d30`](https://github.com/marco-lepore/yage/commit/90e4d3064d9c2804549d62844067cf487d592f0a), [`57a6441`](https://github.com/marco-lepore/yage/commit/57a6441f9ef8b5f7140959d6393930c2326d70e0), [`a6dda59`](https://github.com/marco-lepore/yage/commit/a6dda59d9328666980c17c937f1ec7bd023efc40), [`7ca5050`](https://github.com/marco-lepore/yage/commit/7ca5050d91479121039af5e4898fc0c220e8d7c3)]:
  - @yagejs/core@0.7.0

## 0.6.0

### Minor Changes

- [#59](https://github.com/marco-lepore/yage/pull/59) [`9a2519b`](https://github.com/marco-lepore/yage/commit/9a2519ba9ed739cacc116699fc2944eb54930e23) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Move the responsive `fit` transform off `app.stage` and onto a dedicated `_worldRoot` container that sits between stage and per-scene roots. Stage stays at identity; the world root carries scale/offset.

  Why: Pixi v8 feeds the active render group's transform to shaders via `uWorldTransformMatrix`. `@pixi/tilemap`'s pipe composes `uProjection × uWorldTransformMatrix × tilemap.worldTransform`, but `tilemap.worldTransform` is already cumulative from root — so any non-identity transform on the active render group is applied twice, silently mis-scaling tile rendering relative to Sprites/Graphics (whose batched renderer pre-transforms vertices on CPU and doesn't read `uWorldTransformMatrix`). The bug only manifested at fit ratios ≠ 1 with non-trivial camera zoom, which is why it stayed hidden on desktop and surfaced as a tile/object misalignment on mobile.

  Putting the fit transform on a regular Container child of stage keeps `uWorldTransformMatrix = identity` at render time, so `@pixi/tilemap`'s pipe — and any other shader that reads `uWorldTransformMatrix` — composes correctly. Stage-direct children (transition overlays, the screen-scope `RendererPlugin.fx` host) keep their canvas-pixel coordinates as before.

  User-visible surface is unchanged for `canvasToVirtual`, scene render trees, and the `Fit` controller's outputs. The only structural change is one extra container in the tree (`stage → _worldRoot → scene roots`).

  Also fixes a pre-existing bug in `hitTestUI`: the method is documented to take virtual coordinates (matching how the input plugin stores pointer positions) but was forwarding them straight through to `EventBoundary.hitTest`, which expects canvas-relative coordinates per the Pixi v8 spec. At fit ratio 1 the two coincide so the bug stayed hidden on desktop; at any other ratio (mobile / responsive) UI auto-consume silently missed every surface. The method now converts via `FitController.virtualToCanvas` before calling `boundary.hitTest`.

- [#61](https://github.com/marco-lepore/yage/pull/61) [`cd26383`](https://github.com/marco-lepore/yage/commit/cd2638345e54709a2a5281334dc71448de64f4cf) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Add four scene transitions: `iris` (close-then-open dip-to-color, retro Zelda style), `irisReveal` (one-way circular reveal of the destination), `chessboard` (staggered cell-by-cell mask reveal), and `slidePush` (incoming and outgoing scenes translate in lockstep). All four size their masks/translations against `renderer.virtualSize` so they line up correctly with the scene root under any responsive-fit ratio. `IrisOptions.center` and `IrisRevealOptions.center` are documented as virtual-space pixels.

  Also adds `getVirtualBounds(ctx)` as a transition-author helper alongside `getSceneContainer`. Returns `{ width, height }` of the coordinate space scene roots and `app.stage` operate in — the right thing to size fullscreen overlays / masks / slide distances against. Reaching for `app.screen` (canvas pixels) on stage children is a footgun that surfaces only on non-1.0 fit ratios; the transition guides now flag it explicitly.

- [#62](https://github.com/marco-lepore/yage/pull/62) [`d9be1b3`](https://github.com/marco-lepore/yage/commit/d9be1b365ae83a8ca365d72003ec23e6fbb8679f) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Re-home `fade`, `flash`, and `iris` overlays under the world-root architecture introduced in [#59](https://github.com/marco-lepore/yage/issues/59) (which moved the fit transform off `app.stage` onto a dedicated `_worldRoot`). All three now parent to `renderer.worldRoot` by default and size against `renderer.visibleCanvasRect` (the canvas extent in virtual pixels). Net effect:
  - **letterbox** — overlay covers the virtual rect; bars stay visible (the worldRoot mask clips overshoot).
  - **expand** — overlay paints into the bars too (no clipping mask under expand), matching the model where `expand` games treat the bar area as part of the play surface.
  - **cover / stretch** — overlay covers what's on screen.

  Adds an opt-in `coverScreen?: boolean` to `FadeOptions`, `FlashOptions`, and `IrisOptions` that re-parents the overlay to `app.stage` and sizes against `app.screen.width / .height` — covers the canvas including letterbox bars, for the rare case where the host-page background showing through is jarring.

  `IrisOptions.center` and `IrisRevealOptions.center` are now both consistently in **virtual pixels** (game coordinates). When `coverScreen: true`, the iris center is converted internally via `renderer.virtualToCanvas`.

  Also exposes `RendererPlugin.worldRoot: Container` as a public getter so custom transition authors can parent virtual-space overlays without resolving private internals.

  The scene-root transitions (`chessboard`, `irisReveal`, `slidePush`) are unchanged — they manipulate scene roots directly and have always operated correctly in virtual pixels.

### Patch Changes

- [#61](https://github.com/marco-lepore/yage/pull/61) [`cd26383`](https://github.com/marco-lepore/yage/commit/cd2638345e54709a2a5281334dc71448de64f4cf) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Fix `fade` and `flash` overlay sizing under responsive fit. The full-screen rect was sized from `app.screen` (canvas pixels) but parented to `app.stage`, which carries the fit transform — so on devices where the virtual size differs from the canvas size (mobile letterbox, any non-1.0 fit ratio) the overlay covered only a fraction of the viewport. Now sized from `renderer.virtualSize` like the other transitions.

- [#64](https://github.com/marco-lepore/yage/pull/64) [`47ffab6`](https://github.com/marco-lepore/yage/commit/47ffab6b37423155f92e97519b66b73e14b73039) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Fix `FitController` resize feedback loop on hosts with a border or padding.
  - `FitController` now measures the host's content box (synchronous initial apply via `getBoundingClientRect()` minus computed padding/border, ResizeObserver via `contentBoxSize`) instead of the border-box. Sizing the canvas to the border-box on a host without an explicit height pushed the host's intrinsic block-size up by `2 × border` per apply, the observer re-fired, and the loop only stopped when the host hit a parent-driven cap like `max-height: 100%` — visible as the gradual Y-axis grow on initial mount and on viewport resize-up.

- [#55](https://github.com/marco-lepore/yage/pull/55) [`e4d8823`](https://github.com/marco-lepore/yage/commit/e4d882380e37a02c8fd259c5019c576a46f9aa89) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Typed reactive stores in core + a new Save IO instance built on them; snapshot system renamed to free the `Save*` namespace.
  - `RendererPlugin`'s optional snapshot bridge now resolves the renamed `SnapshotServiceKey` (peer-dep dynamic import), tracking the rename in `@yagejs/save`.

- Updated dependencies [[`1126143`](https://github.com/marco-lepore/yage/commit/11261436719fed28472cec3143281632f082add5), [`fe4aabc`](https://github.com/marco-lepore/yage/commit/fe4aabcf25525d078e584ab96e69dd907d96bc7c)]:
  - @yagejs/core@0.6.0

## 0.5.0

### Minor Changes

- [#54](https://github.com/marco-lepore/yage/pull/54) [`cf617fe`](https://github.com/marco-lepore/yage/commit/cf617fe0f28db6ea1a5af7992b76dc19eec8cd0c) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Fullscreen helper, viewport-lifecycle bus events, and a letterbox clipping fix.

  **Fullscreen helper on `RendererPlugin`** (additive)
  - `RendererPlugin.requestFullscreen()` / `exitFullscreen()` / `isFullscreen` getter — wraps the browser fullscreen API with a `webkitRequestFullscreen` fallback for iOS Safari. Targets the configured `container` (so DOM overlays placed alongside the canvas remain inside the fullscreened area), falling back to the canvas when no container was provided.
  - `RendererPlugin.orientation` getter — current `OrientationType`, or `null` when neither `screen.orientation` nor the legacy `window.orientation` angle is available.

  **New typed events on `EngineEvents`** (additive)
  - `screen:fullscreen` with payload `{ active: boolean }` — fired by `RendererPlugin` on `fullscreenchange` / `webkitfullscreenchange` (entering, exiting, Esc, browser UI).
  - `screen:orientation` with payload `{ type: OrientationType }` — fired by `RendererPlugin` on `screen.orientation.change`, falling back to `window.orientationchange` on browsers without the modern API.
  - Listeners install during `RendererPlugin.install()` (gated behind `typeof document/window !== "undefined"` so node-environment tests are unaffected) and tear down in `onDestroy()`.

  **Bug fix: `letterbox` now actually clips world content to the virtual rect**

  `letterbox` and `expand` shared the same transform with no clip, so any game whose world is larger than the virtual rect (e.g. a side-scroller) would render world content into the letterbox bars whenever the host's aspect ratio didn't match virtual. The contract documented for `letterbox` ("leftover canvas painted with `backgroundColor` — bars are blank") was prose-only. Fullscreen made the leak obvious because it forces the container to the viewport's aspect ratio. Under `letterbox` the `FitController` now installs a `Graphics` mask on the stage covering `(0, 0, virtualWidth, virtualHeight)`, restoring the doc'd behaviour. `expand`, `cover`, and `stretch` deliberately don't clip (`expand` is the explicit opt-out for games drawing into bars; the other two cover the canvas already). No API change — existing games on `letterbox` should look the same on aspect-matched hosts and gain proper bar-clipping on mismatched ones.

- [#52](https://github.com/marco-lepore/yage/pull/52) [`d998fc1`](https://github.com/marco-lepore/yage/commit/d998fc16746ee56ff3cad22a5fdf77b2ac19800b) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Input ergonomics: frame-deferred action edges, pointer/wheel consume primitives, listener parity, and UI auto-consume via the renderer's hit-test fallback.
  - `RendererPlugin` now implements the `hitTestUI(x, y)` extension on `RendererAdapter`. Walks Pixi's `EventBoundary.rootBoundary.hitTest` result up the parent chain and returns `true` when any ancestor was flagged via `markPointerConsumeContainer` (from `@yagejs/core`). `@yagejs/input` calls this on `pointerdown` drains to auto-claim presses landing on UI surfaces.
  - `SpriteComponent` and `AnimatedSpriteComponent` gain an optional `interactive?: { eventMode?, consumeOnInteraction? }` config. When `interactive` is set, the underlying Pixi sprite gets `eventMode: "static"` (or whatever was passed). When `consumeOnInteraction: true`, the sprite is also added to the consume registry — pointer presses landing on it auto-claim, so a tappable in-world sprite never double-fires gameplay actions like `MouseLeft`. Default `false` preserves the "I want both Pixi events AND the action map" use case.

### Patch Changes

- Updated dependencies [[`cf617fe`](https://github.com/marco-lepore/yage/commit/cf617fe0f28db6ea1a5af7992b76dc19eec8cd0c), [`bc3790d`](https://github.com/marco-lepore/yage/commit/bc3790dc4c31c42c4821cd275a9376a0830bb0db), [`d998fc1`](https://github.com/marco-lepore/yage/commit/d998fc16746ee56ff3cad22a5fdf77b2ac19800b), [`114d246`](https://github.com/marco-lepore/yage/commit/114d246820a88e68841a4f9cec2167c188269970)]:
  - @yagejs/core@0.5.0

## 0.4.0

### Minor Changes

- [#44](https://github.com/marco-lepore/yage/pull/44) [`e7d6645`](https://github.com/marco-lepore/yage/commit/e7d6645f9acff27269fa6f6e52032482651b146d) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Effects preset package + handle-based save/load for effects and masks.
  - New `@yagejs/effects` package: ten hero presets — `hitFlash`, `bloom`, `outline`, `dropShadow`, `pixelate`, `glow`, `crt`, `chromaticAberration`, `vignette`, `colorGrade`. Each preset registers under a stable `yage:<name>` string via `defineEffect` so it survives save/load.
  - Renderer: new `defineEffect` / `defineMask` registries; `EffectStack.serialize` / `restoreFrom`; `MaskHandle.serialize`; `restoreMask` helper. The 4 visual components now persist their effects + mask through `serialize` / `afterRestore`. A `RendererSnapshotContributor` is auto-registered with `SaveService` (when present) to cover layer / scene / screen-scope effects + masks.
  - Save: new `SnapshotContributor` extension hook (`registerSnapshotExtra` / `unregisterSnapshotExtra`) so plugins can extend `GameSnapshot.extras`. Snapshot version bumped 3 → 4 — older saves no longer load.

  `rawFilter`, `spriteMask`, and `graphicsMask` skip serialization with a one-shot warning since they have no string identity to record. In-flight `fadeIn` / `fadeOut` tweens are not preserved across save/load.

- [#45](https://github.com/marco-lepore/yage/pull/45) [`0711684`](https://github.com/marco-lepore/yage/commit/0711684b642da76cd29bf250eccc646d89360805) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Inspector deterministic test mode and per-package serialization plumbing for `Inspector.snapshot()`.
  - `CameraComponent`, `CameraFollow`, `CameraShake`, `CameraZoom`, `CameraBoundsComponent`, and `ScreenFollow` are now `@serializable`, with explicit `serialize()` / `static fromSnapshot(data)` pairs. Inspector world snapshots and save-system slots now capture full camera state (position, zoom, rotation, follow target by entity id, shake/zoom processes, bounds rect, parallax bindings).
  - New public types: `CameraComponentData`, `CameraFollowData`, `CameraShakeData`, `CameraZoomData`, `CameraBoundsComponentData`, `ScreenFollowData` (exported from the package barrel).

- [#39](https://github.com/marco-lepore/yage/pull/39) [`08efa94`](https://github.com/marco-lepore/yage/commit/08efa94a8be02ba56c1df9d3bed643abcc1d7159) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Add `TextComponent` and gradient fill helpers so user code no longer needs to import `Text` or `FillGradient` from `pixi.js`.
  - `TextComponent` — layer-aware, Transform-synced, serializable text, analogous to `SpriteComponent` / `GraphicsComponent`. Constructor takes `{ text, style?, anchor?, layer?, visible?, tint?, alpha? }`; `style` forwards to PixiJS `TextStyle` (CSS-like font properties). Use for world-space labels, floating damage numbers, and HUD text. Style options are cached on the component so `serialize()` emits a JSON-safe POJO rather than the live pixi `TextStyle` instance.
  - `linearGradient(...)` / `radialGradient(...)` — factory functions returning a `GradientFill` (pixi `FillGradient` under the hood) usable anywhere `g.fill(...)` accepts a fill style. Stops use yage-style numeric `color` + optional `alpha` per stop (no CSS color strings). Linear gradients support an `axis: "horizontal" | "vertical"` shorthand or explicit `start`/`end` points; radial gradients take `center`, `innerRadius`, `outerRadius`. Both default to `space: "local"` so a single instance scales across any shape it fills; pass `"global"` for absolute pixel coords.
  - New public type aliases: `DisplayText`, `GradientFill`. `public-types.ts` now uses top-level `import type` per AGENTS.md.
  - `examples/src/responsive-ui.ts` is rewritten — zero `pixi.js` imports remain. HUD cards now use `UIPanel` + `UIText` (`@yagejs/ui`) with `positioning: "transform"`, demonstrating the idiomatic split: laid-out text widgets are UI's job (flexbox padding, gap, background, child rows for free), while `TextComponent` and `GraphicsComponent` are the right primitives for free-positioned single-string text and procedural shapes respectively. The fog overlay uses the new `linearGradient` helper.

### Patch Changes

- Updated dependencies [[`0711684`](https://github.com/marco-lepore/yage/commit/0711684b642da76cd29bf250eccc646d89360805)]:
  - @yagejs/core@0.4.0

## 0.3.0

### Minor Changes

- [#32](https://github.com/marco-lepore/yage/pull/32) [`c5e2656`](https://github.com/marco-lepore/yage/commit/c5e2656bd3dab4020a303e34dd77ccbd60ef4ca4) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Add `expand` fit mode plus canvas/visible geometry API.

  The existing `cover` uses CSS-cover semantics — it scales by `max` and crops the declared virtual rect on the long axis. For most games that's wrong: aspect ratio changes what the player can see. `expand` is the game-friendly alternative, matching Godot's `stretch/aspect=expand`, Unity's `Screen Match Mode=Expand`, and Construct 3's "Scale inner": virtual is always fully visible (same scale/offset as `letterbox`), but the leftover canvas space is the game's to draw into — fog, parallax, decorative backdrop, bar-anchored HUD — rather than painted with the background color.
  - `FitMode` adds `"expand"`. Geometry is identical to `letterbox`; the difference is rendering convention.
  - New `virtualCanvasRect: CanvasRect` — where the declared virtual rect sits on the canvas, in CSS pixels. Useful for DOM overlays positioned over the play area, cropping screenshots to gameplay, and mapping CSS-coord hit regions. `CanvasRect` is a new alias of `VirtualRect` so signatures signal which coordinate space a rect is in.
  - New `visibleCanvasRect: VirtualRect` — full canvas extent in virtual-space pixels, **not clamped** to the declared virtual rect. Under `letterbox`/`expand` on an off-aspect host it extends past virtual on the bar axis. Under `cover` it equals `visibleVirtualRect`; under `stretch` it equals the virtual rect. Iterate against it for backdrops that must fill the entire visible canvas, or anchor HUDs to the canvas corners instead of the play-area corners.
  - New `extendedVirtualRects: readonly VirtualRect[]` — the complement of `virtualRect` inside `visibleCanvasRect`: 0–2 strips of visible canvas that sit outside the virtual rect, in virtual-space pixels. Populated under `letterbox` and `expand` when aspect mismatches; empty under `cover` and `stretch`. Drives fog-over-bars under `expand` and also describes where the `backgroundColor` bars live under `letterbox` (useful for future bar customization).
  - New `virtualToCanvas(x, y): Vec2` forward transform, symmetric with the existing `canvasToVirtual`.
  - The `responsive-ui` example is rewritten against `expand`: grid extends across the full visible canvas, fog overlays the bars via `extendedVirtualRects`, and HUD corners anchor to `visibleCanvasRect` so cards land in the bars under off-aspect viewports. The fog/mask hack around `croppedVirtualRects` is gone.

  Non-breaking: `letterbox` / `cover` / `stretch` keep their existing semantics and geometry. Existing code that reads `visibleVirtualRect` or `croppedVirtualRects` keeps working unchanged.

- [#32](https://github.com/marco-lepore/yage/pull/32) [`c5e2656`](https://github.com/marco-lepore/yage/commit/c5e2656bd3dab4020a303e34dd77ccbd60ef4ca4) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Responsive canvas fit by default — the renderer now tracks its host element and re-maps the virtual rectangle on every resize.
  - `RendererConfig.fit` is an optional override taking `{ mode: "letterbox" | "cover" | "stretch"; target?: HTMLElement }`. When omitted, the renderer defaults to `{ mode: "letterbox" }` against the configured `container` (or `canvas.parentElement`). If neither resolves, the controller applies a one-shot transform against the initial `width × height` and installs no observer — opt in to full-page fit via `fit: { target: document.body }`. There is no "no-fit" code path anymore; fixed-size canvases are achieved by giving the container fixed CSS dimensions.
  - `letterbox` preserves aspect inside the host with bars in `backgroundColor`. `cover` preserves aspect and fills (overflowing on one axis). `stretch` applies non-uniform scale.
  - Runtime control on `RendererPlugin`: `setFit(options)` swaps modes/targets, the `fit` getter returns the current options, `canvasSize` returns the current CSS size.
  - New `canvasToVirtual(x, y)` inverts the current stage transform — CSS pixels relative to the canvas top-left → virtual-space pixels. Name chosen to avoid clashing with the engine's existing "screen space" terminology (which means virtual viewport space, not DOM pixels).
  - New `visibleVirtualRect` getter returns the on-screen sub-rect of virtual space (clamped to virtual bounds). Under `letterbox` / `stretch` it equals the full virtual rect; under `cover` it narrows on the long axis so HUDs can anchor to what players actually see while gameplay keeps using the full declared play area. `VirtualRect` is exported.
  - New `croppedVirtualRects` getter returns the complement: 0–2 strips of virtual space that are currently off-screen. Empty under `letterbox` / `stretch`; under `cover` returns the top+bottom or left+right crop strips. Lets effects reason about what's beyond the visible edge — fog-of-war overlays at the crop boundary, off-screen-activity indicators, auto-panning cameras.
  - Implementation uses `app.renderer.resize(hostW, hostH)` so hi-DPI stays correct via `resolution` + `autoDensity`, paired with a recomputed `stage.scale` / `stage.position` per mode.
  - Teardown is wired into `onDestroy`: the `ResizeObserver` is disconnected before `app.destroy()`. Headless environments (no DOM target, no `document`) fall back to a one-shot transform against the initial `width × height` and install no observer.

### Patch Changes

- [#36](https://github.com/marco-lepore/yage/pull/36) [`b3ed554`](https://github.com/marco-lepore/yage/commit/b3ed554e7cc60c1583a5379311fbf9e47ec373cb) Thanks [@marco-lepore](https://github.com/marco-lepore)! - `RendererPlugin` now also registers itself under the new cross-package
  `RendererAdapterKey` (from `@yagejs/core`). This wires up `@yagejs/input`
  automatically — pointer events target the canvas and coordinates route
  through `canvasToVirtual` without any `rendererKey` config on `InputPlugin`.
  No behavior change for existing code that read `RendererKey` directly.
- Updated dependencies [[`69f8449`](https://github.com/marco-lepore/yage/commit/69f844942d1596228a6ed50a37ec8e6f1d821353), [`60d2067`](https://github.com/marco-lepore/yage/commit/60d20671e31230f5fcef127203efb127bdfedf92), [`b3ed554`](https://github.com/marco-lepore/yage/commit/b3ed554e7cc60c1583a5379311fbf9e47ec373cb)]:
  - @yagejs/core@0.3.0

## 0.2.0

### Minor Changes

- [#30](https://github.com/marco-lepore/yage/pull/30) [`233aed2`](https://github.com/marco-lepore/yage/commit/233aed24dcd68e020a20a030d13668224ce22c4b) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Two additions for world-space UI and layer decoupling.

  **`ScreenFollow` component.** Each frame projects a world source through a camera and writes the resulting screen coord to this entity's `Transform.worldPosition`. The canonical billboard primitive: pair with `UIPanel` / `UIRoot` on a screen-space layer using `positioning: "transform"` to produce entity-anchored UI (nameplates, health bars, damage numbers) that tracks a target while staying axis-aligned and constant-size under any camera zoom or rotation. `target` accepts an `Entity`, a static `Vec2Like`, or a function returning a `Vec2Like` — for midpoints, animated paths, or arbitrary world sources. `offset` is in screen pixels, applied _after_ projection (`cam.worldToScreen(target) + offset`), so the visual gap between UI and target stays fixed under any camera zoom or rotation.

  **`CameraBinding` gains two new per-axis ratios** alongside the existing `translateRatio`: `rotateRatio` and `scaleRatio`. All three default to `1` (full camera effect), so existing parallax bindings are unchanged.
  - `rotateRatio: 0` — the bound layer stays upright regardless of camera rotation.
  - `scaleRatio: 0` — the bound layer stays at unit scale regardless of camera zoom.
  - Values in between blend linearly.

  These are **layer-level decoupling primitives** — useful for parallax, minimaps, and camera-agnostic world overlays. They are NOT the right answer for entity-anchored UI (use `ScreenFollow` + `positioning: "transform"` for that). The math in `DisplaySystem.applyCameraTransforms` reduces to the previous implementation exactly when all three ratios are `1`, so nothing changes for cameras that don't opt in.

- [#21](https://github.com/marco-lepore/yage/pull/21) [`32b35dc`](https://github.com/marco-lepore/yage/commit/32b35dcc89b5e28fdb852a08127f0a6f06ded819) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Rework the camera system into an entity + layer-binding model, and give every scene its own container.
  - The `Camera` class and its service key are removed. Cameras are now entities: `this.spawn(CameraEntity, { position, zoom, rotation, bindings, follow, ... })`. The entity composes `CameraComponent` + `CameraFollow` + `CameraShake` + `CameraZoom` + `CameraBoundsComponent`, all individually addressable via `entity.get(...)`.
  - `CameraEntity` exposes a flat proxy API (`cam.position`, `cam.zoom`, `cam.follow()`, `cam.shake()`, `cam.zoomTo()`, `cam.bounds`) so day-to-day usage doesn't need to reach into components.
  - Cameras bind to named layers. A `CameraEntity` without `bindings` auto-binds every declared `LayerDef` on the scene; explicit `bindings` take an array of `{ layer, translateRatio? }` for parallax. `translateRatio` scales only the translation vector — zoom and rotation still apply at full strength.
  - `DisplaySystem` now iterates every live scene's render tree, resets each layer to identity every frame, and applies enabled cameras sorted by `priority` (highest wins on overlap). Disabling or destroying the last camera on a scene leaves its layers on identity instead of frozen mid-transform.
  - `CameraComponent.screenToWorld` / `worldToScreen` now factor `cam.rotation` into the conversion, matching the rotation actually applied to the layer container.
  - `CameraComponent.viewportWidth` / `viewportHeight` are live getters reading from `RendererKey.virtualSize`, not values snapshotted in `onAdd()`, so world↔screen conversions stay correct after a renderer resize.
  - `CameraBoundsComponent` centers the camera on the bounds rectangle when the viewport is larger than the bounds, instead of clamping to an inverted range.
  - New `CameraShake.stop()` cancels an active shake immediately; decayed intensity is clamped at zero so `decay > 1` no longer inverts the final frames.
  - Each scene now owns a single `Container` (`SceneRenderTree.root`) under the stage. `SceneRenderTreeProvider` adds `getTree(scene)` and `allTrees()`, and `bringSceneToFront(scene)` reorders one root instead of every layer.
  - `LayerDef.eventMode` is removed. `LayerDef.space: "world" | "screen"` (default `"world"`) controls whether cameras auto-bind the layer — world-space layers scroll/zoom with the camera, screen-space layers stay fixed to the viewport. Plugins provision screen-space layers via `tree.ensureLayer(def, { space: "screen" })`. `EnsureLayerOptions` and the `LayerSpace` union are new public types.
  - `CameraKey`, `StageKey`, and `WorldRootKey` are removed. Plugins that need the scene's root container call `provider.getTree(scene).root`.

- [#20](https://github.com/marco-lepore/yage/pull/20) [`6143e03`](https://github.com/marco-lepore/yage/commit/6143e0346820dd74d78b1d345ac4ebc5e4294769) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Add scene-scoped DI and generic scene hooks.
  - `SceneRenderTreeKey` is now scene-scoped. `SceneRenderTree`, `SceneRenderTreeProvider`, and `LayerDef` are new public exports.

- [#22](https://github.com/marco-lepore/yage/pull/22) [`083b05b`](https://github.com/marco-lepore/yage/commit/083b05bd9c9557ef32b9b82939e792983c4a5f9b) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Add scene transition system with push/pop/replace support, and rework the scene-manager cancellation story.
  - `fade({ duration?, color? })` — fade to solid color and back. Incoming scene hidden until mid-point; outgoing scene hidden at mid-point on pop.
  - `flash({ duration?, color? })` — flash overlay with linear decay. Opaque at begin masks the scene swap.
  - `crossFade({ duration? })` — cross-dissolve between scenes (both visible throughout). `end()` now leaves the outgoing container's alpha at 0 on pop/replace to avoid a one-frame flash between `end()` and the stack mutation.
  - `getSceneContainer(ctx, scene)` — helper for custom transitions, resolves a scene's PIXI root container. All transition exports are also re-exported through `@yagejs/renderer`'s top-level barrel.

### Patch Changes

- [#29](https://github.com/marco-lepore/yage/pull/29) [`7c0ced1`](https://github.com/marco-lepore/yage/commit/7c0ced138305b55473b98bf3302ff6a21e8860df) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Migrate `DisplaySystem`'s defensive `entity.scene` null check to the new `entity.tryScene` introduced in `@yagejs/core`. No behavior change.

- Updated dependencies [[`7c0ced1`](https://github.com/marco-lepore/yage/commit/7c0ced138305b55473b98bf3302ff6a21e8860df), [`fc717ba`](https://github.com/marco-lepore/yage/commit/fc717bac2bc530a2c396da604d614f762d272232), [`6c3f4ad`](https://github.com/marco-lepore/yage/commit/6c3f4adfecf1d56710fa9a1e7da5826c2fee714c), [`6c3f4ad`](https://github.com/marco-lepore/yage/commit/6c3f4adfecf1d56710fa9a1e7da5826c2fee714c)]:
  - @yagejs/core@0.2.0
