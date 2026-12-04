---
"@yagejs/audio": minor
---

Add seeded picks and checkpoints to `renderAudio`.

- `OfflineAudioOptions.random` sets the random service `playRandom` uses in the render, so a seeded service renders the same picks every time.
- `checkpoints` and `onCheckpoint(audio, time)` pause the render at the listed audio times and call back with `currentTime` at that time, so `stop()`, `release()` and other calls that act now take effect there. Invalid checkpoints throw before rendering; a throw in `onCheckpoint` rejects the render.
- The docs now say that a render plan runs at audio time 0, so `stop()` without a time in the plan silences the sound from the first sample.
