# @yagejs/ui

In-game UI layout and widgets for the [YAGE](https://yage.dev) 2D game engine.

## Install

```bash
npm install @yagejs/core @yagejs/renderer @yagejs/ui
```

Built on [Yoga](https://yogalayout.dev/) for Flexbox layout and [@pixi/ui](https://pixijs.io/ui/) for widgets.

## Usage

Mount a score display at the top of the screen.

```ts
import { Engine, Scene } from "@yagejs/core";
import { RendererPlugin } from "@yagejs/renderer";
import { UIPlugin, UISurface, Anchor } from "@yagejs/ui";

class GameScene extends Scene {
  readonly name = "game";
  onEnter() {
    const hud = this.spawn("hud").add(
      new UISurface({
        anchor: Anchor.TopCenter,
        direction: "row",
        gap: 16,
      }),
    );
    hud.text("Score: 0", { fontSize: 32, fill: 0xffffff });
  }
}

const engine = new Engine();
engine.use(
  new RendererPlugin({ width: 800, height: 600, container: document.body }),
);
engine.use(new UIPlugin());
await engine.start();
await engine.scenes.push(new GameScene());
```

## What's in the box

- **UIPlugin** - UI layer management
- **UISurface** - root component mounting a UI tree on an entity
- **UIPanel** - Flexbox container with Yoga layout
- **UIText / UIButton / UIImage / UINineSlice** - basic widgets
- **UIProgressBar / UICheckbox** - interactive widgets
- **PixiFancyButton, PixiSlider, PixiScrollBox, etc.** - `@pixi/ui` wrappers
- **Anchor points** - viewport-relative positioning

## Docs

Full documentation at [yage.dev](https://yage.dev).

## License

MIT
