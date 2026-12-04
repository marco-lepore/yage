/**
 * Stands in for `@dimforge/rapier2d` under Vitest, through the alias
 * {@link physicsTestConfig} sets up. Node cannot load Rapier's `.wasm` ES
 * module import, so this module exports `@dimforge/rapier2d-compat` (the same
 * library and version, with the WebAssembly inlined) after initialising it.
 */
import RAPIER from "@dimforge/rapier2d-compat";

await RAPIER.init();

export default RAPIER;
