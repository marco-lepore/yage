import type { DrawContext, GroupPart, TextStyle } from "@yagejs/renderer";
import { checkNumber } from "../core/checks.js";
import {
  along,
  coachGesturePose,
  pathPoints,
  spotCut,
  type CoachGesture,
  type CoachGesturePose,
  type CoachRect,
} from "../core/layout.js";
import type { CoachFrame } from "../core/CoachSession.js";

/** Override individual values with the presenter's theme option. Sizes are virtual pixels. */
export interface CoachTheme {
  readonly layer: string;
  readonly dimColor: number;
  readonly dimAlpha: number;
  readonly ringColor: number;
  readonly ringWidth: number;
  readonly spotRadius: number;
  readonly cardFill: number;
  readonly cardAlpha: number;
  readonly cardStroke: number;
  readonly cardStrokeWidth: number;
  readonly cardRadius: number;
  readonly padding: number;
  readonly maxWidth: number;
  readonly headerHeight: number;
  readonly textColor: number;
  readonly subColor: number;
  readonly fontFamily: string;
  readonly fontSize: number;
  readonly fontWeight: NonNullable<TextStyle["fontWeight"]>;
  readonly handFill: number;
  readonly handOutline: number;
  readonly handAccent: number;
  readonly handScale: number;
}

export const DEFAULT_COACH_THEME: CoachTheme = Object.freeze({
  layer: "coach",
  dimColor: 0x000000,
  dimAlpha: 0.62,
  ringColor: 0xffd23f,
  ringWidth: 3,
  spotRadius: 14,
  cardFill: 0xffffff,
  cardAlpha: 0.97,
  cardStroke: 0x2b2b33,
  cardStrokeWidth: 2,
  cardRadius: 12,
  padding: 14,
  maxWidth: 340,
  headerHeight: 0,
  textColor: 0x1d1d24,
  subColor: 0x55556a,
  fontFamily: "system-ui, sans-serif",
  fontSize: 18,
  fontWeight: "normal",
  handFill: 0xffffff,
  handOutline: 0x2b2b33,
  handAccent: 0xffd23f,
  handScale: 1,
});

export function resolveTheme(overrides?: Partial<CoachTheme>): CoachTheme {
  const theme = { ...DEFAULT_COACH_THEME, ...overrides };
  for (const [name, value] of Object.entries(theme)) {
    if (typeof value === "number")
      checkNumber(name, value, 0, name.endsWith("Alpha") ? 1 : Infinity);
  }
  if (
    theme.maxWidth <= 2 * theme.padding ||
    !theme.fontSize ||
    !theme.handScale
  )
    throw new Error(
      "Coach: maxWidth must exceed twice the padding, fontSize and handScale must be positive",
    );
  return theme;
}

export interface CoachCardContext {
  readonly width: number;
  readonly height: number;
  readonly lines: readonly string[];
  readonly theme: CoachTheme;
}

export interface CoachHandContext extends CoachGesturePose {
  readonly gesture: CoachGesture;
  readonly elapsed: number;
  readonly reducedMotion: boolean;
  readonly theme: CoachTheme;
}

export interface CoachDrawing {
  /** Draw the card at local (0,0). Return true to keep the measured text above the custom artwork. */
  readonly drawCard?: (card: GroupPart, context: CoachCardContext) => boolean;
  /** Replace the finger. The presenter still draws the gesture trail and tap rings. */
  readonly drawHand?: (g: DrawContext, context: CoachHandContext) => void;
}

export function drawCoachCard(
  card: GroupPart,
  { width, height, theme: t }: CoachCardContext,
): boolean {
  card
    .addDrawing()
    .draw((g) =>
      g
        .roundRect(0, 0, width, height, t.cardRadius)
        .fill({ color: t.cardFill, alpha: t.cardAlpha })
        .stroke({ color: t.cardStroke, width: t.cardStrokeWidth }),
    );
  return true;
}

