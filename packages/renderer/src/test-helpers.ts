import {
  EngineContext,
  QueryCacheKey,
  ErrorBoundaryKey,
  GameLoop,
  GameLoopKey,
  makeSceneScopedQueue,
  ProcessSystem,
  ProcessSystemKey,
  SystemScheduler,
  SystemSchedulerKey,
  Scene,
  Entity,
  createMockScene,
} from "@yagejs/core";
import type { QueryCache } from "@yagejs/core";
import { RendererKey } from "./types.js";
import { RenderLayerManager } from "./RenderLayer.js";
import type {
  SceneRenderTree,
  SceneRenderTreeProvider,
} from "./SceneRenderTree.js";
import {
  SceneRenderTreeKey,
  SceneRenderTreeProviderKey,
} from "./SceneRenderTree.js";
import type { EffectFactory } from "./effects/Effect.js";
import type { EffectHandle } from "./effects/EffectHandle.js";
import { EffectsHost } from "./effects/EffectsHost.js";
import { fanOutHandle } from "./effects/fanOutHandle.js";
import { attachMask } from "./masks/attachMask.js";
import type { MaskFactory } from "./masks/MaskFactory.js";
import type { MaskHandle } from "./masks/MaskHandle.js";

// ---- Minimal mock container for test context ----

export class MockContainer {
  children: MockContainer[] = [];
  position = {
    x: 0,
    y: 0,
    set(this: { x: number; y: number }, ax: number, ay: number) {
      this.x = ax;
      this.y = ay;
    },
  };
  scale = {
    x: 1,
    y: 1,
    set(this: { x: number; y: number }, ax: number, ay?: number) {
      this.x = ax;
      this.y = ay ?? ax;
    },
  };
  rotation = 0;
  visible = true;
  alpha = 1;
  parent: MockContainer | null = null;
  sortableChildren = false;
  zIndex = 0;
  label = "";
  destroyed = false;
  eventMode = "passive";
  _filterEffect = { filters: null as unknown };
  get filters(): unknown {
    return this._filterEffect.filters;
  }
  set filters(value: unknown) {
    this._filterEffect.filters = value;
  }
  mask: MockContainer | null = null;
  maskInverse = false;

  setMask(opts: { mask: MockContainer | null; inverse?: boolean }): void {
    this.mask = opts.mask;
    this.maskInverse = opts.inverse ?? false;
  }

  addChild(child: MockContainer): MockContainer {
    this.children.push(child);
    child.parent = this;
    return child;
  }

  removeChild(child: MockContainer): MockContainer {
    const idx = this.children.indexOf(child);
    if (idx !== -1) {
      this.children.splice(idx, 1);
      child.parent = null;
    }
    return child;
  }

  removeFromParent(): void {
    this.parent?.removeChild(this);
  }

  sortChildren(): void {
    this.children.sort((a, b) => a.zIndex - b.zIndex);
  }

  destroy(): void {
    this.destroyed = true;
    this.removeFromParent();
  }
}

/**
 * Minimal SceneManager shape that `ProcessSystem` reads. Tests that drive the
 * engine without a real SceneManager can plug in this shim via
 * {@link RendererTestContext.setSceneManager} to control which scenes count
 * as "active" for per-scene process pools.
 */
export interface MockSceneManagerLike {
  activeScenes: Scene[];
  readonly active?: Scene | undefined;
}

export interface RendererTestContext {
  context: EngineContext;
  scene: Scene;
  queryCache: QueryCache;
  gameLoop: GameLoop;
  scheduler: SystemScheduler;
  root: MockContainer;
  layerManager: RenderLayerManager;
  tree: SceneRenderTree;
  provider: MockSceneRenderTreeProvider;
  /**
   * Inject a SceneManager-like object into the context's `ProcessSystem` so
   * tests can drive `activeScenes` directly without standing up a real
   * `SceneManager`. Replaces the cast-and-poke pattern; if `ProcessSystem`'s
   * sceneManager field is ever renamed, only this shim updates.
   */
  setSceneManager(sm: MockSceneManagerLike): void;
}

