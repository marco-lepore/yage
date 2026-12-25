// The pinned package ships types, but its ESM declarations re-export
// extensionless paths that NodeNext cannot resolve. Describe only the
// runtime members used by the loader, display and render pipe patch.
declare module "@pixi/tilemap" {
  import {
    Container,
    Matrix,
    Renderer,
    State,
    Texture,
    TextureSource,
  } from "pixi.js";

  export class CompositeTilemap extends Container {
    tileAnim: [number, number] | null;
    tileset(textures: TextureSource[]): this;
    tile(
      tileTexture: Texture | TextureSource | string | number,
      x: number,
      y: number,
      options?: {
        u?: number;
        v?: number;
        tileWidth?: number;
        tileHeight?: number;
        animX?: number;
        animY?: number;
        rotate?: number;
        animCountX?: number;
        animCountY?: number;
        animDivisor?: number;
        alpha?: number;
      },
    ): this;
    clear(): this;
  }

  export class TilemapPipe {
    readonly renderer: Renderer;
    tileAnim: [number, number];
    readonly adaptor: {
      pipe_uniforms: {
        uniforms: { u_proj_trans: Matrix; u_anim_frame: Float32Array };
        update(): void;
      };
      execute(pipe: TilemapPipe, tilemap: Tilemap): void;
    };
    execute(instruction: { tilemap: Tilemap }): void;
  }

  export class Tilemap extends Container {
    state: State;
    compositeParent: boolean;
    tile(
      tileTexture: Texture | TextureSource | string | number,
      x: number,
      y: number,
      options?: Record<string, unknown>,
    ): this;
    clear(): this;
  }
}
