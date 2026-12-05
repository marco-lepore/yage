# YAGE -- AI Agent Development Guide

## Overview

This guide is for AI coding agents working on the YAGE codebase. It covers quick-start commands, package structure, key files, testing workflow, common modification patterns, and pitfalls to avoid.

---

## 1. Quick-Start Commands

```bash
# Install dependencies (from repo root)
npm install

# Build all packages (required before running examples or e2e tests)
npx turbo build

# Run all unit tests
npx turbo test

# Run unit tests for a specific package
npx turbo test --filter=@yagejs/core

# Run unit tests with coverage
npx turbo test -- --coverage

# Run a specific test file
npx vitest run packages/core/src/Vec2.test.ts

# Lint all packages
npx turbo lint

# Type-check all packages
npx turbo typecheck

# Start dev server (serves examples)
npm run dev

# Run Playwright E2E tests (requires build first)
npx playwright test

# Run a specific E2E test
npx playwright test e2e/specs/physics-bounce.spec.ts

# Run Playwright with headed browser (for debugging)
npx playwright test --headed

# Install the shell the iOS half of the native baseline suite drives
npm --prefix e2e/native/capacitor ci

# Run the native baseline suite: Chromium, Electron and the iOS simulator
DEVELOPER_DIR=/Applications/Xcode.app/Contents/Developer \
  npm run native -w @yagejs/e2e

# Run one of its projects
npm run native -w @yagejs/e2e -- --project=electron
```

---

## 2. Package Dependency Graph

When modifying packages, changes flow downstream. Build and test in dependency order.

```
@yagejs/core (zero deps)
  ↓
  ├── @yagejs/renderer (→ core, pixi.js)
  │     ↓
  │     ├── @yagejs/lighting (→ core, renderer, pixi.js)
  │     ├── @yagejs/particles (→ core, renderer)
  │     ├── @yagejs/effects (→ pixi-filters; peers: core, renderer, pixi.js)
  │     ├── @yagejs/tilemap (→ core, renderer; optional: physics)
  │     ├── @yagejs/ui (→ core, renderer)
  │     │     ↓
  │     │     └── @yagejs/ui-react (→ core, renderer, ui, react, react-dom)
  │     └── @yagejs/debug (→ core, renderer; optional: physics)
  │
  ├── @yagejs/physics (→ core, @dimforge/rapier2d)
  │
  ├── @yagejs/input (→ core)
  │
  ├── @yagejs/audio (→ core; native Web Audio)
  │
  ├── @yagejs/pathfinding (→ core; optional: tilemap)
  │
  ├── @yagejs/save (→ core)
  │
  ├── @yagejs/level (→ core) — level documents; `/document` entry has no engine dependency
  │
  ├── @yagejs/host-electron (→ core, save; peer: electron) — Electron shell and host adapter
  │
  └── @yagejs/host-capacitor (→ core, save; peer: @capacitor/core, app, filesystem, screen-orientation) — Capacitor mobile host adapter
```

### Modification Order

If you change `@yagejs/core`:

1. Build core: `npx turbo build --filter=@yagejs/core`
2. Run core tests: `npx turbo test --filter=@yagejs/core`
3. Build and test downstream packages that might be affected
4. Run E2E tests if the change affects runtime behavior

If you change a leaf package (e.g., `@yagejs/particles`):

1. Build and test just that package
2. Run relevant E2E tests

---

## 3. Key Files Per Package

### `@yagejs/core`

| File                       | Purpose                                                                                                    |
| -------------------------- | ---------------------------------------------------------------------------------------------------------- |
| `src/index.ts`             | Barrel export -- all public API                                                                            |
| `src/Engine.ts`            | Entry point, plugin orchestration                                                                          |
| `src/EngineContext.ts`     | DI container (ServiceKey, register, resolve)                                                               |
| `src/Host.ts`              | Which application runs the game, and whether it is active, visible and focused; where host adapters attach |
| `src/Entity.ts`            | Entity class (component CRUD)                                                                              |
| `src/Component.ts`         | Base component class                                                                                       |
| `src/System.ts`            | Base system class, Phase enum                                                                              |
| `src/SystemScheduler.ts`   | Ordered system execution                                                                                   |
| `src/GameLoop.ts`          | Fixed timestep loop                                                                                        |
| `src/QueryCache.ts`        | Incremental entity query cache                                                                             |
| `src/EventBus.ts`          | Typed pub/sub                                                                                              |
| `src/SceneManager.ts`      | Scene stack (push/pop/replace)                                                                             |
| `src/Scene.ts`             | Scene base class (entity factory)                                                                          |
| `src/Process.ts`           | Coroutine / tween / sequence                                                                               |
| `src/ProcessSlot.ts`       | Reusable restartable process handle (cooldowns, effects)                                                   |
| `src/ProcessComponent.ts`  | Entity component for slots + one-off processes                                                             |
| `src/TimerEntity.ts`       | Pre-built entity exposing ProcessComponent API                                                             |
| `src/Trait.ts`             | Trait system (`defineTrait`, `@trait`)                                                                     |
| `src/Blueprint.ts`         | Reusable entity templates (deprecated)                                                                     |
| `src/ErrorBoundary.ts`     | System/component error wrapping                                                                            |
| `src/Inspector.ts`         | Programmatic state queries                                                                                 |
| `src/InspectorPlugin.ts`   | Installs the Inspector (`InspectorPlugin`, `installInspector`)                                             |
| `src/SceneRandomSource.ts` | Creates each scene's `RandomKey` RNG; owns the seed                                                        |
| `src/Logger.ts`            | Structured logging                                                                                         |
| `src/Vec2.ts`              | Immutable 2D vector                                                                                        |
| `src/Vec2Buffer.ts`        | Caller-owned mutable coordinates for `Into` results                                                        |
| `src/Transform.ts`         | Position/rotation/scale component                                                                          |
| `src/MathUtils.ts`         | Math utilities                                                                                             |
| `src/types.ts`             | Shared type definitions                                                                                    |
| `src/test-utils.ts`        | Mock factories for testing                                                                                 |
| `package.json`             | Zero runtime dependencies                                                                                  |
| `tsconfig.json`            | Extends root tsconfig.base.json                                                                            |
| `tsup.config.ts`           | Build config (ESM + CJS + .d.ts)                                                                           |
| `vitest.config.ts`         | Test config (100% coverage threshold)                                                                      |

### `@yagejs/renderer`

