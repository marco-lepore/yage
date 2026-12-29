import { describe, it, expect, vi, beforeEach } from "vitest";

const { mocks } = vi.hoisted(() => {
  class MockContainer {
    children: MockContainer[] = [];
    position = { x: 0, y: 0 };
    scale = { x: 1, y: 1 };
    rotation = 0;
    visible = true;
    alpha = 1;
    parent: MockContainer | null = null;
    sortableChildren = false;
    zIndex = 0;
    label = "";
    destroyed = false;
    tint = 0xffffff;
    blendMode = "inherit";
    eventMode = "passive";
    anchor = {
      x: 0,
      y: 0,
      set: vi.fn(function (
        this: { x: number; y: number },
        ax: number,
        ay: number,
      ) {
        this.x = ax;
        this.y = ay;
      }),
    };

    boundsBox = { x: 0, y: 0, width: 0, height: 0 };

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

    getLocalBounds(): { x: number; y: number; width: number; height: number } {
      return { ...this.boundsBox };
    }

    updateLocalTransform(): void {}

    // Identity local transform → world bounds equal the local box, so the facet
    // assertions below read straight through. renderFacet.test.ts covers the
    // non-identity (zoom / rotation) mapping math against a real Pixi Matrix.
    localTransform = {
      apply(p: { x: number; y: number }): { x: number; y: number } {
        return { x: p.x, y: p.y };
      },
    };

    destroy(): void {
      this.destroyed = true;
      this.removeFromParent();
    }
  }

  class MockAnimatedSprite extends MockContainer {
    textures: unknown[];
    animationSpeed = 1;
    loop = true;
    playing = false;
    currentFrame = 0;
    autoUpdate: boolean;
    onComplete: (() => void) | null = null;
    onLoop: (() => void) | null = null;
    onFrameChange: ((frame: number) => void) | null = null;
    lastDeltaTime = 0;
    private currentTime = 0;

    constructor(textures: unknown[], autoUpdate = true) {
      super();
      this.textures = textures;
      this.autoUpdate = autoUpdate;
    }

    play(): void {
      this.playing = true;
    }

    stop(): void {
      this.playing = false;
    }

    gotoAndPlay(frame: number): void {
      this.currentTime = frame;
      this.setFrame(frame);
      this.play();
    }

    gotoAndStop(frame: number): void {
      this.currentTime = frame;
      this.setFrame(frame);
      this.stop();
    }

    update(ticker: { deltaTime: number }): void {
      if (!this.playing) return;
      this.lastDeltaTime = ticker.deltaTime;
      const previousFrame = this.currentFrame;
      this.currentTime += this.animationSpeed * ticker.deltaTime;

      if (!this.loop && this.currentTime >= this.textures.length) {
        this.currentTime = this.textures.length - 1;
        this.stop();
        this.setFrame(this.textures.length - 1);
        this.onComplete?.();
        return;
      }

      const nextFrame =
        ((Math.floor(this.currentTime) % this.textures.length) +
          this.textures.length) %
        this.textures.length;
      this.setFrame(nextFrame);
      if (this.loop && nextFrame < previousFrame) {
        this.onLoop?.();
      }
    }

    private setFrame(frame: number): void {
      if (frame === this.currentFrame) return;
      this.currentFrame = frame;
      this.onFrameChange?.(frame);
    }
  }

  class MockTicker {
    static targetFPMS = 0.06;
    deltaTime = 1;
  }

  return { mocks: { MockContainer, MockAnimatedSprite, MockTicker } };
});

