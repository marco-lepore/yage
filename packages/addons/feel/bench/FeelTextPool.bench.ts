// CPU cost of spawning, animating and retiring one fixed burst. No GPU draw.
// From packages/addons/feel run vitest bench --run FeelTextPool.
import { bench, describe } from "vitest";
import { Feel } from "../src/Feel.js";
import { createRenderedHost } from "../src/adapters/renderedHost.js";
import { FeelTextPool } from "../src/adapters/FeelTextPool.js";
import { feelDamageNumber } from "../src/adapters/transient.js";

for (const capacity of [50, 100, 250, 500]) {
  describe(`${capacity} simultaneous damage numbers`, () => {
    for (const pooled of [false, true]) {
      const { entity, scene } = createRenderedHost();
      const pool = pooled ? new FeelTextPool(scene, { capacity }) : undefined;
      let value = 0;
      const feel = entity.add(
        new Feel({
          hit: {
            overlap: "allow",
            effect: feelDamageNumber({
              ...(pool ? { pool } : {}),
              value: () => ++value,
              duration: 0.5,
            }),
          },
        }),
      );
      bench(
        pooled ? "prewarmed" : "spawn per hit",
        () => {
          for (let i = 0; i < capacity; i++) feel.play("hit");
          if (
            scene.findEntities().length !== capacity + 1 ||
            (pool && (pool.active !== capacity || pool.dropped !== 0))
          )
            throw new Error("Dropped a benchmark label");
          for (let frame = 0; frame < 30; frame++) feel.update(1 / 60);
          scene._flushDestroyQueue();
          if (
            feel.isPlaying() ||
            pool?.active ||
            scene.findEntities().length !== 1
          )
            throw new Error("A benchmark label outlived its burst");
        },
        { time: 1000, iterations: 20 },
      );
    }
  });
}
