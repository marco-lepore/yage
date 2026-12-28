import { Transform, createMockEntity } from "@yagejs/core";
import {
  ContainerComponent,
  RenderLayerManager,
  SceneRenderTreeKey,
  type SceneRenderTree,
} from "@yagejs/renderer";
export function createRenderedHost() {
  const setup = createMockEntity();
  const root = new ContainerComponent();
  // eslint-disable-next-line no-restricted-syntax -- A mock render tree needs a root container.
  const container = root.renderObject;
  const layers = new RenderLayerManager(container);
  const tree: SceneRenderTree = {
    root: container,
    alpha: 1,
    visible: true,
    offset: { x: 0, y: 0 },
    setOffset: () => {},
    get: (name) => layers.get(name),
    tryGet: (name) => layers.tryGet(name),
    getAll: () => layers.getAll(),
    get defaultLayer() {
      return layers.defaultLayer;
    },
    ensureLayer: (def, options) =>
      layers.tryGet(def.name) ?? layers.createFromDef(def, options),
    fx: root.fx,
    world: {
      get fx(): never {
        throw new Error("This test tree does not support world effects.");
      },
      setMask: () => {
        throw new Error("This test tree does not support world masks.");
      },
      clearMask: () => {},
      layers: [],
    },
    setMask: () => {
      throw new Error("Masks are not used by this test.");
    },
    clearMask: () => {},
    setTransitionMask: () => {
      throw new Error("Masks are not used by this test.");
    },
    renderAboveEffects: () => {
      throw new Error("This test tree does not support renderAboveEffects.");
    },
    renderWithEffects: () => undefined,
    createTexture: () => {
      throw new Error("createTexture is not used by this test");
    },
  };
  setup.scene.registerScoped(SceneRenderTreeKey, tree);
  setup.entity.add(new Transform({ position: { x: 100, y: 80 } }));
  return { ...setup, layers, root };
}
