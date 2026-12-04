import { describe, it, expect, vi } from "vitest";
import { Container } from "pixi.js";
import type { Scene } from "@yagejs/core";
import type { LayerDef } from "./LayerDef.js";
import { SceneRenderTreeProviderImpl } from "./SceneRenderTreeProvider.js";

// Real Pixi containers: these tests rely on how Pixi re-parents a container
// and keeps render-layer attachments.

function makeScene(name: string, layers: LayerDef[]): Scene {
  return { name, layers } as unknown as Scene;
}

function setup(layers: LayerDef[]) {
  const stage = new Container();
  const provider = new SceneRenderTreeProviderImpl(stage);
  const tree = provider.createForScene(makeScene("groups", layers));
  return { stage, provider, tree };
}

describe("world and UI groups on a live render tree", () => {
  it("keeps a lifted visual lifted when its layer moves into the world group", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      const { tree } = setup([{ name: "hud", order: 100, space: "screen" }]);
      const hud = tree.get("hud");
      const node = new Container();
      hud.container.addChild(node);
      tree.renderAboveEffects(node);
      const above = node.parentRenderLayer;
      expect(above).not.toBeNull();
      expect(hud.group).toBe("ui");

      tree.ensureLayer({ name: "sky", order: 200 });

      expect(hud.group).toBe("world");
      expect(node.parentRenderLayer).toBe(above);
      expect(node.parent).toBe(hud.container);
    } finally {
      warn.mockRestore();
    }
  });

  it("keeps a layer's camera transform when it moves between groups", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      const { tree } = setup([{ name: "hud", order: 100, space: "screen" }]);
      const hud = tree.get("hud");
      // What a camera bound to the layer writes each frame.
      hud.container.position.set(-40, 25);
      hud.container.scale.set(2);

      tree.ensureLayer({ name: "sky", order: 200 });

      const group = hud.container.parent!;
      expect(group).toBe(tree.root.children[0]);
      expect(group.position.x).toBe(0);
      expect(group.position.y).toBe(0);
      expect(group.scale.x).toBe(1);
      expect(hud.container.position.x).toBe(-40);
      expect(hud.container.scale.x).toBe(2);
    } finally {
      warn.mockRestore();
    }
  });
});
