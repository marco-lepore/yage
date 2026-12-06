/** Which take of a `SynthPlugin` entry an alias names. */
export interface SynthAliasParts {
  /** One of the entry's `families`. */
  family?: string;
  /** A ladder step of an entry with `steps`, from 0. */
  step?: number;
  /** A MIDI root of a keymap entry. */
  root?: number;
  /** A variant of an entry with `variants`, from 1. */
  variant?: number;
}

/**
 * The alias `SynthPlugin` registers one take of an entry under:
 * `alias[.family][.step | .root][.variant]`, each part present only when the
 * entry configures it. `synthAlias("coin", { step: 2, variant: 1 })` is
 * `"coin.2.1"`. A read-only lookup: it doesn't check the parts against an
 * entry, and parts the entry doesn't have give an alias it never registered.
 */
export function synthAlias(alias: string, parts: SynthAliasParts = {}): string {
  let out = alias;
  if (parts.family !== undefined) out += `.${parts.family}`;
  if (parts.step !== undefined) out += `.${parts.step}`;
  if (parts.root !== undefined) out += `.${parts.root}`;
  if (parts.variant !== undefined) out += `.${parts.variant}`;
  return out;
}

/** One sample of a keymap: the alias and the MIDI pitch it sounds at. */
export interface SynthKeymapSample {
  source: string;
  rootNote: number;
}

/**
 * The samples a keymap entry `{ sound, roots, variants }` registers under
 * `alias`, as the `samples` of a music addon instrument: one per root and
 * variant, roots in the given order. Variants of one root share its root
 * note, so a player takes turns between them.
 */
export function synthKeymap(
  alias: string,
  roots: readonly number[],
  variants?: number,
): SynthKeymapSample[] {
  checkKeymap("synthKeymap", roots, variants);
  const samples: SynthKeymapSample[] = [];
  for (const root of roots) {
    if (variants === undefined)
      samples.push({ source: synthAlias(alias, { root }), rootNote: root });
    else
      for (let variant = 1; variant <= variants; variant++)
        samples.push({
          source: synthAlias(alias, { root, variant }),
          rootNote: root,
        });
  }
  return samples;
}

/** @internal Throws unless `roots` are distinct MIDI notes and `variants` a count. */
export function checkKeymap(
  method: string,
  roots: readonly number[],
  variants: number | undefined,
): void {
  if (!Array.isArray(roots) || roots.length === 0)
    throw new Error(`${method}: roots must list at least one MIDI note.`);
  const seen = new Set<number>();
  for (const root of roots) {
    if (!Number.isInteger(root) || root < 0 || root > 127)
      throw new Error(
        `${method}: each root must be an integer MIDI note from 0 to 127, got ${root}.`,
      );
    if (seen.has(root))
      throw new Error(`${method}: root ${root} is listed twice.`);
    seen.add(root);
  }
  if (variants !== undefined && (!Number.isInteger(variants) || variants < 1))
    throw new Error(
      `${method}: variants must be an integer of at least 1, got ${variants}.`,
    );
}

/** @internal Frequency in Hz of a MIDI note (A4 = 440 Hz = 69). */
export function midiFrequency(note: number): number {
  return 440 * 2 ** ((note - 69) / 12);
}
