---
"@yagejs/renderer": patch
---

A `fontFamily` array passed to `TextComponent`, `SplitTextComponent`, `UIText`, `measureWrappedText` or a `defaultTextStyle` is no longer rewritten. Pixi quotes the entries of the array it is given in place when it builds the canvas font string, so a game's `["Inter Display", "sans-serif"]` turned into `['"Inter Display"', "sans-serif"]`. The renderer now hands Pixi a copy.
