import {
  Entity,
  EntityPool,
  Transform,
  type Scene,
  type Vec2Like,
} from "@yagejs/core";
import {
  TextComponent,
  type TextStyle,
  type VisualOpacityModifierHandle,
  type VisualTransformModifierHandle,
} from "@yagejs/renderer";

export interface FeelTextPoolOptions {
  /** Number of labels to prewarm and maximum simultaneous labels. Default: 32. */
  capacity?: number;
  /** A preloaded bitmap family covering the characters shown by this pool. Omit for canvas text. */
  bitmapFont?: string;
}

interface TextSpec {
  position: Vec2Like;
  text: string;
  style: TextStyle;
  layer: string | undefined;
}

/** @internal One pooled visual. Only the pool owns its lifetime. */
export class PooledLabel extends Entity {
  private transform!: Transform;
  private label!: TextComponent;
  private style: TextStyle | undefined;
  private font: string | undefined;
  motion!: VisualTransformModifierHandle;
  opacity!: VisualOpacityModifierHandle;

  setup({ font }: { font: string | undefined }): void {
    this.font = font;
    this.transform = this.add(new Transform());
    this.label = this.add(
      new TextComponent({
        text: "",
        anchor: { x: 0.5, y: 0.5 },
        ...(font === undefined
          ? {}
          : { bitmap: true, style: { fontFamily: font } }),
      }),
    );
    this.motion = this.label.modifiers.addTransform();
    this.opacity = this.label.modifiers.addOpacity();
  }

  onAcquire(spec: TextSpec): void {
    try {
      this.transform.setPosition(spec.position.x, spec.position.y);
      this.label.setLayer(spec.layer ?? "default");
      if (spec.style !== this.style) {
        this.label.setStyle(
          this.font === undefined
            ? spec.style
            : { ...spec.style, fontFamily: this.font },
        );
        this.style = spec.style;
      }
      this.label.setText(spec.text);
      this.opacity.setFactor(1);
    } catch (error) {
      // A failed layer or style assignment must not consume a slot.
      this.destroy();
      throw error;
    }
  }
}

/**
 * Shared by floating text and damage number cues on any entity in one scene.
 * Scene exit disposes all labels. A full pool skips only the new visual.
 */
export class FeelTextPool {
  private readonly labels: EntityPool<PooledLabel, number>;
  private skipped = 0;

  constructor(
    private readonly scene: Scene,
    options: FeelTextPoolOptions = {},
  ) {
    const capacity = options.capacity ?? 32;
    if (!Number.isSafeInteger(capacity) || capacity < 1) {
      throw new Error(
        `FeelTextPool: capacity must be a positive integer, got ${capacity}.`,
      );
    }
    const font = options.bitmapFont;
    if (font !== undefined && !font.trim()) {
      throw new Error(
        "FeelTextPool: bitmapFont must be a non-empty family name.",
      );
    }
    this.labels = new EntityPool(scene, PooledLabel, {
      prewarm: capacity,
      maxSize: capacity,
      setup: { font },
    });
  }

  /** Number of labels available in total, including live ones. */
  get size(): number {
    return this.labels.size;
  }

  /** Labels currently in use. */
  get active(): number {
    return this.labels.leased;
  }

  /** Total visuals skipped because all labels were in use. */
  get dropped(): number {
    return this.skipped;
  }

  /** Release all labels early. No more plays can use this pool. */
  dispose(): void {
    this.labels.dispose();
  }

  /** @internal Acquired labels belong to one timed effect until it finishes. */
  _acquire(scene: Scene, spec: TextSpec): PooledLabel | undefined {
    if (scene !== this.scene) {
      throw new Error(
        "FeelTextPool: a cue and its text pool must belong to the same scene.",
      );
    }
    const label = this.labels.acquire(spec);
    if (!label) this.skipped++;
    return label;
  }
}
