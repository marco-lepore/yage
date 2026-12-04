import type { EngineContext, SystemScheduler, Plugin } from "@yagejs/core";
import { InspectorKey, SceneHookRegistryKey, ServiceKey } from "@yagejs/core";
import type { DebugRegistry } from "@yagejs/debug/api";
import { PhysicsWorldManager } from "./PhysicsWorldManager.js";
import { PhysicsWorldKey, PhysicsWorldManagerKey } from "./types.js";
import type { PhysicsConfig } from "./types.js";
import { assertFiniteNumber, assertPixelsPerMeter } from "./validate.js";
import { PhysicsSystem } from "./PhysicsSystem.js";
import { PhysicsInterpolationSystem } from "./PhysicsInterpolationSystem.js";
import { ColliderFacetContributor } from "./ColliderFacetContributor.js";
import { PhysicsDebugContributor } from "./PhysicsDebugContributor.js";
import { assertRapierReady } from "./rapierReady.js";

// @yagejs/debug owns this well-known service id. Re-declare it here so physics
// can contribute diagnostics without adding a runtime dependency on debug.
const DebugRegistryKey = new ServiceKey<DebugRegistry>("debugRegistry");

/**
 * Physics plugin that installs Rapier2D physics into the YAGE engine.
 *
 * Creates a {@link PhysicsWorldManager} that owns per-scene Rapier worlds,
 * and registers two systems:
 * - PhysicsSystem (FixedUpdate, priority 0)
 * - PhysicsInterpolationSystem (Update, priority -100)
 *
 * Per-scene worlds are created in a `beforeEnter` scene hook and destroyed
 * in `afterExit`. Components access the active scene's world via
 * `this.use(PhysicsWorldKey)`.
 *
 * Install throws an authored error when Rapier's WebAssembly module did not
 * load correctly (no `vite-plugin-wasm` in a Vite app, or a Vitest run
 * without `physicsTestConfig()` from `@yagejs/physics/testing`).
 */
export class PhysicsPlugin implements Plugin {
  readonly name = "physics";
  readonly version = "3.0.0";

  private readonly config: PhysicsConfig | undefined;
  // Unset when install threw (the Rapier check failed): onDestroy still runs.
  private manager: PhysicsWorldManager | undefined;
  private context!: EngineContext;
  private unregisterFacet: (() => void) | undefined;
  private unregisterHooks: (() => void) | null = null;

  constructor(config?: PhysicsConfig) {
    assertPixelsPerMeter("PhysicsPlugin", config?.pixelsPerMeter);
    assertFiniteNumber("PhysicsPlugin", "gravity.x", config?.gravity?.x);
    assertFiniteNumber("PhysicsPlugin", "gravity.y", config?.gravity?.y);
    this.config = config;
  }

  install(context: EngineContext): void {
    assertRapierReady();
    this.context = context;
    const manager = new PhysicsWorldManager(this.config);
    this.manager = manager;
    context.register(PhysicsWorldManagerKey, manager);

    const hookRegistry = context.resolve(SceneHookRegistryKey);
    this.unregisterHooks = hookRegistry.register({
      beforeEnter: (scene) => {
        const world = manager.getOrCreateWorld(scene);
        scene._registerScoped(PhysicsWorldKey, world);
      },
      afterExit: (scene) => {
        manager.destroyWorld(scene);
      },
    });
  }

  registerSystems(scheduler: SystemScheduler): void {
    scheduler.add(new PhysicsSystem());
    scheduler.add(new PhysicsInterpolationSystem());
  }

  onStart(): void {
    // In onStart rather than install: the Inspector is installed by a plugin
    // (DebugPlugin or InspectorPlugin), and every install has run by now
    // whatever order the plugins were registered in.
    this.unregisterFacet = this.context
      .tryResolve(InspectorKey)
      ?.registerFacetContributor(new ColliderFacetContributor());
    // onStart runs only after install succeeded, so the manager is set.
    const manager = this.manager!;
    const registry = this.context.tryResolve(DebugRegistryKey);
    registry?.register(new PhysicsDebugContributor(manager));
  }

  onDestroy(): void {
    this.unregisterFacet?.();
    this.unregisterFacet = undefined;
    this.unregisterHooks?.();
    this.unregisterHooks = null;
    this.manager?.destroy();
  }
}
