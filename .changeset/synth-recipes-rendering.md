---
"@yagejs-addons/synth": minor
---

Add recipes, rendering control, keymaps and reverb impulses.

- `defineRecipe(name, ({ sampleRate, seed, step, family, random }) => samples)`
  on `/render` makes free-form sound effects. Recipe descriptors are part of
  `SynthSound`; `SynthPlugin({ recipes })`, `serveSynthWorker(instruments,
recipes)`, `renderSynthRecipe` and a new last argument of
  `renderSynthSample`, `renderSynthSound`, `synthBuffer` and `parseSynthSound`
  take the recipe set. A throwing recipe is recorded on the error boundary as
  `"Synth recipe renderer"`.
- Plugin entries `{ sound, ... }` gain `steps` and `families` (recipes only),
  `sampleRate` and `priority`; `variants` is now optional. `synthAlias` names
  a take.
- `startup: "background"` lets engine startup continue while sounds render in
  priority order, each alias registering as it finishes;
  `plugin.whenReady(aliases?)` resolves once they are playable. Background
  failures are reported through the error boundary.
- Keymap entries `{ sound, roots, variants }` render a pitched instrument per
  MIDI root; `synthKeymap(alias, roots, variants)` returns the music addon's
  instrument `samples`.
- `renderReverbImpulse(spec, sampleRate, seed)` and `impulseBuffer`, plus a
  plugin entry `{ impulse, seed }` rendered at the audio context's sample rate.

Behaviour changes: alias collisions and invalid entry options now throw from
the `SynthPlugin` constructor instead of from `install`. The plugin
`sampleRate` must be 8000–96000. When a worker fails part-way, the samples it
already returned are kept and only the rest render on the main thread.
