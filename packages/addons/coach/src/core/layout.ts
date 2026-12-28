import type { Vec2Like } from "@yagejs/core";

export interface CoachRect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}
export interface CoachInsets {
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
  readonly left: number;
}
export const NO_INSETS: Readonly<CoachInsets> = Object.freeze({
  top: 0,
  right: 0,
  bottom: 0,
  left: 0,
});

export const inside = (r: CoachRect, x: number, y: number): boolean =>
  x >= r.x && x < r.x + r.width && y >= r.y && y < r.y + r.height;

export const growRect = (r: CoachRect, by: number): CoachRect => ({
  x: r.x - by,
  y: r.y - by,
  width: r.width + 2 * by,
  height: r.height + 2 * by,
});

/** The screen minus the safe insets (and a margin). */
export function safeRect(
  view: { width: number; height: number },
  insets: CoachInsets = NO_INSETS,
  margin = 12,
): CoachRect {
  return {
    x: insets.left + margin,
    y: insets.top + margin,
    width: Math.max(0, view.width - insets.left - insets.right - 2 * margin),
    height: Math.max(0, view.height - insets.top - insets.bottom - 2 * margin),
  };
}

/**
 * The part of the spotlight to cut out of the dim: the spot kept `inset` px
 * inside the view, or null when nothing of it is left to cut. A hole that
 * touches or crosses the dim rect's border triangulates into a wedge (half
 * the dim drawn as a triangle), so it is clamped first.
 * A spot already that far inside comes back as the same object, unchanged.
 */
export function spotCut(
  spot: CoachRect | null,
  view: { width: number; height: number },
  inset = 1,
): CoachRect | null {
  if (!spot) return null;
  const x0 = Math.max(spot.x, inset);
  const y0 = Math.max(spot.y, inset);
  const x1 = Math.min(spot.x + spot.width, view.width - inset);
  const y1 = Math.min(spot.y + spot.height, view.height - inset);
  if (!(x1 > x0 && y1 > y0)) return null;
  if (
    x0 === spot.x &&
    y0 === spot.y &&
    x1 === spot.x + spot.width &&
    y1 === spot.y + spot.height
  )
    return spot;
  return { x: x0, y: y0, width: x1 - x0, height: y1 - y0 };
}

/**
 * Should the dim layer take a pointer at (x, y)? Only when blocking, and never
 * inside the spotlight: that control keeps its real pointer.
 */
export function dimTakesPointer(
  blocking: boolean,
  spot: CoachRect | null,
  x: number,
  y: number,
): boolean {
  if (!blocking) return false;
  return !(spot && inside(spot, x, y));
}

export type CoachCardSide = "above" | "below" | "left" | "right" | "over";

export interface CoachCardPlacement {
  readonly rect: CoachRect;
  readonly side: CoachCardSide;
}

/**
 * Place a card (`width` x `height`) beside the spotlight inside `safe`: below, else
 * above, else to the side with room, else at the roomier end of the safe area,
 * always clamped on screen. The card's width shrinks to fit a narrow screen;
 * give it the height measured at that width (see `cardWidth`).
 */
export function placeCard(
  spot: CoachRect | null,
  card: { width: number; height: number },
  safe: CoachRect,
  gap = 16,
): CoachCardPlacement {
  const width = Math.min(card.width, safe.width);
  const height = Math.min(card.height, safe.height);
  const clampX = (x: number): number =>
    Math.min(Math.max(x, safe.x), safe.x + safe.width - width);
  const clampY = (y: number): number =>
    Math.min(Math.max(y, safe.y), safe.y + safe.height - height);
  if (!spot)
    return {
      rect: {
        x: safe.x + (safe.width - width) / 2,
        y: clampY(safe.y + safe.height * 0.28),
        width,
        height,
      },
      side: "over",
    };
  const cx = spot.x + spot.width / 2;
  const cy = spot.y + spot.height / 2;
  const spaceBelow = safe.y + safe.height - (spot.y + spot.height);
  const spaceAbove = spot.y - safe.y;
  if (spaceBelow >= height + gap)
    return {
      rect: {
        x: clampX(cx - width / 2),
        y: clampY(spot.y + spot.height + gap),
        width,
        height,
      },
      side: "below",
    };
  if (spaceAbove >= height + gap)
    return {
      rect: {
        x: clampX(cx - width / 2),
        y: clampY(spot.y - gap - height),
        width,
        height,
      },
      side: "above",
    };
  const spaceRight = safe.x + safe.width - (spot.x + spot.width);
  const spaceLeft = spot.x - safe.x;
  if (spaceRight >= width + gap && spaceRight >= spaceLeft)
    return {
      rect: {
        x: clampX(spot.x + spot.width + gap),
        y: clampY(cy - height / 2),
        width,
        height,
      },
      side: "right",
    };
  if (spaceLeft >= width + gap)
    return {
      rect: {
        x: clampX(spot.x - gap - width),
        y: clampY(cy - height / 2),
        width,
        height,
      },
      side: "left",
    };
  const top = spaceAbove >= spaceBelow;
  return {
    rect: {
      x: clampX(cx - width / 2),
      y: top ? safe.y : safe.y + safe.height - height,
      width,
      height,
    },
    side: "over",
  };
}

