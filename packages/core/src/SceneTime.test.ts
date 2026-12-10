import { describe, it, expect, vi } from "vitest";
import { SceneTime, SceneTimeKey } from "./SceneTime.js";
import { Scene } from "./Scene.js";
import { Entity } from "./Entity.js";
import { EntityPool } from "./EntityPool.js";
import { Component } from "./Component.js";
import { ProcessComponent } from "./ProcessComponent.js";
import { Process } from "./Process.js";
import { ProcessSystem, ProcessFixedUpdateSystem } from "./ProcessSystem.js";
import {
  InspectorKey,
  SceneManagerKey,
  SystemSchedulerKey,
} from "./EngineContext.js";
import { InspectorPlugin } from "./InspectorPlugin.js";
import type { SceneManager } from "./SceneManager.js";
import { System } from "./System.js";
import { Phase } from "./types.js";
import {
  createMockScene,
  createTestEngine,
  advanceFrames,
} from "./test-utils.js";

function createSceneTime() {
  const { scene, context } = createMockScene();
  // A dedicated instance (independent of the one createMockScene registers)
  // so unit tests own the tick cadence.
  const time = new SceneTime(scene);
  return { scene, context, time };
}

class UpdatingComponent extends Component {
  calls: number[] = [];
  update(dt: number) {
    this.calls.push(dt);
  }
}

class PooledTimeTarget extends Entity {
  onAcquire(): void {}
}

/** Samples `fixedElapsed` once per fixed step, in physics' priority slot. */
class FixedElapsedReader extends System {
  readonly phase = Phase.FixedUpdate;
  readings: number[] = [];

  constructor(private readonly time: SceneTime) {
    super();
  }

  update(): void {
    this.readings.push(this.time.fixedElapsed);
  }
}

