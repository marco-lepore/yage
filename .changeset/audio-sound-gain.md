---
"@yagejs/audio": minor
---

Add a gain to a single sound.

- `AudioPlayOptions.gain` takes a linear gain from 0 to 16 (+24 dB), default 1, multiplied with the sound's 0–1 `volume`. It raises one quiet recording without a channel of its own. `play`, `playOnce`, `requestOnce`, `playRandom` and `crossfade` take it; a value outside the range or not finite throws before a sound is created.
- The gain is fixed for the sound's life. `SoundHandle.gain` reads it, and `setVolume`, `fadeTo` and `release` move only the volume. A sound at gain 1 builds the same nodes as before.
- `playOnce` and `requestOnce` check their options on every call, as `play` does, and throw before adding an owner. A call that joined a sound already playing skipped the checks, so an out-of-range option passed silently. A valid call that joins keeps the playing sound's gain, volume and other options.
- `MAX_GAIN` (16) is exported: the largest gain of a sound, a channel or the master output.
