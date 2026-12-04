---
"@yagejs/audio": minor
---

Add seeded picks and checkpoints to `renderAudio`.

- `OfflineAudioOptions.random` sets the random service `playRandom` uses in the render, so a seeded service renders the same picks every time.
- `checkpoints` and `onCheckpoint(audio, time)` pause the render at the listed audio times and call back, so `stop()`, `release()` and other calls that act now take effect there. A render pauses only on 128-sample block boundaries, so each checkpoint runs at the first boundary at or after its time, which `currentTime` reports. Checkpoints out of order, on the same boundary, or past the end of the render throw before rendering; a throw in `onCheckpoint` rejects the render.
- The manager is disposed when the plan throws, too.
- The docs now say that a render plan runs at audio time 0, so `stop()` without a time in the plan silences the sound from the first sample.
