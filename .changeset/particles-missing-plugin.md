---
"@yagejs/particles": patch
---

`ParticleEmitterComponent` logs a development warning, once per engine, when it is first used and `ParticlesPlugin` is not installed. Without the plugin no emitter runs: nothing emits continuously, and burst particles stay where they were spawned and never expire.
