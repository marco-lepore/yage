---
"@yagejs/ui": minor
"@yagejs/ui-react": minor
---

Lay out an anchored `UIRoot` tree and an anchored `UISurface` root panel in a box the size of the viewport.

- With `positioning: "anchor"` (the default for both), the tree hangs in a column the size of `renderer.virtualSize`. Top-level percentage sizes now resolve against the screen: `<Panel width="100%" height="100%">`, a top-level `<ZStack>` and a `UISurface` with `width: "100%"` cover it, where before they collapsed to their content. A `position: "absolute"` top-level element is placed against the screen.
- A top-level element's `margin`, `alignSelf` (`"flex-end"`, `"stretch"`) and `flexGrow` also resolve against the screen, and a top-level text with no width wraps at the screen width instead of not wrapping.
- `anchor` places the tree inside that box through Yoga alignment. A single top-level element, or a surface's root panel, sits where it did before at its natural size. `offset` moves the box, so a `UISurface` root panel's own position is now relative to it.
- Breaking: a `UIRoot` tree with several top-level elements and an anchor other than the left edge aligns each element to the anchor's side on its own. Before, they shared a left edge inside a box anchored as a whole. With `Anchor.Center`, each element is now centred. Wrap them in one `<Panel>` to keep a shared edge.
- `positioning: "transform"` is unchanged: the tree shrinks to its content and `anchor` is the pivot on it.