describe("SceneTime", () => {
  describe("composition", () => {
    it("defaults to scene.timeScale with no requests", () => {
      const { scene, time } = createSceneTime();
      expect(time.effectiveScale).toBe(1);
      scene.timeScale = 0.5;
      time._tick(0);
      expect(time.effectiveScale).toBe(0.5);
      expect(time.isFrozen).toBe(false);
    });

    it("multiplies winners across channels", () => {
      const { time } = createSceneTime();
      time.scaleBy(0.5, { key: "a" });
      time.scaleBy(0.5, { key: "b" });
      time._tick(0);
      expect(time.effectiveScale).toBe(0.25);
    });

    it("treats each unkeyed call as its own channel", () => {
      const { time } = createSceneTime();
      time.scaleBy(0.5);
      time.scaleBy(0.5);
      time._tick(0);
      expect(time.effectiveScale).toBe(0.25);
    });

    it("latest active request wins within a channel", () => {
      const { time } = createSceneTime();
      time.scaleBy(0.25, { key: "slow" });
      time.scaleBy(0.4, { key: "slow" });
      time._tick(0);
      expect(time.effectiveScale).toBe(0.4);
    });

    it("composes with scene.timeScale", () => {
      const { scene, time } = createSceneTime();
      time.scaleBy(0.5, { key: "a" });
      scene.timeScale = 2;
      time._tick(0);
      expect(time.effectiveScale).toBe(1);
    });

    it("supports speed-up factors above 1", () => {
      const { time } = createSceneTime();
      time.scaleBy(2, { key: "haste" });
      time._tick(0);
      expect(time.effectiveScale).toBe(2);
    });

    it("freeze is a multiplicative zero across channels", () => {
      const { time } = createSceneTime();
      time.scaleBy(2, { key: "haste" });
      time.freezeFor(1, { key: "hitstop" });
      time._tick(0);
      expect(time.effectiveScale).toBe(0);
      expect(time.isFrozen).toBe(true);
    });

    it("a newer slow masks a freeze in the same channel", () => {
      const { time } = createSceneTime();
      time.freezeFor(1, { key: "k" });
      time.scaleBy(0.4, { key: "k" });
      time._tick(0);
      expect(time.effectiveScale).toBe(0.4);
      expect(time.isFrozen).toBe(false);
    });

    it("stays frozen until both freeze channels end", () => {
      const { time } = createSceneTime();
      time.freezeFor(0.1, { key: "a" });
      time.freezeFor(0.3, { key: "b" });
      time._tick(0.2); // both take effect
      expect(time.isFrozen).toBe(true);
      time._tick(0.2); // "a" expires
      expect(time.isFrozen).toBe(true);
      time._tick(0.2); // "b" expires
      expect(time.isFrozen).toBe(false);
      expect(time.effectiveScale).toBe(1);
    });
  });

  describe("elapsed", () => {
    it("accrues under a plain scene.timeScale", () => {
      const { scene, time } = createSceneTime();
      scene.timeScale = 0.5;

      time._tick(0.4);

      expect(time.elapsed).toBeCloseTo(0.2);
    });

    it("accrues under an active scaleBy request", () => {
      const { time } = createSceneTime();
      time.scaleBy(0.25);

      time._tick(0.4);

      expect(time.elapsed).toBeCloseTo(0.1);
    });

    it("stays at 0 during an active freezeFor request", () => {
      const { time } = createSceneTime();
      time.freezeFor(1);

      time._tick(0.4);

      expect(time.elapsed).toBe(0);
    });

    it("uses the scale recomputed after request timers age", () => {
      const { time } = createSceneTime();
      time.scaleBy(0.25, { for: 0.1 });

      time._tick(0.1); // takes effect: 0.025
      time._tick(0.1); // expires before the frame counts: 0.1

      expect(time.elapsed).toBeCloseTo(0.125);
    });
  });

  describe("fixedElapsed", () => {
    it("accrues one scaled step per call", () => {
      const { scene, time } = createSceneTime();
      scene.timeScale = 0.5;
      time._tick(0);

      time._tickFixed(0.02);
      time._tickFixed(0.02);

      expect(time.fixedElapsed).toBeCloseTo(0.02);
    });

    it("is independent of the frame accrual", () => {
      const { time } = createSceneTime();

      time._tick(0.4);
      expect(time.fixedElapsed).toBe(0);
      expect(time.elapsed).toBeCloseTo(0.4);

      time._tickFixed(0.016);
      expect(time.elapsed).toBeCloseTo(0.4);
      expect(time.fixedElapsed).toBeCloseTo(0.016);
    });

    it("stays at 0 during an active freezeFor request", () => {
      const { time } = createSceneTime();
      time.freezeFor(1);
      time._tick(0);

      time._tickFixed(0.016);

      expect(time.fixedElapsed).toBe(0);
    });

    it("does not age request timers", () => {
      const { time } = createSceneTime();
      time.scaleBy(0.5, { for: 0.05 });
      time._tick(0);

      for (let i = 0; i < 5; i++) time._tickFixed(0.016);

      // Only _tick ages a request, so 0.08s of fixed steps leave the 0.05s
      // request in force.
      expect(time.effectiveScale).toBe(0.5);
      expect(time.fixedElapsed).toBeCloseTo(0.04);
    });
  });

  describe("show-through and timers", () => {
    it("reveals the older still-active request when the newer expires", () => {
      // 0.25 for 1s; 0.4 for 0.5s starting at t=0.25 (binary-exact durations).
      const { time } = createSceneTime();
      time.scaleBy(0.25, { for: 1, key: "slow" });
      time._tick(0);
      expect(time.effectiveScale).toBe(0.25);
      time.scaleBy(0.4, { for: 0.5, key: "slow" });
      time._tick(0.25); // newer takes effect; older aged (1 → 0.75)
      expect(time.effectiveScale).toBe(0.4);
      time._tick(0.5); // newer expires; masked entry kept aging (0.75 → 0.25)
      expect(time.effectiveScale).toBe(0.25);
      time._tick(0.25); // older expires
      expect(time.effectiveScale).toBe(1);
    });

    it("releasing a masked entry changes nothing", () => {
      const { time } = createSceneTime();
      const older = time.scaleBy(0.25, { key: "slow" });
      time.scaleBy(0.4, { key: "slow" });
      time._tick(0);
      older.release();
      time._tick(0);
      expect(time.effectiveScale).toBe(0.4);
    });

    it("returns an inactive no-entry handle for duration 0", () => {
      const { time } = createSceneTime();
      const scaled = time.scaleBy(0.5, { for: 0 });
      const frozen = time.freezeFor(0);
      expect(scaled.active).toBe(false);
      expect(frozen.active).toBe(false);
      expect(time.effectiveScale).toBe(1);
      scaled.release(); // no-op
      expect(time.effectiveScale).toBe(1);
    });

    it("handle.active stays true while masked, false after expiry", () => {
      const { time } = createSceneTime();
      const older = time.scaleBy(0.25, { for: 1, key: "slow" });
      time.scaleBy(0.4, { key: "slow" });
      time._tick(0);
      expect(older.active).toBe(true);
      time._tick(1);
      expect(older.active).toBe(false);
    });

    it("release is idempotent", () => {
      const { time } = createSceneTime();
      const handle = time.scaleBy(0.5, { key: "a" });
      handle.release();
      handle.release();
      expect(handle.active).toBe(false);
      expect(time.effectiveScale).toBe(1);
    });

    it("_releaseAll releases everything", () => {
      const { scene, time } = createSceneTime();
      const a = time.scaleBy(0.5, { key: "a" });
      const b = time.freezeFor(1, { key: "b" });
      const c = time.freezeEntityFor(scene.spawn("target"), 1);
      time._releaseAll();
      expect(a.active).toBe(false);
      expect(b.active).toBe(false);
      expect(c.active).toBe(false);
      expect(time.effectiveScale).toBe(1);
    });
  });

  describe("handle duration and remaining", () => {
    it("reports the requested duration and the time left as it ages", () => {
      const { time } = createSceneTime();
      const freeze = time.freezeFor(1, { key: "hit" });
      const slow = time.scaleBy(0.5, { for: 2, key: "slow" });
      expect(freeze.duration).toBe(1);
      expect(freeze.remaining).toBe(1);
      expect(slow.duration).toBe(2);
      time._tick(0.25); // takes effect: not aged yet
      expect(freeze.remaining).toBe(1);
      expect(slow.remaining).toBe(2);
      time._tick(0.25);
      expect(freeze.remaining).toBe(0.75);
      expect(slow.remaining).toBe(1.75);
      expect(freeze.duration).toBe(1);
    });

    it("keeps aging a masked request", () => {
      const { time } = createSceneTime();
      const older = time.scaleBy(0.25, { for: 1, key: "slow" });
      time.scaleBy(0.4, { key: "slow" });
      time._tick(0);
      time._tick(0.5);
      expect(older.remaining).toBe(0.5);
    });

    it("reads null for an until-released request and 0 once inactive", () => {
      const { time } = createSceneTime();
      const slow = time.scaleBy(0.5, { key: "slow" });
      expect(slow.duration).toBeNull();
      expect(slow.remaining).toBeNull();
      slow.release();
      expect(slow.duration).toBeNull();
      expect(slow.remaining).toBe(0);
    });

    it("reads 0 remaining after expiry, never a negative value", () => {
      const { time } = createSceneTime();
      const freeze = time.freezeFor(0.25);
      time._tick(0);
      time._tick(1);
      expect(freeze.active).toBe(false);
      expect(freeze.remaining).toBe(0);
      expect(freeze.duration).toBe(0.25);
    });

    it("reads 0 for both on the handle a zero-duration call returns", () => {
      const { time } = createSceneTime();
      const handle = time.freezeFor(0);
      expect(handle.duration).toBe(0);
      expect(handle.remaining).toBe(0);
    });

    it("reads 0 remaining once an entity request's target life ends", () => {
      const { scene, time } = createSceneTime();
      const target = scene.spawn("target");
      const freeze = time.freezeEntityFor(target, 1);
      time._tick(0);
      time._tick(0.5);
      expect(freeze.remaining).toBe(0.5);
      target.destroy();
      expect(freeze.active).toBe(false);
      expect(freeze.remaining).toBe(0);
      expect(freeze.duration).toBe(1);
    });
  });

  describe("validation", () => {
    it("rejects non-positive and non-finite factors", () => {
      const { time } = createSceneTime();
      expect(() => time.scaleBy(0)).toThrow(/finite and > 0/);
      expect(() => time.scaleBy(-1)).toThrow(/finite and > 0/);
      expect(() => time.scaleBy(Number.NaN)).toThrow(/finite and > 0/);
      expect(() => time.scaleBy(Infinity)).toThrow(/finite and > 0/);
    });

    it("rejects invalid durations", () => {
      const { time } = createSceneTime();
      expect(() => time.scaleBy(0.5, { for: -1 })).toThrow(/finite/);
      expect(() => time.scaleBy(0.5, { for: Number.NaN })).toThrow(/finite/);
      expect(() => time.freezeFor(-1)).toThrow(/finite/);
      expect(() => time.freezeFor(Infinity)).toThrow(/finite/);
    });
  });

  describe("excludeUpdates", () => {
    it("skips excluding channels for the excluded entity only", () => {
      const { scene, time } = createSceneTime();
      const excluded = scene.spawn("excluded");
      const other = scene.spawn("other");
      time.scaleBy(0.25, { key: "a", excludeUpdates: [excluded] });
      time.scaleBy(0.5, { key: "b" });
      time._tick(0);
      expect(time.effectiveScale).toBe(0.125);
      expect(time.effectiveScaleForUpdates(excluded)).toBe(0.5);
      expect(time.effectiveScaleForUpdates(other)).toBe(0.125);
    });

    it("only the channel winner's exclusions are in force", () => {
      const { scene, time } = createSceneTime();
      const entity = scene.spawn("e");
      time.scaleBy(0.25, { key: "a", excludeUpdates: [entity] });
      time.scaleBy(0.5, { key: "a" }); // new winner, no exclusions
      time._tick(0);
      expect(time.effectiveScaleForUpdates(entity)).toBe(0.5);
    });

    it("composes with scene.timeScale but not entity.timeScale", () => {
      const { scene, time } = createSceneTime();
      const entity = scene.spawn("e");
      entity.timeScale = 4;
      scene.timeScale = 0.5;
      time.scaleBy(0.25, { key: "a", excludeUpdates: [entity] });
      time._tick(0);
      // entity.timeScale is composed by the pipeline, not the service.
      expect(time.effectiveScaleForUpdates(entity)).toBe(0.5);
    });

    it("prunes destroyed entities from exclusion sets on tick", () => {
      const { scene, time } = createSceneTime();
      const entity = scene.spawn("e");
      time.scaleBy(0.25, { key: "a", excludeUpdates: [entity] });
      time._tick(0);
      expect(time.effectiveScaleForUpdates(entity)).toBe(1);
      expect(time.effectiveScale).toBe(0.25);
      entity.destroy();
      scene._flushDestroyQueue();
      time._tick(0.016);
      expect(time.effectiveScaleForUpdates(entity)).toBe(0.25);
    });

    it("lets excluded entity updates continue during a scene freeze", () => {
      const { scene, time } = createSceneTime();
      const excluded = scene.spawn("excluded");
      const other = scene.spawn("other");

      time.freezeFor(1, { excludeUpdates: [excluded] });
      time._tick(0);

      expect(time.effectiveScale).toBe(0);
      expect(time.effectiveScaleForUpdates(excluded)).toBe(1);
      expect(time.effectiveScaleForUpdates(other)).toBe(0);
    });
  });

  describe("entity requests", () => {
    it("scales only the target and composes target channels", () => {
      const { scene, time } = createSceneTime();
      const target = scene.spawn("target");
      const other = scene.spawn("other");

      time.scaleEntityBy(target, 0.5, { key: "slow" });
      time.scaleEntityBy(target, 0.5, { key: "status" });
      time._tick(0);

      expect(time.effectiveScale).toBe(1);
      expect(time.effectiveScaleForUpdates(target)).toBe(0.25);
      expect(time.effectiveScaleForUpdates(other)).toBe(1);
    });

    it("uses latest-request-wins channels per target", () => {
      const { scene, time } = createSceneTime();
      const target = scene.spawn("target");
      const older = time.scaleEntityBy(target, 0.25, { key: "slow" });
      const newer = time.scaleEntityBy(target, 0.5, { key: "slow" });
      time._tick(0);

      expect(time.effectiveScaleForUpdates(target)).toBe(0.5);
      newer.release();
      time._tick(0);
      expect(time.effectiveScaleForUpdates(target)).toBe(0.25);
      older.release();
      time._tick(0);
      expect(time.effectiveScaleForUpdates(target)).toBe(1);
    });

    it("freezes one target without freezing the scene", () => {
      const { scene, time } = createSceneTime();
      const target = scene.spawn("target");
      const other = scene.spawn("other");

      time.freezeEntityFor(target, 1);
      time._tick(0);

      expect(time.isFrozen).toBe(false);
      expect(time.effectiveScaleForUpdates(target)).toBe(0);
      expect(time.effectiveScaleForUpdates(other)).toBe(1);
    });

    it("ages target requests on raw time", () => {
      const { scene, time } = createSceneTime();
      const target = scene.spawn("target");
      const handle = time.freezeEntityFor(target, 0.1);

      time._tick(0.1); // takes effect
      expect(handle.active).toBe(true);
      expect(time.effectiveScaleForUpdates(target)).toBe(0);
      time._tick(0.1);

      expect(handle.active).toBe(false);
      expect(time.effectiveScaleForUpdates(target)).toBe(1);
    });

    it("releases requests when the target is destroyed", () => {
      const { scene, time } = createSceneTime();
      const target = scene.spawn("target");
      const handle = time.scaleEntityBy(target, 0.5);

      target.destroy();
      scene._flushDestroyQueue();
      time._tick(0.016);

      expect(handle.active).toBe(false);
    });

    it("does not carry requests or exclusions into a pooled entity's next life", () => {
      const { scene, time } = createSceneTime();
      const pool = new EntityPool(scene, PooledTimeTarget, { maxSize: 1 });
      const target = pool.forceAcquire();
      const targetHandle = time.scaleEntityBy(target, 0.5, {
        label: "old-life",
      });
      time.scaleBy(0.25, {
        key: "slow",
        excludeUpdates: [target],
      });
      time._tick(0);

      expect(time.effectiveScaleForUpdates(target)).toBe(0.5);
      pool.release(target);

      expect(targetHandle.active).toBe(false);
      expect(time.activeLabels).not.toContain("old-life");
      const reused = pool.forceAcquire();
      expect(reused).toBe(target);
      expect(time.effectiveScaleForUpdates(reused)).toBe(0.25);
    });

    it("ends a target request when forceAcquire reclaims its pooled life", () => {
      const { scene, time } = createSceneTime();
      const pool = new EntityPool(scene, PooledTimeTarget, { maxSize: 1 });
      const target = pool.forceAcquire();
      const handle = time.freezeEntityFor(target, 1);

      const reused = pool.forceAcquire();

      expect(reused).toBe(target);
      expect(handle.active).toBe(false);
      expect(time.effectiveScaleForUpdates(reused)).toBe(1);
    });

    it("rejects targets from another scene", () => {
      const { time } = createSceneTime();
      const { scene: otherScene } = createSceneTime();
      const target = otherScene.spawn("target");

      expect(() => time.scaleEntityBy(target, 0.5)).toThrow(/owning scene/);
      expect(() => time.freezeEntityFor(target, 0.1)).toThrow(/owning scene/);
    });

    it("validates factors and durations", () => {
      const { scene, time } = createSceneTime();
      const target = scene.spawn("target");

      expect(() => time.scaleEntityBy(target, 0)).toThrow(/finite and > 0/);
      expect(() => time.scaleEntityBy(target, 0.5, { for: -1 })).toThrow(
        /finite duration/,
      );
      expect(() => time.freezeEntityFor(target, -1)).toThrow(/finite duration/);
    });
  });

  describe("requests apply from the next frame", () => {
    it("reports a request on its handle before it takes effect", () => {
      const { time } = createSceneTime();
      time._tick(0.1);

      const freeze = time.freezeFor(1, { label: "hitstop" });

      expect(freeze.active).toBe(true);
      expect(freeze.duration).toBe(1);
      expect(freeze.remaining).toBe(1);
      expect(time.activeLabels).toEqual(["hitstop"]);
      expect(time.effectiveScale).toBe(1);
      expect(time.isFrozen).toBe(false);

      time._tick(0.1);
      expect(time.isFrozen).toBe(true);
      expect(freeze.remaining).toBe(1);
      expect(time.elapsed).toBeCloseTo(0.1);
    });

    it("holds the scale for the rest of the frame a request is released in", () => {
      const { time } = createSceneTime();
      const slow = time.scaleBy(0.5, { label: "slowmo" });
      time._tick(0.1);

      slow.release();

      expect(slow.active).toBe(false);
      expect(slow.remaining).toBe(0);
      expect(time.activeLabels).toEqual([]);
      expect(time.effectiveScale).toBe(0.5);

      time._tick(0.1);
      expect(time.effectiveScale).toBe(1);
      expect(time.elapsed).toBeCloseTo(0.15);
    });

    it("never applies a request released before its first frame", () => {
      const { scene, time } = createSceneTime();
      const target = scene.spawn("target");
      const freeze = time.freezeFor(1);
      const slow = time.scaleEntityBy(target, 0.5);
      freeze.release();
      slow.release();

      time._tick(0.1);

      expect(freeze.active).toBe(false);
      expect(time.effectiveScale).toBe(1);
      expect(time.effectiveScaleForUpdates(target)).toBe(1);
      expect(time.elapsed).toBeCloseTo(0.1);
    });

    it("applies an entity request from the next frame", () => {
      const { scene, time } = createSceneTime();
      const target = scene.spawn("target");
      time._tick(0.1);

      const handle = time.scaleEntityBy(target, 0.5);
      expect(time.effectiveScaleForUpdates(target)).toBe(1);
      time._tick(0.1);
      expect(time.effectiveScaleForUpdates(target)).toBe(0.5);

      handle.release();
      expect(time.effectiveScaleForUpdates(target)).toBe(0.5);
      time._tick(0.1);
      expect(time.effectiveScaleForUpdates(target)).toBe(1);
    });

    it("applies an exclusion with the request that carries it", () => {
      const { scene, time } = createSceneTime();
      const excluded = scene.spawn("excluded");
      time.scaleBy(0.5, { key: "slow" });
      time._tick(0);

      time.freezeFor(1, { key: "slow", excludeUpdates: [excluded] });
      expect(time.effectiveScaleForUpdates(excluded)).toBe(0.5);
      time._tick(0.1);
      expect(time.effectiveScaleForUpdates(excluded)).toBe(1);
      expect(time.effectiveScale).toBe(0);
    });

    it("counts a duration from the frame the request takes effect in", () => {
      const { time } = createSceneTime();
      time._tick(0.25);
      const freeze = time.freezeFor(0.5);

      time._tick(0.25); // takes effect
      expect(freeze.remaining).toBe(0.5);
      time._tick(0.25);
      expect(freeze.remaining).toBe(0.25);
      expect(time.isFrozen).toBe(true);
      time._tick(0.25); // 0.5s of frozen frames have passed
      expect(freeze.active).toBe(false);
      expect(time.isFrozen).toBe(false);
      expect(time.elapsed).toBeCloseTo(0.5);
    });

    it("runs every fixed step of a frame at the scale the frame started with", () => {
      const { time } = createSceneTime();
      time._tick(0.032);
      time._tickFixed(0.016);
      time.freezeFor(1);
      time._tickFixed(0.016);
      expect(time.fixedElapsed).toBeCloseTo(0.032);

      time._tick(0.016);
      time._tickFixed(0.016);
      expect(time.fixedElapsed).toBeCloseTo(0.032);
    });

    it("applies a scene.timeScale write from the next frame", () => {
      const { scene, time } = createSceneTime();
      const entity = scene.spawn("e");
      time._tick(0.1);

      scene.timeScale = 0;

      expect(time.effectiveScale).toBe(1);
      expect(time.isFrozen).toBe(false);
      expect(time.effectiveScaleForUpdates(entity)).toBe(1);
      time._tickFixed(0.016);
      expect(time.fixedElapsed).toBeCloseTo(0.016);

      time._tick(0.1);
      expect(time.isFrozen).toBe(true);
      expect(time.effectiveScaleForUpdates(entity)).toBe(0);
      time._tickFixed(0.016);
      expect(time.elapsed).toBeCloseTo(0.1);
      expect(time.fixedElapsed).toBeCloseTo(0.016);
    });

    it("holds a timed request shorter than a frame for one whole frame", () => {
      const { time } = createSceneTime();
      time._tick(0.1);
      const freeze = time.freezeFor(0.001);

      time._tick(0.1);
      expect(time.isFrozen).toBe(true);
      expect(freeze.active).toBe(true);
      time._tick(0.1);
      expect(time.isFrozen).toBe(false);
      expect(freeze.active).toBe(false);
      expect(time.elapsed).toBeCloseTo(0.2);
    });

    it("_releaseAll clears applied requests without waiting for a frame", () => {
      const { scene, time } = createSceneTime();
      const target = scene.spawn("target");
      time.freezeFor(1);
      time.freezeEntityFor(target, 1);
      time._tick(0);
      expect(time.isFrozen).toBe(true);

      time._releaseAll();

      expect(time.effectiveScale).toBe(1);
      expect(time.effectiveScaleForUpdates(target)).toBe(1);
      expect(time.activeLabels).toEqual([]);
    });
  });

  describe("labels", () => {
    it("defaults labels to the key, then 'anonymous'", () => {
      const { scene, time } = createSceneTime();
      time.scaleBy(0.5, { key: "slowmo" });
      time.freezeFor(1, { label: "hitstop" });
      time.scaleBy(0.5);
      time.freezeEntityFor(scene.spawn("target"), 1, { label: "stagger" });
      expect(time.activeLabels).toEqual([
        "slowmo",
        "hitstop",
        "anonymous",
        "stagger",
      ]);
    });
  });
});

