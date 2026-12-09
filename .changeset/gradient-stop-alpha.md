---
"@yagejs/renderer": patch
---

Gradient stops with a very small alpha no longer throw, and stop values are validated.

- `linearGradient` and `radialGradient` accept any stop `alpha` from 0 to 1. An alpha above 0 and below 1e-6 used to throw `Unable to convert color rgba(...)`. This also fixed the overlay lighting renderer, which threw every frame while a `LightSource.intensity` was that small.
- Behaviour change: both factories now throw a `RangeError` naming the stop when an `offset` or `alpha` is not a finite number from 0 to 1, or a `color` is not an integer from `0x000000` to `0xffffff`, for example `radialGradient: stops[1].alpha must be a finite number from 0 to 1, got 2`. Nothing is created. An alpha above 1 or below 0 used to be clamped, and a `NaN` alpha threw an error that did not name the stop.
- Stops in range draw the same colors as before.
