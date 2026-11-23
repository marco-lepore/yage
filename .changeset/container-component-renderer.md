---
"@yagejs/renderer": minor
---

Add `ContainerComponent`, a visual made of several parts that one entity moves, sorts, fades and destroys as one.

- A Pixi v8 `Graphics` takes no children and an entity takes one component per class, so a figure with several layers (a body and what it holds, a stamp with lettering, a strip of drawn chunks) had no home on one entity.
- `addDrawing`, `addText`, `addSprite` and `addGroup` return parts (`DrawingPart`, `TextPart`, `SpritePart`, `GroupPart`) with their own `position`, `rotation`, `scale`, `alpha`, `visible`, `tint`, `zIndex` and `blendMode`, plus `setMask`, `onPointer` and `destroy`. Groups nest. No Pixi import is needed.
- The container follows the entity's `Transform`, layer, sort, visual modifiers, masks and effects like the other visuals. Destroying the component destroys every part; using a destroyed part throws.
