---
"@yagejs/renderer": minor
"@yagejs/ui": minor
"@yagejs/ui-react": minor
---

`UIText`, string button labels and their React components accept `fit` to size the text to its layout box. Choose a minimum and preferred size, optionally limit the number of lines, and read `UIText.fitResult` to check for overflow. Combine with `truncate` to shorten a one-line label only after it reaches the minimum. With or without fitting, truncation now stops at an explicit line break and preserves grapheme boundaries. Ellipsis marks an omitted second line even in a wide slot.
