---
"@yagejs/physics": minor
---

`PhysicsPlugin` checks at install that Rapier's WebAssembly module loaded correctly, and throws `PhysicsPlugin: the Rapier WebAssembly module did not load correctly (<cause>)` naming `vite-plugin-wasm` (Vite) and `physicsTestConfig()` (Vitest), with the original error as `cause`. Before, the module loaded and the first physics step with contacts failed inside Rapier's glue code with `getObject(...).now is not a function`. A setup that hit that failure now fails at `engine.start()` instead.

New `@yagejs/physics/testing` entry: `physicsTestConfig()` returns a Vitest config fragment that resolves `@dimforge/rapier2d` to an initialised `@dimforge/rapier2d-compat` and inlines the `@yagejs/*` and `@yagejs-addons/*` packages, so tests run real Rapier physics without mocking it. `@dimforge/rapier2d-compat` is a new optional peer dependency, installed by games that use the entry.
