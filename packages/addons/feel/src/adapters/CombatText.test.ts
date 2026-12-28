import { describe, it, expect } from "vitest";
import { Transform } from "@yagejs/core";
import { TextComponent } from "@yagejs/renderer";
import { createRenderedHost } from "./renderedHost.js";
import { CombatText } from "./CombatText.js";
const hit = { target: 1, position: { x: 10, y: 100 }, value: 2 };
describe("CombatText", () => {
  it("presents one total per nearby target with separate anchors and styles", () => {
    const { entity, scene } = createRenderedHost();
    const text = entity.add(
      new CombatText({
        capacity: 2,
        mergeWindow: 0.12,
        styles: { heal: { fontSize: 18 } },
        format: (g) =>
          g.kind === "heal" ? `+${g.value}` : `${g.value} x${g.count}`,
      }),
    );
    text.push(hit);
    text.push(hit);
    text.push({ ...hit, target: 2, kind: "heal" });
    text.update(0.1);
    expect(text.active).toBe(0);
    text.update(0.02);
    expect(text.active).toBe(2);
    const labels = scene.findEntities().filter((e) => e.has(TextComponent));
    expect(labels.map((e) => e.get(TextComponent).content)).toEqual([
      "4 x2",
      "+2",
    ]);
    expect(labels.map((e) => e.get(Transform).position.y)).toEqual([100, 64]);
    expect(labels[1]?.get(TextComponent).renderObject.style.fontSize).toBe(18);
    text.update(0.4);
    expect(
      labels[0]?.get(TextComponent).modifiers.positionOffset.y,
    ).toBeLessThan(0);
    text.update(0.4);
    expect(text.active).toBe(0);
  });

  it("keeps reduced-motion labels still, bounds the queue and clears it on disable", () => {
    const { entity, scene } = createRenderedHost();
    const text = entity.add(
      new CombatText({
        capacity: 1,
        maxPending: 2,
        reducedMotion: true,
        duration: 1,
      }),
    );
    text.push(hit);
    text.update(0);
    for (let i = 0; i < 100; i++) text.push(hit);
    expect(text.active).toBe(1);
    expect(text.pending).toBe(2);
    expect(text.dropped).toBe(98);
    text.update(0.8);
    expect(text.dropped).toBe(100);
    const label = scene
      .findEntities()
      .find((e) => e.has(TextComponent))
      ?.get(TextComponent);
    expect(label?.modifiers.positionOffset.y).toBe(0);
    expect(label?.modifiers.opacityFactor).toBeLessThan(1);
    text.push(hit);
    text.enabled = false;
    expect(text.pending).toBe(0);
    expect(text.active).toBe(0);
    expect(text.push(hit)).toBe(false);
    text.enabled = true;
    text.push(hit);
    text.update(0);
    expect(text.active).toBe(1);
    entity.remove(CombatText);
    scene._flushDestroyQueue();
    expect(scene.findEntities().some((e) => e.has(TextComponent))).toBe(false);
  });

  it("handles cancellation from the formatter before presenting", () => {
    const { entity } = createRenderedHost();
    const text = entity.add(
      new CombatText({
        capacity: 1,
        format: () => {
          entity.setActive(false);
          return "1";
        },
      }),
    );
    text.push(hit);
    text.update(0);
    expect(text.active).toBe(0);
    expect(text.pending).toBe(0);
  });
});
