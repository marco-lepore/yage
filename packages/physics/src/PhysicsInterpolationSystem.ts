import { System, Phase, Transform, GameLoopKey, MathUtils } from "@yagejs/core";
import type { GameLoop } from "@yagejs/core";
import { PhysicsWorldManagerKey } from "./types.js";
import { RigidBodyComponent } from "./RigidBodyComponent.js";
import type { PhysicsWorldManager } from "./PhysicsWorldManager.js";
import { sceneTimeScale } from "./stepSchedule.js";
import { syncEntities } from "./syncEntities.js";

/**
 * Computes each scene's interpolation alpha, then blends previous and current
 * physics poses into Transform for smooth rendering.
 *
 * Runs in Update at priority -100 — ahead of particles (0), processes (500)
 * and component updates (1000) — so game logic reads the same pose that is
 * drawn this frame. Dynamic and kinematic bodies are interpolated; static
 * bodies are skipped.
 *
 * For kinematic bodies the Transform is also the input channel: before the
 * lerp overwrites it, any pose the game wrote there is captured as the
 * body's next step target. The capture compares against the pose physics
 * last wrote, so on frames where nothing else touched the Transform the
 * lerp's own (trailing) output is not fed back as a target.
 *
 * Alpha combines the scene's own sub-accumulator, holding scene time no step
 * has simulated yet, with the game loop's leftover frame time converted to
 * scene time. It is clamped to 1: after a stall the loop caps its fixed steps
 * per frame, so its accumulator can hold more than one timestep.
 *
 * Iterates **all** scenes with physics contexts, including paused ones, so
 * that a mid-frame pause doesn't cause a visual pop. A paused scene — and a
 * scene whose effective time scale is 0, such as during a freeze — skips the
 * alpha recompute and keeps its frozen value, so the lerp writes the same
 * pose each frame until the scene resumes.
 */
export class PhysicsInterpolationSystem extends System {
  readonly phase = Phase.Update;
  readonly priority = -100;

  private manager!: PhysicsWorldManager;
  private loop!: GameLoop;

  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  update(_dt: number): void {
    if (!this.manager) {
      this.manager = this.use(PhysicsWorldManagerKey);
      this.loop = this.use(GameLoopKey);
    }

    for (const [scene, ctx] of this.manager.getAllContexts()) {
      const timeScale = sceneTimeScale(scene);
      if (!scene.isPaused && timeScale > 0) {
        ctx.alphaRef.value = Math.min(
          1,
          ctx.accumulator / this.loop.fixedTimestep +
            this.loop.interpolationAlpha * timeScale,
        );
      }

      const alpha = ctx.alphaRef.value;

      for (const entity of syncEntities(scene, ctx.world)) {
        if (!entity.isActive) continue;
        const rb = entity.tryGet(RigidBodyComponent);
        if (
          !rb ||
          rb.type === "static" ||
          !ctx.world.bodyMap.has(rb._bodyHandle)
        )
          continue;

        const transform = entity.get(Transform);
        const kinematic = rb.type === "kinematic";

        if (kinematic) {
          rb._capturePendingTarget();
        }

        const x =
          rb._prevPositionX + (rb._currPositionX - rb._prevPositionX) * alpha;
        const y =
          rb._prevPositionY + (rb._currPositionY - rb._prevPositionY) * alpha;
        transform.setWorldPosition(x, y);
        if (kinematic) {
          rb._lastWrittenPositionX = x;
          rb._lastWrittenPositionY = y;
        }
        if (rb.syncRotation) {
          // Shortest arc: Rapier reports rotations normalized to (-π, π], so
          // a spinning body crossing the boundary would otherwise draw a
          // full-turn sweep in the wrong direction for one step.
          const rotation = MathUtils.lerpAngle(
            rb._prevRotation,
            rb._currRotation,
            alpha,
          );
          transform.worldRotation = rotation;
          if (kinematic) rb._lastWrittenRotation = rotation;
        }
      }
    }
  }
}
