import { describe, expect, it, vi } from "vitest";
import { Transform } from "@yagejs/core";
import { ContainerComponent, TextComponent } from "@yagejs/renderer";
import { Feel } from "../Feel.js";
import { createRenderedHost } from "./renderedHost.js";
import { FeelTextPool } from "./FeelTextPool.js";
import { feelDamageNumber, feelFloatingText } from "./transient.js";

describe("FeelTextPool", () => {
  it("reuses a prewarmed visual across cues, resetting pose, style, text, layer and opacity", () => {
    const { entity, scene, layers } = createRenderedHost();
    layers.createFromDef({ name: "hits", order: 2 });
    const pool = new FeelTextPool(scene, { capacity: 1 });
    const feel = entity.add(
      new Feel({
        hit: feelDamageNumber({
          pool,
          value: 3,
          critical: true,
          layer: "hits",
          duration: 1,
        }),
        heal: feelFloatingText({
          pool,
          text: "+2",
          position: { x: 2, y: 3 },
          spread: 0,
          style: { fontSize: 20 },
        }),
      }),
    );
    expect(pool.size).toBe(1);
    expect(pool.active).toBe(0);
    const hit = feel.play("hit");
    const holder = scene.findEntities().find((e) => e.has(TextComponent));
    if (!holder) throw new Error("Missing first label");
    const label = holder.get(TextComponent);
    expect(label.content).toBe("3");
    expect(label.layerName).toBe("hits");
    feel.update(0.9);
    expect(label.modifiers.opacityFactor).toBeLessThan(1);
    hit?.stop();
    expect(pool.active).toBe(0);
    expect(holder.isActive).toBe(false);
    feel.play("heal");
    expect(holder.get(TextComponent)).toBe(label);
    expect(label.content).toBe("+2");
    expect(label.layerName).toBe("default");
    expect(label.renderObject.style.fontSize).toBe(20);
    expect(label.modifiers.opacityFactor).toBe(1);
    expect(label.modifiers.positionOffset).toMatchObject({ x: 0, y: -16 });
    expect(holder.get(Transform).position).toMatchObject({ x: 2, y: 3 });
    feel.update(1);
    expect(pool.active).toBe(0);
    expect(pool.dropped).toBe(0);
  });

  it("draws in front of equal-depth visuals added after prewarming and between plays", () => {
    const { entity, scene, layers } = createRenderedHost();
    const pool = new FeelTextPool(scene, { capacity: 1 });
    const feel = entity.add(
      new Feel({ hit: feelDamageNumber({ pool, value: 3 }) }),
    );
    const children = layers.defaultLayer.container.children;
    for (let i = 0; i < 2; i++) {
      const enemy = scene.spawn("enemy" + i);
      enemy.add(new Transform());
      const sprite = enemy.add(new ContainerComponent());
      expect(children.at(-1)).toBe(sprite.renderObject);
      const play = feel.play("hit");
      const label = scene
        .findEntities()
        .find((e) => e.has(TextComponent))
        ?.get(TextComponent);
      expect(children.at(-1)).toBe(label?.renderObject);
      play?.stop();
    }
  });

  it("leaves a failed acquisition leased as required by EntityPool", () => {
    const { entity, scene } = createRenderedHost();
    const pool = new FeelTextPool(scene, { capacity: 1 });
    const feel = entity.add(
      new Feel({ hit: feelDamageNumber({ pool, value: 3 }) }),
    );
    const setText = vi
      .spyOn(TextComponent.prototype, "setText")
      .mockImplementationOnce(() => {
        throw new Error("failed text update");
      });
    expect(() => feel.play("hit")).toThrow(/failed text update/);
    setText.mockRestore();
    expect(pool.active).toBe(1);
  });

  it("bounds a burst across hosts, keeping skipped plays on the cue clock", () => {
    const { entity, scene } = createRenderedHost();
    const pool = new FeelTextPool(scene, { capacity: 2 });
    const cue = {
      hit: {
        effect: feelDamageNumber({
          pool,
          value: 5,
          duration: 1,
          position: { x: 1, y: 2 },
        }),
        overlap: "allow" as const,
      },
    };
    const a = entity.add(new Feel(cue));
    const b = scene.spawn("other").add(new Feel(cue));
    a.play("hit");
    b.play("hit");
    const skipped = b.play("hit");
    expect(pool.active).toBe(2);
    expect(pool.dropped).toBe(1);
    a.enabled = false;
    expect(pool.active).toBe(1);
    b.update(0.5);
    expect(skipped?.active).toBe(true);
    b.update(0.5);
    expect(skipped?.active).toBe(false);
    expect(pool.active).toBe(0);
    b.play("hit");
    scene._destroyAllEntities();
    expect(pool.size).toBe(0);
  });

  it("never edits a recycled label or returns someone else's lease", () => {
    const { entity, scene } = createRenderedHost();
    const pool = new FeelTextPool(scene, { capacity: 1 });
    const feel = entity.add(
      new Feel({
        hit: {
          effect: feelDamageNumber({ pool, value: 1, duration: 1 }),
          overlap: "allow",
        },
      }),
    );
    const first = feel.play("hit");
    scene
      .findEntities()
      .find((e) => e.has(TextComponent))
      ?.destroy();
    const second = feel.play("hit", { duration: 2 });
    first?.stop();
    expect(pool.active).toBe(1);
    pool.dispose();
    feel.update(0.8);
    second?.stop();
    expect(pool.size).toBe(0);
  });

  it("keeps the configured bitmap family across style changes and repeated bursts", () => {
    const { entity, scene } = createRenderedHost();
    const pool = new FeelTextPool(scene, { capacity: 8, bitmapFont: "Digits" });
    let value = 0;
    const feel = entity.add(
      new Feel({
        hit: {
          effect: feelDamageNumber({
            pool,
            value: () => ++value,
            critical: () => value % 2 === 0,
          }),
          overlap: "allow",
        },
      }),
    );
    const visuals = new Set<TextComponent>();
    for (let i = 0; i < 20; i++) {
      for (let j = 0; j < 8; j++) feel.play("hit");
      for (const e of scene.findEntities()) {
        const label = e.tryGet(TextComponent);
        if (label) {
          expect(label.renderObject.style.fontFamily).toBe("Digits");
          visuals.add(label);
        }
      }
      feel.update(1);
    }
    expect(visuals.size).toBe(8);
    expect(pool.dropped).toBe(0);
  });

  it("rejects bad limits, empty fonts and another scene's pool", () => {
    const { scene } = createRenderedHost();
    for (const capacity of [NaN, Infinity, -2, 0, 1.1]) {
      expect(() => new FeelTextPool(scene, { capacity })).toThrow(/capacity/);
    }
    expect(() => new FeelTextPool(scene, { bitmapFont: " " })).toThrow(
      /bitmapFont/,
    );
    const pool = new FeelTextPool(scene, { capacity: 1 });
    const host = createRenderedHost().entity;
    const feel = host.add(
      new Feel({ text: feelFloatingText({ text: "Hi", pool }) }),
    );
    expect(() => feel.play("text")).toThrow(/same scene/);
    expect(pool.active).toBe(0);
  });
});
