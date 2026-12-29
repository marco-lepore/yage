# @yagejs-tools/lab

## 0.4.0

### Patch Changes

- [#419](https://github.com/marco-lepore/yage/pull/419) [`5ffc62f`](https://github.com/marco-lepore/yage/commit/5ffc62f0cb8a73c92880a09c2101d52cedfdaf03) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Report what the graphics context can do, and bring YAGE's drawing back after a lost context.
  - The content screenshot's texture-size warning reads the limit from `renderer.capabilities`, so it is reported the same way on a WebGL and on a WebGPU context.

- [#583](https://github.com/marco-lepore/yage/pull/583) [`2394ad8`](https://github.com/marco-lepore/yage/commit/2394ad800f82a6ba20c2cba31067e0f1c35d12e7) Thanks [@marco-lepore](https://github.com/marco-lepore)! - After a scenario rebuild fails, Lab refuses to run `drive()` on a stale or partially initialized scene, even when the controls did not change. Retry with `{ rebuild: true }` after fixing the scenario.

- [#516](https://github.com/marco-lepore/yage/pull/516) [`3afbcb9`](https://github.com/marco-lepore/yage/commit/3afbcb9cbda4c7a563fa33dbadae0bd7ea8f6d7d) Thanks [@marco-lepore](https://github.com/marco-lepore)! - The editor's Play page, the editor's level preview and the lab's blank `setup` scene declare `lighting = true`, so with `LightingPlugin` in the harness they stay lit with its default renderer now that lighting is opt-in per scene.

- Updated dependencies [[`3f8cfec`](https://github.com/marco-lepore/yage/commit/3f8cfeceb883f41fc3a19afc4865d2af16d23229), [`a87e2c9`](https://github.com/marco-lepore/yage/commit/a87e2c9fff481bccb473eb49efdc291d222e6e97), [`e26bb25`](https://github.com/marco-lepore/yage/commit/e26bb252286c83cb6cec5a745420a1458b717bad), [`8d6aaf4`](https://github.com/marco-lepore/yage/commit/8d6aaf48d1729efb4a196aaa65063f9686c128f0), [`50b2571`](https://github.com/marco-lepore/yage/commit/50b257162a4455b7ad3c27385c613b9fa649f7e3), [`dc3a4e8`](https://github.com/marco-lepore/yage/commit/dc3a4e8b5e8575f401272f4a8eaeea8fc3480a08), [`f1fd135`](https://github.com/marco-lepore/yage/commit/f1fd135688ad66a23b7ed49caebc8574c8fc877f), [`a3f9820`](https://github.com/marco-lepore/yage/commit/a3f98209aa06572323ff7f4f6b3e94b418d2dc0a), [`04603a7`](https://github.com/marco-lepore/yage/commit/04603a7a620a14876336c6054471f6dbd2d8a117), [`4e9028d`](https://github.com/marco-lepore/yage/commit/4e9028d589e43a157600b157a7605493fd63972b), [`3ad2ead`](https://github.com/marco-lepore/yage/commit/3ad2eadc2426245c50422328e1ec02472d827dbd), [`462d172`](https://github.com/marco-lepore/yage/commit/462d172b1b52b0ca9d50cd07607dd020be3f3079), [`3bd9fec`](https://github.com/marco-lepore/yage/commit/3bd9fec2ea419bc21a423c3802451e0ca80d2599), [`5317ff3`](https://github.com/marco-lepore/yage/commit/5317ff39cc3046753bc8284cac461cb58b25568d), [`8b3b135`](https://github.com/marco-lepore/yage/commit/8b3b1358e8592d82447927fecf9b842520f90007), [`c3569e2`](https://github.com/marco-lepore/yage/commit/c3569e248607d88c82a6307b6594629e6e3dbf3c), [`8b972f0`](https://github.com/marco-lepore/yage/commit/8b972f07b27d476de6b1c617fd1adc001dfb5e8e), [`77859c8`](https://github.com/marco-lepore/yage/commit/77859c8b19ce7bb86d74e318912fa48da7cfa75e), [`d9f1119`](https://github.com/marco-lepore/yage/commit/d9f1119186459f25786af0e78509f9fb4b21bdc3), [`ba82273`](https://github.com/marco-lepore/yage/commit/ba822735627cf5350a844c7052e7c184bba0ac62), [`6dc14e6`](https://github.com/marco-lepore/yage/commit/6dc14e6aeea0b8d3e8fb17677017b44985971206), [`b804d22`](https://github.com/marco-lepore/yage/commit/b804d226cd8be730c6a2519d92789e929f7dc526), [`3efa6db`](https://github.com/marco-lepore/yage/commit/3efa6db3b9ed7deb90d777f91be89a39df2e0303), [`f3f2d71`](https://github.com/marco-lepore/yage/commit/f3f2d7163c1d8f3f67c402771a8ad297f64a0a83), [`f3f2d71`](https://github.com/marco-lepore/yage/commit/f3f2d7163c1d8f3f67c402771a8ad297f64a0a83), [`da918bb`](https://github.com/marco-lepore/yage/commit/da918bbb3042779088e082875dfb93ba45380a6a), [`73d6c1c`](https://github.com/marco-lepore/yage/commit/73d6c1c0104a8feec4dc4609ba444e8e3dd0863a), [`54dda37`](https://github.com/marco-lepore/yage/commit/54dda3729915eceed989fa031a19a55190aa5afb), [`1a0500d`](https://github.com/marco-lepore/yage/commit/1a0500d0b9e7d48d0e0d1c494e17d733b08c4bc8), [`68e2ce5`](https://github.com/marco-lepore/yage/commit/68e2ce5134d9962b637b735204a5446987be5d1f), [`2b18682`](https://github.com/marco-lepore/yage/commit/2b186820083790ad1c0a7e6c8bb43df54ed8c70e), [`a5cd7a6`](https://github.com/marco-lepore/yage/commit/a5cd7a655dccbbf935234b38f0a2e3516d8c4544), [`5ffc62f`](https://github.com/marco-lepore/yage/commit/5ffc62f0cb8a73c92880a09c2101d52cedfdaf03), [`5ffc62f`](https://github.com/marco-lepore/yage/commit/5ffc62f0cb8a73c92880a09c2101d52cedfdaf03), [`05bdeb6`](https://github.com/marco-lepore/yage/commit/05bdeb644ef30f539a6bb89086bacdb8f22223da), [`590c7d2`](https://github.com/marco-lepore/yage/commit/590c7d2f0a024c27dc3c37e2272c90a59c8e1b0f), [`590c7d2`](https://github.com/marco-lepore/yage/commit/590c7d2f0a024c27dc3c37e2272c90a59c8e1b0f), [`590c7d2`](https://github.com/marco-lepore/yage/commit/590c7d2f0a024c27dc3c37e2272c90a59c8e1b0f), [`45e268e`](https://github.com/marco-lepore/yage/commit/45e268e7bd934980173f18ea1de02a08f01684de), [`733bcda`](https://github.com/marco-lepore/yage/commit/733bcdabafcd32c2fd56cb48de884475df201282), [`5b4ecaf`](https://github.com/marco-lepore/yage/commit/5b4ecaf3c19098e2f9d9e85c1246a3769994de7f), [`ed846ec`](https://github.com/marco-lepore/yage/commit/ed846ec53445ac77bf356b08e87a2184038dc171), [`86f16a8`](https://github.com/marco-lepore/yage/commit/86f16a83127becd0d6fa8d10b869acaa4116cb9f), [`2b20ff6`](https://github.com/marco-lepore/yage/commit/2b20ff64d381f0194835c17ec89275a6825333d3), [`3aae2f1`](https://github.com/marco-lepore/yage/commit/3aae2f10761263a32d2790b86665941335566239), [`8ad84c6`](https://github.com/marco-lepore/yage/commit/8ad84c6b8a52acd3921bff3edd82866b43dc1903), [`c6b3fe2`](https://github.com/marco-lepore/yage/commit/c6b3fe22637c5ecaa659818977f54bc6d29f3d74), [`351cb63`](https://github.com/marco-lepore/yage/commit/351cb63eb280860fc903237c33d9b1d37d4b9751), [`5ffc62f`](https://github.com/marco-lepore/yage/commit/5ffc62f0cb8a73c92880a09c2101d52cedfdaf03), [`207d373`](https://github.com/marco-lepore/yage/commit/207d373f73e3b6aff8a1cbe36b5ae4097a2ff5d1), [`20fb06e`](https://github.com/marco-lepore/yage/commit/20fb06e5c808da0c1ef42e45526432ed675765f2), [`bea7218`](https://github.com/marco-lepore/yage/commit/bea7218cd64809a68f77d9ac6dddb6e9ae059326), [`500c988`](https://github.com/marco-lepore/yage/commit/500c988f0a51937b5d3301daa79137cc68a4e4da), [`dd25e67`](https://github.com/marco-lepore/yage/commit/dd25e671e45e45efa25dd0d3d1d14724fb5474cf), [`56285cd`](https://github.com/marco-lepore/yage/commit/56285cd0cdd59e95c8bde39128f180a281adf08d), [`400d631`](https://github.com/marco-lepore/yage/commit/400d631250a7139da20b6e8235d83cce01f03355), [`baf2d43`](https://github.com/marco-lepore/yage/commit/baf2d4317e36f284787de78422ecf20b9bdb3d75), [`bea7218`](https://github.com/marco-lepore/yage/commit/bea7218cd64809a68f77d9ac6dddb6e9ae059326), [`0d13328`](https://github.com/marco-lepore/yage/commit/0d13328ede51c248a2826c703e1363c9e3c0c98b), [`d20459f`](https://github.com/marco-lepore/yage/commit/d20459f155720c165d1a58fbea95245d3ae34a56), [`1bdcdc6`](https://github.com/marco-lepore/yage/commit/1bdcdc629ca5d6219baa95c4cc75e217f377fa07), [`1d233ff`](https://github.com/marco-lepore/yage/commit/1d233ff1530c9bab8ae32d4ad5423318835397b0), [`285deae`](https://github.com/marco-lepore/yage/commit/285deaef0802d99db4344212becb5159cf953330), [`cd014b8`](https://github.com/marco-lepore/yage/commit/cd014b818f2f97c10825552d6e4feccca77fb640), [`bc74a98`](https://github.com/marco-lepore/yage/commit/bc74a98ea2fc9af59f2828645919c3a0c9b43840), [`fe80a11`](https://github.com/marco-lepore/yage/commit/fe80a11e58ac70d99663c86f63aa75600d69ce02), [`fdda394`](https://github.com/marco-lepore/yage/commit/fdda394efd47114e097a569e28b3952cd0b5305a), [`474c65c`](https://github.com/marco-lepore/yage/commit/474c65c21b077ae40870869f82cfc953e693d242), [`fe37e81`](https://github.com/marco-lepore/yage/commit/fe37e817348b7dc6b636eee3638f47a094304c73), [`162ce3f`](https://github.com/marco-lepore/yage/commit/162ce3fe615dcb03e64a5dc6a050d32e734249ad), [`6b50108`](https://github.com/marco-lepore/yage/commit/6b50108c3fac00459f14d60c4f4079708fb905e3), [`b4b7da5`](https://github.com/marco-lepore/yage/commit/b4b7da5aacb69e700f56efd7383fc6a2ed9caf41), [`0bb4f74`](https://github.com/marco-lepore/yage/commit/0bb4f74b1dd5fddb8fee69ddaed2b7bbb1256023), [`66f812e`](https://github.com/marco-lepore/yage/commit/66f812e4ec6b3a25a6ec08b4d6ac027d94d9c98b), [`5b4ecaf`](https://github.com/marco-lepore/yage/commit/5b4ecaf3c19098e2f9d9e85c1246a3769994de7f), [`837fe35`](https://github.com/marco-lepore/yage/commit/837fe3579c5268ab591b380fcea23257ec919f68), [`1f0f90f`](https://github.com/marco-lepore/yage/commit/1f0f90f442a66fd6ebaf7e36e75a3ebc830e104d), [`28532d4`](https://github.com/marco-lepore/yage/commit/28532d4fe5c8d853d465c7e8f373783d4ab83bd6), [`9d3957b`](https://github.com/marco-lepore/yage/commit/9d3957b163d5b468a412436fb3e6216918bde9be)]:
  - @yagejs/core@0.13.0
  - @yagejs/renderer@0.13.0
  - @yagejs/debug@0.13.0

## 0.3.0

### Patch Changes

- [#365](https://github.com/marco-lepore/yage/pull/365) [`0f9d0bc`](https://github.com/marco-lepore/yage/commit/0f9d0bce27dd933d562fa6c9c66696b647574e69) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Add `pointer` to the drive context, so a scenario can click the game's own
  menus.

  `ctx.input` writes engine input state and never reaches a `@yagejs/ui`
  element. `ctx.pointer` has the renderer deliver real pointer events, so a
  build menu, a pause screen or a confirm dialog is drivable from a scenario.

  ```ts
  const hit = pointer.click({ x: 70, y: 30 });
  expect(hit.path.some((node) => node.type === "UIButton")).toBe(true);
  ```

  Every call is synchronous: it dispatches and returns, spending no frame. The
  clicked handler has already run when the call returns; engine input state
  reflects the press after `await step(1)`.

- [#392](https://github.com/marco-lepore/yage/pull/392) [`ce75bb9`](https://github.com/marco-lepore/yage/commit/ce75bb9f245266f5f382232c25b9e77b66c25b0a) Thanks [@marco-lepore](https://github.com/marco-lepore)! - The lab installs the engine's Inspector itself before the engine starts, because the panel reads it before `DebugPlugin` installs. `LabApi` exposes it as `inspector`, which an out-of-page driver reads in place of the removed `engine.inspector`.

- Updated dependencies [[`a1d07ae`](https://github.com/marco-lepore/yage/commit/a1d07ae42d858cf8e94f4bb8414096bdd4a09c16), [`0c90d77`](https://github.com/marco-lepore/yage/commit/0c90d774bdbda47f5a95c92ab7aef11d7a19e7b9), [`ff80b80`](https://github.com/marco-lepore/yage/commit/ff80b80347c097092555ad0a6099bc14b62a7640), [`1f45e38`](https://github.com/marco-lepore/yage/commit/1f45e38d108b17e37a807c209b5d84159b88867c), [`6888d06`](https://github.com/marco-lepore/yage/commit/6888d06c6fdf2361f41c5521ebdda83dc833b6c4), [`a7fd74e`](https://github.com/marco-lepore/yage/commit/a7fd74e75347a7a1b56ab18fcfb55f2f5cf4da46), [`1520781`](https://github.com/marco-lepore/yage/commit/15207819383c8f9ea7ea299bf46aba07a0ee1a53), [`1520781`](https://github.com/marco-lepore/yage/commit/15207819383c8f9ea7ea299bf46aba07a0ee1a53), [`1520781`](https://github.com/marco-lepore/yage/commit/15207819383c8f9ea7ea299bf46aba07a0ee1a53), [`0f9d0bc`](https://github.com/marco-lepore/yage/commit/0f9d0bce27dd933d562fa6c9c66696b647574e69), [`0f9d0bc`](https://github.com/marco-lepore/yage/commit/0f9d0bce27dd933d562fa6c9c66696b647574e69), [`8e2ea03`](https://github.com/marco-lepore/yage/commit/8e2ea031ab3dd93c2ae09177eb833e8ccd9a2681), [`908622a`](https://github.com/marco-lepore/yage/commit/908622adcf1a401251539e9edd081ad7ffc7e642), [`082897e`](https://github.com/marco-lepore/yage/commit/082897ef31a1e663dea482c77848101cbc0c5af1), [`ce75bb9`](https://github.com/marco-lepore/yage/commit/ce75bb9f245266f5f382232c25b9e77b66c25b0a), [`ce75bb9`](https://github.com/marco-lepore/yage/commit/ce75bb9f245266f5f382232c25b9e77b66c25b0a), [`ce75bb9`](https://github.com/marco-lepore/yage/commit/ce75bb9f245266f5f382232c25b9e77b66c25b0a), [`3bab027`](https://github.com/marco-lepore/yage/commit/3bab0271c916cd65f7e7dbe17388f7f7cedf20ff), [`851310c`](https://github.com/marco-lepore/yage/commit/851310c54e04f5cdb52819050ca0a50f36b8e4c3), [`ba12b2f`](https://github.com/marco-lepore/yage/commit/ba12b2f0f851c2472abed23878b9598e57024d5f), [`847ce80`](https://github.com/marco-lepore/yage/commit/847ce80baad0ed2a18569db9f28f185c61ab7c35), [`847ce80`](https://github.com/marco-lepore/yage/commit/847ce80baad0ed2a18569db9f28f185c61ab7c35), [`3bab027`](https://github.com/marco-lepore/yage/commit/3bab0271c916cd65f7e7dbe17388f7f7cedf20ff), [`5efe5f6`](https://github.com/marco-lepore/yage/commit/5efe5f6de138b71048e6f4752ed74647a9fc3e76), [`d6b8138`](https://github.com/marco-lepore/yage/commit/d6b813836696a1b8afd8f6cdf7ae1ddaf83f94e8), [`d6b8138`](https://github.com/marco-lepore/yage/commit/d6b813836696a1b8afd8f6cdf7ae1ddaf83f94e8), [`7ac9d9d`](https://github.com/marco-lepore/yage/commit/7ac9d9d0fd806e5ebd552b92ef9df7eb9b897210), [`7aba1d9`](https://github.com/marco-lepore/yage/commit/7aba1d91bef7d4172a18cb8e88092cbebab3d09b), [`7aba1d9`](https://github.com/marco-lepore/yage/commit/7aba1d91bef7d4172a18cb8e88092cbebab3d09b)]:
  - @yagejs/core@0.12.0
  - @yagejs/debug@0.12.0
  - @yagejs/renderer@0.12.0

## 0.2.0

### Minor Changes

- [#328](https://github.com/marco-lepore/yage/pull/328) [`05492cb`](https://github.com/marco-lepore/yage/commit/05492cb8e27f89fe82fedd6e307afa2f90d1f68f) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Keep diagnostic frames, clock control, and scene state consistent.
  - Use Inspector time leases for play, stepping, and driven runs. Competing clock commands reject, and `whileStopped` passes its lease to the callback.
  - Clear retained events after the old scene exits and before the new scene enters, preserving new entry events for event waits. Skip default transitions on first mount and rebuilds so the scene reaches its initial state without advancing the frozen clock.
  - Reject non-finite control bounds and steps, including overflowing default ranges, before storing a control definition.

### Patch Changes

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

- [#320](https://github.com/marco-lepore/yage/pull/320) [`0ca4c91`](https://github.com/marco-lepore/yage/commit/0ca4c91b46a7d147da803d0d6db54e8e1b5489ce) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Make input lifetimes explicit and keep every edge on the shared input path.

  Drive sustained scenario actions through one action source per drive context, preserving press, hold, and release behavior with the current input API. Release the source after recording the drive result so a held action cannot affect a later drive.

- [#290](https://github.com/marco-lepore/yage/pull/290) [`037d3db`](https://github.com/marco-lepore/yage/commit/037d3db86ef41840056e2eb8a1ce035a795dc3f7) Thanks [@marco-lepore](https://github.com/marco-lepore)! - `LabApi.drive(fn, opts?)` runs a callback against the currently mounted
  scenario, from `window.__yageLab__` in the browser console. `fn` gets the same
  context a scenario's own `drive` receives — `step`, `until`, `input`,
  `events`, `expect`, `capture` — so code tried at the console can be pasted
  straight into a scenario's `drive` unchanged.

  Unlike `run()`, `drive()` does not rebuild the scene first: it drives the
  scene as it stands, after a `run()`, after manual play, or after a previous
  `drive()` call, mutations included. Pass `{ rebuild: true }` to rebuild first,
  the way `run()` does. The scenario does not need its own declared `drive`,
  and a throw inside the callback — including a failed `expect` — resolves with
  `ok: false` rather than rejecting the promise.

  `DriveResult`'s `ok: true` branch now carries a `value` field with whatever
  the driven callback returned.

- [#295](https://github.com/marco-lepore/yage/pull/295) [`aed53f7`](https://github.com/marco-lepore/yage/commit/aed53f7f5679f824846dee3c55c0342f7f07cf98) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Add a frame budget and scoped key holds to the lab drive context

  `__yageLab__.drive(fn, { maxFrames })` bounds an ad-hoc run: once the budget is
  spent the callback is stopped and the result is `{ ok: false, timedOut: true }`.
  It defaults to 10,000 frames and takes `Infinity` to disable it; any other
  value has to be a non-negative integer, and one the guard could not act on is
  rejected at the call rather than leaving the run unbounded. A scenario's
  own `drive` is unbounded, as before.

  Every drive result carries `state` — the keys and actions held when the run
  ended, plus the scene stack — captured before synthetic input is released.

  The context gains `input.whileHolding(codes, fn)`, which holds `codes` for the
  duration of `fn` and then restores what was held before, even when `fn` throws,
  and `framesUsed`, a live count of the frames the run has spent:

  ```ts
  await ctx.input.whileHolding(["KeyD"], async () => {
    while (ctx.framesUsed < 900 && !atExit()) {
      if (ground.grounded && gapAhead(body, 48)) {
        await jumpGap(ctx);
        continue;
      }
      await ctx.step(1);
    }
  });
  ```

  Nesting `whileHolding` layers holds by scope even when the code sets overlap:
  a code already down on entry is left alone at both ends, so an inner maneuver
  adds keys without dropping the ones already held.

- Updated dependencies [[`d2adfed`](https://github.com/marco-lepore/yage/commit/d2adfedb0e5d15269fe941a3a24f23ddb0126aa4), [`d951322`](https://github.com/marco-lepore/yage/commit/d951322da3dff3adfc532732f1578cc6f1149fa7), [`dc42ba4`](https://github.com/marco-lepore/yage/commit/dc42ba40cd3bbd04c8ff27bf4e8721f274dde034), [`dc42ba4`](https://github.com/marco-lepore/yage/commit/dc42ba40cd3bbd04c8ff27bf4e8721f274dde034), [`56570ae`](https://github.com/marco-lepore/yage/commit/56570ae539b98d2eefa000898c71eabea28df571), [`daa8214`](https://github.com/marco-lepore/yage/commit/daa821458a69d14176f5c5aebc3f4204348ddb0c), [`daa8214`](https://github.com/marco-lepore/yage/commit/daa821458a69d14176f5c5aebc3f4204348ddb0c), [`c105024`](https://github.com/marco-lepore/yage/commit/c105024b5402c11dc36da52b08f6ab39354da8a5), [`c8ad215`](https://github.com/marco-lepore/yage/commit/c8ad215530681caeb63484cc07b118cd977a5ba5), [`08b0d06`](https://github.com/marco-lepore/yage/commit/08b0d06b63a44a51bd6f8e8308574fd41c96af59), [`08b0d06`](https://github.com/marco-lepore/yage/commit/08b0d06b63a44a51bd6f8e8308574fd41c96af59), [`33d00e3`](https://github.com/marco-lepore/yage/commit/33d00e37801a300710cc10de0352b1aa1b1ba2f1), [`1b12043`](https://github.com/marco-lepore/yage/commit/1b120433e9570b21f5748c8cfaaf98bc781c4a62), [`7275620`](https://github.com/marco-lepore/yage/commit/7275620756183b22de3df1009e1e07615db9b40e), [`daa8214`](https://github.com/marco-lepore/yage/commit/daa821458a69d14176f5c5aebc3f4204348ddb0c), [`4bab66f`](https://github.com/marco-lepore/yage/commit/4bab66f0e34a387155bbc7168b048dcac167525f), [`cfde97d`](https://github.com/marco-lepore/yage/commit/cfde97de2c94416cb5bbab26a12f9c290e6b66cf), [`47bf729`](https://github.com/marco-lepore/yage/commit/47bf7297056a506d5d21cbedaa3568a363d22051), [`9b9fe07`](https://github.com/marco-lepore/yage/commit/9b9fe07d7f32219c0e9aa37265b526cdc5924ce8), [`9e194ec`](https://github.com/marco-lepore/yage/commit/9e194ec386a74c0f1ad5699c3c0db183aa86f1b1), [`9e194ec`](https://github.com/marco-lepore/yage/commit/9e194ec386a74c0f1ad5699c3c0db183aa86f1b1), [`05492cb`](https://github.com/marco-lepore/yage/commit/05492cb8e27f89fe82fedd6e307afa2f90d1f68f), [`05492cb`](https://github.com/marco-lepore/yage/commit/05492cb8e27f89fe82fedd6e307afa2f90d1f68f), [`05492cb`](https://github.com/marco-lepore/yage/commit/05492cb8e27f89fe82fedd6e307afa2f90d1f68f), [`56570ae`](https://github.com/marco-lepore/yage/commit/56570ae539b98d2eefa000898c71eabea28df571), [`aed53f7`](https://github.com/marco-lepore/yage/commit/aed53f7f5679f824846dee3c55c0342f7f07cf98), [`72c2d67`](https://github.com/marco-lepore/yage/commit/72c2d6752afd33de8e616626d436b4b85d4512bf), [`ba57361`](https://github.com/marco-lepore/yage/commit/ba5736175e8b3e06157e680b4b66d10eb8d06823), [`aa5b78e`](https://github.com/marco-lepore/yage/commit/aa5b78e18b56d17bdca4ffb8299c8ea83979e05a), [`439d0e2`](https://github.com/marco-lepore/yage/commit/439d0e205228bee15d8d79607abdba5731b0873b), [`1b12043`](https://github.com/marco-lepore/yage/commit/1b120433e9570b21f5748c8cfaaf98bc781c4a62), [`56570ae`](https://github.com/marco-lepore/yage/commit/56570ae539b98d2eefa000898c71eabea28df571), [`aaf1279`](https://github.com/marco-lepore/yage/commit/aaf1279455bc655681cf15c8edc64b1407b2a823), [`8064fa6`](https://github.com/marco-lepore/yage/commit/8064fa64099feeb1d164360b668e0721a14b7bbe), [`8064fa6`](https://github.com/marco-lepore/yage/commit/8064fa64099feeb1d164360b668e0721a14b7bbe), [`8f11936`](https://github.com/marco-lepore/yage/commit/8f119362281bf31ab59b8b907816886922aaf18f), [`b087462`](https://github.com/marco-lepore/yage/commit/b087462ab2ae27bebb7ce274402c9e278f6d472a), [`8bb9e0b`](https://github.com/marco-lepore/yage/commit/8bb9e0b905017ac724f70fc8fe55014605563e88), [`8d7b5e3`](https://github.com/marco-lepore/yage/commit/8d7b5e3fe395898c7f4cbde0b352acc2713e6559), [`8d7b5e3`](https://github.com/marco-lepore/yage/commit/8d7b5e3fe395898c7f4cbde0b352acc2713e6559), [`8d7b5e3`](https://github.com/marco-lepore/yage/commit/8d7b5e3fe395898c7f4cbde0b352acc2713e6559), [`b64cd45`](https://github.com/marco-lepore/yage/commit/b64cd453a65a83899b9e8d5fecf4ad43bf1eb3d4), [`ff52a8a`](https://github.com/marco-lepore/yage/commit/ff52a8a4816b18f7de5309ab08606183db67e071)]:
  - @yagejs/renderer@0.11.0
  - @yagejs/core@0.11.0
  - @yagejs/debug@0.11.0

## 0.1.1

### Patch Changes

- [#242](https://github.com/marco-lepore/yage/pull/242) [`b842574`](https://github.com/marco-lepore/yage/commit/b842574da58dacbb367adcf5ed27a061e73a381d) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Panel changes for tuning a scenario without losing your place.
  - The sidebar, the stage and the controls column each scroll on their own and
    the page never scrolls, so a long scenario list no longer moves the canvas.
  - A filter box above the scenario list matches a scenario's title, the group
    names in it, and its file path.
  - Group headings fold. A filter opens whatever groups hold a match and
    clearing it restores the folds.
  - `copy JSON` on the Controls heading puts every current control value on the
    clipboard as one JSON object.
  - `→ right` moves the controls into a column beside the stage, where the whole
    list is visible instead of four rows at a time.
  - The canvas takes keyboard focus when clicked. While it has focus the browser
    does not scroll on space, the arrow keys, page up and down, or home and end;
    the game still receives those keys.

- [#254](https://github.com/marco-lepore/yage/pull/254) [`2e161fd`](https://github.com/marco-lepore/yage/commit/2e161fdeb90ce45ec179e7c242e44b1301ad2abc) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Four fixes to what a scenario run reports and how it plays.
  - A failed assertion prints the values it compared in full. A message carrying a
    joined list or a serialized object reaches the `yage-lab test` report whole
    instead of stopping at 40 characters.
  - `step(frames, { dtMs })` and `until(predicate, { maxFrames, dtMs })` set the
    milliseconds one frame simulates, for that call only. A drive can exercise a
    frame rate that does not divide into the fixed 1/60s step, which is what it
    takes to catch a reader sampling the simulated pose rather than the
    interpolated one.
  - The panel's **real time** checkbox, beside **Run**, plays a driven run at one
    engine frame per browser animation frame, so a long drive shows its motion
    rather than its end state. `yage-lab test` runs every drive unpaced.
  - `--screenshot-view camera` captures the camera's virtual viewport at the
    game's virtual resolution, so a PNG's size does not follow the scene's drawn
    extents. The default `content` view keeps those extents and warns when the
    image it would produce exceeds the GPU texture limit. Past that limit a
    capture comes back blank while every scenario still reports passing.

## 0.1.0

### Minor Changes

- [#234](https://github.com/marco-lepore/yage/pull/234) [`ddf0702`](https://github.com/marco-lepore/yage/commit/ddf07024339af358091a580880c31a05a8b53d6a) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Add `@yagejs-tools/lab`, a scenario browser for YAGE games.

  Scenarios live in `*.scenario.ts` files next to the code they exercise, and
  either build a situation with `setup` or mount a `Scene` the game already has.
  The lab finds them, boots one engine from the project's `lab/harness.ts`, and
  rebuilds the scene whenever a control changes — so one entity, one scene or one
  mechanic can be looked at and tuned without running the whole game. Directories
  become the list's nesting, and a file can hold several scenarios that share its
  helpers.

  ```ts
  // src/entities/ball.scenario.ts  →  listed under entities › ball
  export default defineScenario({
    controls: {
      bounce: control.number(0.6, { min: 0, max: 0.95, step: 0.05 }),
    },
    setup(scene, c) {
      /* spawn the balls */
    },

    async drive({ scene, step, expect }) {
      const ball = scene.findByKey("ball-0");
      if (!ball) throw new Error("no ball-0");
      const transform = ball.get(Transform);
      const startY = transform.position.y;
      await step(120);
      expect(transform.position.y).toBeGreaterThan(startY);
    },
  });
  ```

  The `yage-lab` command has four subcommands: `init` writes the harness,
  prefilled from the project's `@yagejs/*` dependencies; `dev` serves the
  browser; `build` writes it as a static site; and `test` runs every scenario in
  headless chromium and exits non-zero if one failed. All four extend the
  project's own `vite.config.ts`, so scenarios run under the same plugins and
  transforms the game uses.

  A scenario carrying a `drive` plays itself and asserts on the result, over an
  exact number of frames rather than wall-clock time. One without is still
  mounted and stepped, so `yage-lab test` is a smoke test before any drive
  exists.

  Three entry points: the grammar (`defineScenario`, `defineHarness`, `control`),
  `./runner` for the browser shell, and `./vite` for the plugin. Engine packages
  are peer dependencies; `@playwright/test` is an optional peer, needed only by
  `yage-lab test`.
