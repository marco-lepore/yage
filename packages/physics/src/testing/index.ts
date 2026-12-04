/**
 * Vitest support for games that use `@yagejs/physics`.
 *
 * ```ts
 * // vitest.config.ts
 * import { defineConfig, mergeConfig } from "vitest/config";
 * import { physicsTestConfig } from "@yagejs/physics/testing";
 *
 * export default mergeConfig(defineConfig({}), physicsTestConfig());
 * ```
 */

import { fileURLToPath } from "node:url";

/** Config fragment returned by {@link physicsTestConfig}. */
export interface PhysicsTestConfig {
  resolve: {
    alias: { find: RegExp; replacement: string }[];
  };
  test: {
    server: {
      deps: {
        inline: RegExp[];
      };
    };
  };
}

/**
 * Vitest config that runs real Rapier physics in Node. Merge it into the
 * game's `vitest.config.ts` with `mergeConfig`. It needs
 * `@dimforge/rapier2d-compat` installed as a dev dependency, at the version
 * `@yagejs/physics` uses.
 *
 * - Resolves `@dimforge/rapier2d` to an initialised `@dimforge/rapier2d-compat`,
 *   the same Rapier with its WebAssembly inlined, which Node can load.
 * - Lets Vitest process the `@yagejs/*` and `@yagejs-addons/*` packages, so
 *   their imports of `@dimforge/rapier2d` reach that module.
 */
export function physicsTestConfig(): PhysicsTestConfig {
  return {
    resolve: {
      alias: [
        {
          find: /^@dimforge\/rapier2d$/,
          replacement: rapierModulePath(),
        },
      ],
    },
    test: {
      server: {
        deps: {
          inline: [/[\\/]@yagejs(-addons)?[\\/]/],
        },
      },
    },
  };
}

function rapierModulePath(): string {
  return fileURLToPath(new URL("./rapier.js", import.meta.url));
}
