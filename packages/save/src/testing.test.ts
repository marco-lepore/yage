import { describe, it, expect, vi } from "vitest";
import { createStore } from "@yagejs/core";
import {
  createSave,
  StoreVersionTooNewError,
  CorruptPayloadError,
} from "./Save.js";
import { createSaveFixture, saveKey } from "./testing.js";

describe("loading older stores into a running game", () => {
  function setup() {
    const fixture = createSaveFixture();
    const save = createSave({ adapter: fixture.adapter });
    const make = () =>
      createStore((s) => ({
        quests: s.list<string>({ default: ["first"], keyBy: (q) => q }),
        level: s.counter({ default: 2 }),
        gold: s.counter(),
        records: s.record({ default: { a: 1 } }),
        map: s.map<string, number>({ default: [["a", 1]] }),
        set: s.set<string>({ default: ["a"] }),
        name: s.value({ default: "a" }),
      }));
    return { fixture, save, make, run: make() };
  }
  it("switches slots and publishes only the final defaults and decoded values", async () => {
    const { fixture, save, make, run } = setup();
    run.quests.add("second");
    run.level.set(8);
    run.records.set({ a: 5 });
    run.map.clear();
    run.set.clear();
    run.name.set("b");
    await save.saveSlot("a/b", "new", run);
    const key = saveKey("a/b", "old 1");
    await fixture.seed(
      key,
      JSON.stringify({ version: 1, data: { gold: 42 }, savedAt: 1 }),
    );
    const expected = make();
    expected.gold.set(42);
    const observed: unknown[] = [];
    const off = run.subscribe(() => observed.push(run.serialize()));
    await save.loadSlot("a/b", "old 1", run);
    off();
    fixture.assertRead(key);
    expect(observed.length).toBeGreaterThan(0);
    for (const snapshot of observed)
      expect(snapshot).toEqual(expected.serialize());
    expect(run.quests.getByKey("second")).toBeUndefined();
    await save.saveSlot("a/b", "old 1", run);
    await save.loadSlot("a/b", "new", run);
    expect(run.quests.getByKey("second")).toBe("second");
    const fresh = make();
    await save.loadSlot("a/b", "old 1", fresh);
    fixture.assertRead(key);
    expect(fresh.gold.value()).toBe(42);
  });
  it("allows explicit patching and leaves missing documents alone", async () => {
    const { fixture, save, run } = setup();
    run.level.set(9);
    await save.restore("other", run);
    expect(run.level.value()).toBe(9);
    await fixture.seed(
      saveKey("run"),
      JSON.stringify({ version: 1, data: { gold: 8 } }),
    );
    await save.restore("run", run, { resetMissing: false });
    expect(run.level.value()).toBe(9);
    await save.restore("run", run);
    expect(run.level.value()).toBe(2);
  });
  it("validates before applying defaults, even with a failed late decode", async () => {
    const { fixture, save, run } = setup();
    run.level.set(9);
    const notify = vi.fn();
    run.subscribe(notify);
    for (const [raw, kind] of [
      ["{", CorruptPayloadError],
      ['{"version":3,"data":{}}', StoreVersionTooNewError],
      ['{"version":1,"data":{"gold":"bad"}}', Error],
      ['{"version":1,"data":[]}', Error],
    ] as const) {
      const key = saveKey("run");
      await fixture.seed(key, raw);
      await expect(save.restore("run", run)).rejects.toThrow(kind);
      fixture.assertRead(key);
      expect(run.level.value()).toBe(9);
      expect(notify).not.toHaveBeenCalled();
    }
  });
  it("exercises migrations and verifies a real non-default round trip", async () => {
    const { fixture, save, make, run } = setup();
    const key = saveKey("old");
    await fixture.seed(key, JSON.stringify({ version: 1, data: 18 }));
    await save.restore("old", run, {
      version: 2,
      migrate: (data, v) => ({ ...run.serialize(), gold: Number(data) + v }),
    });
    fixture.assertRead(key);
    await save.persist("old", run, { version: 2 });
    const fresh = make();
    await save.restore("old", fresh, { version: 2 });
    fixture.assertRead(key);
    expect(fresh.gold.value()).toBe(19);
  });
  it("detects wrong keys and injects one failed write after a backup", async () => {
    const f = createSaveFixture();
    await f.seed("raw", "old");
    await f.adapter.read("wrong");
    await f.peek("raw");
    expect(() => f.assertRead("raw")).toThrow(/no stored/);
    expect(() => f.failWrite(0)).toThrow();
    f.failWrite(2);
    await f.adapter.write("backup", "old");
    await expect(f.adapter.write("raw", "new")).rejects.toThrow(/simulated/);
    expect(await f.peek("raw")).toBe("old");
    await f.adapter.write("raw", "recovered");
    expect(await f.peek("raw")).toBe("recovered");
  });
});
