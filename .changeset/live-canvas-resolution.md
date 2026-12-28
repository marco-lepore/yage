---
"@yagejs/renderer": minor
---

Change pixel density during play with `renderer.setResolution(1)` or follow the display again with `renderer.setResolution("auto")`. Read `renderer.resolution` for the current value. Render targets that follow density changes now retain their requested size across a round trip through fractional density.
