---
"@yagejs/ui": minor
"@yagejs/ui-react": minor
---

Lay out floating content and a React `UIRoot` tree under one Yoga column, instead of stacking their top-level elements by hand.

- A float's content and a `UIRoot`'s top-level elements now hang under one column container. Adding, removing, reordering or hiding one marks the column dirty, so the float or tree lays out again through the same Yoga dirty tracking as every other UI tree. The float no longer keeps its own record of what it last stacked.
- A top-level element's `margin` and `alignSelf` now apply within that column; before, they did nothing.
- `FloatingHandle.content` is the UI container that holds a float's elements: build content in it with `addElement` / `removeElement` / `insertElementBefore`. `setContent(element)` replaces everything in `content`.
- Breaking: `layoutFloat` is removed; the overlay lays a float's column out itself. As before, the float keeps each top-level element within the width it lays out at by setting that element's max width.
- React roots and portals render into UI container elements. `useFloating` portals into the float's `content`.
- Suspense hides and shows a waiting subtree through the element's `visible`, so a hidden element leaves the layout, as `display: none` does in React DOM. Showing it again restores the `visible` prop it was rendered with.
