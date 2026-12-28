// CPU cost of spawning, animating and retiring one fixed burst. No GPU draw.
// From packages/addons/feel run vitest bench --run FeelTextPool.
import { bench, describe } from "vitest";
import { Feel } from "../Feel.js";
import { createRenderedHost } from "./renderedHost.js";
import { FeelTextPool } from "./FeelTextPool.js";
import { feelDamageNumber } from "./transient.js";

describe("64 simultaneous damage numbers", () => {
  for (const pooled of [false, true]) {
    const { entity, scene } = createRenderedHost();
    const pool = pooled ? new FeelTextPool(scene, { capacity: 64 }) : undefined;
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
    bench(pooled ? "prewarmed" : "spawn per hit", () => {
      for (let i = 0; i < 64; i++) feel.play("hit");
      for (let frame = 0; frame < 30; frame++) feel.update(1 / 60);
      scene._flushDestroyQueue();
    });
  }
});
