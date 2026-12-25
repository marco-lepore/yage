import { TilemapPipe } from "@pixi/tilemap";
import type { CompositeTilemap } from "@pixi/tilemap";

const PATCHED_FLAG = Symbol.for("yage:tilemap-pipe-patched");

/**
 * TilemapPlugin.install patches the shared pipe once, even across imports.
 * Recheck both matrix reads in TilemapPipe.execute before moving off the
 * pinned @pixi/tilemap 5.0.2.
 */
export function patchTilemapPipe(): void {
  const proto = TilemapPipe.prototype as TilemapPipe & {
    [PATCHED_FLAG]?: boolean;
  };
  if (proto[PATCHED_FLAG]) return;
  proto[PATCHED_FLAG] = true;

  proto.execute = function patchedExecute({ tilemap }): void {
    if (!tilemap.isRenderable) return;
    tilemap.state.blendMode = tilemap.groupBlendMode;

    // A popped filter can leave stale entries in _activeUniforms, and
    // WebGPU binds a buffer instead of a uniform group. Both backends
    // expose the current matrices and filter offset here.
    const { projectionMatrix, worldTransformMatrix, offset } =
      this.renderer.globalUniforms.globalUniformData;
    const pipe = this.adaptor.pipe_uniforms;
    const { u_proj_trans, u_anim_frame } = pipe.uniforms;
    // The global world matrix already includes the parent render group.
    u_proj_trans
      .copyFrom(worldTransformMatrix)
      .translate(-offset.x, -offset.y)
      .prepend(projectionMatrix)
      .append(tilemap.groupTransform);

    const parent = tilemap.compositeParent
      ? (tilemap.parent as CompositeTilemap)
      : null;
    const frame = parent?.tileAnim ?? this.tileAnim;
    u_anim_frame[0] = frame[0];
    u_anim_frame[1] = frame[1];
    pipe.update();
    this.adaptor.execute(this, tilemap);
  };
}