| File                             | Purpose                                                               |
| -------------------------------- | --------------------------------------------------------------------- |
| `src/RendererPlugin.ts`          | Plugin entry, PixiJS v8 setup                                         |
| `src/GraphicsCapabilities.ts`    | What the graphics context can do, read from Pixi's renderer           |
| `src/RenderTarget.ts`            | Offscreen buffers; redraw after a restore and on a resolution change  |
| `src/HostDisplay.ts`             | What a host supplies for fullscreen and orientation; `HostDisplayKey` |
| `src/SpriteComponent.ts`         | Sprite wrapper                                                        |
| `src/GraphicsComponent.ts`       | Graphics wrapper with `draw()`                                        |
| `src/AnimatedSpriteComponent.ts` | Animated sprite using `FrameSource`                                   |
| `src/AnimationController.ts`     | Named animations, one-shot locking                                    |
| `src/spritesheet.ts`             | `sliceSheet`, `FrameSource`, `resolveFrames`                          |
| `src/assets.ts`                  | `texture()`, `spritesheet()` factories                                |
| `src/CameraEntity.ts`            | Entity for camera instances                                           |
| `src/CameraComponent.ts`         | Core camera component                                                 |
| `src/CameraFollow.ts`            | Follow behavior component                                             |
| `src/CameraShake.ts`             | Shake behavior component                                              |
| `src/CameraZoom.ts`              | Zoom behavior component                                               |
| `src/CameraBoundsComponent.ts`   | Bounds constraint component                                           |
| `src/DisplaySystem.ts`           | Render-phase Transform→PixiJS sync for every `VisualComponent`        |
| `src/RenderLayer.ts`             | Named draw-order layers                                               |

### `@yagejs/lighting`

| File                             | Purpose                                         |
| -------------------------------- | ----------------------------------------------- |
| `src/LightingPlugin.ts`          | Plugin entry and per-scene setup                |
| `src/LightingWorld.ts`           | Registered lights and `levelAt()` queries       |
| `src/LightSource.ts`             | Entity-bound radial light                       |
| `src/LightOccluder.ts`           | Renderer-neutral occluder geometry              |
| `src/LightingSystem.ts`          | Render-phase backend synchronization            |
| `src/OverlayLightingRenderer.ts` | Built-in multiply-overlay renderer              |
| `src/ShaderLightingRenderer.ts`  | Soft-shadow renderer, one shaded quad per light |
| `src/LightingComposite.ts`       | Light buffer, bounce, multiply over the scene   |
| `src/shader-probe.ts`            | One link test of the light shader per context   |

### `@yagejs/physics`

| File                                | Purpose                               |
| ----------------------------------- | ------------------------------------- |
| `src/PhysicsPlugin.ts`              | Plugin entry, Rapier2D setup          |
| `src/PhysicsWorld.ts`               | Rapier wrapper, coordinate conversion |
| `src/RigidBodyComponent.ts`         | Body types, forces, velocities        |
| `src/ColliderComponent.ts`          | Shapes, collision/trigger events      |
| `src/PhysicsSystem.ts`              | FixedUpdate: step + sync + events     |
| `src/PhysicsInterpolationSystem.ts` | Update (early): blend poses for draw  |
| `src/CollisionLayers.ts`            | Named layer bitmask management        |

### `@yagejs/input`

| File                  | Purpose                                |
| --------------------- | -------------------------------------- |
| `src/InputPlugin.ts`  | Plugin entry                           |
| `src/InputManager.ts` | State queries (pressed, axis, pointer) |
| `src/InputSystem.ts`  | EarlyUpdate: poll + update state       |
| `src/ActionMap.ts`    | Action map resolution                  |

### `@yagejs/audio`

| File                    | Purpose                        |
| ----------------------- | ------------------------------ |
| `src/AudioPlugin.ts`    | Plugin entry                   |
| `src/AudioManager.ts`   | Channel-based playback control |
| `src/SoundComponent.ts` | Entity-bound audio             |

### `@yagejs/particles`

| File                              | Purpose                                     |
| --------------------------------- | ------------------------------------------- |
| `src/ParticlesPlugin.ts`          | Plugin entry                                |
| `src/ParticleEmitterComponent.ts` | Emitter component with config               |
| `src/ParticleSystem.ts`           | LateUpdate phase: tick emitters             |
| `src/ParticlePool.ts`             | Allocation-free particle recycling          |
| `src/presets.ts`                  | Built-in presets: fire, smoke, sparks, rain |
| `src/shapes.ts`                   | Generated shape textures (no asset needed)  |

### `@yagejs/tilemap`

| File                         | Purpose                                                                                |
| ---------------------------- | -------------------------------------------------------------------------------------- |
| `src/TilemapPlugin.ts`       | Plugin entry                                                                           |
| `src/TilemapComponent.ts`    | Map rendering component                                                                |
| `src/loaders/`               | Asset loaders for Tiled JSON                                                           |
| `src/colliders.ts`           | `extractCollisionShapes()`                                                             |
| `src/physics.ts`             | Optional `@yagejs/tilemap/physics` adapter for physics collider configs                |
| `src/tiled/parseTiledMap.ts` | `extractObjects()`                                                                     |
| `src/properties.ts`          | `getProperty()`, `getPropertyArray()`, `resolveObjectRef()`, `resolveObjectRefArray()` |

### `@yagejs/ui`

| File                        | Purpose                                               |
| --------------------------- | ----------------------------------------------------- |
| `src/UIPlugin.ts`           | Plugin entry, loads Yoga and connects AssetManager    |
| `src/UISurface.ts`          | Root component mounting a UI tree on an entity        |
| `src/UIPanel.ts`            | Layout container element with Yoga flexbox            |
| `src/UIText.ts`             | Text rendering                                        |
| `src/UIButton.ts`           | Interactive button                                    |
| `src/UIImage.ts`            | Texture display                                       |
| `src/UINineSlice.ts`        | 9-slice scaled sprite                                 |
| `src/UIProgressBar.ts`      | Progress indicator                                    |
| `src/UICheckbox.ts`         | Toggle checkbox                                       |
| `src/BackgroundRenderer.ts` | Color/texture backgrounds for panels                  |
| `src/pixi-ui/`              | @pixi/ui wrappers (PixiFancyButton, PixiSlider, etc.) |

### `@yagejs/ui-react`

| File                | Purpose                                                                       |
| ------------------- | ----------------------------------------------------------------------------- |
| `src/UIRoot.ts`     | Component that hosts React tree in UI layer                                   |
| `src/hooks.ts`      | `useEngine()`, `useScene()`, `useQuery()`, `useStore()`, `useSceneSelector()` |
| `src/reconciler.ts` | Custom React reconciler over Yoga + PixiJS                                    |
| `src/components/`   | JSX wrappers: Panel, Text, Button, Image, etc.                                |

### `@yagejs/debug`

| File                       | Purpose                                               |
| -------------------------- | ----------------------------------------------------- |
| `src/DebugPlugin.ts`       | Plugin entry, registers `DebugRegistryKey`            |
| `src/DebugRegistryImpl.ts` | Contributor registry, flag management                 |
| `src/WorldDebugApiImpl.ts` | World-space debug drawing                             |
| `src/HudDebugApiImpl.ts`   | Screen-space debug text                               |
| `src/StatsStore.ts`        | Rolling-window statistics (Float64Array ring buffers) |
| `src/GraphicsPool.ts`      | Allocation-free PixiJS Graphics pool                  |
| `src/TextPool.ts`          | Allocation-free PixiJS Text pool                      |

### `@yagejs/save`

Controlled persistence for typed reactive stores and custom
`Serializable<TEncoded>` state roots:

