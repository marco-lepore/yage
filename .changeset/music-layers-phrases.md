---
"@yagejs-addons/music": minor
---

Layers that come in on the beat, phrases, the song's key and the heard position.

- Layers and tracks accept `on`/`off` thresholds with hysteresis, `fadeIn` and `fadeOut` in beats, and `move: "beat" | "fade"`. Such a layer reads its parameter on each beat (whole quarter notes from the song start) and comes in, leaves or moves from that beat, so a value hovering at a threshold does not flicker it.
- `player.phrase(notes, { grid, channel?, duck?, instruments?, bpm?, harmony? })` plays a stinger on the song's grid, at its tempo. `notes` may be a function of the harmony and seconds per beat at the phrase start. With no song playing it uses the given bpm and harmony. `duck` lowers the song through `audio.duck` while the phrase sounds.
- Harmony entries may carry `root` and `key` pitch classes; `player.keyAt(time?)` reports the key.
- `player.position(time?, { audible: true })` reports the position the player hears, `audio.outputLatency` seconds earlier, also while paused.
- `player.stopPhrases()` stops every phrase; `MusicComponent` stops its phrases on disable and destroy. `stop()` leaves phrases sounding.
