import {
  sampleKeyframes,
  interpolate,
  easeLinear,
  easeInQuad,
  easeOutQuad,
  easeInOutCubic,
  easeOutBack,
} from "@yagejs/core";
import type { EasingFunction, Keyframe } from "@yagejs/core";
import { SEQUENCE_CURVE_NAMES } from "./types.js";
import type {
  Point,
  SequenceCurve,
  SequenceDocument,
  SequenceProperty,
  SequenceSample,
  SequenceSampleOptions,
  SequenceTrack,
  SequenceValue,
} from "./types.js";
import { finite, parseSequence, validateSequenceValue } from "./validate.js";

/** The easing function of each named curve. */
export const SEQUENCE_EASINGS: Readonly<
  Record<(typeof SEQUENCE_CURVE_NAMES)[number], EasingFunction>
> = Object.freeze({
  linear: easeLinear,
  hold: (t: number) => (t < 1 ? 0 : 1),
  easeInQuad,
  easeOutQuad,
  easeInOutCubic,
  easeOutBack,
});
function easing(curve: SequenceCurve): EasingFunction {
  if (typeof curve === "string") return SEQUENCE_EASINGS[curve];
  const [x1, y1, x2, y2] = curve.bezier;
  const cubic = (t: number, a: number, b: number): number =>
    3 * (1 - t) ** 2 * t * a + 3 * (1 - t) * t * t * b + t * t * t;
  return (x) => {
    if (x <= 0 || x >= 1) return x;
    let lo = 0;
    let hi = 1;
    for (let i = 0; i < 40; i++) {
      const mid = (lo + hi) / 2;
      if (cubic(mid, x1, x2) < x) lo = mid;
      else hi = mid;
    }
    return cubic((lo + hi) / 2, y1, y2);
  };
}
function mix(
  def: SequenceProperty,
  from: SequenceValue,
  to: SequenceValue,
  weight: number,
): SequenceValue {
  if (weight === 0) return from;
  if (weight === 1) return to;
  if (def.kind === "boolean" || def.kind === "enum")
    return weight < 0.5 ? from : to;
  if (def.kind === "color") {
    let rgb = 0;
    for (const shift of [16, 8, 0]) {
      const channel = interpolate(
        ((from as number) >> shift) & 255,
        ((to as number) >> shift) & 255,
        weight,
      );
      rgb |= Math.round(Math.max(0, Math.min(255, channel))) << shift;
    }
    return rgb;
  }
  return interpolate(from as number | Point, to as number | Point, weight);
}

type PoseValue = Pick<SequenceSample, "value">;
type SampleMode =
  | { kind: "authored" }
  | { kind: "current"; from: readonly PoseValue[] }
  | { kind: "blend"; from: readonly (PoseValue | undefined)[]; weight: number };

const AUTHORED = { kind: "authored" } as const;

interface CompiledTrack {
  track: SequenceTrack;
  def: SequenceProperty;
  keys: Keyframe<number | Point>[];
}
/** A validated immutable asset with reusable curve evaluation. */
export class SequenceClip {
  readonly document: SequenceDocument;
  private readonly compiled: CompiledTrack[];
  constructor(input: unknown) {
    this.document = parseSequence(input);
    this.compiled = this.document.tracks.map((track) => ({
      track,
      def: this.document.targets[track.target]!.properties[track.property]!,
      keys: track.keys.map((k) => ({
        time: k.frame,
        data: k.value as number | Point,
        easing: easing(k.curve),
      })),
    }));
  }
  private positionSpace(
    track: Pick<SequenceTrack, "position">,
    options: SequenceSampleOptions,
  ) {
    const destination = options.rect ?? { x: 0, y: 0, ...this.document.size };
    for (const key of ["x", "y", "width", "height"] as const)
      finite(destination[key], `rect.${key}`);
    if (destination.width <= 0 || destination.height <= 0)
      throw new Error("Sequence: rect dimensions must be > 0");
    if (
      options.fit !== undefined &&
      options.fit !== "stretch" &&
      options.fit !== "contain"
    )
      throw new Error("Sequence: unknown position fit");
    const sx = destination.width / this.document.size.width;
    const sy = destination.height / this.document.size.height;
    const fitX = options.fit === "contain" ? Math.min(sx, sy) : sx;
    const fitY = options.fit === "contain" ? Math.min(sx, sy) : sy;
    if (track.position?.mode === "anchored")
      return {
        x: destination.x + track.position.anchor.x * destination.width,
        y: destination.y + track.position.anchor.y * destination.height,
        width: 1,
        height: 1,
      };
    return {
      x:
        destination.x +
        (destination.width - this.document.size.width * fitX) / 2,
      y:
        destination.y +
        (destination.height - this.document.size.height * fitY) / 2,
      width: fitX,
      height: fitY,
    };
  }
  /** Convert a destination-space position back to an authored track value. */
  unmapPosition(
    trackId: string,
    point: Point,
    options: SequenceSampleOptions = {},
  ): Point {
    const track = this.document.tracks.find((t) => t.id === trackId);
    if (!track?.position)
      throw new Error(
        `SequenceClip.unmapPosition: unknown position track ${trackId}`,
      );
    finite(point.x, "unmapPosition.x");
    finite(point.y, "unmapPosition.y");
    const space = this.positionSpace(track, options);
    const result = {
      x: (point.x - space.x) / space.width,
      y: (point.y - space.y) / space.height,
    };
    finite(result.x, "unmapPosition result.x");
    finite(result.y, "unmapPosition result.y");
    return result;
  }
  /** Sample a pose without events or target mutation. Frame is clamped to the asset. */
  sample(
    frame: number,
    options: SequenceSampleOptions = {},
  ): readonly SequenceSample[] {
    return this._sample(frame, options, AUTHORED);
  }

