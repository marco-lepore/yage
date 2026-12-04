---
"@yagejs/audio": minor
---

Add an authored gain beside the player's volume.

- `ChannelConfig.gain` and `AudioConfig.master.gain` take a linear gain from 0 to 16 (+24 dB), default 1, multiplied with the 0–1 `volume` and `masterVolume`. A channel without a gain builds the same nodes as before.
- `setChannelGain(name, gain, automation?)` ramps it on the audio clock with the same timing and pause rules as `setChannelVolume`; `getChannelGain(name)` reads it, and `getDiagnostics().channels[i].gain` reports it.
- `dbToGain` and `gainToDb` convert between decibels and linear gain.
- `AudioManager.outputLatency` reports the seconds between the audio clock and the speakers (0 offline).
