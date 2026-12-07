---
"@yagejs-addons/synth": minor
---

Add ten acoustic instruments to the built-in catalogue in `@yagejs-addons/synth/instruments`, which now holds 36.

- Sustained, with a sustain loop: `accordion`, `fiddle`, `lowString` (a cello or bass section), `mutedTrumpet`, `theatreOrgan` and `whistle`.
- Struck, ringing out: `piano` (over `renderPiano`), `glockenspiel`, `musicBox` and `toyPiano`.
- Each is a `defineInstrument` definition, so it takes the same `frequency`, `seed` and `volume` options with the same checks, works in `SynthPlugin`, a worker and music tracks, and renders the same samples for a seed on the main thread and in the worker. Every partial and filter stays below 0.45 × the sample rate.
- An ESM bundle keeps only the instruments it imports by name.
