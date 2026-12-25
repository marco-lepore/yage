import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Cache, Texture, TextureSource } from "pixi.js";
import {
  _tilemapLayerHasAnimation,
  createTilemapLayers,
} from "./parseTiledMap.js";
import type { TiledMapData } from "./types.js";

const IMAGE = "large-layers.png";

function row(data: number[]): TiledMapData {
  return {
    width: data.length,
    height: 1,
    tilewidth: 1,
    tileheight: 1,
    tilesets: [
      {
        name: "test",
        firstgid: 1,
        columns: 2,
        tilecount: 2,
        tilewidth: 1,
        tileheight: 1,
        image: IMAGE,
        tiles: [
          {
            id: 1,
            animation: [
              { tileid: 0, duration: 100 },
              { tileid: 1, duration: 100 },
            ],
          },
        ],
      },
    ],
    layers: [
      {
        id: 1,
        name: "row",
        type: "tilelayer",
        data,
        x: 0,
        y: 0,
        width: data.length,
        height: 1,
        visible: false,
        opacity: 1,
      },
    ],
  };
}

describe("large Tiled layers", () => {
  beforeEach(() => {
    Cache.set(IMAGE, Texture.WHITE);
  });

  afterEach(() => {
    Cache.remove(IMAGE);
  });

  it.each([16_382, 16_383, 16_384, 16_385, 32_769])(
    "keeps %i quads in order and below the 16-bit restart index",
    (count) => {
      const data = Array<number>(count).fill(1);
      data[count - 1] = 2;
      const { layers, textures } = createTilemapLayers(row(data));
      expect(layers).toHaveLength(1);
      const [layer] = layers;
      if (!layer) throw new Error("Missing row");
      expect(layer.visible).toBe(false);
      expect(_tilemapLayerHasAnimation(layer)).toBe(true);
      const batches = [...layer.children];
      let x = 0;
      for (const batch of batches) {
        expect(batch.parent).toBe(layer);
        const bounds = batch.getLocalBounds();
        expect(bounds.minX).toBe(x);
        expect(bounds.width).toBeGreaterThan(0);
        expect(bounds.width * 4 - 1).toBeLessThan(0xffff);
        x = bounds.maxX;
      }
      expect(x).toBe(count);
      expect(textures).toHaveLength(1);
      layer.destroy({ children: true });
      expect(batches.every((batch) => batch.destroyed)).toBe(true);
      for (const frame of textures) frame.destroy(false);
    },
  );

  it("preserves the draw order of multiple texture groups in a completed batch", ({
    onTestFinished,
  }) => {
    // With the default 16 texture slots, source 17 starts a second child.
    // Two-pixel images overlap their neighbors on this one-pixel grid.
    const data = Array<number>(16_385).fill(17);
    const map = row(data);
    map.tilesets = Array.from({ length: 17 }, (_, index) => {
      const image = `overlap-${index}.png`;
      const texture = new Texture({
        source: new TextureSource({ width: 2, height: 1 }),
      });
      Cache.set(image, texture);
      onTestFinished(() => {
        Cache.remove(image);
        texture.destroy(true);
      });
      data[index] = index + 1;
      return {
        firstgid: index + 1,
        name: image,
        image,
        tilewidth: 2,
        tileheight: 1,
        columns: 1,
        tilecount: 1,
      };
    });
    const { layers, textures } = createTilemapLayers(map);
    onTestFinished(() => {
      for (const layer of layers) layer.destroy({ children: true });
      for (const frame of textures) frame.destroy(false);
    });
    const order = layers[0]?.children.map(
      (child) => child.getLocalBounds().minX,
    );
    expect(order).toEqual([0, 16, 16_383]);
  });

  it("counts emitted tiles across empty and unresolved cells", () => {
    const data = Array<number>(40_000).fill(0);
    data[0] = 1;
    data[20_000] = 99;
    data[39_999] = 1;
    const { layers, textures } = createTilemapLayers(row(data));
    expect(layers[0]?.children).toHaveLength(1);
    expect(layers[0]?.getLocalBounds().width).toBe(data.length);
    layers[0]?.destroy({ children: true });
    for (const frame of textures) frame.destroy(false);
  });
});
