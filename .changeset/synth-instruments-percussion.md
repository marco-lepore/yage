---
"@yagejs-addons/synth": minor
---

Add 26 percussion and electronic instruments to the built-in catalogue in
`@yagejs-addons/synth/instruments`, which now holds 52:

- Percussion: `snare`, `breakSnare`, `hatClosed`, `hatOpen`, `hatPedal`,
  `crash`, `bigDrum`, `woodblock`, `anvil`, `gong`, `heartbeat`, `clockTick`
  and `clockTock`. The woodblock and the anvil sound at fixed pitches and
  report `rootNote` 81 and 84.
- Electronic kit: `punchKick`, `synthTom` (`rootNote` 45), `scratch`, `riser`
  and `downlifter`.
- Subtractive voices on `renderSynth`, which follow `frequency`: `sawBass`,
  `acid`, `acidAccent` and `stab`, and the sustained `reese`, `supersaw`,
  `sawPad` and `hoover`, which carry seamless sustain loops.

Each one renders the same samples for a seed on the main thread and in the
worker, and an ESM bundle that imports one keeps only that instrument.
