import { describe, expect, it } from "vitest";
import { TextureSource, Texture, Rectangle } from "pixi.js";
import { readTextureBudget } from "./GraphicsDiagnostics.js";

describe("texture budget", () => {
  it("counts atlas frames, targets and backend entries once at backing resolution", () => {
    const source = new TextureSource({
      width: 32,
      height: 16,
      resolution: 2,
      label: "icons",
      format: "rgba8unorm",
    });
    const frames = [0, 8].map(
      (x) => new Texture({ source, frame: new Rectangle(x, 0, 8, 8) }),
    );
    const atlas = new Texture({ source });
    const snapshot = readTextureBudget(
      frames.map((t) => t.source),
      [{ texture: atlas }],
      [[atlas, "scene:town"]],
    );
    expect(snapshot.sources).toEqual([
      {
        id: source.uid,
        label: "icons",
        owner: "scene:town",
        pixelWidth: 64,
        pixelHeight: 32,
        format: "rgba8unorm",
        estimatedBytes: 8192,
      },
    ]);
    expect(snapshot.estimatedBytes).toBe(8192);
    expect(snapshot.unknownSourceCount).toBe(0);
    for (const frame of frames) frame.destroy();
    atlas.destroy(true);
    expect(readTextureBudget([source, null], [], []).sources).toEqual([]);
    expect(snapshot.sources).toHaveLength(1);
  });

  it("counts pending buffers, updates on resize and flags formats with no estimate", () => {
    const source = new TextureSource({
      width: 4,
      height: 3,
      format: "rgba16float",
    });
    const compressed = new TextureSource({
      width: 16,
      height: 16,
      format: "bc1-rgba-unorm",
    });
    const texture = new Texture({ source });
    const snapshot = () => readTextureBudget([compressed], [{ texture }], []);
    expect(snapshot()).toMatchObject({
      sources: [
        { owner: null, estimatedBytes: null },
        { owner: "game", estimatedBytes: 96 },
      ],
      estimatedBytes: 96,
      unknownSourceCount: 1,
    });
    source.resize(8, 3);
    expect(snapshot().estimatedBytes).toBe(192);
    texture.destroy(true);
    compressed.destroy();
    expect(snapshot().estimatedBytes).toBe(0);
  });
});