const overlapArea = (a: CoachRect, b: CoachRect): number =>
  Math.max(0, Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x)) *
  Math.max(0, Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y));

/**
 * Prefer below, above, then beside the anchor. When other controls occupy that
 * space, try the edges of the safe area and the obstacles. Rank candidates by
 * overlap with the anchor, then other obstacles, then distance from the anchor.
 */
export function placeCoachCard(
  anchor: CoachRect | null,
  card: { width: number; height: number },
  safe: CoachRect,
  avoid: readonly (CoachRect | null | undefined)[] = [],
  gap = 16,
): CoachCardPlacement {
  const first = placeCard(anchor, card, safe, gap);
  const boxes = avoid.filter(
    (r): r is CoachRect =>
      !!r && r.width > 0 && r.height > 0 && overlapArea(r, safe) > 0,
  );
  if (boxes.length === 0) return first;
  const { width, height } = first.rect;
  const cost = (r: CoachRect): number =>
    boxes.reduce((n, b) => n + overlapArea(r, b), 0);
  if (cost(first.rect) === 0 && (!anchor || !overlapArea(first.rect, anchor)))
    return first;
  const clampX = (x: number): number =>
    Math.min(Math.max(x, safe.x), safe.x + safe.width - width);
  const clampY = (y: number): number =>
    Math.min(Math.max(y, safe.y), safe.y + safe.height - height);
  const edges = anchor ? [anchor, ...boxes] : boxes;
  const xs = [first.rect.x, safe.x, safe.x + safe.width - width];
  const ys = [first.rect.y, safe.y, safe.y + safe.height - height];
  for (const e of edges) {
    xs.push(
      e.x + e.width + gap,
      e.x - gap - width,
      e.x + e.width / 2 - width / 2,
    );
    ys.push(e.y + e.height + gap, e.y - gap - height);
  }
  const ax = anchor ? anchor.x + anchor.width / 2 : first.rect.x + width / 2;
  const ay = anchor ? anchor.y + anchor.height / 2 : first.rect.y + height / 2;
  let rect = first.rect;
  let bestAnchor = Infinity,
    bestCost = Infinity,
    bestDistance = Infinity;
  const candidatesY = new Set(ys.map(clampY));
  for (const x of new Set(xs.map(clampX))) {
    for (const y of candidatesY) {
      const candidate = { x, y, width, height };
      const anchored = anchor ? overlapArea(candidate, anchor) : 0;
      if (anchored > bestAnchor) continue;
      const covered = cost(candidate);
      const distance = Math.hypot(x + width / 2 - ax, y + height / 2 - ay);
      if (
        anchored < bestAnchor ||
        covered < bestCost ||
        (covered === bestCost && distance < bestDistance)
      ) {
        rect = candidate;
        bestAnchor = anchored;
        bestCost = covered;
        bestDistance = distance;
      }
    }
  }
  if (!anchor) return { rect, side: "over" };
  const side: CoachCardSide =
    rect.y >= anchor.y + anchor.height
      ? "below"
      : rect.y + height <= anchor.y
        ? "above"
        : rect.x >= anchor.x + anchor.width
          ? "right"
          : rect.x + width <= anchor.x
            ? "left"
            : "over";
  return { rect, side };
}

/** The smallest rect holding both (either may be null). */
export function unionRect(
  a: CoachRect | null,
  b: CoachRect | null,
): CoachRect | null {
  if (!a) return b;
  if (!b) return a;
  const x = Math.min(a.x, b.x),
    y = Math.min(a.y, b.y);
  return {
    x,
    y,
    width: Math.max(a.x + a.width, b.x + b.width) - x,
    height: Math.max(a.y + a.height, b.y + b.height) - y,
  };
}

/**
 * Where the ghost hand can be over a gesture's loop: every point of its path, widened by the hand
 * (a finger reaching up to the point from below: `reach` px under it, `half` px either side). The card
 * is placed clear of this as well as of the spotlight, so the hand never covers the card's text.
 */
export function coachGestureBounds(
  g: CoachGesture | null,
  scale = 1,
  reach = 96,
  half = 34,
): CoachRect | null {
  if (!g) return null;
  const pts = pathPoints(g);
  const xs = pts.map((p) => p.x),
    ys = pts.map((p) => p.y);
  const x0 = Math.min(...xs) - half * scale,
    x1 = Math.max(...xs) + half * scale;
  const y0 = Math.min(...ys) - 16 * scale,
    y1 = Math.max(...ys) + reach * scale;
  return { x: x0, y: y0, width: x1 - x0, height: y1 - y0 };
}

/** The card's width for a screen: `max` on a roomy one, the safe width on a phone. */
export const cardWidth = (safe: CoachRect, max = 360): number =>
  Math.min(max, safe.width);

