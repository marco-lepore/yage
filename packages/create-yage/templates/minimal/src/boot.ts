import { Engine, InspectorPlugin, type Plugin } from "@yagejs/core";
import { RendererPlugin } from "@yagejs/renderer";
import { SavePlugin, createSave, type SaveAdapter } from "@yagejs/save";
import { MainScene } from "./scenes/MainScene";

// Optional plugins. Install the package, then uncomment its import here
// and its engine.use call in boot().

// npm install @yagejs/physics vite-plugin-wasm
// In vite.config.ts, add `import wasm from "vite-plugin-wasm"` and put
// `wasm()` in the plugins array.
// import { PhysicsPlugin } from "@yagejs/physics";

// npm install @yagejs/input
// import { InputPlugin } from "@yagejs/input";

// npm install @yagejs/audio
// import { AudioPlugin } from "@yagejs/audio";

// npm install @yagejs/debug
// import { DebugPlugin } from "@yagejs/debug";

export interface BootOptions {
  /**
   * The host adapters this build runs with. The browser entry passes none;
   * a desktop or mobile entry passes its own.
   */
  readonly hostPlugins: readonly Plugin[];
  /**
   * Where saves are kept: browser storage for the browser entry, files in
   * the app's data directory for a desktop or mobile entry.
   */
  readonly saveAdapter: SaveAdapter;
}

/**
 * Create the engine, register the plugins and push the first scene. Every
 * target's entry file calls this; nothing here depends on where the game
 * runs.
 */
export async function boot(options: BootOptions): Promise<Engine> {
  const debug = import.meta.env.DEV;
  const engine = new Engine({ debug });

  // First, so the rest of the engine can read what the host reports.
  for (const plugin of options.hostPlugins) engine.use(plugin);

  // Expose window.__yage__.inspector in development. The optional
  // DebugPlugin reuses this Inspector.
  if (debug) engine.use(new InspectorPlugin());

  engine.use(
    new RendererPlugin({
      width: 800,
      height: 600,
      backgroundColor: 0x0f172a,
      container: document.getElementById("game")!,
    }),
  );

  // A component reads and writes saves through this.use(SaveServiceKey).
  engine.use(
    new SavePlugin({ save: createSave({ adapter: options.saveAdapter }) }),
  );

  // Uncomment the calls for the optional plugins you imported above.
  // engine.use(new PhysicsPlugin({ gravity: { x: 0, y: 980 } }));

  // engine.use(new InputPlugin({
  //   actions: {
  //     left: ["KeyA", "ArrowLeft"],
  //     right: ["KeyD", "ArrowRight"],
  //     jump: ["Space"],
  //   },
  //   preventDefaultKeys: ["Space"],
  // }));

  // engine.use(new AudioPlugin());

  // if (debug) engine.use(new DebugPlugin());

  await engine.start();
  await engine.scenes.push(new MainScene());
  return engine;
}
