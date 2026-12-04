/**
 * E2E fixture for the default pointer camera: `getPointerPosition()` and
 * `PointerPressInfo.worldPos` go through the camera of the topmost scene on
 * the stack that has one, with no `setCamera` call. Driven by
 * `e2e/specs/pointer-camera.spec.ts`.
 */
import { Component, Engine, InspectorKey, Scene, Vec2 } from "@yagejs/core";
import { CameraEntity, RendererPlugin } from "@yagejs/renderer";
import { InputManagerKey, InputPlugin } from "@yagejs/input";
import { DebugPlugin } from "@yagejs/debug";
import { injectStyles, setupContainer } from "./shared.js";

injectStyles();
const WIDTH = 320;
const HEIGHT = 180;
const container = setupContainer(WIDTH, HEIGHT);

interface PointerReading {
  screen: { x: number; y: number };
  world: { x: number; y: number };
  press: { x: number; y: number } | null;
}

/** Records the pointer every frame, the way a game reads it. */
class PointerProbe extends Component {
  private readonly input = this.service(InputManagerKey);
  reading: PointerReading = {
    screen: { x: 0, y: 0 },
    world: { x: 0, y: 0 },
    press: null,
  };

  update(): void {
    const screen = this.input.getPointerScreenPosition();
    const world = this.input.getPointerPosition();
    const press = this.input.getPointerPresses()[0];
    this.reading = {
      screen: { x: screen.x, y: screen.y },
      world: { x: world.x, y: world.y },
      press: press ? { x: press.worldPos.x, y: press.worldPos.y } : null,
    };
  }
}

class Level extends Scene {
  readonly name = "level";
  camera!: CameraEntity;
  probe!: PointerProbe;

  onEnter(): void {
    this.camera = this.spawn(CameraEntity, {
      position: new Vec2(1000, 500),
      zoom: 2,
    });
    this.probe = this.spawn("probe").add(new PointerProbe());
  }
}

/** Pauses the level and has no camera of its own. */
class PauseMenu extends Scene {
  readonly name = "pause";
}

/** Leaves the level running and brings its own camera. */
class Minimap extends Scene {
  readonly name = "minimap";
  override readonly pauseBelow = false;
  override readonly transparentBelow = true;
  camera!: CameraEntity;

  onEnter(): void {
    this.camera = this.spawn(CameraEntity, { position: new Vec2(-50, -50) });
  }
}

const engine = new Engine({ debug: true });
engine.use(
  new RendererPlugin({
    width: WIDTH,
    height: HEIGHT,
    backgroundColor: 0x0a0a0a,
    resolution: 1,
    container,
  }),
);
engine.use(new InputPlugin({ actions: { fire: ["MouseLeft"] } }));
engine.use(new DebugPlugin());
await engine.start();
engine.context.resolve(InspectorKey).time.freeze();

const level = new Level();
await engine.scenes.push(level);
let minimap: Minimap | null = null;

const toPlain = (v: { x: number; y: number }) => ({ x: v.x, y: v.y });

(
  window as Window & {
    __pointerCameraTest__?: {
      reading(): PointerReading;
      liveScreen(): { x: number; y: number };
      liveWorld(): { x: number; y: number };
      levelWorld(x: number, y: number): { x: number; y: number };
      minimapWorld(x: number, y: number): { x: number; y: number };
      pushPause(): Promise<void>;
      pushMinimap(): Promise<void>;
      pop(): Promise<void>;
    };
  }
).__pointerCameraTest__ = {
  reading: () => level.probe.reading,
  // Read outside any scene, for a moment when the level's probe is paused.
  liveScreen: () =>
    toPlain(engine.context.resolve(InputManagerKey).getPointerScreenPosition()),
  liveWorld: () =>
    toPlain(engine.context.resolve(InputManagerKey).getPointerPosition()),
  levelWorld: (x, y) => toPlain(level.camera.screenToWorld(x, y)),
  minimapWorld: (x, y) => {
    if (!minimap) throw new Error("The minimap is not on the stack.");
    return toPlain(minimap.camera.screenToWorld(x, y));
  },
  pushPause: async () => {
    await engine.scenes.push(new PauseMenu());
  },
  pushMinimap: async () => {
    minimap = new Minimap();
    await engine.scenes.push(minimap);
  },
  pop: async () => {
    await engine.scenes.pop();
    minimap = null;
  },
};
