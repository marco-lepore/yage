# @yagejs/particles

## 0.13.0

### Minor Changes

- [#431](https://github.com/marco-lepore/yage/pull/431) [`e951f35`](https://github.com/marco-lepore/yage/commit/e951f35ba0fa427659add9ab4f12bd53549ff41f) Thanks [@marco-lepore](https://github.com/marco-lepore)! - `ParticleEmitterComponent` has `visible` and `alpha`, and hands out its Pixi object under one name, `renderObject`.
  - `visible` hides or shows every particle. A hidden emitter keeps emitting and ageing its particles. A value written while the entity is dormant is remembered and applied on activation, and a hide is kept across a `setActive(false)` / `setActive(true)` cycle.
  - `alpha` sets the whole emitter's opacity, multiplied into the opacity each particle gets from the `alpha`, `alphaFadeIn` and `alphaFadeOut` options. It throws on a non-finite value.
  - Breaking: `ParticleEmitterComponent.container` is removed. Hide or fade an emitter through its `visible` and `alpha`.

- [#419](https://github.com/marco-lepore/yage/pull/419) [`5ffc62f`](https://github.com/marco-lepore/yage/commit/5ffc62f0cb8a73c92880a09c2101d52cedfdaf03) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Raise the PixiJS peer or dependency range from `^8.8.0` to `^8.22.0`.

  **Breaking:** a game on PixiJS 8.8 to 8.21 must upgrade to 8.22 or newer.

  Pixi 8.21.0 throws when nested filters draw after the renderer resizes, and 8.16.0 to 8.17.1 corrupt filters and render textures on iOS 18.0 and 18.1.

### Patch Changes

- [#423](https://github.com/marco-lepore/yage/pull/423) [`b804d22`](https://github.com/marco-lepore/yage/commit/b804d226cd8be730c6a2519d92789e929f7dc526) Thanks [@marco-lepore](https://github.com/marco-lepore)! - `ParticleEmitterComponent` has `zIndex` and `sortOffset`. `zIndex` orders the emitter among its siblings on a layer without `sort`; on a sorted layer, `ySort` keys the emitter at its entity's y plus `sortOffset`, and a non-zero `zIndex` logs one development warning. Both throw on a non-finite value.

- [#506](https://github.com/marco-lepore/yage/pull/506) [`3efa6db`](https://github.com/marco-lepore/yage/commit/3efa6db3b9ed7deb90d777f91be89a39df2e0303) Thanks [@marco-lepore](https://github.com/marco-lepore)! - The `Entity "X" already has component Y.` error from `entity.add()` now says what to do instead. It names a child entity (`entity.spawnChild(name)`) for the second component. It notes that a subclass beside the base works only for a component that runs its own update, because a system that looks a component up by its class finds the base instance. The message starts with the same sentence as before, and an entity still holds one component per exact class.
  - `@yagejs/core`: new optional `static duplicateHint?: string` on `Component`. The error appends the class's hint; subclasses inherit it.
  - `@yagejs/renderer`: `VisualComponent` sets a hint pointing to one `ContainerComponent` for several parts on one layer and a child entity for a visual on another layer.
  - `@yagejs/particles`: `ParticleEmitterComponent` sets a hint pointing to one child entity per emitter.

- [#469](https://github.com/marco-lepore/yage/pull/469) [`fc6fc9e`](https://github.com/marco-lepore/yage/commit/fc6fc9e8ceab4a17aa710bb6fd8688550515ab83) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Document what `scale` multiplies: the texture's size. A built-in shape is
  64×64 px unless its `size` is set (`"line"` 64×8, `"pixel"` 1×1), and a
  `texture` keeps its own size, so `scale: 0.25` on a default `"softCircle"`
  covers 16×16 px.

- [#632](https://github.com/marco-lepore/yage/pull/632) [`4a71211`](https://github.com/marco-lepore/yage/commit/4a71211f8ef2288646ce210e708a0bedcd6dc952) Thanks [@marco-lepore](https://github.com/marco-lepore)! - `ParticleEmitterComponent` logs a development warning, once per engine, when it is first used and `ParticlesPlugin` is not installed. Without the plugin no emitter runs: nothing emits continuously, and burst particles stay where they were spawned and never expire.

- Updated dependencies [[`3f8cfec`](https://github.com/marco-lepore/yage/commit/3f8cfeceb883f41fc3a19afc4865d2af16d23229), [`a87e2c9`](https://github.com/marco-lepore/yage/commit/a87e2c9fff481bccb473eb49efdc291d222e6e97), [`e26bb25`](https://github.com/marco-lepore/yage/commit/e26bb252286c83cb6cec5a745420a1458b717bad), [`8d6aaf4`](https://github.com/marco-lepore/yage/commit/8d6aaf48d1729efb4a196aaa65063f9686c128f0), [`50b2571`](https://github.com/marco-lepore/yage/commit/50b257162a4455b7ad3c27385c613b9fa649f7e3), [`dc3a4e8`](https://github.com/marco-lepore/yage/commit/dc3a4e8b5e8575f401272f4a8eaeea8fc3480a08), [`f1fd135`](https://github.com/marco-lepore/yage/commit/f1fd135688ad66a23b7ed49caebc8574c8fc877f), [`a3f9820`](https://github.com/marco-lepore/yage/commit/a3f98209aa06572323ff7f4f6b3e94b418d2dc0a), [`04603a7`](https://github.com/marco-lepore/yage/commit/04603a7a620a14876336c6054471f6dbd2d8a117), [`4e9028d`](https://github.com/marco-lepore/yage/commit/4e9028d589e43a157600b157a7605493fd63972b), [`3ad2ead`](https://github.com/marco-lepore/yage/commit/3ad2eadc2426245c50422328e1ec02472d827dbd), [`462d172`](https://github.com/marco-lepore/yage/commit/462d172b1b52b0ca9d50cd07607dd020be3f3079), [`3bd9fec`](https://github.com/marco-lepore/yage/commit/3bd9fec2ea419bc21a423c3802451e0ca80d2599), [`5317ff3`](https://github.com/marco-lepore/yage/commit/5317ff39cc3046753bc8284cac461cb58b25568d), [`8b3b135`](https://github.com/marco-lepore/yage/commit/8b3b1358e8592d82447927fecf9b842520f90007), [`c3569e2`](https://github.com/marco-lepore/yage/commit/c3569e248607d88c82a6307b6594629e6e3dbf3c), [`8b972f0`](https://github.com/marco-lepore/yage/commit/8b972f07b27d476de6b1c617fd1adc001dfb5e8e), [`77859c8`](https://github.com/marco-lepore/yage/commit/77859c8b19ce7bb86d74e318912fa48da7cfa75e), [`d9f1119`](https://github.com/marco-lepore/yage/commit/d9f1119186459f25786af0e78509f9fb4b21bdc3), [`ba82273`](https://github.com/marco-lepore/yage/commit/ba822735627cf5350a844c7052e7c184bba0ac62), [`6dc14e6`](https://github.com/marco-lepore/yage/commit/6dc14e6aeea0b8d3e8fb17677017b44985971206), [`b804d22`](https://github.com/marco-lepore/yage/commit/b804d226cd8be730c6a2519d92789e929f7dc526), [`3efa6db`](https://github.com/marco-lepore/yage/commit/3efa6db3b9ed7deb90d777f91be89a39df2e0303), [`f3f2d71`](https://github.com/marco-lepore/yage/commit/f3f2d7163c1d8f3f67c402771a8ad297f64a0a83), [`f3f2d71`](https://github.com/marco-lepore/yage/commit/f3f2d7163c1d8f3f67c402771a8ad297f64a0a83), [`da918bb`](https://github.com/marco-lepore/yage/commit/da918bbb3042779088e082875dfb93ba45380a6a), [`73d6c1c`](https://github.com/marco-lepore/yage/commit/73d6c1c0104a8feec4dc4609ba444e8e3dd0863a), [`54dda37`](https://github.com/marco-lepore/yage/commit/54dda3729915eceed989fa031a19a55190aa5afb), [`1a0500d`](https://github.com/marco-lepore/yage/commit/1a0500d0b9e7d48d0e0d1c494e17d733b08c4bc8), [`68e2ce5`](https://github.com/marco-lepore/yage/commit/68e2ce5134d9962b637b735204a5446987be5d1f), [`2b18682`](https://github.com/marco-lepore/yage/commit/2b186820083790ad1c0a7e6c8bb43df54ed8c70e), [`a5cd7a6`](https://github.com/marco-lepore/yage/commit/a5cd7a655dccbbf935234b38f0a2e3516d8c4544), [`5ffc62f`](https://github.com/marco-lepore/yage/commit/5ffc62f0cb8a73c92880a09c2101d52cedfdaf03), [`5ffc62f`](https://github.com/marco-lepore/yage/commit/5ffc62f0cb8a73c92880a09c2101d52cedfdaf03), [`05bdeb6`](https://github.com/marco-lepore/yage/commit/05bdeb644ef30f539a6bb89086bacdb8f22223da), [`590c7d2`](https://github.com/marco-lepore/yage/commit/590c7d2f0a024c27dc3c37e2272c90a59c8e1b0f), [`590c7d2`](https://github.com/marco-lepore/yage/commit/590c7d2f0a024c27dc3c37e2272c90a59c8e1b0f), [`590c7d2`](https://github.com/marco-lepore/yage/commit/590c7d2f0a024c27dc3c37e2272c90a59c8e1b0f), [`45e268e`](https://github.com/marco-lepore/yage/commit/45e268e7bd934980173f18ea1de02a08f01684de), [`733bcda`](https://github.com/marco-lepore/yage/commit/733bcdabafcd32c2fd56cb48de884475df201282), [`5b4ecaf`](https://github.com/marco-lepore/yage/commit/5b4ecaf3c19098e2f9d9e85c1246a3769994de7f), [`ed846ec`](https://github.com/marco-lepore/yage/commit/ed846ec53445ac77bf356b08e87a2184038dc171), [`86f16a8`](https://github.com/marco-lepore/yage/commit/86f16a83127becd0d6fa8d10b869acaa4116cb9f), [`2b20ff6`](https://github.com/marco-lepore/yage/commit/2b20ff64d381f0194835c17ec89275a6825333d3), [`3aae2f1`](https://github.com/marco-lepore/yage/commit/3aae2f10761263a32d2790b86665941335566239), [`8ad84c6`](https://github.com/marco-lepore/yage/commit/8ad84c6b8a52acd3921bff3edd82866b43dc1903), [`c6b3fe2`](https://github.com/marco-lepore/yage/commit/c6b3fe22637c5ecaa659818977f54bc6d29f3d74), [`351cb63`](https://github.com/marco-lepore/yage/commit/351cb63eb280860fc903237c33d9b1d37d4b9751), [`207d373`](https://github.com/marco-lepore/yage/commit/207d373f73e3b6aff8a1cbe36b5ae4097a2ff5d1), [`20fb06e`](https://github.com/marco-lepore/yage/commit/20fb06e5c808da0c1ef42e45526432ed675765f2), [`bea7218`](https://github.com/marco-lepore/yage/commit/bea7218cd64809a68f77d9ac6dddb6e9ae059326), [`500c988`](https://github.com/marco-lepore/yage/commit/500c988f0a51937b5d3301daa79137cc68a4e4da), [`dd25e67`](https://github.com/marco-lepore/yage/commit/dd25e671e45e45efa25dd0d3d1d14724fb5474cf), [`56285cd`](https://github.com/marco-lepore/yage/commit/56285cd0cdd59e95c8bde39128f180a281adf08d), [`400d631`](https://github.com/marco-lepore/yage/commit/400d631250a7139da20b6e8235d83cce01f03355), [`baf2d43`](https://github.com/marco-lepore/yage/commit/baf2d4317e36f284787de78422ecf20b9bdb3d75), [`0d13328`](https://github.com/marco-lepore/yage/commit/0d13328ede51c248a2826c703e1363c9e3c0c98b), [`d20459f`](https://github.com/marco-lepore/yage/commit/d20459f155720c165d1a58fbea95245d3ae34a56), [`1bdcdc6`](https://github.com/marco-lepore/yage/commit/1bdcdc629ca5d6219baa95c4cc75e217f377fa07), [`1d233ff`](https://github.com/marco-lepore/yage/commit/1d233ff1530c9bab8ae32d4ad5423318835397b0), [`285deae`](https://github.com/marco-lepore/yage/commit/285deaef0802d99db4344212becb5159cf953330), [`cd014b8`](https://github.com/marco-lepore/yage/commit/cd014b818f2f97c10825552d6e4feccca77fb640), [`bc74a98`](https://github.com/marco-lepore/yage/commit/bc74a98ea2fc9af59f2828645919c3a0c9b43840), [`fe80a11`](https://github.com/marco-lepore/yage/commit/fe80a11e58ac70d99663c86f63aa75600d69ce02), [`fdda394`](https://github.com/marco-lepore/yage/commit/fdda394efd47114e097a569e28b3952cd0b5305a), [`474c65c`](https://github.com/marco-lepore/yage/commit/474c65c21b077ae40870869f82cfc953e693d242), [`fe37e81`](https://github.com/marco-lepore/yage/commit/fe37e817348b7dc6b636eee3638f47a094304c73), [`162ce3f`](https://github.com/marco-lepore/yage/commit/162ce3fe615dcb03e64a5dc6a050d32e734249ad), [`6b50108`](https://github.com/marco-lepore/yage/commit/6b50108c3fac00459f14d60c4f4079708fb905e3), [`b4b7da5`](https://github.com/marco-lepore/yage/commit/b4b7da5aacb69e700f56efd7383fc6a2ed9caf41), [`0bb4f74`](https://github.com/marco-lepore/yage/commit/0bb4f74b1dd5fddb8fee69ddaed2b7bbb1256023), [`66f812e`](https://github.com/marco-lepore/yage/commit/66f812e4ec6b3a25a6ec08b4d6ac027d94d9c98b), [`5b4ecaf`](https://github.com/marco-lepore/yage/commit/5b4ecaf3c19098e2f9d9e85c1246a3769994de7f), [`837fe35`](https://github.com/marco-lepore/yage/commit/837fe3579c5268ab591b380fcea23257ec919f68), [`1f0f90f`](https://github.com/marco-lepore/yage/commit/1f0f90f442a66fd6ebaf7e36e75a3ebc830e104d), [`28532d4`](https://github.com/marco-lepore/yage/commit/28532d4fe5c8d853d465c7e8f373783d4ab83bd6), [`9d3957b`](https://github.com/marco-lepore/yage/commit/9d3957b163d5b468a412436fb3e6216918bde9be)]:
  - @yagejs/core@0.13.0
  - @yagejs/renderer@0.13.0

## 0.12.0

### Minor Changes

- [#364](https://github.com/marco-lepore/yage/pull/364) [`6fa0712`](https://github.com/marco-lepore/yage/commit/6fa07120abe2bce190a707c2711a3e6c1b7d764a) Thanks [@marco-lepore](https://github.com/marco-lepore)! - A particle emitter now copies the configuration it is constructed with.

  Nested values used to be kept by reference — a `[min, max]` array, a `Lerped` pair, `gravity`, `spawnOffset` — and the emitter re-read them at every spawn. Changing one after construction therefore changed future particles. That was never a documented technique, it depended on the value's shape (`angle: [0.3, 0.3]` was shared while `angle: 0.3` was not), and it slipped past the checks that run once at construction, so a `NaN` written into a range array reached every particle's velocity unnoticed.

  Each of those values is now copied, so changing the object you passed in does nothing. No type error surfaces this: a build that relied on it keeps compiling and stops following the object.

  Runtime changes go through the surfaces that exist for them:

  ```ts
  emitter.configure({ angle: [aim - 0.2, aim + 0.2] }); // from now on
  emitter.burst(2, x, y, { angle: [aim - 0.2, aim + 0.2] }); // this burst only
  ```

### Patch Changes

- [#364](https://github.com/marco-lepore/yage/pull/364) [`e8c93f5`](https://github.com/marco-lepore/yage/commit/e8c93f57bef781765abe236ded02a136ba4739d7) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Fade particles in and out with `alphaFadeIn` and `alphaFadeOut`.

  Both are fractions of a particle's own lifetime, 0-1, and both default to 0. They multiply whatever `alpha` produces rather than replacing it, so a particle can fade in, hold the value `alpha` gives it, and fade out:

  ```ts
  { lifetime: [1, 2], alpha: 0.6, alphaFadeIn: 0.15, alphaFadeOut: 0.4 }
  ```

  `configure({ alphaFadeIn, alphaFadeOut })` changes both after construction. Both are read from the emitter every frame for every live particle, like `gravity` and `damping`, so a change reaches particles already in flight on the next frame. That is also why neither is a burst override.

  Alpha had two points and no ramp, so an emitter spreading particles across an area popped each one in at full opacity. A fade-in spawns the particle at 0 instead.

  Two things to know. A hand-rolled fade such as `alpha: { start: 0, end: 1 }` multiplies with `alphaFadeIn` rather than being replaced by it, so the particle fades in twice, once from each. Fractions that add up to more than 1 overlap and multiply in the middle, so alpha never reaches the value `alpha` asked for; that is legal, not an error. `scale` has no envelope, and the presets are unchanged.

- [#364](https://github.com/marco-lepore/yage/pull/364) [`fb52b18`](https://github.com/marco-lepore/yage/commit/fb52b18a52d42178a81cc1c787d463bb395005d2) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Change a particle emitter after it is built, and vary a single burst.

  `configure(options)` sets the emitter's configuration from now on: `lifetime`, `speed`, `angle`, `scale`, `alpha`, `rotation`, `rotationSpeed`, `tint`, `spawnOffset`, `radialSpeed`, `rate`, `gravity`, `damping` and `blendMode`. The spawn-time options — everything in that list up to `radialSpeed` — are resolved once per particle, so a particle already in flight keeps what it was spawned with and the next particle spawned uses the new value. `gravity` and `damping` are read from the emitter every frame for every live particle, so they reach particles already in flight on the next frame.

  `burst` takes an optional overrides object as its last argument. Those values apply to the particles that burst spawns and to nothing else — not to the emitter's own configuration, and not to any particle already alive. An effect whose direction follows the action can now aim per burst instead of holding one emitter per direction:

  ```ts
  emitter.burst(2, fistX, fistY, { angle: [swing - 0.18, swing + 0.18] });
  ```

  Both surfaces check the whole merged configuration and throw on a bad value, the same way construction does; a rejected `configure` leaves every previous value in force. `maxParticles`, `layer`, `simulationSpace` and the texture source are fixed when the emitter is built, so naming one of them in either method's options is a type error. TypeScript does not report extra keys that come from a spread, so a spread can still pass one of them. Each method ignores any option outside its own type. `configure({ ...ParticlePresets.fire() })`, for example, applies everything in the preset except its `maxParticles` and `shape`. An option passed as `undefined` leaves that setting unchanged.

  The `sparks` preset described itself as "directional" while it emits into a full circle with downward gravity. Its description now says what it does.

- Updated dependencies [[`a1d07ae`](https://github.com/marco-lepore/yage/commit/a1d07ae42d858cf8e94f4bb8414096bdd4a09c16), [`0c90d77`](https://github.com/marco-lepore/yage/commit/0c90d774bdbda47f5a95c92ab7aef11d7a19e7b9), [`1f45e38`](https://github.com/marco-lepore/yage/commit/1f45e38d108b17e37a807c209b5d84159b88867c), [`6888d06`](https://github.com/marco-lepore/yage/commit/6888d06c6fdf2361f41c5521ebdda83dc833b6c4), [`a7fd74e`](https://github.com/marco-lepore/yage/commit/a7fd74e75347a7a1b56ab18fcfb55f2f5cf4da46), [`1520781`](https://github.com/marco-lepore/yage/commit/15207819383c8f9ea7ea299bf46aba07a0ee1a53), [`1520781`](https://github.com/marco-lepore/yage/commit/15207819383c8f9ea7ea299bf46aba07a0ee1a53), [`0f9d0bc`](https://github.com/marco-lepore/yage/commit/0f9d0bce27dd933d562fa6c9c66696b647574e69), [`0f9d0bc`](https://github.com/marco-lepore/yage/commit/0f9d0bce27dd933d562fa6c9c66696b647574e69), [`8e2ea03`](https://github.com/marco-lepore/yage/commit/8e2ea031ab3dd93c2ae09177eb833e8ccd9a2681), [`908622a`](https://github.com/marco-lepore/yage/commit/908622adcf1a401251539e9edd081ad7ffc7e642), [`082897e`](https://github.com/marco-lepore/yage/commit/082897ef31a1e663dea482c77848101cbc0c5af1), [`ce75bb9`](https://github.com/marco-lepore/yage/commit/ce75bb9f245266f5f382232c25b9e77b66c25b0a), [`ce75bb9`](https://github.com/marco-lepore/yage/commit/ce75bb9f245266f5f382232c25b9e77b66c25b0a), [`3bab027`](https://github.com/marco-lepore/yage/commit/3bab0271c916cd65f7e7dbe17388f7f7cedf20ff), [`851310c`](https://github.com/marco-lepore/yage/commit/851310c54e04f5cdb52819050ca0a50f36b8e4c3), [`ba12b2f`](https://github.com/marco-lepore/yage/commit/ba12b2f0f851c2472abed23878b9598e57024d5f), [`847ce80`](https://github.com/marco-lepore/yage/commit/847ce80baad0ed2a18569db9f28f185c61ab7c35), [`3bab027`](https://github.com/marco-lepore/yage/commit/3bab0271c916cd65f7e7dbe17388f7f7cedf20ff), [`5efe5f6`](https://github.com/marco-lepore/yage/commit/5efe5f6de138b71048e6f4752ed74647a9fc3e76), [`d6b8138`](https://github.com/marco-lepore/yage/commit/d6b813836696a1b8afd8f6cdf7ae1ddaf83f94e8), [`d6b8138`](https://github.com/marco-lepore/yage/commit/d6b813836696a1b8afd8f6cdf7ae1ddaf83f94e8), [`7ac9d9d`](https://github.com/marco-lepore/yage/commit/7ac9d9d0fd806e5ebd552b92ef9df7eb9b897210), [`7aba1d9`](https://github.com/marco-lepore/yage/commit/7aba1d91bef7d4172a18cb8e88092cbebab3d09b), [`7aba1d9`](https://github.com/marco-lepore/yage/commit/7aba1d91bef7d4172a18cb8e88092cbebab3d09b)]:
  - @yagejs/core@0.12.0
  - @yagejs/renderer@0.12.0

## 0.11.0

### Minor Changes

- [#304](https://github.com/marco-lepore/yage/pull/304) [`daa8214`](https://github.com/marco-lepore/yage/commit/daa821458a69d14176f5c5aebc3f4204348ddb0c) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Remove particle-emitter snapshot methods and serialized config types. Particle
  simulation and renderer resources are runtime state; persist only the domain
  values needed to reconstruct an emitter.

- [#294](https://github.com/marco-lepore/yage/pull/294) [`9b9fe07`](https://github.com/marco-lepore/yage/commit/9b9fe07d7f32219c0e9aa37265b526cdc5924ce8) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Add independently owned particle-emission requests.
  - Add `requestEmission()` with independently releasable handles.
  - Keep manual emission and overlapping temporary requests from stopping one
    another.

- [#312](https://github.com/marco-lepore/yage/pull/312) [`439d0e2`](https://github.com/marco-lepore/yage/commit/439d0e205228bee15d8d79607abdba5731b0873b) Thanks [@marco-lepore](https://github.com/marco-lepore)! - An emitter's container follows its entity, which makes emitters depth-sort and adds local-space simulation; a ring spawn with radial speed; numeric config validated at construction.
  - Fixed: emitters never depth-sorted. Their Pixi `ParticleContainer` sat at the layer origin while each particle carried an absolute world coordinate, so a `ySort` layer read `position.y = 0` for every emitter and a torch's sparks could never interleave with the character walking past it. The container now follows the entity's world position and particles carry container-local coordinates, so `ySort` keys an emitter off its entity and `ySortBy` reads a depth offset set on `emitter.container`, exactly as for a sprite.
  - `simulationSpace: "world" | "local"` on `EmitterConfig`. `"world"` is the default and the shipped behavior: particles hold the position they were drawn at, so moving the emitter does not drag them along. `"local"` carries them with the emitter — auras, shields, charge-up glows on a moving character. Position only; the emitter's rotation and scale are not applied.
  - `ParticleSystem` runs in `LateUpdate` instead of `Update`, so it reads the frame's final `Transform` — after every component update — rather than the previous frame's. An entity moving 600 px/s used to spawn its particles 10 px behind where its sprite was drawn.
  - `spawnOffset` takes a ring, `{ radius, angle? }`, beside the existing rectangle `{ x?, y? }`; `angle` defaults to the full circle. New `radialSpeed` (px/s) moves each particle along the direction from the emitter to its spawn offset — negative converges, positive explodes outward — and adds to the velocity `speed` and `angle` produce. Together they express a converging-spark charge-up in config instead of hand-rolled sprites.
  - `textureKey` is removed from the emitter's texture source. `texture` already accepts a string asset key, so both names took the same input down different paths, and only `textureKey` skipped the missing-asset check: an unloaded key built the emitter with no texture and crashed inside Pixi on the first live particle, naming neither the emitter nor the key. A string `texture` throws at construction naming the key.
  - Every numeric config entry is checked in the constructor and throws a plain `Error` naming the option, the constraint and the value. `damping` above 1 turned every velocity and position into a permanent `NaN`; `maxParticles: Infinity` hung the pool's pre-allocation loop; `NaN` and negative `damping` were silently ignored. The built-in shape generator's size check now throws in the same form.
  - Docs: the blend-mode default is the render layer's mode (`"normal"` unless the game set one on the layer), not always `"normal"`.

  **Breaking**, all pre-1.0: particle coordinates are container-local, so code reading a particle's position through the public `container` must add the container's own position. `textureKey` no longer exists — pass the key as `texture`. `ParticleSystem` runs in a different phase. Config values that used to be accepted and then corrupt particle state now throw at construction.

- [#342](https://github.com/marco-lepore/yage/pull/342) [`72c2d67`](https://github.com/marco-lepore/yage/commit/72c2d6752afd33de8e616626d436b4b85d4512bf) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Raise the PixiJS peer floor from `^8.5.0` to `^8.8.0`.

  **Breaking:** a game on PixiJS 8.5 to 8.7 must upgrade to 8.8 or newer.

  `textureSpace`, the Graphics fill property that selects how a texture or a
  gradient maps onto a shape, does not exist before PixiJS 8.8.0. Older versions
  ignore it, so the `space` option on `linearGradient` and `radialGradient` has
  no effect there and the gradient renders in whichever mapping that version
  applies. The old floor admitted versions the engine has never supported.

### Patch Changes

- [#329](https://github.com/marco-lepore/yage/pull/329) [`8d7b5e3`](https://github.com/marco-lepore/yage/commit/8d7b5e3fe395898c7f4cbde0b352acc2713e6559) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Add caller-owned vector buffers and coordinate reads without Vec2 construction.
  - Reuse Transform coordinate buffers when positioning emitter containers and spawning particles.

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

- [#214](https://github.com/marco-lepore/yage/pull/214) [`042755b`](https://github.com/marco-lepore/yage/commit/042755b5649a90e99c8840747349255fbb3f95be) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Entities can now be turned off and reused instead of destroyed and respawned: `entity.setActive(false)` puts an entity and its whole subtree to sleep, and components get `onEnable` / `onDisable` to release and reacquire live resources.
  - `ParticleEmitterComponent` hides its particle container while the entity is dormant. Emission stops because the emitter leaves `ParticleSystem`'s query, and the pooled particles are kept, so the effect picks up mid-flight on reactivation. A container you hid yourself stays hidden when the entity comes back.

- [#222](https://github.com/marco-lepore/yage/pull/222) [`5177383`](https://github.com/marco-lepore/yage/commit/5177383999bb10bb9d19deaa622005eef7f00b39) Thanks [@marco-lepore](https://github.com/marco-lepore)! - `ParticleEmitterComponent` accepts a `blendMode` option, matching the renderer's visual components. Additive fire and sparks no longer need a reach into `emitter.container`:

  ```ts
  const emitter = new ParticleEmitterComponent({
    ...ParticlePresets.fire(),
    blendMode: "add",
  });

  emitter.blendMode = "normal"; // also a live accessor
  ```

  The mode applies to the emitter's container, so all of its particles blend the same way. It is saved and restored with the rest of the emitter config.

- [#211](https://github.com/marco-lepore/yage/pull/211) [`f24a8c2`](https://github.com/marco-lepore/yage/commit/f24a8c2b57170e38940c86486e423c9f3d62dfe8) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Particles work without any texture asset. A new `shape` option on `EmitterConfig` picks one of six built-in white shapes, and `texture`/`textureKey` are no longer required.
  - `new ParticleEmitterComponent({ lifetime: 1 })` renders 1×1 white particles. Set `tint` to color them and `scale` to size them.
  - `shape?: ParticleShape | ShapeConfig` — `"pixel" | "circle" | "softCircle" | "diamond" | "softDiamond" | "line"`. The `soft*` variants fade from an opaque centre to a transparent edge, with `softDiamond` reading as a four-point sparkle.
  - `ShapeConfig` gives the shape an explicit texture size: `{ type: "softCircle", size: 16 }` for a square, `{ type: "circle", size: [32, 16] }` for an ellipse, `{ type: "line", size: [4, 32] }` for a vertical streak. Default size is 64×64, `"line"` 64×8, `"pixel"` 1×1. No shape forces an aspect ratio. `size` is the generated texture's size in pixels, which at the default `scale: 1` is also the on-screen size — use a few fixed values and vary per-particle size with `scale`. A size must be a finite number above 0; anything else throws instead of producing an empty texture.
  - `texture`, `textureKey` and `shape` are mutually exclusive: setting more than one is a type error. Passing several from plain JavaScript still resolves in that order.
  - `shapeTexture(shape)` is exported for direct use. Each type and size pair is generated on first request and shared by every emitter asking for it — do not destroy the texture it returns. A 1×1 `"pixel"` is `Texture.WHITE` and generates nothing.
  - Every shape is visible at every size, down to 1×1. `"pixel"` and `"line"` fill their texture edge to edge. The other four draw their outline inside the texture with a one-pixel antialiased edge, and fill their texture instead once they are too thin to hold one — at 3 pixels or less on either axis, that border would be the whole shape.
  - Shape generation writes an RGBA buffer, so it runs in headless tests and needs no DOM, canvas, or renderer.
  - A snapshot carries the emitter's asset key or its `shape: { type, size }`, never both, so shape emitters save and restore like texture ones. The key comes from whichever source actually rendered: an emitter built from a raw `Texture` object serializes as `null` with a warning even if a `textureKey` was passed alongside it.

  Every `ParticlePresets` factory now takes its texture as an _optional_ argument and falls back to a built-in shape, so `ParticlePresets.fire()` is a complete effect with no art.
  - `fire(textureOrKey?)`, `smoke(textureOrKey?)`, `sparks(textureOrKey?)`, `rain(textureOrKey?)`. Existing call sites that pass a texture are unaffected.
  - Default shapes: `fire` a 32px `softCircle`, `smoke` a 40px one, `sparks` a 10×3 `line`, `rain` a 2×20 `line`.
  - Each preset's absolute particle size moved into that shape's `size`, leaving its `scale` as lifetime animation and per-particle variation centred on 1. A caller-supplied texture is therefore animated at its natural size instead of scaled against an assumed one. Preset emission rates, speeds and lifetimes were retuned to match.
  - Because a preset config already carries a texture source and the three sources are mutually exclusive, overriding the source by spreading (`{ ...ParticlePresets.fire(), texture: myTex }`) is a type error. Pass it as the argument instead. Spreading to override anything else still works.

- [#211](https://github.com/marco-lepore/yage/pull/211) [`f24a8c2`](https://github.com/marco-lepore/yage/commit/f24a8c2b57170e38940c86486e423c9f3d62dfe8) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Emitters spawn particles centred on their entity's world position.
  - `burst(count)` without coordinates spawns at the entity's `Transform.worldPosition` instead of the world origin. `burst` now takes either no position or both coordinates — `burst(count, x)` is a type error rather than an x with an implied y of 0.
  - Continuous emission reads `Transform.worldPosition` rather than the local `position`, so an emitter parented to another entity — a muzzle flash on a gun, a thruster on a ship — emits where it is drawn.
  - Particles are anchored at their middle, so one is drawn centred on its spawn point and `rotationSpeed` turns it about its own centre. This changes how existing emitters look: a particle used to hang down and to the right of the spawn point by half its size, and spin about its top-left corner. It applies to your own textures as well as to built-in shapes.
  - `ParticleEmitterComponent` requires a `Transform` on the same entity, and warns once on the first `emit()` or `burst()` if there is none. `ParticleSystem` queries for both, so such an emitter never emits and never ages the particles a `burst` already spawned.

### Patch Changes

- Updated dependencies [[`34d45fd`](https://github.com/marco-lepore/yage/commit/34d45fd690d747b7d8dd36a5972ef20d21d574da), [`f48983d`](https://github.com/marco-lepore/yage/commit/f48983dbb4e43c25b455ac3f96e7d8684266bbc3), [`f48983d`](https://github.com/marco-lepore/yage/commit/f48983dbb4e43c25b455ac3f96e7d8684266bbc3), [`042755b`](https://github.com/marco-lepore/yage/commit/042755b5649a90e99c8840747349255fbb3f95be), [`042755b`](https://github.com/marco-lepore/yage/commit/042755b5649a90e99c8840747349255fbb3f95be), [`f1048ab`](https://github.com/marco-lepore/yage/commit/f1048ab756feee84e593609521c3a58fcfc1c1a7), [`4a5b3b6`](https://github.com/marco-lepore/yage/commit/4a5b3b639ddcbb285b6a4733b89d27bcee14c50c), [`d459026`](https://github.com/marco-lepore/yage/commit/d4590265b9aa5297fb99d20b92bb5a2f19cac0c5), [`8400b55`](https://github.com/marco-lepore/yage/commit/8400b5519cb3401a0ad91ab1be511e3d885cc203), [`81eafe0`](https://github.com/marco-lepore/yage/commit/81eafe04c3b362832e2dc873bea996f36f4601fd)]:
  - @yagejs/core@0.10.0
  - @yagejs/renderer@0.10.0

## 0.9.0

### Minor Changes

- [#159](https://github.com/marco-lepore/yage/pull/159) [`9b637bc`](https://github.com/marco-lepore/yage/commit/9b637bcd832476a6c47eb4dacb8cf33e9c5139b0) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Change the engine time unit from milliseconds to seconds.

  `Component.update(dt)` / `fixedUpdate(dt)` now receive seconds (~0.0167 at 60fps) instead of milliseconds. `EngineConfig.fixedTimestep` defaults to `1/60` and is expressed in seconds. All duration-based APIs follow: `Process.delay`, `ProcessSlot`/`ProcessComponent.slot` durations, `Tween`/`Sequence.wait`/`Tween.stagger` step, `KeyframeTrack` keyframe `time`, `LoadingScene.minDuration`, scene-transition durations (`fade`/`flash`/`crossFade`/`iris`/`irisReveal`/`chessboard`/`slidePush`), `CameraComponent.shake`/`zoomTo`, `AnimationController.playOneShot`, and effect durations/fades (`hitFlash`, `shockwave`, `fadeIn`/`fadeOut`) are all in seconds.

  Migration: drop any `dt / 1000` conversion in your `update`/`fixedUpdate` code, and pass durations in seconds (e.g. `300` ms becomes `0.3`).

- [#178](https://github.com/marco-lepore/yage/pull/178) [`82db867`](https://github.com/marco-lepore/yage/commit/82db867c0176208d5968ae3aa68296db3d724955) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Unify the five visual components' options, delete the raw-texture escape
  hatches, and stop leaking raw `pixi.js` types from public signatures.
  - `ParticleEmitterComponent.container` is now typed as
    `@yagejs/renderer`'s `ParticleContainer` alias instead of a raw
    `pixi.js` import, and `ParticlePool.acquire()`/`release()` use the new
    `Particle` alias. Type-only change — the values are still the real Pixi
    objects.

### Patch Changes

- [#192](https://github.com/marco-lepore/yage/pull/192) [`f6c2fa8`](https://github.com/marco-lepore/yage/commit/f6c2fa8e508620fb5356b8e4481a199115a73a45) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Snapshot restore order is now driven by a `restorePriority` static on each component class.
  - `ParticleEmitterComponent` declares priority 50, keeping it inside the engine band so it restores before undeclared game components.

- [#189](https://github.com/marco-lepore/yage/pull/189) [`8a933db`](https://github.com/marco-lepore/yage/commit/8a933db95eedb908ad98e95631d5022fe1e0ef28) Thanks [@marco-lepore](https://github.com/marco-lepore)! - `SceneTime`: per-scene arbitration for time effects — hitstop, slow motion, bullet time, freeze frames.
  - `ParticleSystem` drives emitters under the per-entity `SceneTime.effectiveScaleForUpdates(entity)`, so freezes and slows affect particles and `excludeUpdates` keeps excluded entities' emitters at full speed.

- Updated dependencies [[`a5c8be9`](https://github.com/marco-lepore/yage/commit/a5c8be9527ce31a5a8f0ce6b6d94a830d2322c83), [`c62453b`](https://github.com/marco-lepore/yage/commit/c62453b48a5f5dbebdb26c6bab495cc7d5b64195), [`0574e44`](https://github.com/marco-lepore/yage/commit/0574e44d68df2568c57d0275aff139bddebb06da), [`3f7a367`](https://github.com/marco-lepore/yage/commit/3f7a367edc5af8d0d78e6e95bcc709bd8b77d783), [`a5d7d53`](https://github.com/marco-lepore/yage/commit/a5d7d5370fb8db567f4ceb39934574ab5c37a174), [`22c05c8`](https://github.com/marco-lepore/yage/commit/22c05c8a561d6361ca3489eaa2d0a0ea5caf2492), [`22f8534`](https://github.com/marco-lepore/yage/commit/22f8534e8dbc9ef054c23a570ab851f8710db68f), [`da97f10`](https://github.com/marco-lepore/yage/commit/da97f10ba7cb7627f48efccf3bfe1836bfac3dbc), [`f6c2fa8`](https://github.com/marco-lepore/yage/commit/f6c2fa8e508620fb5356b8e4481a199115a73a45), [`f6c2fa8`](https://github.com/marco-lepore/yage/commit/f6c2fa8e508620fb5356b8e4481a199115a73a45), [`10d3ac5`](https://github.com/marco-lepore/yage/commit/10d3ac5ec3f3dca593f35728b175df3bfd073bb6), [`8a933db`](https://github.com/marco-lepore/yage/commit/8a933db95eedb908ad98e95631d5022fe1e0ef28), [`9b637bc`](https://github.com/marco-lepore/yage/commit/9b637bcd832476a6c47eb4dacb8cf33e9c5139b0), [`3fbbe3d`](https://github.com/marco-lepore/yage/commit/3fbbe3d3c936f636d5069e296a4ca228b7511c86), [`9b02d02`](https://github.com/marco-lepore/yage/commit/9b02d024fe54ea30efef01a109387b839266b791), [`8156b6d`](https://github.com/marco-lepore/yage/commit/8156b6dcc8429b738c3efeb949fafd1cce245330), [`8d061c5`](https://github.com/marco-lepore/yage/commit/8d061c54eb0bbf3aed75b2b943fef1affdce7667), [`0735a9a`](https://github.com/marco-lepore/yage/commit/0735a9a3a1fa6e3f7b8549887b9b87d43674df98), [`82db867`](https://github.com/marco-lepore/yage/commit/82db867c0176208d5968ae3aa68296db3d724955)]:
  - @yagejs/renderer@0.9.0
  - @yagejs/core@0.9.0

## 0.8.0

### Minor Changes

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

### Patch Changes

- Updated dependencies [[`62da81f`](https://github.com/marco-lepore/yage/commit/62da81f67076fccaff3a8af6c805dd919c6a687f), [`62da81f`](https://github.com/marco-lepore/yage/commit/62da81f67076fccaff3a8af6c805dd919c6a687f), [`cc29414`](https://github.com/marco-lepore/yage/commit/cc29414877a074688a411d93f7ecf6781ca82ea2), [`2982d21`](https://github.com/marco-lepore/yage/commit/2982d21facc865261e258ee02dc6b8000f226e9f), [`8e2ab0b`](https://github.com/marco-lepore/yage/commit/8e2ab0b301748c2ac5f3d90224d3a2cc92393865), [`face78b`](https://github.com/marco-lepore/yage/commit/face78ba63f9ef6eb52d8a677fc1d8b1457212e6), [`555a868`](https://github.com/marco-lepore/yage/commit/555a86888ec3aedca42587fab7eb3ec5f0c6eeb8), [`664748f`](https://github.com/marco-lepore/yage/commit/664748fdf3c6a9527981746d0c5bd2528db4402d), [`664748f`](https://github.com/marco-lepore/yage/commit/664748fdf3c6a9527981746d0c5bd2528db4402d), [`4627c80`](https://github.com/marco-lepore/yage/commit/4627c80e409226ff58c2214c2e1bb76e9e1d769f), [`cafa74c`](https://github.com/marco-lepore/yage/commit/cafa74cbe90ec1143c60dcfd782a0a76c8d859dd), [`3991288`](https://github.com/marco-lepore/yage/commit/39912883cf191cd065ef0b5779f1b65b53bcbea8), [`23e357f`](https://github.com/marco-lepore/yage/commit/23e357f605957cc24e58ec2e504a82d4ebdcc9a0), [`68e7243`](https://github.com/marco-lepore/yage/commit/68e72436209f7e03f0e8ad0bde94f3d23562bcbe)]:
  - @yagejs/core@0.8.0
  - @yagejs/renderer@0.8.0

## 0.7.0

### Patch Changes

- Updated dependencies [[`a6dda59`](https://github.com/marco-lepore/yage/commit/a6dda59d9328666980c17c937f1ec7bd023efc40), [`8d80f18`](https://github.com/marco-lepore/yage/commit/8d80f1856ac897e8dcaa28543d57ff16750e97f3), [`069d41e`](https://github.com/marco-lepore/yage/commit/069d41e711aeb6218c1438f52a2b098ff8946526), [`90e4d30`](https://github.com/marco-lepore/yage/commit/90e4d3064d9c2804549d62844067cf487d592f0a), [`a6dda59`](https://github.com/marco-lepore/yage/commit/a6dda59d9328666980c17c937f1ec7bd023efc40), [`57a6441`](https://github.com/marco-lepore/yage/commit/57a6441f9ef8b5f7140959d6393930c2326d70e0), [`0e9f86c`](https://github.com/marco-lepore/yage/commit/0e9f86cc42bb632d38a67c22aa31b6dd21cf82e7), [`a6dda59`](https://github.com/marco-lepore/yage/commit/a6dda59d9328666980c17c937f1ec7bd023efc40), [`7ca5050`](https://github.com/marco-lepore/yage/commit/7ca5050d91479121039af5e4898fc0c220e8d7c3)]:
  - @yagejs/renderer@0.7.0
  - @yagejs/core@0.7.0

## 0.6.0

### Patch Changes

- Updated dependencies [[`cd26383`](https://github.com/marco-lepore/yage/commit/cd2638345e54709a2a5281334dc71448de64f4cf), [`47ffab6`](https://github.com/marco-lepore/yage/commit/47ffab6b37423155f92e97519b66b73e14b73039), [`9a2519b`](https://github.com/marco-lepore/yage/commit/9a2519ba9ed739cacc116699fc2944eb54930e23), [`cd26383`](https://github.com/marco-lepore/yage/commit/cd2638345e54709a2a5281334dc71448de64f4cf), [`1126143`](https://github.com/marco-lepore/yage/commit/11261436719fed28472cec3143281632f082add5), [`d9be1b3`](https://github.com/marco-lepore/yage/commit/d9be1b365ae83a8ca365d72003ec23e6fbb8679f), [`fe4aabc`](https://github.com/marco-lepore/yage/commit/fe4aabcf25525d078e584ab96e69dd907d96bc7c), [`fe4aabc`](https://github.com/marco-lepore/yage/commit/fe4aabcf25525d078e584ab96e69dd907d96bc7c)]:
  - @yagejs/renderer@0.6.0
  - @yagejs/core@0.6.0

## 0.5.0

### Patch Changes

- Updated dependencies [[`cf617fe`](https://github.com/marco-lepore/yage/commit/cf617fe0f28db6ea1a5af7992b76dc19eec8cd0c), [`bc3790d`](https://github.com/marco-lepore/yage/commit/bc3790dc4c31c42c4821cd275a9376a0830bb0db), [`d998fc1`](https://github.com/marco-lepore/yage/commit/d998fc16746ee56ff3cad22a5fdf77b2ac19800b), [`d998fc1`](https://github.com/marco-lepore/yage/commit/d998fc16746ee56ff3cad22a5fdf77b2ac19800b), [`114d246`](https://github.com/marco-lepore/yage/commit/114d246820a88e68841a4f9cec2167c188269970)]:
  - @yagejs/renderer@0.5.0
  - @yagejs/core@0.5.0

## 0.4.0

### Minor Changes

- [#45](https://github.com/marco-lepore/yage/pull/45) [`0711684`](https://github.com/marco-lepore/yage/commit/0711684b642da76cd29bf250eccc646d89360805) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Inspector deterministic test mode and per-package serialization plumbing for `Inspector.snapshot()`.
  - `ParticleEmitterComponent` resolves `RandomKey` from the scene and threads it through every `resolveRange(...)` call site (spawn offsets, speed, angle, rotation, scale, lifetime). With a seeded inspector, particle bursts are bit-identical across replays.

### Patch Changes

- Updated dependencies [[`e7d6645`](https://github.com/marco-lepore/yage/commit/e7d6645f9acff27269fa6f6e52032482651b146d), [`0711684`](https://github.com/marco-lepore/yage/commit/0711684b642da76cd29bf250eccc646d89360805), [`0711684`](https://github.com/marco-lepore/yage/commit/0711684b642da76cd29bf250eccc646d89360805), [`08efa94`](https://github.com/marco-lepore/yage/commit/08efa94a8be02ba56c1df9d3bed643abcc1d7159)]:
  - @yagejs/renderer@0.4.0
  - @yagejs/core@0.4.0

## 0.3.0

### Patch Changes

- Updated dependencies [[`69f8449`](https://github.com/marco-lepore/yage/commit/69f844942d1596228a6ed50a37ec8e6f1d821353), [`c5e2656`](https://github.com/marco-lepore/yage/commit/c5e2656bd3dab4020a303e34dd77ccbd60ef4ca4), [`60d2067`](https://github.com/marco-lepore/yage/commit/60d20671e31230f5fcef127203efb127bdfedf92), [`b3ed554`](https://github.com/marco-lepore/yage/commit/b3ed554e7cc60c1583a5379311fbf9e47ec373cb), [`b3ed554`](https://github.com/marco-lepore/yage/commit/b3ed554e7cc60c1583a5379311fbf9e47ec373cb), [`c5e2656`](https://github.com/marco-lepore/yage/commit/c5e2656bd3dab4020a303e34dd77ccbd60ef4ca4)]:
  - @yagejs/core@0.3.0
  - @yagejs/renderer@0.3.0

## 0.2.0

### Patch Changes

- [#29](https://github.com/marco-lepore/yage/pull/29) [`7c0ced1`](https://github.com/marco-lepore/yage/commit/7c0ced138305b55473b98bf3302ff6a21e8860df) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Migrate `ParticleSystem`'s defensive `entity.scene` null check to the new `entity.tryScene` introduced in `@yagejs/core`. No behavior change.

- [#20](https://github.com/marco-lepore/yage/pull/20) [`6143e03`](https://github.com/marco-lepore/yage/commit/6143e0346820dd74d78b1d345ac4ebc5e4294769) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Adopt scene-scoped DI.
  - `ParticleEmitterComponent` resolves its layer through `SceneRenderTreeKey` (scene-scoped) instead of the removed `RenderLayerManagerKey`.

- Updated dependencies [[`233aed2`](https://github.com/marco-lepore/yage/commit/233aed24dcd68e020a20a030d13668224ce22c4b), [`6c3f4ad`](https://github.com/marco-lepore/yage/commit/6c3f4adfecf1d56710fa9a1e7da5826c2fee714c), [`7c0ced1`](https://github.com/marco-lepore/yage/commit/7c0ced138305b55473b98bf3302ff6a21e8860df), [`7c0ced1`](https://github.com/marco-lepore/yage/commit/7c0ced138305b55473b98bf3302ff6a21e8860df), [`fc717ba`](https://github.com/marco-lepore/yage/commit/fc717bac2bc530a2c396da604d614f762d272232), [`6c3f4ad`](https://github.com/marco-lepore/yage/commit/6c3f4adfecf1d56710fa9a1e7da5826c2fee714c), [`6c3f4ad`](https://github.com/marco-lepore/yage/commit/6c3f4adfecf1d56710fa9a1e7da5826c2fee714c), [`6c3f4ad`](https://github.com/marco-lepore/yage/commit/6c3f4adfecf1d56710fa9a1e7da5826c2fee714c), [`6c3f4ad`](https://github.com/marco-lepore/yage/commit/6c3f4adfecf1d56710fa9a1e7da5826c2fee714c)]:
  - @yagejs/renderer@0.2.0
  - @yagejs/core@0.2.0
