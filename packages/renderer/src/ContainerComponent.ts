import type { Vec2Like } from "@yagejs/core";
import { Container } from "pixi.js";
import { readPoint, writePoint } from "./internal/point.js";
import {
  PartList,
  type DrawingPart,
  type DrawingPartOptions,
  type GroupPart,
  type GroupPartOptions,
  type PartHost,
  type SpritePart,
  type SpritePartOptions,
  type TextPart,
  type TextPartOptions,
  type VisualPart,
} from "./ContainerParts.js";
import type { DisplayContainer } from "./public-types.js";
import {
  VisualComponent,
  type VisualComponentOptions,
} from "./VisualComponent.js";

/** Options for creating a ContainerComponent. */
export interface ContainerComponentOptions extends VisualComponentOptions {
  /**
   * The point of the container that sits on the entity position, in the
   * container's own pixels. Rotation and scale turn the whole container
   * about it. Default `{ x: 0, y: 0 }`.
   */
  pivot?: Vec2Like;
}

/**
 * A visual made of several parts — drawings, texts, sprites and groups of
 * them — that one entity moves, sorts, fades and destroys as one. Use it
 * where a single `GraphicsComponent` is not enough: a figure and what it
 * holds, a stamp with lettering, a facade with instruments, a strip of drawn
 * chunks. An entity takes one visual component of each class, and a drawing
 * takes no children, so several layers of one figure belong here.
 *
 * The container is driven by the entity's `Transform`, its layer, the visual
 * modifiers, masks and effects like any other visual. Each part has its own
 * `position`, `rotation`, `scale`, `alpha`, `visible`, `tint` and `zIndex`,
 * relative to the container. Parts are destroyed with the component.
 *
 * ```ts
 * const figure = entity.add(new ContainerComponent({ layer: "world" }));
 * const body = figure.addDrawing({ draw: (g) => g.circle(0, 0, 12).fill(0x335577) });
 * const arm = figure.addGroup({ position: { x: 10, y: -4 } });
 * arm.addDrawing({ draw: (g) => g.rect(0, -2, 14, 4).fill(0x335577) });
 * const lantern = arm.addSprite({ texture: "lantern", position: { x: 14, y: 0 }, anchor: { x: 0.5, y: 0 } });
 * arm.rotation = 0.3; // the lantern swings with the arm
 * ```
 */
export class ContainerComponent extends VisualComponent implements PartHost {
  private readonly _container: DisplayContainer;
  private readonly _list: PartList;

  constructor(options?: ContainerComponentOptions) {
    super(options?.layer);
    this._container = new Container({ sortableChildren: true });
    if (options?.pivot) {
      writePoint(
        "ContainerComponent.constructor",
        "pivot",
        this._container.pivot,
        options.pivot,
      );
    }
    this._list = new PartList(this._container, this);
    if (options) this.applyVisualOptions(options);
  }

  /**
   * The Pixi object this component draws with. Change the visual through the
   * component and its parts; see {@link VisualComponent.renderObject}.
   */
  get renderObject(): DisplayContainer {
    return this._container;
  }

  /**
   * The point of the container that sits on the entity position, in its own
   * pixels. Each read returns a new object; a non-finite coordinate throws.
   */
  get pivot(): Vec2Like {
    return readPoint(this._container.pivot);
  }

  set pivot(value: Vec2Like) {
    writePoint(
      "ContainerComponent.pivot",
      "pivot",
      this._container.pivot,
      value,
    );
  }

  /** The parts added directly to the container and not destroyed yet. */
  get parts(): readonly VisualPart[] {
    return this._list.parts;
  }

  /** Add a drawing: shapes drawn with a `DrawContext`. */
  addDrawing(options?: DrawingPartOptions): DrawingPart {
    return this._list.addDrawing(options);
  }

  /** Add a line of text. */
  addText(options: TextPartOptions): TextPart {
    return this._list.addText(options);
  }

  /** Add a sprite showing a texture. */
  addSprite(options: SpritePartOptions): SpritePart {
    return this._list.addSprite(options);
  }

  /** Add a group: its parts move, turn, scale, fade and hide together. */
  addGroup(options?: GroupPartOptions): GroupPart {
    return this._list.addGroup(options);
  }

  /** Destroy every part. The container stays, empty. */
  clear(): void {
    this._list.clear();
  }

  override onDestroy(): void {
    this._list.clear();
    super.onDestroy();
  }
}
