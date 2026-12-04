import type { CameraComponent } from "./CameraComponent.js";

/**
 * The order cameras of one scene are applied in: ascending `priority`, then
 * ascending entity id (creation order) among equal priorities. Where cameras
 * bind the same layer, the later one wins, so the last camera in this order
 * is the scene's primary camera.
 */
export function compareCameras(a: CameraComponent, b: CameraComponent): number {
  return a.priority - b.priority || a.entity.id - b.entity.id;
}

/**
 * A scene's primary camera among `cameras`: the effectively enabled camera
 * with the highest `priority`, and among equal priorities the one whose
 * entity was created last (the highest entity id). `null` when none is
 * enabled. The renderer applies cameras, lighting reads its camera and input
 * converts pointer positions by this one rule.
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