vi.mock("pixi.js", () => {
  class MockTexture {
    destroy = vi.fn();
    source = { scaleMode: "nearest" };
    width: number;
    height: number;
    constructor(opts?: {
      source?: unknown;
      frame?: { width: number; height: number };
    }) {
      this.width = opts?.frame?.width ?? 96;
      this.height = opts?.frame?.height ?? 48;
    }
    static from(key: string): MockTexture {
      const t = new MockTexture();
      (t as unknown as Record<string, unknown>).label = key;
      t.width = 96;
      t.height = 48;
      return t;
    }
  }
  class MockRectangle {
    constructor(
      public x: number,
      public y: number,
      public width: number,
      public height: number,
    ) {}
  }
  class MockPoint {
    constructor(
      public x = 0,
      public y = 0,
    ) {}
  }
  return {
    Container: mocks.MockContainer,
    AnimatedSprite: mocks.MockAnimatedSprite,
    Ticker: mocks.MockTicker,
    Texture: MockTexture,
    Rectangle: MockRectangle,
    Point: MockPoint,
    Assets: { get: () => undefined },
  };
});

import {
  ComponentUpdateSystem,
  SceneManagerKey,
  SceneTimeKey,
  Transform,
} from "@yagejs/core";
import { AnimatedSpriteComponent } from "./AnimatedSpriteComponent.js";
import { AnimationController } from "./AnimationController.js";
import {
  createRendererTestContext,
  spawnEntityInScene,
} from "./test-helpers.js";

// frameWidth=48 against the mock's fixed 96px-wide texture → 2 frames.
const SOURCE = { sheet: "hero.png", frameWidth: 48 };
const PLAYBACK_SOURCE = { sheet: "hero.png", frameWidth: 24 };

type MockSprite = InstanceType<typeof mocks.MockAnimatedSprite>;

function setupPlayback() {
  const { context, scene } = createRendererTestContext();
  context.register(SceneManagerKey, {
    // `isPaused` reads the stack; an empty stack means "not stack-paused",
    // which is right for a lone mock scene. The `paused` setter reports
    // through `_reportPause`, which fires nothing for a scene off the stack.
    all: [],
    _reportPause: () => {},
    get activeScenes() {
      return scene.paused ? [] : [scene];
    },
  } as never);
  const updateSystem = new ComponentUpdateSystem();
  updateSystem._setContext(context);
  updateSystem.onRegister?.(context);

  const entity = spawnEntityInScene(scene);
  entity.add(new Transform());
  const component = entity.add(
    new AnimatedSpriteComponent({ source: PLAYBACK_SOURCE }),
  );
  const sprite = component.renderObject as unknown as MockSprite;
  return { scene, entity, component, sprite, updateSystem };
}

