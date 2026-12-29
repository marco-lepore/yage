# @yagejs/tilemap

## 0.13.0

### Minor Changes

- [#419](https://github.com/marco-lepore/yage/pull/419) [`5ffc62f`](https://github.com/marco-lepore/yage/commit/5ffc62f0cb8a73c92880a09c2101d52cedfdaf03) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Raise the PixiJS peer or dependency range from `^8.8.0` to `^8.22.0`.

  **Breaking:** a game on PixiJS 8.8 to 8.21 must upgrade to 8.22 or newer.

  Pixi 8.21.0 throws when nested filters draw after the renderer resizes, and 8.16.0 to 8.17.1 corrupt filters and render textures on iOS 18.0 and 18.1.

- [#429](https://github.com/marco-lepore/yage/pull/429) [`207d373`](https://github.com/marco-lepore/yage/commit/207d373f73e3b6aff8a1cbe36b5ae4097a2ff5d1) Thanks [@marco-lepore](https://github.com/marco-lepore)! - `TilemapComponent` hands out its Pixi object under one name, `renderObject`.
  - Breaking: `TilemapComponent.container` is removed. Change the map through the component's `visible`, `alpha`, `tint`, `fx` and `setMask`.

### Patch Changes

- [#575](https://github.com/marco-lepore/yage/pull/575) [`c669e9a`](https://github.com/marco-lepore/yage/commit/c669e9ada47a1b73483c09071621043939a0ff3f) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Large Tiled layers now split into ordered draws before 16-bit vertex indices wrap. The layer still has one visibility setting and animation clock.

- [#598](https://github.com/marco-lepore/yage/pull/598) [`face77d`](https://github.com/marco-lepore/yage/commit/face77dfd285c92558a05f5f87e563aa55132ed3) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Draw tilemaps on WebGPU without reading a buffer as a uniform group. Tilemaps use the current render group and filter offset on both WebGL and WebGPU.

- Updated dependencies [[`3f8cfec`](https://github.com/marco-lepore/yage/commit/3f8cfeceb883f41fc3a19afc4865d2af16d23229), [`a87e2c9`](https://github.com/marco-lepore/yage/commit/a87e2c9fff481bccb473eb49efdc291d222e6e97), [`e26bb25`](https://github.com/marco-lepore/yage/commit/e26bb252286c83cb6cec5a745420a1458b717bad), [`504f688`](https://github.com/marco-lepore/yage/commit/504f6889ddba1db454afa85045b76d383c70f811), [`8d6aaf4`](https://github.com/marco-lepore/yage/commit/8d6aaf48d1729efb4a196aaa65063f9686c128f0), [`50b2571`](https://github.com/marco-lepore/yage/commit/50b257162a4455b7ad3c27385c613b9fa649f7e3), [`dc3a4e8`](https://github.com/marco-lepore/yage/commit/dc3a4e8b5e8575f401272f4a8eaeea8fc3480a08), [`f1fd135`](https://github.com/marco-lepore/yage/commit/f1fd135688ad66a23b7ed49caebc8574c8fc877f), [`a3f9820`](https://github.com/marco-lepore/yage/commit/a3f98209aa06572323ff7f4f6b3e94b418d2dc0a), [`04603a7`](https://github.com/marco-lepore/yage/commit/04603a7a620a14876336c6054471f6dbd2d8a117), [`4e9028d`](https://github.com/marco-lepore/yage/commit/4e9028d589e43a157600b157a7605493fd63972b), [`3ad2ead`](https://github.com/marco-lepore/yage/commit/3ad2eadc2426245c50422328e1ec02472d827dbd), [`462d172`](https://github.com/marco-lepore/yage/commit/462d172b1b52b0ca9d50cd07607dd020be3f3079), [`3bd9fec`](https://github.com/marco-lepore/yage/commit/3bd9fec2ea419bc21a423c3802451e0ca80d2599), [`5317ff3`](https://github.com/marco-lepore/yage/commit/5317ff39cc3046753bc8284cac461cb58b25568d), [`8b3b135`](https://github.com/marco-lepore/yage/commit/8b3b1358e8592d82447927fecf9b842520f90007), [`c3569e2`](https://github.com/marco-lepore/yage/commit/c3569e248607d88c82a6307b6594629e6e3dbf3c), [`8b972f0`](https://github.com/marco-lepore/yage/commit/8b972f07b27d476de6b1c617fd1adc001dfb5e8e), [`77859c8`](https://github.com/marco-lepore/yage/commit/77859c8b19ce7bb86d74e318912fa48da7cfa75e), [`d9f1119`](https://github.com/marco-lepore/yage/commit/d9f1119186459f25786af0e78509f9fb4b21bdc3), [`ba82273`](https://github.com/marco-lepore/yage/commit/ba822735627cf5350a844c7052e7c184bba0ac62), [`6dc14e6`](https://github.com/marco-lepore/yage/commit/6dc14e6aeea0b8d3e8fb17677017b44985971206), [`b804d22`](https://github.com/marco-lepore/yage/commit/b804d226cd8be730c6a2519d92789e929f7dc526), [`3efa6db`](https://github.com/marco-lepore/yage/commit/3efa6db3b9ed7deb90d777f91be89a39df2e0303), [`f3f2d71`](https://github.com/marco-lepore/yage/commit/f3f2d7163c1d8f3f67c402771a8ad297f64a0a83), [`f3f2d71`](https://github.com/marco-lepore/yage/commit/f3f2d7163c1d8f3f67c402771a8ad297f64a0a83), [`da918bb`](https://github.com/marco-lepore/yage/commit/da918bbb3042779088e082875dfb93ba45380a6a), [`73d6c1c`](https://github.com/marco-lepore/yage/commit/73d6c1c0104a8feec4dc4609ba444e8e3dd0863a), [`54dda37`](https://github.com/marco-lepore/yage/commit/54dda3729915eceed989fa031a19a55190aa5afb), [`1a0500d`](https://github.com/marco-lepore/yage/commit/1a0500d0b9e7d48d0e0d1c494e17d733b08c4bc8), [`68e2ce5`](https://github.com/marco-lepore/yage/commit/68e2ce5134d9962b637b735204a5446987be5d1f), [`2b18682`](https://github.com/marco-lepore/yage/commit/2b186820083790ad1c0a7e6c8bb43df54ed8c70e), [`a5cd7a6`](https://github.com/marco-lepore/yage/commit/a5cd7a655dccbbf935234b38f0a2e3516d8c4544), [`5ffc62f`](https://github.com/marco-lepore/yage/commit/5ffc62f0cb8a73c92880a09c2101d52cedfdaf03), [`5ffc62f`](https://github.com/marco-lepore/yage/commit/5ffc62f0cb8a73c92880a09c2101d52cedfdaf03), [`05bdeb6`](https://github.com/marco-lepore/yage/commit/05bdeb644ef30f539a6bb89086bacdb8f22223da), [`590c7d2`](https://github.com/marco-lepore/yage/commit/590c7d2f0a024c27dc3c37e2272c90a59c8e1b0f), [`590c7d2`](https://github.com/marco-lepore/yage/commit/590c7d2f0a024c27dc3c37e2272c90a59c8e1b0f), [`590c7d2`](https://github.com/marco-lepore/yage/commit/590c7d2f0a024c27dc3c37e2272c90a59c8e1b0f), [`45e268e`](https://github.com/marco-lepore/yage/commit/45e268e7bd934980173f18ea1de02a08f01684de), [`733bcda`](https://github.com/marco-lepore/yage/commit/733bcdabafcd32c2fd56cb48de884475df201282), [`2869e2a`](https://github.com/marco-lepore/yage/commit/2869e2a7888a6674e49c9af654ac22311cb2985b), [`5b4ecaf`](https://github.com/marco-lepore/yage/commit/5b4ecaf3c19098e2f9d9e85c1246a3769994de7f), [`ed846ec`](https://github.com/marco-lepore/yage/commit/ed846ec53445ac77bf356b08e87a2184038dc171), [`86f16a8`](https://github.com/marco-lepore/yage/commit/86f16a83127becd0d6fa8d10b869acaa4116cb9f), [`2b20ff6`](https://github.com/marco-lepore/yage/commit/2b20ff64d381f0194835c17ec89275a6825333d3), [`960939a`](https://github.com/marco-lepore/yage/commit/960939a48fcfb30f73e3f8d85d0338197c827097), [`3aae2f1`](https://github.com/marco-lepore/yage/commit/3aae2f10761263a32d2790b86665941335566239), [`8ad84c6`](https://github.com/marco-lepore/yage/commit/8ad84c6b8a52acd3921bff3edd82866b43dc1903), [`c6b3fe2`](https://github.com/marco-lepore/yage/commit/c6b3fe22637c5ecaa659818977f54bc6d29f3d74), [`351cb63`](https://github.com/marco-lepore/yage/commit/351cb63eb280860fc903237c33d9b1d37d4b9751), [`e551608`](https://github.com/marco-lepore/yage/commit/e551608e0967909328019a2abe90b626ce69f4e5), [`0c1e554`](https://github.com/marco-lepore/yage/commit/0c1e554cae11126b12085bde9a8c1217e2d98d4f), [`9465fbb`](https://github.com/marco-lepore/yage/commit/9465fbbc96a341ee605091355efe68df14d7c14c), [`b0f956d`](https://github.com/marco-lepore/yage/commit/b0f956dfa6b52a00e35a1edd905c1ba2c4a6be51), [`207d373`](https://github.com/marco-lepore/yage/commit/207d373f73e3b6aff8a1cbe36b5ae4097a2ff5d1), [`20fb06e`](https://github.com/marco-lepore/yage/commit/20fb06e5c808da0c1ef42e45526432ed675765f2), [`bea7218`](https://github.com/marco-lepore/yage/commit/bea7218cd64809a68f77d9ac6dddb6e9ae059326), [`500c988`](https://github.com/marco-lepore/yage/commit/500c988f0a51937b5d3301daa79137cc68a4e4da), [`dd25e67`](https://github.com/marco-lepore/yage/commit/dd25e671e45e45efa25dd0d3d1d14724fb5474cf), [`56285cd`](https://github.com/marco-lepore/yage/commit/56285cd0cdd59e95c8bde39128f180a281adf08d), [`400d631`](https://github.com/marco-lepore/yage/commit/400d631250a7139da20b6e8235d83cce01f03355), [`baf2d43`](https://github.com/marco-lepore/yage/commit/baf2d4317e36f284787de78422ecf20b9bdb3d75), [`0d13328`](https://github.com/marco-lepore/yage/commit/0d13328ede51c248a2826c703e1363c9e3c0c98b), [`d20459f`](https://github.com/marco-lepore/yage/commit/d20459f155720c165d1a58fbea95245d3ae34a56), [`1bdcdc6`](https://github.com/marco-lepore/yage/commit/1bdcdc629ca5d6219baa95c4cc75e217f377fa07), [`1d233ff`](https://github.com/marco-lepore/yage/commit/1d233ff1530c9bab8ae32d4ad5423318835397b0), [`afa87d6`](https://github.com/marco-lepore/yage/commit/afa87d63d8102fa58b12ab27dc490a3813d61d91), [`285deae`](https://github.com/marco-lepore/yage/commit/285deaef0802d99db4344212becb5159cf953330), [`cd014b8`](https://github.com/marco-lepore/yage/commit/cd014b818f2f97c10825552d6e4feccca77fb640), [`bc74a98`](https://github.com/marco-lepore/yage/commit/bc74a98ea2fc9af59f2828645919c3a0c9b43840), [`fe80a11`](https://github.com/marco-lepore/yage/commit/fe80a11e58ac70d99663c86f63aa75600d69ce02), [`fdda394`](https://github.com/marco-lepore/yage/commit/fdda394efd47114e097a569e28b3952cd0b5305a), [`474c65c`](https://github.com/marco-lepore/yage/commit/474c65c21b077ae40870869f82cfc953e693d242), [`fe37e81`](https://github.com/marco-lepore/yage/commit/fe37e817348b7dc6b636eee3638f47a094304c73), [`162ce3f`](https://github.com/marco-lepore/yage/commit/162ce3fe615dcb03e64a5dc6a050d32e734249ad), [`6b50108`](https://github.com/marco-lepore/yage/commit/6b50108c3fac00459f14d60c4f4079708fb905e3), [`b4b7da5`](https://github.com/marco-lepore/yage/commit/b4b7da5aacb69e700f56efd7383fc6a2ed9caf41), [`0bb4f74`](https://github.com/marco-lepore/yage/commit/0bb4f74b1dd5fddb8fee69ddaed2b7bbb1256023), [`66f812e`](https://github.com/marco-lepore/yage/commit/66f812e4ec6b3a25a6ec08b4d6ac027d94d9c98b), [`5b4ecaf`](https://github.com/marco-lepore/yage/commit/5b4ecaf3c19098e2f9d9e85c1246a3769994de7f), [`837fe35`](https://github.com/marco-lepore/yage/commit/837fe3579c5268ab591b380fcea23257ec919f68), [`1f0f90f`](https://github.com/marco-lepore/yage/commit/1f0f90f442a66fd6ebaf7e36e75a3ebc830e104d), [`28532d4`](https://github.com/marco-lepore/yage/commit/28532d4fe5c8d853d465c7e8f373783d4ab83bd6), [`9d3957b`](https://github.com/marco-lepore/yage/commit/9d3957b163d5b468a412436fb3e6216918bde9be)]:
  - @yagejs/core@0.13.0
  - @yagejs/renderer@0.13.0
  - @yagejs/physics@0.13.0

## 0.12.0

### Patch Changes

- [#367](https://github.com/marco-lepore/yage/pull/367) [`d6b8138`](https://github.com/marco-lepore/yage/commit/d6b813836696a1b8afd8f6cdf7ae1ddaf83f94e8) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Support editing tilemaps in Tiled with automatic preview refresh.

  Return cleanup completion for a map, its external tilesets and its counted images before the same map can reload.

  Release images and parsed tilesets acquired by a failed map load so a corrected map reads fresh assets while preserving other owners' image references.

- Updated dependencies [[`a1d07ae`](https://github.com/marco-lepore/yage/commit/a1d07ae42d858cf8e94f4bb8414096bdd4a09c16), [`a1d07ae`](https://github.com/marco-lepore/yage/commit/a1d07ae42d858cf8e94f4bb8414096bdd4a09c16), [`0c90d77`](https://github.com/marco-lepore/yage/commit/0c90d774bdbda47f5a95c92ab7aef11d7a19e7b9), [`ab3e32c`](https://github.com/marco-lepore/yage/commit/ab3e32cac2605e1b2d5b492eb41598ee75ec7aec), [`1f45e38`](https://github.com/marco-lepore/yage/commit/1f45e38d108b17e37a807c209b5d84159b88867c), [`6888d06`](https://github.com/marco-lepore/yage/commit/6888d06c6fdf2361f41c5521ebdda83dc833b6c4), [`1a9a685`](https://github.com/marco-lepore/yage/commit/1a9a685d3dc47f8045847d9b36b2a34f06002a45), [`a7fd74e`](https://github.com/marco-lepore/yage/commit/a7fd74e75347a7a1b56ab18fcfb55f2f5cf4da46), [`1520781`](https://github.com/marco-lepore/yage/commit/15207819383c8f9ea7ea299bf46aba07a0ee1a53), [`1520781`](https://github.com/marco-lepore/yage/commit/15207819383c8f9ea7ea299bf46aba07a0ee1a53), [`0f9d0bc`](https://github.com/marco-lepore/yage/commit/0f9d0bce27dd933d562fa6c9c66696b647574e69), [`0f9d0bc`](https://github.com/marco-lepore/yage/commit/0f9d0bce27dd933d562fa6c9c66696b647574e69), [`8e2ea03`](https://github.com/marco-lepore/yage/commit/8e2ea031ab3dd93c2ae09177eb833e8ccd9a2681), [`908622a`](https://github.com/marco-lepore/yage/commit/908622adcf1a401251539e9edd081ad7ffc7e642), [`082897e`](https://github.com/marco-lepore/yage/commit/082897ef31a1e663dea482c77848101cbc0c5af1), [`04b9f8a`](https://github.com/marco-lepore/yage/commit/04b9f8a25335483131f9e80b61ecd8315ad0a5af), [`ce75bb9`](https://github.com/marco-lepore/yage/commit/ce75bb9f245266f5f382232c25b9e77b66c25b0a), [`ce75bb9`](https://github.com/marco-lepore/yage/commit/ce75bb9f245266f5f382232c25b9e77b66c25b0a), [`ce75bb9`](https://github.com/marco-lepore/yage/commit/ce75bb9f245266f5f382232c25b9e77b66c25b0a), [`3bab027`](https://github.com/marco-lepore/yage/commit/3bab0271c916cd65f7e7dbe17388f7f7cedf20ff), [`f4a1214`](https://github.com/marco-lepore/yage/commit/f4a1214aa4541ac0b826ba6838066e2a214397a4), [`851310c`](https://github.com/marco-lepore/yage/commit/851310c54e04f5cdb52819050ca0a50f36b8e4c3), [`ba12b2f`](https://github.com/marco-lepore/yage/commit/ba12b2f0f851c2472abed23878b9598e57024d5f), [`847ce80`](https://github.com/marco-lepore/yage/commit/847ce80baad0ed2a18569db9f28f185c61ab7c35), [`3bab027`](https://github.com/marco-lepore/yage/commit/3bab0271c916cd65f7e7dbe17388f7f7cedf20ff), [`5efe5f6`](https://github.com/marco-lepore/yage/commit/5efe5f6de138b71048e6f4752ed74647a9fc3e76), [`d6b8138`](https://github.com/marco-lepore/yage/commit/d6b813836696a1b8afd8f6cdf7ae1ddaf83f94e8), [`d6b8138`](https://github.com/marco-lepore/yage/commit/d6b813836696a1b8afd8f6cdf7ae1ddaf83f94e8), [`7ac9d9d`](https://github.com/marco-lepore/yage/commit/7ac9d9d0fd806e5ebd552b92ef9df7eb9b897210), [`7aba1d9`](https://github.com/marco-lepore/yage/commit/7aba1d91bef7d4172a18cb8e88092cbebab3d09b), [`7aba1d9`](https://github.com/marco-lepore/yage/commit/7aba1d91bef7d4172a18cb8e88092cbebab3d09b)]:
  - @yagejs/core@0.12.0
  - @yagejs/physics@0.12.0
  - @yagejs/renderer@0.12.0

## 0.11.0

### Minor Changes

- [#315](https://github.com/marco-lepore/yage/pull/315) [`dc42ba4`](https://github.com/marco-lepore/yage/commit/dc42ba40cd3bbd04c8ff27bf4e8721f274dde034) Thanks [@marco-lepore](https://github.com/marco-lepore)! - A map owns its tileset images: loading the map loads them, unloading it frees them, and two maps no longer share tiles by accident.
  - The `tiledMap` handle loads every single-image tileset the map references, as
    ordinary counted `texture()` handles, and `assets.unload(mapHandle)` releases
    them. The images were loaded outside the asset manager's reference counts and
    the map's `unload` was empty, so a level-selection loop grew the texture cache
    without bound. Counting them means a second map on the same tileset, or a
    sprite drawing from the same sheet, keeps the image alive until it too
    releases it. Drop the separate `renderAsset(tilesetPath)` handle from your
    scene's `preload` — declaring one file twice is what makes one unload destroy
    it for the other.
  - Two maps whose tilesets share an image _file name_ no longer draw each other's
    tiles. Tile frames were written into the global Pixi cache under the image
    name as written in the map file, so `forest/terrain.png` and
    `cave/terrain.png` collided and the second map reused the first map's art. The
    same cache also handed back frames whose image had already been unloaded.
    Frames are now cut per component from the loaded image and destroyed with the
    component.
  - Breaking: `createTilemapLayers` returns `{ layers, textures }` rather than an
    array of layers. `textures` holds the frames the call cut; a caller building
    layers directly owns them and calls `destroy(false)` on each when the layers
    go. `TilemapComponent` does this for the layers it builds.
  - Unloading a map also drops the external tileset (`.tsj`) files it inlined,
    which nothing released before. A tileset file is plain data — a map that
    inlined it holds its own copy — so a second map sharing it keeps drawing and
    re-fetches the file only if it is loaded again.
  - `TilesetData` gains `resolvedImage`, the image path joined against the folder
    of the file that names it, which is the key the image loads under.
    `TilesetRef` gains `resolvedSource`, the same for an external tileset's JSON.
  - Docs: both surfaces show a map's preload as the map handle alone, state that
    unloading it releases its images, and carry the rule that one file gets one
    declaration form.

- [#304](https://github.com/marco-lepore/yage/pull/304) [`daa8214`](https://github.com/marco-lepore/yage/commit/daa821458a69d14176f5c5aebc3f4204348ddb0c) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Remove `TilemapComponent` snapshot methods and serialized data types. Persist
  the map identity and game-owned mutations explicitly, then reconstruct the
  tilemap from its asset. The parsed map (`data`) stays out of Inspector
  component state.

- [#342](https://github.com/marco-lepore/yage/pull/342) [`72c2d67`](https://github.com/marco-lepore/yage/commit/72c2d6752afd33de8e616626d436b4b85d4512bf) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Raise the PixiJS peer floor from `^8.5.0` to `^8.8.0`.

  **Breaking:** a game on PixiJS 8.5 to 8.7 must upgrade to 8.8 or newer.

  `textureSpace`, the Graphics fill property that selects how a texture or a
  gradient maps onto a shape, does not exist before PixiJS 8.8.0. Older versions
  ignore it, so the `space` option on `linearGradient` and `radialGradient` has
  no effect there and the gradient renders in whichever mapping that version
  applies. The old floor admitted versions the engine has never supported.

- [#324](https://github.com/marco-lepore/yage/pull/324) [`a7eda5d`](https://github.com/marco-lepore/yage/commit/a7eda5d7cee1e163ea09362709d7ab35687f0fb6) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Add compound colliders and keep collider geometry aligned with entity scale.
  - Return collider parts from `toPhysicsColliders` so the result can be passed directly to one compound collider.

- [#310](https://github.com/marco-lepore/yage/pull/310) [`8064fa6`](https://github.com/marco-lepore/yage/commit/8064fa64099feeb1d164360b668e0721a14b7bbe) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Component lookup and queries match subclasses, so a base class can name a family.
  - Breaking: `TilemapRenderSystem` is removed, along with its export and its
    registration. `TilemapComponent` extends `VisualComponent`, so `DisplaySystem`
    syncs it directly. Draw order comes from the render tree and `zIndex`, which
    the removed system did not affect.
  - A tilemap in a depth-sorted layer keys off its unmodified position, so a
    render-only modifier offset no longer shifts its depth.

- [#314](https://github.com/marco-lepore/yage/pull/314) [`8f11936`](https://github.com/marco-lepore/yage/commit/8f119362281bf31ab59b8b907816886922aaf18f) Thanks [@marco-lepore](https://github.com/marco-lepore)! - A map answers and draws where its tiles are, and a map with one bad tileset or one bad tile still renders.
  - An external tileset's `image` resolves against the tileset file's own folder,
    which is the path Tiled writes there. Both doc surfaces already stated that
    rule; the loader read it against the map's folder instead, so the standard
    shared-tileset layout — `maps/level.json` referencing `../tilesets/terrain.tsj`
    whose image sits beside it — requested `maps/terrain.png` and every tile
    rendered blank. An embedded tileset still resolves against the map's folder.
    Both paths go through Pixi's `path.join`, so `..` segments collapse and one
    file yields one cache entry.
  - `getTileAt` converts the query point through the inverse of the entity's world
    transform. It subtracted the entity's local position, while the renderer draws
    from the world transform, so a map parented under another entity or given a
    scale answered for cells that are not where it drew: a child map under a
    parent at x=100 returned `null` over drawn tiles, and a map at scale 2
    returned the second column for a point inside the first. A world scale of 0
    collapses the map and the method returns `null`.
  - No map-authoring mistake stops a map from building. A tile whose tileset never
    resolved (`tsx-tileset`, `unresolved-tileset`) and a tile whose id belongs to
    no tileset are skipped, and the rest of the map draws — matching the seven
    other `error` diagnostics, which have always dropped the content they name and
    kept going. Two of them killed the whole component instead, from inside
    `TilemapComponent.onAdd`. A tileset image that is not loaded when the
    component is added still throws, naming the image and its tileset: that is a
    load-order mistake, fixed by preloading the image, not a property of the map.
  - New `unknown-gid` diagnostic (severity `error`) reports the cells a layer
    fills with a tile id no tileset owns, naming the layer and, per distinct id,
    the first cell it appears in. A single-image tileset owns the ids its
    `tilecount` covers, and a collection-of-images tileset owns exactly the ids it
    lists — Tiled preserves the other tiles' ids when an image is deleted, so a
    collection's ids are neither dense nor bounded by `tilecount`. An id past a
    tileset's own is no longer attributed to it.
  - `encoded-layer-data` fires on layer data that is not a flat number array. It
    also fired on the presence of an `encoding` field, so a CSV-encoded layer —
    a flat number array that renders correctly — was reported as dropped content.
  - Breaking: `getPropertyArray` (and `resolveRefArray` through it) throws when
    the indices skip one, naming the missing index. It returned a sparse array
    typed as dense, so `point[0]` plus `point[2]` handed back a hole typed as a
    value.
  - Docs: the collision recipe on both surfaces spawns one static entity per
    converted shape under a grouping parent. It looped `walls.add(new
ColliderComponent(cfg))` over the configs, and an entity holds one component
    per class, so any map with two or more collision objects threw during the
    scene's `onEnter`. Both surfaces also gain the `unknown-gid` code, the rule
    that no diagnostic stops a map from rendering, and the limit that a diagonal
    flip on a non-square tile draws unrotated.

- [#318](https://github.com/marco-lepore/yage/pull/318) [`33d00e3`](https://github.com/marco-lepore/yage/commit/33d00e37801a300710cc10de0352b1aa1b1ba2f1) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Export `toPhysicsColliders` from `@yagejs/tilemap/physics`. The root tilemap
  entry remains usable without installing the optional `@yagejs/physics` peer.

### Patch Changes

- [#294](https://github.com/marco-lepore/yage/pull/294) [`9b9fe07`](https://github.com/marco-lepore/yage/commit/9b9fe07d7f32219c0e9aa37265b526cdc5924ce8) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Add composable game-feel cues with visual, time, camera, audio, filter, and
  particle effects.
  - Keep tilemap base alpha separate from inherited visual opacity modifiers.
  - Combine tilemap transforms with inherited visual position, rotation, and
    scale modifiers during rendering.
  - Apply effective alpha through the tilemap color filter without changing the
    serialized base value.

- Updated dependencies [[`d2adfed`](https://github.com/marco-lepore/yage/commit/d2adfedb0e5d15269fe941a3a24f23ddb0126aa4), [`d951322`](https://github.com/marco-lepore/yage/commit/d951322da3dff3adfc532732f1578cc6f1149fa7), [`dc42ba4`](https://github.com/marco-lepore/yage/commit/dc42ba40cd3bbd04c8ff27bf4e8721f274dde034), [`dc42ba4`](https://github.com/marco-lepore/yage/commit/dc42ba40cd3bbd04c8ff27bf4e8721f274dde034), [`56570ae`](https://github.com/marco-lepore/yage/commit/56570ae539b98d2eefa000898c71eabea28df571), [`ef10527`](https://github.com/marco-lepore/yage/commit/ef105273f26b968d21109234a122dc87517cbaf9), [`daa8214`](https://github.com/marco-lepore/yage/commit/daa821458a69d14176f5c5aebc3f4204348ddb0c), [`daa8214`](https://github.com/marco-lepore/yage/commit/daa821458a69d14176f5c5aebc3f4204348ddb0c), [`daa8214`](https://github.com/marco-lepore/yage/commit/daa821458a69d14176f5c5aebc3f4204348ddb0c), [`c105024`](https://github.com/marco-lepore/yage/commit/c105024b5402c11dc36da52b08f6ab39354da8a5), [`c8ad215`](https://github.com/marco-lepore/yage/commit/c8ad215530681caeb63484cc07b118cd977a5ba5), [`08b0d06`](https://github.com/marco-lepore/yage/commit/08b0d06b63a44a51bd6f8e8308574fd41c96af59), [`08b0d06`](https://github.com/marco-lepore/yage/commit/08b0d06b63a44a51bd6f8e8308574fd41c96af59), [`33d00e3`](https://github.com/marco-lepore/yage/commit/33d00e37801a300710cc10de0352b1aa1b1ba2f1), [`1b12043`](https://github.com/marco-lepore/yage/commit/1b120433e9570b21f5748c8cfaaf98bc781c4a62), [`7275620`](https://github.com/marco-lepore/yage/commit/7275620756183b22de3df1009e1e07615db9b40e), [`4bab66f`](https://github.com/marco-lepore/yage/commit/4bab66f0e34a387155bbc7168b048dcac167525f), [`cfde97d`](https://github.com/marco-lepore/yage/commit/cfde97de2c94416cb5bbab26a12f9c290e6b66cf), [`47bf729`](https://github.com/marco-lepore/yage/commit/47bf7297056a506d5d21cbedaa3568a363d22051), [`9b9fe07`](https://github.com/marco-lepore/yage/commit/9b9fe07d7f32219c0e9aa37265b526cdc5924ce8), [`9e194ec`](https://github.com/marco-lepore/yage/commit/9e194ec386a74c0f1ad5699c3c0db183aa86f1b1), [`9e194ec`](https://github.com/marco-lepore/yage/commit/9e194ec386a74c0f1ad5699c3c0db183aa86f1b1), [`05492cb`](https://github.com/marco-lepore/yage/commit/05492cb8e27f89fe82fedd6e307afa2f90d1f68f), [`05492cb`](https://github.com/marco-lepore/yage/commit/05492cb8e27f89fe82fedd6e307afa2f90d1f68f), [`05492cb`](https://github.com/marco-lepore/yage/commit/05492cb8e27f89fe82fedd6e307afa2f90d1f68f), [`56570ae`](https://github.com/marco-lepore/yage/commit/56570ae539b98d2eefa000898c71eabea28df571), [`aed53f7`](https://github.com/marco-lepore/yage/commit/aed53f7f5679f824846dee3c55c0342f7f07cf98), [`01f3944`](https://github.com/marco-lepore/yage/commit/01f39449f8856d1ed0e3e842a6ea1173a7a49ec6), [`91a1f26`](https://github.com/marco-lepore/yage/commit/91a1f267411f69e3a7df448a54f516785594a07c), [`01f3944`](https://github.com/marco-lepore/yage/commit/01f39449f8856d1ed0e3e842a6ea1173a7a49ec6), [`33d00e3`](https://github.com/marco-lepore/yage/commit/33d00e37801a300710cc10de0352b1aa1b1ba2f1), [`72c2d67`](https://github.com/marco-lepore/yage/commit/72c2d6752afd33de8e616626d436b4b85d4512bf), [`ba57361`](https://github.com/marco-lepore/yage/commit/ba5736175e8b3e06157e680b4b66d10eb8d06823), [`aa5b78e`](https://github.com/marco-lepore/yage/commit/aa5b78e18b56d17bdca4ffb8299c8ea83979e05a), [`439d0e2`](https://github.com/marco-lepore/yage/commit/439d0e205228bee15d8d79607abdba5731b0873b), [`1b12043`](https://github.com/marco-lepore/yage/commit/1b120433e9570b21f5748c8cfaaf98bc781c4a62), [`0273a69`](https://github.com/marco-lepore/yage/commit/0273a69dfe675e636e1488c6c81c9072c1e64b35), [`a7eda5d`](https://github.com/marco-lepore/yage/commit/a7eda5d7cee1e163ea09362709d7ab35687f0fb6), [`56570ae`](https://github.com/marco-lepore/yage/commit/56570ae539b98d2eefa000898c71eabea28df571), [`aaf1279`](https://github.com/marco-lepore/yage/commit/aaf1279455bc655681cf15c8edc64b1407b2a823), [`0bc41ac`](https://github.com/marco-lepore/yage/commit/0bc41ac6c3cce2770a588d90f2662b21c458ed71), [`8064fa6`](https://github.com/marco-lepore/yage/commit/8064fa64099feeb1d164360b668e0721a14b7bbe), [`8064fa6`](https://github.com/marco-lepore/yage/commit/8064fa64099feeb1d164360b668e0721a14b7bbe), [`8f11936`](https://github.com/marco-lepore/yage/commit/8f119362281bf31ab59b8b907816886922aaf18f), [`b087462`](https://github.com/marco-lepore/yage/commit/b087462ab2ae27bebb7ce274402c9e278f6d472a), [`8bb9e0b`](https://github.com/marco-lepore/yage/commit/8bb9e0b905017ac724f70fc8fe55014605563e88), [`8d7b5e3`](https://github.com/marco-lepore/yage/commit/8d7b5e3fe395898c7f4cbde0b352acc2713e6559), [`8d7b5e3`](https://github.com/marco-lepore/yage/commit/8d7b5e3fe395898c7f4cbde0b352acc2713e6559), [`8d7b5e3`](https://github.com/marco-lepore/yage/commit/8d7b5e3fe395898c7f4cbde0b352acc2713e6559), [`b64cd45`](https://github.com/marco-lepore/yage/commit/b64cd453a65a83899b9e8d5fecf4ad43bf1eb3d4), [`ff52a8a`](https://github.com/marco-lepore/yage/commit/ff52a8a4816b18f7de5309ab08606183db67e071)]:
  - @yagejs/renderer@0.11.0
  - @yagejs/core@0.11.0
  - @yagejs/physics@0.11.0

## 0.10.4

### Patch Changes

- Updated dependencies [[`7a0d56e`](https://github.com/marco-lepore/yage/commit/7a0d56e3540e246673353b7b6facfeebedb2a51f), [`753050b`](https://github.com/marco-lepore/yage/commit/753050b08270af8a73f694e27ca886613c1b57fa)]:
  - @yagejs/core@0.10.4
  - @yagejs/renderer@0.10.4

## 0.10.3

### Patch Changes

- [#272](https://github.com/marco-lepore/yage/pull/272) [`c3d4459`](https://github.com/marco-lepore/yage/commit/c3d4459b6e73971b93aa81bad60d7625b5280092) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Tiles are anchored the way Tiled draws them, and a tile object keeps the tile it draws.
  - Every tile image is anchored to the bottom-left of its cell, whatever its size: one taller than the map's grid overhangs upward, a wider one to the right, and one smaller than the grid sits on the cell's bottom edge. Tiles occupied the top-left of their cell before, which drew a tall prop one or more cells too low and a small one too high. A collection-of-images tileset measures each tile's own image, so tall and short props in one tileset both land correctly — a tile smaller than the grid moves down even when the tileset's declared tile size matches the grid, because that size records only the largest image in the collection. A single-image tileset whose tile size equals the grid is unaffected.
  - `MapObject.gid` (and the raw Tiled `TileObject.gid`) carries the global tile ID of an object that draws a tile, flip bits included — split them with `readTileGid`. It is absent on every other object type.
  - A tile object's `x`/`y` is normalised to its top-left corner, honouring the owning tileset's `objectalignment` and the object's own rotation, so `getObjects()`, `findObject()`, `getCollisionShapes()`, `toPhysicsColliders()` and spawn code all place it where Tiled shows it. A game that compensated for the old coordinates by hand — `obj.y - obj.height` or similar — should drop that adjustment. Every other object type is untouched.
  - `validateTiledMap()` reports a `tile-object` error per object layer, naming the tile objects whose images are not drawn.

  Collision shapes authored on a tile inside the tileset are not read — a tile object's collider is its whole box — and a tile object's image is not drawn, so you spawn the sprite yourself from its `gid`.

- Updated dependencies [[`3cb9d19`](https://github.com/marco-lepore/yage/commit/3cb9d190e4720816c7ba83a1e6fafd4b05d2684e), [`6dc493e`](https://github.com/marco-lepore/yage/commit/6dc493e32c8a20e928621490c1308f99324e7208), [`d337ce3`](https://github.com/marco-lepore/yage/commit/d337ce3a0a8eddce46117d7ff17eabbb6f2d03b3), [`f106e5d`](https://github.com/marco-lepore/yage/commit/f106e5d3bcc0f8a6a8aa449fee9a0f9c187b4d35), [`6eaad69`](https://github.com/marco-lepore/yage/commit/6eaad6992b0923ec194e3d5e5c3f1eb812afbee8), [`83c9993`](https://github.com/marco-lepore/yage/commit/83c999385c645f158dc3ef7a8cdd995fd9f2b37c), [`31d6435`](https://github.com/marco-lepore/yage/commit/31d6435fd4260363988603fdc2e292478247e314)]:
  - @yagejs/core@0.10.3
  - @yagejs/renderer@0.10.3

## 0.10.2

### Patch Changes

- [#259](https://github.com/marco-lepore/yage/pull/259) [`7002ce8`](https://github.com/marco-lepore/yage/commit/7002ce8d35e7a10c384496fcef166884fed5e0b4) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Carry through the parts of a Tiled map the package used to drop, and report the forms it cannot render.
  - Custom properties now survive conversion for the map, each tile layer, each object layer and each tileset, so a map can carry its own biome, music track or level index without a marker object. `TilemapData` gains `properties` and a `tilesets: TilesetInfo[]` list, and `getProperty` / `getPropertyArray` / `resolveRef` / `resolveRefArray` accept anything with a `properties` array.
  - `validateTiledMap()` reports the Tiled features this package does not render: isometric maps, infinite and chunked maps, base64-encoded layer data, group layers, image layers, `.tsx` tileset references, parallax, and tile animations it cannot play. The same list is on `TilemapData.diagnostics`, and `TilemapComponent` logs it once per map. A group layer and its nested layers were previously skipped with no signal at all.
  - `getObjectGroups()` and `extractObjectGroups()` return `{ layer, class, objects }` records. Two layers holding the same class stay separate, and a classless object is grouped under its layer rather than keyed by its name. `getObjects()` and `extractObjects()` are unchanged.
  - A map with an embedded tileset loads. The loader treats a source-less tileset reference as its own data instead of skipping it, which previously made such a map fail at the first tile with `Could not resolve texture for tile GID 1 in tileset "undefined"`.
  - `TilemapComponent` extends the renderer's `VisualComponent`, so it takes `tint`, `alpha`, `blendMode`, `visible` and `interactive` options and exposes `.fx` and `setMask`. Tint and alpha are applied through a colour filter on the map container, because the tile shader has no colour input; an untinted, fully opaque map attaches no filter. The snapshot gains the shared visual fields.
  - Tiled draw offsets are applied: a tileset's `tileoffset` and a layer's `offsetx`/`offsety` shift tile placement, object-layer offsets shift the object coordinates that feed collision extraction and spawns, and `getTileAt` reads each layer through its own offset.
  - A layer hidden or faded in Tiled renders that way: `createTilemapLayers` honours per-layer `visible` and `opacity`.
  - A single-image tileset renders when it also carries a `tiles[]` array. Tiled writes that array as soon as one tile has an animation, class, custom property or collision shape, and such a tileset was treated as a collection-of-images and threw at the first tile.
  - Tile animations authored in Tiled play, with no component option or per-frame game code. The clock comes from the scene, so pause and `timeScale` apply. An animation plays when its tileset is a single image, its frames are equal-duration, and they sit a constant distance apart in that image — the shape Tiled's animation editor produces by default. Anything else renders unanimated, as the tile the map places, and reports an `unsupported-tile-animation` warning naming the tile and the reason. The animation phase is not saved; a restored tilemap starts its cycle from zero.
  - Flipped and rotated tiles render in the orientation Tiled shows, across all eight combinations of its horizontal, vertical and diagonal flips. A single flipped tile previously made the whole map fail to load with `No tileset found for tile GID 2684354561`, because the flip bits were read as part of the tile id. `getTileAt` returns the id with those bits removed, and `readTileGid` splits a raw GID from `TilemapData` into its id and orientation.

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
  - `TilemapComponent` hides its rendered layers while the entity is dormant and shows them again on reactivation.

### Patch Changes

- Updated dependencies [[`34d45fd`](https://github.com/marco-lepore/yage/commit/34d45fd690d747b7d8dd36a5972ef20d21d574da), [`f48983d`](https://github.com/marco-lepore/yage/commit/f48983dbb4e43c25b455ac3f96e7d8684266bbc3), [`f48983d`](https://github.com/marco-lepore/yage/commit/f48983dbb4e43c25b455ac3f96e7d8684266bbc3), [`042755b`](https://github.com/marco-lepore/yage/commit/042755b5649a90e99c8840747349255fbb3f95be), [`042755b`](https://github.com/marco-lepore/yage/commit/042755b5649a90e99c8840747349255fbb3f95be), [`f1048ab`](https://github.com/marco-lepore/yage/commit/f1048ab756feee84e593609521c3a58fcfc1c1a7), [`4a5b3b6`](https://github.com/marco-lepore/yage/commit/4a5b3b639ddcbb285b6a4733b89d27bcee14c50c), [`d459026`](https://github.com/marco-lepore/yage/commit/d4590265b9aa5297fb99d20b92bb5a2f19cac0c5), [`8400b55`](https://github.com/marco-lepore/yage/commit/8400b5519cb3401a0ad91ab1be511e3d885cc203), [`81eafe0`](https://github.com/marco-lepore/yage/commit/81eafe04c3b362832e2dc873bea996f36f4601fd)]:
  - @yagejs/core@0.10.0
  - @yagejs/renderer@0.10.0

## 0.9.0

### Minor Changes

- [#168](https://github.com/marco-lepore/yage/pull/168) [`3d7d69e`](https://github.com/marco-lepore/yage/commit/3d7d69ee94ea1dc4db7b2369127cb3b36eb53556) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Tiled collision-shape extraction and physics/debug correctness fixes, plus collider rotation support.
  - Object rotation is honored during collision extraction (it was previously ignored): polygon, polyline, and sampled-ellipse vertices come out rotated; a rotated circle's position shift is baked into `x`/`y`; rect and capsule configs carry a new optional `rotation` (radians) that `toPhysicsColliders` forwards to the physics collider, with the center offset rotated about the Tiled pivot.
  - Tiled polygon objects now emit a closed polyline: the first vertex is appended at the end, so the boundary's closing edge collides instead of leaving a gap.
  - Non-circular Tiled ellipses are approximated with a 24-vertex convex polygon instead of collapsing to a circle with the wider radius. Circular ellipses still emit an exact `circle`.
  - Tiled polyline objects are now extracted as open polyline colliders (previously they fell through to a degenerate 0×0 rect). `MapObject` carries the new optional `polyline` vertex list.

- [#178](https://github.com/marco-lepore/yage/pull/178) [`82db867`](https://github.com/marco-lepore/yage/commit/82db867c0176208d5968ae3aa68296db3d724955) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Unify the five visual components' options, delete the raw-texture escape
  hatches, and stop leaking raw `pixi.js` types from public signatures.
  - `TilemapComponent.container` is now typed as `@yagejs/renderer`'s
    `DisplayContainer` alias instead of a raw `pixi.js` import. Type-only
    change — the field still holds the real Pixi `Container`.

### Patch Changes

- [#192](https://github.com/marco-lepore/yage/pull/192) [`f6c2fa8`](https://github.com/marco-lepore/yage/commit/f6c2fa8e508620fb5356b8e4481a199115a73a45) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Snapshot restore order is now driven by a `restorePriority` static on each component class.
  - `TilemapComponent` declares priority 50, keeping it inside the engine band so it restores before undeclared game components.

- Updated dependencies [[`a5c8be9`](https://github.com/marco-lepore/yage/commit/a5c8be9527ce31a5a8f0ce6b6d94a830d2322c83), [`c62453b`](https://github.com/marco-lepore/yage/commit/c62453b48a5f5dbebdb26c6bab495cc7d5b64195), [`0574e44`](https://github.com/marco-lepore/yage/commit/0574e44d68df2568c57d0275aff139bddebb06da), [`3f7a367`](https://github.com/marco-lepore/yage/commit/3f7a367edc5af8d0d78e6e95bcc709bd8b77d783), [`a5d7d53`](https://github.com/marco-lepore/yage/commit/a5d7d5370fb8db567f4ceb39934574ab5c37a174), [`22c05c8`](https://github.com/marco-lepore/yage/commit/22c05c8a561d6361ca3489eaa2d0a0ea5caf2492), [`22f8534`](https://github.com/marco-lepore/yage/commit/22f8534e8dbc9ef054c23a570ab851f8710db68f), [`da97f10`](https://github.com/marco-lepore/yage/commit/da97f10ba7cb7627f48efccf3bfe1836bfac3dbc), [`f6c2fa8`](https://github.com/marco-lepore/yage/commit/f6c2fa8e508620fb5356b8e4481a199115a73a45), [`f6c2fa8`](https://github.com/marco-lepore/yage/commit/f6c2fa8e508620fb5356b8e4481a199115a73a45), [`10d3ac5`](https://github.com/marco-lepore/yage/commit/10d3ac5ec3f3dca593f35728b175df3bfd073bb6), [`8a933db`](https://github.com/marco-lepore/yage/commit/8a933db95eedb908ad98e95631d5022fe1e0ef28), [`9b637bc`](https://github.com/marco-lepore/yage/commit/9b637bcd832476a6c47eb4dacb8cf33e9c5139b0), [`3fbbe3d`](https://github.com/marco-lepore/yage/commit/3fbbe3d3c936f636d5069e296a4ca228b7511c86), [`9b02d02`](https://github.com/marco-lepore/yage/commit/9b02d024fe54ea30efef01a109387b839266b791), [`8156b6d`](https://github.com/marco-lepore/yage/commit/8156b6dcc8429b738c3efeb949fafd1cce245330), [`8d061c5`](https://github.com/marco-lepore/yage/commit/8d061c54eb0bbf3aed75b2b943fef1affdce7667), [`0735a9a`](https://github.com/marco-lepore/yage/commit/0735a9a3a1fa6e3f7b8549887b9b87d43674df98), [`82db867`](https://github.com/marco-lepore/yage/commit/82db867c0176208d5968ae3aa68296db3d724955)]:
  - @yagejs/renderer@0.9.0
  - @yagejs/core@0.9.0

## 0.8.0

### Patch Changes

- Updated dependencies [[`62da81f`](https://github.com/marco-lepore/yage/commit/62da81f67076fccaff3a8af6c805dd919c6a687f), [`62da81f`](https://github.com/marco-lepore/yage/commit/62da81f67076fccaff3a8af6c805dd919c6a687f), [`cc29414`](https://github.com/marco-lepore/yage/commit/cc29414877a074688a411d93f7ecf6781ca82ea2), [`2982d21`](https://github.com/marco-lepore/yage/commit/2982d21facc865261e258ee02dc6b8000f226e9f), [`8e2ab0b`](https://github.com/marco-lepore/yage/commit/8e2ab0b301748c2ac5f3d90224d3a2cc92393865), [`face78b`](https://github.com/marco-lepore/yage/commit/face78ba63f9ef6eb52d8a677fc1d8b1457212e6), [`555a868`](https://github.com/marco-lepore/yage/commit/555a86888ec3aedca42587fab7eb3ec5f0c6eeb8), [`664748f`](https://github.com/marco-lepore/yage/commit/664748fdf3c6a9527981746d0c5bd2528db4402d), [`664748f`](https://github.com/marco-lepore/yage/commit/664748fdf3c6a9527981746d0c5bd2528db4402d), [`4627c80`](https://github.com/marco-lepore/yage/commit/4627c80e409226ff58c2214c2e1bb76e9e1d769f), [`cafa74c`](https://github.com/marco-lepore/yage/commit/cafa74cbe90ec1143c60dcfd782a0a76c8d859dd), [`3991288`](https://github.com/marco-lepore/yage/commit/39912883cf191cd065ef0b5779f1b65b53bcbea8), [`23e357f`](https://github.com/marco-lepore/yage/commit/23e357f605957cc24e58ec2e504a82d4ebdcc9a0), [`68e7243`](https://github.com/marco-lepore/yage/commit/68e72436209f7e03f0e8ad0bde94f3d23562bcbe)]:
  - @yagejs/core@0.8.0
  - @yagejs/renderer@0.8.0

## 0.7.0

### Minor Changes

- [#68](https://github.com/marco-lepore/yage/pull/68) [`903b2b9`](https://github.com/marco-lepore/yage/commit/903b2b9539015e8109f0bb456ba75811ad8fba4f) Thanks [@marco-lepore](https://github.com/marco-lepore)! - feat(tilemap): capsule/ellipse + concave-polygon collider support

  **Tiled shape coverage.** `extractCollisionShapes` / `toPhysicsColliders`
  now branch on the `ellipse` and `capsule` flags Tiled writes on object
  instances; previously those silently fell through to the default
  rectangle path and produced wrong AABB hitboxes. Ellipses become
  `circle` colliders (with a dev-warning fallback when `width !== height`,
  since Rapier has no real ellipse primitive); capsule objects become
  `capsule` colliders oriented along the longer axis.

  **Concave polygons via polyline.** Tiled polygons are authored as
  outlines, not solid hulls, so `toPhysicsColliders` now emits them as
  the new `shape: "polyline"` variant (chain of line segments). Unlike
  `shape: "polygon"`, polylines preserve concave detail — at the cost of
  being static-only (no inertia computed). The existing convex `polygon`
  path now logs a dev warning when the input vertex list is concave, so
  the silent convex-hull widening can't return.

  **Breaking — `TilemapColliderConfig` types.** `extractCollisionShapes`
  previously returned `RectColliderConfig | PolygonColliderConfig`; it
  now also returns `CircleColliderConfig`, `CapsuleColliderConfig`, and
  `PolylineColliderConfig` (and Tiled polygons map to `polyline` rather
  than `polygon`). Code that exhaustively switches on the `type` field
  needs new arms for `"circle"`, `"capsule"`, `"polyline"`, and should
  treat the existing `"polygon"` case as covering only pre-converted
  convex hull data.

  **Breaking — `ColliderShape` adds `polyline` + `axis`.** The physics
  `ColliderShape` discriminated union gains a `polyline` variant and the
  `capsule` variant gains an optional `axis: "x" | "y"` field (default
  `"y"`, matching previous behavior).

### Patch Changes

- [#67](https://github.com/marco-lepore/yage/pull/67) [`a6dda59`](https://github.com/marco-lepore/yage/commit/a6dda59d9328666980c17c937f1ec7bd023efc40) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Guard the Tiled tileset subtexture cache against duplicate keys, and key cache entries on the tileset image path.
  - `tiledMapLoaderParser` called `Assets.cache.set(cacheKey, subtex)` unconditionally for every tile on every load — re-loading the same map (or two maps that share a tileset) triggered Pixi's `[Cache] already has key` warning and re-allocated subtextures the cache already held. The loader now skips both the `Texture` construction and the `cache.set` when the key already exists.
  - The subtexture cache key now derives from the tileset's image path rather than its user-supplied display name, so two tilesets that happen to share a name can't silently return one another's subtextures. The loader and `parseTiledMap` share a `subtextureCacheKey()` helper to stay in lock-step.
  - Documented the JSON-tileset requirement: tilesets must be exported from Tiled as JSON (`.tsj` / `.json`); the default `.tsx` XML format isn't supported by the loader.

- [#66](https://github.com/marco-lepore/yage/pull/66) [`57a6441`](https://github.com/marco-lepore/yage/commit/57a6441f9ef8b5f7140959d6393930c2326d70e0) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Fix tilemap drift when a sibling layer renders a filter (`hitFlash`, `bloom`, etc.). `TilemapPlugin.install` now runtime-patches `@pixi/tilemap`'s `TilemapPipe.execute` to read the currently-bound uniform group instead of `renderer.globalUniforms._activeUniforms.at(-1)` (which is the per-frame push log and stays populated after a filter pops, so subsequent tilemap draws were picking up the filter's leftover `uWorldTransformMatrix`). The patch also swaps `tilemap.worldTransform` for `tilemap.groupTransform` to match what Pixi's own `SpritePipe` / `GraphicsPipe` do — Pixi populates `worldTransform` as `parentRG.worldTransform × relativeGroupTransform` when the tilemap sits inside a sub-render-group, so combining it with `uWorldTransformMatrix` would double-apply the camera + fit transform.

  The patch is applied once in `TilemapPlugin.install` and is idempotent. Targets `@pixi/tilemap@5.0.2`; the dependency is now pinned to that exact version so a transparent minor bump can't silently change the pipe shape under us.

- Updated dependencies [[`a6dda59`](https://github.com/marco-lepore/yage/commit/a6dda59d9328666980c17c937f1ec7bd023efc40), [`8d80f18`](https://github.com/marco-lepore/yage/commit/8d80f1856ac897e8dcaa28543d57ff16750e97f3), [`069d41e`](https://github.com/marco-lepore/yage/commit/069d41e711aeb6218c1438f52a2b098ff8946526), [`90e4d30`](https://github.com/marco-lepore/yage/commit/90e4d3064d9c2804549d62844067cf487d592f0a), [`a6dda59`](https://github.com/marco-lepore/yage/commit/a6dda59d9328666980c17c937f1ec7bd023efc40), [`57a6441`](https://github.com/marco-lepore/yage/commit/57a6441f9ef8b5f7140959d6393930c2326d70e0), [`0e9f86c`](https://github.com/marco-lepore/yage/commit/0e9f86cc42bb632d38a67c22aa31b6dd21cf82e7), [`a6dda59`](https://github.com/marco-lepore/yage/commit/a6dda59d9328666980c17c937f1ec7bd023efc40), [`7ca5050`](https://github.com/marco-lepore/yage/commit/7ca5050d91479121039af5e4898fc0c220e8d7c3)]:
  - @yagejs/renderer@0.7.0
  - @yagejs/core@0.7.0

## 0.6.0

### Minor Changes

- [#59](https://github.com/marco-lepore/yage/pull/59) [`9a2519b`](https://github.com/marco-lepore/yage/commit/9a2519ba9ed739cacc116699fc2944eb54930e23) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Tilemap DX pass — Tiled-derived auto-keys, asset-handle constructor, ergonomic object lookups.
  - New `source: AssetHandle<TiledMapData>` option on `TilemapComponent` — pass the same handle you preload, and the component captures both the parsed data and the asset path. Becomes the default form in docs; `mapKey` and `map` keep working.
  - New `tiledObjectKey(prefix, id)` helper plus `tilemap.objectKey(obj)` and `tilemap.forEachObject(layerName, fn)` for spawning entities directly from Tiled objects with stable `entity.key` values like `<mapKey>#object:<id>`. Combine with `scene.spawn(Class, params, { key })` (PR [#56](https://github.com/marco-lepore/yage/issues/56)) to thread Tiled identity into persistent stores.
  - New `keyPrefix` option lets games override the auto-key prefix when running multiple instances of the same map (instanced dungeons, per-floor layouts).
  - New direct lookups on `TilemapComponent`: `findObject(id)`, `findObjectByName(name)`, `getAllObjects()`.
  - New typed property/ref helpers on the component: `getProperty`, `getPropertyArray`, `resolveRef`, `resolveRefArray`. The ref helpers walk every object layer for you so callers don't have to gather a pool first.
  - The dungeon `tilemap` example now drives the player and enemies from the Tiled object layer using the new auto-key path; the debug overlay visualises walls, spawn points, and `EnemySpawnController`-to-spawn wiring resolved via `resolveRefArray`.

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

- [#20](https://github.com/marco-lepore/yage/pull/20) [`6143e03`](https://github.com/marco-lepore/yage/commit/6143e0346820dd74d78b1d345ac4ebc5e4294769) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Adopt scene-scoped DI.
  - `TilemapComponent` resolves its layer through `SceneRenderTreeKey` (scene-scoped) instead of the removed `RenderLayerManagerKey`.

- Updated dependencies [[`233aed2`](https://github.com/marco-lepore/yage/commit/233aed24dcd68e020a20a030d13668224ce22c4b), [`6c3f4ad`](https://github.com/marco-lepore/yage/commit/6c3f4adfecf1d56710fa9a1e7da5826c2fee714c), [`7c0ced1`](https://github.com/marco-lepore/yage/commit/7c0ced138305b55473b98bf3302ff6a21e8860df), [`7c0ced1`](https://github.com/marco-lepore/yage/commit/7c0ced138305b55473b98bf3302ff6a21e8860df), [`fc717ba`](https://github.com/marco-lepore/yage/commit/fc717bac2bc530a2c396da604d614f762d272232), [`6c3f4ad`](https://github.com/marco-lepore/yage/commit/6c3f4adfecf1d56710fa9a1e7da5826c2fee714c), [`6c3f4ad`](https://github.com/marco-lepore/yage/commit/6c3f4adfecf1d56710fa9a1e7da5826c2fee714c), [`6c3f4ad`](https://github.com/marco-lepore/yage/commit/6c3f4adfecf1d56710fa9a1e7da5826c2fee714c), [`6c3f4ad`](https://github.com/marco-lepore/yage/commit/6c3f4adfecf1d56710fa9a1e7da5826c2fee714c)]:
  - @yagejs/renderer@0.2.0
  - @yagejs/core@0.2.0