| File                           | Purpose                                                                    |
| ------------------------------ | -------------------------------------------------------------------------- |
| `src/Save.ts`                  | `Save` class + `createSave({ adapter })`, slot documents, IO               |
| `src/SavePlugin.ts`            | Plugin entry, registers `SaveServiceKey` from user-provided `Save`         |
| `src/keys.ts`                  | `SaveServiceKey`                                                           |
| `src/adapters/localStorage.ts` | `localStorageAdapter()` — browser default                                  |
| `src/adapters/memory.ts`       | `memoryAdapter()` — tests + Node                                           |
| `src/adapters/file.ts`         | `fileAdapter({ store })` — atomic per-key writes over a directory of files |

The reactive state factories themselves live in `@yagejs/core` under `src/state/`: the compound `createStore` plus the leaf factories `createRecord`, `createValue`, `createSet`, `createMap`, `createCounter`, and `createList`. They implement three contracts: `Reactive`, `Serializable<T>`, and `Resettable`. Those contracts and the `Reactive*` shape interfaces are defined in `state/reactive.ts`. The save layer accepts any `Serializable<T>` by id at the call site. The state factories know nothing about the save layer's documents, slots, or migrations.

### `@yagejs/host-electron`

The Electron desktop host: the page side that feeds `Host` and the renderer,
the preload script, and the main-process shell:

| File                                                     | Purpose                                                                                    |
| -------------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| `src/ElectronHostPlugin.ts`                              | `Plugin` named `host`: identity and lifecycle to `Host`, window fullscreen to the renderer |
| `src/saves.ts`                                           | `electronSaveAdapter()` — a `SaveAdapter` over the main process's file store               |
| `src/detect.ts`                                          | `isElectronHost()`, the `./detect` entry; imports nothing                                  |
| `src/bridge.ts`                                          | The one check every page entry runs, and the bridge's page-side type                       |
| `src/protocol.ts`                                        | `HOST_BRIDGE_PROTOCOL`, the channel names and the payload types, shared by all three sides |
| `src/preload/`                                           | `createBridge(ipc)` and the script that exposes it as `window.__yageHost__`                |
| `src/main/startGame.ts`                                  | `startGame(options)` and `DEFAULT_CONTENT_SECURITY_POLICY`                                 |
| `src/main/gameProtocol.ts`                               | Serving the built web directory from `yage://game`                                         |
| `src/main/channels.ts`                                   | The sender check and the handlers behind each bridge operation                             |
| `src/main/windowState.ts`                                | The window and power events, as the snapshots the page reads                               |
| `src/main/nodeFileStore.ts`, `src/main/saveDirectory.ts` | The save files on disk and the directory they live in                                      |
| `src/test/fakeElectron.ts`                               | The stand-in every unit test reads in place of `electron`                                  |

### `@yagejs/host-capacitor`

The Capacitor mobile host: the page side that feeds `Host`, the renderer and
the input manager from the app's official plugins:

| File                         | Purpose                                                                                                         |
| ---------------------------- | --------------------------------------------------------------------------------------------------------------- |
| `src/CapacitorHostPlugin.ts` | `Plugin` named `host`: identity and lifecycle to `Host`, the display to the renderer, Back to the input manager |
| `src/lifecycle.ts`           | What one App plugin event reports, per system                                                                   |
| `src/display.ts`             | The orientation lock and its settle bound; fullscreen on Android                                                |
| `src/fileStore.ts`           | A `SaveFileStore` over the Filesystem plugin's Library directory                                                |
| `src/saves.ts`               | `capacitorSaveAdapter(options?)` — a `SaveAdapter` over that store                                              |
| `src/shell.ts`               | The checks every entry runs: inside an app, and the plugin it needs                                             |
| `src/detect.ts`              | `isCapacitorHost()`, the `./detect` entry; imports nothing                                                      |
| `src/test/fakeCapacitor.ts`  | The stand-in every unit test reads in place of the four `@capacitor/*` packages                                 |

### Project Root

| File                       | Purpose                                                       |
| -------------------------- | ------------------------------------------------------------- |
| `package.json`             | Workspace root, scripts                                       |
| `turbo.json`               | Turborepo task pipeline                                       |
| `tsconfig.base.json`       | Shared TypeScript config                                      |
| `playwright.config.ts`     | E2E test config                                               |
| `e2e/native/`              | Native baseline suite: shells, build, reports (not run by CI) |
| `.github/workflows/ci.yml` | CI pipeline                                                   |

---

## 4. Testing Workflow

### Order of Operations

1. **Unit tests first** -- they are fast and need no browser
2. **Type-check** -- catches type errors before runtime
3. **Build** -- confirms every package compiles
4. **E2E tests** -- verify real browser behavior

```bash
# Full validation sequence
npx turbo test && npx turbo typecheck && npx turbo build && npx playwright test
```

### When to Run What

| Change                                     | Run                                                                  |
| ------------------------------------------ | -------------------------------------------------------------------- |
| Modified core logic (Entity, System, etc.) | `npx turbo test --filter=@yagejs/core`                               |
| Modified a plugin                          | `npx turbo test --filter=@yagejs/<plugin>`                           |
| Modified an example                        | `npx turbo build && npx playwright test e2e/specs/<example>.spec.ts` |
| Before committing                          | `npx turbo lint && npx turbo test`                                   |
| Before PR                                  | Full sequence above                                                  |

### Writing Tests

- **Unit tests**: Co-locate with source files (`Foo.ts` → `Foo.test.ts`)
- **E2E tests**: Place specs in `e2e/specs/` and fixture apps in `e2e/fixtures/`
- **Use test utilities**: Import `createTestEngine`, `createMockScene`, `createMockEntity`, `advanceFrames` from `@yagejs/core`
- **E2E assertions**: Use Inspector API (`window.__yage__.inspector`) for state assertions, not screenshots
- **Deterministic browser timing**: Prefer `window.__yage__.inspector.time.freeze()` + `step()` over `waitForTimeout()` when a fixture needs exact frame control. The fixture must install `DebugPlugin` — `inspector.time.*` throws without it

### Native baseline runs

The baseline fixture is one small game built from the workspace packages, so every build of it tests this checkout's engine. It has 13 selectable cases — sprites, text and UI, masks, render targets, effects, lighting, physics, workers, audio, input, saves, lifecycle and display — and three entries, one per target: `e2e/fixtures/baseline.html`, `baseline-electron.html` and `baseline-capacitor.html`. Each entry passes its host plugins and its save adapter to one `bootBaseline` call, so an artifact carries only the adapters of the target it was built for. `?case=sprites,physics` mounts a subset; an unknown name stops the start with an authored error.

A test build adds an Inspector, an extension named `baseline` that answers `read()` with every case's reading, and a console reporter that writes one `[yage-baseline]` line per event. The extension also answers `pixels()` with the colour at each named point of the drawing and `loseContext()`, which takes the graphics context away and waits for the page to get one back. A test build reads three more launch flags: `?backend=webgl1` or `?backend=webgpu` picks the graphics API, `?bounce=max` turns on bounced light, and `?lockOrientation=landscape` locks the screen through the renderer and reports what the host answered. A build with `--mode release` has none of them: the reporting module is reached through one dynamic import behind a mode check, which the release build removes, and the release build reads no launch flag.

`e2e/specs/baseline.spec.ts` checks every case in Chromium, so CI covers the fixture on each push. The native suite under `e2e/native/` is local only, and has five projects:

