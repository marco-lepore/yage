# @yagejs/core

## 0.13.0

### Minor Changes

- [#493](https://github.com/marco-lepore/yage/pull/493) [`04603a7`](https://github.com/marco-lepore/yage/commit/04603a7a620a14876336c6054471f6dbd2d8a117) Thanks [@marco-lepore](https://github.com/marco-lepore)! - `inspector.getEntities({ allScenes: true })` lists the entities of every scene on the stack, bottom to top, so the gameplay scene under a pause menu or dialog scene is visible too. Without the option it still lists only the active (top) scene. Every `EntitySnapshot`, from `getEntities()` and `getEntity()`, now carries `sceneId`: the Inspector scene id that `getSceneStack()[].id` and `snapshot().scenes[].id` use. New exported type: `InspectorEntitiesOptions`.

- [#519](https://github.com/marco-lepore/yage/pull/519) [`462d172`](https://github.com/marco-lepore/yage/commit/462d172b1b52b0ca9d50cd07607dd020be3f3079) Thanks [@marco-lepore](https://github.com/marco-lepore)! - `Component.listenAction(action, handler)` subscribes a component to an `@yagejs/input` action. Unlike `input.onAction`, the handler is skipped while the component's scene is paused (a `pauseBelow` scene above it, the host inactive with `autoPause`, or `scene.paused`), so the press that closes a pause menu no longer reaches the gameplay below. A press made while paused is dropped, not delivered on resume. The listener is removed when the component is removed or its entity is destroyed, and a throwing handler is reported through the error boundary like any action listener. It throws when the entity is not in a scene or `InputPlugin` is not installed.

- [#486](https://github.com/marco-lepore/yage/pull/486) [`8b3b135`](https://github.com/marco-lepore/yage/commit/8b3b1358e8592d82447927fecf9b842520f90007) Thanks [@marco-lepore](https://github.com/marco-lepore)! - `TimeEffectHandle` reports its request's `duration` and `remaining` real-time seconds. `duration` is the value passed to `for` or `freezeFor` (`null` for an until-released request); `remaining` ages with the request and reads `0` once the handle is inactive. A countdown ring or buff timer reads them from the handle instead of keeping its own clock.

- [#506](https://github.com/marco-lepore/yage/pull/506) [`3efa6db`](https://github.com/marco-lepore/yage/commit/3efa6db3b9ed7deb90d777f91be89a39df2e0303) Thanks [@marco-lepore](https://github.com/marco-lepore)! - The `Entity "X" already has component Y.` error from `entity.add()` now says what to do instead. It names a child entity (`entity.spawnChild(name)`) for the second component. It notes that a subclass beside the base works only for a component that runs its own update, because a system that looks a component up by its class finds the base instance. The message starts with the same sentence as before, and an entity still holds one component per exact class.
  - `@yagejs/core`: new optional `static duplicateHint?: string` on `Component`. The error appends the class's hint; subclasses inherit it.
  - `@yagejs/renderer`: `VisualComponent` sets a hint pointing to one `ContainerComponent` for several parts on one layer and a child entity for a visual on another layer.
  - `@yagejs/particles`: `ParticleEmitterComponent` sets a hint pointing to one child entity per emitter.

- [#500](https://github.com/marco-lepore/yage/pull/500) [`73d6c1c`](https://github.com/marco-lepore/yage/commit/73d6c1c0104a8feec4dc4609ba444e8e3dd0863a) Thanks [@marco-lepore](https://github.com/marco-lepore)! - `onAdd`, `onEnable` and `onDisable` are now typed `never` on `Entity`, like `update` and `fixedUpdate`. They are component hooks that nothing calls on an entity, so an `Entity` subclass that declared one compiled and the method never ran. Such a subclass now fails to compile: move the work into `setup()` or into a component the entity holds. An entity's own hooks (`setup`, `onAcquire`, `onRelease`, `onDestroy`) are unaffected.

- [#490](https://github.com/marco-lepore/yage/pull/490) [`54dda37`](https://github.com/marco-lepore/yage/commit/54dda3729915eceed989fa031a19a55190aa5afb) Thanks [@marco-lepore](https://github.com/marco-lepore)! - `Entity` gains an optional `onDestroy()` hook. Before, an `Entity` subclass could declare `onDestroy()` and it compiled, but nothing called it, so its cleanup never ran. It now runs once when the entity is torn down: at the end-of-frame flush after `destroy()`, when its scene exits, or when a `spawnBatch` that built it rolls back (an entity the batch only reserved, without running its `setup()`, is skipped). It runs first in the teardown, before the entity leaves its parent and before its components' `onDestroy`, so `this.parent`, the world transform, `this.scene` and the components are still reachable. A pooled member's release still runs only `onRelease`; `onDestroy` runs when the pool destroys its members. A throw is recorded on the `ErrorBoundary` as `Entity onDestroy hook` and rethrown.

  Scene exit now tears entities down child-first, as the end-of-frame flush and a batch rollback already did. Before, it went in spawn order, so a parent spawned before its child was torn down first and the child's teardown saw a parent with no components. Component `onDestroy` and `entity:destroyed` now arrive for a child before its parent at scene exit, and a parent's `onDestroy` (entity or component) can no longer reach its children's components there. A destroyed child replaced under its name before the flush is already detached, so its `onDestroy` sees `parent === null` and a world transform equal to its local one.

- [#419](https://github.com/marco-lepore/yage/pull/419) [`590c7d2`](https://github.com/marco-lepore/yage/commit/590c7d2f0a024c27dc3c37e2272c90a59c8e1b0f) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Name the application that runs the game through a `Host` service on every engine.
  - `engine.host` and `HostKey` resolve a `Host`. Its `info` reports `runtime`, `os`, `appVersion`, `appBuild` and `runtimeVersion`; a page with no host adapter reports `runtime: "browser"` and `os: "unknown"`, since a page reads the system name only from the user agent.
  - `Host.attach(provider)` is where a host adapter supplies that state. `HostProvider.info` is a `HostInfoInput`: `runtime` and `os` are required, and an adapter leaves out a version it has no authoritative value for. `attach` validates every field it is given, freezes a copy with all five fields present, and returns the function that detaches it. One engine takes one provider.
  - A host adapter is a `Plugin` named `host`; the service id `host` belongs to the engine.
  - `HostSupport` is the shared word for whether a host has an operation at all.
  - `TestHostPlugin` attaches host state to a test engine.
  - `Breaking:` the context `createMockScene` and `createMockEntity` return carries a `Logger`, an `AssetManager` and a `Host` beside the query cache, event bus and error boundary, so a component that resolves one of them works in a unit test with no extra setup. A test that registers `LoggerKey`, `AssetManagerKey` or `HostKey` on that context throws `Service "logger" is already registered.` (or the `"assetManager"` or `"host"` id). Remove the `register` call and resolve the service from the context, for example `vi.spyOn(context.resolve(LoggerKey), "warn")`.

- [#419](https://github.com/marco-lepore/yage/pull/419) [`590c7d2`](https://github.com/marco-lepore/yage/commit/590c7d2f0a024c27dc3c37e2272c90a59c8e1b0f) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Follow one host state for application activity, visibility and focus.
  - `Host` reports `lifecycle` — `activity`, `visibility` and `focus`, each of which may be `"unknown"` — and derives `active` from them. `activeWhenUnfocused` (default `false`) decides whether an unfocused window counts as active. A page with no host adapter reports its own visibility and the focus of its window.
  - `host:active` and `host:lifecycle` carry the state to game code. Scene `onPause` and `onResume` run before both. A change made while one is being dispatched is delivered after it, so every handler receives the changes in order.
  - A host adapter feeds the same state through two optional members of `HostProvider`: `lifecycle`, read once at attach, and `watchLifecycle(report)`, which the adapter calls on every later change. Values arriving from a host are validated where they enter `Host`.
  - `Breaking:` `SceneManager.autoPauseOnBlur` is `SceneManager.autoPause`, and it holds the stack paused while `Host.active` is `false`, which includes an unfocused window.
  - The host pause belongs to `SceneManager`, so `Scene.paused` holds only what the game wrote: a manual pause made while the game is in the background is still in force after the return, and a scene pushed while the host is inactive enters paused.
  - A host pause fires one `onPause` on each scene it pauses, and one `onResume` when the host is active again. Switching `autoPause` on inside `onEnter` while the host is inactive fires the same single `onPause`.
  - `Inspector.getHost()` reports the host's identity, its three fields, `active` and `activeWhenUnfocused`. `snapshot()` leaves the host out.
  - `TestHostPlugin` takes a lifecycle argument and reports changes through `setLifecycle`.
  - The loop's own animation-frame driver reports at most 100 ms a frame, the bound a PixiJS ticker applies by default.

- [#517](https://github.com/marco-lepore/yage/pull/517) [`733bcda`](https://github.com/marco-lepore/yage/commit/733bcdabafcd32c2fd56cb48de884475df201282) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Pointer world positions use the scene's camera with no setup. `getPointerPosition()`, `tryGetPointerPosition()` and `PointerPressInfo.worldPos` go through the primary camera of the topmost scene on the stack that has an enabled camera, paused or not, so a HUD overlay or a pause menu without a camera of its own reads through the level's camera under it.
  - **Behaviour change:** a game that spawns a `CameraEntity` but never called `input.setCamera` now reads world coordinates from these APIs instead of screen coordinates. A scene that called `setCamera(cam)` in `onEnter` and `clearCamera()` in `onExit` gets the same camera without those calls while it is the topmost scene with a camera, including while a pause menu covers it.
  - `input.setCamera(camera)` is now an override for a projection of your own, kept until `input.clearCamera()`, which returns to the default camera.
  - `@yagejs/renderer`: one rule picks a scene's primary camera: the effectively enabled camera with the highest `priority`, and among equal priorities the one whose entity was created last. `primaryCamera(cameras)` and `compareCameras(a, b)` are exported, and `RendererPlugin.pointerCamera()` returns the pointer camera.
  - **Behaviour change (renderer, lighting):** cameras on shared layers are applied in that order, and lighting renders with that camera. Among equal priorities the newest camera entity now wins, where it used to depend on query order, which changed when an entity was deactivated and reactivated.
  - `@yagejs/core`: `RendererAdapter` gains an optional `pointerCamera()` and exports `RendererPointerCamera`; input's `CameraLike` is now an alias of it.

- [#557](https://github.com/marco-lepore/yage/pull/557) [`c6b3fe2`](https://github.com/marco-lepore/yage/commit/c6b3fe22637c5ecaa659818977f54bc6d29f3d74) Thanks [@marco-lepore](https://github.com/marco-lepore)! - A child entity no longer needs a name, and `entity.children` is a set.
  - Unnamed forms: `entity.spawnChild(Class, params?, options?)`, `entity.spawnChild(options?)`, `entity.addChild(child)` and `batch.addChild(parent, child)`. A string first argument is the child's name; anything else is an unnamed spawn. The deprecated blueprint overloads have no unnamed form, and `spawnChild(blueprint)` without a name throws. A child spawned with no class takes its entity name from the child name, so an unnamed one is named "Entity". An unnamed child is a full child: it follows the parent's transform and activeness, is destroyed with it, joins a sort group and a spawn batch like a named one. `getChild` and `tryGetChild` do not find it; keep the returned reference. Use this for children spawned repeatedly (rows, markers, sparks) instead of inventing a name per child.
  - `entity.removeChild(child)` detaches a child by reference and throws when the entity is not a child of this one. `removeChild(name)` is unchanged.
  - `entity.childName` reads the name an entity holds under its parent, or `undefined` for an unnamed child and for an entity with no parent. The Inspector's `WorldEntitySnapshot` reports it as `childName`, absent when there is none. `childName` is now a taken member name on `Entity`: a subclass that declares its own `childName` field or accessor conflicts with it and has to rename it.
  - **Breaking:** `entity.children` is a `ReadonlySet<Entity>` of every child, named and unnamed. It was a `ReadonlyMap<string, Entity>`. Migrate `children.get(name)` to `tryGetChild(name)` (or `getChild(name)`, which throws), `children.has(name)` to `tryGetChild(name) !== undefined`, `for (const [name, child] of children)` to `for (const child of children)` reading `child.childName`, and `children.keys()` to `[...children].map((child) => child.childName)`. `children.values()` and `children.size` still work.
  - A named child keeps its rule: a name holds one live child, and a destroyed holder is still replaced in the same tick. The error for a name a live child holds now names the ways out: `Entity "Fighter" already has a live child named "cracker". A name holds one child. For children spawned repeatedly, omit the name (spawnChild(Class, params)) and keep the returned reference; to reuse the name, destroy() or removeChild() the current holder first.`
  - The dev warning for an options-shaped object routed past a `setup()` parameter prints the `spawnChild` form that was called, named or unnamed.

- [#610](https://github.com/marco-lepore/yage/pull/610) [`351cb63`](https://github.com/marco-lepore/yage/commit/351cb63eb280860fc903237c33d9b1d37d4b9751) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Save and resume a random stream with `snapshot()` and `restoreRandomStream()`. Use `fork(name)` to give independent features repeatable rolls. `createRandomService` rejects non-finite seeds and keeps the cursor within 32 bits for long runs.

- [#482](https://github.com/marco-lepore/yage/pull/482) [`dd25e67`](https://github.com/marco-lepore/yage/commit/dd25e671e45e45efa25dd0d3d1d14724fb5474cf) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Draw text in a font face that loads after the text was first drawn, and load CSS-declared faces before the first frame.
  - Canvas text no longer stays in the fallback face for good when its face finishes loading later. Every canvas text whose `fontFamily` names the loaded face is measured and drawn again at its new size: `TextComponent`, `UIText`, a `UICheckbox` label, and the texts in render-target sources (those targets redraw). Text first measured in the fallback is no longer cut off at the fallback's size.
  - `SplitTextComponent` and `UISplitText` split again when their face loads, which replaces their segments. A truncated `UIText` is cut again from its full string. UI on a dormant entity and floats in a paused scene are updated too, once per font load.
  - New `fonts:loaded` engine event (`{ families: readonly string[] }`, unquoted and lower case), emitted after the redraw, and `fontFamilyNames(fontFamily)` to compare a style's families with it. Code that sizes things from its own measurement (`measureWrappedText`) measures again on it; `measureWrappedText` no longer returns a measurement cached before the face loaded.
  - New `RendererConfig.fonts: { family, weight?, style? }[]`: the renderer loads each face (for example one an `@fontsource` stylesheet declares) and `engine.start()` waits for them for at most 3 seconds. A face that fails to load, that no `@font-face` rule declares, or that is still loading after 3 seconds logs a dev warning and the engine starts anyway. `weight` is a number from 1 to 1000 or a `TextStyle` `fontWeight`, `style` a `TextStyle` `fontStyle`; any other value, or an empty family, throws when the plugin is constructed, naming `fonts[i]` and the field. Ignored where the page has no `document.fonts`.
  - Breaking: `FloatingHandle.setLayout(fn)` and `invalidateLayout()` are removed. Delete the calls. The overlay lays a float out again whenever its content changes, including a text whose font loaded while a tooltip was open.

- [#632](https://github.com/marco-lepore/yage/pull/632) [`0d13328`](https://github.com/marco-lepore/yage/commit/0d13328ede51c248a2826c703e1363c9e3c0c98b) Thanks [@marco-lepore](https://github.com/marco-lepore)! - `EngineContext.resolve` and `tryResolve` report a scene-scoped key instead of missing it.
  - Breaking: `tryResolve` throws for a key declared with `scope: "scene"` that is not registered on the engine context. It used to return `undefined`, so `scene.context.tryResolve(LightingWorldKey)?.setAmbient(0.14)` did nothing, although the scene had the service. Use `scene.use(key)` or `Component.use(key)`, or `scene.tryResolveScoped(key)` when the service may be absent.
  - `resolve` already threw for such a key. Its error now names those lookups in place of the key's `missingHint`.
  - `Component.use` of a scene-scoped key that resolves nowhere throws the same error as `Scene.use`, which names the scene.

- [#595](https://github.com/marco-lepore/yage/pull/595) [`d20459f`](https://github.com/marco-lepore/yage/commit/d20459f155720c165d1a58fbea95245d3ae34a56) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Use `Scene.registerScoped` and `Scene.tryResolveScoped` throughout the engine. Plugins that called the internal `_registerScoped` or `_resolveScoped` aliases must use those methods instead. Scoped lookup still returns `undefined` when the service is absent.

- [#615](https://github.com/marco-lepore/yage/pull/615) [`6b50108`](https://github.com/marco-lepore/yage/commit/6b50108c3fac00459f14d60c4f4079708fb905e3) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Use `solveTwoBone` to position an elbow or knee and clamp a hand or foot to the limb's reach.

- [#509](https://github.com/marco-lepore/yage/pull/509) [`b4b7da5`](https://github.com/marco-lepore/yage/commit/b4b7da5aacb69e700f56efd7383fc6a2ed9caf41) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Make a modal focus scope that swallows presses on other controls visible.
  - In development, the first press a modal focus scope's pointer blocker takes over a control outside the scope that listens for a press (a release or a tap) logs a warning naming the point. If that control should stay usable, set `modal: false`; a scope meant to block it, such as a dialog over a menu, can ignore it. The check hit-tests the press again without the blocker. A production build adds no listener.
  - `markPointerConsumeContainer(container, policy, { owner })` takes an `owner`: the display object a surface claims the pointer for. `unmarkPointerConsumeContainer` clears it with the policy. A modal focus scope's blocker names its scope's host.
  - `inspector.pointer` hits carry `blocker`: `{ owner }` when the point landed on such a surface (`owner` is that element's UI node, or `null` when it is not one), and `null` otherwise.

- [#619](https://github.com/marco-lepore/yage/pull/619) [`66f812e`](https://github.com/marco-lepore/yage/commit/66f812e4ec6b3a25a6ec08b4d6ac027d94d9c98b) Thanks [@marco-lepore](https://github.com/marco-lepore)! - `screen:resize` reports the CSS canvas size and the visible rectangle in virtual pixels after the fit changes either. Components can keep a paused scene's overlays aligned when the window resizes or the game enters fullscreen.

### Patch Changes

- [#566](https://github.com/marco-lepore/yage/pull/566) [`3f8cfec`](https://github.com/marco-lepore/yage/commit/3f8cfeceb883f41fc3a19afc4865d2af16d23229) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Compound stores now validate and decode every supplied field before updating any leaf. Subscribers see the final state on success. A rejected restore leaves the previous state intact and no longer triggers autosave.

- [#599](https://github.com/marco-lepore/yage/pull/599) [`a87e2c9`](https://github.com/marco-lepore/yage/commit/a87e2c9fff481bccb473eb49efdc291d222e6e97) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Report a throwing blueprint builder against its entity and scene through the error boundary. Blueprint overloads of `spawn` and `spawnChild` now carry the same deprecation notice as `defineBlueprint`. Existing blueprints still run.

- [#499](https://github.com/marco-lepore/yage/pull/499) [`8d6aaf4`](https://github.com/marco-lepore/yage/commit/8d6aaf48d1729efb4a196aaa65063f9686c128f0) Thanks [@marco-lepore](https://github.com/marco-lepore)! - A component's `onDestroy()` now runs through the scene's `ErrorBoundary`, like `onAdd`, `onEnable`, `onDisable` and `update`. Before, it was called bare on `entity.remove()`, at the end-of-frame flush, at scene exit, on pool disposal and on a spawn batch rollback, so a throw from it was not recorded against the component. It is now recorded in `getCallbackErrors()` / `Inspector.getErrors().callbackErrors` as `Component <Class>` with the entity name, logged, and rethrown. A throwing `onDestroy()` still ends that teardown.

- [#567](https://github.com/marco-lepore/yage/pull/567) [`f1fd135`](https://github.com/marco-lepore/yage/commit/f1fd135688ad66a23b7ed49caebc8574c8fc877f) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Keep assets in use by a pending `loadAll` available when an earlier owner releases them. A failed batch takes no references and honors deferred releases.

  `assets.clear()` invalidates pending batches and scene prefetches. A pending load rejects and a later push of a prefetched scene loads its manifest again.

- [#594](https://github.com/marco-lepore/yage/pull/594) [`a3f9820`](https://github.com/marco-lepore/yage/commit/a3f98209aa06572323ff7f4f6b3e94b418d2dc0a) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Keep queries and descendants in sync when enable or disable hooks change an entity's active state. Refresh cached world transforms when a parent gains or loses a transform. Reject sharing a component instance between entities.

- [#571](https://github.com/marco-lepore/yage/pull/571) [`4e9028d`](https://github.com/marco-lepore/yage/commit/4e9028d589e43a157600b157a7605493fd63972b) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Keep a pending push or replacement from entering a scene after shutdown. Release prepared plugin scopes when an asset loader fails, so the same scene can be retried without losing the previous one. Plugins that started `beforeEnter` receive `afterExit` for this cleanup. Entering a scene already on the stack now rejects before setup.

- [#520](https://github.com/marco-lepore/yage/pull/520) [`3ad2ead`](https://github.com/marco-lepore/yage/commit/3ad2eadc2426245c50422328e1ec02472d827dbd) Thanks [@marco-lepore](https://github.com/marco-lepore)! - `Component.listenAction` handlers now run only when the component would update: a press is also skipped while the component is not `effectiveEnabled` (disabled, or its entity inactive or pooled), not only while its scene is paused. A skipped press is dropped, not delivered later.

- [#579](https://github.com/marco-lepore/yage/pull/579) [`3bd9fec`](https://github.com/marco-lepore/yage/commit/3bd9fec2ea419bc21a423c3802451e0ca80d2599) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Cancel both frame and fixed-clock processes and slots on a pooled member's owned descendants when its lease ends. Timers on a child such as a fuse can no longer fire against the next lease. Separately pooled children retain their own handles and timers until their leases end.

- [#592](https://github.com/marco-lepore/yage/pull/592) [`5317ff3`](https://github.com/marco-lepore/yage/commit/5317ff39cc3046753bc8284cac461cb58b25568d) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Settle every reader of a process when its run completes, is cancelled or resets. Keep slot cleanup and update results with their original run across restarts. A throwing completion callback stops before cleanup. Looping processes and slots keep running and carry over any extra time when an update returns `true` on the tick that reaches the duration.

- [#584](https://github.com/marco-lepore/yage/pull/584) [`77859c8`](https://github.com/marco-lepore/yage/commit/77859c8b19ce7bb86d74e318912fa48da7cfa75e) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Destroying one engine leaves the debug API published by a newer engine intact.

- [#475](https://github.com/marco-lepore/yage/pull/475) [`d9f1119`](https://github.com/marco-lepore/yage/commit/d9f1119186459f25786af0e78509f9fb4b21bdc3) Thanks [@marco-lepore](https://github.com/marco-lepore)! - `addChild` and `spawnChild` under the name of a destroyed child replace it. Before, a child that was destroyed but not yet flushed kept its slot until the end-of-frame flush, so a respawn under its name in the same tick threw `already has a child named`. The replaced child is detached from the parent at once, so for the rest of the tick its world transform reads as its local transform; it is still torn down at the flush. A name held by a live child still throws.

- [#419](https://github.com/marco-lepore/yage/pull/419) [`f3f2d71`](https://github.com/marco-lepore/yage/commit/f3f2d7163c1d8f3f67c402771a8ad297f64a0a83) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Run YAGE games in Electron with a host adapter and a locked-down shell.
  - The `screen:fullscreen` event's description in `EngineEvents` names the host's window as a source beside the canvas host element, for a game whose host adapter supplies fullscreen.

- [#608](https://github.com/marco-lepore/yage/pull/608) [`da918bb`](https://github.com/marco-lepore/yage/commit/da918bbb3042779088e082875dfb93ba45380a6a) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Frame and fixed updates now skip scanning entities for processes when no active entity has a `ProcessComponent`. Global and scene processes still run, and entity processes they attach can start on the same pass.

  Queries now include components already attached when an entity joins a scene, including entities spawned before the scene enters.

- [#568](https://github.com/marco-lepore/yage/pull/568) [`1a0500d`](https://github.com/marco-lepore/yage/commit/1a0500d0b9e7d48d0e0d1c494e17d733b08c4bc8) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Reject non-finite counter inputs and save versions before they can become `null` in JSON. Arithmetic overflow from two finite values now stops at the largest finite magnitude and warns once per counter in development.

- [#419](https://github.com/marco-lepore/yage/pull/419) [`5ffc62f`](https://github.com/marco-lepore/yage/commit/5ffc62f0cb8a73c92880a09c2101d52cedfdaf03) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Report what the graphics context can do, and bring YAGE's drawing back after a lost context.
  - `EngineEvents` carries `graphics:context` with `{ lost: boolean }`, emitted by `RendererPlugin` when the graphics context is lost and again when it is restored.

- [#618](https://github.com/marco-lepore/yage/pull/618) [`05bdeb6`](https://github.com/marco-lepore/yage/commit/05bdeb644ef30f539a6bb89086bacdb8f22223da) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Use `adoptStickTouch` to engage a stick under a resting finger. Use `viewport: "visible-canvas"` to lay out controls across the expanded canvas.

- [#603](https://github.com/marco-lepore/yage/pull/603) [`45e268e`](https://github.com/marco-lepore/yage/commit/45e268e7bd934980173f18ea1de02a08f01684de) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Destroying entities now skips repeated query checks for each component after the entity has left its queries. Component removal events still fire.

- [#625](https://github.com/marco-lepore/yage/pull/625) [`400d631`](https://github.com/marco-lepore/yage/commit/400d631250a7139da20b6e8235d83cce01f03355) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Loading a compound store now restores missing leaves to their defaults in the same transaction. Pass `resetMissing: false` to keep current values. Test migrations, damaged payloads, slot changes and failed writes with `@yagejs/save/testing`.

- [#419](https://github.com/marco-lepore/yage/pull/419) [`baf2d43`](https://github.com/marco-lepore/yage/commit/baf2d4317e36f284787de78422ecf20b9bdb3d75) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Fire scene `onPause` and `onResume` once for each change of `isPaused`.
  - A `scene.paused` write from inside a lifecycle hook, `onEnter` included, fires one hook and logs no warning.
  - A `paused` write on a scene that is not on the stack, such as one running its `onExit`, fires neither hook.
  - When an `onPause` throws, the scenes after it on the stack fire no `onPause` for that change, so the end of the pause fires no `onResume` on them either.

- [#397](https://github.com/marco-lepore/yage/pull/397) [`1bdcdc6`](https://github.com/marco-lepore/yage/commit/1bdcdc629ca5d6219baa95c4cc75e217f377fa07) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Add authored keyframe sequences and the editor's Sequence mode.
  - Export `sampleKeyframes(keys, time, easing?)`, which reads a keyframe track at one time without running a `Process` or calling keyframe events. Keyframe tracks sample through the same function.
  - A keyframe track whose `duration` runs past its last keyframe holds that keyframe's value until it completes, the same value it sets on completion.

- [#602](https://github.com/marco-lepore/yage/pull/602) [`1d233ff`](https://github.com/marco-lepore/yage/commit/1d233ff1530c9bab8ae32d4ad5423318835397b0) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Subscribers reading a compound store after the same leaf change now share one serialized snapshot. Each subscription can still be removed independently.

- [#491](https://github.com/marco-lepore/yage/pull/491) [`285deae`](https://github.com/marco-lepore/yage/commit/285deaef0802d99db4344212becb5159cf953330) Thanks [@marco-lepore](https://github.com/marco-lepore)! - `scene.spawn(Class, X)` and `entity.spawnChild(name, Class, X)` now log a dev warning, once per class, when `X` has only `SpawnOptions` fields (`key`, `active`) and the class's `setup()` declares a parameter without a default. Routing is unchanged: `X` is still used as options and `setup()` receives `undefined`. When the setup params type has its own top-level `key`, TypeScript accepts the call as params, so the misrouting was silent before. The warning names the class and the three-argument form to use instead (`spawn(Class, params, options)`, or `spawn(Class, undefined, options)` when no params are meant).

## 0.12.0

### Minor Changes

- [#403](https://github.com/marco-lepore/yage/pull/403) [`1520781`](https://github.com/marco-lepore/yage/commit/15207819383c8f9ea7ea299bf46aba07a0ee1a53) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Control drawing during automated play.

  Add `render: "all" | "last" | "none"` to asynchronous Inspector stepping and whole drives, including input cleanup. Captures flush current rendering without advancing game time.

  If an input-release callback throws during drive cleanup, stop cleanup and reject the drive, leaving the clock frozen and its lease held.

- [#392](https://github.com/marco-lepore/yage/pull/392) [`ce75bb9`](https://github.com/marco-lepore/yage/commit/ce75bb9f245266f5f382232c25b9e77b66c25b0a) Thanks [@marco-lepore](https://github.com/marco-lepore)! - The engine no longer creates an Inspector. `DebugPlugin` or the new `InspectorPlugin` installs one, so a production build that installs neither runs without it.
  - Breaking: `engine.inspector` is removed. `DebugPlugin` installs the Inspector, and the new `InspectorPlugin` installs it without the debug overlay. Reach it with `engine.context.resolve(InspectorKey)`; `debug: true` still publishes it as `window.__yage__.inspector`.
  - `installInspector(context)` is the installer both plugins use. It reuses an Inspector that is already installed and returns a remover that only removes an Inspector it created, so using `DebugPlugin` and `InspectorPlugin` together gives one Inspector.
  - `window.__yage__.inspector` reads the installed Inspector and is `undefined` when there is none. With `debug: true` and no Inspector installed, `start()` warns once in dev builds.
  - `window.__yage__` is published when `start()` begins, but `inspector` appears only when `DebugPlugin` or `InspectorPlugin` installs, which can be after other plugins have awaited their own setup. A test driver that polls it reads `window.__yage__?.inspector?.…` or awaits `window.__yage__.ready` first; `window.__yage__?.inspector.…` can throw during startup.
  - The Inspector's scene event log now attaches and detaches through the installing plugin's scene hooks, which run after the hooks of plugins installed before it. Events those plugins emit from `beforeEnter` are no longer logged, and events they emit from `afterExit` now are.
  - `ServiceKey` takes a `missingHint` option, appended to the error thrown when the key resolves nowhere. Resolving `InspectorKey` with no Inspector installed names `DebugPlugin` and `InspectorPlugin`.
  - `createTestEngine(config?, plugins?)` installs `plugins` before starting. Pass `[new InspectorPlugin()]` for a test that reads the Inspector.
  - Crash reporting without an Inspector: `engine.context.resolve(ErrorBoundaryKey).getCallbackErrors()` returns the list `Inspector.getErrors().callbackErrors` reads.
  - A plugin that registers an Inspector extension or facet contributor should do it in `onStart`, when every plugin has installed.

- [#373](https://github.com/marco-lepore/yage/pull/373) [`3bab027`](https://github.com/marco-lepore/yage/commit/3bab0271c916cd65f7e7dbe17388f7f7cedf20ff) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Reject a per-frame method on a `Scene` or `Entity` subclass at compile time.
  - Breaking: `Scene` and `Entity` declare `update` and `fixedUpdate` as `never`, so a subclass that defines either name fails to compile. The engine's per-frame pass ticks components, so a method with either name on a scene or an entity is dead code.
  - Per-frame logic belongs in a component on the entity, or on an entity the scene spawns. Work that outlives a single entity goes on the queue that `makeSceneScopedQueue()` returns, which pauses and ends with its scene.
  - `Scene` declares `onProgress(ratio)`, `onEnter`, `onExit`, `onPause` and `onResume`, and no other hook; `LoadingScene` adds `onLoadError`.

- [#392](https://github.com/marco-lepore/yage/pull/392) [`847ce80`](https://github.com/marco-lepore/yage/commit/847ce80baad0ed2a18569db9f28f185c61ab7c35) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Move per-scene randomness out of the Inspector into `SceneRandomSource`.
  - `engine.sceneRandom` (also `SceneRandomSourceKey`) creates each scene's `RandomKey` RNG and owns the seed it starts from. `setSeed(seed)` reseeds every scene on the stack and every scene that enters later. Game code that pins a seed as part of play calls it directly. `clearSeed()` undoes it for scenes that enter later.
  - `inspector.setSeed(seed)` keeps working and calls `engine.sceneRandom.setSeed(seed)`.
  - Breaking: `Inspector.createSceneRandom()` is removed. Use `engine.sceneRandom.createSceneRandom()`.
  - Breaking: `setSeed` throws for a `NaN` or infinite seed, naming the value. It used to convert one silently to `0`.
  - The internal `Inspector.setDefaultSceneSeed()` hook is removed. `DebugPlugin` installs `deterministicSeed` through `SceneRandomSource.setDefaultSeed()`.

- [#373](https://github.com/marco-lepore/yage/pull/373) [`3bab027`](https://github.com/marco-lepore/yage/commit/3bab0271c916cd65f7e7dbe17388f7f7cedf20ff) Thanks [@marco-lepore](https://github.com/marco-lepore)! - `Sequence.build()` is the one way to turn a sequence into a process.
  - `build()` compiles the chained steps and returns the wrapping `Process`. Nothing ticks until a runner drives it: pass the process to `ProcessComponent.run`, or to the `run` of an entity, scene or global queue.
  - Breaking: `build()` is the sequence's only public exit, so `sequence.start()` does not compile.

- [#400](https://github.com/marco-lepore/yage/pull/400) [`7aba1d9`](https://github.com/marco-lepore/yage/commit/7aba1d91bef7d4172a18cb8e88092cbebab3d09b) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Inherit UI input consumption through the display tree.

  Extend `markPointerConsumeContainer` with an explicit boolean or `"inherit"` policy. Export `PointerConsumePolicy` and `getPointerConsumePolicy` so renderers can distinguish transparent UI from an absent setting. `isPointerConsumeContainer` tests for explicit `true`; unmarking removes the setting.

### Patch Changes

- [#363](https://github.com/marco-lepore/yage/pull/363) [`a1d07ae`](https://github.com/marco-lepore/yage/commit/a1d07ae42d858cf8e94f4bb8414096bdd4a09c16) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Show authored collider footprints in the level editor.
  - Add `Inspector.getComponentFacet(component, namespace)` to read one registered component facet without reflecting fields or building a scene snapshot. It follows the existing contributor registration and omission contracts.

- [#391](https://github.com/marco-lepore/yage/pull/391) [`0c90d77`](https://github.com/marco-lepore/yage/commit/0c90d774bdbda47f5a95c92ab7aef11d7a19e7b9) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Correct three documentation examples: the `SceneManager.preload` progress bar uses `UIProgressBar.update({ value })`, the `Inspector.drive` example handles a missing entity position, and `Entity.requireKey` names the entity's `setup()` or a component's `onAdd()` as the place to call it.

- [#388](https://github.com/marco-lepore/yage/pull/388) [`6888d06`](https://github.com/marco-lepore/yage/commit/6888d06c6fdf2361f41c5521ebdda83dc833b6c4) Thanks [@marco-lepore](https://github.com/marco-lepore)! - The README sample and the JSDoc show the recommended patterns: the README marks `Blueprint` deprecated and puts the sample's logic in a component, the `EntityPool` example creates its pool in a component's `onAdd()`, and `Scene.registerScoped` no longer suggests it for game state. `ProcessSlotConfig.loop` notes that a looping slot never completes, so its `onComplete` never runs; loop a `Sequence` for a repeating callback.

- [#365](https://github.com/marco-lepore/yage/pull/365) [`0f9d0bc`](https://github.com/marco-lepore/yage/commit/0f9d0bce27dd933d562fa6c9c66696b647574e69) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Add `inspector.pointer`, pointer verbs that reach `@yagejs/ui` elements.

  `inspector.input`'s pointer verbs write `InputManager` state and never reach a
  UI primitive, which receives clicks as renderer events on its own container.
  The new namespace asks the renderer to deliver a real pointer event, so the
  renderer hit-tests and delivers it the way it does for a person clicking.
  Stacking order, a disabled button's pointer mode, clipping and the
  auto-consume marking all apply.

  ```ts
  const surface = inspector.snapshot().scenes[0]?.ui?.root;
  const hit = inspector.pointer.click(surface.children[0].id); // or { x, y }
  hit.path.some((node) => node.type === "UIButton"); // true
  ```

  `click`, `down`, `up` and `move` dispatch; `hitTest` resolves and reports
  without dispatching. A target is a `UINodeSnapshot.id`, aimed at the centre of
  that node's `bounds`, or a virtual-space point. An id whose `bounds` have no
  area, such as an element scaled to 0, throws, naming the node. The returned hit
  carries `path` — every user-interface node the chain crossed, innermost first —
  plus the `point` used and `consumed`. A button's label is a node of its own and
  sits on top of the button, so search `path` for the element you mean.

  The verbs drive one primary mouse pointer; a touch pointer or a second finger
  stays with `inspector.input`. Every verb needs `RendererPlugin`. The four verbs
  that dispatch also need one rendered frame; `hitTest` does not. Each guard
  throws with an authored message. `RendererAdapter` gains two optional members
  for them: `hitTestUIPath` and `dispatchPointerEvent`. A renderer that implements
  both can drive the user interface without `@yagejs/core` knowing anything about
  browser events.

  `inspector.drive`'s context carries the same namespace as `pointer`.

  A button's `onClick` has already run when a call returns, because delivery is
  synchronous. Engine input state reflects the press one frame later.

- [#365](https://github.com/marco-lepore/yage/pull/365) [`8e2ea03`](https://github.com/marco-lepore/yage/commit/8e2ea031ab3dd93c2ae09177eb833e8ccd9a2681) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Add `bounds` to every node of the Inspector's user-interface snapshot.

  `layout` carries Yoga's parent-relative box, which cannot locate an element on
  the canvas: a surface anchored to the bottom right applies that anchor to its
  container rather than to Yoga, so summing offsets down the tree reports
  top-left coordinates. `bounds` maps the four corners of the element's own box
  into virtual-space pixels and reports the axis-aligned box around them, so a
  test can read where a button sits on screen, and a scaled or rotated element
  reports the area it covers.

  ```ts
  const root = window.__yage__.inspector.snapshot().scenes[0]?.ui?.root;
  root?.children[0]?.bounds; // { x: 200, y: 150, width: 60, height: 30 }
  ```

  `bounds` is `null` when no renderer adapter is registered, or for an element
  that owns no container. Values are rounded to a thousandth of a pixel, so one
  box reads the same at every canvas size and a snapshot diff stays meaningful.

- [#376](https://github.com/marco-lepore/yage/pull/376) [`908622a`](https://github.com/marco-lepore/yage/commit/908622adcf1a401251539e9edd081ad7ffc7e642) Thanks [@marco-lepore](https://github.com/marco-lepore)! - `UINodeSnapshot.state` carries the element's own interaction state. An element that reports one fills the field — a button's focused, hovered, pressed and disabled flags, a checkbox's checked flag — and the field stays `null` for an element that reports none.

  The Inspector reads it through an optional `_inspectState()` matched structurally, the way it already matches `yogaNode` and `displayObject`, so `@yagejs/core` keeps no dependency on `@yagejs/ui`. A test reads which element holds focus out of `inspector.snapshot()` rather than comparing pixels.

- [#385](https://github.com/marco-lepore/yage/pull/385) [`5efe5f6`](https://github.com/marco-lepore/yage/commit/5efe5f6de138b71048e6f4752ed74647a9fc3e76) Thanks [@marco-lepore](https://github.com/marco-lepore)! - A `this.sibling(Cls)` reference passes `instanceof Cls`, so an engine API that
  checks the type of what it is handed accepts it. `camera.follow(this.transform)`
  from a component that declared `transform = this.sibling(Transform)` read the
  reference as a point with no `x`/`y`, set the camera position to `NaN`, and left
  every world-space layer blank while screen-space layers and audio kept working.
  The same check broke `ScreenFollow` given such a reference, and made
  `feelAfterimage` reject a sprite held the same way. The check passes without
  resolving the sibling, and the Inspector still skips such a field.

- [#367](https://github.com/marco-lepore/yage/pull/367) [`d6b8138`](https://github.com/marco-lepore/yage/commit/d6b813836696a1b8afd8f6cdf7ae1ddaf83f94e8) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Support editing tilemaps in Tiled with automatic preview refresh.

  Allow asset loaders to report asynchronous cleanup. Asset unloading and clearing return its completion, and reloading a path waits for its previous resources to be released.

- [#371](https://github.com/marco-lepore/yage/pull/371) [`7ac9d9d`](https://github.com/marco-lepore/yage/commit/7ac9d9d0fd806e5ebd552b92ef9df7eb9b897210) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Add a typed state-machine primitive for stored game modes.
  - Declare legal edges, timed transitions, and enter or exit hooks with `defineStates` and `StateMachine`. The first `tick()` runs the initial `enter` hook, and `start()` runs it earlier.
  - Restart a state by listing it in its own `to`: `go(current)` then runs `exit`, resets the timer, and runs `enter`.
  - Follow a machine from another layer with `machine.events.changed`, `.entered` and `.exited`, subscribed through `machine.on(...)` or `this.listen(machine, ...)`. Name them with `{ events: "mode" }` to publish them on the entity as `mode:changed` and friends, for `entity.on` and `scene.on`.
  - Give a state a phase sequence with `states` and `start`. Leaving the parent exits the current phase first, so a sequence cannot outlive the state that holds it.
  - Reach the states a whole machine falls into, such as `hit` and `die`, by marking them `fromAny: true` instead of repeating them in every `to` list.
  - Give `for` a function to resolve a duration each time the state is entered, for tuning a field initializer cannot read.
  - Ask `canGo(state)` before a `go()` that a late callback may no longer be allowed to make.
  - Bind component-owned machines to error attribution with `Component.stateMachine`.
  - Serialize the current state and elapsed time; inspect those values and the last transition.

  `Component.listen` now accepts any event source, an entity or a state machine, in its first argument.

## 0.11.0

### Minor Changes

- [#315](https://github.com/marco-lepore/yage/pull/315) [`dc42ba4`](https://github.com/marco-lepore/yage/commit/dc42ba40cd3bbd04c8ff27bf4e8721f274dde034) Thanks [@marco-lepore](https://github.com/marco-lepore)! - A scene's preloaded assets have one owner, so the documented per-level unload frees them.
  - New `SceneManager.preload(scene, onProgress?)` loads a scene's manifest ahead
    of time and marks the scene; the next `push`/`replace` of it consumes the
    mark instead of loading again. Use it to pay for a level's assets while the
    player is still on the menu.
  - `LoadingScene` loads its target through that method. It called
    `assets.loadAll` itself and the following `replace` acquired the same handles
    a second time, so every preloaded asset carried two references and never
    reached zero: a game unloading one reference per manifest entry in `onExit`
    freed nothing.
  - `AssetManager.loadAll` takes its references in one pass, after every load in
    the call has resolved. A call that rejects now takes none, so its
    already-loaded siblings stay cached and uncounted and a retry counts each of
    them exactly once. Previously the cached ones were counted during the
    pre-scan, so any retry of a partially failed manifest left references nothing
    released.
  - A second declaration of one path under one handle type with different loader
    options warns in development and names both declarations. The cache is keyed
    by type and path, so the second declaration's options were dropped in
    silence — `webFont(p, { family })` followed by `webFont(p, { family, bitmap })`
    loaded once with no atlas baked and no warning. The first load still wins.
  - A second request for an asset already loading joins that load instead of
    starting its own. A rejected `loadAll` leaves its slower siblings loading, so
    the retry that follows started a second load for one of them: two completions
    writing one cache slot, and the asset that lost never reaching `unload`.
  - `clear()` empties its bookkeeping before running any loader, so an asset held
    by another asset's loader — a Tiled map's tileset images — is freed once. The
    map's `unload` releases its images from inside the same pass that had already
    freed them, which unloaded each image twice.
  - Attribution: a throw from `Scene.onProgress`, from a `LoadingScene` target
    factory, or from an `onLoadError` hook is recorded against its source and
    readable through `Inspector.getErrors().callbackErrors`. Propagation is
    unchanged.

- [#304](https://github.com/marco-lepore/yage/pull/304) [`daa8214`](https://github.com/marco-lepore/yage/commit/daa821458a69d14176f5c5aebc3f4204348ddb0c) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Remove the `@serializable` decorator, runtime type registry, restore priorities,
  and ECS snapshot hooks. `Serializable<TEncoded>` remains available for explicit
  save roots and reactive state.

  Inspector component state now clones field by field: a field that cannot be
  JSON-cloned drops on its own instead of blanking the whole component's
  reported state, and class instances nested inside a field (an array of pixi
  display objects, say) read as compact refs such as `{ _type: "Sprite" }`. It
  reflects `Vec2`
  fields and getters as `{ x, y }`, summarizes engine objects nested inside a
  field the way the event log does (an entity reads as `{ id, name }`), skips
  fields declared with `this.sibling()` / `this.service()`, and leaves
  `undefined` values out. A component keeps bulk data out of its reflected state
  with `static inspectExclude = ["field"]`; lists merge down the class chain.
  `inspector.getEntityCount()` counts live entities without building a snapshot.

- [#307](https://github.com/marco-lepore/yage/pull/307) [`c105024`](https://github.com/marco-lepore/yage/commit/c105024b5402c11dc36da52b08f6ab39354da8a5) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Scene emits reach the Inspector event log, engine event payloads carry the `Entity`, `defineEvent` validates its name, and components get `listenBus`.
  - `scene.emit(token, data)` is recorded in `Inspector.events.getLog()` as `source: "scene"` with no `targetId`, and `events.waitFor(pattern, { source: "scene" })` matches it. `EventLogEntry.source` is `"bus" | "entity" | "scene"`. The log used to skip scene emits while the docs said it covered them.
  - The `entity` field of `entity:created`, `entity:destroyed`, `component:added` and `component:removed` is typed as `Entity`. The runtime payload was always the live entity; the type said `{ id, name }`, so `entity.tags.has("enemy")` in a listener did not compile.
  - `defineEvent` throws on an empty or non-string name. Entity and scene events dispatch by name, so two tokens with one name share a channel whose payload types are not checked against each other; in dev builds the second definition of a name logs a warning that says so.
  - `entity.addChild(name, child)` throws when the child belongs to a different scene than the parent. Such a child kept bubbling its events to its original scene, and that scene's teardown destroyed it while the parent still listed it as a child. A scene-less child still joins the parent's scene.
  - `Component.listenBus(event, handler)` subscribes to an engine `EventBus` event and releases the subscription when the component is removed or its entity is destroyed, like `listen` and `listenScene`.
  - A throwing token-event observer (the Inspector log's hook on a scene) is recorded in `Inspector.getErrors().callbackErrors` as `"Scene event observer"` and rethrown; it used to escape unattributed.
  - Fixed: an `EventBus` unsubscribe called twice removed a second, live registration of the same handler function, and an unsubscribe held across `clear(event)` removed a registration made after the clear. Each unsubscribe now removes only its own entry, once.
  - Fixed: a `bus.once` handler fired twice when an earlier handler of the same emit re-emitted the event.
  - `EventBus.tap` is documented as it behaves: observers run inside the same error boundary as handlers, so a throwing observer stops that emit's handlers.

  **Breaking**, all pre-1.0: `addChild` throws on a cross-scene child it used to accept. Code that narrows `EventLogEntry.source` to two values sees a third. The `entity:*`/`component:*` payload type widens from `{ id, name }` to `Entity`, which only adds members.

- [#306](https://github.com/marco-lepore/yage/pull/306) [`c8ad215`](https://github.com/marco-lepore/yage/commit/c8ad215530681caeb63484cc07b118cd977a5ba5) Thanks [@marco-lepore](https://github.com/marco-lepore)! - The frame ends at a phase boundary on `stop()`, a pool member updates in the pass that acquired it, and the scheduler's runtime add/remove rules are defined and documented.
  - `GameLoop.stop()` — and `Engine.destroy()`, which calls it — from inside a phase takes effect at that phase's boundary: the systems of the running phase finish, and the phases after it are skipped, remaining fixed steps included. A `destroy()` made from a component `update` used to let `LateUpdate`, `Render` and `EndOfFrame` run every system after each plugin's `onDestroy` had already freed its resources.
  - Fixed: whether a pool member updated on the frame it was acquired depended on where the member sat in the scene's entity set. A prewarmed member acquired from a component `update` got no update that frame while a member the same call had to grow got one, and the split followed each member's original insertion position for the life of the pool. `acquire` now moves the member and its children to the end of the set, the position a fresh `spawn` gets, so the member's components run in the acquiring pass, after the acquirer's.
  - Fixed: a system whose `onRegister` threw stayed scheduled and registered. It ran every frame afterwards when the caller caught the throw, and `destroy()` still called its `onUnregister`. The hook now runs before the system enters the phase list, so a throw leaves it out of both.
  - Fixed: a system added to its own phase while that phase was running could run the adding system a second time in the same frame, and could skip a system further down the list. Phase lists are replaced rather than sorted in place: a system added while its own phase runs first runs at that phase's next run; added during an earlier phase of the same frame, it runs this frame; a system removed while its phase runs does not run again.
  - Fixed: `Engine.destroy()` called while `start()` was awaiting a plugin's `install()` ran `onDestroy` on the plugins that had not installed yet. `onDestroy` now runs only for plugins whose `install()` was called, in reverse install order.
  - Fixed: a burst of `logger.error()` calls against an async `output` sink that rejects printed the "disabled" console message once per call. The sink is disabled from its first observed failure on, with one message; calls received before that rejection settles still run.
  - `GameLoop.tick(dtMs)` throws unless `dtMs` is a finite number >= 0, naming the value it was given. A `NaN` used to stop fixed stepping for the rest of the session and turn `interpolationAlpha` into `NaN`; an `Infinity` pinned every later frame at `maxFixedStepsPerFrame` steps. `0` stays legal as a frame with no fixed step. The loop's own `requestAnimationFrame` path clamps a first timestamp that precedes the start time to a 0 delta.
  - Docs: the order every shipped system runs in, the priority bands, and the rules that follow (ties, runtime add, live entity set, one-pass-later scheduling) are published on the game-loop page and in the `@yagejs/core` LLM reference.

  **Breaking**, all pre-1.0: a system that called `loop.stop()` or `engine.destroy()` from inside a phase no longer sees the later phases of that frame run. `loop.tick()` throws on `NaN`, `Infinity` or a negative delta it used to accept silently. A system added to the phase currently running first runs at that phase's next run rather than, depending on its priority, later in the same run. A plugin `onDestroy` no longer runs when the plugin's `install()` never ran.

- [#300](https://github.com/marco-lepore/yage/pull/300) [`08b0d06`](https://github.com/marco-lepore/yage/commit/08b0d06b63a44a51bd6f8e8308574fd41c96af59) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Entity destroy, pool release, and component teardown converge on one model instead of three overlapping ones.
  - `destroy()` now deactivates the entity immediately: `isActive` reads `false`, the entity leaves every query, and component `onDisable` fires in the same call — the same as `setActive(false)`. `onDestroy` and detaching from the scene still wait for the end-of-frame flush.
  - `EntityPool` release now cancels the member's `ProcessComponent`, so a `Process.delay` or tween scheduled before release no longer survives the park and fires against the next lease.
  - Added `Component.destroy()`: ends the component's own life the same as `entity.remove(SomeClass)`, without having to name its own class from inside itself, which broke under subclassing.
  - Removed `Component.onRemove` — `onDestroy` is the one teardown hook. `onRemove` always fired alongside `onDestroy` and no component could tell the two apart.
  - Removed `Scene.destroyEntity` — a one-line alias for `entity.destroy()`.
  - Fixed: a pool member that picked up a parent while leased (via `addChild`) now gets detached when its lease ends, so the next lease never inherits a stale parent — on an ordinary `release()` and on a `forceAcquire()` that reclaims it.
  - `EntityPool` warns in dev when a release hook leaves a member unfit for its next lease — re-parented, still active, or with work still scheduled. A `ProcessSlot` cleanup runs inside the cancel, after the member has been detached and put to sleep, so it can undo the close-out; the pool reports that rather than cleaning up a second time.
  - Fixed: `ProcessComponent.cancel()` cancels slots before draining one-off processes. A slot's `cleanup` is game code that can schedule again, and in the old order anything it queued survived the cancel.
  - Fixed: `_applyActive` no longer propagates a stale activeness value to children when an `onEnable`/`onDisable` hook changes activeness again during propagation.
  - Fixed: a `setup()` that throws during `scene.spawn()` is no longer rolled back. The half-built entity, and anything it already spawned, stays in the scene for inspection — matching how a throwing `onAdd` is already handled.
  - Fixed: pool disposal during scene teardown now runs after every entity is marked destroyed, not before, so a developer `onRelease` hook no longer observes a scene where some entities are marked and others are not.
  - Fixed: an entity spawned by a component's `onDestroy` during scene teardown is now marked destroyed and torn down like every other entity, instead of being gutted without ever being marked.

  **Breaking**, all pre-1.0: an entity now leaves queries at `destroy()` instead of at the end-of-frame flush — code that assumed an entity stays queryable until the flush needs to account for the gap. A component overriding `onRemove` must rename it to `onDestroy`. Code calling `scene.destroyEntity(entity)` must call `entity.destroy()` instead. A game relying on a scheduled process surviving pool release must reschedule it in `onAcquire`. `Entity.add()` now throws when passed a component instance that was already removed or destroyed — components are terminal, so an instance whose cleanups already ran can no longer be silently re-attached to a different entity. A pool member nested under another pool member no longer receives `onRelease` during scene teardown: the pool is being disposed rather than reused, so the member is torn down through `onDestroy` instead — move any teardown work that lived only in `onRelease`.

- [#302](https://github.com/marco-lepore/yage/pull/302) [`7275620`](https://github.com/marco-lepore/yage/commit/7275620756183b22de3df1009e1e07615db9b40e) Thanks [@marco-lepore](https://github.com/marco-lepore)! - A duration completes on the step that reaches it, cancelling a sequence cancels the tweens it started, and the timing primitives reject values they cannot run.
  - Fixed: a duration built from whole steps no longer runs one step long. Elapsed time accumulates by adding each frame's delta, so six steps of 1/60 s sum to just under 0.1 s — a 0.1 s window used to need a seventh step, a 0.25 s window a sixteenth. A duration now completes on the tick that reaches it, within a relative float tolerance, across `Process`, `ProcessSlot`, `Tween` and keyframe tracks. `elapsed` still reports the time that actually accumulated, and a looping process carries only its overshoot into the next pass.
  - Fixed: a keyframe track whose first keyframe sits past time 0 no longer extrapolates backwards through the lead-in. A position track starting at 0.2 s ran its target from −92 px up to the first keyframe's value; it now holds that value until playback reaches it.
  - Fixed: cancelling a `Sequence` cancels the step it is running. A `Tween` instance the game built, passed to `.then()` or `.parallel()`, and still held read `completed === false` forever after the sequence was cancelled — including on entity destroy — and its `toPromise()` never settled.
  - Fixed: a sequence built with `Sequence.start()` can be reused. Passed as a step of another sequence, it ran its steps once and then completed without running anything on every later use. `Tween.stagger` returns such processes, so its output was affected too.
  - Fixed: `Process` no longer fires `onComplete` when its own `update` callback cancelled it on the tick that would also have completed it. `ProcessSlot` already behaved this way.
  - Fixed: `slot.start(overrides)` applies the overrides to that run only. A one-off `start({ duration: 0.02 })` used to overwrite the slot's stored config, so every later bare `start()` ran for 0.02 s; `tags`, which `cancel(tag)` matches on, behaved the same way.
  - Fixed: `ProcessSlot.cancel()` and `restart()` mark the slot completed before running `cleanup`. A `cleanup` that restarted its own slot recursed until the stack overflowed, and a throwing one left the slot ticking as if the cancel never happened.
  - Fixed: a throwing `onComplete` no longer leaves a caller awaiting `Process.toPromise()` waiting forever. The throw still propagates.
  - A slot `cleanup` invoked outside a tick, and a `KeyframeAnimator` `onEnter`/`onExit`, now run through the error boundary: a throw is attributed to the slot or the animator and recorded in `Inspector.getErrors().callbackErrors` instead of being reported against whatever called `cancel()` or `play()`.
  - Added `onCancel` and `onReset` to `ProcessOptions`. Implement them on a process that owns other processes, or that keeps state outside its `update` callback, so cancelling and re-running it reach that state. `Sequence` supplies both.

  **Breaking**, all pre-1.0: durations must be finite and greater than 0 — `new Process({ duration })`, `Process.delay`, `Sequence.wait`, `Tween.to`/`custom`/`vec2`, `pc.slot({ duration })` and `slot.start({ duration })` throw otherwise, naming the value they were given, and the `Tween` factories throw on non-finite endpoints. `Tween.stagger` throws unless `stepSeconds` is finite and zero or greater; `0` keeps its meaning of starting every item at once. `createKeyframeTrack`, and so `KeyframeAnimator.play`, throws unless the track has at least 2 keyframes, every keyframe `time` is finite and sorted ascending, and `speed` is finite and greater than 0. Timing that used to land one step late now lands on the step the duration names, which shifts any sequence tuned around the old behaviour. A game that relied on `slot.start(overrides)` persisting must pass the overrides on each start or change the slot's own config.

- [#296](https://github.com/marco-lepore/yage/pull/296) [`9e194ec`](https://github.com/marco-lepore/yage/commit/9e194ec386a74c0f1ad5699c3c0db183aa86f1b1) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Expand timing and animation support for feedback cues.
  - Add composable, raw-timed `SceneTime` requests for one entity's updates.
  - Let scene freeze requests keep selected entity updates running while physics remains frozen.
  - End entity requests and update exclusions when a pooled entity's current life ends.

- [#328](https://github.com/marco-lepore/yage/pull/328) [`05492cb`](https://github.com/marco-lepore/yage/commit/05492cb8e27f89fe82fedd6e307afa2f90d1f68f) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Keep diagnostic frames, clock control, and scene state consistent.
  - Use the engine frame count for Inspector readings and expire event waits at frame completion, including freely running games. Validate deadlines before history lookup, match regular expressions without changing their state, and reject pending waits when logging stops or the Inspector is disposed.
  - Add exclusive time leases. Drives and asynchronous stepping hold clock ownership until they finish; competing clock mutations fail before issuing frames.
  - Include entity names, keys, generations and pool membership, plus scene and engine clock readings, in snapshots. Exclude destroy-pending entities from every count and retain their scene identity in destruction events.
  - Accept `transition: null` on scene push, pop and replace to skip the destination's default transition for one operation.

- [#340](https://github.com/marco-lepore/yage/pull/340) [`56570ae`](https://github.com/marco-lepore/yage/commit/56570ae539b98d2eefa000898c71eabea28df571) Thanks [@marco-lepore](https://github.com/marco-lepore)! - The Inspector's per-entity reads take an entity id as well as a name, so the ids `getEntities()`, `snapshot()` and the event log hand out can be fed straight back in and several same-named entities are individually readable.

  `getEntity(nameOrId)`, `getEntityPosition(nameOrId)`, `hasComponent(nameOrId, componentClass)` and `getComponentData(nameOrId, componentClass)` accept a `string | number`. A name resolves the first active entity of the active scene, unchanged. An entity id resolves one entity anywhere on the scene stack, dormant and inactive ones included and destroyed ones excluded — the population `getEntityCount()` counts. Both id spellings work: the number from `getEntities()[].id` and the string from `snapshot().scenes[].entities[].id` or an event log `targetId`. A string is matched as a name first, so a name wins over an id with the same spelling.

  `getEntityByName` is renamed `getEntity`, with no alias: the method takes an id now, so its old name stated the opposite of its contract. Rename the call site.

- [#310](https://github.com/marco-lepore/yage/pull/310) [`8064fa6`](https://github.com/marco-lepore/yage/commit/8064fa64099feeb1d164360b668e0721a14b7bbe) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Component lookup and queries match subclasses, so a base class can name a family.
  - `entity.has(Cls)` is true when the entity carries `Cls` or any subclass of
    it, and a `QueryCache` filter matches the same way — `register([Transform,
VisualComponent])` now finds an entity carrying a `SpriteComponent`.
  - Add `entity.getAll(Cls)`: every component assignable to `Cls`, in add order,
    as a read-only view. Removing a component replaces the list rather than
    mutating it, so a walk already in flight visits every member it started
    with. A `QueryResult` holds entities, not components, so this is how a
    system reads several matching components off one entity.
  - `entity.get(Cls)` and `tryGet(Cls)` prefer an exact match, then return the
    single assignable component. They throw when more than one is assignable,
    naming the candidates and pointing at `getAll`.
  - `ComponentClass` accepts an abstract constructor, so an abstract base works
    as a query filter and as a `getAll` argument.
  - Breaking: `get`/`tryGet` throw on an ambiguous base class, and `has` and
    queries report entities they previously missed. Uniqueness is unchanged —
    `add` still rejects a second instance of the same exact class.
  - A throwing scene-transition `begin`, `tick`, `end`, or finalize step is
    reported through the error boundary, so it reaches
    `Inspector.getErrors().callbackErrors` instead of only the log. The
    transition still continues, as documented.

### Patch Changes

- [#318](https://github.com/marco-lepore/yage/pull/318) [`33d00e3`](https://github.com/marco-lepore/yage/commit/33d00e37801a300710cc10de0352b1aa1b1ba2f1) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Document string-id service-key interoperability and warn once in development
  when an application loads multiple copies of `@yagejs/core`.

- [#346](https://github.com/marco-lepore/yage/pull/346) [`1b12043`](https://github.com/marco-lepore/yage/commit/1b120433e9570b21f5748c8cfaaf98bc781c4a62) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Publish the full standard easing table. Alongside `easeLinear`, `@yagejs/core`
  now exports ten families — sine, quad, cubic, quart, quint, expo, circ, back,
  elastic and bounce — each in ease-in, ease-out and ease-in-out form, so a game
  no longer transcribes the curves by hand. Every function takes `t` in `[0,1]`
  and returns `0` at `t = 0` and `1` at `t = 1`; the `back` and `elastic`
  families deliberately leave `[0,1]` in between, so pair them with a target that
  tolerates the overshoot.

- [#305](https://github.com/marco-lepore/yage/pull/305) [`4bab66f`](https://github.com/marco-lepore/yage/commit/4bab66f0e34a387155bbc7168b048dcac167525f) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Fix dev-mode warnings and the default `Logger` console sink running in production browser builds.

  `isDev()` reads the bare `process.env.NODE_ENV` expression, which bundlers replace with a string literal at build time, so a Vite production build folds the predicate to `false`. No warning fires, and nothing behind an `isDev()` guard runs. Before this fix the check was guarded by `typeof process !== "undefined"`, and a browser bundle has no `process` global, so the check returned `true` and every `[yage]` warning fired in shipped games.
  - `devWarn` no longer warns in production browser builds. The message strings and the `devWarn` calls stay in the bundle; each call returns before reaching `console.warn`.
  - `Logger` no longer writes to the console by default in production browser builds. It writes to its ring buffer only unless `logger: { output }` is supplied, which is what the docs already describe.
  - Precondition: the packages must go through a bundler (Vite, esbuild, webpack). Loading them in a browser without one throws `ReferenceError: process is not defined` on the first `isDev()` call.

- [#301](https://github.com/marco-lepore/yage/pull/301) [`cfde97d`](https://github.com/marco-lepore/yage/commit/cfde97de2c94416cb5bbab26a12f9c290e6b66cf) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Let `input.whileHolding` return its callback's value

  `whileHolding(codes, fn)` typed `fn` as `() => Promise<void>`, so wrapping a
  verb that reports something needed a block that threw the value away:

  ```ts
  await ctx.input.whileHolding(["KeyS"], async () => {
    await ctx.until(() => grounded());
  });
  ```

  It is now generic over what `fn` resolves with and passes that value through,
  so the direct form works and the measurement survives:

  ```ts
  const frames = await ctx.input.whileHolding(["KeyS"], () =>
    ctx.until(() => grounded()),
  );
  ```

  Holding, release and nesting are unchanged. Existing calls keep compiling — a
  callback resolving with `void` still gives a `Promise<void>`.

- [#295](https://github.com/marco-lepore/yage/pull/295) [`aed53f7`](https://github.com/marco-lepore/yage/commit/aed53f7f5679f824846dee3c55c0342f7f07cf98) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Add a frame budget and scoped key holds to `inspector.drive`

  `drive(fn, { maxFrames })` bounds a whole run. Once the budget is spent, the
  frame-advancing calls stop the callback and the result comes back as
  `{ ok: false, timedOut: true }` instead of running until a tool call gives up.
  It defaults to 10,000 frames; pass `Infinity` to disable it. Any other value
  has to be a non-negative integer — a budget the guard could not act on is
  rejected at the call rather than leaving the run unbounded.

  Every result now carries `state` — the keys and actions held when the run
  ended, plus the scene stack — read before the drive releases its synthetic
  input, so a run that stalled says what it was pressing and where it was:

  ```ts
  const run = await inspector.drive(
    async (ctx) => {
      await ctx.input.whileHolding(["KeyD"], async () => {
        while (ctx.framesUsed < 900 && !atExit()) await ctx.step(1);
      });
    },
    { maxFrames: 1200 },
  );
  // { ok: false, timedOut: true, framesUsed: 1200,
  //   state: { keys: ["KeyD"], actions: [], scenes: [...] }, ... }
  ```

  `input.whileHolding(codes, fn)` holds `codes` for the duration of `fn`, then
  restores what was held before — including when `fn` throws. A code already down
  on entry is left alone at both ends, so nesting layers holds by scope even when
  the code sets overlap: an inner maneuver adds keys without dropping the ones
  already held, which `input.clearAll()` would. `ctx.framesUsed` reports frames
  spent so far, so a loop guard can bound frames rather than iterations.

  `getInputState()` reads the input snapshot on its own, without the full
  `snapshot()` walk over every scene and entity.

- [#299](https://github.com/marco-lepore/yage/pull/299) [`ba57361`](https://github.com/marco-lepore/yage/commit/ba5736175e8b3e06157e680b4b66d10eb8d06823) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Report two error paths that were invisible.
  - `ErrorBoundary.wrapSystem` / `wrapComponent` now detect a rejected thenable,
    so an `async update()` — which compiles against the void-returning signature
    without a diagnostic — is recorded in
    `Inspector.getErrors().callbackErrors` and logged instead of failing
    silently.
  - A throwing plugin `afterExit` hook is reported through the error boundary
    rather than written straight to `Logger`, so it lands on the same error
    surface as every other callback failure. The remaining plugins still tear
    their scene state down.

- [#340](https://github.com/marco-lepore/yage/pull/340) [`56570ae`](https://github.com/marco-lepore/yage/commit/56570ae539b98d2eefa000898c71eabea28df571) Thanks [@marco-lepore](https://github.com/marco-lepore)! - `Scene.use(key)` and `Scene.service(key)` are public, so a scene-scoped service resolves from anything holding a scene reference — an entity's `setup()`, a helper function that takes a `scene`, an addon — and not only from inside the scene subclass.

  Both stay scope-aware: scene scope first, then engine scope, with `use` throwing when the key resolves nowhere and `service` deferring resolution to the first property access. `Scene.tryResolveScoped(key)` keeps its no-fallback, never-throwing contract for systems that iterate scenes. Calling `use()` before the scene has an engine context — from a subclass constructor, or on a scene that was never pushed — now throws a named error saying the context arrives when the scene is pushed, instead of failing inside the engine.

  A field assigned from `scene.service(key)` is skipped by `Inspector.getComponentData` the way a `Component.service(key)` field already is, so reflecting a component no longer resolves the service behind such a field.

- [#338](https://github.com/marco-lepore/yage/pull/338) [`aaf1279`](https://github.com/marco-lepore/yage/commit/aaf1279455bc655681cf15c8edc64b1407b2a823) Thanks [@marco-lepore](https://github.com/marco-lepore)! - `scene.spawnBatch(build)` creates a set of entities that all exist before any of them is set up, and that arrive in the scene together or not at all.
  - `batch.reserve(Class, options?)` constructs and keys an entity without running `setup()`, `batch.addChild(parent, name, child)` links two reserved entities before setup so a child can read its parent, and `batch.setup(entity, params?)` runs one entity's `setup()` with the trailing arguments its signature declares. A reserved entity belongs to the scene but stays out of `scene.getEntities()`, `findByKey()`, and every query until the batch commits.
  - Commit registers the complete entity and key set before publishing `entity:created` and `component:added` in reservation order, then activates parent-first. Any throw — from `setup()`, a lifecycle-event subscriber, or an `onEnable()` hook — discards the whole batch synchronously, so the same keys can be reserved again immediately. Teardown failures after the first error are reported through `Inspector.getErrors().callbackErrors` and never replace it.
  - Inside the callback `entity.spawnChild(...)` joins the batch in every form; a top-level `scene.spawn()` throws, since the batch could not roll it back.
  - `SpawnOptions` gains `active`. `scene.spawn(Class, params?, { active: false })` runs `setup()` and every `onAdd()` without firing `onEnable()`, and the entity joins no query until `setActive(true)`. Note that the two-argument `spawn(Class, X)` form now routes an `X` whose only own key is `active` to options rather than to setup params, the way it already does for `key`.

  A `setup()` hook run by `batch.setup()` is attributed through the error boundary the way `Scene.spawn()` attributes it, so a throw during a batch appears in `Inspector.getErrors().callbackErrors` against the entity before the batch rolls back.

- [#314](https://github.com/marco-lepore/yage/pull/314) [`8f11936`](https://github.com/marco-lepore/yage/commit/8f119362281bf31ab59b8b907816886922aaf18f) Thanks [@marco-lepore](https://github.com/marco-lepore)! - `Transform` can convert a world-space point into an entity's own local space.
  - `Transform.worldToLocal(point)` converts a world-space point into the
    entity's own local space, reversing its world position, rotation and scale.
    Use it to ask where a world point falls inside an entity that is parented,
    rotated or scaled. On an axis whose world scale is 0 the result is
    non-finite, because the world transform collapses that axis.
  - The `worldPosition` setter back-computes the local position through the
    parent's `worldToLocal`, so the inverse transform is written once.

- [#338](https://github.com/marco-lepore/yage/pull/338) [`b087462`](https://github.com/marco-lepore/yage/commit/b087462ab2ae27bebb7ce274402c9e278f6d472a) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Add `Transform.localToWorld(point)`, the inverse of `Transform.worldToLocal(point)`: it scales the point by `worldScale`, turns it by `worldRotation`, and offsets it by `worldPosition` — the same composition a child transform goes through — so an offset authored beside the entity, such as a muzzle or a hardpoint, follows it however the parent chain turns or scales it. It takes a `Vec2Like` and returns a `Vec2`.

- [#298](https://github.com/marco-lepore/yage/pull/298) [`8bb9e0b`](https://github.com/marco-lepore/yage/commit/8bb9e0b905017ac724f70fc8fe55014605563e88) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Fix `Transform.worldPosition` writing `Infinity`/`NaN` into the local position when an ancestor has a zero scale component.
  - On an axis where the parent's world scale is 0, the setter keeps the child's local value unchanged instead of dividing by zero. Nothing under a flattened parent can move along that axis, so the entity keeps rendering at the parent's origin and recovers a correct pose as soon as the scale is non-zero again.
  - A dev-mode warning reports which axis could not take the assignment.

- [#329](https://github.com/marco-lepore/yage/pull/329) [`8d7b5e3`](https://github.com/marco-lepore/yage/commit/8d7b5e3fe395898c7f4cbde0b352acc2713e6559) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Add caller-owned vector buffers and coordinate reads without Vec2 construction.
  - Add `Vec2Buffer`, alias-safe `Vec2` Into math, scalar Transform setters, and Into getters while preserving immutable snapshot identity.
  - Reject non-finite Transform inputs and overflowing pose writes before state changes.

- [#289](https://github.com/marco-lepore/yage/pull/289) [`ff52a8a`](https://github.com/marco-lepore/yage/commit/ff52a8a4816b18f7de5309ab08606183db67e071) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Add `window.__yage__.ready` and `inspector.drive(fn)` for driving a running game

  An engine built with `debug: true` now publishes `window.__yage__` as `start()`
  begins, and the object carries a `ready` promise that settles when `start()`
  finishes — plugins installed, loop running, `onStart` hooks done. A driver that
  reloads the page awaits `ready` instead of guessing a sleep, and a boot failure
  rejects it with the error that stopped startup rather than leaving a poller to
  time out. The first scene is pushed by the host after `await engine.start()`, so
  waiting for a scene stays a separate step.

  `inspector.drive(fn)` runs a callback with the clock held still and reports the
  outcome as one object:

  ```ts
  const run = await inspector.drive(async ({ input, until }) => {
    input.keyDown("KeyD");
    return await until(() => inspector.getEntityPosition("player").x > 950, {
      maxFrames: 240,
    });
  });
  // { ok: true, value: 137, framesUsed: 137, durationMs, captures: [] }
  ```

  The context carries `step`, `until`, `input`, `events` and `capture`. Every
  frame-advancing call is awaitable and drains async work between frames, so a
  sequence crossing a scene transition advances instead of stalling — including
  `input.tap`, `input.hold` and `input.fireAction`, whose `inspector.input`
  versions are synchronous and do not. The clock is frozen for the duration and
  returned to the state it was in, and synthetic input is released afterwards, so
  a drive leaves no key held. A throw inside the callback comes back as
  `{ ok: false, error }`; a missing `DebugPlugin` throws from the `drive()` call.

  The context is shaped like `@yagejs-tools/lab`'s scenario `drive`, so a probe
  worth keeping moves into a scenario file with little edited — assert with the
  lab's `expect` instead of returning a measurement, since a scenario's `drive`
  returns `void`, and note that `fireAction` pulses the action once per frame
  here where the lab holds it down for the whole span.

## 0.10.4

### Patch Changes

- [#287](https://github.com/marco-lepore/yage/pull/287) [`7a0d56e`](https://github.com/marco-lepore/yage/commit/7a0d56e3540e246673353b7b6facfeebedb2a51f) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Components on one entity can declare the order their `update()` / `fixedUpdate()` run in.
  - `Component.updatePriority` (instance, writable at any time) and `static updatePriority` (class default, inherited by subclasses). `ComponentUpdateSystem` calls an entity's components in ascending priority; equal priorities keep add order. Undeclared = 0, so add order is the order until a component sets a value; a negative value runs before undeclared siblings, a positive one after them.
  - Zero cost when unused: an entity iterates its component map as before until one of its components leaves priority 0, then keeps a sorted array that is rebuilt only when a component is added, removed, or has its priority written. One difference between the two paths: a component that a sibling adds during an update pass can run in that same pass on the map path, and first runs next frame on the sorted path.
  - `ComponentUpdateSystem` calls only components that are `effectiveEnabled`. Two mid-pass cases change as a result: a component that a sibling removed earlier in the pass is not called after its teardown, and when a component deactivates its own entity (`setActive(false)`), the siblings still to run in that pass are skipped — their `onDisable` has already fired.
  - The Inspector's reflected component state includes `updatePriority` when it is not 0.
  - Snapshots persist a per-instance `updatePriority` that differs from the class default (`ComponentSnapshot.updatePriority`) and re-apply it on load.

- [#284](https://github.com/marco-lepore/yage/pull/284) [`753050b`](https://github.com/marco-lepore/yage/commit/753050b08270af8a73f694e27ca886613c1b57fa) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Add `delete(key)` to the reactive record leaf, so a key can be removed rather than only overwritten. `createRecord({ ... }).delete("greeted")` drops the key from `get()` and from `serialize()`, and notifies subscribers; deleting an absent key is a no-op that fires nothing.

  The key parameter accepts index-signature keys (`Record<string, T>`) and optional keys. On a fixed-shape record a required key is rejected at compile time — `get()` returns `Readonly<T>`, so removing a required key would leave the read typed but missing at runtime. `delete` is declared as a property rather than a method so it is checked contravariantly: a fixed-shape record is likewise not assignable to an open-ended `ReactiveRecord<Record<string, V>>`, which would otherwise let a `delete` through the alias drop a required key anyway.

  Additive for anyone using the `createRecord` / `s.record` factories. Code that structurally implements `ReactiveRecord<T>` by hand — rather than obtaining one from a factory — needs to add the new member.

## 0.10.3

### Patch Changes

- [#265](https://github.com/marco-lepore/yage/pull/265) [`3cb9d19`](https://github.com/marco-lepore/yage/commit/3cb9d190e4720816c7ba83a1e6fafd4b05d2684e) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Input edge queries resolve against the caller's execution context — frame code reads frame windows, fixed-step code reads per-step windows.
  - `SystemScheduler` exposes `currentPhase` (the phase whose systems are executing, or `null` outside any phase) and `fixedStepIndex` (monotonic count of fixed steps started), so code reachable from several phases can resolve behavior against its calling context instead of assuming one.

- [#279](https://github.com/marco-lepore/yage/pull/279) [`d337ce3`](https://github.com/marco-lepore/yage/commit/d337ce3a0a8eddce46117d7ff17eabbb6f2d03b3) Thanks [@marco-lepore](https://github.com/marco-lepore)! - An entity-scoped process queue picks the clock that advances the work it enqueues.
  - `makeEntityScopedQueue(entity, { clock: "fixed" })` schedules every process the queue enqueues on the fixed timestep, through `ProcessFixedUpdateSystem`. The default `"frame"` keeps them on rendered-frame time, so a queue created without options is unaffected.
  - The clock is read when the queue is created, so `ScopedProcessQueue.run(p)` takes none. One queue carries one clock, and processes on the other clock need a second queue with its own `cancelAll()`.

- [#274](https://github.com/marco-lepore/yage/pull/274) [`f106e5d`](https://github.com/marco-lepore/yage/commit/f106e5d3bcc0f8a6a8aa449fee9a0f9c187b4d35) Thanks [@marco-lepore](https://github.com/marco-lepore)! - A keyframe animation picks the clock that advances its playback.
  - `KeyframeAnimationDef.clock` takes `"frame"` (the default, rendered-frame time) or `"fixed"` (the fixed timestep, through `ProcessFixedUpdateSystem`). Omitting it keeps playback on rendered-frame time, so existing animations are unaffected.
  - The choice is per animation, so one `KeyframeAnimator` can hold a frame-clock visual and a fixed-clock event timeline.
  - `"fixed"` is for timing that must stay in step with a fixed-step simulation, typically a setter-less timeline whose keyframe `event` callbacks drive gameplay: their beats then land at the same simulation time every run. A setter on `"fixed"` is written only on fixed steps, so a rendered frame that runs none shows the previous value.

- [#263](https://github.com/marco-lepore/yage/pull/263) [`6eaad69`](https://github.com/marco-lepore/yage/commit/6eaad6992b0923ec194e3d5e5c3f1eb812afbee8) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Entity processes can run on the fixed timestep as well as on rendered-frame time.
  - `ProcessComponent.run(process, { clock: "fixed" })` and `pc.slot({ clock: "fixed", ... })` schedule the process or slot on the fixed timestep. The default `"frame"` ticks on rendered-frame time. The new `ProcessClock` type (`"frame" | "fixed"`) is exported.
  - The new `ProcessFixedUpdateSystem`, registered by the engine at `Phase.FixedUpdate` priority 500, advances fixed-clock processes once per fixed step — after the physics step, before component `fixedUpdate(dt)` calls. Pause gating and global/scene/entity time scaling match the frame pass.
  - A slot's clock is set when the slot is created; `start()`/`restart()` overrides cannot change it.

- [#280](https://github.com/marco-lepore/yage/pull/280) [`83c9993`](https://github.com/marco-lepore/yage/commit/83c999385c645f158dc3ef7a8cdd995fd9f2b37c) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Scene-scoped and engine-global processes can run on the fixed timestep.
  - `ProcessSystem.add(process, { clock: "fixed" })` and `ProcessSystem.addForScene(scene, process, { clock: "fixed" })` schedule a process on the fixed timestep. The default `"frame"` keeps it on rendered-frame time, so every existing call is unchanged. `makeSceneScopedQueue` and `makeGlobalScopedQueue` take the same option and forward it.
  - `ProcessFixedUpdateSystem` drains both fixed pools. A scene pool advances inside the active-scene pass under the scene's effective scale, so it pauses and slows with its scene. The engine-global pool advances once per fixed step under the global time scale alone, matching the frame pass, where it is not gated by per-scene pause.
  - Use the fixed clock for scene-level gameplay timing that belongs to no entity: a round timer, a wave spawner, an enrage window. On the frame clock those drift against the simulation they gate, and diverge from it under a stall or a catch-up burst.
  - `ProcessSystem.cancel(tag?)`, `cancelForScene(scene, tag?)`, the scene-exit hook, and system teardown all cover both clocks.
  - **Fix:** a scene-bound process that calls `cancelForScene` and then schedules new scene-bound work keeps that work. The drain used to discard the pool the callback had just created, so the new process never advanced and no cancel could reach it.

- [#275](https://github.com/marco-lepore/yage/pull/275) [`31d6435`](https://github.com/marco-lepore/yage/commit/31d6435fd4260363988603fdc2e292478247e314) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Scene time offers a fixed-timestep elapsed reading alongside the rendered-frame one.
  - `SceneTime.fixedElapsed` reports simulation seconds accrued one fixed step at a time (`fixedTimestep × effectiveScale`), composed exactly like `SceneTime.elapsed` and held by the same stack pause, `timeScale = 0`, and freeze requests. Stamp and compare gameplay times against it from fixed-step code, where `elapsed` moves with the rendered frame and makes the same window span a different number of simulation steps run to run.
  - The engine accrues it once per fixed step for each active scene before the `FixedUpdate` phase runs, so a fixed-step reader sees the step it is inside. It advances on a different cadence from `elapsed`, and the two can differ by one or more fixed steps in either direction: the fixed-step accumulator is engine-wide, a frame that hits `maxFixedStepsPerFrame` leaves its unrun steps for later frames, and time waiting in the accumulator converts at the scale in force when its step runs. Stamp and compare against the same reading.
  - The increment uses the whole-scene `effectiveScale`, so it does not follow `entity.timeScale` or an `excludeUpdates` exclusion. Time an entity that runs at its own rate against its `ProcessComponent` instead.

## 0.10.2

### Patch Changes

- [#256](https://github.com/marco-lepore/yage/pull/256) [`ef27ea3`](https://github.com/marco-lepore/yage/commit/ef27ea3d1ff31faea4fa77fd6538bd8cadabe606) Thanks [@marco-lepore](https://github.com/marco-lepore)! - A buffered-press window can count on a scene's simulation time as well as on the raw input clock.
  - `SceneTime.elapsed` reports the scene's simulation seconds: raw frame time scaled by `effectiveScale`, accrued only while the scene is active. A stack-paused scene, a `timeScale` of 0, and an active freeze all hold it. It starts at 0 each time the scene is entered and is not saved.

- [#246](https://github.com/marco-lepore/yage/pull/246) [`7f0b764`](https://github.com/marco-lepore/yage/commit/7f0b76494d72bd94866436ee46a5669c08d60372) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Store a compact ref for a class instance in an Inspector event-log payload.
  - `Entity` logs as `{ id, name }`, `Component` as `{ component: "Health" }`, `Scene` as `{ name }`, `Vec2` as `{ x, y }`, any other class instance as `{ _type: "ClassName" }`. Plain objects, arrays and primitives are cloned as before.
  - Engine events carry live objects — `component:added` passes the `Component` itself — so an entry used to include the component's private fields, its entity backref, that entity's scene and the scene's internals. On an 11-entity scene the logged payloads drop from 18 KB to 1.2 KB.
  - A payload holding a live engine object no longer degrades to `{ _unserializable: true }` on a cycle, and a `Map` or `Set` logs as `{ _type: "Map" }` rather than `{}`.
  - Event subscribers are unaffected; only the log's stored copy is a ref. Component field values stay available in the entity snapshot.

## 0.10.1

### Patch Changes

- [#239](https://github.com/marco-lepore/yage/pull/239) [`d3a730b`](https://github.com/marco-lepore/yage/commit/d3a730b1dfae45338a53ddcc1267ae3e4102a34a) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Give the engine a single-use lifecycle with defined terminal states.
  - `Engine.start()` throws after `destroy()`. A second start used to run the whole startup sequence again on a torn-down instance, which could not produce a working engine: the scene manager ignored every later push, so the stack stayed empty; each plugin's `registerSystems()` added a second copy of its systems next to the stale ones; and any plugin that registers a service threw `Service "..." is already registered.` The message names the alternatives — construct a new `Engine`, or reset the scene stack with `scenes.replace()` or `scenes.popAll()`.
  - A `start()` that rejects is terminal too. Plugins installed before the failure hold services the container will not accept twice, so a retry cannot succeed. It used to return as though the engine were running while the loop was stopped. A later `start()` now throws and names `destroy()` as the way to release what did install.
  - `destroy()` during an in-flight `start()` cancels the rest of startup. Teardown followed by a resuming `install()` used to start the game loop over a destroyed scene manager and unregistered systems.
  - `destroy()` treats scene teardown, system unregistration and plugin `onDestroy` as independent stages, so a throw in one still lets the others run, and rethrows the first error once teardown finishes. A failing scene `onExit` no longer leaves plugins holding their resources.
  - `destroy()` ignores repeat calls, so a host tearing down defensively no longer runs plugin `onDestroy` and system `onUnregister` twice.
  - `Engine.use()` throws on a destroyed engine.
  - `SceneManager` push, pop, replace and popAll warn in development builds when called on a destroyed engine, instead of doing nothing silently. Work already queued when teardown lands still resolves quietly.

- [#241](https://github.com/marco-lepore/yage/pull/241) [`ccc0d71`](https://github.com/marco-lepore/yage/commit/ccc0d71c7f1ae4197b56a5469f61ae4145045391) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Attribute a throw from `onAdd()` to the component that threw
  - `Entity.add()` runs `onAdd()` through `ErrorBoundary`, so a component that reports a missing dependency is named in the log and recorded in `Inspector.getErrors().callbackErrors`. The error is rethrown unchanged, so where it ends up is the same as before. Previously `onAdd()` was the one component lifecycle hook with no boundary around it, and its failure was attributed to whatever outer call it escaped into — a `Scene onEnter hook` for a component added during scene setup, for instance.
  - Missing plugin registrations surface this way: `RigidBodyComponent` without `PhysicsPlugin`, a `SpriteComponent` without a renderer, a UI component on an undeclared layer.

- [#238](https://github.com/marco-lepore/yage/pull/238) [`50cc882`](https://github.com/marco-lepore/yage/commit/50cc8825c4365165a5ebfafbb6353c26660daa23) Thanks [@marco-lepore](https://github.com/marco-lepore)! - `SystemScheduler` owns the system registration lifecycle, so a system added at runtime is registered the same way as one added at startup.
  - `add()` on a started engine sets the system's engine context and calls `onRegister` immediately. A system added through `SystemSchedulerKey` after `engine.start()` previously ran without a context, so `use()` threw inside it and its `onRegister` never fired.
  - `remove()` calls `onUnregister` for a registered system, matching the documented system lifecycle.
  - `Engine.destroy()` unregisters systems through the scheduler; engine teardown followed by a plugin removing its own systems fires `onUnregister` once.
  - `onRegister` and `onUnregister` dispatch through the `ErrorBoundary` like `update`, so a throw is attributed to the system, logged, and rethrown.

## 0.10.0

### Minor Changes

- [#212](https://github.com/marco-lepore/yage/pull/212) [`34d45fd`](https://github.com/marco-lepore/yage/commit/34d45fd690d747b7d8dd36a5972ef20d21d574da) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Errors thrown inside code the engine calls on your behalf — event listeners, collision handlers, process callbacks, a system or component's own `update()`, scene lifecycle hooks — are now attributed to the culprit instead of surfacing from wherever the throw happened to reach: the engine reports it with its stack, then rethrows.
  - `System`/`Component` update failures, and every developer callback the engine invokes (event handlers, collision/trigger handlers, input listeners, process callbacks, audio unlock callbacks), are recorded and logged through `Logger` with the original `Error`, then rethrown. Nothing is disabled, unsubscribed, muted, or cancelled.
  - `GameLoop.tick()` is the one place that decides a failure is terminal: an error that escapes an entire frame unhandled stops the loop and rethrows, so it reaches your own `try`/`catch`, `window.onerror`, or an unhandled-rejection handler. An error your own code catches inside the frame — around `entity.emit(...)`, for instance — leaves the loop running.
  - Scene lifecycle hooks (`onEnter`, `onExit`, `onPause`, `onResume`, plugin `beforeEnter`) are reported the same way, and a synchronous throw is rethrown — a half-built scene must not look like it mounted cleanly. An async hook's rejection can only be reported: the call has already returned by the time it settles.
  - `Logger` prints every accepted entry through `console.*` by default in dev builds, so `logger.error` calls (including the ones above) are visible without configuring an `output` sink. The default drops out of a production build; passing your own `output` always overrides it. A throwing `output` sink is caught, logged once, and disabled for the rest of the session instead of escaping into whatever it was trying to report.
  - `Inspector.getErrors()` returns a `callbackErrors` array — a bounded history (the 200 most recent failures) with each entry's kind and owning entity/scene/event where known.

- [#214](https://github.com/marco-lepore/yage/pull/214) [`042755b`](https://github.com/marco-lepore/yage/commit/042755b5649a90e99c8840747349255fbb3f95be) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Entities can now be turned off and reused instead of destroyed and respawned: `entity.setActive(false)` puts an entity and its whole subtree to sleep, and components get `onEnable` / `onDisable` to release and reacquire live resources.
  - `Entity` gains `activeSelf` (own bit), `isActive` (own bit and every ancestor's), and `setActive(active)`. Descendants follow their parent while keeping their own `activeSelf`.
  - `Component` gains `onEnable()` / `onDisable()`, fired when `component.enabled && entity.isActive` changes, and `effectiveEnabled` to read that state. Order is `onAdd` → query join → `onEnable` on add, and `onDisable` → `onRemove` / `onDestroy` on teardown. A throwing hook is attributed to its component and rethrown, like a throwing `update()`.
  - `Component.enabled` is an accessor rather than a plain field, so writing it fires the hooks. Deactivating an entity does not write per-component `enabled` flags — a component you disabled by hand stays disabled.
  - Dormant entities leave every `QueryCache` query and are excluded from `scene.findEntity`, `scene.findEntitiesByTag`, `scene.findEntities`, and `filterEntities`. `scene.getEntities()` and `scene.findByKey` still return them.
  - `ComponentUpdateSystem` and `ProcessSystem` skip dormant entities, so a dormant entity's components and processes pause rather than keep running. `QueryCache` gains `onEntityActivated` / `onEntityDeactivated`, and `EntityCallbacks` carries both.
  - Both Inspector entity snapshot shapes gain an `active` field, component state reflection reports `enabled`, and camera lookup skips dormant entities. `getEntityByName`, `getEntityPosition`, `hasComponent`, and `getComponentData` resolve names through `scene.findEntity` and so read a dormant entity as absent — `getEntities()` is where its `active: false` entry shows up.

- [#219](https://github.com/marco-lepore/yage/pull/219) [`f1048ab`](https://github.com/marco-lepore/yage/commit/f1048ab756feee84e593609521c3a58fcfc1c1a7) Thanks [@marco-lepore](https://github.com/marco-lepore)! - `entity.handle()` gives a reference that expires with the entity's current life, so code holding on to an entity someone else retires can tell that it is gone. A pooled entity is reused, and a released member is alive with `isDestroyed` still `false`, so a plain stored reference silently follows the object into its next life — a turret keeps tracking what is now a different enemy.
  - `entity.handle()` returns an `EntityHandle<T>`, read through `.current`: the entity while that life lasts, `undefined` afterwards. `EntityHandle` is a type; `handle()` is the only way to make one.
  - `.current` means "the same life", not "active right now" — an entity switched off with `setActive(false)` still resolves.
  - A life ends on `destroy()`, on scene teardown, on every path that returns a pool member (`release`, `releaseAll`, a `forceAcquire` reclaim), and on `dispose()`, which destroys the members. A member's descendants end their lives with it.
  - `entity.generation` is the counter behind it: per entity, 0 to start, increased whenever a life ends. Compare it for equality — a destruction cascade can advance it more than once, so it does not count lives. It stays out of save and Inspector snapshots.
  - `handle()` on a pool member the pool is not lending out returns a handle that never resolves, and warns in dev builds — the caller only has a stale reference at that point.
  - Guidance: use a handle whenever pooled entities are involved; a plain reference is fine for entities that live as long as the scene, or when the code storing the reference also controls when the entity goes away.

- [#216](https://github.com/marco-lepore/yage/pull/216) [`4a5b3b6`](https://github.com/marco-lepore/yage/commit/4a5b3b639ddcbb285b6a4733b89d27bcee14c50c) Thanks [@marco-lepore](https://github.com/marco-lepore)! - `EntityPool` reuses a fixed group of entities instead of spawning and destroying one per shot. Members are built once and cycled by deactivation, so their physics bodies, display objects and component instances stay allocated between lives.
  - `new EntityPool(scene, Bullet, options)` with `acquire` / `forceAcquire` / `release` / `releaseAll` / `dispose`, and `size` / `leased` / `free` counters. Options: `prewarm`, `maxSize`, `reclaimPriority`, and the entity's `setup` params when its `setup()` requires them.
  - A pooled class declares `onAcquire(...)`, whose parameters become `acquire`'s arguments; `onRelease()` is optional. Both are hooks on `Entity`, and the pool's generic constraint rejects a class that declares no `onAcquire`.
  - Elastic by default: the pool grows and `acquire` returns the entity. With `maxSize` a saturated `acquire` returns `undefined` — and the return type widens to match — while `forceAcquire` reclaims the lowest-`reclaimPriority` member in flight, default oldest-acquired.
  - Pool members are built dormant, so they never join a query or fire an enable hook on the way in. Children a member's `setup()` spawns inherit that.
  - `entity.isPooled` marks a member so the save layer can skip it, and pools register with their scene: scene exit disposes them, and a disposed pool throws on `acquire`.
  - A pool owns its members' lifetimes. `entity.destroy()` on a member returns it to its pool rather than tearing it down, so a collision handler or update holding a plain `Entity` can retire it without a pool reference, and the same code works whether or not the entity is pooled. Destroying an entity that has a member below it detaches and returns that member. `isDestroyed` stays `false` for a released member, and only `dispose()` destroys members.
  - `Scene` exports `SetupParamTuple`, the `setup()` parameter tuple the spawn and pool signatures are derived from.

- [#207](https://github.com/marco-lepore/yage/pull/207) [`d459026`](https://github.com/marco-lepore/yage/commit/d4590265b9aa5297fb99d20b92bb5a2f19cac0c5) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Inspector improvements for verifying games headlessly: default component introspection, awaitable stepping, stall detection, and event-log control.
  - Component snapshots now include a component's public fields and getters even when it defines no `serialize()`. `inspector.getComponentData()` and `inspector.snapshot()` show live state by default instead of `null`.
  - Added `inspector.time.stepUntil(predicate, { maxFrames })` and `inspector.time.stepAsync(frames)` — awaitable stepping that lets async work such as scene transitions advance between frames while the clock is frozen. `stepUntil` throws if the predicate is not met within `maxFrames` (default 600).
  - Added `inspector.time.isAdvancing(withinMs)` — reports whether real frames are ticking, a stall signal distinct from `isFrozen()`.
  - Added `inspector.events.setEnabled(enabled)` and `inspector.events.isEnabled()` to turn Inspector event logging on or off at runtime; turning it off stops per-event allocation.
  - `inspector.snapshotScene(nameOrId)` now accepts a scene's name, not just its internal id, and `inspector.getSceneStack()` entries include the scene id.

### Patch Changes

- [#213](https://github.com/marco-lepore/yage/pull/213) [`f48983d`](https://github.com/marco-lepore/yage/commit/f48983dbb4e43c25b455ac3f96e7d8684266bbc3) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Remove the duplicate `scene-` prefix from Inspector snapshot IDs for scenes with multiple UI roots.

## 0.9.0

### Minor Changes

- [#201](https://github.com/marco-lepore/yage/pull/201) [`0574e44`](https://github.com/marco-lepore/yage/commit/0574e44d68df2568c57d0275aff139bddebb06da) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Make class-based entity spawning safe for addon-authored setup hooks.
  - Add `entityClassHasTrait()` for checking inherited traits before spawning an entity class.
  - Remove a class-spawned entity and its descendants immediately when its `setup()` method throws, then rethrow the original error.

- [#166](https://github.com/marco-lepore/yage/pull/166) [`3f7a367`](https://github.com/marco-lepore/yage/commit/3f7a367edc5af8d0d78e6e95bcc709bd8b77d783) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Add `Process.elapsed` — seconds accumulated from the dt the process is ticked with, so it reflects any time scaling applied by the caller. Does not advance while paused.

- [#153](https://github.com/marco-lepore/yage/pull/153) [`a5d7d53`](https://github.com/marco-lepore/yage/commit/a5d7d5370fb8db567f4ceb39934574ab5c37a174) Thanks [@marco-lepore](https://github.com/marco-lepore)! - `createList` / `s.list` accept an optional `keyBy` to look up items by a domain field in O(1). With it, `ReactiveList` exposes `findId(key)`, `getByKey(key)`, and `upsert(key, item)` — useful for inventories or registries keyed by something like an `itemId`. The key index is derived, so existing saves load unchanged.

- [#200](https://github.com/marco-lepore/yage/pull/200) [`22f8534`](https://github.com/marco-lepore/yage/commit/22f8534e8dbc9ef054c23a570ab851f8710db68f) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Allow `ProcessComponent` and `TimerEntity` to cancel and unregister an owned `ProcessSlot` by handle with `removeSlot()`.

- [#163](https://github.com/marco-lepore/yage/pull/163) [`da97f10`](https://github.com/marco-lepore/yage/commit/da97f10ba7cb7627f48efccf3bfe1836bfac3dbc) Thanks [@marco-lepore](https://github.com/marco-lepore)! - `RendererAdapter` gains an optional `visibleVirtualRect` — the on-screen region of virtual space clamped to the declared virtual rect, fresh per access. Renderer-agnostic screen-space overlays lay out against it instead of mapping canvas corners through `canvasToVirtual`: under letterbox fit the corners extend into the masked bars, where drawn content is clipped invisible while pointer input still lands. `RendererPlugin` already exposes the getter and now declares the adapter interface, so the member is compile-checked.

- [#192](https://github.com/marco-lepore/yage/pull/192) [`f6c2fa8`](https://github.com/marco-lepore/yage/commit/f6c2fa8e508620fb5356b8e4481a199115a73a45) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Snapshot restore order is now driven by a `restorePriority` static on each component class.
  - New `Component.restorePriority` static: on load, an entity's components are re-added in ascending priority (undeclared = 100, engine components reserve 0-99), so a component whose `onAdd()` reads a sibling can rely on lower-priority siblings being present. Subclasses inherit the base class's value unless they declare their own.
  - `Transform` declares priority 0 — it restores before every other component.

- [#191](https://github.com/marco-lepore/yage/pull/191) [`10d3ac5`](https://github.com/marco-lepore/yage/commit/10d3ac5ec3f3dca593f35728b175df3bfd073bb6) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Scene lifecycle signals: teardown gets full destroy semantics, and `onPause`/`onResume` fire on every effective pause transition.
  - Scene teardown (`pop`, `replace`, engine shutdown) now marks every entity destroyed before any component `onDestroy` runs, and emits `entity:destroyed` once per entity — including entities queued with `destroy()` but not yet flushed. Cached references and lifetime-tracking listeners see the same contract on both destroy paths.
  - After destruction — end-of-frame flush or scene teardown — `entity.scene` throws and `entity.tryScene` returns `null`. Component `onDestroy` hooks still see the scene; the entity detaches after component teardown.
  - `Scene.paused` is now an accessor: assigning it fires `onPause`/`onResume` when the effective pause state (`isPaused`) flips. Manual pauses, `autoPauseOnBlur`, and snapshot restore of a paused scene all reach the hooks; writes that don't change the effective state (repeated assignments, flips masked by a stack pause, pre-push writes) fire nothing. To start a scene paused, set `paused = true` before pushing it; writing `paused` from inside a lifecycle hook races the transition's pause diff and logs a dev-mode warning.

- [#189](https://github.com/marco-lepore/yage/pull/189) [`8a933db`](https://github.com/marco-lepore/yage/commit/8a933db95eedb908ad98e95631d5022fe1e0ef28) Thanks [@marco-lepore](https://github.com/marco-lepore)! - `SceneTime`: per-scene arbitration for time effects — hitstop, slow motion, bullet time, freeze frames.
  - New per-scene `SceneTime` service under the scene-scoped `SceneTimeKey`, registered by the engine for every scene. `scaleBy(factor, { for?, key?, excludeUpdates?, label? })` and `freezeFor(duration, { key?, label? })` return idempotent `TimeEffectHandle`s. Each `key` is a channel: within a channel the latest active request wins (older still-active entries apply again when it ends); across channels winners multiply; freeze is a ×0 factor. `scene.timeScale` stays the game's persistent knob and is never written by the service: `effectiveScale = scene.timeScale × channel winners`.
  - Component updates and `ProcessComponent` ticks run under the per-entity `effectiveScaleForUpdates(entity)`, so `excludeUpdates` keeps chosen entities (e.g. a bullet-time caster) at full speed; `entity.timeScale` composes on top and is never written. Scene-pool processes run at the full `effectiveScale`.
  - Request durations age on raw frame time at the start of each frame and hold while the scene is stack-paused; all requests release on scene exit, and effects are transient across save/load.
  - `Scene.tryResolveScoped(key)` is public: read a scene-scoped service without engine-scope fallback.
  - Inspector scene snapshots gain `effectiveTimeScale` and `frozen`.

- [#159](https://github.com/marco-lepore/yage/pull/159) [`9b637bc`](https://github.com/marco-lepore/yage/commit/9b637bcd832476a6c47eb4dacb8cf33e9c5139b0) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Change the engine time unit from milliseconds to seconds.

  `Component.update(dt)` / `fixedUpdate(dt)` now receive seconds (~0.0167 at 60fps) instead of milliseconds. `EngineConfig.fixedTimestep` defaults to `1/60` and is expressed in seconds. All duration-based APIs follow: `Process.delay`, `ProcessSlot`/`ProcessComponent.slot` durations, `Tween`/`Sequence.wait`/`Tween.stagger` step, `KeyframeTrack` keyframe `time`, `LoadingScene.minDuration`, scene-transition durations (`fade`/`flash`/`crossFade`/`iris`/`irisReveal`/`chessboard`/`slidePush`), `CameraComponent.shake`/`zoomTo`, `AnimationController.playOneShot`, and effect durations/fades (`hitFlash`, `shockwave`, `fadeIn`/`fadeOut`) are all in seconds.

  Migration: drop any `dt / 1000` conversion in your `update`/`fixedUpdate` code, and pass durations in seconds (e.g. `300` ms becomes `0.3`).

- [#154](https://github.com/marco-lepore/yage/pull/154) [`9b02d02`](https://github.com/marco-lepore/yage/commit/9b02d024fe54ea30efef01a109387b839266b791) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Omitting a required `setup()` field in `scene.spawn(Class, params)` or `entity.spawnChild(name, Class, params)` reports the missing field by name (`Property 'X' is missing`) instead of a confusing `SpawnOptions` error.

  The class form derives its params slot from the `setup` parameter itself: a required parameter makes the params argument required (`spawn(Class)` is a type error even when the parameter object's fields are all optional), and the params slot only accepts the setup param type — a `SpawnOptions`-shaped literal is no longer silently accepted where params belong.

- [#172](https://github.com/marco-lepore/yage/pull/172) [`8d061c5`](https://github.com/marco-lepore/yage/commit/8d061c54eb0bbf3aed75b2b943fef1affdce7667) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Fixes a `useQuery` leak in `@yagejs/ui-react`: every mounted component registered a live query in the engine-wide `QueryCache` with no way to release it.
  - `QueryCache` gains `unregister(result)` to stop a registered query from receiving further `onComponentAdded`/`onComponentRemoved` updates. A second call (or a result that was never registered) is a no-op. Queries registered once at system-install time (`DisplaySystem`, `UILayoutSystem`) are engine-lifetime by design and are unaffected.

### Patch Changes

- [#194](https://github.com/marco-lepore/yage/pull/194) [`8156b6d`](https://github.com/marco-lepore/yage/commit/8156b6dcc8429b738c3efeb949fafd1cce245330) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Rename the UI element/Component split so the `UI*` prefix uniformly means "renderable UIElement".
  - The Inspector's UI-tree snapshot recognizes the renamed root component: it matches components named `UISurface` with a `root` element (previously `UIPanel` with `_node`) and emits `entity-<id>:UISurface:<i>` node ids.

## 0.8.0

### Minor Changes

- [#121](https://github.com/marco-lepore/yage/pull/121) [`62da81f`](https://github.com/marco-lepore/yage/commit/62da81f67076fccaff3a8af6c805dd919c6a687f) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Reference-count shared assets so a font or texture held by more than one owner survives until the last release.
  - `AssetManager` now reference-counts loads by `type:path`. Every `loadAll` adds a reference — including for already-cached handles — and `unload` invokes the loader's `unload` (and drops the cache entry) only when the last reference is released; earlier calls just decrement. Two scenes preloading the same asset no longer tear it out from under each other on the first `unload`. `clear` still frees everything outright, ignoring counts. Behaviour is unchanged for an asset loaded once.

- [#112](https://github.com/marco-lepore/yage/pull/112) [`8e2ab0b`](https://github.com/marco-lepore/yage/commit/8e2ab0b301748c2ac5f3d90224d3a2cc92393865) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Add a per-entity `timeScale` multiplier (closes [#92](https://github.com/marco-lepore/yage/issues/92)).
  - `Entity.timeScale` (default `1`) scales the delta time the engine feeds an
    entity's components: `dt * scene.timeScale * entity.timeScale`. It composes
    on top of the scene's `timeScale`, so `0` freezes a single entity while the
    scene keeps running and `2` runs it at double speed.
  - Applies to component `update()` / `fixedUpdate()`
    (`ComponentUpdateSystem`), the entity's `ProcessComponent` tween tick
    (`ProcessSystem` — scene-scoped processes stay scene-only), and the entity's
    particle emitters (`ParticleSystem`).
  - Physics is deliberately carved out: a scene shares one Rapier world stepped
    once per (scene-scaled) fixed tick, so a rigid body cannot be individually
    time-scaled. Use `scene.timeScale`, a kinematic body, or manual velocity
    scaling for per-body time control.
  - `entity.timeScale` is captured and restored by the save snapshot (omitted
    from the snapshot when left at the default to keep saves compact).

- [#114](https://github.com/marco-lepore/yage/pull/114) [`555a868`](https://github.com/marco-lepore/yage/commit/555a86888ec3aedca42587fab7eb3ec5f0c6eeb8) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Add a derived rendered-geometry / visibility facet to the Inspector snapshot, wired through a generic facet-contributor seam so `@yagejs/core` stays renderer-agnostic.
  - `@yagejs/core`: the Inspector gains a generic facet seam — `registerFacetContributor()` lets a plugin attach a namespaced facet (`InspectorFacetContributor`) to component and entity snapshots, surfaced under an open `facets?: InspectorFacets` map on `WorldEntitySnapshot` and `ComponentStateSnapshot`. Core knows nothing about rendering: it just invokes each registered contributor per component (tolerating an absent or throwing hook), lets the contributor pick an entity-level facet, attaches results under their namespace, and keeps everything out of `serialize()`. This mirrors the contributor pattern already used by `DebugContributor` and save's `SnapshotContributor`. No Pixi or renderer concept leaks into core.
  - `@yagejs/renderer`: now owns the render facet end-to-end. Exports `RenderFacetSnapshot<Extra>` (moved out of core) and a `RenderFacetContributor` that `RendererPlugin` registers with the Inspector on install (removed on teardown). The contributor duck-types `inspectRender()` off each graphical component and surfaces the first painted component at the entity level. `SpriteComponent`, `AnimatedSpriteComponent`, `GraphicsComponent`, `TextComponent`, and `SplitTextComponent` expose `inspectRender()` — a compute-on-demand, read-only method deriving the live display object's world-space bounds and visibility from `getLocalBounds()` (leaving the scene graph's cached transforms untouched). `SplitTextComponent` additionally reports per-glyph visibility (`glyphs`) and the visible substring (`visibleText`), so a typewriter reveal is observable from the public Inspector API. Read the facet at `snapshot.entities[].facets?.render` / `component.facets?.render`; `bounds` are world-space pixels measured from the geometry itself (a sized-but-hidden object still reports its real box; `null` only for genuinely empty/zero-area geometry, with `visible` carrying the hidden/shown state).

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

### Patch Changes

- [#103](https://github.com/marco-lepore/yage/pull/103) [`face78b`](https://github.com/marco-lepore/yage/commit/face78ba63f9ef6eb52d8a677fc1d8b1457212e6) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Fix a one-frame flash of the outgoing scene at the end of a `pop`/`replace` transition.
  - Tear the outgoing scene down inside the transition's finalize step so the stack is in its post-mutation shape before `scene:transition:ended` is emitted. End-of-transition listeners (e.g. the renderer's visibility recompute) now see the settled stack instead of the stale pre-teardown one.
  - For a transitioned `pop`/`replace`, the stack-mutation event (`scene:popped` / `scene:replaced`) now fires just before `scene:transition:ended` rather than just after. `isTransitioning` is still `true` when it fires.

- [#95](https://github.com/marco-lepore/yage/pull/95) [`4627c80`](https://github.com/marco-lepore/yage/commit/4627c80e409226ff58c2214c2e1bb76e9e1d769f) Thanks [@marco-lepore](https://github.com/marco-lepore)! - `Scene.service()` and the new `Scene.use()` are now scope-aware, so a scene can resolve its own scene-scoped services (e.g. `SceneRenderTreeKey`, `PhysicsWorldKey`) directly.
  - Added `Scene.use(key)`, mirroring `Component.use`: scene scope is checked first, then engine scope. Previously `Scene.service()` resolved only against the engine context, so scene-scoped keys were unreachable from `onEnter` and game code had to fall back to the near-identical provider key.
  - A scene-scoped key that resolves only at engine scope now logs a warning (likely a plugin missing its `beforeEnter` registration), and an unresolved scene-scoped key throws a named, actionable error instead of failing opaquely.
  - `Scene.service()` delegates to `use()` for lazy field-initializer resolution. Note the proxy caches its first resolved value: prefer `use()` inside `onEnter()` for scene-scoped keys, since a cached value would go stale across scene exit/re-entry.

## 0.7.0

### Minor Changes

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

- [#67](https://github.com/marco-lepore/yage/pull/67) [`a6dda59`](https://github.com/marco-lepore/yage/commit/a6dda59d9328666980c17c937f1ec7bd023efc40) Thanks [@marco-lepore](https://github.com/marco-lepore)! - `Scene.emit` + public `Scene.registerScoped`.
  - New `Scene.emit<T>(token, data)` is symmetric to `Entity.emit` — dispatches to scene-level `on` handlers with no entity source. Scene handlers receive `(data, entity?)` where `entity` is `undefined` for scene-emitted events and the source `Entity` for bubbled ones. `Component.listenScene` was updated to mirror the optional `entity` parameter.
  - `Scene.registerScoped(key, value)` is now public. Plugins and game code can attach scene-scoped services that resolve via `Component.use(key)`; they're auto-cleared after scene exit (after plugin `afterExit` hooks see them). The underscore-prefixed `_registerScoped` is kept as an internal alias.

- [#76](https://github.com/marco-lepore/yage/pull/76) [`7ca5050`](https://github.com/marco-lepore/yage/commit/7ca5050d91479121039af5e4898fc0c220e8d7c3) Thanks [@marco-lepore](https://github.com/marco-lepore)! - State layer redesign: `create*` factories, three orthogonal contracts, and id/version moved to the save call site.

  The registry-based `define*` API (per-primitive `id`, baked-in `version`/`migrate`, a global store registry) is replaced by plain factories with no ambient state. The persistence vocabulary is pulled out of the state primitives and into the `@yagejs/save` call site.

  **Three contracts.** Every state factory in `@yagejs/core` returns a value implementing all three; each shape also carries a `[STATE_KIND]` symbol brand, and `useStore` dispatches on the brand instead of duck-typing on method names:

  ```ts
  interface Reactive {
    subscribe(fn: () => void): () => void;
  }
  interface Serializable<TEnc> {
    serialize(): TEnc;
    hydrate(raw: TEnc): void;
  }
  interface Resettable {
    reset(): void;
  }
  ```

  **Factories.** One factory per shape — `createValue`, `createCounter`, `createRecord`, `createMap`, `createSet`, `createList`, and the compound `createStore`. No registry, no per-primitive `id`, no per-primitive `version` / `migrate`:

  ```ts
  import { createStore, createRecord } from "@yagejs/core";

  const game = createStore((s) => ({
    inventory: s.map<string, number>(),
    gold: s.counter({ default: 0 }),
    day: s.value<number>({ default: 1 }),
  }));
  const settings = createRecord<Settings>({
    default: () => ({ music: 0.8, sfx: 1.0 }),
  });
  ```

  `createStore` is the primary surface: one save target, many typed leaves built via `s.value` / `s.counter` / `s.record` / `s.map` / `s.set` / `s.list`. Its `subscribe` aggregates leaf changes so `save.autoPersist` debounces N rapid leaf mutations into one write.

  **Save methods take `(id, thing, opts?)`.** Id and version live at the call site, not on the primitive:

  ```ts
  await save.persist("game", game, { version: 1 });
  await save.restore("game", game, {
    version: 2,
    migrate: (old) => migrateV1ToV2(old as V1),
  });
  await save.saveSlot("game", "manual-1", game, {
    metadata: {
      /* … */
    },
  });
  save.autoPersist("settings", settings);
  ```

  `StoreVersionTooNewError` and `StoreMigrationMissingError` moved from `@yagejs/core` to `@yagejs/save`.

  **`useStore` widens to all `Reactive*` shapes, including compound** (`@yagejs/ui-react`). Same name; one overload per shape plus a selector escape hatch that receives the reactive source itself:

  ```ts
  useStore(record); useStore(counter); useStore(map); useStore(set);
  useStore(list);   useStore(value);   useStore(compound);
  useStore(source, (src) => src.get().score, isEqual?);
  ```

  **Additions over 0.6.0.** `createValue` / `s.value` and `createList` / `s.list` (new shapes); the compound `createStore`; `ReactiveCounter.clamp(value, min, max)`; `entries()` on maps and `values()` on sets now return arrays (were iterators) so React can read them repeatedly without re-iterating.

  **Breaking changes.**
  - All factories renamed `define*` → `create*`. `defineStore<T>(id, opts)` (the old object-record factory) → `createRecord<T>(opts)`; `defineCounter` / `defineMap` / `defineSet` → `createCounter` / `createMap` / `createSet`, with the per-primitive `id` removed.
  - `PersistentLike` and every `Persistent*` type are gone — replaced by `Reactive*` + `Serializable<T>`. `createRecord`'s return type is now a `Reactive*` shape (`ReactiveRecord<T>`), not `PersistentStore<T>`.
  - `PersistentMap.remove` / `PersistentSet.remove` → `.delete` (matches JS-stdlib `Map`/`Set`).
  - The factory default option renamed `defaults` → `default` and now accepts a value or a factory (`default: T | (() => T)`, was `defaults: () => T`). Passing the old `defaults` key is silently ignored and you get the zero/empty default instead — grep call sites, this one fails without a type error in loosely-typed setups.
  - `createAtom` removed — use `createValue`.
  - `@yagejs/ui-react`'s old single-record `createStore` removed — use `createRecord` from `@yagejs/core`.
  - `save.restoreAll` removed — use `Promise.all([save.restore(...), …])`.
  - `_resetAllStoresForTesting` / `_clearStoreRegistryForTesting` removed — there is no registry; construct fresh primitives per test.
  - `useStore`'s selector receives the reactive source, not a snapshot — record selectors that used `(s) => s.score` are now `(src) => src.get().score`.

  **Migration from 0.6.0.** Rename the factory call (`defineStore("id", opts)` → `createRecord(opts)`, `defineCounter("id", opts)` → `createCounter(opts)`, etc.) and move the `id` plus any `version` / `migrate` onto the matching `save.autoPersist` / `save.restore` / `save.persist` call. Group related primitives under one `createStore((s) => …)` when they share a save target. Swap the `defaults:` option key for `default:`, `.remove(` → `.delete(` on map/set, `createAtom` → `createValue`, and any `@yagejs/ui-react` `createStore` import for `createRecord` from `@yagejs/core`.

## 0.6.0

### Minor Changes

- [#56](https://github.com/marco-lepore/yage/pull/56) [`1126143`](https://github.com/marco-lepore/yage/commit/11261436719fed28472cec3143281632f082add5) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Add opt-in stable entity identity. Pass `{ key }` as the trailing arg to `scene.spawn(...)` or `entity.spawnChild(...)` to register a per-scene identity key, then look the entity up via `scene.findByKey(key)`. Use `entity.requireKey()` inside component `setup()` when the component depends on identity (e.g. reading from a `defineSet<string>` keyed by entity id).

  The index is lazy (zero cost when unused), per-scene, hides destroyed entities, and clears on scene teardown. Duplicate keys throw at spawn time without leaving an orphan entity. Identity is independent of `@yagejs/save` — it's a primitive game code threads through stores when state should persist.

- [#55](https://github.com/marco-lepore/yage/pull/55) [`e4d8823`](https://github.com/marco-lepore/yage/commit/e4d882380e37a02c8fd259c5019c576a46f9aa89) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Typed reactive stores in core + a new Save IO instance built on them; snapshot system renamed to free the `Save*` namespace.
  - New `core/src/state` module: `Atom<T>` (signal-shaped reactive cell), `Store<T>` (object-shaped, shallow-merge, frozen snapshots), and persistent variants `defineStore<T>` / `defineSet<K>` / `defineMap<K, V>` / `defineCounter` with id, version, migrate, codec, serialize, hydrate.
  - Codec primitives: `Codec<T>`, `jsonCodec`, `setCodec`, `mapCodec`, `dateCodec`.
  - Explicit migration errors: `StoreVersionTooNewError`, `StoreMigrationMissingError`.
  - Internal store registry + `_resetAllStoresForTesting` / `_clearStoreRegistryForTesting` test helpers.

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

- [#49](https://github.com/marco-lepore/yage/pull/49) [`bc3790d`](https://github.com/marco-lepore/yage/commit/bc3790dc4c31c42c4821cd275a9376a0830bb0db) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Real gamepad polling, analog sticks/triggers, and `listenForNextKey` support across devices.
  - `Inspector.input.gamepadButton(code, pressed)` and `gamepadAxis(side, value)` now take string identifiers (gamepad code / `GamepadAxisKey`) instead of numeric indices, matching the new `@yagejs/input` API and avoiding the W3C-mapping leak into the public Inspector surface.
  - `InputStateSnapshot.gamepad` updated: `buttons` is now `string[]` (gamepad codes) and `axes` is now `Array<{ key: string; value: number }>` (key format `${padIndex}:${axisName}`), matching what the new `InputManager.snapshotState()` returns.

- [#52](https://github.com/marco-lepore/yage/pull/52) [`d998fc1`](https://github.com/marco-lepore/yage/commit/d998fc16746ee56ff3cad22a5fdf77b2ac19800b) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Input ergonomics: frame-deferred action edges, pointer/wheel consume primitives, listener parity, and UI auto-consume via the renderer's hit-test fallback.
  - New cross-package consume registry: `markPointerConsumeContainer(c)`, `unmarkPointerConsumeContainer(c)`, `isPointerConsumeContainer(c)` over a module-level `WeakSet`. Used by `@yagejs/ui`, `@yagejs/ui-react`, and `@yagejs/renderer` (sprite opt-in) to flag display containers as UI-input surfaces; `@yagejs/input`'s drain step queries the renderer's `hitTestUI(x, y)` to auto-claim pointer presses landing on any marked container.
  - `RendererAdapter` interface gains an optional `hitTestUI?(x, y): boolean` for renderer implementations to expose a virtual-space hit test. The canonical `@yagejs/renderer` implements it; foreign renderers can omit and the input-side fallback is a no-op.

- [#51](https://github.com/marco-lepore/yage/pull/51) [`114d246`](https://github.com/marco-lepore/yage/commit/114d246820a88e68841a4f9cec2167c188269970) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Multi-pointer / touch support across the input layer.
  - New per-pointer state keyed by `pointerId`: every active mouse, pen, or finger gets its own tracked entry. `getPointers(): readonly PointerInfo[]` and `getPointer(id): PointerInfo | undefined` expose them; `PointerInfo` carries `{ id, screenPos, type, isPrimary, buttons, isDown }`.
  - `pointerType` (`"mouse" | "pen" | "touch"`) is now exposed on every tracked pointer so games can branch on input class (e.g. show or hide a hover indicator).
  - Per-pointer event hooks: `onPointerDown(fn)` / `onPointerUp(fn)` / `onPointerMove(fn)` each return a disposer. Up listeners also fire on `pointercancel`, so gesture-tracking code does not need to special-case it.
  - `MouseLeft` / `MouseMiddle` / `MouseRight` action codes now use any-pointer aggregation (mirrors the Tier 1 gamepad fix): two simultaneous pointers holding button 0 emit one down edge and one up edge, never spurious duplicates.
  - The singular `getPointerPosition()`, `getPointerScreenPosition()`, and `isPointerDown()` continue to report the **primary** pointer (the one the browser flagged `isPrimary`), so existing single-pointer call sites keep working unchanged. `isPointerDown()` now reflects "primary pointer has any of buttons 0/1/2 held" — buttons 3+ no longer set it.
  - Synthetic injection (`firePointerMove` / `firePointerDown` / `firePointerUp`) gains an optional second `opts?: { id?, type?, isPrimary? }` argument for driving non-primary or touch pointers in tests. Existing zero-arg / single-arg calls keep their previous semantics.
  - `InputStateSnapshot` (from `@yagejs/core`) now exposes a `pointers: PointerSnapshot[]` array next to `mouse`. `mouse` is preserved as a primary-pointer mirror for back-compat with existing inspector tooling.
  - `pointercancel` now drops the cancelled pointer entirely and releases the aggregate `MouseLeft`/`Middle`/`Right` edges it was holding — replaces the previous "clear all pointer buttons" handling, which over-cleared when only one of multiple touches was cancelled.

## 0.4.0

### Minor Changes

- [#45](https://github.com/marco-lepore/yage/pull/45) [`0711684`](https://github.com/marco-lepore/yage/commit/0711684b642da76cd29bf250eccc646d89360805) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Inspector deterministic test mode and per-package serialization plumbing for `Inspector.snapshot()`.
  - New `Inspector` capabilities: full deterministic state via `snapshot()` / `snapshotJSON()` (stable-sorted), per-scene snapshots via `snapshotScene()`, recorded event log (`events.getLog()` / `clearLog()` / `setCapacity()` / `waitFor(pattern, { withinFrames, source })`), synthetic-input drivers (`input.keyDown`/`Up`, `mouseMove`/`Down`/`Up`, `gamepadButton`/`Axis`, `tap`/`hold`/`fireAction`), manual frame stepping (`time.freeze`/`thaw`/`step`/`setDelta`/`isFrozen`), seed control (`setSeed`, `createSceneRandom`), and PNG capture (`capture.png`/`dataURL`/`pngBase64`).
  - Generic `addExtension(namespace, api)` / `getExtension<T>(namespace)` / `removeExtension(namespace)` so plugins can publish optional inspector helpers under their own namespace; extensions are cleared on `dispose()`.
  - New deterministic RNG: `RandomService` (interface), `RandomKey` (scene-scoped service), `createRandomService(seed?)`, `globalRandom`, `normalizeSeed`, `createDefaultRandomSeed`. `setSeed` is intentionally off the public interface — game code can't reset a shared per-scene RNG mid-frame; only the Inspector reseeds via the internal subtype.
  - New types exported from `index.ts`: `EngineSnapshot`, `WorldSceneSnapshot`, `WorldEntitySnapshot`, `ComponentStateSnapshot`, `UITreeSnapshot`, `UINodeSnapshot`, `PhysicsSnapshot`, `CameraSnapshot`, `InputStateSnapshot`, `EventLogEntry`, `InspectorTimeController`, `RandomService`.
  - Scene-scoped DI now resolves `RandomKey` automatically when the engine starts; `Scene._setEntityEventObserver(...)` exposes a tooling-only entity-event tap consumed by the inspector log.
  - Breaking: `EngineSnapshot.frameCount` removed (use `frame`). `RandomService` no longer exposes `setSeed` publicly (use `Inspector.setSeed`).

## 0.3.0

### Minor Changes

- [#35](https://github.com/marco-lepore/yage/pull/35) [`69f8449`](https://github.com/marco-lepore/yage/commit/69f844942d1596228a6ed50a37ec8e6f1d821353) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Add `SceneManager.autoPauseOnBlur` — opt-in automatic scene pause on tab hide/show.
  - New flag on `SceneManager` (default `false`). When enabled, pauses every scene in `activeScenes` on `document.hidden === true` and restores only those scenes on return — user-paused scenes (manual `scene.paused = true` or `pauseBelow` cascade) are never touched. Toggling the flag off mid-blur unpauses immediately.
  - `SceneManager` attaches its own `visibilitychange` listener in `_setContext` and tears it down in `_destroy`. Guarded for non-browser environments.

- [#33](https://github.com/marco-lepore/yage/pull/33) [`60d2067`](https://github.com/marco-lepore/yage/commit/60d20671e31230f5fcef127203efb127bdfedf92) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Add common math and vector helpers: angle interpolation, inverse lerp, ping-pong, smooth damp, and `Vec2.moveTowards`.

- [#36](https://github.com/marco-lepore/yage/pull/36) [`b3ed554`](https://github.com/marco-lepore/yage/commit/b3ed554e7cc60c1583a5379311fbf9e47ec373cb) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Add `RendererAdapterKey` — a cross-package contract for "something that owns
  a canvas and can map canvas-relative CSS pixels into virtual-space pixels".
  The canonical `@yagejs/renderer` plugin registers itself under this key, and
  `@yagejs/input` resolves it automatically so pointer events target the
  correct canvas and coordinates route through `canvasToVirtual` out of the
  box. Foreign renderers can implement `RendererAdapter` and register under
  the same key to integrate with `@yagejs/input` without pulling in
  `@yagejs/renderer`.

  New exports: `RendererAdapterKey`, `RendererAdapter`.

## 0.2.0

### Minor Changes

- [#29](https://github.com/marco-lepore/yage/pull/29) [`7c0ced1`](https://github.com/marco-lepore/yage/commit/7c0ced138305b55473b98bf3302ff6a21e8860df) Thanks [@marco-lepore](https://github.com/marco-lepore)! - `Entity.scene` and `Entity.spawnChild` — cleaner entity composition.

  **`Entity.scene` now throws when the entity is detached** (was: returned `Scene | null`). Inside lifecycle code (`setup`, component `onAdd` / `update`, event handlers on an attached entity) the scene is always non-null by construction, so the previous nullable return type forced noisy `!` / `?.` at every callsite. The throwing variant mirrors what `Component.scene` already did and removes that noise.

  A new **`Entity.tryScene`** getter preserves the nullable return for the rare case where defensive null-awareness is genuinely needed (systems iterating a query result that may include entities mid-destroy, etc.). Migration for the handful of callsites that relied on the nullable return is a one-liner rename.

  **`Entity.spawnChild` collapses** the common two-step "spawn an entity in the scene, then parent it" dance into one call, mirroring `Scene.spawn`'s overload shape. Three forms:

  ```ts
  // 1. With an Entity subclass (optionally with setup params)
  this.spawnChild("body", EnemyBody, { color: 0xff6b6b });

  // 2. With a Blueprint (optionally with params)
  this.spawnChild("tag", Nameplate, { label: "Grunt" });

  // 3. Anonymous — no factory, just a named slot
  const ui = parent.spawnChild("ui");
  // ui.name === "ui"  (child-map key doubles as entity name)
  ```

  Use the anonymous form when you want an empty child to compose components onto imperatively without declaring an Entity subclass. Returns the spawned child for chaining. Throws if the parent is detached (same policy as the new `scene` getter) and validates name uniqueness before spawning so a duplicate-name error leaves no orphan in `scene.entities`.

- [#26](https://github.com/marco-lepore/yage/pull/26) [`fc717ba`](https://github.com/marco-lepore/yage/commit/fc717bac2bc530a2c396da604d614f762d272232) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Add `LoadingScene` — orchestration base class for loading screens.
  - Preloads `target.preload` through the engine's `AssetManager`, emits `scene:loading:progress` and `scene:loading:done` on the event bus, and hands off to `target` via `scenes.replace` (optionally through a `SceneTransition`).
  - Loading is kicked off by calling `this.startLoading()` — usually at the end of `onEnter` after spawning the loading UI. Deferring the call gates the start of the load on a title screen, intro animation, or "press any key to start" without any extra flag.
  - `target` accepts a `Scene` instance or a factory `() => Scene`.
  - `minDuration` (ms) keeps the loading scene on screen long enough to avoid flicker on cached loads.
  - `autoContinue` (default `true`) can be set `false` to gate the handoff behind a manual `scene.continue()` call — enables "press any key to continue" flows.
  - `progress` getter (0 → 1) for ad-hoc reads; primary consumption is via the new bus events.
  - `onLoadError` hook for retry / error UIs. The scene stays mounted on failure; call `startLoading()` from the hook to retry, or leave the default (error logged via the engine logger, scene remains in a failed state).
  - Extends `EngineEvents` with `scene:loading:progress` and `scene:loading:done` event keys.

  LoadingScene does not render; spawn an entity in `onEnter` (the default is `LoadingSceneProgressBar` in `@yagejs/ui`) or any component that subscribes to the loading events.

- [#20](https://github.com/marco-lepore/yage/pull/20) [`6143e03`](https://github.com/marco-lepore/yage/commit/6143e0346820dd74d78b1d345ac4ebc5e4294769) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Add scene-scoped DI and generic scene hooks.
  - `ServiceKey` now accepts a `{ scope: "scene" }` option. Scene-scoped services are registered per-scene (via `beforeEnter` hooks) and automatically cleared when the scene exits.
  - New `SceneHooks` interface (`beforeEnter` / `afterExit`) and `engine.registerSceneHooks(hooks)` API for plugins to set up and tear down per-scene state.
  - `Component.use(key)` resolves scene-scoped keys against the active scene's service map automatically.

- [#22](https://github.com/marco-lepore/yage/pull/22) [`083b05b`](https://github.com/marco-lepore/yage/commit/083b05bd9c9557ef32b9b82939e792983c4a5f9b) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Add scene transition system with push/pop/replace support, and rework the scene-manager cancellation story.

  **Breaking:**
  - `SceneManager.pop()` now returns `Promise<Scene | undefined>` (was synchronous).
  - `SceneManager.clear()` is replaced by `SceneManager.popAll()`. `popAll` is async and queued — it waits for any in-flight transition and pending ops to drain, then pops every scene top-to-bottom. It does **not** cancel in-flight work (the previous `clear()` did). `Engine.destroy()` keeps a synchronous teardown path via an internal helper.
  - New `SceneTransition` contract: `begin` / `tick` / `end` lifecycle with `SceneTransitionContext`.
  - `SceneManager.push()`, `.pop()`, `.replace()` accept `{ transition }` option.
  - `Scene.defaultTransition` — per-scene default used when no call-site transition is provided.
  - `Scene.isTransitioning` / `SceneManager.isTransitioning` reflect active transition state.
  - New events: `scene:transition:started`, `scene:transition:ended`. Both carry `{ kind, fromScene, toScene }` (scenes may be `undefined`).
  - Concurrent scene ops queue via `_pendingChain`. Reentrant calls from scene lifecycle hooks throw with a message pointing to `queueMicrotask` / component `update()` as the right place to defer.
  - `Plugin.onStart` is typed `void | Promise<void>` — `Engine.start()` already awaited it; the type now matches.
  - `SceneManager` rejects non-finite transition durations (NaN/Infinity) at the orchestration layer instead of looping forever in `_tickTransition`.
  - Core ships the contract + orchestration only; concrete transitions live in `@yagejs/renderer`.
