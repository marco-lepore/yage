---
"@yagejs/renderer": minor
"@yagejs/ui": minor
"@yagejs/ui-react": patch
---

Draw text in a face that loads after the text was first drawn, and load CSS-declared faces before the first frame.

- Canvas text no longer stays in the fallback face for good when its face finishes loading later. The renderer listens for `document.fonts` `loadingdone` and re-measures and redraws every canvas `Text` in the scene trees and in render-target sources whose `fontFamily` names the loaded face; a render target holding one is invalidated. Text first measured in the fallback is no longer cut off at the fallback's size.
- `UIText` runs its layout again when its face loads, and a truncated string is cut again from its full source.
- A floating element (tooltip, popover, `useFloating` content) lays out again when an element of its content has a layout change pending, such as a `UIText` whose face loaded while it was open. `FloatingHandle.setLayout(fn, elements?)` takes the elements a custom layout callback lays out so the overlay sees their changes; `useFloating` passes its portaled roots.
- New `RendererConfig.fonts: { family, weight?, style? }[]`: the renderer loads each face (for example one an `@fontsource` stylesheet declares) and its install waits for them, so the first frame draws in them. A face that fails to load, or that no `@font-face` rule declares, logs a dev warning and the engine starts anyway. A malformed entry (empty family, a weight that is not a number from 1 to 1000 or `normal`/`bold`/`bolder`/`lighter`, a style that is not `normal`/`italic`/`oblique`/`oblique <angle>deg`) throws when the plugin is constructed, naming `fonts[i]` and the field. Ignored where the page has no `document.fonts`.
- Split texts redraw their glyphs but keep their positions; call `resplit()` after the face loads.
