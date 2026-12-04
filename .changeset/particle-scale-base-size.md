---
"@yagejs/particles": patch
---

Document what `scale` multiplies: the texture's size. A built-in shape is
64×64 px unless its `size` is set (`"line"` 64×8, `"pixel"` 1×1), and a
`texture` keeps its own size, so `scale: 0.25` on a default `"softCircle"`
covers 16×16 px.
