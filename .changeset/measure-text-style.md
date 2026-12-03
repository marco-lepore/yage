---
"@yagejs/renderer": minor
---

`measureWrappedText` takes the drawn text's `style`, so measuring and drawing agree. Pass the same `TextStyle` a `TextComponent` or `UIText` takes as `style`, and its weight, slant, letter spacing, stroke, word breaking, white-space handling and alignment count in the measured size. `fontSize` is now optional (it falls back to `style.fontSize`, then the default style), and when no `wordWrapWidth` option is given the text wraps as it draws: when `wordWrap` is on in `style` or the `RendererPlugin` `defaultTextStyle`, at the `wordWrapWidth` either one sets. Before, a `defaultTextStyle` with `wordWrap` on was ignored by the measure. The existing `fontFamily`, `fontSize`, `lineHeight` and `wordWrapWidth` options keep working and override the style.
