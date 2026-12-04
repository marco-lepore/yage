import { defineConfig, mergeConfig } from "vitest/config";
import { physicsTestConfig } from "@yagejs/physics/testing";

// physicsTestConfig() runs the real Rapier module (the compat build) in Node.
export default mergeConfig(
  defineConfig({
    oxc: {
      // Vitest 4 uses oxc for transforms. YAGE decorators such as @trait use
      // TypeScript's legacy decorator transform.
      decorator: {
        legacy: true,
      },
    },
    test: {
      coverage: {
        provider: "v8",
      },
    },
  }),
  physicsTestConfig(),
);
