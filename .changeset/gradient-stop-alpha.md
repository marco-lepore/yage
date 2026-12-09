---
"@yagejs/renderer": patch
---

Gradient stops with a very small alpha no longer throw, and stop values are validated.

- `linearGradient` and `radialGradient` accept any stop `alpha` from 0 to 1. An alpha above 0 and below 1e-6 used to throw `Unable to convert color rgba(...)`. This also fixed the overlay lighting renderer, which threw every frame while a `LightSource.intensity` was that small.
- Behaviour change: both factories now throw a `RangeError` naming the value before anything is created.
  - A stop's `offset` or `alpha` must be a finite number from 0 to 1, for example `radialGradient: stops[1].alpha must be a finite number from 0 to 1, got 2`. An alpha above 1 or below 0 used to be clamped, and a `NaN` alpha threw an error that did not name the stop.
  - A stop's `color` must be an integer from `0x000000` to `0xffffff`. A larger value used to lose its high bits, so `0x1000000` drew black, and a fractional color was truncated.
  - `start`, `end`, `center` and `outerCenter` must have a finite `x` and `y`, and `innerRadius` and `outerRadius` must be finite numbers of 0 or more, for example `radialGradient: outerRadius must be a finite number ≥ 0, got NaN`. These values used to reach the gradient unchecked.
- Values in range draw the same colors as before.
