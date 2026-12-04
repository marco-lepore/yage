---
"@yagejs/audio": minor
---

Add insert chains of filters and compressors to channels and the master output.

- `ChannelConfig.inserts` and `AudioConfig.master.inserts` take `filter` inserts (lowpass, highpass, bandpass, peaking, lowshelf, highshelf, notch) and `compressor` inserts, in signal order before the volume. A channel without inserts builds the same nodes as before.
- A compressor cancels the browser's automatic makeup gain, so sound below the threshold passes at unity; `makeupDb` adds explicit makeup. A limiter is a compressor with a high ratio, no knee and a fast attack.
- `setInsert(channel, id, values, automation?)` and `setMasterInsert(id, values, automation?)` ramp filter settings on the audio clock and step compressor settings. A paused channel holds the change until it resumes.
- Every insert setting is validated when the channel is created or changed, with an authored error before any node is created.
- `getDiagnostics()` lists each channel's inserts and a new `master` entry (volume, gain, inserts), with a compressor's current gain reduction.
- `renderAudio` renders configured inserts like live audio.
