import type { GraphicsCapabilities } from "./GraphicsCapabilities.js";
import type { TextureResource, TextureSourceResource } from "./public-types.js";

/** One source at its actual texel dimensions, regardless of how many frames share it. */
export interface TextureBudgetEntry {
  readonly id: number;
  readonly label: string;
  /** Scene or layer, "game" for other live targets, null for unattributed backend textures. */
  readonly owner: string | null;
  readonly pixelWidth: number;
  readonly pixelHeight: number;
  readonly format: string;
  /** Estimated base-level bytes, or null if the format has no estimate. */
  readonly estimatedBytes: number | null;
}

/** A snapshot without live texture references. */
export interface TextureBudget {
  /** Sum of known estimates. Excludes mipmaps, extra samples and driver overhead. */
  readonly estimatedBytes: number;
  readonly unknownSourceCount: number;
  readonly sources: readonly TextureBudgetEntry[];
}

/**
 * The `"graphics"` Inspector extension, registered by `RendererPlugin` when
 * an Inspector is installed. Read it with
 * `inspector.getExtension<GraphicsDiagnostics>("graphics")`.
 */
export interface GraphicsDiagnostics {
  /** The same object `RendererPlugin.capabilities` returns. */
  capabilities(): GraphicsCapabilities;
  /** Whether the context is lost right now. */
  contextLost(): boolean;
  /** Live render targets and backend-managed sources, counted once each. */
  textureBudget(): TextureBudget;
}

/** Only estimate formats whose uncompressed bytes per texel are known. */
function bytesPerTexel(format: string): number | null {
  const match =
    /^(r|rg|rgba|bgra)(8|16|32)(?:unorm|snorm|uint|sint|float)(?:-srgb)?$/.exec(
      format,
    );
  if (match?.[1]) return (match[1].length * Number(match[2])) / 8;
  switch (format) {
    case "rgb9e5ufloat":
    case "rgb10a2unorm":
    case "rg11b10ufloat":
      return 4;
    default:
      return null;
  }
}

/** @internal Walk the renderer's existing owners only on request. */
export function readTextureBudget(
  managed: readonly (TextureSourceResource | null)[],
  targets: Iterable<{ readonly texture: TextureResource }>,
  owned: Iterable<readonly [TextureResource, string]>,
): TextureBudget {
  const owners = new Map<TextureSourceResource, string | null>();
  // Pixi leaves a null slot in managedTextures after an unload.
  for (const source of managed) if (source) owners.set(source, null);
  // A buffer may still be awaiting its first draw. Keep it in the budget
  // even when the backend hasn't uploaded its source yet.
  for (const { texture } of targets) {
    if (!texture.destroyed) owners.set(texture.source, "game");
  }
  for (const [texture, owner] of owned) {
    if (!texture.destroyed) owners.set(texture.source, owner);
  }

  const sources: TextureBudgetEntry[] = [];
  let total = 0;
  let unknownSourceCount = 0;
  for (const [source, owner] of owners) {
    if (source.destroyed) continue;
    const { pixelWidth, pixelHeight, format } = source;
    const bytes = bytesPerTexel(format);
    const estimatedBytes =
      bytes === null
        ? null
        : pixelWidth * pixelHeight * source.depthOrArrayLayers * bytes;
    if (estimatedBytes === null) unknownSourceCount++;
    else total += estimatedBytes;
    sources.push({
      id: source.uid,
      label: source.label ?? "",
      owner,
      pixelWidth,
      pixelHeight,
      format,
      estimatedBytes,
    });
  }
  return { estimatedBytes: total, unknownSourceCount, sources };
}
