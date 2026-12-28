import type { CameraComponent } from "./CameraComponent.js";

/**
 * A positive result means `a` takes precedence over `b` in the same scene.
 * Higher `priority` wins. Ties go to the most recently created camera
 * entity (highest entity id).
 */
export function compareCameras(a: CameraComponent, b: CameraComponent): number {
  return a.priority - b.priority || a.entity.id - b.entity.id;
}

/**
 * The effectively enabled camera with the highest `priority` in the scene,
 * or `null` if none is enabled. Ties go to the most recently created camera
 * entity. Lighting, pointer input and per-layer rendering share this rule.
 */
export function primaryCamera(
  cameras: Iterable<CameraComponent>,
): CameraComponent | null {
  let primary: CameraComponent | null = null;
  for (const camera of cameras) {
    if (!camera.effectiveEnabled) continue;
    if (!primary || compareCameras(camera, primary) > 0) primary = camera;
  }
  return primary;
}