describe("AnimatedSpriteComponent", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("creates an animated sprite from a frame source", () => {
    const comp = new AnimatedSpriteComponent({ source: SOURCE });
    expect(comp.renderObject).toBeDefined();
    expect(
      (
        comp.renderObject as unknown as InstanceType<
          typeof mocks.MockAnimatedSprite
        >
      ).textures,
    ).toHaveLength(2);
    expect(comp.renderObject.autoUpdate).toBe(false);
  });

  it("defaults to 'default' layer", () => {
    const comp = new AnimatedSpriteComponent({ source: SOURCE });
    expect(comp.layerName).toBe("default");
  });

  it("accepts custom layer name", () => {
    const comp = new AnimatedSpriteComponent({ source: SOURCE, layer: "fx" });
    expect(comp.layerName).toBe("fx");
  });

  it("applies component-level anchor from a Vec2-like option", () => {
    const comp = new AnimatedSpriteComponent({
      source: SOURCE,
      anchor: { x: 0.5, y: 1 },
    });
    expect(comp.renderObject.anchor.x).toBe(0.5);
    expect(comp.renderObject.anchor.y).toBe(1);
  });

  it("reads and writes the anchor after construction", () => {
    const comp = new AnimatedSpriteComponent({ source: SOURCE });
    comp.anchor = { x: 0.25, y: 0.75 };
    expect(comp.renderObject.anchor).toMatchObject({ x: 0.25, y: 0.75 });
    expect(comp.anchor).toEqual({ x: 0.25, y: 0.75 });
  });

  it("throws on a non-finite anchor coordinate", () => {
    const comp = new AnimatedSpriteComponent({ source: SOURCE });
    expect(() => {
      comp.anchor = { x: 0, y: NaN };
    }).toThrow(
      "AnimatedSpriteComponent.anchor: anchor.y must be finite, got NaN.",
    );
  });

  it("throws on a non-finite anchor option, naming the coordinate", () => {
    expect(
      () =>
        new AnimatedSpriteComponent({
          source: SOURCE,
          anchor: { x: NaN, y: 0 },
        }),
    ).toThrow(
      "AnimatedSpriteComponent.constructor: anchor.x must be finite, got NaN.",
    );
    expect(
      () =>
        new AnimatedSpriteComponent({
          source: SOURCE,
          anchor: { x: 0, y: Infinity },
        }),
    ).toThrow(
      "AnimatedSpriteComponent.constructor: anchor.y must be finite, got Infinity.",
    );
  });

  it("applies the speed option at construction", () => {
    const comp = new AnimatedSpriteComponent({ source: SOURCE, speed: 0.25 });
    expect(comp.speed).toBe(0.25);
    expect(comp.renderObject.animationSpeed).toBe(0.25);
  });

  it("keeps the default speed when the option is omitted", () => {
    const comp = new AnimatedSpriteComponent({ source: SOURCE });
    expect(comp.speed).toBe(1);
  });

  it("throws on a speed option that is not a finite number", () => {
    expect(
      () => new AnimatedSpriteComponent({ source: SOURCE, speed: NaN }),
    ).toThrow("AnimatedSpriteComponent.constructor: speed must be finite");
  });

  it("applies tint when provided (numeric and string)", () => {
    const num = new AnimatedSpriteComponent({ source: SOURCE, tint: 0xff0000 });
    expect(num.renderObject.tint).toBe(0xff0000);

    const str = new AnimatedSpriteComponent({
      source: SOURCE,
      tint: "#00ff00",
    });
    expect(str.renderObject.tint).toBe("#00ff00");
  });

  it("applies visible and alpha options, with runtime accessors", () => {
    const comp = new AnimatedSpriteComponent({
      source: SOURCE,
      visible: false,
      alpha: 0.5,
    });
    expect(comp.renderObject.visible).toBe(false);
    expect(comp.renderObject.alpha).toBe(0.5);
    expect(comp.visible).toBe(false);
    expect(comp.alpha).toBe(0.5);

    comp.visible = true;
    comp.alpha = 1;
    expect(comp.visible).toBe(true);
    expect(comp.renderObject.alpha).toBe(1);
    // The Pixi flag is `visible && effectiveEnabled`, and this component was
    // never added to an entity, so it stays hidden.
    expect(comp.renderObject.visible).toBe(false);
  });

  it("play() starts the animation", () => {
    const comp = new AnimatedSpriteComponent({ source: SOURCE });
    comp.play();
    expect(comp.isPlaying).toBe(true);
  });

  it("play() sets speed when provided", () => {
    const comp = new AnimatedSpriteComponent({ source: SOURCE });
    comp.play({ speed: 0.5 });
    expect(comp.renderObject.animationSpeed).toBe(0.5);
  });

  it("speed reads and writes the sprite's playback rate", () => {
    const comp = new AnimatedSpriteComponent({ source: SOURCE });
    expect(comp.speed).toBe(1);

    comp.speed = 0.5;

    expect(comp.speed).toBe(0.5);
    expect(comp.renderObject.animationSpeed).toBe(0.5);
  });

  it("play({ speed }) and the speed property write the same value", () => {
    const comp = new AnimatedSpriteComponent({ source: SOURCE });
    comp.play({ speed: 0.25 });
    expect(comp.speed).toBe(0.25);

    comp.speed = 2;

    expect(comp.renderObject.animationSpeed).toBe(2);
    expect(comp.isPlaying).toBe(true);
  });

  it("speed rejects a non-finite value and leaves the rate alone", () => {
    const comp = new AnimatedSpriteComponent({ source: SOURCE });
    comp.speed = 0.5;

    expect(() => {
      comp.speed = Number.NaN;
    }).toThrow("AnimatedSpriteComponent.speed: speed must be finite, got NaN.");
    expect(() => {
      comp.speed = Number.POSITIVE_INFINITY;
    }).toThrow(
      "AnimatedSpriteComponent.speed: speed must be finite, got Infinity.",
    );
    expect(comp.speed).toBe(0.5);
  });

  it("play() rejects a non-finite speed before starting the animation", () => {
    const comp = new AnimatedSpriteComponent({ source: SOURCE });

    expect(() => comp.play({ speed: Number.NaN })).toThrow(
      "AnimatedSpriteComponent.play: speed must be finite, got NaN.",
    );
    expect(comp.speed).toBe(1);
    expect(comp.isPlaying).toBe(false);
  });

  it("play() sets loop when provided", () => {
    const comp = new AnimatedSpriteComponent({ source: SOURCE });
    comp.play({ loop: false });
    expect(comp.renderObject.loop).toBe(false);
  });

  it("play() sets onComplete when provided", () => {
    const comp = new AnimatedSpriteComponent({ source: SOURCE });
    const cb = vi.fn();
    comp.play({ onComplete: cb });
    comp.renderObject.onComplete?.();
    expect(cb).toHaveBeenCalledOnce();
  });

  it("a play without onComplete clears the previous one", () => {
    const comp = new AnimatedSpriteComponent({ source: SOURCE });
    const cb = vi.fn();
    comp.play({ onComplete: cb });
    comp.play({ loop: false });
    expect(comp.renderObject.onComplete).toBeUndefined();
  });

  it("an animation switch through the controller clears a pending onComplete", () => {
    const { scene } = createRendererTestContext();
    const entity = spawnEntityInScene(scene);
    entity.add(new Transform());
    const comp = entity.add(new AnimatedSpriteComponent({ source: SOURCE }));
    entity.add(
      new AnimationController<"idle" | "walk">({
        idle: { source: SOURCE, speed: 0.2 },
        walk: { source: PLAYBACK_SOURCE, speed: 0.2 },
      }),
    );
    comp.play({ onComplete: vi.fn() });

    entity.get(AnimationController).play("walk");

    expect(comp.renderObject.onComplete).toBeUndefined();
  });

  it("a controller switch replaces a component-level speed", () => {
    const { scene } = createRendererTestContext();
    const entity = spawnEntityInScene(scene);
    entity.add(new Transform());
    const comp = entity.add(new AnimatedSpriteComponent({ source: SOURCE }));
    const anim = entity.add(
      new AnimationController<"idle" | "walk">({
        idle: { source: SOURCE, speed: 0.2 },
        walk: { source: PLAYBACK_SOURCE, speed: 0.3 },
      }),
    );
    comp.speed = 3;
    expect(anim.speed).toBe(1);

    anim.play("walk");
    expect(comp.speed).toBe(0.3);

    anim.speed = 2;
    expect(comp.speed).toBe(0.6);
    expect(anim.speed).toBe(2);
  });

  it("onFrameChange delivers to every subscriber until it unsubscribes", () => {
    const { scene } = createRendererTestContext();
    const entity = spawnEntityInScene(scene);
    entity.add(new Transform());
    const comp = entity.add(new AnimatedSpriteComponent({ source: SOURCE }));
    const first = vi.fn();
    const second = vi.fn();
    const dropFirst = comp.onFrameChange(first);
    comp.onFrameChange(second);

    comp.renderObject.gotoAndPlay(1);
    expect(first).toHaveBeenCalledWith(1);
    expect(second).toHaveBeenCalledWith(1);

    dropFirst();
    comp.renderObject.gotoAndPlay(0);
    expect(first).toHaveBeenCalledOnce();
    expect(second).toHaveBeenCalledTimes(2);
    expect(second).toHaveBeenLastCalledWith(0);
  });

  it("onFrameChange sees the frame reset an animation switch performs", () => {
    const { scene } = createRendererTestContext();
    const entity = spawnEntityInScene(scene);
    entity.add(new Transform());
    const comp = entity.add(new AnimatedSpriteComponent({ source: SOURCE }));
    const ctrl = entity.add(
      new AnimationController<"idle" | "walk">({
        idle: { source: SOURCE, speed: 0.2 },
        walk: { source: PLAYBACK_SOURCE, speed: 0.2 },
      }),
    );
    comp.renderObject.gotoAndPlay(1);
    const seen = vi.fn();
    comp.onFrameChange(seen);

    ctrl.play("walk");

    expect(seen).toHaveBeenCalledWith(0);
  });

  it("stop() stops the animation", () => {
    const comp = new AnimatedSpriteComponent({ source: SOURCE });
    comp.play();
    expect(comp.isPlaying).toBe(true);
    comp.stop();
    expect(comp.isPlaying).toBe(false);
  });

  it("gotoFrame() holds the selected frame through engine updates", () => {
    const { component, updateSystem } = setupPlayback();
    component.play();

    component.gotoFrame(2);

    expect(component.frame).toBe(2);
    expect(component.isPlaying).toBe(false);
    updateSystem.update(1 / 60);
    updateSystem.update(1 / 60);
    expect(component.frame).toBe(2);
  });

  it("gotoFrame() rejects frames outside the source", () => {
    const component = new AnimatedSpriteComponent({ source: SOURCE });

    expect(() => component.gotoFrame(-1)).toThrow(
      "AnimatedSpriteComponent.gotoFrame: frame -1 is out of range (0-1)",
    );
    expect(() => component.gotoFrame(2)).toThrow(
      "AnimatedSpriteComponent.gotoFrame: frame 2 is out of range (0-1)",
    );
  });

  it("isPlaying reflects animation state", () => {
    const comp = new AnimatedSpriteComponent({ source: SOURCE });
    expect(comp.isPlaying).toBe(false);
    comp.play();
    expect(comp.isPlaying).toBe(true);
  });

  describe("engine-scaled playback", () => {
    it("matches the shared ticker rate at scale 1", () => {
      const comp = new AnimatedSpriteComponent({ source: PLAYBACK_SOURCE });
      const sprite = comp.renderObject as unknown as MockSprite;
      comp.play();

      comp.update(1 / 60);

      expect(sprite.lastDeltaTime).toBeCloseTo(1);
      expect(sprite.currentFrame).toBe(1);
    });

    it("does not advance for update(0)", () => {
      const comp = new AnimatedSpriteComponent({ source: PLAYBACK_SOURCE });
      const sprite = comp.renderObject as unknown as MockSprite;
      comp.play();

      comp.update(0);

      expect(sprite.currentFrame).toBe(0);
    });

    it("follows scene timeScale", () => {
      const { scene, component, sprite, updateSystem } = setupPlayback();
      scene.timeScale = 0.25;
      // A scene.timeScale write applies from the next frame.
      scene.tryResolveScoped(SceneTimeKey)?._tick(0);
      component.play();

      for (let i = 0; i < 4; i++) updateSystem.update(1 / 60);

      expect(sprite.lastDeltaTime).toBeCloseTo(0.25);
      expect(sprite.currentFrame).toBe(1);
    });

    it("composes entity timeScale", () => {
      const { entity, component, sprite, updateSystem } = setupPlayback();
      entity.timeScale = 2;
      component.play();

      updateSystem.update(1 / 60);

      expect(sprite.lastDeltaTime).toBeCloseTo(2);
      expect(sprite.currentFrame).toBe(2);
    });

    it("freezes at scene timeScale 0", () => {
      const { scene, component, sprite, updateSystem } = setupPlayback();
      scene.timeScale = 0;
      // A scene.timeScale write applies from the next frame.
      scene.tryResolveScoped(SceneTimeKey)?._tick(0);
      component.play();

      updateSystem.update(1 / 60);

      expect(sprite.currentFrame).toBe(0);
    });

    it("freezes while the component is disabled or the scene is paused", () => {
      const { scene, component, sprite, updateSystem } = setupPlayback();
      component.play();
      component.enabled = false;

      updateSystem.update(1 / 60);
      expect(sprite.currentFrame).toBe(0);

      component.enabled = true;
      scene.paused = true;
      updateSystem.update(1 / 60);
      expect(sprite.currentFrame).toBe(0);
    });

    it("composes animationSpeed with scaled time", () => {
      const comp = new AnimatedSpriteComponent({ source: PLAYBACK_SOURCE });
      const sprite = comp.renderObject as unknown as MockSprite;
      comp.play({ speed: 0.5 });

      comp.update(1 / 60);
      expect(sprite.currentFrame).toBe(0);
      comp.update(1 / 60);
      expect(sprite.currentFrame).toBe(1);
    });

    it("changing speed retimes the running clip without restarting it", () => {
      const comp = new AnimatedSpriteComponent({ source: PLAYBACK_SOURCE });
      comp.play();
      comp.update(1 / 60);
      expect(comp.frame).toBe(1);

      comp.speed = 2;
      expect(comp.frame).toBe(1);

      comp.update(1 / 60);
      expect(comp.frame).toBe(3);
    });

    it("speed 0 holds the frame and a negative speed runs backwards", () => {
      const comp = new AnimatedSpriteComponent({ source: PLAYBACK_SOURCE });
      comp.play();
      comp.update(1 / 60);
      expect(comp.frame).toBe(1);

      comp.speed = 0;
      comp.update(1 / 60);
      expect(comp.frame).toBe(1);
      expect(comp.isPlaying).toBe(true);

      comp.speed = -1;
      comp.update(1 / 60);
      expect(comp.frame).toBe(0);
      comp.update(1 / 60);
      expect(comp.frame).toBe(3);
    });

    it("does not advance while stopped and resumes from the same frame", () => {
      const comp = new AnimatedSpriteComponent({ source: PLAYBACK_SOURCE });
      comp.play();
      comp.update(1 / 60);
      comp.stop();

      comp.update(1 / 60);
      expect(comp.frame).toBe(1);

      comp.play();
      expect(comp.frame).toBe(1);
      comp.update(1 / 60);
      expect(comp.frame).toBe(2);
    });

    it("restarts a completed non-looping animation from frame 0", () => {
      const { component, updateSystem } = setupPlayback();
      component.play({ loop: false });

      updateSystem.update(1 / 60);
      expect(component.frame).toBe(1);
      updateSystem.update(1 / 60);
      expect(component.frame).toBe(2);
      updateSystem.update(1 / 60);
      expect(component.frame).toBe(3);
      updateSystem.update(1 / 60);
      expect(component.isPlaying).toBe(false);

      component.play({ fromStart: true });
      expect(component.frame).toBe(0);
      updateSystem.update(1 / 60);
      expect(component.frame).toBe(1);
      updateSystem.update(1 / 60);
      expect(component.frame).toBe(2);
      updateSystem.update(1 / 60);
      expect(component.frame).toBe(3);
      updateSystem.update(1 / 60);
      expect(component.isPlaying).toBe(false);
    });

    it("applies playback options when restarting from frame 0", () => {
      const { component, updateSystem } = setupPlayback();
      component.gotoFrame(3);

      component.play({ fromStart: true, speed: 2, loop: false });

      expect(component.frame).toBe(0);
      expect(component.renderObject.animationSpeed).toBe(2);
      expect(component.renderObject.loop).toBe(false);
      updateSystem.update(1 / 60);
      expect(component.frame).toBe(2);
    });

    it("keeps gotoAndPlay, onLoop, and onFrameChange behavior", () => {
      const comp = new AnimatedSpriteComponent({ source: PLAYBACK_SOURCE });
      const sprite = comp.renderObject as unknown as MockSprite;
      const onLoop = vi.fn();
      const onFrameChange = vi.fn();
      sprite.onLoop = onLoop;
      sprite.onFrameChange = onFrameChange;
      sprite.gotoAndPlay(3);
      onFrameChange.mockClear();

      comp.update(1 / 60);

      expect(sprite.currentFrame).toBe(0);
      expect(onLoop).toHaveBeenCalledOnce();
      expect(onFrameChange).toHaveBeenCalledWith(0);
    });

    it("fires onComplete when a non-looping animation ends", () => {
      const comp = new AnimatedSpriteComponent({ source: PLAYBACK_SOURCE });
      const sprite = comp.renderObject as unknown as MockSprite;
      const onComplete = vi.fn();
      comp.play({ loop: false, onComplete });

      comp.update(4 / 60);

      expect(sprite.currentFrame).toBe(3);
      expect(comp.isPlaying).toBe(false);
      expect(onComplete).toHaveBeenCalledOnce();
    });
  });

  it("onAdd adds animated sprite to correct layer container", () => {
    const { scene, layerManager } = createRendererTestContext();
    const entity = spawnEntityInScene(scene);
    entity.add(new Transform());
    const comp = entity.add(new AnimatedSpriteComponent({ source: SOURCE }));

    const layerContainer = layerManager.defaultLayer
      .container as unknown as InstanceType<typeof mocks.MockContainer>;
    expect(layerContainer.children).toContain(comp.renderObject);
  });

  it("onDestroy removes animated sprite from parent and destroys it", () => {
    const { scene } = createRendererTestContext();
    const entity = spawnEntityInScene(scene);
    entity.add(new Transform());
    const comp = entity.add(new AnimatedSpriteComponent({ source: SOURCE }));

    const anim = comp.renderObject as unknown as InstanceType<
      typeof mocks.MockContainer
    >;
    expect(anim.parent).not.toBeNull();

    comp.onDestroy?.();
    expect(anim.parent).toBeNull();
    expect(anim.destroyed).toBe(true);
  });

  describe("interactive", () => {
    it("sets eventMode and defaults to static", () => {
      const comp = new AnimatedSpriteComponent({
        source: SOURCE,
        interactive: {},
      });
      expect(comp.renderObject.eventMode).toBe("static");
    });
  });

  describe("frame source", () => {
    it("construction with a single-row SheetFrameSource resolves one row of frames", () => {
      const comp = new AnimatedSpriteComponent({
        source: { sheet: "player.png", frameWidth: 48 },
      });
      // sliceSheet(player.png, 48) → mock texture width=96 / 48 = 2 frames
      expect(comp.renderObject.textures).toHaveLength(2);
    });
  });

  describe("inspectRender", () => {
    it("reports world-space bounds and local visibility", () => {
      const { scene } = createRendererTestContext();
      const entity = spawnEntityInScene(scene);
      entity.add(new Transform());
      const comp = entity.add(new AnimatedSpriteComponent({ source: SOURCE }));
      const sprite = comp.renderObject as unknown as InstanceType<
        typeof mocks.MockAnimatedSprite
      >;
      sprite.boundsBox = { x: 1, y: 2, width: 96, height: 48 };

      const facet = comp.inspectRender();
      expect(facet.bounds).toEqual({ x: 1, y: 2, width: 96, height: 48 });
      expect(facet.visible).toBe(true);
    });

    it("reflects a visibility toggle", () => {
      const { scene } = createRendererTestContext();
      const entity = spawnEntityInScene(scene);
      entity.add(new Transform());
      const comp = entity.add(new AnimatedSpriteComponent({ source: SOURCE }));
      const sprite = comp.renderObject as unknown as InstanceType<
        typeof mocks.MockAnimatedSprite
      >;
      sprite.boundsBox = { x: 0, y: 0, width: 10, height: 10 };
      comp.renderObject.visible = false;

      const facet = comp.inspectRender();
      expect(facet.visible).toBe(false);
      // Geometry-truthful: a hidden-but-sized object still reports its real box;
      // `bounds: null` is reserved for genuinely empty geometry.
      expect(facet.bounds).toEqual({ x: 0, y: 0, width: 10, height: 10 });
    });
  });
});
