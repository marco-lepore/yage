# @yagejs/input

## 0.13.0

### Minor Changes

- [#517](https://github.com/marco-lepore/yage/pull/517) [`733bcda`](https://github.com/marco-lepore/yage/commit/733bcdabafcd32c2fd56cb48de884475df201282) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Pointer world positions use the scene's camera with no setup. `getPointerPosition()`, `tryGetPointerPosition()` and `PointerPressInfo.worldPos` go through the primary camera of the topmost scene on the stack that has an enabled camera, paused or not, so a HUD overlay or a pause menu without a camera of its own reads through the level's camera under it.
  - **Behaviour change:** a game that spawns a `CameraEntity` but never called `input.setCamera` now reads world coordinates from these APIs instead of screen coordinates. A scene that called `setCamera(cam)` in `onEnter` and `clearCamera()` in `onExit` gets the same camera without those calls while it is the topmost scene with a camera, including while a pause menu covers it.
  - `input.setCamera(camera)` is now an override for a projection of your own, kept until `input.clearCamera()`, which returns to the default camera.
  - `@yagejs/renderer`: one rule picks a scene's primary camera: the effectively enabled camera with the highest `priority`, and among equal priorities the one whose entity was created last. `primaryCamera(cameras)` and `compareCameras(a, b)` are exported, and `RendererPlugin.pointerCamera()` returns the pointer camera.
  - **Behaviour change (renderer, lighting):** cameras on shared layers are applied in that order, and lighting renders with that camera. Among equal priorities the newest camera entity now wins, where it used to depend on query order, which changed when an entity was deactivated and reactivated.
  - `@yagejs/core`: `RendererAdapter` gains an optional `pointerCamera()` and exports `RendererPointerCamera`; input's `CameraLike` is now an alias of it.

- [#487](https://github.com/marco-lepore/yage/pull/487) [`8d7bbc4`](https://github.com/marco-lepore/yage/commit/8d7bbc4312ce3c73cf14b8d0b894846d8e745623) Thanks [@marco-lepore](https://github.com/marco-lepore)! - `InputManager.rearm(action)` restarts an action's hold-to-repeat schedule from now. Repeats from `isJustPressed(action, { repeat: true })` count from the start of the hold, so a key held into a new context (the key that opened a menu) repeated in it at once; after `rearm` the next repeat comes after `repeatDelay` again. It affects every reader of that action on every clock, adds or removes no press edge, and leaves `getHoldDuration` and `isJustHeldFor` unchanged. An action that is not in the action map throws.

- [#508](https://github.com/marco-lepore/yage/pull/508) [`f6e53fc`](https://github.com/marco-lepore/yage/commit/f6e53fc9d973de25778701f3a524417dd6f03663) Thanks [@marco-lepore](https://github.com/marco-lepore)! - A synthetic input edge injected during a frame now reaches every reader. Until now `fireAction`, `firePointerDown` and the other `fire*` helpers applied at once and were cleared at the end of the frame, so a reader that had already run that frame (an entity updated earlier, a HUD in another scene) never saw the press.
  - **Behaviour change:** `fireKeyDown/Up`, `firePointerMove/Down/Up`, `fireWheel`, `fireGamepadButton`, `fireGamepadAxis` (the value and a trigger's button edge together), `fireAction`, and an action source's `setHeld` / `releaseAll` called after the frame's input poll are queued with the browser's events and apply at the next poll: every reader sees the edge in the next frame, and `onAction` and the other listeners fire then. Called before the poll (between frames, from an inspector probe or test, or on a manager with no `InputPlugin`) they still apply at once, unless an earlier synthetic change is still queued: then they queue behind it, so a release cannot overtake its press. Invalid arguments still throw at the call, and pointer options are copied at the call.
  - A focus loss (window blur, hidden page, inactive host) drops queued synthetic key, gamepad and pointer changes, as it releases their held state, and resets synthetic `fireGamepadAxis` values to zero (they used to survive it); `clearPointerButtons()` drops queued synthetic pointer changes. Queued action pulses, action-source changes and wheel edges remain.
  - **Behaviour change:** a `fireAction` pulse reads as `isPressed` in one fixed step from fixed-step code, matching `isJustPressed`, instead of in every fixed step of the frame.

- [#483](https://github.com/marco-lepore/yage/pull/483) [`1aba5d8`](https://github.com/marco-lepore/yage/commit/1aba5d885ef7c53d8c2d21c70e6aa4e79a2ecafa) Thanks [@marco-lepore](https://github.com/marco-lepore)! - `InputManager.tryGetPointerPosition()` and `tryGetPointerScreenPosition()` return the primary pointer's position, or `undefined` when no pointer is tracked. `getPointerPosition()` and `getPointerScreenPosition()` still return `Vec2.ZERO` in that case, which reads as a cursor in the top-left corner during keyboard, gamepad or between-touches play.
  - Both take `PointerPositionOptions`: `{ consumed: "exclude" }` leaves claimed pointers out (`consumePointer`, UI, virtual controls) and reads the pointer that would be primary without them, so a finger holding an on-screen button does not move the aim. A mouse whose press is claimed reads as absent until its button is released. The default, `"include"`, matches the existing getters. Any other value throws.
  - `getPointerPresses()` now throws for a `consumed` value other than `"exclude"`, `"include"` or `"only"`; it used to treat an unknown value like `"include"`.
  - The doc comments on the pointer getters point tap-driven code to `getPointerPresses()`.

- [#492](https://github.com/marco-lepore/yage/pull/492) [`4c83be6`](https://github.com/marco-lepore/yage/commit/4c83be6e5e2bd9a4abce0df331996f4abcc920c3) Thanks [@marco-lepore](https://github.com/marco-lepore)! - `onWheel` listeners receive a third argument, `WheelInfo`: `deltaMode` (`0` pixels, `1` lines, `2` pages, from `WheelEvent.deltaMode`) and `timeStamp` (`WheelEvent.timeStamp`, in milliseconds on the page's `performance.now()` clock). A game can now scale line deltas to pixels and tell a touchpad's stream of small deltas from a mouse wheel's notches. `WheelInfo` and `WheelDeltaMode` are exported.
  - **Breaking:** `fireWheel(dx, dy)` becomes `fireWheel(dx, dy, info)`, where `info.timeStamp` is required (same meaning as a browser event's) and `info.deltaMode` defaults to `0`. A `deltaMode` other than 0, 1 or 2 or a non-finite `timeStamp` throws.

- [#613](https://github.com/marco-lepore/yage/pull/613) [`a30bb9c`](https://github.com/marco-lepore/yage/commit/a30bb9cef72562f4d7f228dc74aa69c639b17394) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Poll `getPointerReleases()` for final swipe positions and distinguish player lifts from cancelled gestures, even when the press and release happen within one frame.

### Patch Changes

- [#405](https://github.com/marco-lepore/yage/pull/405) [`c3def87`](https://github.com/marco-lepore/yage/commit/c3def870a6be3e5f913eec8f8b5168dbd7809008) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Notify gesture adapters when input is reset.
  - Add `InputManager.onReset()` so an input adapter that tracks its own held gestures or pending presses can discard them when `clearAll()` runs.
  - Dispatch reset listeners through the existing error boundary; a throwing listener stops later listeners.

- [#419](https://github.com/marco-lepore/yage/pull/419) [`590c7d2`](https://github.com/marco-lepore/yage/commit/590c7d2f0a024c27dc3c37e2272c90a59c8e1b0f) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Follow one host state for application activity, visibility and focus.
  - Held keyboard, gamepad and pointer input is released when the host reports the app inactive, as it is when the window loses focus or the page is hidden. All three states come from `Host`.

- [#565](https://github.com/marco-lepore/yage/pull/565) [`a7d29e4`](https://github.com/marco-lepore/yage/commit/a7d29e4f4c9d4776d1fbba927f421292ff3bba57) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Mouse buttons now press and release independently when held together. A move that follows a queued press or release reaches listeners after that edge, leaving the pointer at its latest position and the original press position intact.

- [#465](https://github.com/marco-lepore/yage/pull/465) [`cfff617`](https://github.com/marco-lepore/yage/commit/cfff617cf45d1e0219188d5114f1a557d5db753c) Thanks [@marco-lepore](https://github.com/marco-lepore)! - `InputConfig.groups`, `InputConfig.preventDefaultKeys`, `InputManager.setGroups` and `InputManager.setActiveGroups` accept readonly arrays, so a groups table, a list of group names or a list of key codes declared `as const` is accepted without a copy, as the `actions` map already was.

- [#586](https://github.com/marco-lepore/yage/pull/586) [`f0f1407`](https://github.com/marco-lepore/yage/commit/f0f14070eb2e01c452543ca8cffb6b98821859fc) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Remove six internal test-only aliases for applying key and pointer events. The public input API and event queue are unchanged.

- Updated dependencies [[`3f8cfec`](https://github.com/marco-lepore/yage/commit/3f8cfeceb883f41fc3a19afc4865d2af16d23229), [`a87e2c9`](https://github.com/marco-lepore/yage/commit/a87e2c9fff481bccb473eb49efdc291d222e6e97), [`8d6aaf4`](https://github.com/marco-lepore/yage/commit/8d6aaf48d1729efb4a196aaa65063f9686c128f0), [`f1fd135`](https://github.com/marco-lepore/yage/commit/f1fd135688ad66a23b7ed49caebc8574c8fc877f), [`a3f9820`](https://github.com/marco-lepore/yage/commit/a3f98209aa06572323ff7f4f6b3e94b418d2dc0a), [`04603a7`](https://github.com/marco-lepore/yage/commit/04603a7a620a14876336c6054471f6dbd2d8a117), [`4e9028d`](https://github.com/marco-lepore/yage/commit/4e9028d589e43a157600b157a7605493fd63972b), [`3ad2ead`](https://github.com/marco-lepore/yage/commit/3ad2eadc2426245c50422328e1ec02472d827dbd), [`462d172`](https://github.com/marco-lepore/yage/commit/462d172b1b52b0ca9d50cd07607dd020be3f3079), [`3bd9fec`](https://github.com/marco-lepore/yage/commit/3bd9fec2ea419bc21a423c3802451e0ca80d2599), [`5317ff3`](https://github.com/marco-lepore/yage/commit/5317ff39cc3046753bc8284cac461cb58b25568d), [`8b3b135`](https://github.com/marco-lepore/yage/commit/8b3b1358e8592d82447927fecf9b842520f90007), [`77859c8`](https://github.com/marco-lepore/yage/commit/77859c8b19ce7bb86d74e318912fa48da7cfa75e), [`d9f1119`](https://github.com/marco-lepore/yage/commit/d9f1119186459f25786af0e78509f9fb4b21bdc3), [`3efa6db`](https://github.com/marco-lepore/yage/commit/3efa6db3b9ed7deb90d777f91be89a39df2e0303), [`f3f2d71`](https://github.com/marco-lepore/yage/commit/f3f2d7163c1d8f3f67c402771a8ad297f64a0a83), [`da918bb`](https://github.com/marco-lepore/yage/commit/da918bbb3042779088e082875dfb93ba45380a6a), [`73d6c1c`](https://github.com/marco-lepore/yage/commit/73d6c1c0104a8feec4dc4609ba444e8e3dd0863a), [`54dda37`](https://github.com/marco-lepore/yage/commit/54dda3729915eceed989fa031a19a55190aa5afb), [`1a0500d`](https://github.com/marco-lepore/yage/commit/1a0500d0b9e7d48d0e0d1c494e17d733b08c4bc8), [`5ffc62f`](https://github.com/marco-lepore/yage/commit/5ffc62f0cb8a73c92880a09c2101d52cedfdaf03), [`05bdeb6`](https://github.com/marco-lepore/yage/commit/05bdeb644ef30f539a6bb89086bacdb8f22223da), [`590c7d2`](https://github.com/marco-lepore/yage/commit/590c7d2f0a024c27dc3c37e2272c90a59c8e1b0f), [`590c7d2`](https://github.com/marco-lepore/yage/commit/590c7d2f0a024c27dc3c37e2272c90a59c8e1b0f), [`45e268e`](https://github.com/marco-lepore/yage/commit/45e268e7bd934980173f18ea1de02a08f01684de), [`733bcda`](https://github.com/marco-lepore/yage/commit/733bcdabafcd32c2fd56cb48de884475df201282), [`c6b3fe2`](https://github.com/marco-lepore/yage/commit/c6b3fe22637c5ecaa659818977f54bc6d29f3d74), [`351cb63`](https://github.com/marco-lepore/yage/commit/351cb63eb280860fc903237c33d9b1d37d4b9751), [`dd25e67`](https://github.com/marco-lepore/yage/commit/dd25e671e45e45efa25dd0d3d1d14724fb5474cf), [`400d631`](https://github.com/marco-lepore/yage/commit/400d631250a7139da20b6e8235d83cce01f03355), [`baf2d43`](https://github.com/marco-lepore/yage/commit/baf2d4317e36f284787de78422ecf20b9bdb3d75), [`0d13328`](https://github.com/marco-lepore/yage/commit/0d13328ede51c248a2826c703e1363c9e3c0c98b), [`d20459f`](https://github.com/marco-lepore/yage/commit/d20459f155720c165d1a58fbea95245d3ae34a56), [`1bdcdc6`](https://github.com/marco-lepore/yage/commit/1bdcdc629ca5d6219baa95c4cc75e217f377fa07), [`1d233ff`](https://github.com/marco-lepore/yage/commit/1d233ff1530c9bab8ae32d4ad5423318835397b0), [`285deae`](https://github.com/marco-lepore/yage/commit/285deaef0802d99db4344212becb5159cf953330), [`6b50108`](https://github.com/marco-lepore/yage/commit/6b50108c3fac00459f14d60c4f4079708fb905e3), [`b4b7da5`](https://github.com/marco-lepore/yage/commit/b4b7da5aacb69e700f56efd7383fc6a2ed9caf41), [`66f812e`](https://github.com/marco-lepore/yage/commit/66f812e4ec6b3a25a6ec08b4d6ac027d94d9c98b)]:
  - @yagejs/core@0.13.0

## 0.12.0

### Patch Changes

- [#376](https://github.com/marco-lepore/yage/pull/376) [`908622a`](https://github.com/marco-lepore/yage/commit/908622adcf1a401251539e9edd081ad7ffc7e642) Thanks [@marco-lepore](https://github.com/marco-lepore)! - A held action produces repeat edges. `isJustPressed(action, { repeat: true })` is true on the press and again every `repeatInterval` seconds once the hold passes `repeatDelay`, so one query covers the press and the repeats a menu needs. Called with one argument, `isJustPressed` reports the press edge and nothing else.

  `repeatDelay` defaults to 0.35 seconds and `repeatInterval` to 0.1 seconds, and both are arguments rather than per-action state, so two callers can repeat the same action at different rates. A query window reports at most one edge: a frame longer than the interval steps a menu one row, not five. `clock` selects the clock the repeat is counted on and leaves the press edge alone, which always resolves against the caller's frame or fixed-step window. Left out, repeats count on the raw input clock, so a menu over a paused scene keeps moving.

  Gamepad stick directions repeat with no extra code. A push past the direction threshold arrives as an ordinary `GamepadLeftStickDown`-style key edge, so binding a stick direction to a movement action gives it the cadence a key has, at the same rate.

  The call throws when `repeatDelay` is not a finite number of seconds at or above 0, or `repeatInterval` is not a finite number of seconds above 0, naming the value. An interval of 0 has no defined repeat count; a delay of 0 is legal and starts the cadence at the press. The check runs before any state is read, so the same bad argument throws whatever the action's group enablement.

  `PressRepeatOptions`, `DEFAULT_REPEAT_DELAY` and `DEFAULT_REPEAT_INTERVAL` are exported.

  Keys typed into a text field stay out of the action map. A key press the browser sent to a `<textarea>`, a text-accepting `<input>` — the element `@pixi/ui`'s text input creates and focuses — or a `contenteditable` element raises no action and `preventDefaultKeys` leaves the key to the browser, so a player naming a save file does not also walk the character and can type a space. The press belongs to the field it was sent to even when handling it takes the field off the page, so the Escape or Enter that ends an edit fires no game action bound to it. This is a behaviour change for a game that binds letter keys and shows a text field: while the player types, those actions stay quiet.

  Releases are always delivered. A key held when the field took focus keeps its action down until the player lets go, so nothing is stranded down. Gamepad and pointer input are unaffected by browser focus.

  A release the player made is told apart from one the engine forced. `isJustReleasedByPlayer(action)` is true, in the caller's frame or fixed-step window, only for a key-up, a gamepad button-up, a pointer-button release or an on-screen control the finger left; it is false when the window loses focus, the page hides, a pad disconnects, a pointer gesture is cancelled, `clearAll()` runs or an action source releases everything, and false while the action's group is disabled. Read it wherever the release commits something the player cannot take back, such as a charged shot. `isJustReleased`, `onActionReleased` and the release-duration helpers report every end of a hold, forced or not.

- [#374](https://github.com/marco-lepore/yage/pull/374) [`ba12b2f`](https://github.com/marco-lepore/yage/commit/ba12b2f0f851c2472abed23878b9598e57024d5f) Thanks [@marco-lepore](https://github.com/marco-lepore)! - An action map can be readonly. `ActionMapInput` — `Readonly<Record<string, readonly string[]>>` — is the type of `InputConfig.actions`, `setActionMap(map)` and `loadBindings(map)`, so a catalog declared once and shared across scenes compiles as written:

  ```ts
  const ACTIONS = { jump: ["Space", "KeyW"], fire: ["KeyJ"] } as const;
  engine.use(new InputPlugin({ actions: ACTIONS }));
  ```

  Each of the three copies every key list, so a later rebind leaves the caller's object alone. `exportBindings()` returns a fresh mutable `ActionMapDefinition`, ready to serialize.

- Updated dependencies [[`a1d07ae`](https://github.com/marco-lepore/yage/commit/a1d07ae42d858cf8e94f4bb8414096bdd4a09c16), [`0c90d77`](https://github.com/marco-lepore/yage/commit/0c90d774bdbda47f5a95c92ab7aef11d7a19e7b9), [`6888d06`](https://github.com/marco-lepore/yage/commit/6888d06c6fdf2361f41c5521ebdda83dc833b6c4), [`1520781`](https://github.com/marco-lepore/yage/commit/15207819383c8f9ea7ea299bf46aba07a0ee1a53), [`0f9d0bc`](https://github.com/marco-lepore/yage/commit/0f9d0bce27dd933d562fa6c9c66696b647574e69), [`8e2ea03`](https://github.com/marco-lepore/yage/commit/8e2ea031ab3dd93c2ae09177eb833e8ccd9a2681), [`908622a`](https://github.com/marco-lepore/yage/commit/908622adcf1a401251539e9edd081ad7ffc7e642), [`ce75bb9`](https://github.com/marco-lepore/yage/commit/ce75bb9f245266f5f382232c25b9e77b66c25b0a), [`3bab027`](https://github.com/marco-lepore/yage/commit/3bab0271c916cd65f7e7dbe17388f7f7cedf20ff), [`847ce80`](https://github.com/marco-lepore/yage/commit/847ce80baad0ed2a18569db9f28f185c61ab7c35), [`3bab027`](https://github.com/marco-lepore/yage/commit/3bab0271c916cd65f7e7dbe17388f7f7cedf20ff), [`5efe5f6`](https://github.com/marco-lepore/yage/commit/5efe5f6de138b71048e6f4752ed74647a9fc3e76), [`d6b8138`](https://github.com/marco-lepore/yage/commit/d6b813836696a1b8afd8f6cdf7ae1ddaf83f94e8), [`7ac9d9d`](https://github.com/marco-lepore/yage/commit/7ac9d9d0fd806e5ebd552b92ef9df7eb9b897210), [`7aba1d9`](https://github.com/marco-lepore/yage/commit/7aba1d91bef7d4172a18cb8e88092cbebab3d09b)]:
  - @yagejs/core@0.12.0

## 0.11.0

### Minor Changes

- [#320](https://github.com/marco-lepore/yage/pull/320) [`0ca4c91`](https://github.com/marco-lepore/yage/commit/0ca4c91b46a7d147da803d0d6db54e8e1b5489ce) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Make input lifetimes explicit and keep every edge on the shared input path.
  - Add generation-aware pointer cycles and `getPointerPresses()` for current-frame polling.
  - Add independently owned sustained actions through `createActionSource()` and remove the manager-wide sustained-action methods.
  - Capture action bindings at press time so rebinding affects the next press without retargeting a held input.
  - Release physical input on focus loss, scope wheel claims to one event, and suppress wheel actions over marked UI.
  - Add physical stick-direction codes, strict analog validation, and physical-only explicit-pad reads.

### Patch Changes

- [#318](https://github.com/marco-lepore/yage/pull/318) [`33d00e3`](https://github.com/marco-lepore/yage/commit/33d00e37801a300710cc10de0352b1aa1b1ba2f1) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Keep debug-overlay contributions available without adding `@yagejs/debug` to
  the input package's runtime install graph.
- Updated dependencies [[`dc42ba4`](https://github.com/marco-lepore/yage/commit/dc42ba40cd3bbd04c8ff27bf4e8721f274dde034), [`daa8214`](https://github.com/marco-lepore/yage/commit/daa821458a69d14176f5c5aebc3f4204348ddb0c), [`c105024`](https://github.com/marco-lepore/yage/commit/c105024b5402c11dc36da52b08f6ab39354da8a5), [`c8ad215`](https://github.com/marco-lepore/yage/commit/c8ad215530681caeb63484cc07b118cd977a5ba5), [`08b0d06`](https://github.com/marco-lepore/yage/commit/08b0d06b63a44a51bd6f8e8308574fd41c96af59), [`33d00e3`](https://github.com/marco-lepore/yage/commit/33d00e37801a300710cc10de0352b1aa1b1ba2f1), [`1b12043`](https://github.com/marco-lepore/yage/commit/1b120433e9570b21f5748c8cfaaf98bc781c4a62), [`7275620`](https://github.com/marco-lepore/yage/commit/7275620756183b22de3df1009e1e07615db9b40e), [`4bab66f`](https://github.com/marco-lepore/yage/commit/4bab66f0e34a387155bbc7168b048dcac167525f), [`cfde97d`](https://github.com/marco-lepore/yage/commit/cfde97de2c94416cb5bbab26a12f9c290e6b66cf), [`9e194ec`](https://github.com/marco-lepore/yage/commit/9e194ec386a74c0f1ad5699c3c0db183aa86f1b1), [`05492cb`](https://github.com/marco-lepore/yage/commit/05492cb8e27f89fe82fedd6e307afa2f90d1f68f), [`56570ae`](https://github.com/marco-lepore/yage/commit/56570ae539b98d2eefa000898c71eabea28df571), [`aed53f7`](https://github.com/marco-lepore/yage/commit/aed53f7f5679f824846dee3c55c0342f7f07cf98), [`ba57361`](https://github.com/marco-lepore/yage/commit/ba5736175e8b3e06157e680b4b66d10eb8d06823), [`56570ae`](https://github.com/marco-lepore/yage/commit/56570ae539b98d2eefa000898c71eabea28df571), [`aaf1279`](https://github.com/marco-lepore/yage/commit/aaf1279455bc655681cf15c8edc64b1407b2a823), [`8064fa6`](https://github.com/marco-lepore/yage/commit/8064fa64099feeb1d164360b668e0721a14b7bbe), [`8f11936`](https://github.com/marco-lepore/yage/commit/8f119362281bf31ab59b8b907816886922aaf18f), [`b087462`](https://github.com/marco-lepore/yage/commit/b087462ab2ae27bebb7ce274402c9e278f6d472a), [`8bb9e0b`](https://github.com/marco-lepore/yage/commit/8bb9e0b905017ac724f70fc8fe55014605563e88), [`8d7b5e3`](https://github.com/marco-lepore/yage/commit/8d7b5e3fe395898c7f4cbde0b352acc2713e6559), [`ff52a8a`](https://github.com/marco-lepore/yage/commit/ff52a8a4816b18f7de5309ab08606183db67e071)]:
  - @yagejs/core@0.11.0

## 0.10.4

### Patch Changes

- Updated dependencies [[`7a0d56e`](https://github.com/marco-lepore/yage/commit/7a0d56e3540e246673353b7b6facfeebedb2a51f), [`753050b`](https://github.com/marco-lepore/yage/commit/753050b08270af8a73f694e27ca886613c1b57fa), [`383b8e7`](https://github.com/marco-lepore/yage/commit/383b8e710d6eb3c673e52b5a1386478dfafa2bea)]:
  - @yagejs/core@0.10.4
  - @yagejs/debug@0.10.4

## 0.10.3

### Patch Changes

- [#265](https://github.com/marco-lepore/yage/pull/265) [`3cb9d19`](https://github.com/marco-lepore/yage/commit/3cb9d190e4720816c7ba83a1e6fafd4b05d2684e) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Input edge queries resolve against the caller's execution context — frame code reads frame windows, fixed-step code reads per-step windows.
  - Read from `fixedUpdate` or a `Phase.FixedUpdate` system, the six edge queries (`isJustPressed`, `isJustReleased`, `isJustHeldFor`, `isJustTapped`, `isJustReleasedAfter`, `getReleaseDuration`) resolve against the current fixed step: the first step of a frame sees the pending edges, later steps in the same frame see none, and an edge landing in a frame that runs no step is held for the next step. Previously the queries were frame-scoped regardless of caller, so fixed-step readers saw the same edge on every step of a multi-step frame and lost edges on frames that ran none.
  - Frame-phase callers are unchanged.

- [#273](https://github.com/marco-lepore/yage/pull/273) [`44b5904`](https://github.com/marco-lepore/yage/commit/44b5904d988750c19cf6edf37eda34639f95c644) Thanks [@marco-lepore](https://github.com/marco-lepore)! - The hold-duration queries can count on a scene's simulation time instead of the raw input clock.
  - `getHoldDuration`, `isHeldFor`, `isJustHeldFor`, `isJustTapped`, `isJustReleasedAfter`, and `getReleaseDuration` take an optional `{ clock }` — the `SceneTime` of a scene on the stack, the same clock `consumeBufferedPress` already accepts. The duration then stops while the scene is stack-paused or frozen and follows the scene's effective time scale, so a charge meter and the physics it charges in measure time the same way. Omit the option and the query counts on the raw input clock as before, so no existing call site changes.
  - Each clock keeps its own readings: one press can be a tap on the scene clock and a long press on the raw one, and `isJustHeldFor` carries a separate threshold baseline per clock and fires once on each. A hold already running when a scene is entered counts from zero on that scene's clock, and its release reports only the part measured there.
  - Passing a clock the plugin never registered throws from every query in the family, including `isJustTapped` and `isJustReleasedAfter` outside a release window. The message names the query the caller wrote.
  - `isJustTapped` and `isJustReleasedAfter` are false when the clock holds no length for the release, instead of treating the missing length as 0 seconds. This corrects a long press being reported as a tap after it was released while its group was disabled, or before the scene whose clock is being read was entered. `getReleaseDuration` still answers 0 in that case.

- Updated dependencies [[`3cb9d19`](https://github.com/marco-lepore/yage/commit/3cb9d190e4720816c7ba83a1e6fafd4b05d2684e), [`d337ce3`](https://github.com/marco-lepore/yage/commit/d337ce3a0a8eddce46117d7ff17eabbb6f2d03b3), [`f106e5d`](https://github.com/marco-lepore/yage/commit/f106e5d3bcc0f8a6a8aa449fee9a0f9c187b4d35), [`6eaad69`](https://github.com/marco-lepore/yage/commit/6eaad6992b0923ec194e3d5e5c3f1eb812afbee8), [`83c9993`](https://github.com/marco-lepore/yage/commit/83c999385c645f158dc3ef7a8cdd995fd9f2b37c), [`31d6435`](https://github.com/marco-lepore/yage/commit/31d6435fd4260363988603fdc2e292478247e314)]:
  - @yagejs/core@0.10.3
  - @yagejs/debug@0.10.3

## 0.10.2

### Patch Changes

- [#256](https://github.com/marco-lepore/yage/pull/256) [`ef27ea3`](https://github.com/marco-lepore/yage/commit/ef27ea3d1ff31faea4fa77fd6538bd8cadabe606) Thanks [@marco-lepore](https://github.com/marco-lepore)! - A buffered-press window can count on a scene's simulation time as well as on the raw input clock.
  - `InputManager.consumeBufferedPress(action, windowSeconds, { clock })` measures the window on the given clock. `SceneTime` satisfies the new `InputClock` shape, so pass the one resolved from `SceneTimeKey`: `input.consumeBufferedPress("jump", 0.12, { clock: this.use(SceneTimeKey) })`. Omitting the option keeps the raw input clock, which ignores scene pause and time scale.
  - The input plugin registers the `SceneTime` of every scene the engine enters, so a jump buffer measured on it holds through a pause menu and follows the scene's effective time scale with no game-side countdown.

- Updated dependencies [[`ef27ea3`](https://github.com/marco-lepore/yage/commit/ef27ea3d1ff31faea4fa77fd6538bd8cadabe606), [`7f0b764`](https://github.com/marco-lepore/yage/commit/7f0b76494d72bd94866436ee46a5669c08d60372), [`2785ce9`](https://github.com/marco-lepore/yage/commit/2785ce964623feeb8478301fdb350a1806ee41b4)]:
  - @yagejs/core@0.10.2
  - @yagejs/debug@0.10.2

## 0.10.1

### Patch Changes

- Updated dependencies [[`d3a730b`](https://github.com/marco-lepore/yage/commit/d3a730b1dfae45338a53ddcc1267ae3e4102a34a), [`ccc0d71`](https://github.com/marco-lepore/yage/commit/ccc0d71c7f1ae4197b56a5469f61ae4145045391), [`50cc882`](https://github.com/marco-lepore/yage/commit/50cc8825c4365165a5ebfafbb6353c26660daa23)]:
  - @yagejs/core@0.10.1
  - @yagejs/debug@0.10.1

## 0.10.0

### Patch Changes

- [#212](https://github.com/marco-lepore/yage/pull/212) [`34d45fd`](https://github.com/marco-lepore/yage/commit/34d45fd690d747b7d8dd36a5972ef20d21d574da) Thanks [@marco-lepore](https://github.com/marco-lepore)! - A key, action, gamepad, pointer, or wheel listener that throws is now attributed to the listener itself instead of silently disabling input polling for the rest of the session.

  Previously the throw propagated up through `InputPollSystem`'s update call, which permanently disabled the system and stopped all keyboard/action/gamepad edges from firing, with no console output. Now `InputManager` catches the throw at the listener itself — key/action listeners, gamepad connect/disconnect listeners, active-pad-change listeners, pointer listeners (down/up/move/cancel), and wheel listeners — reports it with a full stack trace naming the listener, and rethrows: see the `@yagejs/core` changeset. The failure is recorded and readable via `engine.inspector.getErrors().callbackErrors`.

  Pointer and wheel listeners fire from DOM event handling, not from inside the game loop, so a throw there is attributed and reported the same way but does not stop the loop.

- Updated dependencies [[`34d45fd`](https://github.com/marco-lepore/yage/commit/34d45fd690d747b7d8dd36a5972ef20d21d574da), [`f48983d`](https://github.com/marco-lepore/yage/commit/f48983dbb4e43c25b455ac3f96e7d8684266bbc3), [`042755b`](https://github.com/marco-lepore/yage/commit/042755b5649a90e99c8840747349255fbb3f95be), [`042755b`](https://github.com/marco-lepore/yage/commit/042755b5649a90e99c8840747349255fbb3f95be), [`f1048ab`](https://github.com/marco-lepore/yage/commit/f1048ab756feee84e593609521c3a58fcfc1c1a7), [`4a5b3b6`](https://github.com/marco-lepore/yage/commit/4a5b3b639ddcbb285b6a4733b89d27bcee14c50c), [`d459026`](https://github.com/marco-lepore/yage/commit/d4590265b9aa5297fb99d20b92bb5a2f19cac0c5), [`d459026`](https://github.com/marco-lepore/yage/commit/d4590265b9aa5297fb99d20b92bb5a2f19cac0c5)]:
  - @yagejs/core@0.10.0
  - @yagejs/debug@0.10.0

## 0.9.0

### Minor Changes

- [#152](https://github.com/marco-lepore/yage/pull/152) [`96e356e`](https://github.com/marco-lepore/yage/commit/96e356ec3c2eba86c494555b78f38ea3a60d1175) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Add action-level synthetic hold injection. `fireActionDown` / `fireActionUp` / `setActionHeld` drive an action by name: they sustain `isPressed` across frames, emit a real `isJustReleased` edge, fire `onActionReleased`, and feed `getHoldDuration` — so synthetic devices like touch buttons and virtual controls can drive hold and charge actions with no keymap knowledge, symmetric to the physical-key `fireKeyDown` / `fireKeyUp` path.

  `consumePointer` is now documented as the way to forward or replay a synthetic pointer to the canvas without leaking the tap into gameplay action edges.

- [#163](https://github.com/marco-lepore/yage/pull/163) [`da97f10`](https://github.com/marco-lepore/yage/commit/da97f10ba7cb7627f48efccf3bfe1836bfac3dbc) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Analog read coherence for synthetic stick sources (virtual/touch controls, test probes):
  - `getStick` / `getTrigger` now fall back to synthetic axis state (`fireGamepadAxis`) not only when no pad is active but also when the active pad's own input rests inside its deadzone — an idle controller sitting plugged in no longer masks an actively-deflected virtual stick. A pad deflected past the deadzone always wins.
  - Export `applyRadialDeadzone(x, y, deadzone)` — the exact radial dead-zone + magnitude-rescale curve `getStick` applies to pad hardware, so synthetic stick sources shape their values with the same response instead of re-deriving the formula.

- [#199](https://github.com/marco-lepore/yage/pull/199) [`223e900`](https://github.com/marco-lepore/yage/commit/223e900db261387992434fcb414cad73462104f2) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Expose the deterministic raw input clock through `InputManager.getClockTime()`.

- [#163](https://github.com/marco-lepore/yage/pull/163) [`da97f10`](https://github.com/marco-lepore/yage/commit/da97f10ba7cb7627f48efccf3bfe1836bfac3dbc) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Add `InputManager.hasAction(name)` — whether a name is defined in the current action map. The synthetic injection methods (`fireAction` / `fireActionDown` / `setActionHeld`) throw on unknown actions; callers that bind action names from config (virtual controls, rebind UIs) can now validate up front instead of catching mid-gesture.

- [#187](https://github.com/marco-lepore/yage/pull/187) [`a714691`](https://github.com/marco-lepore/yage/commit/a714691d97b06938d5c735f1f4a3839218262ffd) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Add tap/hold classifier and buffered-press queries to `InputManager`, and move the hold-duration surface to seconds.
  - `isJustHeldFor(action, seconds)` — hold-start edge, true only on the frame the hold crosses the threshold. Call-site thresholds, no per-action config.
  - `getReleaseDuration(action)` — seconds the action was held, valid on the release frame (survives `getHoldDuration` resetting to 0 that frame).
  - `isJustTapped(action, maxSeconds)` / `isJustReleasedAfter(action, minSeconds)` — release-frame conveniences over `isJustReleased` + `getReleaseDuration`.
  - `consumeBufferedPress(action, windowSeconds)` — consuming query: true if the action was pressed within the last window and unclaimed; claims the press so it fires at most once, re-arming only on a new press. Scoped to this query — `isJustPressed` and listeners still see every press.

  All four are manager-level, so synthetic and touch input (`fireActionDown` / `setActionHeld`) drive them with no extra work.

  `getHoldDuration` and `isHeldFor` now take and return **seconds** instead of milliseconds, matching engine time everywhere else. Divide-by-1000 call sites go away; hold thresholds are now plain seconds (`isHeldFor("attack", 0.5)`).

- [#159](https://github.com/marco-lepore/yage/pull/159) [`9b637bc`](https://github.com/marco-lepore/yage/commit/9b637bcd832476a6c47eb4dacb8cf33e9c5139b0) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Change the engine time unit from milliseconds to seconds.

  `Component.update(dt)` / `fixedUpdate(dt)` now receive seconds (~0.0167 at 60fps) instead of milliseconds. `EngineConfig.fixedTimestep` defaults to `1/60` and is expressed in seconds. All duration-based APIs follow: `Process.delay`, `ProcessSlot`/`ProcessComponent.slot` durations, `Tween`/`Sequence.wait`/`Tween.stagger` step, `KeyframeTrack` keyframe `time`, `LoadingScene.minDuration`, scene-transition durations (`fade`/`flash`/`crossFade`/`iris`/`irisReveal`/`chessboard`/`slidePush`), `CameraComponent.shake`/`zoomTo`, `AnimationController.playOneShot`, and effect durations/fades (`hitFlash`, `shockwave`, `fadeIn`/`fadeOut`) are all in seconds.

  Migration: drop any `dt / 1000` conversion in your `update`/`fixedUpdate` code, and pass durations in seconds (e.g. `300` ms becomes `0.3`).

### Patch Changes

- Updated dependencies [[`3d7d69e`](https://github.com/marco-lepore/yage/commit/3d7d69ee94ea1dc4db7b2369127cb3b36eb53556), [`0574e44`](https://github.com/marco-lepore/yage/commit/0574e44d68df2568c57d0275aff139bddebb06da), [`3f7a367`](https://github.com/marco-lepore/yage/commit/3f7a367edc5af8d0d78e6e95bcc709bd8b77d783), [`a5d7d53`](https://github.com/marco-lepore/yage/commit/a5d7d5370fb8db567f4ceb39934574ab5c37a174), [`22f8534`](https://github.com/marco-lepore/yage/commit/22f8534e8dbc9ef054c23a570ab851f8710db68f), [`da97f10`](https://github.com/marco-lepore/yage/commit/da97f10ba7cb7627f48efccf3bfe1836bfac3dbc), [`f6c2fa8`](https://github.com/marco-lepore/yage/commit/f6c2fa8e508620fb5356b8e4481a199115a73a45), [`10d3ac5`](https://github.com/marco-lepore/yage/commit/10d3ac5ec3f3dca593f35728b175df3bfd073bb6), [`8a933db`](https://github.com/marco-lepore/yage/commit/8a933db95eedb908ad98e95631d5022fe1e0ef28), [`9b637bc`](https://github.com/marco-lepore/yage/commit/9b637bcd832476a6c47eb4dacb8cf33e9c5139b0), [`9b02d02`](https://github.com/marco-lepore/yage/commit/9b02d024fe54ea30efef01a109387b839266b791), [`8156b6d`](https://github.com/marco-lepore/yage/commit/8156b6dcc8429b738c3efeb949fafd1cce245330), [`8d061c5`](https://github.com/marco-lepore/yage/commit/8d061c54eb0bbf3aed75b2b943fef1affdce7667)]:
  - @yagejs/debug@0.9.0
  - @yagejs/core@0.9.0

## 0.8.0

### Patch Changes

- Updated dependencies [[`62da81f`](https://github.com/marco-lepore/yage/commit/62da81f67076fccaff3a8af6c805dd919c6a687f), [`14fbb16`](https://github.com/marco-lepore/yage/commit/14fbb16ee2bd11adac6a225fa5fccbfb9c2b6758), [`8e2ab0b`](https://github.com/marco-lepore/yage/commit/8e2ab0b301748c2ac5f3d90224d3a2cc92393865), [`face78b`](https://github.com/marco-lepore/yage/commit/face78ba63f9ef6eb52d8a677fc1d8b1457212e6), [`555a868`](https://github.com/marco-lepore/yage/commit/555a86888ec3aedca42587fab7eb3ec5f0c6eeb8), [`4627c80`](https://github.com/marco-lepore/yage/commit/4627c80e409226ff58c2214c2e1bb76e9e1d769f), [`3991288`](https://github.com/marco-lepore/yage/commit/39912883cf191cd065ef0b5779f1b65b53bcbea8), [`23e357f`](https://github.com/marco-lepore/yage/commit/23e357f605957cc24e58ec2e504a82d4ebdcc9a0)]:
  - @yagejs/core@0.8.0
  - @yagejs/debug@0.8.0

## 0.7.0

### Patch Changes

- Updated dependencies [[`069d41e`](https://github.com/marco-lepore/yage/commit/069d41e711aeb6218c1438f52a2b098ff8946526), [`90e4d30`](https://github.com/marco-lepore/yage/commit/90e4d3064d9c2804549d62844067cf487d592f0a), [`57a6441`](https://github.com/marco-lepore/yage/commit/57a6441f9ef8b5f7140959d6393930c2326d70e0), [`a6dda59`](https://github.com/marco-lepore/yage/commit/a6dda59d9328666980c17c937f1ec7bd023efc40), [`7ca5050`](https://github.com/marco-lepore/yage/commit/7ca5050d91479121039af5e4898fc0c220e8d7c3)]:
  - @yagejs/core@0.7.0
  - @yagejs/debug@0.7.0

## 0.6.0

### Patch Changes

- Updated dependencies [[`1126143`](https://github.com/marco-lepore/yage/commit/11261436719fed28472cec3143281632f082add5), [`fe4aabc`](https://github.com/marco-lepore/yage/commit/fe4aabcf25525d078e584ab96e69dd907d96bc7c)]:
  - @yagejs/core@0.6.0
  - @yagejs/debug@0.6.0

## 0.5.0

### Minor Changes

- [#49](https://github.com/marco-lepore/yage/pull/49) [`bc3790d`](https://github.com/marco-lepore/yage/commit/bc3790dc4c31c42c4821cd275a9376a0830bb0db) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Real gamepad polling, analog sticks/triggers, and `listenForNextKey` support across devices.
  - `InputPollSystem` now polls `navigator.getGamepads()` each frame and routes button edges through the same internal path as keyboard/mouse, so `isPressed`, `isJustPressed`, hold-duration, and `listenForNextKey` all work uniformly across devices.
  - New gamepad codes for the action map under W3C standard mapping: `GamepadA/B/X/Y`, `GamepadLB/RB/LT/RT`, `GamepadSelect/Start`, `GamepadLeftStick/RightStick`, `GamepadDPadUp/Down/Left/Right`, `GamepadHome`. Non-standard mappings expose `GamepadButton{0..15}`.
  - New analog API: `getStick("left" | "right"): Vec2` (radial deadzone, magnitude clamped to 1.0) and `getTrigger("left" | "right"): number` (0..1). Reads from the active pad by default; pass `{ pad: index }` for explicit per-pad reads.
  - Active-pad model: a single pad is "active" at any time; auto-promotes on input activity (button press or stick/trigger above deadzone), with the current active pad's own activity protecting it from being stolen mid-press. `getActivePad()`, `setActivePad(index | null)`, and `onActivePadChanged(fn)` (replays current state on subscribe) round out the management surface.
  - Connect/disconnect events: `onGamepadConnected(fn)` and `onGamepadDisconnected(fn)` return disposers; `onGamepadConnected` replays currently-known pads on subscribe. `gamepads()` synchronously polls `navigator.getGamepads()` for ground truth (events don't fire until first button press per browser security). Polling-based discovery also fires connect events for already-plugged pads when the browser event missed.
  - New `InputConfig` options: `deadzones: { stick?, trigger? }`, `triggerThreshold`, `pollGamepads`. Trigger buttons (`GamepadLT`/`GamepadRT`) fire as button edges when their analog value crosses `triggerThreshold` (default 0.5).
  - Page-visibility safety: tab going hidden force-releases held gamepad codes so they don't appear stuck on return.
  - Synthetic API rework (breaking, pre-1.0): `fireGamepadButton(code, pressed)` now takes a code string (e.g. `"GamepadA"`) and routes through the real path so action queries see it. `fireGamepadAxis(side, value)` now takes a named axis (`"leftX"`, `"leftY"`, `"rightX"`, `"rightY"`, `"leftTrigger"`, `"rightTrigger"`). Pair `pollGamepads: false` with `DebugPlugin`'s `deterministicSeed` for reproducible inspector probes.

- [#52](https://github.com/marco-lepore/yage/pull/52) [`d998fc1`](https://github.com/marco-lepore/yage/commit/d998fc16746ee56ff3cad22a5fdf77b2ac19800b) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Input ergonomics: frame-deferred action edges, pointer/wheel consume primitives, listener parity, and UI auto-consume via the renderer's hit-test fallback.
  - **Frame-deferred action propagation (breaking, pre-1.0).** DOM-originated keyboard / pointer / wheel events now buffer onto an internal queue and apply at the next `Phase.EarlyUpdate` drain (via `InputPollSystem`). `isJustPressed`, `isJustReleased`, and `isPressed` see the edge on the frame _after_ the browser dispatch — single-frame latency, invisible to gameplay reading state at frame start. Synthetic injection (`fireKeyDown`, `firePointerDown`, `fireGamepadButton`, etc.) keeps applying state synchronously, so existing tests that drive the manager directly are unaffected. Tests that drive `dispatchEvent` and assert immediately need an explicit `manager._drainInputQueue()` (or a frame step) before assertions.
  - New `consumePointer(id)` / `isPointerConsumed(id)` primitive: marks a pointer as claimed for the rest of its event cycle (down → up). Suppresses the `MouseLeft`/`Middle`/`Right` action-map edges the pointer would otherwise drive. `pointerDown/Up/Move` listeners still fire — they're explicit user opt-ins. `consumeWheel()` is the per-frame analog for wheel.
  - New listener parity APIs: `onKeyDown(code, fn)`, `onKeyUp(code, fn)` (use `"*"` for any-key), `onAction(name, fn)`, `onActionReleased(name, fn)`, `onWheel(fn)`. All return a disposer, matching the existing pointer / gamepad listener pattern.
  - Scroll wheel support: `wheel` events are buffered and emitted as one-frame `WheelUp` / `WheelDown` / `WheelLeft` / `WheelRight` action codes (rebindable like keys; never linger in `pressedKeys`). New `InputConfig` options: `wheelInvertY` (flip vertical sign) and `preventDefaultWheel` (call `preventDefault()` on incoming wheel events; attaches the listener with `{ passive: false }`). Synthetic helper: `fireWheel(dx, dy)`.
  - Auto-consume integration: drain step queries the renderer's optional `hitTestUI(x, y)` for each `pointerdown` and adds the pointer to `consumedPointers` when the press lands on a UI-marked container — so taps on UIPanel backgrounds, UIText, or any custom Pixi container marked via `markPointerConsumeContainer` no longer fire gameplay action edges. Drag-through-up is consistent: the consume mark persists until the pointer's last button releases.

- [#51](https://github.com/marco-lepore/yage/pull/51) [`114d246`](https://github.com/marco-lepore/yage/commit/114d246820a88e68841a4f9cec2167c188269970) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Multi-pointer / touch support across the input layer.
  - New per-pointer state keyed by `pointerId`: every active mouse, pen, or finger gets its own tracked entry. `getPointers(): readonly PointerInfo[]` and `getPointer(id): PointerInfo | undefined` expose them; `PointerInfo` carries `{ id, screenPos, type, isPrimary, buttons, isDown }`.
  - `pointerType` (`"mouse" | "pen" | "touch"`) is now exposed on every tracked pointer so games can branch on input class (e.g. show or hide a hover indicator).
  - Per-pointer event hooks: `onPointerDown(fn)` / `onPointerUp(fn)` / `onPointerMove(fn)` each return a disposer. Up listeners also fire on `pointercancel`, so gesture-tracking code does not need to special-case it.
  - `MouseLeft` / `MouseMiddle` / `MouseRight` action codes now use any-pointer aggregation (mirrors the Tier 1 gamepad fix): two simultaneous pointers holding button 0 emit one down edge and one up edge, never spurious duplicates.
  - The singular `getPointerPosition()`, `getPointerScreenPosition()`, and `isPointerDown()` continue to report the **primary** pointer (the one the browser flagged `isPrimary`), so existing single-pointer call sites keep working unchanged. `isPointerDown()` now reflects "primary pointer has any of buttons 0/1/2 held" — buttons 3+ no longer set it.
  - Synthetic injection (`firePointerMove` / `firePointerDown` / `firePointerUp`) gains an optional second `opts?: { id?, type?, isPrimary? }` argument for driving non-primary or touch pointers in tests. Existing zero-arg / single-arg calls keep their previous semantics.
  - `InputStateSnapshot` (from `@yagejs/core`) now exposes a `pointers: PointerSnapshot[]` array next to `mouse`. `mouse` is preserved as a primary-pointer mirror for back-compat with existing inspector tooling.
  - `pointercancel` now drops the cancelled pointer entirely and releases the aggregate `MouseLeft`/`Middle`/`Right` edges it was holding — replaces the previous "clear all pointer buttons" handling, which over-cleared when only one of multiple touches was cancelled.

### Patch Changes

- Updated dependencies [[`cf617fe`](https://github.com/marco-lepore/yage/commit/cf617fe0f28db6ea1a5af7992b76dc19eec8cd0c), [`cf617fe`](https://github.com/marco-lepore/yage/commit/cf617fe0f28db6ea1a5af7992b76dc19eec8cd0c), [`bc3790d`](https://github.com/marco-lepore/yage/commit/bc3790dc4c31c42c4821cd275a9376a0830bb0db), [`d998fc1`](https://github.com/marco-lepore/yage/commit/d998fc16746ee56ff3cad22a5fdf77b2ac19800b), [`114d246`](https://github.com/marco-lepore/yage/commit/114d246820a88e68841a4f9cec2167c188269970)]:
  - @yagejs/debug@0.5.0
  - @yagejs/core@0.5.0

## 0.4.0

### Minor Changes

- [#45](https://github.com/marco-lepore/yage/pull/45) [`0711684`](https://github.com/marco-lepore/yage/commit/0711684b642da76cd29bf250eccc646d89360805) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Inspector deterministic test mode and per-package serialization plumbing for `Inspector.snapshot()`.
  - `InputManager` exposes synthetic input drivers consumed by the inspector — `fireKeyDown`/`fireKeyUp`, `firePointerMove`/`firePointerDown`/`firePointerUp`, `fireGamepadButton`/`fireGamepadAxis`, `fireAction`, `clearAll` — plus `snapshotState()` returning a stable view of pressed keys, active actions, mouse and gamepad state.
  - Synthetic actions are tracked separately (`syntheticPressedActions` / `syntheticActionStarts`) so `isPressed` / `isJustPressed` / `getHoldDuration` see fired actions even without a bound key. Mouse buttons and gamepad button/axis state are now tracked too, so `snapshotState()` is complete.
  - `InputPlugin` routes real DOM pointer events through the new `firePointerDown`/`Up` paths so production input goes through the same code path as inspector-driven input.
  - New `@yagejs/input/api` subpath that re-exports `InputManagerKey` and `InputConfig` for downstream packages that need the types without pulling the runtime.

### Patch Changes

- Updated dependencies [[`0711684`](https://github.com/marco-lepore/yage/commit/0711684b642da76cd29bf250eccc646d89360805), [`0711684`](https://github.com/marco-lepore/yage/commit/0711684b642da76cd29bf250eccc646d89360805)]:
  - @yagejs/core@0.4.0
  - @yagejs/debug@0.4.0

## 0.3.0

### Minor Changes

- [#36](https://github.com/marco-lepore/yage/pull/36) [`b3ed554`](https://github.com/marco-lepore/yage/commit/b3ed554e7cc60c1583a5379311fbf9e47ec373cb) Thanks [@marco-lepore](https://github.com/marco-lepore)! - `InputPlugin` now auto-wires to the current renderer with zero config. When
  `InputConfig.rendererKey` is not set, it resolves the new `RendererAdapterKey`
  from `@yagejs/core` — the canonical `RendererPlugin` registers itself there,
  so `new InputPlugin({ actions: {...} })` just works under responsive fit.
  - `InputConfig.rendererKey` stays as an override for custom renderers
    registered under a different `ServiceKey<RendererAdapter>`.
  - `RendererLike` is now a re-export alias of `RendererAdapter` from core.
    Existing `import type { RendererLike } from "@yagejs/input"` keeps working.
    Migration note: `RendererLike` is now a `type` alias, not an `interface`,
    so `interface MyRenderer extends RendererLike {}` no longer compiles —
    switch to `type MyRenderer = RendererLike & { ... }` (or import
    `RendererAdapter` directly from `@yagejs/core` and extend that).
    Declaration merging on `RendererLike` is likewise no longer supported.

  Register `RendererPlugin` before `InputPlugin` to pick up the auto-wiring.
  If input installs first, the resolve returns `undefined` and input falls
  back to raw canvas-relative CSS pixels (correct only when canvas CSS size
  equals virtual size).

- [#32](https://github.com/marco-lepore/yage/pull/32) [`c5e2656`](https://github.com/marco-lepore/yage/commit/c5e2656bd3dab4020a303e34dd77ccbd60ef4ca4) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Route pointer coordinates through the renderer so they land in virtual space.
  - When `InputConfig.rendererKey` is set and the resolved renderer exposes `canvasToVirtual(x, y)`, `InputPlugin` now passes canvas-relative CSS pixels through it before storing them on `InputManager`. Downstream consumers — `getPointerScreenPosition()`, `getPointerPosition()` via `Camera.screenToWorld` — receive correct virtual-space coordinates regardless of fit mode or canvas CSS scaling.
  - `RendererLike` gains an optional `canvasToVirtual?(x, y)` method. Absent implementations (older renderers, custom shims) fall through to the pre-existing raw-CSS-coords path, so this is backward compatible.
  - Fixes a latent bug where pointer coords were wrong whenever the canvas CSS size diverged from virtual size — previously unnoticeable when both matched (the old default), now critical under the renderer's responsive-by-default fit.

### Patch Changes

- Updated dependencies [[`69f8449`](https://github.com/marco-lepore/yage/commit/69f844942d1596228a6ed50a37ec8e6f1d821353), [`60d2067`](https://github.com/marco-lepore/yage/commit/60d20671e31230f5fcef127203efb127bdfedf92), [`b3ed554`](https://github.com/marco-lepore/yage/commit/b3ed554e7cc60c1583a5379311fbf9e47ec373cb)]:
  - @yagejs/core@0.3.0
  - @yagejs/debug@0.3.0

## 0.2.0

### Minor Changes

- [#21](https://github.com/marco-lepore/yage/pull/21) [`32b35dc`](https://github.com/marco-lepore/yage/commit/32b35dcc89b5e28fdb852a08127f0a6f06ded819) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Rework the camera system into an entity + layer-binding model, and give every scene its own container.
  - `InputManager._setCamera` is now the public `setCamera(camera)`, paired with `clearCamera()`. Games wire the camera in `onEnter` (and clear it in `onExit`) because `CameraEntity` is spawned per-scene; the engine cannot install it at plugin time.
  - `InputConfig.cameraKey` is removed. There is no singleton camera key anymore, so the auto-install path it fed no longer exists.

### Patch Changes

- Updated dependencies [[`6c3f4ad`](https://github.com/marco-lepore/yage/commit/6c3f4adfecf1d56710fa9a1e7da5826c2fee714c), [`32b35dc`](https://github.com/marco-lepore/yage/commit/32b35dcc89b5e28fdb852a08127f0a6f06ded819), [`7c0ced1`](https://github.com/marco-lepore/yage/commit/7c0ced138305b55473b98bf3302ff6a21e8860df), [`fc717ba`](https://github.com/marco-lepore/yage/commit/fc717bac2bc530a2c396da604d614f762d272232), [`6c3f4ad`](https://github.com/marco-lepore/yage/commit/6c3f4adfecf1d56710fa9a1e7da5826c2fee714c), [`6c3f4ad`](https://github.com/marco-lepore/yage/commit/6c3f4adfecf1d56710fa9a1e7da5826c2fee714c), [`6c3f4ad`](https://github.com/marco-lepore/yage/commit/6c3f4adfecf1d56710fa9a1e7da5826c2fee714c)]:
  - @yagejs/debug@0.2.0
  - @yagejs/core@0.2.0
