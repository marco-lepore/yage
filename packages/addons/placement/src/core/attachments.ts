import type { PlacedObject } from "./types.js";

/** The root and all objects attached to it, in any snapshot order. */
export function subtreeIds(
  objects: readonly PlacedObject[],
  root: string,
): Set<string> {
  const ids = new Set([root]);
  // A child can precede its parent. Stop as soon as a pass finds no new IDs.
  let previousSize: number;
  do {
    previousSize = ids.size;
    for (const item of objects)
      if (item.attachment && ids.has(item.attachment.parent)) ids.add(item.id);
  } while (ids.size !== previousSize);
  return ids;
}
