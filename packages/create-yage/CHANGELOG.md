# create-yage

## 0.13.0

### Minor Changes

- [#419](https://github.com/marco-lepore/yage/pull/419) [`1ab57b8`](https://github.com/marco-lepore/yage/commit/1ab57b801b8041504eab57ce7535d5b6326b5c67) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Package YAGE games with Electron Forge and Capacitor.
  - Both templates set the engine up in `src/boot.ts`, which exports a `boot(options)` every target's entry calls, and `src/main.web.ts` is the browser entry. A desktop or mobile entry passes its host adapter in `hostPlugins`, so each build carries only the host it runs on.
  - Both templates depend on `@yagejs/save`. `boot` takes a `saveAdapter` and registers `SavePlugin` with it, so each entry decides where saves go. `src/main.web.ts` passes `localStorageAdapter` with the project's name as its namespace, written once when the project is created, so games served from one site keep their saves apart. The entries `yage-pack init` writes pass the desktop or mobile host's file adapter.
  - `Breaking:` `--features save` is refused as an unknown feature, because both templates depend on `@yagejs/save`.
  - `vite build --mode electron` and `--mode capacitor` swap the page's entry module and write `dist-electron/` and `dist-capacitor/`; any other mode builds the browser page into `dist/`. The Recommended template registers its service worker for the browser build alone, because an app ships its own files.
  - The features `electron` and `capacitor` add the host adapter, the vendor build tools and the Capacitor plugins the app itself has to list, and print the `npx yage-pack init` step.

### Patch Changes

- [#423](https://github.com/marco-lepore/yage/pull/423) [`f8add30`](https://github.com/marco-lepore/yage/commit/f8add30c2fc0fb4db73994531be3c033d8b1027f) Thanks [@marco-lepore](https://github.com/marco-lepore)! - The starter templates' `AGENTS.md` tells agents to change a visual through its component and its entity's `Transform`, never through the Pixi object underneath, and to register runtime textures with `registerTexture`.

- [#419](https://github.com/marco-lepore/yage/pull/419) [`590c7d2`](https://github.com/marco-lepore/yage/commit/590c7d2f0a024c27dc3c37e2272c90a59c8e1b0f) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Report fullscreen and screen orientation through one display contract that a host can supply.
  - The Recommended template's fullscreen button reads `renderer.fullscreenSupport` to decide whether to show itself, which covers iPhone, a frame from another origin, and an installed app that already opens fullscreen in one check.
  - The button's label starts from the game's current state, so a game that opens fullscreen shows the exit label from the first frame.

- [#591](https://github.com/marco-lepore/yage/pull/591) [`977cb87`](https://github.com/marco-lepore/yage/commit/977cb877e561285a6e830bb78d4d2d59d5c55cb2) Thanks [@marco-lepore](https://github.com/marco-lepore)! - The minimal starter now enables engine debug mode and the Inspector together in development. Its optional plugin imports are at module scope so the examples compile when uncommented.

## 0.12.0

### Minor Changes

- [#390](https://github.com/marco-lepore/yage/pull/390) [`d8a6cbf`](https://github.com/marco-lepore/yage/commit/d8a6cbfd33651f9c9f3b371b1d3c82c52b142956) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Both templates now fit the game to the visible screen on phones. `index.html` adds `viewport-fit=cover`, sizes `#game` with `100dvh` after a `100vh` fallback, and pads it with `env(safe-area-inset-*)`, so the browser toolbars, the notch, the rounded corners, and the home indicator no longer cover the game.

  The `recommended` template adds a Fullscreen button in the top-right corner, set up in `src/fullscreen.ts`. It toggles fullscreen through `RendererPlugin`, updates its label on `screen:fullscreen`, and stays hidden where it would do nothing: on iPhone, in an iframe that does not allow fullscreen, and in an installed app that already opens fullscreen. For the installed app, the manifest now sets `display: "standalone"` with `display_override: ["fullscreen"]`. iOS does not support `"fullscreen"` and opens the game standalone. Chrome, Edge, and Samsung Internet on Android still open it fullscreen. Firefox for Android does not read `display_override`, so it now opens the game standalone, with the status and navigation bars. `index.html` adds `apple-mobile-web-app-status-bar-style: black-translucent`, so on iOS the installed game draws under the status bar and the safe-area padding keeps it clear.

- [#383](https://github.com/marco-lepore/yage/pull/383) [`2a6ae1b`](https://github.com/marco-lepore/yage/commit/2a6ae1be952043a0055444b9bba08f31caf8a5bb) Thanks [@marco-lepore](https://github.com/marco-lepore)! - The `recommended` template's production build is now an installable Progressive Web App that runs offline after the first visit. `vite.config.ts` adds `vite-plugin-pwa`, which caches every file in the build, so assets added to `public/` need no registration. The template ships placeholder icons in `public/` and a `manifest` block to rename before shipping. A deploy reaches players the next time they launch the game. The dev server does not register a service worker.

### Patch Changes

- [#388](https://github.com/marco-lepore/yage/pull/388) [`32daae7`](https://github.com/marco-lepore/yage/commit/32daae7686eff5ac5ea5578c7d87c5db866f76f4) Thanks [@marco-lepore](https://github.com/marco-lepore)! - The templates teach the recommended structure. The `recommended` template's player respawns through its own `PlayerRespawn` component instead of a closure in `onEnter`, slimes return home by listening for `PlayerHit`, and coins emit `CoinCollected`, which a `CoinCounter` component on a keyed `Hud` entity shows on screen. Asset handles and events live in `src/assets.ts` and `src/events.ts`. The `minimal` template spawns a `Placeholder` entity subclass. Both templates' `AGENTS.md` gain a "Writing game code" section: entity subclasses, rules in components, game state on a keyed host entity, `ProcessComponent` slots instead of `setTimeout`, and `RandomKey` instead of `Math.random`.

- [#392](https://github.com/marco-lepore/yage/pull/392) [`ce75bb9`](https://github.com/marco-lepore/yage/commit/ce75bb9f245266f5f382232c25b9e77b66c25b0a) Thanks [@marco-lepore](https://github.com/marco-lepore)! - The `minimal` template installs `InspectorPlugin` under `npm run dev`, so `window.__yage__.inspector` stays available in the browser console now that the engine no longer creates an Inspector by itself. A production build does not install it. The template adds `src/vite-env.d.ts` for the `import.meta.env` types.

- [#396](https://github.com/marco-lepore/yage/pull/396) [`599f0a9`](https://github.com/marco-lepore/yage/commit/599f0a9a521bb72748e517290456e8fdce905f97) Thanks [@marco-lepore](https://github.com/marco-lepore)! - The `recommended` template's player is the scout from the YAGE examples, made for YAGE and released as CC0. Its strips are `public/assets/player-idle.png`, `player-walk.png` and `player-jump.png`, with 48 × 48 frames. The player's collider is 14 × 28 px to match the drawn body, and the sprite's anchor puts the body's center on the entity. `PlayerController`'s ground check casts its ray 20 px down from that center. `public/assets/CREDITS.md` and `AGENTS.md` credit the scout.

## 0.11.0

### Patch Changes

- [#338](https://github.com/marco-lepore/yage/pull/338) [`cbce01f`](https://github.com/marco-lepore/yage/commit/cbce01f44d4f21a13839bce5a1ab04f5c022eadd) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Add an `editor` entry to `--features`. `npx create-yage my-game --features editor` puts `@yagejs/level` in the project's dependencies and `@yagejs-tools/editor` in its devDependencies, adds an `"editor": "yage-editor"` script, and prints `npx yage-editor init` among the next steps — that command writes the editor's config, harness and project files itself.

  A feature can now carry `scripts` and `nextSteps` alongside its dependencies. Feature scripts are appended after the template's own, which keep their order.

- [#338](https://github.com/marco-lepore/yage/pull/338) [`cbce01f`](https://github.com/marco-lepore/yage/commit/cbce01f44d4f21a13839bce5a1ab04f5c022eadd) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Take `Oscillate`'s centre on its first update instead of in `onAdd`, so a coin or a hazard placed by a level bobs around where the level put it. A level applies a placement's transform after `setup()` returns, so the position `onAdd` read was the one the entity had before it was placed, and the first update wrote that position back.

- [#311](https://github.com/marco-lepore/yage/pull/311) [`aa5b78e`](https://github.com/marco-lepore/yage/commit/aa5b78e18b56d17bdca4ffb8299c8ea83979e05a) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Turn on `pixelArtPreset` in the scaffolded renderer config. The template's
  sprites are pixel art, and sheet slicing no longer forces nearest sampling on
  its own.

- [#304](https://github.com/marco-lepore/yage/pull/304) [`daa8214`](https://github.com/marco-lepore/yage/commit/daa821458a69d14176f5c5aebc3f4204348ddb0c) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Template guidance describes the explicit save-root model, and the vite config
  comments explain the decorator and `keepNames` options on their own terms.

- [#317](https://github.com/marco-lepore/yage/pull/317) [`cfd041d`](https://github.com/marco-lepore/yage/commit/cfd041db1ad682f13f633852b9bbb55f2c91008d) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Fix create-yage scaffolding across supported environments.
  - Resolve bundled templates on Windows and when the install path contains spaces.
  - Preserve an existing `.git` directory during forced overwrite and report file targets accurately.
  - Update generated guidance, sprite anchors, and Node.js requirements.

- [#340](https://github.com/marco-lepore/yage/pull/340) [`56570ae`](https://github.com/marco-lepore/yage/commit/56570ae539b98d2eefa000898c71eabea28df571) Thanks [@marco-lepore](https://github.com/marco-lepore)! - The scaffolded `AGENTS.md` shows the Inspector's entity lookup under its current name, `getEntity`, which takes an entity id as well as a name.

## 0.10.4

## 0.10.3

## 0.10.2

### Patch Changes

- [#244](https://github.com/marco-lepore/yage/pull/244) [`e30b114`](https://github.com/marco-lepore/yage/commit/e30b114d416a211144463540fc6577e6abc6c1e9) Thanks [@marco-lepore](https://github.com/marco-lepore)! - The starter template's camera cuts back to the spawn point on a respawn.
  - Touching a hazard teleports the player to the spawn point. The camera follows at `smoothing: 0.12`, so a death at the far end of the level showed the camera easing the whole way back across it. The respawn handler calls `snapToTarget()` after the teleport, so the camera cuts.
  - The camera also passes `snap: true`. Under the bounds the template ships, the opening frame was already framed correctly; the option keeps it correct once the world constants are changed, which is among the first edits a starter project gets.

## 0.10.1

## 0.10.0

## 0.9.0

### Minor Changes

- [#159](https://github.com/marco-lepore/yage/pull/159) [`9b637bc`](https://github.com/marco-lepore/yage/commit/9b637bcd832476a6c47eb4dacb8cf33e9c5139b0) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Update the scaffolded template for the seconds-based engine time unit.

  The `Oscillate` component in the recommended template integrates `dt` directly; `Component.update(dt)` now delivers seconds, so it accumulates `dt` without the old millisecond conversion.

## 0.8.0

## 0.7.0

### Minor Changes

- [#67](https://github.com/marco-lepore/yage/pull/67) [`a6dda59`](https://github.com/marco-lepore/yage/commit/a6dda59d9328666980c17c937f1ec7bd023efc40) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Scaffolder DX polish — `--features` flag and stricter defaults.
  - New `--features <list>` CLI flag (e.g. `--features ui,save,effects`) layers optional `@yagejs/*` deps onto the chosen template. `ui` also adds React (`react`, `react-dom`, `@yagejs/ui-react`, `@types/react`) and turns on `jsx: react-jsx` in `tsconfig.json`.
  - `templates/recommended/vite.config.ts` now ships `build.rollupOptions.output.keepNames: true` by default so dropping in `@yagejs/save` later Just Works without an extra config tweak.
  - Both `templates/recommended/tsconfig.json` and `templates/minimal/tsconfig.json` now set `exactOptionalPropertyTypes: true` and `noUncheckedIndexedAccess: true` to match the engine's own strictness, so scaffolded projects get the same guarantees from day one.

## 0.6.0

## 0.5.0

## 0.4.0

## 0.1.1

### Patch Changes

- [#21](https://github.com/marco-lepore/yage/pull/21) [`32b35dc`](https://github.com/marco-lepore/yage/commit/32b35dcc89b5e28fdb852a08127f0a6f06ded819) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Rework the camera system into an entity + layer-binding model, and give every scene its own container.
  - Template scenes (`minimal` and `recommended`) migrated to the new `CameraEntity` API.

- [#17](https://github.com/marco-lepore/yage/pull/17) [`6b6df0f`](https://github.com/marco-lepore/yage/commit/6b6df0f5b0c288ad45b14226716fd36f0503c851) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Fix `bin` path in `package.json`.

- [#20](https://github.com/marco-lepore/yage/pull/20) [`6143e03`](https://github.com/marco-lepore/yage/commit/6143e0346820dd74d78b1d345ac4ebc5e4294769) Thanks [@marco-lepore](https://github.com/marco-lepore)! - Adopt scene-scoped DI.
  - Template `PlayerController` uses `PhysicsWorldKey` instead of `PhysicsWorldManagerKey.getOrCreateWorld(scene)`.
  - Template `main.ts` awaits `engine.scenes.push(...)` to match the async scene-manager API.