/**
 * Minimal provider that builds a per-scene `RenderLayerManager` around a
 * single root container per scene. Matches the one-container-per-scene
 * topology used in production.
 */
export class MockSceneRenderTreeProvider implements SceneRenderTreeProvider {
  private trees = new Map<
    Scene,
    {
      manager: RenderLayerManager;
      tree: SceneRenderTree;
      root: MockContainer;
      aboveNodes: Set<MockContainer>;
      destroyEffects: () => void;
      destroyMasks: () => void;
    }
  >();

  constructor(
    private readonly stage: MockContainer,
    private readonly processSystem?: ProcessSystem,
  ) {}

  createForScene(scene: Scene): SceneRenderTree {
    if (this.trees.has(scene)) {
      throw new Error(
        `Scene "${scene.name}" already has a render tree attached.`,
      );
    }

    const root = new MockContainer();
    root.label = `scene:${scene.name}`;
    this.stage.addChild(root);

    const ps = this.processSystem;
    const queueFactory = ps ? () => makeSceneScopedQueue(ps, scene) : undefined;

    const manager = new RenderLayerManager(
      root as never,
      undefined,
      queueFactory,
      undefined,
      // Holds the scene's canvas layers, off the stage.
      new MockContainer() as never,
      // A render-target layer gets a target that never draws.
      () => ({ texture: {}, destroy: () => {} }) as never,
    );

    const sceneFx = new EffectsHost(() => root as never, "scene", queueFactory);
    let sceneMask: MaskHandle | undefined;
    const worldFx = new EffectsHost(
      () => manager.worldGroup,
      "world",
      queueFactory,
    );
    let worldMask: MaskHandle | undefined;
    // Stand-in for the production Pixi `RenderLayer`: the mock containers
    // have no renderer, so membership is all a test can observe.
    const aboveNodes = new Set<MockContainer>();
    const offset = { x: 0, y: 0 };
    const tree: SceneRenderTree = {
      root: root as never,
      get alpha() {
        return root.alpha;
      },
      set alpha(value: number) {
        root.alpha = value;
      },
      get visible() {
        return root.visible;
      },
      set visible(value: boolean) {
        root.visible = value;
      },
      get offset() {
        return { ...offset };
      },
      setOffset(x: number, y: number) {
        offset.x = x;
        offset.y = y;
        root.position.set(x, y);
      },
      get: (name) => manager.get(name),
      tryGet: (name) => manager.tryGet(name),
      getAll: () => manager.getAll(),
      get defaultLayer() {
        return manager.defaultLayer;
      },
      ensureLayer: (def, opts) =>
        manager.tryGet(def.name) ?? manager.createFromDef(def, opts),
      fx: sceneFx,
      world: {
        fx: worldFx,
        setMask(factory: MaskFactory): MaskHandle {
          worldMask?.remove();
          worldMask = attachMask(manager.worldGroup, factory);
          return worldMask;
        },
        clearMask(): void {
          worldMask?.remove();
          worldMask = undefined;
        },
        get layers() {
          return manager.worldLayers();
        },
      },
      addLayerEffect<H extends EffectHandle>(
        factory: EffectFactory<H>,
        layers: readonly string[],
      ): H {
        return fanOutHandle(
          layers.map((name) => manager.get(name).fx.addEffect(factory)),
        );
      },
      setMask(factory: MaskFactory): MaskHandle {
        sceneMask?.remove();
        sceneMask = attachMask(root as never, factory);
        return sceneMask;
      },
      clearMask(): void {
        sceneMask?.remove();
        sceneMask = undefined;
      },
      setTransitionMask(factory: MaskFactory): MaskHandle {
        return attachMask(root as never, factory);
      },
      renderAboveEffects(node): void {
        aboveNodes.add(node as never);
      },
      renderWithEffects(node): void {
        aboveNodes.delete(node as never);
      },
      createTexture(): never {
        throw new Error(
          "SceneRenderTree.createTexture: the mock render tree cannot bake textures.",
        );
      },
    };

    const destroyEffects = (): void => {
      sceneFx.destroy();
      worldFx.destroy();
      manager.destroyEffects();
    };

    const destroyMasks = (): void => {
      sceneMask?.remove();
      worldMask?.remove();
      sceneMask = undefined;
      manager.destroyMasks();
    };

    this.trees.set(scene, {
      manager,
      tree,
      root,
      aboveNodes,
      destroyEffects,
      destroyMasks,
    });
    return tree;
  }

