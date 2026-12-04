import RAPIER from "@dimforge/rapier2d";

/**
 * Throws an authored error unless Rapier's WebAssembly module is loaded and
 * wired to its JavaScript glue.
 *
 * The probe snapshots an empty world: the snapshot bytes come back through a
 * call from the WebAssembly module into the glue, the path a bundler or test
 * runner breaks when it loads the `.wasm` file without the glue it was built
 * against. Without this check the first physics step that touches that path
 * fails inside the glue, with an error such as
 * `getObject(...).now is not a function`. Called by `PhysicsPlugin.install`.
 */
export function assertRapierReady(): void {
  let reason: string;
  let cause: unknown;
  try {
    const world = new RAPIER.World({ x: 0, y: 0 });
    const snapshot: unknown = world.takeSnapshot();
    world.free();
    if (snapshot instanceof Uint8Array) return;
    reason = "a probe of the module returned no data";
  } catch (error) {
    cause = error;
    reason = error instanceof Error ? error.message : String(error);
  }
  throw new Error(
    `PhysicsPlugin: the Rapier WebAssembly module did not load correctly (${reason}). ` +
      `In a Vite app, add vite-plugin-wasm to vite.config.ts: ` +
      `import wasm from "vite-plugin-wasm" and plugins: [wasm()]. ` +
      `In Vitest, merge physicsTestConfig() from "@yagejs/physics/testing" into vitest.config.ts.`,
    cause === undefined ? undefined : { cause },
  );
}