| Project         | Needs                                                                                                                                         |
| --------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| `harness`       | `npm --prefix e2e/native/capacitor ci`: the suite's own helpers, and the generated Android project, read rather than built                    |
| `browser`       | Chromium, over a built web directory served on loopback                                                                                       |
| `electron`      | the root `npm install`, which brings Electron in through `@yagejs/host-electron`                                                              |
| `ios-simulator` | `npm --prefix e2e/native/capacitor ci`, Xcode and a booted simulator, with `DEVELOPER_DIR` set                                                |
| `pack`          | the npm registry: it packages the fixture with Electron Forge and builds a game scaffolded by `create-yage` for every target this machine has |

The Capacitor app loads one fixed path with no query string, so its test
build carries its launch flags from the build: `buildBaseline` takes a
`query` for them.

Each shell project builds its target's web directory, runs the scenario — launch, read every case, send input, let the shell take the app away and give it back, relaunch on the same stored profile — then builds the release profile and checks that nothing of the test profile reached it. Every run writes one JSON report to `e2e/native/.work/reports/`: the engine commit and package versions, the third-party versions actually resolved, the shell and system versions, every emitted file's hash, each check's outcome and evidence, the readings, a timeline of page and shell events, and the screenshots taken.

`node e2e/native/prepare-game.mjs --source <checkout> --workspace <name>` builds a game from another checkout against packed copies of this repository's packages, and prints the built directory and a provenance file. Pointing `BASELINE_WEB` at that directory runs it through the same shells.

A target counts as verified only from a recorded run of that target. A check the machine cannot run is written `pending` with its reason, never `passed`, and a simulator result is labelled as a simulator's.

---

## 5. Using the Inspector API

The Inspector is your primary debugging tool. The engine does not create one: `DebugPlugin` installs it, and `InspectorPlugin` installs it without the debug overlay. An engine created with `debug: true` exposes it on `window.__yage__` once `engine.start()` runs; in code, resolve it with `engine.context.resolve(InspectorKey)`. A test that reads it passes `new InspectorPlugin()` to `createTestEngine(config, plugins)`. A plugin that registers an Inspector extension or facet contributor does it in `onStart`, when every plugin's `install` has run, and resolves the key with `tryResolve`.

### In Browser Console

```javascript
// Full state snapshot
window.__yage__.inspector.snapshot();

// Find entity, by name or by entity id
window.__yage__.inspector.getEntity("player");

// Check position
window.__yage__.inspector.getEntityPosition("ball");
// → { x: 200, y: 350 }

// Check components
window.__yage__.inspector.hasComponent("player", "RigidBodyComponent");
// → true

// Scene stack
window.__yage__.inspector.getSceneStack();
// → [{ id: 'scene-1', name: 'game', entityCount: 12, paused: false }]

// Error state
window.__yage__.inspector.getErrors();
// → { callbackErrors: [] }
```

### In Playwright Tests

```typescript yage-context="playwright,browser"
const pos = await page.evaluate(() =>
  window.__yage__.inspector.getEntityPosition("ball"),
);
expect(pos!.y).toBeGreaterThan(100);
```

### Clock ownership and snapshot readings

`Inspector.time` is the only public way to control the clock. A custom driver
acquires an `InspectorTimeLease` through `time.acquire()` and uses that lease
for every mutation until it calls `release()`. Acquiring and releasing a lease
changes ownership and nothing else. While a lease is held, queries still work
and the raw mutators fail. Raw async stepping holds a lease for the whole
operation. `Inspector.drive` and Lab playback use the same lease mechanism.
Do not add a separate driver flag.

`time.getFrame()`, snapshot frames, event frames and logger frames all use
`GameLoop.frameCount`. Deadline waits expire through `Inspector._completeFrame`,
which the installer registers with `Engine._observeFrameEnd`. Frame-end observers
run after end-of-frame systems and after destroy flushing, and only read state:
never add an observer that changes it. An event on
the deadline frame still satisfies its wait. Tests of this behavior must
advance the real loop. Event waits match retained event history and leave the
matched events in place. Clear the log before testing a new occurrence. Lab
rebuilds clear it before scene setup.

All entity counts exclude destroyed entities and include dormant/inactive
ones. World-entity snapshots expose `name`, optional `key`, `generation` and
`pooled` from existing metadata. Scene ids identify instances for the
Inspector lifetime and must not reset while retained events refer to them.
Scene ids are not stable keys for golden comparisons across rebuilt runs.

Each snapshot clock reading comes from the component that owns that clock:
`fixedStepIndex` from the scheduler, `interpolationAlpha` from the game loop,
scene `elapsed` and `fixedElapsed` from `SceneTime`, and `physics.elapsed` from
the scene's physics world (`0` without physics). Elapsed values are seconds.
Compare timestamps only when they come from the same clock. Do not add
diagnostic counters for readings the runtime already provides.

---

## 6. Reading Structured Logs

### In Browser Console

```javascript
// Recent logs as formatted text
window.__yage__.logger.formatRecentLogs(20);

// Recent logs as structured objects
window.__yage__.logger.getRecent(20);
```

### Log Format

```
[LEVEL][category] fNNN message {data}
```

- `LEVEL`: DEBUG, INFO, WARN, ERROR
- `category`: physics, input, core, render, ai, etc.
- `fNNN`: frame number
- `{data}`: optional key:value pairs

### Filtering in Agent Workflow

When debugging, filter logs by category or level:

```javascript
const logs = window.__yage__.logger.getRecent(100);
const errors = logs.filter((e) => e.level >= 3); // LogLevel.Error = 3
const physics = logs.filter((e) => e.category === "physics");
```

---

## 7. Common Modification Patterns

### Add a New Component

1. Create `packages/<plugin>/src/MyComponent.ts`:

```typescript yage-group="component-system" yage-file="MyComponent.ts"
import { Component } from "@yagejs/core";

export class MyComponent extends Component {
  myData: number;

  constructor(data: number) {
    super();
    this.myData = data;
  }

  onAdd() {
    // Called when added to an entity
  }

  onDestroy() {
    // Called when removed from an entity, or the entity is destroyed
  }
}
```

2. Export from `packages/<plugin>/src/index.ts`
3. Write unit test `packages/<plugin>/src/MyComponent.test.ts`

### Add a New System

1. Create `packages/<plugin>/src/MySystem.ts`:

```typescript yage-group="component-system" yage-file="MySystem.ts"
import { System, Phase, EngineContext, QueryResult } from "@yagejs/core";
import { QueryCacheKey } from "@yagejs/core";
import { MyComponent } from "./MyComponent";
import { Transform } from "@yagejs/core";

export class MySystem extends System {
  readonly phase = Phase.Update;
  readonly priority = 0;

  private query!: QueryResult;

  onRegister(context: EngineContext) {
    const cache = context.resolve(QueryCacheKey);
    this.query = cache.register([Transform, MyComponent]);
  }

  update(dt: number) {
    for (const entity of this.query) {
      const transform = entity.get(Transform);
      const myComp = entity.get(MyComponent);
      // Update logic here
    }
  }
}
```

