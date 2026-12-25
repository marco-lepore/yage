/**
 * Inventory — the headless model: a slot array of {@link ItemStack}s plus the
 * operations games keep rewriting (stack merge on add, partial acceptance,
 * move/merge/swap, split, consolidate-and-sort, cross-inventory transfer,
 * snapshot round-trip).
 *
 * It is always live: the UI session/presenters are OBSERVERS of this object,
 * so game logic reads and mutates it whether or not any inventory screen is
 * open ("has the gold key?" is `inv.has("goldKey")`, not a UI question).
 *
 * Rules in, consequences out: what may enter (`accepts`, `constraints`,
 * stacking modes) is injected policy; what an action DOES (heal, drop) is the
 * game's, reached through the `"action"` event. The model never interprets
 * game meaning.
 *
 * Failure conventions: interaction operations REPORT (a refused player gesture
 * is a normal outcome, not a throw). `add`/`transfer`/`remove` return count
 * objects (`{ added, rejected, reason? }` and similar); `move`/`split`/
 * `invokeAction` return `{ ok, reason? }` ({@link MoveResult} also carries
 * `effect`). Invalid arguments and writes during a consuming action throw.
 *
 * Also an {@link InventorySource} — the identity projection an
 * {@link InventorySession} can present directly ("all items"), alongside a
 * {@link filteredView} of the same model showing a subset.
 */

import { Emitter } from "./emitter.js";
import type { ItemCatalog } from "./catalog.js";
import {
  byCatalogOrder,
  type SortEntry,
  type StackComparator,
} from "./comparators.js";
import type { InventorySource } from "./InventorySource.js";
import type {
  ActionResult,
  AddResult,
  InstanceDataMap,
  InventoryConstraint,
  InventoryEvents,
  InventoryReader,
  InventorySnapshot,
  ItemActionContext,
  ItemActionDef,
  ItemDef,
  ItemStack,
  ItemStackSnapshot,
  LocatedStack,
  LooseDataMap,
  MoveResult,
  RejectReason,
  RemoveResult,
  SplitResult,
  StackPredicate,
  TransferResult,
} from "./types.js";

// The largest possible array length is one past its last valid index.
const MAX_SLOT_COUNT = 2 ** 32 - 1;

export interface InventoryOptions<
  TId extends string = string,
  TData extends InstanceDataMap<TId> = LooseDataMap<TId>,
> {
  readonly catalog: ItemCatalog<TId, TData>;
  /** Max slot count. Omit for an unbounded inventory (key items, quest logs) —
   *  the slot array grows as stacks land. */
  readonly capacity?: number;
  /**
   * Close gaps automatically when a slot empties (list-style inventories with
   * no holes). Applies to REMOVALS only — `move`/`split` are explicit
   * arrangement and never trigger it. Default `false` (grid-style: an emptied
   * cell stays empty).
   */
  readonly autoCompact?: boolean;
  /** `maxStack` for defs that don't declare one. Default 1 (unstackable
   *  unless the def opts in). */
  readonly defaultMaxStack?: number;
  /** Section filter: refuse items this inventory doesn't hold (a key-items
   *  pouch accepts only `category: "key"`). Refusals emit `rejected`
   *  (`"filtered"`). */
  readonly accepts?: (def: ItemDef<TId>) => boolean;
  /** Additional acceptance limits (weight, currency caps) — see
   *  {@link InventoryConstraint}. Slot capacity needs no constraint. */
  readonly constraints?: readonly InventoryConstraint<TId, TData>[];
  /** The actions items can offer ("Use", "Drop", …). Per-item applicability
   *  via `ItemDef.actions` + each action's `available`. */
  readonly actions?: readonly ItemActionDef<TId, TData>[];
}

export class Inventory<
  TId extends string = string,
  TData extends InstanceDataMap<TId> = LooseDataMap<TId>,
