import {
  ErrorBoundaryKey,
  Transform,
  type Entity,
  type ErrorBoundary,
} from "@yagejs/core";
import {
  ContainerComponent,
  GraphicsComponent,
  RendererKey,
  SceneRenderTreeKey,
  type DrawingPart,
  type GroupPart,
  type RendererPlugin,
} from "@yagejs/renderer";
import type { CoachPresenter } from "../CoachController.js";
import type { CoachFrame } from "../core/CoachSession.js";
import { call, checkNumber } from "../core/checks.js";
import {
  cardLines,
  cardWidth,
  coachGestureBounds,
  placeCoachCard,
  safeRect,
  unionRect,
  type CoachInsets,
  type CoachRect,
} from "../core/layout.js";
import {
  drawBlocker,
  drawCoachCard,
  drawCoachHand,
  drawGesture,
  drawSpotlight,
  resolveTheme,
  type CoachDrawing,
  type CoachTheme,
} from "./drawing.js";

export interface CoachViewOptions extends CoachDrawing {
  readonly theme?: Partial<CoachTheme>;
  /** Extra insets within the renderer's visible virtual rectangle, in virtual pixels. */
  readonly insets?: () => CoachInsets;
  /** Stop the pulse, gesture loop and card shake. */
  readonly reducedMotion?: () => boolean;
}

interface Surface {
  entity: Entity;
  renderer: RendererPlugin;
  boundary: ErrorBoundary;
  blocker: GraphicsComponent;
  visuals: ContainerComponent;
  spotlight: DrawingPart;
  card: GroupPart;
  hand: DrawingPart;
}

/** Screen-space spotlight, card and ghost gesture. Mount through CoachController or drive render() directly. */
export class CoachView implements CoachPresenter {
  private surface: Surface | undefined;
  private readonly theme: CoachTheme;
  private measured:
    | { width: number; height: number; lines: readonly string[] }
    | undefined;
  private bounds: CoachRect | null = null;

  constructor(private readonly options: CoachViewOptions = {}) {
    this.theme = resolveTheme(options.theme);
  }

  get cardRect(): CoachRect | null {
    return this.bounds;
  }

  mount(host: Entity): void {
    if (this.surface)
      throw new Error("CoachView.mount: view is already mounted");
    const { scene } = host;
    const { layer } = this.theme;
    const renderer = scene.use(RendererKey);
    const boundary = scene.use(ErrorBoundaryKey);
    // Keep virtual controls (1080) above the coach and inventory (1070) below it.
    scene
      .tryResolveScoped(SceneRenderTreeKey)
      ?.ensureLayer({ name: layer, order: 1075, space: "screen" });
    // An independent screen origin keeps a moving host's transform out of hit testing.
    const entity = scene.spawn("coach-overlay");
    entity.add(new Transform());
    const blocker = entity.add(
      new GraphicsComponent({ layer, visible: false, interactive: {} }),
    );
    const visuals = entity.add(
      new ContainerComponent({ layer, visible: false }),
    );
    this.surface = {
      entity,
      renderer,
      boundary,
      blocker,
      visuals,
      spotlight: visuals.addDrawing(),
      card: visuals.addGroup(),
      hand: visuals.addDrawing(),
    };
  }

  render(frame: CoachFrame | null): void {
    const s = this.surface;
    if (!s || s.entity.isDestroyed) return;
    s.visuals.visible = !!frame;
    s.blocker.visible = !!frame?.blocking;
    if (!frame) {
      this.bounds = null;
      return;
    }
    const size = s.renderer.virtualSize;
    const reduced = this.options.reducedMotion
      ? call(s.boundary, "reducedMotion", this.options.reducedMotion)
      : false;
    if (frame.blocking)
      s.blocker.draw((g) => drawBlocker(g, frame.spotlight, size));
    s.spotlight.draw((g) => drawSpotlight(g, frame, size, this.theme, reduced));
    this.placeCard(s, frame, reduced);
    const drawHand = this.options.drawHand;
    s.hand.draw((g) =>
      drawGesture(
        g,
        frame,
        this.theme,
        reduced,
        drawHand
          ? (drawing, ctx) =>
              call(s.boundary, "drawHand", () => drawHand(drawing, ctx))
          : drawCoachHand,
      ),
    );
  }

  dispose(): void {
    const s = this.surface;
    this.surface = undefined;
    this.bounds = null;
    this.measured = undefined;
    if (s && !s.entity.isDestroyed) s.entity.destroy();
  }

  private placeCard(s: Surface, frame: CoachFrame, reduced: boolean): void {
    const viewport = s.renderer.visibleVirtualRect;
    const insets = this.options.insets
      ? call(s.boundary, "insets", this.options.insets)
      : undefined;
    if (insets)
      for (const [side, value] of Object.entries(insets))
        checkNumber(`insets.${side}`, value, 0);
    const local = safeRect(viewport, insets);
    const safe = { ...local, x: local.x + viewport.x, y: local.y + viewport.y };
    s.card.visible = safe.width > 0 && safe.height > 0;
    if (!s.card.visible) {
      this.bounds = null;
      return;
    }
    // Wrap at the available width. Scale only when even the wrapped text is too tall or narrow.
    const width = Math.max(
      2 * this.theme.padding + this.theme.fontSize,
      cardWidth(safe, this.theme.maxWidth),
    );
    const lines = cardLines(frame.step.text, frame.input);
    const old = this.measured;
    const same =
      old &&
      old.width === width &&
      old.lines.length === lines.length &&
      old.lines.every((line, i) => line === lines[i]);
    const height = same ? old.height : this.buildCard(s, width, lines);
    if (!same) this.measured = { width, height, lines };
    const scale = Math.min(
      1,
      cardWidth(safe, this.theme.maxWidth) / width,
      safe.height / height,
    );
    const hand = coachGestureBounds(frame.gesture, this.theme.handScale);
    const anchor = frame.cardNear ?? unionRect(frame.spotlight, hand);
    const avoid = frame.cardNear
      ? [...frame.avoid, frame.spotlight, hand]
      : frame.avoid;
    const { rect } = placeCoachCard(
      anchor,
      { width: width * scale, height: height * scale },
      safe,
      avoid,
    );
    const x = Math.max(
      safe.x,
      Math.min(
        safe.x + safe.width - rect.width,
        rect.x + (reduced ? 0 : frame.nudge),
      ),
    );
    this.bounds = { ...rect, x };
    s.card.position = this.bounds;
    s.card.scale = scale;
  }

  private buildCard(
    s: Surface,
    width: number,
    lines: readonly string[],
  ): number {
    const t = this.theme;
    const card = s.card;
    card.clear();
    const background = card.addGroup();
    const labels = card.addGroup();
    let y = t.padding + t.headerHeight;
    for (const [i, text] of lines.entries()) {
      const label = labels.addText({
        text,
        position: { x: t.padding, y },
        style: {
          fontFamily: t.fontFamily,
          fontWeight: t.fontWeight,
          fontSize: i === 0 ? t.fontSize : t.fontSize * 0.85,
          fill: i === 0 ? t.textColor : t.subColor,
          wordWrap: true,
          wordWrapWidth: width - 2 * t.padding,
          breakWords: true,
        },
      });
      y += label.localBounds.height + 6;
    }
    const height = y - 6 + t.padding;
    const draw = this.options.drawCard ?? drawCoachCard;
    const keep = call(s.boundary, "drawCard", () =>
      draw(background, { width, height, theme: t, lines }),
    );
    labels.visible = keep === true;
    return height;
  }
}