2. Register in the plugin's `registerSystems()` method
3. Write unit test (mock the context and entities)

### Add a New Plugin

Follow the step-by-step guide in [ARCHITECTURE.md](./ARCHITECTURE.md#8-creating-a-custom-plugin-step-by-step).

Summary:

1. Create `packages/<name>/` with `package.json`, `tsconfig.json`, `tsup.config.ts`
2. Define `ServiceKey` and types
3. Implement the service class
4. Implement the `Plugin` class
5. Export from `index.ts`
6. Add to `turbo.json` if needed
7. Write tests

### Add a New Example

Each example is one flat HTML file at the `examples/` root plus a source folder
under `examples/src/`. The HTML's URL is `/<name>.html`. The source lives at
`examples/src/<name>/main.ts` (use `main.tsx` for React examples).

Example code follows the same rules as game code, because people and agents
copy it. Read `examples/AGENTS.md` first: entity types are `Entity`
subclasses, components hold the rules, game state lives in a component on a
host entity, and time and randomness come from the engine. `src/platformer/`
is the reference example.

1. Create `examples/src/<name>/main.ts`. Larger examples split into sibling
   files in the same folder, as `src/platformer/` does (`constants.ts`,
   `level.ts`, `player.ts`, `hud.ts`, `scene.ts`), and `main.ts` then holds
   only plugin setup and boot. Relative imports use the `./foo.js` form. Shared
   helpers come from `../shared/bootstrap.js` (`installDebugFromUrl`,
   `setupGameContainer`, `getContainer`). A single-file example looks like
   this:

```typescript yage-group="example-boot" yage-file="my-example/main.ts"
import {
  Component,
  Engine,
  Entity,
  Scene,
  Transform,
  Vec2,
} from "@yagejs/core";
import { GraphicsComponent, RendererPlugin } from "@yagejs/renderer";
import {
  installDebugFromUrl,
  setupGameContainer,
} from "../shared/bootstrap.js";
// import "./styles.css"; // only if the example has a styles.css

/** The rule: turn at a fixed speed. Logic lives in components. */
class Spin extends Component {
  private readonly transform = this.sibling(Transform);

  constructor(private readonly speed: number) {
    super();
  }

  update(dt: number): void {
    this.transform.rotate(this.speed * dt); // dt is in seconds
  }
}

/** The entity type: a subclass that assembles its components. */
class SpinnerEntity extends Entity {
  setup(params: { x: number; y: number }): void {
    this.add(new Transform({ position: new Vec2(params.x, params.y) }));
    this.add(
      new GraphicsComponent().draw((g) => {
        g.rect(-40, -40, 80, 80).fill({ color: 0x38bdf8 });
      }),
    );
    this.add(new Spin(2));
  }
}

class MyScene extends Scene {
  readonly name = "my-scene";

  // onEnter assembles the scene; it holds no state and no rules.
  onEnter(): void {
    this.spawn(SpinnerEntity, { x: 400, y: 300 });
  }
}

async function main(): Promise<void> {
  const engine = new Engine({ debug: true });
  engine.use(
    new RendererPlugin({
      width: 800,
      height: 600,
      container: setupGameContainer(800, 600),
    }),
  );
  // ... other plugins
  await installDebugFromUrl(engine); // opt-in DebugPlugin via ?debug
  await engine.start();
  await engine.scenes.push(new MyScene());
}

main().catch(console.error);
```

The shared helpers in `examples/src/shared/bootstrap.ts` have these signatures:

```typescript yage-group="example-boot" yage-file="shared/bootstrap.ts"
import type { Engine } from "@yagejs/core";

// Installs DebugPlugin when the page URL has ?debug.
export declare function installDebugFromUrl(engine: Engine): Promise<void>;
export declare function getContainer(): HTMLElement;
export declare function setupGameContainer(
  width: number,
  height: number,
): HTMLElement;
```

2. Create `examples/<name>.html` at the root. It links `/shared.css`, holds a
   `#game-container`, and loads the module — e.g.
   `<script type="module" src="/src/<name>/main.ts"></script>`. Copy an existing
   example's HTML as the template. Per-example CSS goes in
   `examples/src/<name>/styles.css` and is `import`ed from `main.ts`. The DOM is
   for static instructions and controls only. **Game state and gameplay feedback
   (score, win/lose banners, toasts) render in-canvas**, not in DOM overlays. Use
   a screen-space layer (`{ name: "hud", order: 1000, space: "screen" }`) plus
   `TextComponent`s, as `src/platformer/hud.ts` does. Keep the HUD in the
   same scene: a HUD layer above the world layers lands in the scene's UI
   group, so `tree.world.fx` grades or blurs the world without touching it.
3. Add an entry to `examples/src/catalog.ts`: title, one-line summary,
   section, the packages it uses beyond `core` and `renderer`, any addons, and
   the yage.dev guide it matches. The index (`examples/index.html`) builds its
   list, search, and filters from this file, and the Vite config fails the
   build when a root `*.html` has no entry or an entry has no page. The index
   runs the page in a frame: there the back link and `<h1>` are hidden, the
   game shrinks to the height left over, and `.controls` scrolls once it
   passes 40% of the frame.
4. Vite (`examples/vite.config.ts`) and the E2E smoke suite
   (`e2e/specs/examples.spec.ts`) both auto-discover every root `*.html`, so a
   new example is built and smoke-tested with no config change. Add an entry to
   `e2e/specs/examples-atlas.ts` only to script input, set a warmup, or skip.
5. Run `npm run lint -w @yagejs/examples`. It rejects `setTimeout`,
   `setInterval`, `Math.random` and blueprints in example code.

### Add a New AssetHandle Factory

1. In your plugin package, create a factory function:

```typescript
import { AssetHandle } from "@yagejs/core";

export interface MyAssetType {
  // The value your loader resolves with
}

export function myAsset(path: string): AssetHandle<MyAssetType> {
  return new AssetHandle<MyAssetType>("myType", path);
}
```

2. Register the loader in your plugin's `install()`:

```typescript
import { AssetManagerKey, type EngineContext, type Plugin } from "@yagejs/core";

class MyAssetPlugin implements Plugin {
  readonly name = "my-assets";
  readonly version = "1.0.0";

  install(context: EngineContext) {
    const assets = context.resolve(AssetManagerKey);
    assets.registerLoader("myType", {
      load: async (path) => {
        /* load and return asset */
      },
      unload: (path, asset) => {
        /* cleanup */
      },
    });
  }
}
```

3. Export the factory from `index.ts`

### Define an Entity Subclass (recommended)

Entities support two usage styles (mixable in the same project):

- **Data containers (ECS-style)**: an id plus a set of components. Systems query and change those components directly. Good for bulk processing (physics bodies, particles, tiles).
- **Game object API layer**: Entity subclasses with methods that internally interact with components. Add `@trait()` for shared behaviors discoverable at runtime. Good for gameplay objects with many behaviors (NPCs, items, doors).

Use `setup()` instead of the constructor. `setup()` runs after the entity is attached to the scene, so `onAdd` hooks and service resolution work.

```typescript
import { Entity, Transform, Vec2 } from "@yagejs/core";
import { SpriteComponent } from "@yagejs/renderer";

class MyEntity extends Entity {
  setup({ x, y }: { x: number; y: number }) {
    this.add(new Transform({ position: new Vec2(x, y) }));
    this.add(new SpriteComponent({ texture: "my-sprite.png" }));
  }
}

// Usage: scene.spawn(MyEntity, { x: 100, y: 200 });
```

### Define Traits (discoverable capabilities)

Traits declare capabilities that are enforced at compile time (via the `@trait()` decorator) and queryable at runtime via `hasTrait()`.

```typescript yage-context="scene"
import {
  Component,
  Entity,
  Transform,
  Vec2,
  defineTrait,
  trait,
} from "@yagejs/core";

const Interactable = defineTrait<{ interact(): void; priority: number }>(
  "Interactable",
);

/** The rule lives in a component. */
class LightSwitch extends Component {
  on = false;

  toggle() {
    this.on = !this.on;
  }
}

@trait(Interactable)
class LightEntity extends Entity {
  priority = 4;

  setup({ x, y }: { x: number; y: number }) {
    this.add(new Transform({ position: new Vec2(x, y) }));
    this.add(new LightSwitch());
  }

  interact() {
    this.get(LightSwitch).toggle(); // hand the call to the component
  }
}

// Runtime trait check (type guard)
for (const entity of scene.getEntities()) {
  if (entity.hasTrait(Interactable)) {
    entity.interact(); // correctly typed
  }
}
```

### Define a save state root

`@yagejs/save` persists explicit `Serializable<TEncoded>` objects. Use the
built-in state factories when they fit, or implement the contract on a complete
domain model:

```typescript
import type { Serializable } from "@yagejs/core";

interface GameData {
  scene: string;
  player: { x: number; y: number; health: number };
}

class GameState implements Serializable<GameData> {
  data: GameData = {
    scene: "start",
    player: { x: 0, y: 0, health: 100 },
  };

  serialize(): GameData {
    return structuredClone(this.data);
  }

  hydrate(data: GameData): void {
    this.data = structuredClone(data);
  }
}
```

The state root contains durable game facts, not live scenes, entities,
components, callbacks, Pixi objects, Rapier objects, or processes. Normal scene
and entity setup reconstructs runtime objects from the restored facts.

### Use the Save System

Use one `Save` instance with an explicit state root:

```typescript yage-context="engine"
import { Scene, createStore, createRecord } from "@yagejs/core";
import {
  createSave,
  SavePlugin,
  localStorageAdapter,
  SaveServiceKey,
} from "@yagejs/save";

// Compound — bundles many leaves into one save document.
const game = createStore((s) => ({
  run: s.record<{ chapter: number }>({ default: () => ({ chapter: 1 }) }),
  opened: s.set<string>(),
  gold: s.counter({ default: 0 }),
}));

// Leaf state that persists on its own schedule.
const settings = createRecord<{ volume: number }>({
  default: () => ({ volume: 0.8 }),
});

// Construct Save in main and register it through the plugin.
// Ids are given at the call site.
const save = createSave({ adapter: localStorageAdapter() });
await Promise.all([
  save.restore("game", game),
  save.restore("settings", settings),
]);
save.autoPersist("game", game);
save.autoPersist("settings", settings);
engine.use(new SavePlugin({ save }));

// In game code:
class GameScene extends Scene {
  readonly name = "game";
  private readonly save = this.service(SaveServiceKey);

  async saveAndReload() {
    await this.save.saveSlot("game", "manual-1", game, {
      metadata: {
        /* ... */
      },
    });
    await this.save.loadSlot("game", "manual-1", game);
  }
}
```

### Rebuild runtime views after load

Graphics, UI trees, effects, physics objects, callbacks, and other runtime
resources are not save data. Restore the explicit state root before constructing
the target scene, then let ordinary `onEnter()` and `setup()` code build those
resources from the restored state. React and imperative UI should both read from
the same durable state model.

### Define a Blueprint (deprecated)

Blueprints still work but entity subclasses are preferred for new code.

```typescript
import { defineBlueprint, Transform, Vec2 } from "@yagejs/core";
import { SpriteComponent } from "@yagejs/renderer";

export const MyBlueprint = defineBlueprint<{ x: number; y: number }>(
  "my-entity",
  (entity, { x, y }) => {
    entity.add(new Transform({ position: new Vec2(x, y) }));
    entity.add(new SpriteComponent({ texture: "my-sprite.png" }));
  },
);

// Usage: scene.spawn(MyBlueprint, { x: 100, y: 200 });
```

### Define a Scene

A scene is always a `Scene` subclass; there is no lighter form, even for a throwaway prototype. `onEnter` assembles the scene: it spawns entities, sets up the camera and starts music. It holds no game state and no rules, which live in components. Services are accessed via `this.service(Key)`, which returns a lazy proxy safe to assign as a field.

```typescript yage-context="engine"
import { Entity, Scene, Transform, Vec2 } from "@yagejs/core";
import { CameraEntity } from "@yagejs/renderer";
import { InputManagerKey } from "@yagejs/input";

class PlayerEntity extends Entity {
  setup({ x, y }: { x: number; y: number }) {
    this.add(new Transform({ position: new Vec2(x, y) }));
  }
}

class GameScene extends Scene {
  readonly name = "game";

  // Lazy proxies — safe to declare as fields, resolved on first use
  private input = this.service(InputManagerKey);

  onEnter() {
    const player = this.spawn(PlayerEntity, { x: 100, y: 200 });
    const cam = this.spawn(CameraEntity, { follow: player.get(Transform) });
  }

  onExit() {
    // Cleanup logic
  }
}

// Push onto engine (in main.ts). Components use this.use(SceneManagerKey).
engine.scenes.push(new GameScene());
```

> **Physics world access:** Physics worlds are per-scene. Components that need
> direct world access (raycasts, gravity) resolve once in `onAdd()`:
>
> ```typescript
> import { Component } from "@yagejs/core";
> import { PhysicsWorldKey } from "@yagejs/physics";
> import type { PhysicsWorld } from "@yagejs/physics";
>
> class MyComponent extends Component {
>   private world!: PhysicsWorld;
>   onAdd() {
>     this.world = this.use(PhysicsWorldKey);
>   }
> }
> ```

### Engine Setup

Create an `Engine`, register plugins with `engine.use()`, then start and push a scene:

```typescript
import { Engine, Scene } from "@yagejs/core";
import { RendererPlugin } from "@yagejs/renderer";
import { PhysicsPlugin } from "@yagejs/physics";
import { InputPlugin } from "@yagejs/input";
import { DebugPlugin } from "@yagejs/debug";

class GameScene extends Scene {
  readonly name = "game";
}

const engine = new Engine({ debug: true });
engine.use(new RendererPlugin({ width: 800, height: 600 }));
engine.use(new PhysicsPlugin({ gravity: { x: 0, y: 980 } }));
engine.use(new InputPlugin({ actions: { jump: ["Space"] } }));
engine.use(new DebugPlugin());

await engine.start();
engine.scenes.push(new GameScene());
```

### Modify Entity/Component Lifecycle

The lifecycle is controlled by:

- `Entity.ts` -- add/remove/destroy component calls
- `Scene.ts` -- spawn/destroy entity calls
- `SystemScheduler.ts` -- phase execution
- `GameLoop.ts` -- frame timing

If you modify lifecycle ordering, update tests in all of these files and run E2E tests to verify.

---

## 8. Conventions and Pitfalls

### Conventions

| Convention                         | Details                                                                                                                                                                                                                                                                                                                                                                                                  |
| ---------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Immutable Vec2 by default**      | Keep or share values as `Vec2`. Its vector operations return immutable values. For repeated calculations, reuse a caller-owned `Vec2Buffer` with `Into` methods. Never mutate a `Vec2` or pass it as an output.                                                                                                                                                                                          |
| **Transform is mutable**           | Use scalar writes such as `setPosition`, `setWorldPosition`, and `translate`. `Into` getters copy into a caller-owned buffer without constructing `Vec2`. Ordinary vector getters return lazy immutable snapshots that never change after being returned.                                                                                                                                                |
| **Components own game logic**      | Components can have `update(dt)` and `fixedUpdate(dt)` methods. The built-in `ComponentUpdateSystem` calls them per entity, in ascending `updatePriority` (add order by default). Systems are for engine internals and cross-cutting concerns (physics, rendering).                                                                                                                                      |
| **Phase assignment**               | Physics in `FixedUpdate`. Input polling in `EarlyUpdate`. Rendering in `Render`. Cleanup in `EndOfFrame`.                                                                                                                                                                                                                                                                                                |
| **ServiceKey for DI**              | Use `ServiceKey<T>` for plugin-owned infrastructure only (renderer, physics world, input manager); game state lives on entities, never in a service. Keys use their id string for identity. A repeated id is allowed only for the same contract when avoiding an optional runtime dependency, with a nearby comment naming the owner. Never use string keys directly.                                    |
| **Game state on entities**         | Score, lives, inventory or a level clock live in a component on a host entity, reached with `spawn(Class, { key })` + `scene.findByKey`, a query, or the reference `spawn()` returned. Not a module-level `let`, a `Scene` field, or a service. Module-level `createStore` / `createRecord` is only for state `@yagejs/save` persists. Recipe: "Game state on a host entity" in `docs/llms/patterns.md`. |
| **Plain objects for config**       | Plugin configs, action maps, collider shapes -- all plain objects. No `Map`, no classes for config.                                                                                                                                                                                                                                                                                                      |
| **Pixels everywhere**              | All user-facing APIs work in pixels. Physics coordinate conversion is internal to `PhysicsWorld`.                                                                                                                                                                                                                                                                                                        |
| **co-located unit tests**          | `Foo.ts` test goes in `Foo.test.ts` in the same directory.                                                                                                                                                                                                                                                                                                                                               |
| **E2E tests in `e2e/`**            | Integration tests at repo root, not inside packages.                                                                                                                                                                                                                                                                                                                                                     |
| **AssetHandle factories**          | Each plugin exports a factory (e.g., `texture()`, `spritesheet()`, `sound()`) that returns `AssetHandle<T>`. Define handles at module scope, load in scene lifecycle.                                                                                                                                                                                                                                    |
| **Entity subclass over Blueprint** | Prefer `class Foo extends Entity` with `setup()` for entity types. Use `@trait()` decorator for discoverable capabilities. Blueprints are deprecated but still work.                                                                                                                                                                                                                                     |
| **Entity events for game logic**   | Use `defineEvent()` / `entity.on()` / `entity.emit()` for entity-scoped events. Use `EventBus` for global engine events.                                                                                                                                                                                                                                                                                 |
| **Controlled save state**          | Persist explicit `Serializable<TEncoded>` state roots. Runtime ECS and plugin objects are reconstructed through normal setup after load.                                                                                                                                                                                                                                                                 |

### Pitfalls to Avoid

| Pitfall                                                                | Why                                                                                                                                                                                               | Instead                                                                                                                                                                                      |
| ---------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Putting engine-level cross-cutting concerns in Components**          | Physics stepping, render sync, and collision dispatch need efficient cross-entity queries and strict phase ordering. Putting these in Components means duplicate work and no centralized control. | Use Systems for engine-level concerns (physics, rendering, audio). Components are for game logic.                                                                                            |
| **Importing PixiJS types into `@yagejs/core`**                         | Creates a dependency from core to pixi.js, breaking the zero-dependency guarantee.                                                                                                                | Keep PixiJS types inside `@yagejs/renderer`. Use abstract interfaces in core if needed.                                                                                                      |
| **Typing a public field/param/return with a raw `pixi.js` type**       | Forces consumer code to import `pixi.js` for types, which defeats the purpose of the alias layer: every type a consumer needs is found in `@yagejs/renderer`.                                     | Use `@yagejs/renderer`'s aliases (`DisplayContainer`, `DisplaySprite`, `DrawContext`, `ColorValue`, ...) in exported signatures. Construction still imports `pixi.js` directly.              |
| **Using `context.resolve()` in a constructor**                         | Context may not be fully populated during plugin installation.                                                                                                                                    | Use `onRegister()` for systems or `onEnter()` for scenes to resolve services.                                                                                                                |
| **Mutating Vec2**                                                      | Shared values and previously returned transform snapshots must keep their coordinates.                                                                                                            | Use immutable vector operations, or pass a caller-owned `Vec2Buffer` to an `Into` method. Never return a reusable internal scratch object as a public value.                                 |
| **Running async code in system `update()`**                            | The game loop is synchronous. Async operations skip frames and cause non-determinism.                                                                                                             | Start async work outside the loop, use events to communicate completion, or use Process for frame-aligned delays.                                                                            |
| **Forgetting to export from `index.ts`**                               | Unexported types won't be available to consumers.                                                                                                                                                 | Always add new public types to the package's barrel export.                                                                                                                                  |
| **Registering duplicate ServiceKeys**                                  | `EngineContext.register()` throws on duplicates.                                                                                                                                                  | Check with `context.has()` first, or ensure only one plugin registers each key.                                                                                                              |
| **Putting unit tests in `e2e/`**                                       | Unit tests should be fast and not require a browser.                                                                                                                                              | Co-locate with source. Only put browser-dependent tests in `e2e/`.                                                                                                                           |
| **Using `setTimeout` or `setInterval` in game logic**                  | Breaks deterministic frame execution. Timers drift and don't respect pause.                                                                                                                       | Use `ProcessComponent` with slots for cooldowns/timers, `pc.run()` for one-offs, or `TimerEntity` for scene-level timing.                                                                    |
| **Using boolean flags for cooldown state**                             | Manual booleans plus `Process.delay` to reset them are verbose and easy to get wrong.                                                                                                             | Use `ProcessSlot`: `slot.completed` is the state, so no separate boolean is needed.                                                                                                          |
| **Assuming render order = spawn order**                                | Render order is controlled by `RenderLayer` and draw priority, not entity creation order.                                                                                                         | Use layers for explicit draw ordering.                                                                                                                                                       |
| **Passing raw `Texture` objects where an asset reference is expected** | Raw textures have caller-owned lifetime and cannot be preloaded by key. Sprites and animations reject them at the type level.                                                                     | Use `FrameSource` for animations, a `texture` key or a built-in shape for particles, and a `TextureRef` for sprites. Register runtime-created textures with `registerTexture(key, texture)`. |

### Type Safety Checklist

Before submitting code:

- [ ] No `any` in public API signatures
- [ ] All exported functions and classes have TSDoc comments
- [ ] `ComponentClass<C>` generic is used correctly (not raw `new (...args) => Component`)
- [ ] `ServiceKey<T>` matches the service type it resolves to
- [ ] Enums use string values (not numeric) for debuggability

---

## 9. Architecture Decision Quick Reference

| Decision                                                                                       | Rationale                                                                                                                                                                                                        |
| ---------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| No global state: engine services live on `EngineContext`, game state in components on entities | Prevents stale refs in async, supports multiple engines in tests, and resets game state with its scene                                                                                                           |
| Components own game logic; Systems implement engine plugins                                    | ComponentUpdateSystem calls component update/fixedUpdate and skips disabled components. Systems use QueryCache for efficient cross-entity iteration                                                              |
| Cached queries (`QueryCache`)                                                                  | O(1) registration, O(matched) iteration, only updates on archetype changes                                                                                                                                       |
| Deterministic frame phases                                                                     | Predictable execution order; no setTimeout, no async in game loop                                                                                                                                                |
| Physics is optional                                                                            | Core contains no physics code, so games without physics download no WASM                                                                                                                                         |
| Internal coordinate conversion                                                                 | `PhysicsWorld` handles pixels ↔ meters; users never see Rapier units                                                                                                                                             |
| Error attribution (`ErrorBoundary`)                                                            | A throw is attributed to the system/component/callback that threw, logged, and inspectable, before it stops the loop                                                                                             |
| Logger always on; Inspector opt-in                                                             | Every engine logs. The Inspector is installed by `DebugPlugin` or `InspectorPlugin`, so a production build that installs neither runs without it; `window.__yage__` lets Playwright tests assert on engine state |
| Explicit save roots (`Serializable<TEncoded>`)                                                 | Save files hold selected durable game facts; scene setup rebuilds runtime ECS and plugin objects after load                                                                                                      |
| String keys for texture-dependent components                                                   | `FrameSource` (animation), `texture` (particles), and sprite texture keys integrate with asset loading without coupling to PixiJS objects                                                                        |

## 10. Error-Handling Model

Three rules govern how engine code treats a failure in developer-supplied code. `AGENTS.md` states each rule as one bullet. This section gives the detail.

### Attribute developer-supplied callbacks

Engine code that invokes a callback the game registered (event handlers, collision handlers, input listeners, process callbacks) runs it through `ErrorBoundary.wrapCallback`, and a `System`/`Component`'s own update call goes through `wrapSystem`/`wrapComponent`. All three record which callback threw, log the error through `Logger`, and rethrow. `ErrorBoundary.getCallbackErrors()` reads the recorded errors, with or without an Inspector; `Inspector.getErrors().callbackErrors` reads the same list. Nothing is disabled, unsubscribed, muted, or cancelled.

Scene lifecycle hooks (`onEnter`, `onExit`, `onPause`, `onResume`) use `ErrorBoundary.wrapLifecycleHook`. A synchronous throw from one of them is reported and rethrown the same way. A rejected async hook can only be reported, because the call has already returned by the time the rejection settles, leaving no stack to rethrow into. Plugin `beforeEnter` hooks behave differently. `SceneHookRegistry.runBeforeEnter` awaits each one, so a rejection is reported and rethrown, and the scene push or replace that triggered it rejects rather than activating the scene. `Logger`'s own `output` sink catches and reports its own errors, because it cannot route through the boundary it is reporting into.

`GameLoop.tick()` is the one place that decides a failure is terminal: an error that escapes an entire frame unhandled stops the loop and rethrows so it reaches the host.

One change of host state (`Host`) dispatches in a fixed order: it stores the new state, calls the internal observers that input and audio register, matches the scene pause to it, emits `host:active`, then emits `host:lifecycle`. A throw at any step ends the sequence there and reaches whoever caused the change — the DOM event dispatch, a host adapter's report, the `activeWhenUnfocused` setter, `attach`, or the function `attach` returned. The steps after it do not run, and nothing catches the error. The consumers read `host.active` rather than counting events, so the next change makes them match it again.

Every new dispatch site needs the same wrap. Without it, the throw is attributed to whichever caller was on the stack when the error escaped, not to the callback that threw.

### A throwing hook is terminal: report the failure, do not continue the sequence

When developer-supplied code throws inside an engine-owned sequence (scene teardown, an entity destroy cascade, a pool disposal, an event dispatch to several listeners), the later steps do not run and the resources they would have released stay allocated. That is the intended behavior, not a defect to fix. The engine attributes the failure, records it on the `ErrorBoundary` (`getCallbackErrors()`), and lets it propagate. The developer can then fix the throwing code, and a shipped game can show or collect a bug report.

Do not add a collector that runs every remaining step and rethrows the first error. Do not wrap a teardown step in `try`/`finally` to force the rest of the sequence to run. Two places do finish the sequence, and neither is a pattern to copy. `Engine.destroy()` runs every stage and rethrows the first error, because the host is quitting. The plugin `afterExit` hooks continue past a failing plugin by documented contract, reporting the error without rethrowing.

Two kinds of fix are always in scope:

- **Attribution**: wrap a raw dispatch site so the throw names the callback that threw. Use `wrapCallback` where the throw should keep propagating.
- **Reporting channel**: a `catch` that discards the error or writes to `console.error` must report through `ErrorBoundary`. Use `reportLifecycleError` where a documented contract says the operation continues, as in `SceneHookRegistry.runAfterExit`.

### Non-finite numbers never reach engine state unguarded

`NaN` fails every comparison, so a guard like `value <= 0` does not catch it. Once `NaN` reaches a position, a velocity, a cooldown, or particle state, no later code can restore a valid value. The correct response depends on where the number enters. Three cases:

- **Two already-legal inputs combine into a non-finite result.** Example: a documented `Infinity` option multiplied by a `dt` of `0` from a time-scale freeze. Define the result at that point rather than throwing, because a throw here would fire on ordinary, documented usage. When the defined result drops part or all of what the caller asked for, emit a one-shot `devWarn` naming the part that was dropped. When the result is exact (`dt = 0` means nothing changes), emit no warning. `devWarn` is internal to `@yagejs/core`, so only core code can warn this way. A package outside core emits no warning in this case, which is acceptable as long as its own result is exact rather than lossy.
- **A single game-supplied number is about to be written into simulation state**, through a setter, constructor config, or a value returned from a game-authored callback. Throw a plain `Error` at that write site before the value is stored, naming the offending input and the constraint it violates. The message follows the style used by scene-time and entity-pool validation: `Context.method: constraint, got ${x}`.
- **A non-finite input only changes what a read-only query returns** and is never stored anywhere. Leave it unguarded and document that the result is undefined for non-finite input. Don't add a branch for it.

---

## References

- [ARCHITECTURE.md](./ARCHITECTURE.md) -- Plugin system specification
