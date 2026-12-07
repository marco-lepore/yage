---
"@yagejs-addons/synth": patch
---

A stopped loop removes its channel only once nothing on it sounds any more, as the audio manager counts it. A one-shot played on `loop.channel` now finishes its fade, even when every loop voice was paused and stopped at once, or when the loop's voices were stopped from outside. The channel is removed at the latest when the stop's fade ends, so a sound paused on its own or played on the channel after the stop no longer holds it. `stop()` and `LoopSound` disable and destroy also work after the loop's voices were stopped from outside, fading out what still sounds on the channel.
