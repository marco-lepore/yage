# @yagejs/tilemap

Tile-based map loading and rendering for the [YAGE](https://yage.dev) 2D game engine.

## Install

```bash
npm install @yagejs/core @yagejs/renderer @yagejs/tilemap
```

Supports [Tiled](https://www.mapeditor.org/) map format out of the box. Bundles `@pixi/tilemap` for efficient rendering.

## Usage

Serve the map at `level1.json` with its tilesets and images at the paths
the map specifies.

```ts
import { Engine, Scene, Transform } from "@yagejs/core";
import { RendererPlugin } from "@yagejs/renderer";
import { TilemapPlugin, TilemapComponent, tiledMap } from "@yagejs/tilemap";

const Level1 = tiledMap("level1.json");

class LevelScene extends Scene {
  readonly name = "level";
  readonly preload = [Level1]; // loads the map and its tileset images

  onEnter() {
    const map = this.spawn("map");
    map.add(new Transform());
    map.add(new TilemapComponent({ source: Level1 }));
  }
}

const engine = new Engine();
engine.use(
  new RendererPlugin({ width: 800, height: 600, container: document.body }),
);
engine.use(new TilemapPlugin());
await engine.start();
await engine.scenes.push(new LevelScene());
```

> **Tileset format:** export tilesets as **JSON** (`.tsj` or `.json`).
> Tiled's default XML `.tsx` format is not supported by the loader. In Tiled,
> use _Edit Tileset → File → Export As → JSON_.

## What's in the box

- **TilemapPlugin / TilemapComponent** - tile-based map rendering
- **Tiled loader** - JSON format support with tilesets, object layers, properties
- **Collision extraction** - convert map shapes to `@yagejs/physics` colliders (optional)
- **Custom properties** - typed access to Tiled object properties

## Docs

Full documentation at [yage.dev](https://yage.dev).

## License

MIT
