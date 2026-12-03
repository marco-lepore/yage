---
"@yagejs/renderer": minor
---

**Breaking:** `measureWrappedText` takes the drawn text's `style`, so measuring and drawing agree. `MeasureTextOptions` is now `{ style?, wordWrapWidth?, bitmap? }`: the top-level `fontFamily`, `fontSize` and `lineHeight` options are removed. Move them into `style`:

```ts
import { measureWrappedText } from "@yagejs/renderer";

// before: measureWrappedText(text, { fontFamily: "Inter", fontSize: 16, wordWrapWidth: 200 })
measureWrappedText("Hello", {
  style: { fontFamily: "Inter", fontSize: 16 },
  wordWrapWidth: 200,
});
```

Pass the same `TextStyle` a `TextComponent` or `UIText` takes as `style`, and its weight, slant, letter spacing, stroke, word breaking and white-space handling count in the measured size. `wordWrapWidth` overrides the style's wrap width (`<= 0` measures one line). When it is omitted the text wraps as it draws: when `wordWrap` is on in `style` or the `RendererPlugin` `defaultTextStyle`, at the `wordWrapWidth` either one sets. Before, a `defaultTextStyle` with `wordWrap` on was ignored by the measure.

Measuring the same style again no longer misses Pixi's metrics cache when the style has a `stroke`, `fill` or `dropShadow`.