export function drawCoachHand(g: DrawContext, c: CoachHandContext): void {
  const k = c.theme.handScale;
  // Index finger, folded fingers and thumb, drawn relative to the fingertip.
  g.save()
    .translateTransform(c.at.x, c.at.y + (1 - c.press) * 4 * k)
    .scaleTransform(k)
    .moveTo(-7, 32)
    .lineTo(-7, 7)
    .bezierCurveTo(-7, -3, 7, -3, 7, 7)
    .lineTo(7, 25)
    .quadraticCurveTo(16, 21, 18, 30)
    .quadraticCurveTo(26, 28, 27, 37)
    .quadraticCurveTo(33, 38, 32, 49)
    .lineTo(30, 60)
    .quadraticCurveTo(29, 65, 25, 70)
    .lineTo(24, 78)
    .lineTo(-5, 78)
    .lineTo(-6, 71)
    .quadraticCurveTo(-10, 65, -15, 59)
    .lineTo(-27, 43)
    .bezierCurveTo(-33, 34, -23, 29, -17, 35)
    .lineTo(-7, 44)
    .closePath()
    .fill({ color: c.theme.handFill, alpha: c.alpha })
    .stroke({
      width: 2.5,
      color: c.theme.handOutline,
      alpha: c.alpha,
      join: "round",
    })
    .moveTo(7, 25)
    .lineTo(7, 36)
    .moveTo(18, 30)
    .lineTo(18, 39)
    .moveTo(27, 37)
    .lineTo(26, 43)
    .stroke({
      width: 2,
      color: c.theme.handOutline,
      alpha: c.alpha,
      cap: "round",
    })
    .restore();
}

export function drawGesture(
  g: DrawContext,
  frame: CoachFrame,
  theme: CoachTheme,
  reduced: boolean,
  hand: NonNullable<CoachDrawing["drawHand"]>,
): void {
  g.clear();
  const { gesture, elapsed } = frame;
  if (!gesture) return;
  const pose = coachGesturePose(gesture, elapsed, reduced);
  const color = theme.handAccent;
  if (gesture.kind === "drag" || gesture.kind === "swipe") {
    const points = pathPoints(gesture);
    for (let i = 0; i < 25; i++) {
      const p = along(points, i / 25);
      g.circle(p.x, p.y, reduced ? 3.5 : 3).fill({ color, alpha: 0.8 });
    }
    const a = along(points, 0.94),
      b = along(points, 1);
    const angle = Math.atan2(b.y - a.y, b.x - a.x);
    g.poly(
      [angle, angle + 2.5, angle - 2.5].map((theta) => ({
        x: b.x + Math.cos(theta) * 14,
        y: b.y + Math.sin(theta) * 14,
      })),
    ).fill({ color });
  } else if (pose.ring >= 0) {
    g.circle(
      pose.at.x,
      pose.at.y,
      (14 + pose.ring * 34) * theme.handScale,
    ).stroke({
      width: 3 * theme.handScale,
      color,
      alpha: gesture.kind === "tap" ? 1 - pose.ring : 0.9,
    });
  }
  hand(g, { ...pose, theme, elapsed, gesture, reducedMotion: reduced });
}

export function drawSpotlight(
  g: DrawContext,
  frame: CoachFrame,
  size: { width: number; height: number },
  theme: CoachTheme,
  reduced: boolean,
): void {
  g.clear();
  const alpha = frame.released ? 0 : (frame.step.dim ?? theme.dimAlpha);
  const spot = frame.spotlight;
  if (alpha > 0) {
    g.rect(0, 0, size.width, size.height).fill({
      color: theme.dimColor,
      alpha,
    });
    const cut = spotCut(spot, size);
    if (cut)
      g.roundRect(
        cut.x,
        cut.y,
        cut.width,
        cut.height,
        Math.min(theme.spotRadius, cut.width / 2, cut.height / 2),
      ).cut();
  }
  if (!spot || !theme.ringWidth) return;
  const pulse = reduced ? 0 : 0.5 + 0.5 * Math.sin(frame.elapsed * 6);
  const grow = pulse * 4;
  g.roundRect(
    spot.x - grow,
    spot.y - grow,
    spot.width + 2 * grow,
    spot.height + 2 * grow,
    Math.min(theme.spotRadius, spot.width / 2, spot.height / 2) + grow,
  ).stroke({
    width: theme.ringWidth,
    color: theme.ringColor,
    alpha: reduced ? 1 : 0.65 + 0.35 * pulse,
  });
}

/** Match blocksAt's rectangular opening, including targets crossing the viewport edge.
 * An independent hit surface works even when the visible dim is fully transparent. */
export function drawBlocker(
  g: DrawContext,
  spot: CoachRect | null,
  size: { width: number; height: number },
): void {
  g.clear();
  const { width, height } = size;
  const hole = spotCut(spot, size, 0);
  if (!hole) g.rect(0, 0, width, height);
  else {
    const right = hole.x + hole.width;
    const bottom = hole.y + hole.height;
    if (hole.y > 0) g.rect(0, 0, width, hole.y);
    if (bottom < height) g.rect(0, bottom, width, height - bottom);
    if (hole.x > 0) g.rect(0, hole.y, hole.x, hole.height);
    if (right < width) g.rect(right, hole.y, width - right, hole.height);
  }
  g.fill({ color: 0, alpha: 0 });
}
