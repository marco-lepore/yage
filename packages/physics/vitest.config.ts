import { defineConfig } from "vitest/config";
import path from "path";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  oxc: {
    // Vitest 4 uses oxc for transforms. YAGE decorators such as @trait use
    // TypeScript's legacy decorator transform.
    decorator: {
      legacy: true,
    },
  },
  resolve: {
    // The same stand-in `physicsTestConfig()` from `@yagejs/physics/testing`
    // gives games: an initialised `@dimforge/rapier2d-compat`, which Node can
    // load. Tests that replace Rapier with fakes still mock this id.
    alias: [
      {
        find: /^@dimforge\/rapier2d$/,
        replacement: path.resolve(__dirname, "src/testing/rapier.ts"),
      },
    ],
  },
  test: {
    passWithNoTests: true,
    coverage: {
      provider: "v8",
    },
  },
});
