import type { Component, Vec2Like } from "@yagejs/core";
import { BitmapText, Container, Graphics, Sprite, Text } from "pixi.js";
import { resolveTextureInput } from "./assets.js";
import type { DrawContext } from "./DrawContext.js";
import { runAttributed } from "./internal/attribution.js";
import { readPoint, writePoint } from "./internal/point.js";
import { buildTextOptions } from "./internal/textConstruction.js";
import {
  assertFiniteNumber,
  assertPositiveNumber,
} from "./internal/validate.js";
import { attachMask, visualLocalBounds } from "./masks/attachMask.js";
import type { MaskFactory } from "./masks/MaskFactory.js";
import type { MaskHandle } from "./masks/MaskHandle.js";
import type {
  BlendMode,
  ColorValue,
  DisplayBitmapText,
  DisplayContainer,
  DisplayGraphics,
  DisplaySprite,
  DisplayText,
  TextStyle,
  TextureRef,
} from "./public-types.js";
import type { VisualBounds, VisualPointerEvent } from "./VisualComponent.js";

const PIXI_POINTER_EVENTS = {
  down: "pointerdown",
  up: "pointerup",
  tap: "pointertap",
  over: "pointerover",
  out: "pointerout",
} as const;

/**
 * Where a part sits inside its `ContainerComponent` or group, and how it
 * looks. Every field is optional; the defaults draw the part at the origin,
 * unturned, unscaled and fully opaque.
 */
export interface PartOptions {
  /** Offset from the container's origin, in the container's pixels. Default `{ x: 0, y: 0 }`. */
  position?: Vec2Like;
  /** Turn about the part's own origin (or pivot), in radians. Default `0`. */
  rotation?: number;
  /**
   * Scale about the part's own origin (or pivot). A number scales both axes;
   * a negative axis mirrors the part. Default `1`.
   */
  scale?: number | Vec2Like;
  /** Opacity, multiplied by the container's own. Default `1`. */
  alpha?: number;
  /** Whether the part draws. Default `true`. */
  visible?: boolean;
  /** Tint colour, multiplied by the container's own. */
  tint?: ColorValue;
  /**
   * Draw order among the parts that share this part's parent: higher draws
   * on top, equal values keep the order they were added in. Default `0`.
   */
  zIndex?: number;
  /** How the part's pixels combine with what is beneath it. Default `"inherit"`. */
  blendMode?: BlendMode;
}

/** Options for {@link PartHost.addDrawing}. */
export interface DrawingPartOptions extends PartOptions {
  /**
   * The point of the drawing that sits on the part's position, in the
   * drawing's own pixels. Rotation and scale turn the drawing about it.
   * Default `{ x: 0, y: 0 }`.
   */
  pivot?: Vec2Like;
  /** Draw once on creation. Same as calling {@link DrawingPart.draw}. */
  draw?: (g: DrawContext) => void;
}

/** Options for {@link PartHost.addText}. */
export interface TextPartOptions extends PartOptions {
  /** The string to display. */
  text: string;
  /** Text style. Unset properties take the engine's default text style. */
  style?: TextStyle;
  /** Render as bitmap text from an installed bitmap font. Default `false`. */
  bitmap?: boolean;
  /** Render resolution of canvas text. Ignored with `bitmap`. */
  resolution?: number;
  /**
   * The point of the text that sits on the part's position, as a fraction of
   * the text's size. Default `{ x: 0, y: 0 }`, the top-left corner.
   */
  anchor?: Vec2Like;
}

/** Options for {@link PartHost.addSprite}. */
export interface SpritePartOptions extends PartOptions {
  /** Texture asset key or typed handle. */
  texture: TextureRef;
  /**
   * The point of the texture that sits on the part's position, as a fraction
   * of its size. Default `{ x: 0, y: 0 }`, the top-left corner.
   */
  anchor?: Vec2Like;
}

/** Options for {@link PartHost.addGroup}. */
export interface GroupPartOptions extends PartOptions {
  /**
   * The point of the group that sits on its position, in the group's own
   * pixels. Rotation and scale turn the group about it. Default `{ x: 0, y: 0 }`.
   */
  pivot?: Vec2Like;
}

