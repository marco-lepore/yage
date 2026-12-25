# @yagejs/debug

FPS counter, entity inspector, and dev overlays for the [YAGE](https://yage.dev) 2D game engine.

## Install

```bash
npm install @yagejs/core @yagejs/renderer @yagejs/debug
```

## Usage

Start the overlay in a browser development build. Press the backquote key
to toggle it.

```ts yage-group="debug"
import { Engine } from "@yagejs/core";
import { RendererPlugin } from "@yagejs/renderer";
import { DebugPlugin } from "@yagejs/debug";

const engine = new Engine({ debug: true });
engine.use(
  new RendererPlugin({ width: 800, height: 600, container: document.body }),
);
engine.use(new DebugPlugin({ startEnabled: true }));
await engine.start();
```

For Inspector queries without the overlay, register `InspectorPlugin` from
`@yagejs/core` in place of `DebugPlugin`. The Inspector alone can run without
a renderer.

## What's in the box

- **DebugPlugin** - FPS counter, entity count, and HUD overlays
- **Debug registry** - other packages contribute widgets (physics collider overlay, input state, etc.)
- **Manual clock mode** - deterministic frame-stepping for tests
- **Stats store** - per-frame metrics collection

### For package authors

`@yagejs/debug/api` exposes hooks for other packages to register debug contributors:

```ts yage-group="debug"
import { DebugRegistryKey } from "@yagejs/debug/api";

const registry = engine.context.resolve(DebugRegistryKey);
registry.register({
  name: "my-package",
  flags: [],
  drawHud(api) {
    api.addLine("my-package overlay");
  },
});
```

## Docs

Full documentation at [yage.dev](https://yage.dev).

## License

MIT
