import { Vec2, type Vec2Like } from "./Vec2.js";

export interface TwoBoneOptions {
  /** Positive length from the root to the joint. */
  readonly upper: number;
  /** Positive length from the joint to the tip. */
  readonly lower: number;
  /** Side of the root-to-target line. 1 bends down for a rightward reach. */
  readonly bend?: 1 | -1;
}

export interface TwoBonePose {
  readonly joint: Vec2;
  readonly tip: Vec2;
  /** Whether the requested distance falls within the chain's reach. */
  readonly reachable: boolean;
}

/** Solve a planar two-segment limb. A coincident target uses the positive x axis. */
export function solveTwoBone(
  root: Vec2Like,
  target: Vec2Like,
  options: TwoBoneOptions,
): TwoBonePose {
  const { upper, lower, bend = 1 } = options;
  if (!(upper > 0 && lower > 0 && Number.isFinite(upper + lower))) {
    throw new Error(
      `solveTwoBone: expected positive lengths with finite sum, got ${upper}, ${lower}.`,
    );
  }
  if (bend !== 1 && bend !== -1)
    throw new Error(`solveTwoBone: bend must be 1 or -1, got ${bend}.`);
  const dx = target.x - root.x,
    dy = target.y - root.y;
  const distance = Math.hypot(dx, dy);
  if (!Number.isFinite(distance))
    throw new Error(
      `solveTwoBone: expected a finite displacement, got ${dx}, ${dy}.`,
    );
  const ux = distance === 0 ? 1 : dx / distance;
  const uy = distance === 0 ? 0 : dy / distance;
  const near = Math.abs(upper - lower);
  const far = upper + lower;
  const reach = Math.min(far, Math.max(near, distance));
  // Project the upper bone onto the reach axis. Factor the difference
  // of squares before dividing to keep near-folded, equal limbs stable.
  let along: number;
  if (reach === 0) along = 0;
  else if (reach === far) along = upper;
  else if (reach === near) along = upper > lower ? upper : -upper;
  else
    along = Math.max(
      -upper,
      Math.min(upper, reach * 0.5 + ((upper - lower) / reach) * (far * 0.5)),
    );
  const cosine = along / upper;
  const normal = bend * upper * Math.sqrt(Math.max(0, 1 - cosine * cosine));
  const joint = new Vec2(
    root.x + (along * ux - normal * uy),
    root.y + (along * uy + normal * ux),
  );
  const reachable = distance === reach;
  const tip = reachable
    ? new Vec2(target.x, target.y)
    : new Vec2(root.x + ux * reach, root.y + uy * reach);
  if (
    !Number.isFinite(joint.x) ||
    !Number.isFinite(joint.y) ||
    !Number.isFinite(tip.x) ||
    !Number.isFinite(tip.y)
  ) {
    throw new Error(
      "solveTwoBone: solution exceeds the finite coordinate range.",
    );
  }
  return { joint, tip, reachable };
}
