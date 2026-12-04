import { defineConfig } from "tsup";
import type { Options } from "tsup";
import { testingOptions } from "./tsup.testing.config.js";

const isWatch = process.argv.includes("--watch");

const mainOptions: Options = {
  entry: ["src/index.ts", "src/api.ts"],
  format: ["esm", "cjs"],
  dts: !isWatch,
  clean: !isWatch,
  sourcemap: true,
  keepNames: true,
  target: "es2022",
};

// Watch mode cleans nothing and emits no declarations, so the Vitest entry can
// build alongside the main entries. A full build runs it afterwards instead
// (the build script), because cleaning would race with its output.
export default defineConfig(
  isWatch ? [mainOptions, testingOptions] : mainOptions,
);
