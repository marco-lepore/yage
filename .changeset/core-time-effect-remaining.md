---
"@yagejs/core": minor
---

`TimeEffectHandle` reports its request's `duration` and `remaining` real-time seconds. `duration` is the value passed to `for` or `freezeFor` (`null` for an until-released request); `remaining` ages with the request and reads `0` once the handle is inactive. A countdown ring or buff timer reads them from the handle instead of keeping its own clock.
