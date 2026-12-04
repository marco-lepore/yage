---
"@yagejs/effects": patch
---

Every preset now renders at the renderer's resolution (`resolution: "inherit"` on each filter it builds). Pixi's filter default is resolution 1, so on a 2x screen the presets drew their target at half density: a scene-scope `colorGrade`, `crt` or `vignette` softened the whole scene, and `glow` or `outline` softened the sprite they decorate. Pixi's global filter default is unchanged, so a filter the game builds itself still renders at resolution 1 unless it passes `resolution: "inherit"`; the effects reference says how. Each pass of a preset now draws `devicePixelRatio²` as many pixels as before (four times on a 2x screen), which shows most on scene-scope `bloom`, `godRay` and `crt`.
