import type { Vec2Like } from "@yagejs/core";
import type {
  ColliderConfig,
  ColliderPartConfig,
  ColliderShape,
} from "./types.js";

function copyPoint({ x, y }: Vec2Like) {
  return { x, y };
}

/** @internal Keep authored geometry stable when the next scale change rebuilds it. */
export function copyColliderShape(shape: ColliderShape): ColliderShape {
  if (shape.type === "polygon" || shape.type === "polyline") {
    return { ...shape, vertices: shape.vertices.map(copyPoint) };
  }
  return { ...shape };
}

/** @internal Each component owns its settings, including repeated parts. */
export function copyColliderConfig(config: ColliderConfig): ColliderConfig {
  const copy = { ...config };
  if (copy.parts) copy.parts = copy.parts.map((part) => ({ ...part }));
  for (const part of colliderParts(copy)) {
    part.shape = copyColliderShape(part.shape);
    if (part.offset) part.offset = copyPoint(part.offset);
  }
  if (copy.oneWay) {
    copy.oneWay = { ...copy.oneWay };
    const { direction } = copy.oneWay;
    if (direction) copy.oneWay.direction = copyPoint(direction);
  }
  return copy;
}

/** @internal Return the ordered geometry entries for a collider config. */
export function colliderParts(config: ColliderConfig): ColliderPartConfig[] {
  return "parts" in config ? config.parts : [config];
}

/** @internal Return one geometry entry. The caller validates the index. */
export function colliderPart(
  config: ColliderConfig,
  index: number,
): ColliderPartConfig {
  return colliderParts(config)[index] as ColliderPartConfig;
}

/** @internal Stable key for one directed Rapier collider pair. */
export function colliderPairKey(
  selfHandle: number,
  otherHandle: number,
): string {
  return `${selfHandle}:${otherHandle}`;
}