  /** Mix destination-space samples with this clip, matching by slot and property. */
  blend(
    frame: number,
    from: readonly SequenceSample[],
    weight: number,
    options: SequenceSampleOptions = {},
  ): readonly SequenceSample[] {
    finite(weight, "blend.weight");
    if (weight < 0 || weight > 1)
      throw new Error(
        `SequenceClip.blend: weight must be in 0..1, got ${weight}`,
      );
    const slots = new Map<string, Map<string, SequenceSample>>();
    for (const sample of from) {
      let slot = slots.get(sample.target);
      if (!slot) {
        slot = new Map();
        slots.set(sample.target, slot);
      }
      if (slot.has(sample.property))
        throw new Error(
          `SequenceClip.blend: duplicate ${sample.target}.${sample.property}`,
        );
      slot.set(sample.property, sample);
    }
    const aligned = this.compiled.map(({ track, def }) => {
      const sample = slots.get(track.target)?.get(track.property);
      if (sample)
        validateSequenceValue(
          sample.value,
          def,
          `blend source ${track.target}.${track.property}`,
        );
      return sample;
    });
    return this._sample(frame, options, {
      kind: "blend",
      from: aligned,
      weight,
    });
  }

  /** @internal The player already captures validated properties in track order. */
  _sample(
    frame: number,
    options: SequenceSampleOptions,
    mode: SampleMode,
  ): readonly SequenceSample[] {
    finite(frame, "sample.frame");
    this.positionSpace({ position: { mode: "proportional" } }, options);
    const time = Math.max(0, Math.min(this.document.duration, frame));
    return this.compiled.map(({ track, def, keys }, index) => {
      let value: SequenceValue;
      const source = mode.kind === "authored" ? undefined : mode.from[index];
      const next = track.keys[1];
      let amount = mode.kind === "blend" ? mode.weight : 1;
      if (mode.kind === "current" && next && time < next.frame) {
        // Map the destination key before mixing. The captured starting point
        // is already in destination pixels, including any placement offset.
        value = next.value;
        amount =
          time === 0 || track.keys[0]?.curve === "hold"
            ? 0
            : finite(
                (keys[0]?.easing ?? easeLinear)(time / next.frame),
                "first segment easing",
              );
      } else if (def.kind === "boolean" || def.kind === "enum") {
        value = track.keys[0]!.value;
        for (const key of track.keys) {
          if (key.frame > time) break;
          value = key.value;
        }
      } else if (def.kind === "color") {
        const channels = [16, 8, 0].map((shift) =>
          Math.round(
            Math.max(
              0,
              Math.min(
                255,
                sampleKeyframes(
                  keys.map((k) => ({
                    ...k,
                    data: ((k.data as number) >> shift) & 255,
                  })),
                  time,
                ),
              ),
            ),
          ),
        );
        value = channels[0]! * 65536 + channels[1]! * 256 + channels[2]!;
      } else value = sampleKeyframes(keys, time);
      if (track.position) {
        const p = value as Point;
        const space = this.positionSpace(track, options);
        value = {
          x: space.x + p.x * space.width,
          y: space.y + p.y * space.height,
        };
      }
      if (source && amount !== 1) value = mix(def, source.value, value, amount);
      // Core vector interpolation returns Vec2; the public data stays plain JSON.
      if (typeof value === "object") value = { x: value.x, y: value.y };
      validateSequenceValue(
        value,
        def,
        `${track.target}.${track.property} evaluated value`,
      );
      return { target: track.target, property: track.property, value };
    });
  }
}
