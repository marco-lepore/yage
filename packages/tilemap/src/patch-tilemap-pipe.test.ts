// @vitest-environment happy-dom
import { CompositeTilemap, Tilemap, TilemapPipe } from "@pixi/tilemap";
import { Matrix } from "pixi.js";
import { expect, it, vi } from "vitest";
import { patchTilemapPipe } from "./patch-tilemap-pipe.js";

it("draws with the current group and filter offset without reading GPU buffers", () => {
  patchTilemapPipe();
  const execute = vi.fn();
  const transform = new Matrix();
  const world = new Matrix().translate(20, 15);
  const frame = new Float32Array(2);
  const pipe = Object.assign(
    Object.create(TilemapPipe.prototype) as TilemapPipe,
    {
      renderer: {
        globalUniforms: {
          globalUniformData: {
            projectionMatrix: new Matrix().scale(2, 3),
            worldTransformMatrix: world,
            offset: { x: 4, y: 1 },
          },
        },
      },
      adaptor: {
        execute,
        pipe_uniforms: {
          uniforms: { u_proj_trans: transform, u_anim_frame: frame },
          update: vi.fn(),
        },
      },
      tileAnim: [1, 2],
    },
  );
  const parent = new CompositeTilemap();
  parent.tileAnim = [7, 9];
  const tilemap = parent.addChild(new Tilemap());
  tilemap.compositeParent = true;
  tilemap.groupTransform.translate(5, 6);

  pipe.execute({ tilemap });
  expect(transform.apply({ x: 0, y: 0 })).toMatchObject({ x: 42, y: 60 });
  expect(world.tx).toBe(20);
  expect(world.ty).toBe(15);
  expect([...frame]).toEqual([7, 9]);
  expect(execute).toHaveBeenCalledWith(pipe, tilemap);
});
