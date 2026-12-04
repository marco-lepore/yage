---
"@yagejs/core": minor
"@yagejs/renderer": minor
"@yagejs/ui": minor
"@yagejs/ui-react": patch
---

Draw text in a font face that loads after the text was first drawn, and load CSS-declared faces before the first frame.

- Canvas text no longer stays in the fallback face for good when its face finishes loading later. Every canvas text whose `fontFamily` names the loaded face is measured and drawn again at its new size: `TextComponent`, `UIText`, a `UICheckbox` label, and the texts in render-target sources (those targets redraw). Text first measured in the fallback is no longer cut off at the fallback's size.
- `SplitTextComponent` and `UISplitText` split again when their face loads, which replaces their segments. A truncated `UIText` is cut again from its full string. UI on a dormant entity and floats in a paused scene are updated too, once per font load.
- New `fonts:loaded` engine event (`{ families: readonly string[] }`, unquoted and lower case), emitted after the redraw, and `fontFamilyNames(fontFamily)` to compare a style's families with it. Code that sizes things from its own measurement (`measureWrappedText`) measures again on it; `measureWrappedText` no longer returns a measurement cached before the face loaded.
- New `RendererConfig.fonts: { family, weight?, style? }[]`: the renderer loads each face (for example one an `@fontsource` stylesheet declares) and `engine.start()` waits for them for at most 3 seconds. A face that fails to load, that no `@font-face` rule declares, or that is still loading after 3 seconds logs a dev warning and the engine starts anyway. `weight` is a number from 1 to 1000 or a `TextStyle` `fontWeight`, `style` a `TextStyle` `fontStyle`; any other value, or an empty family, throws when the plugin is constructed, naming `fonts[i]` and the field. Ignored where the page has no `document.fonts`.
- Floating UI: `FloatingHandle.setLayout(fn)` and `invalidateLayout()` are removed. `setElements(get)` names the elements a float shows (for content built inside its `container`), and the overlay lays a float out again whenever its content changes: an element shown, hidden, added, removed or reordered, or a text whose font loaded while a tooltip was open. `useFloating` uses `setElements`.
