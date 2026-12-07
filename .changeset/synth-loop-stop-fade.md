---
"@yagejs-addons/synth": patch
---

A stopped loop removes its channel only once nothing on it sounds any more, as the audio manager counts it. A one-shot played on `loop.channel` now finishes its fade, even when every loop voice was paused and stopped at once, or when the loop's voices were stopped from outside.
