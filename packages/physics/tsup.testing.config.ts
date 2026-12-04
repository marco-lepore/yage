import { defineConfig } from "tsup";

// The Vitest entry, built after the main entries (see the build script) so
// neither build's cleaning removes the other's output. ESM only: the Rapier
// stand-in initialises with a top-level await, which CommonJS cannot express,
// and a Vitest config loads ES modules.
export default defineConfig({
  entry: {
    index: "src/testing/index.ts",
    rapier: "src/testing/rapier.ts",
  },
  outDir: "dist/testing",
  format: ["esm"],
  dts: { entry: { index: "src/testing/index.ts" } },
  clean: false,
  sourcemap: true,
  target: "es2022",
  external: ["@dimforge/rapier2d-compat"],
});