  destroyForScene(scene: Scene): void {
    const entry = this.trees.get(scene);
    if (!entry) return;
    entry.destroyEffects();
    entry.destroyMasks();
    entry.root.destroy();
    entry.manager.destroy();
    this.trees.delete(scene);
  }

  getTree(scene: Scene): SceneRenderTree | undefined {
    return this.trees.get(scene)?.tree;
  }

  *allTrees(): IterableIterator<[Scene, SceneRenderTree]> {
    for (const [scene, entry] of this.trees) {
      yield [scene, entry.tree];
    }
  }

  bringSceneToFront(scene: Scene): void {
    const entry = this.trees.get(scene);
    if (!entry) return;
    const parent = entry.root.parent;
    if (parent) {
      parent.removeChild(entry.root);
      parent.addChild(entry.root);
    }
  }

  managerFor(scene: Scene): RenderLayerManager | undefined {
    return this.trees.get(scene)?.manager;
  }

  rootFor(scene: Scene): MockContainer | undefined {
    return this.trees.get(scene)?.root;
  }

  /** Render objects the scene's tree draws above its layer- and scene-scope effects. */
  aboveNodesFor(scene: Scene): ReadonlySet<MockContainer> {
    return this.trees.get(scene)?.aboveNodes ?? new Set();
  }
}

export function createRendererTestContext(options?: {
  viewportWidth?: number;
  viewportHeight?: number;
}): RendererTestContext {
  const { scene, context: ctx } = createMockScene("test-scene");
  const queryCache = ctx.resolve(QueryCacheKey);
  const boundary = ctx.resolve(ErrorBoundaryKey);
  const gameLoop = new GameLoop();
  const scheduler = new SystemScheduler();
  scheduler.setErrorBoundary(boundary);
  const processSystem = new ProcessSystem();

  ctx.register(GameLoopKey, gameLoop);
  ctx.register(SystemSchedulerKey, scheduler);
  ctx.register(ProcessSystemKey, processSystem);

  const vw = options?.viewportWidth ?? 800;
  const vh = options?.viewportHeight ?? 600;
  const mockRenderer = {
    virtualSize: { width: vw, height: vh },
    _flushContextNotices: () => undefined,
  };
  ctx.register(RendererKey, mockRenderer as never);

  const stage = new MockContainer();
  const provider = new MockSceneRenderTreeProvider(stage, processSystem);
  ctx.register(SceneRenderTreeProviderKey, provider);

  const tree = provider.createForScene(scene);
  scene._registerScoped(SceneRenderTreeKey, tree);
  const layerManager = provider.managerFor(scene)!;
  const root = provider.rootFor(scene)!;

  return {
    context: ctx,
    scene,
    queryCache,
    gameLoop,
    scheduler,
    root,
    layerManager,
    tree,
    provider,
    setSceneManager(sm) {
      // Cast-and-poke is contained here so tests don't reach into
      // ProcessSystem internals directly. If `sceneManager` is renamed,
      // only this line needs updating.
      (
        processSystem as unknown as { sceneManager: MockSceneManagerLike }
      ).sceneManager = sm;
    },
  };
}

export function spawnEntityInScene(scene: Scene, name = "entity"): Entity {
  return scene.spawn(name);
}