/**
 * Something parts are added to: a `ContainerComponent`, or a
 * {@link GroupPart} inside one. Parts are drawn in the order they were added,
 * unless their `zIndex` says otherwise, and are destroyed with their host.
 */
export interface PartHost {
  /** The parts added directly to this host and not destroyed yet, in the order they were added. */
  readonly parts: readonly VisualPart[];
  /** Add a drawing: shapes drawn with a `DrawContext`, like a `GraphicsComponent`. */
  addDrawing(options?: DrawingPartOptions): DrawingPart;
  /** Add a line of text. */
  addText(options: TextPartOptions): TextPart;
  /** Add a sprite showing a texture. */
  addSprite(options: SpritePartOptions): SpritePart;
  /** Add a group: parts inside it move, turn, scale, fade and hide together. */
  addGroup(options?: GroupPartOptions): GroupPart;
  /** Destroy every part of this host. */
  clear(): void;
}

/**
 * One display object inside a `ContainerComponent`: a drawing, a text, a
 * sprite or a group. It moves with the container's entity; its own
 * `position`, `rotation` and `scale` are relative to the container (or the
 * group it is in). The game may set every field every frame.
 *
 * Destroying the part removes it; using it afterwards throws.
 */
export abstract class VisualPart {
  /** @internal */
  protected readonly object: DisplayContainer;
  /** @internal */
  protected readonly owner: Component;
  private readonly _parent: PartList;
  private _mask: MaskHandle | undefined;
  private readonly _listeners: (() => void)[] = [];
  private _destroyed = false;

  /** @internal Created through a host's `add*` method. */
  constructor(
    object: DisplayContainer,
    owner: Component,
    parent: PartList,
    options: PartOptions,
  ) {
    this.object = object;
    this.owner = owner;
    this._parent = parent;
    const where = `${this.constructor.name}.constructor`;
    if (options.position) {
      writePoint(where, "position", object.position, options.position);
    }
    if (options.rotation !== undefined) this.rotation = options.rotation;
    if (options.scale !== undefined) this.scale = options.scale;
    if (options.alpha !== undefined) this.alpha = options.alpha;
    if (options.visible !== undefined) object.visible = options.visible;
    if (options.tint !== undefined) {
      assertTint(where, options.tint);
      object.tint = options.tint;
    }
    if (options.zIndex !== undefined) this.zIndex = options.zIndex;
    if (options.blendMode !== undefined) object.blendMode = options.blendMode;
  }

  /** @internal The display object, for the list that parents it. */
  get _object(): DisplayContainer {
    return this.object;
  }

  /** Whether {@link destroy} ran, by the game or with the part's host. */
  get destroyed(): boolean {
    return this._destroyed;
  }

  /** Offset from the parent's origin, in pixels. Each read returns a new object. */
  get position(): Vec2Like {
    return readPoint(this.object.position);
  }

  set position(value: Vec2Like) {
    this.assertLive("position");
    writePoint(
      `${this.constructor.name}.position`,
      "position",
      this.object.position,
      value,
    );
  }

  /** Turn in radians. */
  get rotation(): number {
    return this.object.rotation;
  }

  set rotation(value: number) {
    this.assertLive("rotation");
    assertFiniteNumber(`${this.constructor.name}.rotation`, "value", value);
    this.object.rotation = value;
  }

  /**
   * Scale per axis; a negative axis mirrors the part. Set a number to scale
   * both axes. Each read returns a new object.
   */
  get scale(): Vec2Like {
    return readPoint(this.object.scale);
  }

  set scale(value: number | Vec2Like) {
    this.assertLive("scale");
    const point = typeof value === "number" ? { x: value, y: value } : value;
    writePoint(
      `${this.constructor.name}.scale`,
      "scale",
      this.object.scale,
      point,
    );
  }

  /** Opacity, multiplied by the container's. */
  get alpha(): number {
    return this.object.alpha;
  }

