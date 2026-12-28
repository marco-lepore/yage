import { defineConfig } from "tsup";
const isWatch = process.argv.includes("--watch");
export default defineConfig({
  entry: {
    index: "src/index.ts",
    "http/client": "src/http/client.ts",
    "http/server": "src/http/server.ts",
    postgres: "src/postgres.ts",
    realtime: "src/realtime.ts",
    "realtime/client": "src/realtime/client.ts",
    "realtime/server": "src/realtime/server.ts",
  },
  splitting: true,
  format: ["esm", "cjs"],
  dts: !isWatch,
  clean: !isWatch,
  sourcemap: true,
  keepNames: true,
  target: "es2022",
});
