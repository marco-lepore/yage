import { defineConfig } from "tsup";
import type { Options } from "tsup";

const isWatch = process.argv.includes("--watch");

// The Vitest entry. `npm run build` runs it after the main entries so neither
// build's cleaning removes the other's output; `npm run dev` watches it next
// to them (see tsup.config.ts), where nothing is cleaned. ESM only: the Rapier
// stand-in initialises with a top-level await, which CommonJS cannot express.
export const testingOptions: Options = {
  entry: {
    index: "src/testing/index.ts",
    rapier: "src/testing/rapier.ts",
  },
  outDir: "dist/testing",
  format: ["esm"],
  dts: isWatch ? false : { entry: { index: "src/testing/index.ts" } },
  clean: false,
  sourcemap: true,
  target: "es2022",
  external: ["@dimforge/rapier2d-compat"],
};

export default defineConfig(testingOptions);