  set alpha(value: number) {
    this.assertLive("alpha");
    assertFiniteNumber(`${this.constructor.name}.alpha`, "value", value);
    this.object.alpha = value;
  }

  /** Whether the part draws. */
  get visible(): boolean {
    return this.object.visible;
  }

  set visible(value: boolean) {
    this.assertLive("visible");
    this.object.visible = value;
  }

  /** Tint colour, multiplied by the container's. */
  get tint(): number {
    return this.object.tint;
  }

  set tint(value: ColorValue) {
    this.assertLive("tint");
    assertTint(`${this.constructor.name}.tint`, value);
    this.object.tint = value;
  }

  /** Draw order among the parent's parts; see {@link PartOptions.zIndex}. */
  get zIndex(): number {
    return this.object.zIndex;
  }

  set zIndex(value: number) {
    this.assertLive("zIndex");
    assertFiniteNumber(`${this.constructor.name}.zIndex`, "value", value);
    this.object.zIndex = value;
  }

  /** How the part's pixels combine with what is beneath it. */
  get blendMode(): BlendMode {
    return this.object.blendMode;
  }

  set blendMode(value: BlendMode) {
    this.assertLive("blendMode");
    this.object.blendMode = value;
  }

  /**
   * What the part draws, in its own pixels, before its position, rotation and
   * scale apply. Computed on each read.
   */
  get localBounds(): VisualBounds {
    const object = this.object;
    const bounds = visualLocalBounds(object);
    return {
      x: bounds.x - object.pivot.x,
      y: bounds.y - object.pivot.y,
      width: bounds.width,
      height: bounds.height,
    };
  }

  /**
   * Clip the part to a mask, replacing any mask it has. The mask is removed
   * with the part.
   */
  setMask(factory: MaskFactory): MaskHandle {
    this.assertLive("setMask");
    this._mask?.remove();
    this._mask = attachMask(this.object, factory, this.owner);
    return this._mask;
  }

  /** Remove the part's mask, if any. */
  clearMask(): void {
    this._mask?.remove();
    this._mask = undefined;
  }

  /** The part's mask handle, if any. */
  get mask(): MaskHandle | undefined {
    return this._mask;
  }

  /**
   * Call `fn` when a pointer event hits this part: `"down"`, `"up"`, `"tap"`,
   * `"over"` or `"out"`. The part becomes a hit-test target. A throw from
   * `fn` is recorded on the `ErrorBoundary` and names the container's
   * entity. Returns a function that removes the listener; destroying the
   * part removes it too.
   */
  onPointer(event: VisualPointerEvent, fn: () => void): () => void {
    this.assertLive("onPointer");
    const target = this.object;
    if (target.eventMode === "passive" || target.eventMode === undefined) {
      target.eventMode = "static";
    }
    const pixiEvent = PIXI_POINTER_EVENTS[event];
    const kind = `${this.constructor.name} ${event} pointer handler`;
    const listener = (): void => runAttributed(this.owner, kind, fn);
    target.on(pixiEvent, listener);
    const off = (): void => {
      target.off(pixiEvent, listener);
    };
    this._listeners.push(off);
    return off;
  }

  /** Remove the part from its parent and destroy it, with its own parts. */
  destroy(): void {
    if (this._destroyed) return;
    this._parent._forget(this);
    this._teardown();
  }

  /**
   * Destroy the display object and everything under it.
   * @internal
   */
  _teardown(): void {
    if (this._destroyed) return;
    this._destroyed = true;
    this._teardownChildren();
    for (const off of this._listeners) off();
    this._listeners.length = 0;
    this._mask?.remove();
    this._mask = undefined;
    this.object.removeFromParent();
    this.object.destroy();
  }

  /** @internal A group destroys its parts first. */
  protected _teardownChildren(): void {}

  /** @internal Throw an authored error when a destroyed part is used. */
  protected assertLive(member: string): void {
    if (this._destroyed) {
      throw new Error(
        `${this.constructor.name}.${member}: the part was destroyed` +
          (this.owner.entity ? ` (entity "${this.owner.entity.name}").` : "."),
      );
    }
  }
}

