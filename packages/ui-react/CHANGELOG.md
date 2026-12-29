# @yagejs/ui-react

## 0.13.0

### Minor Changes

- [#617](https://github.com/marco-lepore/yage/pull/617) [`2b18682`](https://github.com/marco-lepore/yage/commit/2b186820083790ad1c0a7e6c8bb43df54ed8c70e) Thanks [@marco-lepore](https://github.com/marco-lepore)! - `UIText`, string button labels and their React components accept `fit` to size the text to its layout box. Choose a minimum and preferred size, optionally limit the number of lines, and read `UIText.fitResult` to check for overflow. Combine with `truncate` to shorten a one-line label only after it reaches the minimum. With or without fitting, truncation now stops at an explicit line break and preserves grapheme boundaries. Ellipsis marks an omitted second line even in a wide slot.

- [#419](https://github.com/marco-lepore/yage/pull/419) [`5ffc62f`](https://github.com/marco-lepore/yage/commit/5ffc62f0cb8a73c92880a09c2101d52cedfdaf03) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Raise the PixiJS peer or dependency range from `^8.8.0` to `^8.22.0`.

  **Breaking:** a game on PixiJS 8.8 to 8.21 must upgrade to 8.22 or newer.

  Pixi 8.21.0 throws when nested filters draw after the renderer resizes, and 8.16.0 to 8.17.1 corrupt filters and render textures on iOS 18.0 and 18.1.

- [#429](https://github.com/marco-lepore/yage/pull/429) [`fdda394`](https://github.com/marco-lepore/yage/commit/fdda394efd47114e097a569e28b3952cd0b5305a) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Split text hands out its characters, words and lines as `TextSegment`s.
  - Breaking: `useSplitText()`'s `chars`, `words` and `lines` hold `readonly TextSegment[]`. A segment has no Pixi `Text`, `BitmapText` or `Container` API.

- [#501](https://github.com/marco-lepore/yage/pull/501) [`7a5527f`](https://github.com/marco-lepore/yage/commit/7a5527f0422351524ba069d9db67b918b69fa4b6) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Lay out floating content and a React `UIRoot` tree under one Yoga column, instead of stacking their top-level elements by hand.
  - A float's content and a `UIRoot`'s top-level elements now hang under one column container. Adding, removing, reordering or hiding one marks the column dirty, so the float or tree lays out again through the same Yoga dirty tracking as every other UI tree. The float no longer keeps its own record of what it last stacked.
  - A top-level element's `margin` and `alignSelf` now apply within that column; before, they did nothing.
  - `FloatingHandle.content` is the UI container that holds a float's elements: build content in it with `addElement` / `removeElement` / `insertElementBefore`. `setContent(element)` replaces everything in `content`.
  - Breaking: `layoutFloat` is removed; the overlay lays a float's column out itself. As before, the float keeps each top-level element within the width it lays out at by setting that element's max width.
  - React roots and portals render into UI container elements. `useFloating` portals into the float's `content`.
  - Suspense hides and shows a waiting subtree through the element's `visible`, so a hidden element leaves the layout, as `display: none` does in React DOM. Showing it again restores the `visible` prop it was rendered with.

- [#515](https://github.com/marco-lepore/yage/pull/515) [`43fe757`](https://github.com/marco-lepore/yage/commit/43fe757124c32f2342061ec10325ca8f2c0a254c) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Lay out an anchored `UIRoot` tree and an anchored `UISurface` root panel in a box the size of the viewport.
  - With `positioning: "anchor"` (the default for both), the tree hangs in a column the size of `renderer.virtualSize`. Top-level percentage sizes now resolve against the screen: `<Panel width="100%" height="100%">`, a top-level `<ZStack>` and a `UISurface` with `width: "100%"` cover it, where before they collapsed to their content. A `position: "absolute"` top-level element is placed against the screen.
  - A top-level element's `margin`, `alignSelf` (`"flex-end"`, `"stretch"`) and `flexGrow` also resolve against the screen, and a top-level text with no width wraps at the screen width instead of not wrapping.
  - `anchor` places the tree inside that box through Yoga alignment. A single top-level element, or a surface's root panel, sits where it did before at its natural size. `offset` moves the box, so a `UISurface` root panel's own position is now relative to it.
  - Breaking: a `UIRoot` tree with several top-level elements and an anchor other than the left edge aligns each element to the anchor's side on its own. Before, they shared a left edge inside a box anchored as a whole. With `Anchor.Center`, each element is now centred. Wrap them in one `<Panel>` to keep a shared edge.
  - `positioning: "transform"` is unchanged: the tree shrinks to its content and `anchor` is the pivot on it.

### Patch Changes

- [#569](https://github.com/marco-lepore/yage/pull/569) [`a315b60`](https://github.com/marco-lepore/yage/commit/a315b601c6b8c7782126283242508428b8d0e864) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Report caught, uncaught and recoverable React render errors separately in the owning engine’s Inspector. A React error boundary can now render its fallback without a second, uncaught exception.

- [#482](https://github.com/marco-lepore/yage/pull/482) [`dd25e67`](https://github.com/marco-lepore/yage/commit/dd25e671e45e45efa25dd0d3d1d14724fb5474cf) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Draw text in a font face that loads after the text was first drawn, and load CSS-declared faces before the first frame.
  - Canvas text no longer stays in the fallback face for good when its face finishes loading later. Every canvas text whose `fontFamily` names the loaded face is measured and drawn again at its new size: `TextComponent`, `UIText`, a `UICheckbox` label, and the texts in render-target sources (those targets redraw). Text first measured in the fallback is no longer cut off at the fallback's size.
  - `SplitTextComponent` and `UISplitText` split again when their face loads, which replaces their segments. A truncated `UIText` is cut again from its full string. UI on a dormant entity and floats in a paused scene are updated too, once per font load.
  - New `fonts:loaded` engine event (`{ families: readonly string[] }`, unquoted and lower case), emitted after the redraw, and `fontFamilyNames(fontFamily)` to compare a style's families with it. Code that sizes things from its own measurement (`measureWrappedText`) measures again on it; `measureWrappedText` no longer returns a measurement cached before the face loaded.
  - New `RendererConfig.fonts: { family, weight?, style? }[]`: the renderer loads each face (for example one an `@fontsource` stylesheet declares) and `engine.start()` waits for them for at most 3 seconds. A face that fails to load, that no `@font-face` rule declares, or that is still loading after 3 seconds logs a dev warning and the engine starts anyway. `weight` is a number from 1 to 1000 or a `TextStyle` `fontWeight`, `style` a `TextStyle` `fontStyle`; any other value, or an empty family, throws when the plugin is constructed, naming `fonts[i]` and the field. Ignored where the page has no `document.fonts`.
  - Breaking: `FloatingHandle.setLayout(fn)` and `invalidateLayout()` are removed. Delete the calls. The overlay lays a float out again whenever its content changes, including a text whose font loaded while a tooltip was open.

- Updated dependencies [[`3f8cfec`](https://github.com/marco-lepore/yage/commit/3f8cfeceb883f41fc3a19afc4865d2af16d23229), [`a87e2c9`](https://github.com/marco-lepore/yage/commit/a87e2c9fff481bccb473eb49efdc291d222e6e97), [`e26bb25`](https://github.com/marco-lepore/yage/commit/e26bb252286c83cb6cec5a745420a1458b717bad), [`8d6aaf4`](https://github.com/marco-lepore/yage/commit/8d6aaf48d1729efb4a196aaa65063f9686c128f0), [`50b2571`](https://github.com/marco-lepore/yage/commit/50b257162a4455b7ad3c27385c613b9fa649f7e3), [`dc3a4e8`](https://github.com/marco-lepore/yage/commit/dc3a4e8b5e8575f401272f4a8eaeea8fc3480a08), [`f1fd135`](https://github.com/marco-lepore/yage/commit/f1fd135688ad66a23b7ed49caebc8574c8fc877f), [`a3f9820`](https://github.com/marco-lepore/yage/commit/a3f98209aa06572323ff7f4f6b3e94b418d2dc0a), [`04603a7`](https://github.com/marco-lepore/yage/commit/04603a7a620a14876336c6054471f6dbd2d8a117), [`4e9028d`](https://github.com/marco-lepore/yage/commit/4e9028d589e43a157600b157a7605493fd63972b), [`3ad2ead`](https://github.com/marco-lepore/yage/commit/3ad2eadc2426245c50422328e1ec02472d827dbd), [`462d172`](https://github.com/marco-lepore/yage/commit/462d172b1b52b0ca9d50cd07607dd020be3f3079), [`3bd9fec`](https://github.com/marco-lepore/yage/commit/3bd9fec2ea419bc21a423c3802451e0ca80d2599), [`5317ff3`](https://github.com/marco-lepore/yage/commit/5317ff39cc3046753bc8284cac461cb58b25568d), [`8b3b135`](https://github.com/marco-lepore/yage/commit/8b3b1358e8592d82447927fecf9b842520f90007), [`c3569e2`](https://github.com/marco-lepore/yage/commit/c3569e248607d88c82a6307b6594629e6e3dbf3c), [`8b972f0`](https://github.com/marco-lepore/yage/commit/8b972f07b27d476de6b1c617fd1adc001dfb5e8e), [`77859c8`](https://github.com/marco-lepore/yage/commit/77859c8b19ce7bb86d74e318912fa48da7cfa75e), [`d9f1119`](https://github.com/marco-lepore/yage/commit/d9f1119186459f25786af0e78509f9fb4b21bdc3), [`ba82273`](https://github.com/marco-lepore/yage/commit/ba822735627cf5350a844c7052e7c184bba0ac62), [`6dc14e6`](https://github.com/marco-lepore/yage/commit/6dc14e6aeea0b8d3e8fb17677017b44985971206), [`b804d22`](https://github.com/marco-lepore/yage/commit/b804d226cd8be730c6a2519d92789e929f7dc526), [`3efa6db`](https://github.com/marco-lepore/yage/commit/3efa6db3b9ed7deb90d777f91be89a39df2e0303), [`f3f2d71`](https://github.com/marco-lepore/yage/commit/f3f2d7163c1d8f3f67c402771a8ad297f64a0a83), [`f3f2d71`](https://github.com/marco-lepore/yage/commit/f3f2d7163c1d8f3f67c402771a8ad297f64a0a83), [`da918bb`](https://github.com/marco-lepore/yage/commit/da918bbb3042779088e082875dfb93ba45380a6a), [`73d6c1c`](https://github.com/marco-lepore/yage/commit/73d6c1c0104a8feec4dc4609ba444e8e3dd0863a), [`54dda37`](https://github.com/marco-lepore/yage/commit/54dda3729915eceed989fa031a19a55190aa5afb), [`1a0500d`](https://github.com/marco-lepore/yage/commit/1a0500d0b9e7d48d0e0d1c494e17d733b08c4bc8), [`68e2ce5`](https://github.com/marco-lepore/yage/commit/68e2ce5134d9962b637b735204a5446987be5d1f), [`2b18682`](https://github.com/marco-lepore/yage/commit/2b186820083790ad1c0a7e6c8bb43df54ed8c70e), [`a5cd7a6`](https://github.com/marco-lepore/yage/commit/a5cd7a655dccbbf935234b38f0a2e3516d8c4544), [`5ffc62f`](https://github.com/marco-lepore/yage/commit/5ffc62f0cb8a73c92880a09c2101d52cedfdaf03), [`5ffc62f`](https://github.com/marco-lepore/yage/commit/5ffc62f0cb8a73c92880a09c2101d52cedfdaf03), [`05bdeb6`](https://github.com/marco-lepore/yage/commit/05bdeb644ef30f539a6bb89086bacdb8f22223da), [`c175f08`](https://github.com/marco-lepore/yage/commit/c175f08463d312b4db7f60184eb66ed2c8d004e8), [`590c7d2`](https://github.com/marco-lepore/yage/commit/590c7d2f0a024c27dc3c37e2272c90a59c8e1b0f), [`590c7d2`](https://github.com/marco-lepore/yage/commit/590c7d2f0a024c27dc3c37e2272c90a59c8e1b0f), [`590c7d2`](https://github.com/marco-lepore/yage/commit/590c7d2f0a024c27dc3c37e2272c90a59c8e1b0f), [`45e268e`](https://github.com/marco-lepore/yage/commit/45e268e7bd934980173f18ea1de02a08f01684de), [`733bcda`](https://github.com/marco-lepore/yage/commit/733bcdabafcd32c2fd56cb48de884475df201282), [`5b4ecaf`](https://github.com/marco-lepore/yage/commit/5b4ecaf3c19098e2f9d9e85c1246a3769994de7f), [`ed846ec`](https://github.com/marco-lepore/yage/commit/ed846ec53445ac77bf356b08e87a2184038dc171), [`86f16a8`](https://github.com/marco-lepore/yage/commit/86f16a83127becd0d6fa8d10b869acaa4116cb9f), [`2b20ff6`](https://github.com/marco-lepore/yage/commit/2b20ff64d381f0194835c17ec89275a6825333d3), [`3aae2f1`](https://github.com/marco-lepore/yage/commit/3aae2f10761263a32d2790b86665941335566239), [`8ad84c6`](https://github.com/marco-lepore/yage/commit/8ad84c6b8a52acd3921bff3edd82866b43dc1903), [`c6b3fe2`](https://github.com/marco-lepore/yage/commit/c6b3fe22637c5ecaa659818977f54bc6d29f3d74), [`351cb63`](https://github.com/marco-lepore/yage/commit/351cb63eb280860fc903237c33d9b1d37d4b9751), [`5ffc62f`](https://github.com/marco-lepore/yage/commit/5ffc62f0cb8a73c92880a09c2101d52cedfdaf03), [`207d373`](https://github.com/marco-lepore/yage/commit/207d373f73e3b6aff8a1cbe36b5ae4097a2ff5d1), [`207d373`](https://github.com/marco-lepore/yage/commit/207d373f73e3b6aff8a1cbe36b5ae4097a2ff5d1), [`20fb06e`](https://github.com/marco-lepore/yage/commit/20fb06e5c808da0c1ef42e45526432ed675765f2), [`bea7218`](https://github.com/marco-lepore/yage/commit/bea7218cd64809a68f77d9ac6dddb6e9ae059326), [`500c988`](https://github.com/marco-lepore/yage/commit/500c988f0a51937b5d3301daa79137cc68a4e4da), [`dd25e67`](https://github.com/marco-lepore/yage/commit/dd25e671e45e45efa25dd0d3d1d14724fb5474cf), [`56285cd`](https://github.com/marco-lepore/yage/commit/56285cd0cdd59e95c8bde39128f180a281adf08d), [`400d631`](https://github.com/marco-lepore/yage/commit/400d631250a7139da20b6e8235d83cce01f03355), [`baf2d43`](https://github.com/marco-lepore/yage/commit/baf2d4317e36f284787de78422ecf20b9bdb3d75), [`0d13328`](https://github.com/marco-lepore/yage/commit/0d13328ede51c248a2826c703e1363c9e3c0c98b), [`d20459f`](https://github.com/marco-lepore/yage/commit/d20459f155720c165d1a58fbea95245d3ae34a56), [`1bdcdc6`](https://github.com/marco-lepore/yage/commit/1bdcdc629ca5d6219baa95c4cc75e217f377fa07), [`1d233ff`](https://github.com/marco-lepore/yage/commit/1d233ff1530c9bab8ae32d4ad5423318835397b0), [`285deae`](https://github.com/marco-lepore/yage/commit/285deaef0802d99db4344212becb5159cf953330), [`cd014b8`](https://github.com/marco-lepore/yage/commit/cd014b818f2f97c10825552d6e4feccca77fb640), [`bc74a98`](https://github.com/marco-lepore/yage/commit/bc74a98ea2fc9af59f2828645919c3a0c9b43840), [`fe80a11`](https://github.com/marco-lepore/yage/commit/fe80a11e58ac70d99663c86f63aa75600d69ce02), [`fdda394`](https://github.com/marco-lepore/yage/commit/fdda394efd47114e097a569e28b3952cd0b5305a), [`fdda394`](https://github.com/marco-lepore/yage/commit/fdda394efd47114e097a569e28b3952cd0b5305a), [`474c65c`](https://github.com/marco-lepore/yage/commit/474c65c21b077ae40870869f82cfc953e693d242), [`fe37e81`](https://github.com/marco-lepore/yage/commit/fe37e817348b7dc6b636eee3638f47a094304c73), [`162ce3f`](https://github.com/marco-lepore/yage/commit/162ce3fe615dcb03e64a5dc6a050d32e734249ad), [`6b50108`](https://github.com/marco-lepore/yage/commit/6b50108c3fac00459f14d60c4f4079708fb905e3), [`17d28a0`](https://github.com/marco-lepore/yage/commit/17d28a0917f6fbe25912affc0ca36af78ff6b95a), [`7a5527f`](https://github.com/marco-lepore/yage/commit/7a5527f0422351524ba069d9db67b918b69fa4b6), [`b4b7da5`](https://github.com/marco-lepore/yage/commit/b4b7da5aacb69e700f56efd7383fc6a2ed9caf41), [`43fe757`](https://github.com/marco-lepore/yage/commit/43fe757124c32f2342061ec10325ca8f2c0a254c), [`0bb4f74`](https://github.com/marco-lepore/yage/commit/0bb4f74b1dd5fddb8fee69ddaed2b7bbb1256023), [`66f812e`](https://github.com/marco-lepore/yage/commit/66f812e4ec6b3a25a6ec08b4d6ac027d94d9c98b), [`5b4ecaf`](https://github.com/marco-lepore/yage/commit/5b4ecaf3c19098e2f9d9e85c1246a3769994de7f), [`837fe35`](https://github.com/marco-lepore/yage/commit/837fe3579c5268ab591b380fcea23257ec919f68), [`1f0f90f`](https://github.com/marco-lepore/yage/commit/1f0f90f442a66fd6ebaf7e36e75a3ebc830e104d), [`28532d4`](https://github.com/marco-lepore/yage/commit/28532d4fe5c8d853d465c7e8f373783d4ab83bd6), [`9d3957b`](https://github.com/marco-lepore/yage/commit/9d3957b163d5b468a412436fb3e6216918bde9be)]:
  - @yagejs/core@0.13.0
  - @yagejs/renderer@0.13.0
  - @yagejs/ui@0.13.0

## 0.12.0

### Minor Changes

- [#400](https://github.com/marco-lepore/yage/pull/400) [`7aba1d9`](https://github.com/marco-lepore/yage/commit/7aba1d91bef7d4172a18cb8e88092cbebab3d09b) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Inherit UI input consumption through the display tree.

  Make `UIRoot({ consumeInput: false })` provide a transparent default for its descendants. Omitted JSX props inherit the nearest explicit setting. Controls inside transparent HUDs need `consumeInput={true}` to consume their presses; removing the prop restores inheritance.

### Patch Changes

- [#366](https://github.com/marco-lepore/yage/pull/366) [`eaf4af7`](https://github.com/marco-lepore/yage/commit/eaf4af741acb662d92c5fb3ae6f2f98ecce8917e) Thanks [@marco-lepore](https://github.com/marco-lepore)! - `<Button>` passes `truncateWith` to the label it creates for a string or number child, alongside `truncate`. `truncateWith` is the string the `"ellipsis"` truncate mode appends. It defaults to `"…"`, which several pixel fonts lack, so pass `truncateWith="..."` when the label uses one of them. A button with JSX children does not create a label, so set `truncateWith` on the `<Text>` you pass it.

- [#391](https://github.com/marco-lepore/yage/pull/391) [`2c56bb0`](https://github.com/marco-lepore/yage/commit/2c56bb04b22f7a6be5535cd8bb5756a2720dae6b) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Declare React 19 as the supported peer. The bundled `react-reconciler` requires React 19, so the advertised React 18 range never worked.

- [#391](https://github.com/marco-lepore/yage/pull/391) [`c6e3095`](https://github.com/marco-lepore/yage/commit/c6e3095da135e173bfe09f801e095f1d87570b22) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Optional JSX props accept an explicit `undefined`, so `bg={selected ? highlight : undefined}` type-checks under `exactOptionalPropertyTypes`. The reconciler already resets a prop passed as `undefined` to its default; only the types rejected it. Required props stay required. The `Pixi*` wrappers still read some options only when the element is created (views, text styles, `PixiSlider`'s `showValue`); changing one of those after mount, to `undefined` or to a new value, needs a new `key`.

- [#386](https://github.com/marco-lepore/yage/pull/386) [`6803d9f`](https://github.com/marco-lepore/yage/commit/6803d9f859cff52f4d32d17a422e006567b9582d) Thanks [@marco-lepore](https://github.com/marco-lepore)! - A laid-out element can scale and rotate about a point of its own choosing, and be drawn over its siblings.
  - `transformOrigin`, `scale`, `rotation` and `zIndex` reach every JSX component, and removing one between renders resets it.
  - `UIRoot` stacks its top-level elements about their `transformOrigin`.

- [#376](https://github.com/marco-lepore/yage/pull/376) [`908622a`](https://github.com/marco-lepore/yage/commit/908622adcf1a401251539e9edd081ad7ffc7e642) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Keyboard and gamepad focus reaches JSX. Every component prop type derives from its imperative counterpart, so `focusable`, `focusId`, `focusNeighbors`, `onFocusChange`, `onAdjust` and `focusStyle` arrive on the elements, and `focus` on `<Panel>` makes that panel a focus scope over the tree below it. The `focus` option's keys arrive the same way, `pointerFocus` and `modal` among them.

  Focus draws nothing until a game asks for it: `onFocusChange` is where most React trees show the focused row, from component state. `focusStyle` asks for the package's own outline, drawn just inside the component's box, and sets its colour, thickness, corner radius and inset on one component over whatever `UIPlugin` was given for the whole UI; `focusStyle={null}` drops a UI-wide outline for that component alone. `<Button>` and a `focusable` `<Panel>` both take `focusBg`, the JSX alias for a filled focused row; omitted, a focused component keeps its resting background.

  Pressing a component focuses it and passing the pointer over one does not, so the mouse cannot take the row the keyboard is on; `focus={{ pointerFocus: "hover" }}` restores the console-style lit row and `"none"` keeps the pointer out of focus entirely. While a `<Panel focus>` holds the keys it owns the pointer, so a confirm dialog cannot be clicked through; `focus={{ modal: false }}` turns that off.

  `UIRootOptions` takes `focus`, which makes the whole React tree one scope — the form for a tree whose outermost element is not a single `<Panel>`. `root.focusScope` reads the scope back, or `null` when the root carries no option.

  Re-rendering with a fresh `focus` object refreshes the scope's options in place rather than rebuilding the scope, so focus survives every render. Removing the prop disposes the scope, and input passes to the next shown scope.

- [#366](https://github.com/marco-lepore/yage/pull/366) [`4218171`](https://github.com/marco-lepore/yage/commit/4218171a4561b1f561b5b62610170c0540a364ba) Thanks [@marco-lepore](https://github.com/marco-lepore)! - A React UI tree moves after it is mounted, and `<ProgressBar>` takes a ref.
  - `UIRoot.setOffset(x, y)` shifts a mounted tree without changing its anchor, and `UIRoot.offset` reads the pair back. A non-finite value throws and names the argument. The constructor copies the `offset` option it is given, so the caller's object is never written to.
  - A layout-overflow warning from a React tree names the entity the tree is mounted on, matching the warning from an imperative `UISurface`.
  - `<ProgressBar>` forwards a ref to its `UIProgressBar` node, so `ref.current.value` reads the fraction it drew. `Panel`, `SplitText` and `ScrollView` forward a ref the same way.

- Updated dependencies [[`a1d07ae`](https://github.com/marco-lepore/yage/commit/a1d07ae42d858cf8e94f4bb8414096bdd4a09c16), [`0c90d77`](https://github.com/marco-lepore/yage/commit/0c90d774bdbda47f5a95c92ab7aef11d7a19e7b9), [`1f45e38`](https://github.com/marco-lepore/yage/commit/1f45e38d108b17e37a807c209b5d84159b88867c), [`6888d06`](https://github.com/marco-lepore/yage/commit/6888d06c6fdf2361f41c5521ebdda83dc833b6c4), [`a7fd74e`](https://github.com/marco-lepore/yage/commit/a7fd74e75347a7a1b56ab18fcfb55f2f5cf4da46), [`1520781`](https://github.com/marco-lepore/yage/commit/15207819383c8f9ea7ea299bf46aba07a0ee1a53), [`1520781`](https://github.com/marco-lepore/yage/commit/15207819383c8f9ea7ea299bf46aba07a0ee1a53), [`0f9d0bc`](https://github.com/marco-lepore/yage/commit/0f9d0bce27dd933d562fa6c9c66696b647574e69), [`0f9d0bc`](https://github.com/marco-lepore/yage/commit/0f9d0bce27dd933d562fa6c9c66696b647574e69), [`8e2ea03`](https://github.com/marco-lepore/yage/commit/8e2ea031ab3dd93c2ae09177eb833e8ccd9a2681), [`908622a`](https://github.com/marco-lepore/yage/commit/908622adcf1a401251539e9edd081ad7ffc7e642), [`082897e`](https://github.com/marco-lepore/yage/commit/082897ef31a1e663dea482c77848101cbc0c5af1), [`37a978e`](https://github.com/marco-lepore/yage/commit/37a978e20e1bb67b00b69844c57d25fecf36ffdb), [`ce75bb9`](https://github.com/marco-lepore/yage/commit/ce75bb9f245266f5f382232c25b9e77b66c25b0a), [`ce75bb9`](https://github.com/marco-lepore/yage/commit/ce75bb9f245266f5f382232c25b9e77b66c25b0a), [`3bab027`](https://github.com/marco-lepore/yage/commit/3bab0271c916cd65f7e7dbe17388f7f7cedf20ff), [`ca6271a`](https://github.com/marco-lepore/yage/commit/ca6271a7e3bbe4da16c0d4a9f7c28cd183ebfbd8), [`edd86b4`](https://github.com/marco-lepore/yage/commit/edd86b496d55298ae9deced1a52bedfcbbb14bf5), [`851310c`](https://github.com/marco-lepore/yage/commit/851310c54e04f5cdb52819050ca0a50f36b8e4c3), [`ba12b2f`](https://github.com/marco-lepore/yage/commit/ba12b2f0f851c2472abed23878b9598e57024d5f), [`847ce80`](https://github.com/marco-lepore/yage/commit/847ce80baad0ed2a18569db9f28f185c61ab7c35), [`3bab027`](https://github.com/marco-lepore/yage/commit/3bab0271c916cd65f7e7dbe17388f7f7cedf20ff), [`5efe5f6`](https://github.com/marco-lepore/yage/commit/5efe5f6de138b71048e6f4752ed74647a9fc3e76), [`d6b8138`](https://github.com/marco-lepore/yage/commit/d6b813836696a1b8afd8f6cdf7ae1ddaf83f94e8), [`d6b8138`](https://github.com/marco-lepore/yage/commit/d6b813836696a1b8afd8f6cdf7ae1ddaf83f94e8), [`7ac9d9d`](https://github.com/marco-lepore/yage/commit/7ac9d9d0fd806e5ebd552b92ef9df7eb9b897210), [`26ad39f`](https://github.com/marco-lepore/yage/commit/26ad39f22f2b1b483463005537de7e30974e17da), [`7aba1d9`](https://github.com/marco-lepore/yage/commit/7aba1d91bef7d4172a18cb8e88092cbebab3d09b), [`7aba1d9`](https://github.com/marco-lepore/yage/commit/7aba1d91bef7d4172a18cb8e88092cbebab3d09b), [`7aba1d9`](https://github.com/marco-lepore/yage/commit/7aba1d91bef7d4172a18cb8e88092cbebab3d09b), [`6803d9f`](https://github.com/marco-lepore/yage/commit/6803d9f859cff52f4d32d17a422e006567b9582d), [`908622a`](https://github.com/marco-lepore/yage/commit/908622adcf1a401251539e9edd081ad7ffc7e642), [`52471e3`](https://github.com/marco-lepore/yage/commit/52471e3093691f8f039185785a53d819c0daed2a), [`ad91188`](https://github.com/marco-lepore/yage/commit/ad91188702d2bacb03f507348881506dd7796d58), [`869129b`](https://github.com/marco-lepore/yage/commit/869129b939fd32167a559e7adf275172c7e1baff)]:
  - @yagejs/core@0.12.0
  - @yagejs/renderer@0.12.0
  - @yagejs/ui@0.12.0

## 0.11.0

### Minor Changes

- [#304](https://github.com/marco-lepore/yage/pull/304) [`daa8214`](https://github.com/marco-lepore/yage/commit/daa821458a69d14176f5c5aebc3f4204348ddb0c) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Remove automatic React UI root snapshot support. UI trees are reconstructed
  from explicit application state after loading.

- [#342](https://github.com/marco-lepore/yage/pull/342) [`72c2d67`](https://github.com/marco-lepore/yage/commit/72c2d6752afd33de8e616626d436b4b85d4512bf) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Raise the PixiJS peer floor from `^8.5.0` to `^8.8.0`.

  **Breaking:** a game on PixiJS 8.5 to 8.7 must upgrade to 8.8 or newer.

  `textureSpace`, the Graphics fill property that selects how a texture or a
  gradient maps onto a shape, does not exist before PixiJS 8.8.0. Older versions
  ignore it, so the `space` option on `linearGradient` and `radialGradient` has
  no effect there and the gradient renders in whichever mapping that version
  applies. The old floor admitted versions the engine has never supported.

- [#316](https://github.com/marco-lepore/yage/pull/316) [`8551fc3`](https://github.com/marco-lepore/yage/commit/8551fc31311c44aed8e81f85782dbfb1dc5e2f58) Thanks [@marco-lepore](https://github.com/marco-lepore)! - React UI trees preserve keyed child order without duplicate root or container entries.

  `ScrollView` now forwards its ref to the `UIScrollView` instance. `useSplitText` also reconnects its split listener when React replaces the underlying node.

### Patch Changes

- [#329](https://github.com/marco-lepore/yage/pull/329) [`8d7b5e3`](https://github.com/marco-lepore/yage/commit/8d7b5e3fe395898c7f4cbde0b352acc2713e6559) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Add caller-owned vector buffers and coordinate reads without Vec2 construction.
  - Reuse Transform coordinate buffers when positioning React UI roots from entities.

- Updated dependencies [[`d2adfed`](https://github.com/marco-lepore/yage/commit/d2adfedb0e5d15269fe941a3a24f23ddb0126aa4), [`d951322`](https://github.com/marco-lepore/yage/commit/d951322da3dff3adfc532732f1578cc6f1149fa7), [`dc42ba4`](https://github.com/marco-lepore/yage/commit/dc42ba40cd3bbd04c8ff27bf4e8721f274dde034), [`dc42ba4`](https://github.com/marco-lepore/yage/commit/dc42ba40cd3bbd04c8ff27bf4e8721f274dde034), [`56570ae`](https://github.com/marco-lepore/yage/commit/56570ae539b98d2eefa000898c71eabea28df571), [`daa8214`](https://github.com/marco-lepore/yage/commit/daa821458a69d14176f5c5aebc3f4204348ddb0c), [`daa8214`](https://github.com/marco-lepore/yage/commit/daa821458a69d14176f5c5aebc3f4204348ddb0c), [`daa8214`](https://github.com/marco-lepore/yage/commit/daa821458a69d14176f5c5aebc3f4204348ddb0c), [`c105024`](https://github.com/marco-lepore/yage/commit/c105024b5402c11dc36da52b08f6ab39354da8a5), [`c8ad215`](https://github.com/marco-lepore/yage/commit/c8ad215530681caeb63484cc07b118cd977a5ba5), [`08b0d06`](https://github.com/marco-lepore/yage/commit/08b0d06b63a44a51bd6f8e8308574fd41c96af59), [`08b0d06`](https://github.com/marco-lepore/yage/commit/08b0d06b63a44a51bd6f8e8308574fd41c96af59), [`33d00e3`](https://github.com/marco-lepore/yage/commit/33d00e37801a300710cc10de0352b1aa1b1ba2f1), [`1b12043`](https://github.com/marco-lepore/yage/commit/1b120433e9570b21f5748c8cfaaf98bc781c4a62), [`7275620`](https://github.com/marco-lepore/yage/commit/7275620756183b22de3df1009e1e07615db9b40e), [`4bab66f`](https://github.com/marco-lepore/yage/commit/4bab66f0e34a387155bbc7168b048dcac167525f), [`cfde97d`](https://github.com/marco-lepore/yage/commit/cfde97de2c94416cb5bbab26a12f9c290e6b66cf), [`47bf729`](https://github.com/marco-lepore/yage/commit/47bf7297056a506d5d21cbedaa3568a363d22051), [`9b9fe07`](https://github.com/marco-lepore/yage/commit/9b9fe07d7f32219c0e9aa37265b526cdc5924ce8), [`9e194ec`](https://github.com/marco-lepore/yage/commit/9e194ec386a74c0f1ad5699c3c0db183aa86f1b1), [`9e194ec`](https://github.com/marco-lepore/yage/commit/9e194ec386a74c0f1ad5699c3c0db183aa86f1b1), [`05492cb`](https://github.com/marco-lepore/yage/commit/05492cb8e27f89fe82fedd6e307afa2f90d1f68f), [`05492cb`](https://github.com/marco-lepore/yage/commit/05492cb8e27f89fe82fedd6e307afa2f90d1f68f), [`56570ae`](https://github.com/marco-lepore/yage/commit/56570ae539b98d2eefa000898c71eabea28df571), [`aed53f7`](https://github.com/marco-lepore/yage/commit/aed53f7f5679f824846dee3c55c0342f7f07cf98), [`72c2d67`](https://github.com/marco-lepore/yage/commit/72c2d6752afd33de8e616626d436b4b85d4512bf), [`ba57361`](https://github.com/marco-lepore/yage/commit/ba5736175e8b3e06157e680b4b66d10eb8d06823), [`aa5b78e`](https://github.com/marco-lepore/yage/commit/aa5b78e18b56d17bdca4ffb8299c8ea83979e05a), [`439d0e2`](https://github.com/marco-lepore/yage/commit/439d0e205228bee15d8d79607abdba5731b0873b), [`1b12043`](https://github.com/marco-lepore/yage/commit/1b120433e9570b21f5748c8cfaaf98bc781c4a62), [`56570ae`](https://github.com/marco-lepore/yage/commit/56570ae539b98d2eefa000898c71eabea28df571), [`56570ae`](https://github.com/marco-lepore/yage/commit/56570ae539b98d2eefa000898c71eabea28df571), [`aaf1279`](https://github.com/marco-lepore/yage/commit/aaf1279455bc655681cf15c8edc64b1407b2a823), [`8064fa6`](https://github.com/marco-lepore/yage/commit/8064fa64099feeb1d164360b668e0721a14b7bbe), [`8064fa6`](https://github.com/marco-lepore/yage/commit/8064fa64099feeb1d164360b668e0721a14b7bbe), [`8f11936`](https://github.com/marco-lepore/yage/commit/8f119362281bf31ab59b8b907816886922aaf18f), [`b087462`](https://github.com/marco-lepore/yage/commit/b087462ab2ae27bebb7ce274402c9e278f6d472a), [`8bb9e0b`](https://github.com/marco-lepore/yage/commit/8bb9e0b905017ac724f70fc8fe55014605563e88), [`8551fc3`](https://github.com/marco-lepore/yage/commit/8551fc31311c44aed8e81f85782dbfb1dc5e2f58), [`d951322`](https://github.com/marco-lepore/yage/commit/d951322da3dff3adfc532732f1578cc6f1149fa7), [`c105024`](https://github.com/marco-lepore/yage/commit/c105024b5402c11dc36da52b08f6ab39354da8a5), [`8d7b5e3`](https://github.com/marco-lepore/yage/commit/8d7b5e3fe395898c7f4cbde0b352acc2713e6559), [`8d7b5e3`](https://github.com/marco-lepore/yage/commit/8d7b5e3fe395898c7f4cbde0b352acc2713e6559), [`8d7b5e3`](https://github.com/marco-lepore/yage/commit/8d7b5e3fe395898c7f4cbde0b352acc2713e6559), [`b64cd45`](https://github.com/marco-lepore/yage/commit/b64cd453a65a83899b9e8d5fecf4ad43bf1eb3d4), [`ff52a8a`](https://github.com/marco-lepore/yage/commit/ff52a8a4816b18f7de5309ab08606183db67e071)]:
  - @yagejs/renderer@0.11.0
  - @yagejs/core@0.11.0
  - @yagejs/ui@0.11.0

## 0.10.4

### Patch Changes

- Updated dependencies [[`7a0d56e`](https://github.com/marco-lepore/yage/commit/7a0d56e3540e246673353b7b6facfeebedb2a51f), [`753050b`](https://github.com/marco-lepore/yage/commit/753050b08270af8a73f694e27ca886613c1b57fa)]:
  - @yagejs/core@0.10.4
  - @yagejs/renderer@0.10.4
  - @yagejs/ui@0.10.4

## 0.10.3

### Patch Changes

- Updated dependencies [[`3cb9d19`](https://github.com/marco-lepore/yage/commit/3cb9d190e4720816c7ba83a1e6fafd4b05d2684e), [`6dc493e`](https://github.com/marco-lepore/yage/commit/6dc493e32c8a20e928621490c1308f99324e7208), [`d337ce3`](https://github.com/marco-lepore/yage/commit/d337ce3a0a8eddce46117d7ff17eabbb6f2d03b3), [`f106e5d`](https://github.com/marco-lepore/yage/commit/f106e5d3bcc0f8a6a8aa449fee9a0f9c187b4d35), [`6eaad69`](https://github.com/marco-lepore/yage/commit/6eaad6992b0923ec194e3d5e5c3f1eb812afbee8), [`83c9993`](https://github.com/marco-lepore/yage/commit/83c999385c645f158dc3ef7a8cdd995fd9f2b37c), [`31d6435`](https://github.com/marco-lepore/yage/commit/31d6435fd4260363988603fdc2e292478247e314)]:
  - @yagejs/core@0.10.3
  - @yagejs/renderer@0.10.3
  - @yagejs/ui@0.10.3

## 0.10.2

### Patch Changes

- Updated dependencies [[`97ace87`](https://github.com/marco-lepore/yage/commit/97ace87237bc63accd0b0ffb840e03c51a2bb5b6), [`ef27ea3`](https://github.com/marco-lepore/yage/commit/ef27ea3d1ff31faea4fa77fd6538bd8cadabe606), [`e30b114`](https://github.com/marco-lepore/yage/commit/e30b114d416a211144463540fc6577e6abc6c1e9), [`e30b114`](https://github.com/marco-lepore/yage/commit/e30b114d416a211144463540fc6577e6abc6c1e9), [`7f0b764`](https://github.com/marco-lepore/yage/commit/7f0b76494d72bd94866436ee46a5669c08d60372), [`b29d234`](https://github.com/marco-lepore/yage/commit/b29d2342218cc899a3d286f964bb7876f81ae49d), [`7002ce8`](https://github.com/marco-lepore/yage/commit/7002ce8d35e7a10c384496fcef166884fed5e0b4)]:
  - @yagejs/renderer@0.10.2
  - @yagejs/core@0.10.2
  - @yagejs/ui@0.10.2

## 0.10.1

### Patch Changes

- Updated dependencies [[`d3a730b`](https://github.com/marco-lepore/yage/commit/d3a730b1dfae45338a53ddcc1267ae3e4102a34a), [`ccc0d71`](https://github.com/marco-lepore/yage/commit/ccc0d71c7f1ae4197b56a5469f61ae4145045391), [`50cc882`](https://github.com/marco-lepore/yage/commit/50cc8825c4365165a5ebfafbb6353c26660daa23)]:
  - @yagejs/core@0.10.1
  - @yagejs/renderer@0.10.1
  - @yagejs/ui@0.10.1

## 0.10.0

### Minor Changes

- [#214](https://github.com/marco-lepore/yage/pull/214) [`042755b`](https://github.com/marco-lepore/yage/commit/042755b5649a90e99c8840747349255fbb3f95be) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Entities can now be turned off and reused instead of destroyed and respawned: `entity.setActive(false)` puts an entity and its whole subtree to sleep, and components get `onEnable` / `onDisable` to release and reacquire live resources.
  - `UIRoot` hides its React tree while the entity is dormant. Hiding the container also takes the tree out of pointer hit-testing, so a dormant UI no longer claims presses.

### Patch Changes

- [#204](https://github.com/marco-lepore/yage/pull/204) [`8400b55`](https://github.com/marco-lepore/yage/commit/8400b5519cb3401a0ad91ab1be511e3d885cc203) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Correct JSDoc code examples so editor tooltips and the generated API reference match the shipped API. `@yagejs/renderer`: camera `shake`/`zoomTo` example durations are in seconds, and `defaultTextStyle` no longer lists `resolution` (it is a `TextComponent` constructor option, not a style property). `@yagejs/ui-react`: the `SplitText` reveal examples use `Tween.custom` setters instead of `Tween.to`, which only accepts a plain `Record<string, number>`.

- Updated dependencies [[`34d45fd`](https://github.com/marco-lepore/yage/commit/34d45fd690d747b7d8dd36a5972ef20d21d574da), [`f48983d`](https://github.com/marco-lepore/yage/commit/f48983dbb4e43c25b455ac3f96e7d8684266bbc3), [`f48983d`](https://github.com/marco-lepore/yage/commit/f48983dbb4e43c25b455ac3f96e7d8684266bbc3), [`f48983d`](https://github.com/marco-lepore/yage/commit/f48983dbb4e43c25b455ac3f96e7d8684266bbc3), [`042755b`](https://github.com/marco-lepore/yage/commit/042755b5649a90e99c8840747349255fbb3f95be), [`042755b`](https://github.com/marco-lepore/yage/commit/042755b5649a90e99c8840747349255fbb3f95be), [`042755b`](https://github.com/marco-lepore/yage/commit/042755b5649a90e99c8840747349255fbb3f95be), [`f1048ab`](https://github.com/marco-lepore/yage/commit/f1048ab756feee84e593609521c3a58fcfc1c1a7), [`4a5b3b6`](https://github.com/marco-lepore/yage/commit/4a5b3b639ddcbb285b6a4733b89d27bcee14c50c), [`d459026`](https://github.com/marco-lepore/yage/commit/d4590265b9aa5297fb99d20b92bb5a2f19cac0c5), [`8400b55`](https://github.com/marco-lepore/yage/commit/8400b5519cb3401a0ad91ab1be511e3d885cc203), [`81eafe0`](https://github.com/marco-lepore/yage/commit/81eafe04c3b362832e2dc873bea996f36f4601fd)]:
  - @yagejs/core@0.10.0
  - @yagejs/renderer@0.10.0
  - @yagejs/ui@0.10.0

## 0.9.0

### Minor Changes

- [#172](https://github.com/marco-lepore/yage/pull/172) [`8d061c5`](https://github.com/marco-lepore/yage/commit/8d061c54eb0bbf3aed75b2b943fef1affdce7667) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Fixes three long-standing reconciler bugs and derives JSX prop types from `@yagejs/ui` instead of hand-copying them.
  - Unmounting a React-managed UI element (a `{open && <Panel/>}` toggle, a list item diffed away, or the whole `<UIRoot>` tree torn down) now destroys it, freeing its Yoga node and Pixi resources. Previously only the imperative `@yagejs/ui` API did this — every React unmount leaked.
  - `commitUpdate` now diffs old vs. new props and forwards removed keys as explicit `undefined`, so `bg={selected ? hl : undefined}` and conditional prop spreads (`{...(open ? { onClick } : {})}`) reset the prop instead of leaving the old value.
  - `useQuery` releases its `QueryCache` registration on unmount (see the `@yagejs/core` changeset in this release) instead of leaking one live query per mount.
  - JSX prop interfaces (`PanelProps`, `ButtonProps`, `TextProps`, `CheckboxProps`, `ScrollViewReactProps`, the `Pixi*ReactProps` types, and the rest) now extend their `@yagejs/ui` imperative counterparts instead of hand-copied fields, fixing drift where `consumeInput` compiled on the imperative API but not in JSX (`Checkbox`, `ScrollView`, the Pixi\* wrappers). The dead `PanelProps.anchor` field is removed.
  - `bg` is now a documented JSX-only shorthand for `background` on `Panel`, `Button`, and `ScrollView`, expanded through a shared alias table. Passing both `bg` and `background` on the same element resolves to `background` and dev-warns once per element type. `PixiProgressBar`/`PixiSlider`/`PixiInput`'s own `bg` (a required `@pixi/ui` view-slot prop) is untouched.
  - A bare text/number JSX child (`<Panel>Score: {score}</Panel>`) now dev-warns once, since this reconciler has no host text node and previously dropped the content silently.

### Patch Changes

- [#194](https://github.com/marco-lepore/yage/pull/194) [`8156b6d`](https://github.com/marco-lepore/yage/commit/8156b6dcc8429b738c3efeb949fafd1cce245330) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Rename the UI element/Component split so the `UI*` prefix uniformly means "renderable UIElement".
  - Internal adaptation to the `@yagejs/ui` renames (`UIPanel`, `UIScrollView`, `UIPanelProps`, `UIScrollViewProps`); the public JSX API is unchanged.

- Updated dependencies [[`a5c8be9`](https://github.com/marco-lepore/yage/commit/a5c8be9527ce31a5a8f0ce6b6d94a830d2322c83), [`a5c8be9`](https://github.com/marco-lepore/yage/commit/a5c8be9527ce31a5a8f0ce6b6d94a830d2322c83), [`c62453b`](https://github.com/marco-lepore/yage/commit/c62453b48a5f5dbebdb26c6bab495cc7d5b64195), [`0574e44`](https://github.com/marco-lepore/yage/commit/0574e44d68df2568c57d0275aff139bddebb06da), [`408fea0`](https://github.com/marco-lepore/yage/commit/408fea01e49c45b72fe54d37d389d54873b8594f), [`7832026`](https://github.com/marco-lepore/yage/commit/7832026be2366c774a6119ee830940be31733083), [`3f7a367`](https://github.com/marco-lepore/yage/commit/3f7a367edc5af8d0d78e6e95bcc709bd8b77d783), [`a5d7d53`](https://github.com/marco-lepore/yage/commit/a5d7d5370fb8db567f4ceb39934574ab5c37a174), [`22c05c8`](https://github.com/marco-lepore/yage/commit/22c05c8a561d6361ca3489eaa2d0a0ea5caf2492), [`22f8534`](https://github.com/marco-lepore/yage/commit/22f8534e8dbc9ef054c23a570ab851f8710db68f), [`da97f10`](https://github.com/marco-lepore/yage/commit/da97f10ba7cb7627f48efccf3bfe1836bfac3dbc), [`f6c2fa8`](https://github.com/marco-lepore/yage/commit/f6c2fa8e508620fb5356b8e4481a199115a73a45), [`f6c2fa8`](https://github.com/marco-lepore/yage/commit/f6c2fa8e508620fb5356b8e4481a199115a73a45), [`10d3ac5`](https://github.com/marco-lepore/yage/commit/10d3ac5ec3f3dca593f35728b175df3bfd073bb6), [`8a933db`](https://github.com/marco-lepore/yage/commit/8a933db95eedb908ad98e95631d5022fe1e0ef28), [`9b637bc`](https://github.com/marco-lepore/yage/commit/9b637bcd832476a6c47eb4dacb8cf33e9c5139b0), [`3fbbe3d`](https://github.com/marco-lepore/yage/commit/3fbbe3d3c936f636d5069e296a4ca228b7511c86), [`9b02d02`](https://github.com/marco-lepore/yage/commit/9b02d024fe54ea30efef01a109387b839266b791), [`8156b6d`](https://github.com/marco-lepore/yage/commit/8156b6dcc8429b738c3efeb949fafd1cce245330), [`8156b6d`](https://github.com/marco-lepore/yage/commit/8156b6dcc8429b738c3efeb949fafd1cce245330), [`8d061c5`](https://github.com/marco-lepore/yage/commit/8d061c54eb0bbf3aed75b2b943fef1affdce7667), [`8d061c5`](https://github.com/marco-lepore/yage/commit/8d061c54eb0bbf3aed75b2b943fef1affdce7667), [`0735a9a`](https://github.com/marco-lepore/yage/commit/0735a9a3a1fa6e3f7b8549887b9b87d43674df98), [`82db867`](https://github.com/marco-lepore/yage/commit/82db867c0176208d5968ae3aa68296db3d724955), [`82db867`](https://github.com/marco-lepore/yage/commit/82db867c0176208d5968ae3aa68296db3d724955)]:
  - @yagejs/renderer@0.9.0
  - @yagejs/ui@0.9.0
  - @yagejs/core@0.9.0

## 0.8.0

### Minor Changes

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

- [#94](https://github.com/marco-lepore/yage/pull/94) [`d9e6d00`](https://github.com/marco-lepore/yage/commit/d9e6d00440fb46483199e212476526feb904f237) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Add a `flex` shorthand and a dev-mode overflow warning, and let `UIButton` truncate its label.
  - **Keep Yoga's `flexShrink: 0` default; add a `flex` shorthand instead.** UI nodes keep their natural main-axis size and overflow a too-small row/column rather than being crushed. (A global web-style `flexShrink: 1` was tried and reverted: Yoga has no `min-width: auto` content floor, so it crushed fixed-size siblings and collapsed `ScrollView` content, which must exceed its viewport to scroll.) Shrinking/wrapping is opt-in — set `flexShrink: 1`, or use the new **`flex: <number>`** prop (shorthand for `flexGrow: <n>` + `flexShrink: 1` + `flexBasis: 0`, the CSS `flex` rule) for a child that should fill the remaining space and wrap cleanly. Prefer `flex: 1` over `flexGrow: 1` for that case, since `flexGrow: 1` alone keeps `flexBasis: auto` (content width) and overflows.
  - **Dev-mode overflow warning.** When an in-flow child's computed box still spills past its container's content box (any edge), a one-time `console.warn` points at the offending node. Compiled out of production builds (`NODE_ENV=production`) and silenced for intentional overflow — `overflow: "hidden"` containers, `position: "absolute"` children, and `ScrollView` content. The warning clears once a node fits again, so a later re-overflow re-warns. New internal helpers `warnChildOverflow` / `exemptFromOverflowWarning` back this.
  - **`UIButton` gains `truncate?: "clip" | "ellipsis"`**, forwarded to the auto-created label `UIText` (through construction, `setText()` promotion, and `update()`). A fixed-size button can keep a long/i18n label on one line and ellipsize it instead of spilling out of the frame.
  - **`ScrollView` keeps its natural sizing.** With `flexShrink: 0` restored, a fixed toolbar/footer beside a `flexGrow` scroll viewport keeps its size by default (no special-casing needed), and the viewport sizes to its content in an auto-height/`maxHeight` parent instead of collapsing. Use `flex: 1` (basis 0) when you want it to fill a definite-height parent; an explicit `flexBasis` is honored.

### Patch Changes

- [#113](https://github.com/marco-lepore/yage/pull/113) [`81a001e`](https://github.com/marco-lepore/yage/commit/81a001e986ad11a70fe7f3b7318b34132be2dfaa) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Bring the floating/tooltip system to the non-React `@yagejs/ui` layer with a new headless `attachTooltip`.

  The `FloatingOverlay`, its `FloatingOverlayKey`, the pure `computePosition` positioning engine, `FloatConfig` / `FloatingHandle`, and the `layoutFloat` helper now live in `@yagejs/ui` (previously React-only). The overlay is framework-agnostic: `FloatingHandle` carries a `setLayout(fn)` callback so the overlay no longer reaches into the React reconciler to measure its content.
  - **`@yagejs/ui` — `attachTooltip(anchor, scene, { content, placement, offset, maxWidth })`**. Imperative, headless tooltip that parents a content node into the scene overlay and anchors it to a root `UIPanel` or any `UIElement` (`UIButton`, `UIImage`, a nested `PanelNode`, …). It builds the floating parts and returns a `{ setActive, dispose }` controller — it wires **no input of its own**, so it never clobbers the anchor's handlers. You drive activation: set `onHover` on a panel via `panel.setPointerHandlers({ onHover: tip.setActive })` or on an element via `element.update({ onHover: tip.setActive })` (setting it replaces that single slot, so compose explicitly if the anchor already has one), or trigger from focus / long-press / programmatically. `anchor` is read only for positioning, and `setActive` stays a safe no-op after `dispose()`. Works in a pure imperative scene with **no `<UIRoot>` / React** — diegetic UI like `ScreenFollow` namecards can now have tooltips.
  - **`@yagejs/ui` — `UIPanel.setPointerHandlers(props)`** + `attachTooltip` accepting a `UIPanel` directly. A root `UIPanel` is a `Component` wrapping the renderable `PanelNode`; `attachTooltip` now unwraps it, and `setPointerHandlers` forwards pointer/hover props (`onHover`, `onPointerOver`, `onPointerOut`) to the node — so anchoring a tooltip to a whole panel no longer needs the `@internal` `._node`. (`update()` can't double as the panel's prop setter — on a `Component` it's the per-frame lifecycle hook.) The deeper `UIPanel`/`PanelNode` rename is tracked in [#124](https://github.com/marco-lepore/yage/issues/124).
  - **`@yagejs/ui` — `FloatingOverlaySystem`** (`Phase.LateUpdate`, priority `201`, registered by `UIPlugin`). Walks `SceneManager.activeScenes` and re-anchors each scene's overlay every frame after `UILayoutSystem`, with or without a `UIRoot`.
  - **`@yagejs/ui` — `UIPlugin`** now provisions the scene-scoped `FloatingOverlay` (via scene hooks) so floating UI exists independently of React. `computePosition`, `parsePlacement`, `Placement` / `Side` / `Align` / `Rect` / `Dimensions`, `FloatConfig`, `FloatingHandle`, `FloatingOverlay`, `FloatingOverlayKey`, and `layoutFloat` are exported as escape hatches for custom popovers / menus.

  `@yagejs/ui-react` re-exports the moved symbols from `@yagejs/ui` for back-compat (`FloatingOverlayCtx` stays React-only), `useFloating` supplies the reconciler-specific `setLayout`, and `UIReactPlugin` no longer double-registers the overlay (now owned by `UIPlugin`). The React `<Tooltip>` / `useFloating` API is unchanged.

- Updated dependencies [[`62da81f`](https://github.com/marco-lepore/yage/commit/62da81f67076fccaff3a8af6c805dd919c6a687f), [`62da81f`](https://github.com/marco-lepore/yage/commit/62da81f67076fccaff3a8af6c805dd919c6a687f), [`cc29414`](https://github.com/marco-lepore/yage/commit/cc29414877a074688a411d93f7ecf6781ca82ea2), [`2982d21`](https://github.com/marco-lepore/yage/commit/2982d21facc865261e258ee02dc6b8000f226e9f), [`8e2ab0b`](https://github.com/marco-lepore/yage/commit/8e2ab0b301748c2ac5f3d90224d3a2cc92393865), [`face78b`](https://github.com/marco-lepore/yage/commit/face78ba63f9ef6eb52d8a677fc1d8b1457212e6), [`81a001e`](https://github.com/marco-lepore/yage/commit/81a001e986ad11a70fe7f3b7318b34132be2dfaa), [`555a868`](https://github.com/marco-lepore/yage/commit/555a86888ec3aedca42587fab7eb3ec5f0c6eeb8), [`664748f`](https://github.com/marco-lepore/yage/commit/664748fdf3c6a9527981746d0c5bd2528db4402d), [`664748f`](https://github.com/marco-lepore/yage/commit/664748fdf3c6a9527981746d0c5bd2528db4402d), [`4627c80`](https://github.com/marco-lepore/yage/commit/4627c80e409226ff58c2214c2e1bb76e9e1d769f), [`cafa74c`](https://github.com/marco-lepore/yage/commit/cafa74cbe90ec1143c60dcfd782a0a76c8d859dd), [`3991288`](https://github.com/marco-lepore/yage/commit/39912883cf191cd065ef0b5779f1b65b53bcbea8), [`23e357f`](https://github.com/marco-lepore/yage/commit/23e357f605957cc24e58ec2e504a82d4ebdcc9a0), [`d9e6d00`](https://github.com/marco-lepore/yage/commit/d9e6d00440fb46483199e212476526feb904f237), [`68e7243`](https://github.com/marco-lepore/yage/commit/68e72436209f7e03f0e8ad0bde94f3d23562bcbe)]:
  - @yagejs/core@0.8.0
  - @yagejs/renderer@0.8.0
  - @yagejs/ui@0.8.0

## 0.7.0

### Minor Changes

- [#77](https://github.com/marco-lepore/yage/pull/77) [`8d80f18`](https://github.com/marco-lepore/yage/commit/8d80f1856ac897e8dcaa28543d57ff16750e97f3) Thanks [@marco-lepore](https://github.com/marco-lepore)! - BitmapText path for pixel-art text + per-text `resolution`.
  - `TextComponent` and `UIText` accept a new `bitmap?: boolean | { font?: string; size?: number }` option. `true` bakes a dynamic bitmap font from the text's own `style`; the object form renders with an installed/loaded font by name (`size` overrides the glyph size). Canvas-rasterised Pixi `Text` is bilinear-sampled and goes blurry at non-integer scale on non-Retina displays — `BitmapText` draws crisp pre-baked glyph quads instead. Yoga measurement (the PR [#67](https://github.com/marco-lepore/yage/issues/67) word-wrap / `truncate` semantics) is unchanged on the bitmap path.
  - New `bitmapFont(path)` asset factory (wired into the renderer asset pipeline as the `"bitmap-font"` loader) for BMFont `.fnt`/`.xml` + atlas descriptors, plus an async `installBitmapFont(source, opts)` helper that loads a `.ttf` and bakes a glyph atlas via Pixi v8's `BitmapFont.install`, returning the registered font name.
  - New `resolution?: number` constructor option on `TextComponent` / `UIText` (and the React `<Text>` wrapper). Pixi v8 `resolution` is a `Text` constructor option, NOT a `TextStyle` property — this is the only way to get crisp canvas text without a prototype patch. Ignored when `bitmap` is set (bitmap resolution is fixed at font-bake time).
  - `TextComponent` serialization round-trips `bitmap` and `resolution`. `@yagejs/ui-react`'s `TextProps` gains the same two props.
  - `bitmap` / `resolution` are construction-only — Pixi v8 can't morph `Text`↔`BitmapText` or change `resolution` in place. `UIText.update()` (the React reconciler path) emits a dev-mode warning when either changes instead of silently dropping it; remount the element (e.g. change its React `key`) to switch.

- [#78](https://github.com/marco-lepore/yage/pull/78) [`b1148ae`](https://github.com/marco-lepore/yage/commit/b1148aec0775ac46a652c1c4e714dfea22525400) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Declarative scrollable lists via `<ScrollView>` / `ScrollViewNode`; removed `PixiScrollBox`.
  - New `ScrollViewNode` (`@yagejs/ui`) — a true `UIContainerElement` clipped, scrollable viewport. Children are first-class Yoga nodes laid out by the existing pass (the scrollable content is a composed `PanelNode`), so it works identically three ways: the React reconciler (`<ScrollView>` in `@yagejs/ui-react`), the `PanelNode` / `UIPanel` `.scrollView(opts)` builder, and direct `addElement`. Wheel + drag are wired through pixi federated events on the node itself (no DI / `useEngine` coupling). Public `scrollBy()` / `scrollTo()` / `scrollOffset` / `maxScroll` for programmatic control. Imperative options (`ScrollViewProps` / `ScrollViewNode` / `.scrollView()`): `direction`, `gap`, `padding`, `scrollbar`, `background`, `onScroll` plus `LayoutProps` (`width` / `height` / `flexGrow` size the viewport). In `@yagejs/ui-react`, `<ScrollView>` takes the same props but uses the shorthand `bg` (not `background`) for the background, matching `<Panel>`.
  - Scroll position is preserved across re-renders for free: the reconciler keeps the node instance stable and only diffs children, so the offset (an instance field) survives store-driven updates and is re-clamped when the list shrinks.
  - **Removed** `PixiScrollBox`, `<PixiScrollBox>`, and `PixiScrollBoxProps`. The `@pixi/ui` ScrollBox wrapper was append-only and a Yoga leaf — it silently dropped JSX children. `<ScrollView>` replaces it as the single scroll primitive. `PixiSelect` is unaffected (it wraps `@pixi/ui` `Select` directly).
  - Fixed: a `<ScrollView>` nested in a flex parent (e.g. `flexGrow={1}` inside a fixed-height `<Panel>` — the primary documented usage) grew to its content height and never scrolled. The viewport now sets `minWidth/minHeight: 0` and `flexShrink: 1` (the Yoga equivalent of the CSS `min-height:0` scroll-container fix — Yoga's default `flexShrink` is `0`, unlike the web's `1`), so a flex parent can size it below its overflowing content. Explicit props still win.
  - The viewport has an explicit `hitArea` synced to its box, so wheel + drag work anywhere over the `ScrollView` — gaps between cards, the scrollbar gutter, empty space below the last card — not only directly over a rendered child. (A bare `eventMode:"static"` Container is hit-tested only where a descendant paints; previously input was dead in uncovered regions unless a full-bleed `background` happened to cover them.)
  - The scrollbar is configurable: `scrollbar` accepts `true` / `false` or a `ScrollbarOptions` object (`thickness`, `color`, `alpha`, `radius`, `minThumbLength`, `margin`). When shown, a gutter equal to the thumb footprint is auto-reserved on the scroll-cross edge so content never renders under the thumb; `node.scrollbarGutter` exposes that width.
  - The reconciler now emits a one-shot dev-mode `console.warn` (via `@yagejs/core` `devWarn`) when JSX children are appended to a layout-leaf element that has no `addElement()`, turning the previously silent "why is my box empty?" failure into an actionable message.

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

- [#65](https://github.com/marco-lepore/yage/pull/65) [`29bf5d5`](https://github.com/marco-lepore/yage/commit/29bf5d573c60f4eeeeb9af102d7a6c0d2f8e6ed8) Thanks [@marco-lepore](https://github.com/marco-lepore)! - UI primitives: Button auto-size + ReactNode children, absolute positioning, `<ZStack>` overlay primitive.
  - `LayoutProps` gains `position` (`"relative" | "absolute"`, default `"relative"`), `left`, `top`, `right`, `bottom`. Wired to Yoga's `setPositionType` + `setPosition`, so every element can be absolutely positioned against the nearest relative ancestor.
  - `UIButton` is now a flex container (implements `UIContainerElement`): `addElement` / `removeElement` / `insertElementBefore` work on it directly. The legacy `panel.button("Label", ...)` API still creates a centered auto-text child; the new container surface enables icon + label compositions.
  - `@yagejs/ui-react` `ButtonProps.width` / `.height` are now optional and accept the full `LayoutValue` union (pixels, `%`, `vw` / `vh`, `"auto"`). Omit to shrink-to-fit the button's content. `children` accepts `ReactNode` — strings / numbers auto-wrap in a centered `<Text style={textStyle}>`, elements render as flex children. `ButtonProps.truncate` forwards into the auto-wrapped `<Text>` so fixed-width buttons can ellipsize long labels.
  - New `<ZStack>` JSX primitive: a `<Panel>` that defaults to filling its parent with `position: "relative"`, intended as the containing block for Z-axis overlay children (modal backdrops, HUD layers, badge markers). Named after SwiftUI's `ZStack` to distinguish from flex column / row stacking (`<Panel direction="column" | "row">`).

- [#80](https://github.com/marco-lepore/yage/pull/80) [`c8f6038`](https://github.com/marco-lepore/yage/commit/c8f603805c1eb03629113489f30be2529eb0472b) Thanks [@marco-lepore](https://github.com/marco-lepore)! - UI hover events + `<Tooltip>`, and percentage edge offsets for absolute positioning.
  - New shared `PointerEventProps` (exported): `onPointerOver?()`, `onPointerOut?()`, and a convenience `onHover?(hovering: boolean)` (`true` on enter / `false` on leave). Wired into `UIButton`, `PanelNode` / `UIPanel`, `UIText`, `UIImage`, `UINineSlice`, `UIProgressBar` — and the matching `@yagejs/ui-react` JSX components (`<Panel>`, `<Button>`, `<Text>`, `<Image>`, `<NineSlice>`, `<ProgressBar>`). Every UI primitive's container is already `eventMode: "static"`, so this is a fan-out, not new infra. A new exported `PointerEvents` helper binds one listener pair and swaps callbacks in place across `update()`; `UIButton` suppresses callbacks while disabled.
  - `LayoutProps` `left` / `top` / `right` / `bottom` now accept a `"<n>%"` string in addition to a number (`PositionValue`). Percentages resolve against the containing block, so an absolute child can pin flush to a parent edge (`top: "100%"`) without measuring it.
  - New floating-UI system in `@yagejs/ui-react`, built on a real React-reconciler **portal** + a per-scene **screen-space overlay** (`FloatingOverlay`, a scene-scoped service registered by `UIReactPlugin`; one top-most `"ui-overlay"` layer shared by every `UIRoot`):
    - **`useFloating()`** — exported headless primitive. Acquires an overlay slot, anchors it to a trigger via the trigger's world→screen rect (so world-space / camera-transformed triggers anchor correctly), and portals content there while keeping it in the caller's React tree (context/props/lifecycle flow normally). Tooltip/popover/menu build on this.
    - **`computePosition()`** — exported pure positioning engine (Floating-UI-style middleware: `offset` → `flip` → `shift` → `size`). `Placement` is now `side` or `side-align` (`"top"`, `"bottom-start"`, `"right-end"`, …; default center-aligned). Bubbles flip to the opposite side and shift along the cross axis to stay on-screen.
    - **`<Tooltip content={…}>`** — a Mantine-style wrapper (single component, body in a `content` prop) on top of `useFloating`. **Now headless**: no default visuals — pass `bg` / `padding` / `textStyle` to style it. Props: `content`, `placement` (`Placement`, default `"top"`), `offset`, new `maxWidth` (caps width — content wraps instead of running off-screen, and always clamps to the space available at the resolved side), `bg`, `padding`, `textStyle`, `opened`, `disabled`. Draws above all UI, escapes `<ScrollView>` clips, never reflows siblings, and z-stacks across roots (most-recently-opened on top). Without a `<UIRoot>` overlay it falls back to an in-tree absolute bubble (no collision handling).
    - Removes the previous per-`UIRoot` `_overlay` / `TooltipController` controller-and-imperative-positioning approach entirely.
  - `@yagejs/ui-react` `PanelProps` now exposes `consumeInput?: boolean` (already forwarded to `PanelNode`; previously untyped) so a decorative / pass-through panel can opt out of the UI auto-consume pointer fallback.

- [#67](https://github.com/marco-lepore/yage/pull/67) [`a6dda59`](https://github.com/marco-lepore/yage/commit/a6dda59d9328666980c17c937f1ec7bd023efc40) Thanks [@marco-lepore](https://github.com/marco-lepore)! - UIText overflow controls: word-wrap by default + `truncate` option.
  - When Yoga gives `UIText` a width constraint (`AtMost` / `Exactly`), the measure callback now enables `wordWrap` with the constraint as `wordWrapWidth` before reading `text.height`, so multi-line text is sized correctly inside a fixed-width slot.
  - New `truncate?: "clip" | "ellipsis"` prop on `UIText` (and the React `<Text>` wrapper). Both modes are single-line and substring-truncate to fit the slot — `"clip"` cuts at the character boundary, `"ellipsis"` cuts shorter and appends `…`. The text stays bounded by its own yoga slot rather than depending on a parent `overflow: hidden` to mask the overflow.
  - `TextProps` in `@yagejs/ui-react` now extends `LayoutProps`, so `<Text width={...} flex={1} />` and friends are typed correctly.

### Patch Changes

- [#84](https://github.com/marco-lepore/yage/pull/84) [`6e48def`](https://github.com/marco-lepore/yage/commit/6e48def8a2d36dd38faeedebda813427a8b6dd86) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Fix: `Panel` / `PanelNode` pointer & hover events no longer have dead-zones over un-painted regions.

  `PanelNode` now sets an explicit `hitArea` synced to its computed Yoga box every `applyLayout()` (mirroring `ScrollViewNode`'s viewport). A bare `eventMode:"static"` Container is hit-tested only where a descendant actually paints, so previously `onHover` / `onPointerOver` / `onClick` (and `<Tooltip>`, whose trigger wrapper is a `Panel`) silently never fired over flex `gap`, `padding`, or the empty space around shrink-wrapped children on a background-less panel — events landed only over painted descendants. The handlers now fire anywhere within the panel's layout box, and the UI auto-consume pointer fallback likewise covers the whole box. A panel with a full-bleed `background` is unaffected (its background already covered the box).

- Updated dependencies [[`a6dda59`](https://github.com/marco-lepore/yage/commit/a6dda59d9328666980c17c937f1ec7bd023efc40), [`8d80f18`](https://github.com/marco-lepore/yage/commit/8d80f1856ac897e8dcaa28543d57ff16750e97f3), [`069d41e`](https://github.com/marco-lepore/yage/commit/069d41e711aeb6218c1438f52a2b098ff8946526), [`90e4d30`](https://github.com/marco-lepore/yage/commit/90e4d3064d9c2804549d62844067cf487d592f0a), [`a6dda59`](https://github.com/marco-lepore/yage/commit/a6dda59d9328666980c17c937f1ec7bd023efc40), [`6e48def`](https://github.com/marco-lepore/yage/commit/6e48def8a2d36dd38faeedebda813427a8b6dd86), [`57a6441`](https://github.com/marco-lepore/yage/commit/57a6441f9ef8b5f7140959d6393930c2326d70e0), [`0e9f86c`](https://github.com/marco-lepore/yage/commit/0e9f86cc42bb632d38a67c22aa31b6dd21cf82e7), [`a6dda59`](https://github.com/marco-lepore/yage/commit/a6dda59d9328666980c17c937f1ec7bd023efc40), [`b1148ae`](https://github.com/marco-lepore/yage/commit/b1148aec0775ac46a652c1c4e714dfea22525400), [`7ca5050`](https://github.com/marco-lepore/yage/commit/7ca5050d91479121039af5e4898fc0c220e8d7c3), [`29bf5d5`](https://github.com/marco-lepore/yage/commit/29bf5d573c60f4eeeeb9af102d7a6c0d2f8e6ed8), [`c8f6038`](https://github.com/marco-lepore/yage/commit/c8f603805c1eb03629113489f30be2529eb0472b), [`a6dda59`](https://github.com/marco-lepore/yage/commit/a6dda59d9328666980c17c937f1ec7bd023efc40)]:
  - @yagejs/renderer@0.7.0
  - @yagejs/ui@0.7.0
  - @yagejs/core@0.7.0

## 0.6.0

### Patch Changes

- [#55](https://github.com/marco-lepore/yage/pull/55) [`e4d8823`](https://github.com/marco-lepore/yage/commit/e4d882380e37a02c8fd259c5019c576a46f9aa89) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Typed reactive stores in core + a new Save IO instance built on them; snapshot system renamed to free the `Save*` namespace.
  - `Store` and `createStore` now re-export from `@yagejs/core`'s state module — single source of truth for the reactive store primitive.
  - `useStore` works unchanged on the new persistent stores from core (`defineStore` / `defineSet` / `defineMap` / `defineCounter`).

- Updated dependencies [[`cd26383`](https://github.com/marco-lepore/yage/commit/cd2638345e54709a2a5281334dc71448de64f4cf), [`47ffab6`](https://github.com/marco-lepore/yage/commit/47ffab6b37423155f92e97519b66b73e14b73039), [`9a2519b`](https://github.com/marco-lepore/yage/commit/9a2519ba9ed739cacc116699fc2944eb54930e23), [`cd26383`](https://github.com/marco-lepore/yage/commit/cd2638345e54709a2a5281334dc71448de64f4cf), [`1126143`](https://github.com/marco-lepore/yage/commit/11261436719fed28472cec3143281632f082add5), [`d9be1b3`](https://github.com/marco-lepore/yage/commit/d9be1b365ae83a8ca365d72003ec23e6fbb8679f), [`fe4aabc`](https://github.com/marco-lepore/yage/commit/fe4aabcf25525d078e584ab96e69dd907d96bc7c), [`fe4aabc`](https://github.com/marco-lepore/yage/commit/fe4aabcf25525d078e584ab96e69dd907d96bc7c)]:
  - @yagejs/renderer@0.6.0
  - @yagejs/core@0.6.0
  - @yagejs/ui@0.6.0

## 0.5.0

### Minor Changes

- [#52](https://github.com/marco-lepore/yage/pull/52) [`d998fc1`](https://github.com/marco-lepore/yage/commit/d998fc16746ee56ff3cad22a5fdf77b2ac19800b) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Input ergonomics: frame-deferred action edges, pointer/wheel consume primitives, listener parity, and UI auto-consume via the renderer's hit-test fallback.
  - `UIRoot` marks its host container as a consume surface so pointer events landing inside the React tree are automatically claimed by `@yagejs/input` (no per-component wiring required). New `consumeInput?: boolean` option on `UIRootOptions` (default `true`) — set `false` for transparent overlays that should let clicks pass through to gameplay.
  - React UI mirrors (`Panel`, `Button`, `Checkbox`, `Image`, `NineSlice`, `ProgressBar`, `UIText`, plus the `Pixi*` wrappers) automatically forward the new `consumeInput` prop to their underlying `@yagejs/ui` primitives — no public API change in `components.tsx`.

### Patch Changes

- Updated dependencies [[`cf617fe`](https://github.com/marco-lepore/yage/commit/cf617fe0f28db6ea1a5af7992b76dc19eec8cd0c), [`bc3790d`](https://github.com/marco-lepore/yage/commit/bc3790dc4c31c42c4821cd275a9376a0830bb0db), [`d998fc1`](https://github.com/marco-lepore/yage/commit/d998fc16746ee56ff3cad22a5fdf77b2ac19800b), [`d998fc1`](https://github.com/marco-lepore/yage/commit/d998fc16746ee56ff3cad22a5fdf77b2ac19800b), [`d998fc1`](https://github.com/marco-lepore/yage/commit/d998fc16746ee56ff3cad22a5fdf77b2ac19800b), [`114d246`](https://github.com/marco-lepore/yage/commit/114d246820a88e68841a4f9cec2167c188269970)]:
  - @yagejs/renderer@0.5.0
  - @yagejs/core@0.5.0
  - @yagejs/ui@0.5.0

## 0.4.0

### Minor Changes

- [#45](https://github.com/marco-lepore/yage/pull/45) [`0711684`](https://github.com/marco-lepore/yage/commit/0711684b642da76cd29bf250eccc646d89360805) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Inspector deterministic test mode and per-package serialization plumbing for `Inspector.snapshot()`.
  - `UIRoot` is now `@serializable`. The component snapshots its constructor options (size, offset, layer, positioning) on construction and replays them through `fromSnapshot()` so React-rendered UI roots are captured by inspector snapshots and save slots. The reconciler also publishes element identities used by inspector UI-tree snapshots.

### Patch Changes

- Updated dependencies [[`e7d6645`](https://github.com/marco-lepore/yage/commit/e7d6645f9acff27269fa6f6e52032482651b146d), [`0711684`](https://github.com/marco-lepore/yage/commit/0711684b642da76cd29bf250eccc646d89360805), [`0711684`](https://github.com/marco-lepore/yage/commit/0711684b642da76cd29bf250eccc646d89360805), [`0711684`](https://github.com/marco-lepore/yage/commit/0711684b642da76cd29bf250eccc646d89360805), [`08efa94`](https://github.com/marco-lepore/yage/commit/08efa94a8be02ba56c1df9d3bed643abcc1d7159)]:
  - @yagejs/renderer@0.4.0
  - @yagejs/core@0.4.0
  - @yagejs/ui@0.4.0

## 0.3.0

### Patch Changes

- Updated dependencies [[`69f8449`](https://github.com/marco-lepore/yage/commit/69f844942d1596228a6ed50a37ec8e6f1d821353), [`c5e2656`](https://github.com/marco-lepore/yage/commit/c5e2656bd3dab4020a303e34dd77ccbd60ef4ca4), [`60d2067`](https://github.com/marco-lepore/yage/commit/60d20671e31230f5fcef127203efb127bdfedf92), [`b3ed554`](https://github.com/marco-lepore/yage/commit/b3ed554e7cc60c1583a5379311fbf9e47ec373cb), [`b3ed554`](https://github.com/marco-lepore/yage/commit/b3ed554e7cc60c1583a5379311fbf9e47ec373cb), [`c5e2656`](https://github.com/marco-lepore/yage/commit/c5e2656bd3dab4020a303e34dd77ccbd60ef4ca4)]:
  - @yagejs/core@0.3.0
  - @yagejs/renderer@0.3.0
  - @yagejs/ui@0.3.0

## 0.2.0

### Minor Changes

- [#30](https://github.com/marco-lepore/yage/pull/30) [`233aed2`](https://github.com/marco-lepore/yage/commit/233aed24dcd68e020a20a030d13668224ce22c4b) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Add `UIRootOptions.positioning` — mirrors the `@yagejs/ui` `UIPanel` change.
  - `positioning: "anchor"` (default) — `anchor` resolves against the viewport.
  - `positioning: "transform"` — the React tree is pinned to `entity.get(Transform).worldPosition` in the target layer's local coord space; `anchor` is the pivot on the rendered tree. Throws at add time if the entity has no `Transform`.

  Pair `positioning: "transform"` with `ScreenFollow` from `@yagejs/renderer` for entity-anchored React UI (nameplates, health bars, damage numbers) that stays axis-aligned and constant-size under any camera transform.

  **Breaking:** `@yagejs/ui-react` now ships a `UIReactPlugin` that must be registered alongside `UIPlugin` (`engine.use(new UIReactPlugin())`). It installs a `LateUpdate`-phase layout system so `UIRoot` positioning runs after Update-phase Transform writers — the same phase ordering `UIPanel` has always had. Previously `UIRoot` laid out inside `Component.update()` (Phase.Update), which was a latent race with any Update-phase Transform writer. `UIRoot.onAdd()` now throws a clear error if the plugin is missing, so forgetting to register it is no longer a silent failure.

### Patch Changes

- [#21](https://github.com/marco-lepore/yage/pull/21) [`32b35dc`](https://github.com/marco-lepore/yage/commit/32b35dcc89b5e28fdb852a08127f0a6f06ded819) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Rework the camera system into an entity + layer-binding model, and give every scene its own container.
  - `UIRoot` auto-provisions its default `"ui"` layer via `ensureLayer(def, { space: "screen" })` so it stays fixed to the viewport under a default camera, matching `UIPanel`.

- [#17](https://github.com/marco-lepore/yage/pull/17) [`6b6df0f`](https://github.com/marco-lepore/yage/commit/6b6df0f5b0c288ad45b14226716fd36f0503c851) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Add missing `@yagejs/renderer` dependency.

- Updated dependencies [[`233aed2`](https://github.com/marco-lepore/yage/commit/233aed24dcd68e020a20a030d13668224ce22c4b), [`6c3f4ad`](https://github.com/marco-lepore/yage/commit/6c3f4adfecf1d56710fa9a1e7da5826c2fee714c), [`6c3f4ad`](https://github.com/marco-lepore/yage/commit/6c3f4adfecf1d56710fa9a1e7da5826c2fee714c), [`7c0ced1`](https://github.com/marco-lepore/yage/commit/7c0ced138305b55473b98bf3302ff6a21e8860df), [`7c0ced1`](https://github.com/marco-lepore/yage/commit/7c0ced138305b55473b98bf3302ff6a21e8860df), [`fc717ba`](https://github.com/marco-lepore/yage/commit/fc717bac2bc530a2c396da604d614f762d272232), [`fc717ba`](https://github.com/marco-lepore/yage/commit/fc717bac2bc530a2c396da604d614f762d272232), [`6c3f4ad`](https://github.com/marco-lepore/yage/commit/6c3f4adfecf1d56710fa9a1e7da5826c2fee714c), [`6c3f4ad`](https://github.com/marco-lepore/yage/commit/6c3f4adfecf1d56710fa9a1e7da5826c2fee714c), [`6c3f4ad`](https://github.com/marco-lepore/yage/commit/6c3f4adfecf1d56710fa9a1e7da5826c2fee714c), [`6c3f4ad`](https://github.com/marco-lepore/yage/commit/6c3f4adfecf1d56710fa9a1e7da5826c2fee714c), [`6c3f4ad`](https://github.com/marco-lepore/yage/commit/6c3f4adfecf1d56710fa9a1e7da5826c2fee714c), [`233aed2`](https://github.com/marco-lepore/yage/commit/233aed24dcd68e020a20a030d13668224ce22c4b)]:
  - @yagejs/renderer@0.2.0
  - @yagejs/ui@0.2.0
  - @yagejs/core@0.2.0
