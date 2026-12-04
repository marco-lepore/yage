import { Container } from "pixi.js";
import type { DisplayContainer } from "@yagejs/renderer";
import type { Node as YogaNode } from "yoga-layout";
import { Align, Display, FlexDirection, Justify } from "yoga-layout";
import { Anchor } from "../types.js";
import type { UIContainerElement, UIElement } from "../types.js";
import { UIElementBase } from "../UIElementBase.js";
import { createYogaNode } from "../yoga-helpers.js";
import { addChild, insertChildBefore, removeChild } from "./child-list.js";
import { placeElement } from "./element-transform.js";
import {
  attachChildToTree,
  attachChildrenToTree,
  detachChildFromTree,
} from "./tree-context.js";
import type { UITreeContext } from "./tree-context.js";

/** Where a stack anchored at each `Anchor` sits vertically in its box. */
const VERTICAL: Record<Anchor, Justify> = {
  [Anchor.TopLeft]: Justify.FlexStart,
  [Anchor.TopCenter]: Justify.FlexStart,
  [Anchor.TopRight]: Justify.FlexStart,
  [Anchor.CenterLeft]: Justify.Center,
  [Anchor.Center]: Justify.Center,
  [Anchor.CenterRight]: Justify.Center,
  [Anchor.BottomLeft]: Justify.FlexEnd,
  [Anchor.BottomCenter]: Justify.FlexEnd,
  [Anchor.BottomRight]: Justify.FlexEnd,
};

/** Where each child of a stack anchored at each `Anchor` sits horizontally. */
const HORIZONTAL: Record<Anchor, Align> = {
  [Anchor.TopLeft]: Align.FlexStart,
  [Anchor.TopCenter]: Align.Center,
  [Anchor.TopRight]: Align.FlexEnd,
  [Anchor.CenterLeft]: Align.FlexStart,
  [Anchor.Center]: Align.Center,
  [Anchor.CenterRight]: Align.FlexEnd,
  [Anchor.BottomLeft]: Align.FlexStart,
  [Anchor.BottomCenter]: Align.Center,
  [Anchor.BottomRight]: Align.FlexEnd,
};

/**
 * The invisible container at the top of a UI tree that has no panel of its
 * own: a float's content and a React `UIRoot`'s top-level elements. It stacks
 * its children in a column, each at its natural width, and adds nothing else:
 * no background, no hit area, no focus. Because the children hang under one
 * Yoga node, adding, removing, reordering or hiding one marks that node dirty,
 * the same signal every other UI tree is laid out from.
 * @internal
 */
export class UIColumnRoot extends UIElementBase implements UIContainerElement {
  readonly displayObject: DisplayContainer = new Container();
  readonly yogaNode: YogaNode = createYogaNode();
  private readonly _children: UIElement[] = [];
  private _treeContext: UITreeContext | undefined;
  private _destroyed = false;
  private readonly _capChildren: boolean;

  /**
   * With `capChildren`, the width passed to {@link layout} also caps each
   * shown child, so an element with a width of its own stays within it. The
   * column then owns its children's max width: a float's content. Without
   * it, the children keep their own max width: a `UIRoot` tree.
   */
  constructor(options: { capChildren?: boolean } = {}) {
    super();
    this._capChildren = options.capChildren ?? false;
    this.yogaNode.setFlexDirection(FlexDirection.Column);
    this.yogaNode.setAlignItems(Align.FlexStart);
  }

  get children(): readonly UIElement[] {
    return this._children;
  }

  get visible(): boolean {
    return this.displayObject.visible;
  }

  set visible(value: boolean) {
    this.displayObject.visible = value;
    this.yogaNode.setDisplay(value ? Display.Flex : Display.None);
  }

  addElement(child: UIElement): void {
    addChild(this.owner(), child, "UIColumnRoot.addElement");
    attachChildToTree(child, this._treeContext);
  }

  insertElementBefore(child: UIElement, before: UIElement): void {
    insertChildBefore(
      this.owner(),
      child,
      before,
      "UIColumnRoot.insertElementBefore",
    );
    attachChildToTree(child, this._treeContext);
  }

  removeElement(child: UIElement): void {
    if (removeChild(this.owner(), child)) detachChildFromTree(child);
  }

  /**
   * Give the column a fixed box, `width × height`, with its children stacked
   * at `anchor` inside it, or (`null`) let it shrink to its content with the
   * children at the top left, the default. In a fixed box, a child's
   * percentage sizes and absolute position resolve against that box.
   */
  setBox(box: { width: number; height: number; anchor: Anchor } | null): void {
    const node = this.yogaNode;
    if (box === null) {
      node.setWidth(undefined);
      node.setHeight(undefined);
      node.setJustifyContent(Justify.FlexStart);
      node.setAlignItems(Align.FlexStart);
      return;
    }
    node.setWidth(box.width);
    node.setHeight(box.height);
    node.setJustifyContent(VERTICAL[box.anchor]);
    node.setAlignItems(HORIZONTAL[box.anchor]);
  }

  /**
   * Lay the column out shrink-to-content, at most `maxWidth` wide when one is
   * given (a text without a width of its own wraps to it), and place every
   * shown child. Returns the column's size.
   */
  layout(maxWidth?: number): { width: number; height: number } {
    const cap =
      maxWidth === undefined || !Number.isFinite(maxWidth)
        ? undefined
        : maxWidth;
    this.yogaNode.setMaxWidth(cap);
    if (this._capChildren) {
      // Yoga lets a child with a width of its own overflow its parent, and
      // the column would then report less than it draws.
      for (const child of this._children) {
        if (child.displayObject.visible) child.yogaNode.setMaxWidth(cap);
      }
    }
    this.yogaNode.calculateLayout(undefined, undefined);
    this.applyLayout();
    return {
      width: this.yogaNode.getComputedWidth(),
      height: this.yogaNode.getComputedHeight(),
    };
  }

  applyLayout(): void {
    for (const child of this._children) {
      // A hidden child has no layout box (zero sizes); laying it out would,
      // for one, clamp a scroll view's offset to zero.
      if (!child.displayObject.visible) continue;
      placeElement(
        child,
        child.yogaNode.getComputedLeft(),
        child.yogaNode.getComputedTop(),
      );
      child.applyLayout?.();
    }
  }

  update(): void {
    // No props: the column is configured by its owner.
  }

  /** @internal */
  _attachToTree(context: UITreeContext): void {
    this._treeContext = context;
    attachChildrenToTree(this._children, context);
  }

  /** @internal */
  _detachFromTree(): void {
    if (this._treeContext === undefined) return;
    this._treeContext = undefined;
    for (const child of this._children) detachChildFromTree(child);
  }

  /** Destroys every child, then the column. Idempotent. */
  destroy(): void {
    if (this._destroyed) return;
    this._destroyed = true;
    this._detachFromTree();
    for (const child of this._children) child.destroy();
    this._children.length = 0;
    this.yogaNode.free();
    this.displayObject.destroy();
  }

  private owner(): {
    children: UIElement[];
    container: DisplayContainer;
    yogaNode: YogaNode;
  } {
    return {
      children: this._children,
      container: this.displayObject,
      yogaNode: this.yogaNode,
    };
  }
}
