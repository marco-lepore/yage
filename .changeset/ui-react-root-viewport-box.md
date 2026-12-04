---
"@yagejs/ui": minor
"@yagejs/ui-react": minor
---

Give an anchored `UIRoot`'s React tree the viewport as its box.

- With `positioning: "anchor"` (the default), the tree's top-level column is the viewport (`renderer.virtualSize`). A top-level element's percentage sizes now resolve against the screen: `<Panel width="100%" height="100%">` and a top-level `<ZStack>` cover it, where before they collapsed to their content. A `position="absolute"` top-level element is placed against the screen instead of against the other top-level elements.
- `anchor` now places the stack of top-level elements inside that box through Yoga alignment. A single top-level element sits where it did before, at its natural size.
- Breaking: a tree with several top-level elements and an anchor other than the left edge aligns each element to the anchor's side on its own. Before, they shared a left edge inside a box anchored as a whole. With `Anchor.Center`, each element is now centred. Wrap them in one `<Panel>` to keep a shared edge.
- `positioning: "transform"` is unchanged: the tree shrinks to its content and `anchor` is the pivot on it.
