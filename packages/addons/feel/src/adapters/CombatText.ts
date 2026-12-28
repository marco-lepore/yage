import {
  Component,
  ErrorBoundaryKey,
  easeOutQuad,
  type EntityHandle,
} from "@yagejs/core";
import type { TextStyle } from "@yagejs/renderer";
import {
  CombatTextQueue,
  type CombatTextQueueOptions,
  type CombatTextLabel,
  type CombatTextHit,
  type CombatTextOccupant,
} from "../core/CombatTextQueue.js";
import {
  FeelTextPool,
  type FeelTextPoolOptions,
  type PooledLabel,
} from "./FeelTextPool.js";

export interface CombatTextOptions
  extends CombatTextQueueOptions, FeelTextPoolOptions {
  /** Label lifetime in seconds. Default: 0.75. */
  duration?: number;
  /** Disable vertical travel. Labels still fade. */
  reducedMotion?: boolean;
  layer?: string;
  style?: TextStyle;
  /** Per-kind style overrides, such as a green fill for "heal". */
  styles?: Readonly<Record<string, TextStyle>>;
  /** Called once per visible group. Defaults to String(label.value). */
  format?: (label: Readonly<CombatTextLabel>) => string;
}

interface Visible extends CombatTextOccupant {
  handle: EntityHandle<PooledLabel>;
}

/** One scene host for queued hits. The component clock drives all active labels. */
export class CombatText extends Component {
  private readonly queue: CombatTextQueue;
  private readonly duration: number;
  private readonly rise: number;
  private readonly style: TextStyle;
  private readonly styles = new Map<string, TextStyle>();
  private readonly visible: Visible[] = [];
  private pool: FeelTextPool | undefined;

  constructor(private readonly options: CombatTextOptions = {}) {
    super();
    this.queue = new CombatTextQueue(options);
    this.duration = options.duration ?? 0.75;
    if (!Number.isFinite(this.duration) || this.duration <= 0)
      throw new Error(
        `CombatText: duration must be finite and positive, got ${this.duration}.`,
      );
    this.rise = options.reducedMotion ? 0 : (options.laneHeight ?? 36) / 3;
    this.style = {
      fontWeight: "bold",
      fontSize: 20,
      fill: 0xffffff,
      stroke: { color: 0x000000, width: 2 },
      ...options.style,
    };
    for (const [kind, style] of Object.entries(options.styles ?? {})) {
      this.styles.set(kind, { ...this.style, ...style });
    }
  }

  get active(): number {
    return this.pool?.active ?? 0;
  }
  get pending(): number {
    return this.queue.pending;
  }
  get dropped(): number {
    return this.queue.dropped;
  }

  onAdd(): void {
    this.pool = new FeelTextPool(this.scene, this.options);
  }

  /** Queue a presentation event. Returns false when disabled or refused at capacity. */
  push(hit: CombatTextHit): boolean {
    return this.effectiveEnabled && this.queue.push(hit);
  }

  update(dt: number): void {
    const pool = this.pool;
    if (!pool || !this.effectiveEnabled) return;
    this.queue.update(dt);
    let kept = 0;
    for (const line of this.visible) {
      const label = line.handle.current;
      if (!label) continue;
      const age = line.age + dt;
      if (age >= this.duration) {
        label.destroy();
        continue;
      }
      line.age = age;
      const progress = age / this.duration;
      if (this.rise)
        label.motion.setPosition({
          x: 0,
          y: -this.rise * easeOutQuad(progress),
        });
      label.opacity.setFactor(Math.min(1, (1 - progress) * 3));
      this.visible[kept++] = line;
    }
    this.visible.length = kept;
    while (pool.active < pool.size && this.queue.pending > 0) {
      const group = this.queue.take(this.visible);
      if (!group) break;
      const text = this.format(group);
      if (!this.effectiveEnabled || this.pool !== pool) return;
      const label = pool._acquire(this.scene, {
        text,
        position: group.position,
        layer: this.options.layer,
        style: this.styles.get(group.kind) ?? this.style,
      });
      if (!label) break;
      label.motion.setPosition({ x: 0, y: 0 });
      this.visible.push({
        target: group.target,
        position: group.position,
        age: 0,
        handle: label.handle(),
      });
    }
  }

  private format(group: CombatTextLabel): string {
    const format = this.options.format;
    if (!format) return String(group.value);
    const boundary = this.context.tryResolve(ErrorBoundaryKey);
    if (!boundary) return format(group);
    let text = "";
    boundary.wrapCallback(
      () => {
        text = format(group);
      },
      {
        kind: "CombatText formatter",
        entity: this.entity.name,
        scene: this.scene.name,
      },
    );
    return text;
  }

  /** Dismiss queued and visible labels. */
  clear(): void {
    this.queue.clear();
    for (const line of this.visible) line.handle.current?.destroy();
    this.visible.length = 0;
  }

  onDisable(): void {
    this.clear();
  }
  onDestroy(): void {
    this.pool?.dispose();
    this.pool = undefined;
  }
}