>
  implements InventoryReader<TId, TData>, InventorySource<TId, TData>
{
  readonly catalog: ItemCatalog<TId, TData>;
  readonly capacity: number | undefined;

  private readonly autoCompact: boolean;
  private readonly defaultMaxStack: number;
  private readonly acceptsFn: ((def: ItemDef<TId>) => boolean) | undefined;
  private readonly constraints: readonly InventoryConstraint<TId, TData>[];
  private readonly actions: readonly ItemActionDef<TId, TData>[];
  private readonly emitter = new Emitter<InventoryEvents<TId>>();
  private pendingAction: string | undefined;
  // Stored with the permissive `data` type; the precise per-item `data` lives
  // on the public method signatures, cast at that read boundary. Keeps the
  // mutation logic identical to the id-only model.
  private readonly _slots: (ItemStack<TId> | null)[];

  constructor(opts: InventoryOptions<TId, TData>) {
    if (
      opts.capacity !== undefined &&
      (!Number.isInteger(opts.capacity) ||
        opts.capacity < 1 ||
        opts.capacity > MAX_SLOT_COUNT)
    ) {
      throw new Error(
        `Inventory.constructor: capacity must be an integer from 1 to ${MAX_SLOT_COUNT}, got ${opts.capacity}`,
      );
    }
    this.catalog = opts.catalog;
    this.capacity = opts.capacity;
    this.autoCompact = opts.autoCompact ?? false;
    this.defaultMaxStack = opts.defaultMaxStack ?? 1;
    assertPositiveInt(
      this.defaultMaxStack,
      "Inventory.constructor: defaultMaxStack",
    );
    this.acceptsFn = opts.accepts;
    this.constraints = opts.constraints ?? [];
    this.actions = opts.actions ?? [];
    // Bounded inventories keep a fixed-length array (empty = null) so slot
    // indices are stable grid cells; unbounded ones grow/shrink.
    this._slots =
      opts.capacity !== undefined
        ? new Array<ItemStack<TId> | null>(opts.capacity).fill(null)
        : [];
  }

  // ---------------------------------------------------------------- reading

  get slots(): ReadonlyArray<ItemStack<TId, TData> | null> {
    return this._slots as ReadonlyArray<ItemStack<TId, TData> | null>;
  }

  get used(): number {
    let n = 0;
    for (const s of this._slots) if (s) n++;
    return n;
  }

  /** Bounded and no empty slot left. An unbounded inventory is never full. */
  get isFull(): boolean {
    return this.capacity !== undefined && this.used >= this.capacity;
  }

  /** The stack at `slot`, or `null` (empty or out of range). */
  get(slot: number): ItemStack<TId, TData> | null {
    return (this._slots[slot] ?? null) as ItemStack<TId, TData> | null;
  }

  /**
   * Total units of `itemId`. Without a predicate every stack counts; with a
   * {@link StackPredicate}, only data-carrying stacks whose `data` matches —
   * anonymous stacks are excluded, since a data predicate is a question about
   * instances.
   */
  count<K extends TId>(itemId: K, where?: StackPredicate<K, TData>): number {
    const pred = where as StackPredicate<TId> | undefined;
    let n = 0;
    for (const s of this._slots) {
      if (s && s.itemId === itemId && this.matches(s, pred)) n += s.quantity;
    }
    return n;
  }

  /**
   * Whether at least `quantity` (default 1) matching units of `itemId` are held.
   * A {@link StackPredicate} restricts the tally to matching data stacks, so
   * `has("key", (d) => d.opens === "boss-lair")` asks about a specific instance.
   */
  has<K extends TId>(itemId: K, where?: StackPredicate<K, TData>): boolean;
  has<K extends TId>(
    itemId: K,
    quantity: number,
    where?: StackPredicate<K, TData>,
  ): boolean;
  has<K extends TId>(
    itemId: K,
    quantityOrWhere?: number | StackPredicate<K, TData>,
    where?: StackPredicate<K, TData>,
  ): boolean {
    const quantity = typeof quantityOrWhere === "number" ? quantityOrWhere : 1;
    const pred =
      typeof quantityOrWhere === "function" ? quantityOrWhere : where;
    return (pred ? this.count(itemId, pred) : this.count(itemId)) >= quantity;
  }

  /** Whether `stack` satisfies an optional data predicate. No predicate → any
   *  stack; predicate → only data-bearing stacks whose `data` matches. */
  private matches(
    stack: ItemStack<TId>,
    where: StackPredicate<TId> | undefined,
  ): boolean {
    return where === undefined
      ? true
      : stack.data !== undefined && where(stack.data, stack);
  }

  /** Index of the first stack of `itemId`, or `undefined`. */
  firstSlot(itemId: TId): number | undefined {
    const i = this._slots.findIndex((s) => s !== null && s.itemId === itemId);
    return i === -1 ? undefined : i;
  }

  /** Every occupied slot, in slot order. */
  stacks(): ReadonlyArray<LocatedStack<TId, TData>> {
    const out: LocatedStack<TId>[] = [];
    this._slots.forEach((stack, slot) => {
      if (stack) out.push({ slot, stack });
    });
    return out as unknown as ReadonlyArray<LocatedStack<TId, TData>>;
  }

  /** First stack of `itemId` matching the optional predicate, paired with its
   *  slot — the located handle {@link remove} / {@link transfer} accept. The
   *  ref is a positional snapshot, valid until the next mutation. */
  find<K extends TId>(
    itemId: K,
    where?: StackPredicate<K, TData>,
  ): LocatedStack<K, TData> | undefined {
    const pred = where as StackPredicate<TId> | undefined;
    for (let i = 0; i < this._slots.length; i++) {
      const s = this._slots[i];
      if (s && s.itemId === itemId && this.matches(s, pred)) {
        return { slot: i, stack: s } as LocatedStack<K, TData>;
      }
    }
    return undefined;
  }

  /** Every stack of `itemId` matching the optional predicate, in slot order. */
  findAll<K extends TId>(
    itemId: K,
    where?: StackPredicate<K, TData>,
  ): LocatedStack<K, TData>[] {
    const pred = where as StackPredicate<TId> | undefined;
    const out: LocatedStack<TId>[] = [];
    this._slots.forEach((s, slot) => {
      if (s && s.itemId === itemId && this.matches(s, pred))
        out.push({ slot, stack: s });
    });
    return out as unknown as LocatedStack<K, TData>[];
  }

  /** Subscribe to a model event; returns an unsubscribe. */
  on<K extends keyof InventoryEvents<TId>>(
    event: K,
    fn: (payload: InventoryEvents<TId>[K]) => void,
  ): () => void {
    return this.emitter.on(event, fn);
  }

  // ---------------------------------------------------------------- adding

  /**
   * Add `quantity` units, merging into open stacks first ("multi") or topping
   * up the single capped stack ("single"). Partial acceptance is normal: the
   * result says how much landed, what was refused and why. Pass `data` for a
   * per-stack payload — data stacks never merge, they open fresh slots.
   */
  add<K extends TId>(
    itemId: K,
    quantity = 1,
    opts: { readonly data?: TData[K] } = {},
  ): AddResult {
    this.assertWritable("add");
    assertPositiveInt(quantity, "quantity");
    const def = this.catalog.get(itemId);

    if (this.acceptsFn && !this.acceptsFn(def)) {
      return this.reject(itemId, quantity, "filtered");
    }

    // Constraints clip the request before placement (weight, caps, …). A
    // constraint returning NaN is a broken policy — treated as 0 so the add
    // rejects loudly (via the rejected event) instead of poisoning the result.
    let allowed = quantity;
    let reason: RejectReason | undefined;
    let constraintId: string | undefined;
    for (const c of this.constraints) {
      const raw = c.maxAcceptable(def, this);
      const cap = Number.isNaN(raw) ? 0 : Math.max(0, Math.floor(raw));
      if (cap < allowed) {
        allowed = cap;
        reason = "constraint";
        constraintId = c.id;
      }
    }
    if (allowed === 0)
      return this.reject(itemId, quantity, "constraint", constraintId);

    const maxStack = def.maxStack ?? this.defaultMaxStack;
    const placed =
      (def.stacking ?? "multi") === "single"
        ? this.placeSingle(itemId, allowed, maxStack, opts.data)
        : this.placeMulti(itemId, allowed, maxStack, opts.data);
    if (placed.added < allowed) reason ??= placed.reason;

    const rejected = quantity - placed.added;
    const rejectMeta =
      reason === "constraint" && constraintId !== undefined
        ? { constraintId }
        : {};
    if (placed.added > 0) {
      this.emitter.emit("itemAdded", {
        itemId,
        quantity: placed.added,
        slots: placed.slots,
      });
    }
    if (rejected > 0) {
      this.emitter.emit("rejected", {
        itemId,
        quantity: rejected,
        reason: reason ?? "capacity",
        ...rejectMeta,
      });
    }
    if (placed.slots.length > 0) this.emitChanged(placed.slots);
    return {
      added: placed.added,
      rejected,
      slots: placed.slots,
      ...(rejected > 0 ? { reason: reason ?? "capacity", ...rejectMeta } : {}),
    };
  }

  /** "multi": top up existing dataless stacks, then open new slots. */
  private placeMulti(
    itemId: TId,
    amount: number,
    maxStack: number,
    data: Readonly<Record<string, unknown>> | undefined,
  ): { added: number; slots: number[]; reason?: RejectReason } {
    const slots: number[] = [];
    let remaining = amount;

    if (!data) {
      for (let i = 0; i < this._slots.length && remaining > 0; i++) {
        const s = this._slots[i];
        if (!s || s.itemId !== itemId || s.data || s.quantity >= maxStack)
          continue;
        const take = Math.min(remaining, maxStack - s.quantity);
        this._slots[i] = { itemId, quantity: s.quantity + take };
        remaining -= take;
        slots.push(i);
      }
    }

    while (remaining > 0) {
      const slot = this.openSlot();
      if (slot === undefined) {
        return { added: amount - remaining, slots, reason: "capacity" };
      }
      const take = Math.min(remaining, maxStack);
      // Clone per stack: chunking one data-bearing add across slots must not
      // alias one payload object into every sibling (mutating one would leak).
      this._slots[slot] = {
        itemId,
        quantity: take,
        ...(data ? { data: { ...data } } : {}),
      };
      remaining -= take;
      slots.push(slot);
    }
    return { added: amount, slots };
  }

  /** "single": one stack total, `maxStack` is the item's cap. Data and
   *  anonymous units never share a stack — a data payload only lands when the
   *  item isn't held at all, and a dataless top-up is refused when the sole
   *  stack carries data (data stacks never merge). */
  private placeSingle(
    itemId: TId,
    amount: number,
    maxStack: number,
    data: Readonly<Record<string, unknown>> | undefined,
  ): { added: number; slots: number[]; reason?: RejectReason } {
    const held = this.count(itemId);
    if (data && held > 0) return { added: 0, slots: [], reason: "stack-cap" };
    const space = maxStack - held;
    if (space <= 0) return { added: 0, slots: [], reason: "stack-cap" };
    const take = Math.min(amount, space);
    const reason: RejectReason | undefined =
      take < amount ? "stack-cap" : undefined;

    const existing = this.find(itemId);
    if (existing) {
      const { slot, stack } = existing;
      // The lone stack carries data — a dataless add mustn't fold into it:
      // mixing anonymous units into a payload stack is exactly the merge the
      // "data stacks never merge" invariant forbids.
      if (stack.data) return { added: 0, slots: [], reason: "stack-cap" };
      this._slots[slot] = { ...stack, quantity: stack.quantity + take };
      return { added: take, slots: [slot], ...(reason ? { reason } : {}) };
    }
    const slot = this.openSlot();
    if (slot === undefined) return { added: 0, slots: [], reason: "capacity" };
    this._slots[slot] = {
      itemId,
      quantity: take,
      ...(data ? { data: { ...data } } : {}),
    };
    return { added: take, slots: [slot], ...(reason ? { reason } : {}) };
  }

  /** First empty slot; unbounded inventories append. */
  private openSlot(): number | undefined {
    const i = this._slots.indexOf(null);
    if (i !== -1) return i;
    if (this.capacity === undefined) return this._slots.length;
    return undefined;
  }

  private reject(
    itemId: TId,
    quantity: number,
    reason: RejectReason,
    constraintId?: string,
  ): AddResult {
    const meta = constraintId !== undefined ? { constraintId } : {};
    this.emitter.emit("rejected", { itemId, quantity, reason, ...meta });
    return { added: 0, rejected: quantity, reason, slots: [], ...meta };
  }

  // -------------------------------------------------------------- removing

  /**
   * Remove up to `quantity` units of `itemId`. Without a predicate, drains
   * anonymous stacks first (from the LAST slot back, so organized early stacks
   * survive), then data-carrying stacks — nothing is skipped. With a
   * {@link StackPredicate}, only matching data stacks are drained. The result's
   * `stacks` carry what left with `data` intact, so an instance payload is
   * returned rather than silently destroyed. The `remove(ref)` overload removes
   * exactly the stack a {@link find} returned (a stale ref is a safe no-op).
   */
  remove(ref: LocatedStack<TId, TData>): RemoveResult<TId, TData>;
  remove<K extends TId>(
    itemId: K,
    quantity?: number,
    where?: StackPredicate<K, TData>,
  ): RemoveResult<K, TData>;
  remove(
    target: TId | LocatedStack<TId, TData>,
    quantity = 1,
    where?: StackPredicate<TId, TData>,
  ): RemoveResult<TId, TData> {
    this.assertWritable("remove");
    if (typeof target !== "string") return this.removeRef(target);
    assertPositiveInt(quantity, "quantity");
    const itemId = target;
    const pred = where as StackPredicate<TId> | undefined;
    const stacks: ItemStack<TId>[] = [];
    const touched: number[] = [];
    let remaining = quantity;
    const drain = (eligible: (s: ItemStack<TId>) => boolean): void => {
      for (let i = this._slots.length - 1; i >= 0 && remaining > 0; i--) {
        const s = this._slots[i];
        if (!s || s.itemId !== itemId || !eligible(s)) continue;
        const take = Math.min(remaining, s.quantity);
        this._slots[i] =
          take === s.quantity ? null : { ...s, quantity: s.quantity - take };
        stacks.push({
          itemId,
          quantity: take,
          ...(s.data ? { data: s.data } : {}),
        });
        remaining -= take;
        touched.push(i);
      }
    };
    if (pred) {
      drain((s) => this.matches(s, pred));
    } else {
      // Anonymous first (leave instance stacks alone when fungible units
      // suffice), then dip into data stacks — their payloads ride out in `stacks`.
      drain((s) => !s.data);
      drain((s) => s.data !== undefined);
    }
    const removed = quantity - remaining;
    if (removed > 0) {
      this.emitter.emit("itemRemoved", { itemId, quantity: removed });
      this.emitChanged(this.maybeCompact(touched));
    }
    return { removed, stacks } as unknown as RemoveResult<TId, TData>;
  }

  /** Resolve a located ref to its current slot by object identity — follows a
   *  stack a compaction shifted; `undefined` once it's replaced or gone. */
  private resolveRef(ref: LocatedStack<TId>): number | undefined {
    if (this._slots[ref.slot] === ref.stack) return ref.slot;
    const i = this._slots.indexOf(ref.stack);
    return i === -1 ? undefined : i;
  }

  private removeRef(ref: LocatedStack<TId>): RemoveResult<TId, TData> {
    const slot = this.resolveRef(ref);
    return slot === undefined
      ? { removed: 0, stacks: [] }
      : this.removeAt(slot);
  }

  /** Remove `quantity` units (default: the whole stack) from one slot. */
  removeAt(slot: number, quantity?: number): RemoveResult<TId, TData> {
    this.assertWritable("removeAt");
    const s = this._slots[slot];
    if (!s) return { removed: 0, stacks: [] };
    if (quantity !== undefined) assertPositiveInt(quantity, "quantity");
    const take = Math.min(quantity ?? s.quantity, s.quantity);
    this._slots[slot] =
      take === s.quantity ? null : { ...s, quantity: s.quantity - take };
    this.emitter.emit("itemRemoved", { itemId: s.itemId, quantity: take });
    this.emitChanged(this.maybeCompact([slot]));
    return {
      removed: take,
      stacks: [
        {
          itemId: s.itemId,
          quantity: take,
          ...(s.data ? { data: s.data } : {}),
        },
      ],
    } as unknown as RemoveResult<TId, TData>;
  }

  /**
   * Raw slot write — the escape hatch under every convenience. Validates the
   * item id and quantity, then places the stack verbatim (no merging, no
   * capacity/constraint checks, no `itemAdded`/`itemRemoved` — just `changed`).
   */
  setSlot(slot: number, stack: ItemStack<TId, TData> | null): void {
    this.assertWritable("setSlot");
    if (!this.validSlot(slot)) {
      throw new Error(`Inventory.setSlot: slot ${slot} out of range`);
    }
    if (stack) {
      this.catalog.get(stack.itemId); // throws on an unknown id
      assertPositiveInt(stack.quantity, "stack.quantity");
    }
    this.growTo(slot);
    this._slots[slot] = stack;
    this.emitChanged([slot]);
  }

  /** Remove every stack. Emits a single `changed` (no per-item events — it's
   *  a bulk reset, not gameplay removal). */
  clear(): void {
    this.assertWritable("clear");
    const affected = this.allIndices();
    if (this.capacity !== undefined) this._slots.fill(null);
    else this._slots.length = 0;
    this.emitChanged(affected);
  }

  // ------------------------------------------------------------- arranging

  /**
   * Player-style slot interaction: onto an empty slot → move; onto the same
   * dataless item → merge up to `maxStack` (leftover stays at `from`); onto
   * anything else (or a full same-item stack) → swap. Never auto-compacts —
   * this IS the player arranging things. `reason` on failure is `"empty"` (no
   * source stack), `"same-slot"`, or `"out-of-range"` (invalid target index).
   */
  move(from: number, to: number): MoveResult {
    this.assertWritable("move");
    const src = this._slots[from];
    if (!src) return { ok: false, reason: "empty" };
    if (from === to) return { ok: false, reason: "same-slot" };
    if (!this.validSlot(to)) return { ok: false, reason: "out-of-range" };
    this.growTo(to);
    const dst = this._slots[to];

    if (!dst) {
      this._slots[to] = src;
      this._slots[from] = null;
      this.emitChanged([from, to]);
      return { ok: true, effect: "moved" };
    }

    const mergeable = dst.itemId === src.itemId && !dst.data && !src.data;
    if (mergeable) {
      const def = this.catalog.get(src.itemId);
      const maxStack = def.maxStack ?? this.defaultMaxStack;
      const take = Math.min(maxStack - dst.quantity, src.quantity);
      if (take > 0) {
        this._slots[to] = { ...dst, quantity: dst.quantity + take };
        this._slots[from] =
          take === src.quantity
            ? null
            : { ...src, quantity: src.quantity - take };
        this.emitChanged([from, to]);
        return { ok: true, effect: "merged" };
      }
      // Full target: fall through to a swap (the familiar chest-UI behavior).
    }

    this._slots[to] = src;
    this._slots[from] = dst;
    this.emitChanged([from, to]);
    return { ok: true, effect: "swapped" };
  }

  /**
   * Split `quantity` units off the stack at `from` into `to` (default: the
   * first empty slot). `quantity` must leave at least one unit behind (use
   * {@link move} to relocate a whole stack) and the target must be empty.
   * `reason` on failure is `"empty"` (no source stack), `"indivisible"`
   * (single stacking or no units would remain), `"capacity"` (no empty
   * slot for an auto target), `"out-of-range"`, `"same-slot"`, or `"occupied"`.
   */
  split(from: number, quantity: number, to?: number): SplitResult {
    this.assertWritable("split");
    assertPositiveInt(quantity, "quantity");
    const src = this._slots[from];
    if (!src) return { ok: false, reason: "empty" };
    if (
      quantity >= src.quantity ||
      this.catalog.get(src.itemId).stacking === "single"
    )
      return { ok: false, reason: "indivisible" };
    const target = to ?? this.openSlot();
    if (target === undefined) return { ok: false, reason: "capacity" };
    if (!this.validSlot(target)) return { ok: false, reason: "out-of-range" };
    if (target === from) return { ok: false, reason: "same-slot" };
    this.growTo(target);
    if (this._slots[target] !== null && this._slots[target] !== undefined)
      return { ok: false, reason: "occupied" };

    this._slots[from] = { ...src, quantity: src.quantity - quantity };
    this._slots[target] = { ...src, quantity };
    this.emitChanged([from, target]);
    return { ok: true };
  }

  /** Close the gaps, preserving stack order. A no-op emits nothing. */
  compact(): void {
    this.assertWritable("compact");
    const affected = this.repackAndDiff();
    if (affected.length > 0) this.emitChanged(affected);
  }

  /** Close gaps in place, returning the indices whose contents changed. The
   *  before/after diff is exact — every slot a stack shifted out of or into is
   *  reported, wherever it sits. Shared by {@link compact} and the autoCompact
   *  path so both report the same set. */
  private repackAndDiff(): number[] {
    const before = [...this._slots];
    const packed = this._slots.filter((s): s is ItemStack<TId> => s !== null);
    if (this.capacity !== undefined) {
      this._slots.fill(null);
      packed.forEach((s, i) => (this._slots[i] = s));
    } else {
      this._slots.length = 0;
      this._slots.push(...packed);
    }
    const affected: number[] = [];
    for (let i = 0; i < before.length; i++) {
      if (before[i] !== (this._slots[i] ?? null)) affected.push(i);
    }
    return affected;
  }

  /**
   * Compact, consolidate, and order the stacks. `consolidate` (default true)
   * first re-packs partial dataless "multi" stacks of the same item into full
   * ones — the tidy-up players expect from a Sort button. Data stacks are
   * never consolidated; `comparator` defaults to {@link byCatalogOrder}.
   */
  sort(
    comparator: StackComparator<TId, TData> = byCatalogOrder,
    opts: { readonly consolidate?: boolean } = {},
  ): void {
    this.assertWritable("sort");
    const affected = this.allIndices();
    let entries = this.sortEntries();
    if (opts.consolidate ?? true) entries = this.consolidate(entries);
    entries.sort(comparator as StackComparator<TId>);

    if (this.capacity !== undefined) {
      this._slots.fill(null);
      entries.forEach((e, i) => (this._slots[i] = e.stack));
    } else {
      this._slots.length = 0;
      this._slots.push(...entries.map((e) => e.stack));
    }
    this.emitChanged(affected.length > 0 ? affected : this.allIndices());
  }

  private sortEntries(): SortEntry<TId>[] {
    const out: SortEntry<TId>[] = [];
    for (const s of this._slots) {
      if (!s) continue;
      const def = this.catalog.get(s.itemId);
      out.push({ stack: s, def, order: this.catalog.orderOf(s.itemId) });
    }
    return out;
  }

  /** Merge partial dataless "multi" stacks per item into full `maxStack`
   *  chunks (first-appearance order preserved; data stacks pass through). */
  private consolidate(entries: SortEntry<TId>[]): SortEntry<TId>[] {
    const out: SortEntry<TId>[] = [];
    // Build fresh stacks, filling at most one partial stack per item.
    // Adding all quantities first could round the total beyond a safe integer.
    const partials = new Map<TId, { itemId: TId; quantity: number }>();
    for (const entry of entries) {
      const { itemId, data, quantity } = entry.stack;
      const limit = entry.def.maxStack ?? this.defaultMaxStack;
      // restore and setSlot preserve oversized stacks. Splitting one into
      // smaller stacks here could require more slots than the bag has.
      if (data || entry.def.stacking === "single" || quantity > limit) {
        out.push(entry);
        continue;
      }

      let remaining = quantity;
      const partial = partials.get(itemId);
      if (partial) {
        const take = Math.min(remaining, limit - partial.quantity);
        partial.quantity += take;
        remaining -= take;
        if (partial.quantity === limit) partials.delete(itemId);
      }
      if (remaining > 0) {
        const stack = { itemId, quantity: remaining };
        out.push({ ...entry, stack });
        if (remaining < limit) partials.set(itemId, stack);
      }
    }
    return out;
  }

  // ------------------------------------------------------------ transfers

  /**
   * Move up to `quantity` units of `itemId` into `target` (chest ↔ player),
   * preferring anonymous stacks then data-carrying ones, each moved WITH its
   * `data` so instance payloads survive the hop. Only what the target accepts
   * leaves the source, so a full or filtering target can't destroy items. A
   * {@link StackPredicate} restricts the move to matching data stacks; the
   * `transfer(target, ref)` overload moves exactly the stack a {@link find}
   * returned.
   */
  transfer(
    target: Inventory<TId, TData>,
    ref: LocatedStack<TId, TData>,
  ): TransferResult;
  transfer<K extends TId>(
    target: Inventory<TId, TData>,
    itemId: K,
    quantity?: number,
    where?: StackPredicate<K, TData>,
  ): TransferResult;
  transfer(
    target: Inventory<TId, TData>,
    itemIdOrRef: TId | LocatedStack<TId, TData>,
    quantity = 1,
    where?: StackPredicate<TId, TData>,
  ): TransferResult {
    this.assertWritable("transfer");
    if (target === (this as Inventory<TId, TData>))
      return { transferred: 0, rejected: 0 };
    if (typeof itemIdOrRef !== "string") {
      const slot = this.resolveRef(itemIdOrRef);
      return slot === undefined
        ? { transferred: 0, rejected: 0 }
        : this.transferSlot(target, slot);
    }
    assertPositiveInt(quantity, "quantity");
    const itemId = itemIdOrRef;
    let remaining = quantity;
    let transferred = 0;
    let reason: RejectReason | undefined;
    // Move stack-by-stack, re-resolving each pass: our own removeAt may
    // autoCompact and shift indices, so a cached list would go stale.
    while (remaining > 0) {
      const next = this.nextTransferable(
        itemId,
        where as StackPredicate<TId> | undefined,
      );
      if (!next) break;
      const ask = Math.min(remaining, next.stack.quantity);
      const res = target.add(
        itemId,
        ask,
        next.stack.data ? { data: next.stack.data as TData[TId] } : {},
      );
      if (res.reason) reason = res.reason;
      if (res.added <= 0) break; // target refuses this item — nothing more fits
      this.removeAt(next.slot, res.added);
      transferred += res.added;
      remaining -= res.added;
      if (res.added < ask) break; // target filled mid-stack
    }
    const rejected = quantity - transferred;
    return {
      transferred,
      rejected,
      ...(reason && rejected > 0 ? { reason } : {}),
    };
  }

  /** Next source stack to pull for a `transfer`: anonymous first, then
   *  data-carrying; or the first predicate match when a predicate is given. */
  private nextTransferable(
    itemId: TId,
    where: StackPredicate<TId> | undefined,
  ): LocatedStack<TId> | undefined {
    if (where) return this.find(itemId, where);
    let dataHit: LocatedStack<TId> | undefined;
    for (let i = 0; i < this._slots.length; i++) {
      const s = this._slots[i];
      if (!s || s.itemId !== itemId) continue;
      if (!s.data) return { slot: i, stack: s };
      dataHit ??= { slot: i, stack: s };
    }
    return dataHit;
  }

  /** Move (part of) one specific stack — data payload included — into `target`. */
  transferSlot(
    target: Inventory<TId, TData>,
    slot: number,
    quantity?: number,
  ): TransferResult {
    this.assertWritable("transferSlot");
    const s = this._slots[slot];
    if (!s || target === (this as Inventory<TId, TData>))
      return { transferred: 0, rejected: 0 };
    if (quantity !== undefined) assertPositiveInt(quantity, "quantity");
    const ask = Math.min(quantity ?? s.quantity, s.quantity);
    const res = target.add(
      s.itemId,
      ask,
      s.data ? { data: s.data as TData[TId] } : {},
    );
    if (res.added > 0) this.removeAt(slot, res.added);
    return {
      transferred: res.added,
      rejected: ask - res.added,
      ...(res.reason ? { reason: res.reason } : {}),
    };
  }

  // -------------------------------------------------------------- actions

  /** The actions currently offered for the stack at `slot` (empty for an
   *  empty slot): inventory actions, narrowed by `ItemDef.actions`, gated by
   *  each action's `available`. */
  getActions(slot: number): readonly ItemActionDef<TId, TData>[] {
    const stack = this._slots[slot];
    if (!stack) return [];
    const def = this.catalog.get(stack.itemId);
    const ctx: ItemActionContext<TId, TData> = {
      slot,
      stack: stack as ItemStack<TId, TData>,
      def,
      inventory: this,
    };
    return this.actions.filter(
      (a) =>
        (def.actions ? def.actions.includes(a.id) : true) &&
        (a.available?.(ctx) ?? true),
    );
  }

  /**
   * Invoke an action on the stack at `slot`. Emits the `"action"` event (the
   * game applies the consequence there), then removes one unit if the action
   * `consumes`. The inventory is read-only during a consuming event.
   * `reason` on failure is `"empty"` (the slot holds nothing) or
   * `"no-action"` (the slot is occupied but the action isn't currently offered
   * for it).
   */
  invokeAction(actionId: string, slot: number): ActionResult {
    this.assertWritable("invokeAction");
    const stack = this._slots[slot];
    if (!stack) return { ok: false, reason: "empty" };
    // Keep the selected stack in place while checking availability and
    // notifying listeners. A sort can merge stacks and erase their identity.
    this.pendingAction = actionId;
    let consumes: boolean;
    try {
      const action = this.getActions(slot).find((a) => a.id === actionId);
      if (!action) return { ok: false, reason: "no-action" };
      consumes = action.consumes ?? false;
      if (!consumes) this.pendingAction = undefined;
      this.emitter.emit("action", {
        actionId,
        slot,
        itemId: stack.itemId,
        quantity: stack.quantity,
        consumes,
      });
    } finally {
      this.pendingAction = undefined;
    }
    if (consumes) this.removeAt(slot, 1);
    return { ok: true };
  }

  // ---------------------------------------------------------- durable state

  /** JSON-compatible copy of the whole state. Pair with {@link restore} in a
   *  game-owned save adapter. */
  snapshot(): InventorySnapshot {
    return {
      slots: this._slots.map((s) =>
        s
          ? {
              itemId: s.itemId,
              quantity: s.quantity,
              ...(s.data ? { data: { ...s.data } } : {}),
            }
          : null,
      ),
    };
  }

  /**
   * Replace the state with `snapshot`. Entries the current catalog doesn't
   * declare or with invalid quantities are DROPPED and returned. When capacity
   * shrank since the snapshot, in-range entries keep their slot and entries
   * past the new capacity re-flow into the earliest free slots (their original
   * arrangement is not preserved); an entry is dropped only when no free slot
   * remains. Surface the dropped list however fits (log, "lost items" mail);
   * the model won't resurrect unknown ids. Valid entries are transplanted
   * verbatim — `maxStack`/`accepts`/constraints are NOT re-applied (same trust
   * level as {@link setSlot}), so an oversized in-range stack survives as-is.
   */
  restore(snapshot: InventorySnapshot): {
    readonly dropped: readonly ItemStackSnapshot[];
  } {
    this.assertWritable("restore");
    const dropped: ItemStackSnapshot[] = [];
    const contentValid = (entry: ItemStackSnapshot): boolean =>
      this.catalog.has(entry.itemId) &&
      Number.isInteger(entry.quantity) &&
      entry.quantity >= 1;
    const copy = (entry: ItemStackSnapshot): ItemStack<TId> => ({
      itemId: entry.itemId as TId,
      quantity: entry.quantity,
      ...(entry.data ? { data: { ...entry.data } } : {}),
    });

    const affected = new Set<number>(this.allIndices());
    const cap = this.capacity;
    if (cap !== undefined) {
      // Bounded: in-range entries keep their slot; catalog/quantity-valid
      // entries past the new capacity re-flow into the earliest free slots and
      // drop only when the bag has no room left.
      const next = new Array<ItemStack<TId> | null>(cap).fill(null);
      const overflow: ItemStackSnapshot[] = [];
      snapshot.slots.forEach((entry, i) => {
        if (!entry) return;
        if (!contentValid(entry)) dropped.push(entry);
        else if (i < cap) next[i] = copy(entry);
        else overflow.push(entry);
      });
      let scan = 0;
      for (const entry of overflow) {
        while (scan < cap && next[scan] !== null) scan++;
        if (scan >= cap) dropped.push(entry);
        else next[scan++] = copy(entry);
      }
      this._slots.fill(null);
      next.forEach((s, i) => (this._slots[i] = s));
    } else {
      // Unbounded: place valid entries at their index, drop invalid.
      const next: (ItemStack<TId> | null)[] = [];
      snapshot.slots.forEach((entry) => {
        if (!entry) next.push(null);
        else if (contentValid(entry)) next.push(copy(entry));
        else {
          dropped.push(entry);
          next.push(null);
        }
      });
      this._slots.length = 0;
      this._slots.push(...next);
      // Trailing empties carry no state in an unbounded inventory.
      while (
        this._slots.length > 0 &&
        this._slots[this._slots.length - 1] === null
      ) {
        this._slots.pop();
      }
    }
    for (const i of this.allIndices()) affected.add(i);
    this.emitChanged([...affected]);
    return { dropped };
  }

  // -------------------------------------------------------------- internals

  private assertWritable(method: string): void {
    if (this.pendingAction !== undefined)
      throw new Error(
        `Inventory.${method}: cannot change this inventory during action '${this.pendingAction}'. Wait until invokeAction returns.`,
      );
  }

  private validSlot(slot: number): boolean {
    return (
      Number.isInteger(slot) &&
      slot >= 0 &&
      slot < (this.capacity ?? MAX_SLOT_COUNT)
    );
  }

  /** Ensure index `slot` exists in an unbounded array (fill gaps with null). */
  private growTo(slot: number): void {
    while (this._slots.length <= slot) this._slots.push(null);
  }

  private allIndices(): number[] {
    return this._slots.map((_, i) => i);
  }

  /** After removals: honor `autoCompact`, returning the final affected set.
   *  The removed slots (`touched`) plus every slot the repack shifted — a hole
   *  can pre-exist below the lowest removed index (move/split never compact),
   *  so the shift reaches slots the removal never touched. */
  private maybeCompact(touched: number[]): number[] {
    if (!this.autoCompact || !touched.some((i) => this._slots[i] === null))
      return touched;
    return [...touched, ...this.repackAndDiff()];
  }

  private emitChanged(slots: readonly number[]): void {
    this.emitter.emit("changed", {
      slots: [...new Set(slots)].sort((a, b) => a - b),
    });
  }
}

function assertPositiveInt(value: number, name: string): void {
  if (!Number.isInteger(value) || value < 1) {
    throw new Error(`${name} must be a positive integer (got ${value})`);
  }
}