/** A drawing inside a `ContainerComponent`, drawn with a `DrawContext`. */
export class DrawingPart extends VisualPart {
  private readonly _graphics: DisplayGraphics;

  /** @internal Created through {@link PartHost.addDrawing}. */
  constructor(owner: Component, parent: PartList, options: DrawingPartOptions) {
    const graphics = new Graphics();
    super(graphics, owner, parent, options);
    this._graphics = graphics;
    if (options.pivot) {
      writePoint(
        "DrawingPart.constructor",
        "pivot",
        graphics.pivot,
        options.pivot,
      );
    }
    if (options.draw) this.draw(options.draw);
  }

  /** See {@link DrawingPartOptions.pivot}. Each read returns a new object. */
  get pivot(): Vec2Like {
    return readPoint(this._graphics.pivot);
  }

  set pivot(value: Vec2Like) {
    this.assertLive("pivot");
    writePoint("DrawingPart.pivot", "pivot", this._graphics.pivot, value);
  }

  /**
   * Run a drawing callback on this drawing. Shapes accumulate, so a callback
   * that redraws starts with `g.clear()`. Returns this for chaining.
   */
  draw(fn: (g: DrawContext) => void): this {
    this.assertLive("draw");
    fn(this._graphics);
    return this;
  }
}

/** A text inside a `ContainerComponent`. */
export class TextPart extends VisualPart {
  private readonly _text: DisplayText | DisplayBitmapText;
  private _styleOptions: TextStyle | undefined;
  private readonly _bitmap: boolean | undefined;

  /** @internal Created through {@link PartHost.addText}. */
  constructor(owner: Component, parent: PartList, options: TextPartOptions) {
    if (options.resolution !== undefined) {
      assertPositiveNumber(
        "TextPart.constructor",
        "resolution",
        options.resolution,
      );
    }
    const { options: textOptions, bitmap } = buildTextOptions(
      options.text,
      options.style,
      options.bitmap,
      options.resolution,
    );
    const text = bitmap ? new BitmapText(textOptions) : new Text(textOptions);
    super(text, owner, parent, options);
    this._text = text;
    this._bitmap = options.bitmap;
    if (options.style) this._styleOptions = { ...options.style };
    if (options.anchor) {
      writePoint("TextPart.constructor", "anchor", text.anchor, options.anchor);
    }
  }

  /** See {@link TextPartOptions.anchor}. Each read returns a new object. */
  get anchor(): Vec2Like {
    return readPoint(this._text.anchor);
  }

  set anchor(value: Vec2Like) {
    this.assertLive("anchor");
    writePoint("TextPart.anchor", "anchor", this._text.anchor, value);
  }

  /** The string displayed. */
  get content(): string {
    return this._text.text;
  }

  /** Replace the displayed string. */
  setText(value: string): void {
    this.assertLive("setText");
    this._text.text = value;
  }

  /**
   * Replace the style. Unset properties fall back to the engine default, so
   * this is a full replace; {@link mergeStyle} patches.
   */
  setStyle(style: TextStyle): void {
    this.assertLive("setStyle");
    const { options } = buildTextOptions(
      this._text.text,
      style,
      this._bitmap,
      undefined,
    );
    this._text.style = options.style ?? style;
    this._styleOptions = { ...style };
  }

  /** Merge `style` over the style set so far and apply it. */
  mergeStyle(style: TextStyle): void {
    this.setStyle({ ...this._styleOptions, ...style });
  }
}

/** A sprite inside a `ContainerComponent`. */
export class SpritePart extends VisualPart {
  private readonly _sprite: DisplaySprite;

  /** @internal Created through {@link PartHost.addSprite}. */
  constructor(owner: Component, parent: PartList, options: SpritePartOptions) {
    const sprite = Sprite.from(resolveTextureInput(options.texture));
    super(sprite, owner, parent, options);
    this._sprite = sprite;
    if (options.anchor) {
      writePoint(
        "SpritePart.constructor",
        "anchor",
        sprite.anchor,
        options.anchor,
      );
    }
  }

