---
"@yagejs-addons/synth": minor
---

Add 26 percussion and electronic instruments to the built-in catalogue in
`@yagejs-addons/synth/instruments`:

- Percussion: `snare`, `breakSnare`, `hatClosed`, `hatOpen`, `hatPedal`,
  `crash`, `concertBassDrum`, `woodblock`, `anvil`, `gong`, `heartbeat`,
  `clockTick` and `clockTock`. The woodblock and the anvil sound at fixed
  pitches and report `rootNote` 81 and 84.
- Electronic kit: `punchKick`, `synthTom` (`rootNote` 45, on pitch within
  30 ms of the hit), `scratch`, `riser` and `downlifter`.
- Subtractive voices on `renderSynth`, which follow `frequency`: `sawBass`,
  `acid`, `acidAccent` and `stab`, and the sustained `reese`, `supersaw`,
  `sawPad` and `hoover`, which carry sustain loops that close in phase: the
  reese loop holds four beat cycles and a whole number of its sub's cycles,
  and the pad's and the hoover's pulse-width sweeps complete within the loop.

Each one renders the same samples for a seed on the main thread and in the
worker, and an ESM bundle that imports one keeps only that instrument.