export type CoachGesture =
  | { readonly kind: "tap" | "hold"; readonly from: Vec2Like }
  | {
      readonly kind: "drag" | "swipe";
      readonly from: Vec2Like;
      readonly to: Vec2Like;
      readonly via?: readonly Vec2Like[];
    };

export interface CoachGesturePose {
  /** The fingertip. */
  readonly at: Vec2Like;
  /** 0 up .. 1 pressed. */
  readonly press: number;
  /** 0..1 fade of the hand. */
  readonly alpha: number;
  /** 0..1 how far along the path (drag and swipe). */
  readonly progress: number;
  /** 0..1 progress of the tap ring or the hold's fill; -1 when none. */
  readonly ring: number;
}

/** Seconds one loop of a gesture lasts. */
function gestureLoop(kind: CoachGesture["kind"]): number {
  return kind === "tap"
    ? 1.2
    : kind === "hold"
      ? 1.8
      : kind === "swipe"
        ? 1.1
        : 2.0;
}

export function pathPoints(g: CoachGesture): Vec2Like[] {
  return g.kind === "drag" || g.kind === "swipe"
    ? [g.from, ...(g.via ?? []), g.to]
    : [g.from];
}

function pathLength(points: readonly Vec2Like[]): number {
  let total = 0;
  let previous = points[0];
  for (const point of points) {
    if (previous)
      total += Math.hypot(point.x - previous.x, point.y - previous.y);
    previous = point;
  }
  return total;
}

/** The point `k` (0..1) of the way along a polyline. */
export function along(points: readonly Vec2Like[], k: number): Vec2Like {
  let start = points[0];
  if (!start) return { x: 0, y: 0 };
  let left = clamp01(k) * pathLength(points);
  for (const end of points) {
    const length = Math.hypot(end.x - start.x, end.y - start.y);
    if (length && left <= length) {
      const f = left / length;
      return {
        x: start.x + (end.x - start.x) * f,
        y: start.y + (end.y - start.y) * f,
      };
    }
    start = end;
    left -= length;
  }
  return { x: start.x, y: start.y };
}

const ease = (t: number): number => t * t * (3 - 2 * t);
const clamp01 = (t: number): number => Math.min(1, Math.max(0, t));

/**
 * Where the ghost hand is `t` seconds in. With `reduced` motion nothing loops
 * or pulses: the hand rests at the start (the view draws the arrow), and the
 * pose never changes.
 */
export function coachGesturePose(
  g: CoachGesture,
  t: number,
  reduced = false,
): CoachGesturePose {
  const pts = pathPoints(g);
  if (reduced)
    return {
      at: { ...g.from },
      press: g.kind === "hold" ? 1 : 0,
      alpha: 1,
      progress: 0,
      ring: -1,
    };
  const loop = gestureLoop(g.kind);
  const b = (((t % loop) + loop) % loop) / loop;
  switch (g.kind) {
    case "tap": {
      const press = b < 0.25 ? b / 0.25 : 1 - clamp01((b - 0.25) / 0.2);
      return {
        at: { ...g.from },
        press,
        alpha: b > 0.85 ? 1 - (b - 0.85) / 0.15 : 1,
        progress: 0,
        ring: b > 0.2 ? clamp01((b - 0.2) / 0.7) : -1,
      };
    }
    case "hold":
      return {
        at: { ...g.from },
        press: clamp01(b / 0.15),
        alpha: b > 0.9 ? 1 - (b - 0.9) / 0.1 : 1,
        progress: 0,
        ring: clamp01((b - 0.15) / 0.7),
      };
    case "drag": {
      const k = b < 0.15 ? 0 : b < 0.75 ? ease((b - 0.15) / 0.6) : 1;
      return {
        at: along(pts, k),
        press: b < 0.1 ? b / 0.1 : b > 0.9 ? 1 - (b - 0.9) / 0.1 : 1,
        alpha: b > 0.92 ? 1 - (b - 0.92) / 0.08 : 1,
        progress: k,
        ring: -1,
      };
    }
    case "swipe": {
      const k = ease(clamp01(b / 0.7));
      return {
        at: along(pts, k),
        press: b < 0.7 ? 1 : 0,
        alpha: b < 0.7 ? 1 : 1 - (b - 0.7) / 0.3,
        progress: k,
        ring: -1,
      };
    }
  }
}

/** Which input the player last used: the card shows the matching words. */
export type CoachInputKind = "touch" | "keyboard" | "mouse" | "gamepad";

export interface CoachText {
  /** The line for everyone. */
  readonly text: string;
  /** Shown only after a keyboard press (e.g. "Or press Space"). */
  readonly keyboard?: string;
  /** Shown only on touch (e.g. "Use your thumb"). */
  readonly touch?: string;
  readonly gamepad?: string;
}

/** The lines the card shows for the last input. */
export function cardLines(t: CoachText, input: CoachInputKind): string[] {
  const out = [t.text];
  if (input === "keyboard" && t.keyboard) out.push(t.keyboard);
  if (input === "touch" && t.touch) out.push(t.touch);
  if (input === "gamepad" && t.gamepad) out.push(t.gamepad);
  return out;
}
