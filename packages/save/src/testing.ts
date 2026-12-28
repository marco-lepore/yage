import { docKey, slotKey, type SaveAdapter } from "./Save.js";
import { memoryAdapter } from "./adapters/memory.js";

/** Resolve the same keys that Save.restore and Save.loadSlot read. */
export function saveKey(id: string, slot?: string): string {
  return slot === undefined ? docKey(id) : slotKey(id, slot);
}

/**
 * Each fixture owns one adapter. Seed raw bytes (including corrupt documents),
 * exercise the game's loader, then check it read that exact record. Raw keys
 * also work for games that keep their own envelope in a SaveAdapter.
 */
export function createSaveFixture() {
  const storage = memoryAdapter();
  const hits = new Set<string>();
  let untilFailure = 0;
  const adapter: SaveAdapter = {
    ...storage,
    async read(key) {
      const raw = await storage.read(key);
      if (raw !== null) hits.add(key);
      return raw;
    },
    async write(key, value) {
      if (untilFailure > 0 && --untilFailure === 0)
        throw new Error("Save fixture: simulated write failure");
      await storage.write(key, value);
    },
  };
  return {
    adapter,
    /** Set up the document without spending an injected failure. */
    async seed(key: string, raw: string): Promise<void> {
      hits.delete(key);
      await storage.write(key, raw);
    },
    /** Inspect storage without counting a game read. */
    peek: (key: string) => storage.read(key),
    /** Require a non-empty read since the last seed or assertion. */
    assertRead(key: string): void {
      if (!hits.delete(key))
        throw new Error(
          `Save fixture: no stored document read at ${JSON.stringify(key)}`,
        );
    },
    /** Fail exactly the nth following adapter write, before replacing any bytes. */
    failWrite(n = 1): void {
      if (!Number.isSafeInteger(n) || n < 1)
        throw new RangeError(
          "Save fixture: write number must be a positive safe integer",
        );
      untilFailure = n;
    },
  };
}