  /** See {@link SpritePartOptions.anchor}. Each read returns a new object. */
  get anchor(): Vec2Like {
    return readPoint(this._sprite.anchor);
  }

  set anchor(value: Vec2Like) {
    this.assertLive("anchor");
    writePoint("SpritePart.anchor", "anchor", this._sprite.anchor, value);
  }

  /** Show another texture. The texture itself is not destroyed with the part. */
  setTexture(texture: TextureRef): void {
    this.assertLive("setTexture");
    this._sprite.texture = resolveTextureInput(texture);
  }
}

/**
 * A group of parts inside a `ContainerComponent`: they move, turn, scale,
 * fade and hide together, like an arm and the hand it holds.
 */
export class GroupPart extends VisualPart implements PartHost {
  private readonly _list: PartList;
  private readonly _container: DisplayContainer;

  /** @internal Created through {@link PartHost.addGroup}. */
  constructor(owner: Component, parent: PartList, options: GroupPartOptions) {
    const container = new Container({ sortableChildren: true });
    super(container, owner, parent, options);
    this._container = container;
    if (options.pivot) {
      writePoint(
        "GroupPart.constructor",
        "pivot",
        container.pivot,
        options.pivot,
      );
    }
    this._list = new PartList(container, owner);
  }

  /** See {@link GroupPartOptions.pivot}. Each read returns a new object. */
  get pivot(): Vec2Like {
    return readPoint(this._container.pivot);
  }

  set pivot(value: Vec2Like) {
    this.assertLive("pivot");
    writePoint("GroupPart.pivot", "pivot", this._container.pivot, value);
  }

  get parts(): readonly VisualPart[] {
    return this._list.parts;
  }

  addDrawing(options: DrawingPartOptions = {}): DrawingPart {
    this.assertLive("addDrawing");
    return this._list.addDrawing(options);
  }

  addText(options: TextPartOptions): TextPart {
    this.assertLive("addText");
    return this._list.addText(options);
  }

  addSprite(options: SpritePartOptions): SpritePart {
    this.assertLive("addSprite");
    return this._list.addSprite(options);
  }

  addGroup(options: GroupPartOptions = {}): GroupPart {
    this.assertLive("addGroup");
    return this._list.addGroup(options);
  }

  clear(): void {
    this._list.clear();
  }

  /** @internal */
  protected override _teardownChildren(): void {
    this._list.clear();
  }
}

/**
 * The parts of one host, in the order they were added, and the Pixi
 * container they draw in.
 * @internal Shared by `ContainerComponent` and {@link GroupPart}.
 */
export class PartList {
  private readonly _parts: VisualPart[] = [];

  constructor(
    private readonly container: DisplayContainer,
    private readonly owner: Component,
  ) {}

  get parts(): readonly VisualPart[] {
    return this._parts;
  }

  addDrawing(options: DrawingPartOptions = {}): DrawingPart {
    return this.adopt(new DrawingPart(this.owner, this, options));
  }

  addText(options: TextPartOptions): TextPart {
    return this.adopt(new TextPart(this.owner, this, options));
  }

  addSprite(options: SpritePartOptions): SpritePart {
    return this.adopt(new SpritePart(this.owner, this, options));
  }

  addGroup(options: GroupPartOptions = {}): GroupPart {
    return this.adopt(new GroupPart(this.owner, this, options));
  }

  clear(): void {
    const parts = this._parts.splice(0);
    for (const part of parts) part._teardown();
  }

  /** Drop a part the game destroyed. */
  _forget(part: VisualPart): void {
    const index = this._parts.indexOf(part);
    if (index !== -1) this._parts.splice(index, 1);
  }

  private adopt<T extends VisualPart>(part: T): T {
    this._parts.push(part);
    this.container.addChild(part._object);
    return part;
  }
}

/** A numeric tint must be a finite colour value of 0 or more. */
function assertTint(context: string, value: ColorValue): void {
  if (typeof value === "number") assertFiniteNumber(context, "tint", value, 0);
}
