import { defineConfig } from "tsup";
import type { Options } from "tsup";

const isWatch = process.argv.includes("--watch");

// The test-double entry. `npm run build` runs it after the main entry so
// neither build's cleaning removes the other's output; `npm run dev` watches
// it next to the main entry (see tsup.config.ts), where nothing is cleaned.
export const testingOptions: Options = {
  entry: { index: "src/testing/index.ts" },
  outDir: "dist/testing",
  format: ["esm"],
  dts: !isWatch,
  clean: false,
  sourcemap: true,
  target: "es2022",
};

export default defineConfig(testingOptions);