describe("SceneTime engine integration", () => {
  class GameScene extends Scene {
    readonly name = "game";
  }
  class OverlayScene extends Scene {
    readonly name = "overlay";
  }

  it("registers a SceneTime per scene and releases requests on exit", async () => {
    const engine = await createTestEngine();
    const scene = new GameScene();
    await engine.scenes.push(scene);
    const time = scene.tryResolveScoped(SceneTimeKey);
    expect(time).toBeInstanceOf(SceneTime);

    const handle = time!.scaleBy(0.5, { key: "slowmo" });
    await engine.scenes.pop();
    expect(handle.active).toBe(false);
    engine.destroy();
  });

  it("freezes component updates and expires on raw frame time", async () => {
    const engine = await createTestEngine();
    const scene = new GameScene();
    await engine.scenes.push(scene);
    const comp = new UpdatingComponent();
    scene.spawn("e").add(comp);

    const time = scene.tryResolveScoped(SceneTimeKey)!;
    time.freezeFor(0.15);
    advanceFrames(engine, 1, 100); // takes effect: frozen, not aged
    advanceFrames(engine, 1, 100); // aged 0.1 → still frozen this frame
    advanceFrames(engine, 1, 100); // expires at the frame's timer pass
    expect(comp.calls).toEqual([0, 0, 0.1]);
    engine.destroy();
  });

  it("freezes one entity's updates and expires without that entity ticking", async () => {
    const engine = await createTestEngine();
    const scene = new GameScene();
    await engine.scenes.push(scene);
    const frozenComp = new UpdatingComponent();
    const runningComp = new UpdatingComponent();
    const frozen = scene.spawn("frozen");
    frozen.add(frozenComp);
    scene.spawn("running").add(runningComp);

    const time = scene.tryResolveScoped(SceneTimeKey)!;
    time.freezeEntityFor(frozen, 0.15);
    advanceFrames(engine, 3, 100);

    expect(frozenComp.calls).toEqual([0, 0, 0.1]);
    expect(runningComp.calls).toEqual([0.1, 0.1, 0.1]);
    engine.destroy();
  });

  it("scales excluded and non-excluded entities differently end-to-end", async () => {
    const engine = await createTestEngine();
    const scene = new GameScene();
    await engine.scenes.push(scene);
    const excludedComp = new UpdatingComponent();
    const otherComp = new UpdatingComponent();
    const excluded = scene.spawn("excluded");
    excluded.add(excludedComp);
    scene.spawn("other").add(otherComp);

    const time = scene.tryResolveScoped(SceneTimeKey)!;
    const handle = time.scaleBy(0.5, {
      key: "slowmo",
      excludeUpdates: [excluded],
    });
    excluded.timeScale = 2; // composes on top of the excluded scale
    advanceFrames(engine, 1, 100);
    handle.release();
    advanceFrames(engine, 1, 100);

    expect(excludedComp.calls).toEqual([0.2, 0.2]);
    expect(otherComp.calls[0]).toBeCloseTo(0.05);
    expect(otherComp.calls[1]).toBeCloseTo(0.1);
    engine.destroy();
  });

  it("holds request timers while the scene is stack-paused", async () => {
    const engine = await createTestEngine();
    const scene = new GameScene();
    await engine.scenes.push(scene);
    const comp = new UpdatingComponent();
    scene.spawn("e").add(comp);

    const time = scene.tryResolveScoped(SceneTimeKey)!;
    time.freezeFor(0.15);
    await engine.scenes.push(new OverlayScene()); // pauseBelow: game holds
    advanceFrames(engine, 5, 100); // 0.5s of pause-menu time
    await engine.scenes.pop();

    advanceFrames(engine, 1, 100); // takes effect once the scene runs again
    advanceFrames(engine, 1, 100); // aged 0.1 → still frozen
    advanceFrames(engine, 1, 100); // expires
    expect(comp.calls).toEqual([0, 0, 0.1]);
    engine.destroy();
  });

  describe("a scene that becomes active during a frame", () => {
    class TimedOverlay extends Scene {
      readonly name = "timed-overlay";
    }

    /** Runs `act` in the EarlyUpdate phase of one chosen frame (1-based). */
    class ActInEarlyUpdate extends System {
      readonly phase = Phase.EarlyUpdate;
      private frame = 0;
      constructor(private readonly on: Record<number, () => void>) {
        super();
      }
      update(): void {
        this.frame += 1;
        this.on[this.frame]?.();
      }
    }

    it("applies a freeze requested under an overlay on the first resumed frame", async () => {
      const engine = await createTestEngine();
      const scene = new GameScene();
      await engine.scenes.push(scene);
      const first = scene.spawn("first").add(new UpdatingComponent());
      const second = scene.spawn("second").add(new UpdatingComponent());
      const time = scene.tryResolveScoped(SceneTimeKey)!;
      advanceFrames(engine, 1, 100);

      await engine.scenes.push(new TimedOverlay(), { transition: null });
      advanceFrames(engine, 1, 100); // the game is paused under the overlay
      time.freezeFor(0.2);

      // The pop transition ends in this frame's earlyUpdate, after the frame
      // started with the game still paused.
      const popped = engine.scenes.pop({
        transition: { duration: 0.05, tick: () => {} },
      });
      await vi.waitFor(() => expect(engine.scenes.isTransitioning).toBe(true));
      advanceFrames(engine, 1, 100);
      await popped;

      expect(scene.isPaused).toBe(false);
      expect(time.isFrozen).toBe(true);
      expect(first.calls).toEqual([0.1, 0]);
      expect(second.calls).toEqual([0.1, 0]);
      expect(time.elapsed).toBeCloseTo(0.1);

      advanceFrames(engine, 3, 100); // frozen, then the 0.2s have passed
      expect(first.calls).toEqual([0.1, 0, 0, 0.1, 0.1]);
      expect(second.calls).toEqual(first.calls);
      expect(time.elapsed).toBeCloseTo(0.3);
      engine.destroy();
    });

    it("starts the frame of a scene resumed between phases, once", async () => {
      const engine = await createTestEngine();
      const scene = new GameScene();
      await engine.scenes.push(scene);
      const comp = scene.spawn("e").add(new UpdatingComponent());
      const time = scene.tryResolveScoped(SceneTimeKey)!;
      engine.context
        .resolve(SystemSchedulerKey)
        .add(new ActInEarlyUpdate({ 2: () => void (scene.paused = false) }));
      advanceFrames(engine, 1, 100);

      scene.paused = true;
      scene.timeScale = 0.5;
      advanceFrames(engine, 1, 100); // resumed in EarlyUpdate, updated after

      expect(comp.calls).toEqual([0.1, 0.05]);
      expect(time.elapsed).toBeCloseTo(0.15);

      advanceFrames(engine, 1, 100);
      expect(comp.calls).toEqual([0.1, 0.05, 0.05]);
      expect(time.elapsed).toBeCloseTo(0.2);
      engine.destroy();
    });
  });

  describe("a request made during a frame", () => {
    /** Runs `act` in its `update` on one chosen frame (1-based). */
    class ActOnFrame extends Component {
      calls: number[] = [];
      private frame = 0;
      constructor(
        private readonly on: Record<number, (time: SceneTime) => void>,
      ) {
        super();
      }
      update(dt: number) {
        this.calls.push(dt);
        this.frame += 1;
        this.on[this.frame]?.(this.use(SceneTimeKey));
      }
    }

    /** Same, from `fixedUpdate`, counting fixed steps. */
    class ActOnFixedStep extends Component {
      calls: number[] = [];
      private step = 0;
      constructor(
        private readonly on: Record<number, (time: SceneTime) => void>,
      ) {
        super();
      }
      fixedUpdate(dt: number) {
        this.calls.push(dt);
        this.step += 1;
        this.on[this.step]?.(this.use(SceneTimeKey));
      }
    }

    class FixedUpdatingComponent extends Component {
      calls: number[] = [];
      fixedUpdate(dt: number) {
        this.calls.push(dt);
      }
    }

    const sum = (values: readonly number[]): number =>
      values.reduce((total, value) => total + value, 0);

    /** An entity updated before the requester, the requester, one after. */
    async function setup(on: Record<number, (time: SceneTime) => void>) {
      const engine = await createTestEngine();
      const scene = new GameScene();
      await engine.scenes.push(scene);
      const before = scene.spawn("before").add(new UpdatingComponent());
      const requester = scene.spawn("requester").add(new ActOnFrame(on));
      const afterEntity = scene.spawn("after");
      const after = afterEntity.add(new UpdatingComponent());
      const time = scene.tryResolveScoped(SceneTimeKey)!;
      return { engine, scene, time, before, requester, after, afterEntity };
    }

    it("freezes every entity from the next frame", async () => {
      const { engine, time, before, requester, after } = await setup({
        2: (t) => void t.freezeFor(0.2),
      });

      for (let frame = 1; frame <= 6; frame++) {
        advanceFrames(engine, 1, 100);
        // The clock and each entity's own time agree after every frame.
        expect(sum(before.calls)).toBeCloseTo(time.elapsed);
        expect(sum(requester.calls)).toBeCloseTo(time.elapsed);
        expect(sum(after.calls)).toBeCloseTo(time.elapsed);
      }

      // Frame 2 runs unscaled for all three; frames 3 and 4 are the 0.2s.
      const expected = [0.1, 0.1, 0, 0, 0.1, 0.1];
      expect(before.calls).toEqual(expected);
      expect(requester.calls).toEqual(expected);
      expect(after.calls).toEqual(expected);
      expect(time.elapsed).toBeCloseTo(0.4);
      engine.destroy();
    });

    it("scales every entity from the next frame, and releases the same way", async () => {
      let slow: { release(): void } | undefined;
      const { engine, time, before, requester, after } = await setup({
        2: (t) => void (slow = t.scaleBy(0.5)),
        4: () => slow?.release(),
      });

      for (let frame = 1; frame <= 6; frame++) {
        advanceFrames(engine, 1, 100);
        expect(sum(before.calls)).toBeCloseTo(time.elapsed);
        expect(sum(requester.calls)).toBeCloseTo(time.elapsed);
        expect(sum(after.calls)).toBeCloseTo(time.elapsed);
      }

      // Requested in frame 2, released in frame 4: frames 3 and 4 are slowed.
      const expected = [0.1, 0.1, 0.05, 0.05, 0.1, 0.1];
      expect(before.calls).toEqual(expected);
      expect(requester.calls).toEqual(expected);
      expect(after.calls).toEqual(expected);
      engine.destroy();
    });

    it("applies an entity request from the target's next update", async () => {
      const ctx = await setup({
        2: (t) => void t.freezeEntityFor(ctx.afterEntity, 0.2),
      });
      const { engine, time, before, requester, after } = ctx;

      advanceFrames(engine, 6, 100);

      // The target is updated after the requester and still gets frame 2.
      expect(after.calls).toEqual([0.1, 0.1, 0, 0, 0.1, 0.1]);
      expect(before.calls).toEqual([0.1, 0.1, 0.1, 0.1, 0.1, 0.1]);
      expect(requester.calls).toEqual(before.calls);
      expect(time.elapsed).toBeCloseTo(0.6);
      engine.destroy();
    });

    it("ignores a request released in the frame it was made in", async () => {
      const { engine, time, before, requester, after } = await setup({
        2: (t) => t.freezeFor(1).release(),
        3: (t) => t.scaleBy(0.25, { for: 1 }).release(),
      });

      advanceFrames(engine, 5, 100);

      const expected = [0.1, 0.1, 0.1, 0.1, 0.1];
      expect(before.calls).toEqual(expected);
      expect(requester.calls).toEqual(expected);
      expect(after.calls).toEqual(expected);
      expect(time.elapsed).toBeCloseTo(0.5);
      engine.destroy();
    });

    it("keeps the clock equal to entity time over repeated hit-stops", async () => {
      const hit = (t: SceneTime) => void t.freezeFor(0.1);
      const { engine, time, before, requester, after } = await setup({
        2: hit,
        5: hit,
        8: hit,
        11: hit,
      });

      advanceFrames(engine, 14, 100);

      // Four one-frame freezes out of fourteen frames.
      expect(time.elapsed).toBeCloseTo(1.0);
      expect(sum(before.calls)).toBeCloseTo(time.elapsed);
      expect(sum(requester.calls)).toBeCloseTo(time.elapsed);
      expect(sum(after.calls)).toBeCloseTo(time.elapsed);
      engine.destroy();
    });

    it("applies a scene.timeScale write to every entity from the next frame", async () => {
      const ctx = await setup({
        2: () => void (ctx.scene.timeScale = 0),
        4: () => void (ctx.scene.timeScale = 1),
      });
      const { engine, time, before, requester, after } = ctx;

      for (let frame = 1; frame <= 6; frame++) {
        advanceFrames(engine, 1, 100);
        expect(sum(before.calls)).toBeCloseTo(time.elapsed);
        expect(sum(requester.calls)).toBeCloseTo(time.elapsed);
        expect(sum(after.calls)).toBeCloseTo(time.elapsed);
      }

      // Written to 0 in frame 2 and back to 1 in frame 4: frames 3 and 4 stop.
      const expected = [0.1, 0.1, 0, 0, 0.1, 0.1];
      expect(before.calls).toEqual(expected);
      expect(requester.calls).toEqual(expected);
      expect(after.calls).toEqual(expected);
      engine.destroy();
    });

    it("keeps fixedElapsed equal to entity time across a scene.timeScale write", async () => {
      const engine = await createTestEngine({ fixedTimestep: 0.016 });
      const scene = new GameScene();
      await engine.scenes.push(scene);
      const before = scene.spawn("before").add(new FixedUpdatingComponent());
      const writer = scene.spawn("writer").add(
        new ActOnFixedStep({
          1: () => void (scene.timeScale = 0),
          3: () => void (scene.timeScale = 1),
        }),
      );
      const after = scene.spawn("after").add(new FixedUpdatingComponent());
      const time = scene.tryResolveScoped(SceneTimeKey)!;

      for (let frame = 1; frame <= 3; frame++) {
        engine.loop.tick(32); // two fixed steps a frame
        expect(sum(before.calls)).toBeCloseTo(time.fixedElapsed);
        expect(sum(writer.calls)).toBeCloseTo(time.fixedElapsed);
        expect(sum(after.calls)).toBeCloseTo(time.fixedElapsed);
      }

      // Written to 0 in step 1 and back to 1 in step 3: frame 2 stops.
      const expected = [0.016, 0.016, 0, 0, 0.016, 0.016];
      expect(before.calls).toEqual(expected);
      expect(writer.calls).toEqual(expected);
      expect(after.calls).toEqual(expected);
      expect(time.elapsed).toBeCloseTo(0.064);
      engine.destroy();
    });

    it("keeps every fixed step of the frame at one scale", async () => {
      const engine = await createTestEngine({ fixedTimestep: 0.016 });
      const scene = new GameScene();
      await engine.scenes.push(scene);
      const before = scene.spawn("before").add(new FixedUpdatingComponent());
      const requester = scene
        .spawn("requester")
        .add(new ActOnFixedStep({ 1: (t) => void t.freezeFor(0.016) }));
      const after = scene.spawn("after").add(new FixedUpdatingComponent());
      const time = scene.tryResolveScoped(SceneTimeKey)!;

      engine.loop.tick(32); // two steps; the freeze is requested in the first
      expect(after.calls).toEqual([0.016, 0.016]);
      expect(time.fixedElapsed).toBeCloseTo(0.032);

      engine.loop.tick(32); // frozen frame: two steps of no time
      engine.loop.tick(32); // the freeze has expired

      const expected = [0.016, 0.016, 0, 0, 0.016, 0.016];
      expect(before.calls).toEqual(expected);
      expect(requester.calls).toEqual(expected);
      expect(after.calls).toEqual(expected);
      expect(time.fixedElapsed).toBeCloseTo(sum(after.calls));
      expect(time.elapsed).toBeCloseTo(0.064);
      engine.destroy();
    });
  });

  it("accrues fixedElapsed once per fixed step, not once per frame", async () => {
    // 16ms fixed step so tick(8/16/32) gives exact zero/one/two-step frames.
    const engine = await createTestEngine({ fixedTimestep: 0.016 });
    const scene = new GameScene();
    await engine.scenes.push(scene);
    const time = scene.tryResolveScoped(SceneTimeKey)!;

    engine.loop.tick(8); // accumulator below the step: no step runs
    expect(time.fixedElapsed).toBe(0);
    expect(time.elapsed).toBeCloseTo(0.008);

    engine.loop.tick(8); // accumulator reaches 16ms: exactly one step
    expect(time.fixedElapsed).toBeCloseTo(0.016);

    engine.loop.tick(32); // two steps
    expect(time.fixedElapsed).toBeCloseTo(0.048);
    expect(time.elapsed).toBeCloseTo(0.048);
    engine.destroy();
  });

  it("reports the step a fixed-phase system is inside", async () => {
    const engine = await createTestEngine({ fixedTimestep: 0.016 });
    const scene = new GameScene();
    await engine.scenes.push(scene);
    const time = scene.tryResolveScoped(SceneTimeKey)!;
    const reader = new FixedElapsedReader(time);
    engine.context.resolve(SystemSchedulerKey).add(reader);

    engine.loop.tick(32); // two fixed steps

    // The accrual runs before the phase, so a reader at priority 0 — physics'
    // slot — sees the step it is inside already counted.
    expect(reader.readings).toHaveLength(2);
    expect(reader.readings[0]).toBeCloseTo(0.016);
    expect(reader.readings[1]).toBeCloseTo(0.032);
    engine.destroy();
  });

  it("holds fixedElapsed while the scene is stack-paused", async () => {
    const engine = await createTestEngine({ fixedTimestep: 0.016 });
    const scene = new GameScene();
    await engine.scenes.push(scene);
    const time = scene.tryResolveScoped(SceneTimeKey)!;

    advanceFrames(engine, 2, 16); // one step per frame
    const beforePause = time.fixedElapsed;
    expect(beforePause).toBeCloseTo(0.032);

    await engine.scenes.push(new OverlayScene()); // pauseBelow: game holds
    advanceFrames(engine, 5, 100);
    expect(time.fixedElapsed).toBe(beforePause);

    await engine.scenes.pop();
    advanceFrames(engine, 1, 16);
    expect(time.fixedElapsed).toBeGreaterThan(beforePause);
    engine.destroy();
  });

  it("scales fixedElapsed with an active request end to end", async () => {
    const engine = await createTestEngine({ fixedTimestep: 0.016 });
    const scene = new GameScene();
    await engine.scenes.push(scene);
    const time = scene.tryResolveScoped(SceneTimeKey)!;
    time.scaleBy(0.5, { key: "slowmo" });

    engine.loop.tick(16); // exactly one fixed step

    expect(time.fixedElapsed).toBeCloseTo(0.008);
    engine.destroy();
  });

  it("falls behind on a clamped frame and catches up over the next ones", async () => {
    const engine = await createTestEngine({
      fixedTimestep: 0.016,
      maxFixedStepsPerFrame: 2,
    });
    const scene = new GameScene();
    await engine.scenes.push(scene);
    const time = scene.tryResolveScoped(SceneTimeKey)!;

    engine.loop.tick(100); // 100ms of frame time, capped at two steps
    expect(time.fixedElapsed).toBeCloseTo(0.032);
    expect(time.elapsed - time.fixedElapsed).toBeGreaterThan(0.016);

    // The unspent time stays in the loop's accumulator, so a following 16ms
    // frame still runs two steps: the reading advances faster than the frame.
    const beforeCatchUp = time.fixedElapsed;
    advanceFrames(engine, 1, 16);
    expect(time.fixedElapsed - beforeCatchUp).toBeCloseTo(0.032);

    // This scene ran from the first tick at a constant scale, so the gap is
    // the accumulator remainder: non-negative and under one step.
    advanceFrames(engine, 3, 16);
    const gap = time.elapsed - time.fixedElapsed;
    expect(gap).toBeGreaterThanOrEqual(0);
    expect(gap).toBeLessThan(0.016);
    engine.destroy();
  });

  it("leads elapsed in a scene entered mid-run", async () => {
    const engine = await createTestEngine({ fixedTimestep: 0.016 });
    await engine.scenes.push(new GameScene());
    engine.loop.tick(15); // under one step: 15ms stays in the accumulator

    // The accumulator is engine-wide, so the scene starts counting against
    // time that was never its own frame time.
    const scene = new GameScene();
    await engine.scenes.push(scene);
    const time = scene.tryResolveScoped(SceneTimeKey)!;

    engine.loop.tick(20); // 15 + 20 = two steps against one 20ms frame
    expect(time.elapsed).toBeCloseTo(0.02);
    expect(time.fixedElapsed).toBeCloseTo(0.032);
    engine.destroy();
  });

  it("leads elapsed when the scale changes before the pending steps run", async () => {
    const engine = await createTestEngine({ fixedTimestep: 0.016 });
    const scene = new GameScene();
    await engine.scenes.push(scene);
    const time = scene.tryResolveScoped(SceneTimeKey)!;

    const slow = time.scaleBy(0.25, { key: "slowmo" });
    engine.loop.tick(200); // clamps at 5 steps, 0.12s left in the accumulator
    expect(time.elapsed).toBeCloseTo(0.05);
    expect(time.fixedElapsed).toBeCloseTo(0.02);

    // The seconds still in the accumulator convert at the scale in force when
    // their step runs, not the 0.25 of the frame they arrived in.
    slow.release();
    engine.loop.tick(16);
    expect(time.fixedElapsed - time.elapsed).toBeCloseTo(0.034);

    advanceFrames(engine, 60, 16);
    expect(time.fixedElapsed - time.elapsed).toBeGreaterThan(0.034);
    engine.destroy();
  });

  it("reports effectiveTimeScale and frozen through the Inspector", async () => {
    const engine = await createTestEngine(undefined, [new InspectorPlugin()]);
    const scene = new GameScene();
    await engine.scenes.push(scene);
    const time = scene.tryResolveScoped(SceneTimeKey)!;
    time.freezeFor(1);
    advanceFrames(engine, 1);

    const snapshot = engine.context.resolve(InspectorKey).snapshot().scenes[0]!;
    expect(snapshot.timeScale).toBe(1);
    expect(snapshot.effectiveTimeScale).toBe(0);
    expect(snapshot.frozen).toBe(true);
    engine.destroy();
  });

  it("scales the ProcessSystem scene pool at the full effective scale", () => {
    const { scene, context } = createMockScene();
    const sceneManager = {
      activeScenes: [scene],
    } as unknown as SceneManager;
    context.register(SceneManagerKey, sceneManager);
    const system = new ProcessSystem();
    system.onRegister(context);

    const time = scene.tryResolveScoped(SceneTimeKey)!;
    const entity = scene.spawn("e");
    const pc = entity.add(new ProcessComponent());
    const poolDts: number[] = [];
    const entityDts: number[] = [];
    system.addForScene(
      scene,
      new Process({ update: (dt) => void poolDts.push(dt) }),
    );
    pc.run(new Process({ update: (dt) => void entityDts.push(dt) }));

    time.scaleBy(0.5, { key: "slowmo", excludeUpdates: [entity] });
    time._tick(0);
    system.update(0.1);

    // Pool has no owning entity → full effective scale; the excluded
    // entity's ProcessComponent runs unscaled.
    expect(poolDts).toEqual([0.05]);
    expect(entityDts).toEqual([0.1]);
  });

  it("scales the ProcessSystem fixed scene pool at the full effective scale", () => {
    const { scene, context } = createMockScene();
    const sceneManager = {
      activeScenes: [scene],
    } as unknown as SceneManager;
    context.register(SceneManagerKey, sceneManager);
    const system = new ProcessSystem();
    system.onRegister(context);
    const fixedSystem = new ProcessFixedUpdateSystem(system);
    fixedSystem.onRegister(context);

    const time = scene.tryResolveScoped(SceneTimeKey)!;
    const entity = scene.spawn("e");
    const pc = entity.add(new ProcessComponent());
    const poolDts: number[] = [];
    const entityDts: number[] = [];
    system.addForScene(
      scene,
      new Process({ update: (dt) => void poolDts.push(dt) }),
      { clock: "fixed" },
    );
    pc.run(new Process({ update: (dt) => void entityDts.push(dt) }), {
      clock: "fixed",
    });

    time.scaleBy(0.5, { key: "slowmo", excludeUpdates: [entity] });
    time._tick(0);
    fixedSystem.update(0.02);

    // The fixed pass reads the same two scales as the frame pass: the pool
    // takes the scene's effective scale, the excluded entity runs unscaled.
    expect(poolDts).toEqual([0.01]);
    expect(entityDts).toEqual([0.02]);
  });
});
