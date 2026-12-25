import { describe, it, expect, vi, beforeEach } from "vitest";
import { AssetManager } from "./AssetManager.js";
import { AssetHandle } from "./AssetHandle.js";
import type { AssetLoader } from "./AssetHandle.js";

describe("AssetManager", () => {
  let am: AssetManager;

  beforeEach(() => {
    am = new AssetManager();
  });

  it("waits for asynchronous cleanup before reloading the same asset", async () => {
    let finish!: () => void;
    const cleanup = new Promise<void>((resolve) => {
      finish = resolve;
    });
    const load = vi.fn(async () => ({}));
    am.registerLoader("map", { load, unload: () => cleanup });
    const handle = new AssetHandle("map", "world.json");
    await am.loadAll([handle]);
    const old = am.get(handle);
    const unloading = am.unload(handle);
    const reload = am.loadAll([handle]);
    await Promise.resolve();
    expect(load).toHaveBeenCalledTimes(1);
    expect(am.has(handle)).toBe(false);
    finish();
    await unloading;
    await reload;
    expect(load).toHaveBeenCalledTimes(2);
    expect(am.get(handle)).not.toBe(old);
  });

  it("reports failed cleanup to reload callers instead of loading over it", async () => {
    const load = vi.fn(async () => ({}));
    am.registerLoader("map", {
      load,
      unload: () => Promise.reject(new Error("cleanup failed")),
    });
    const handle = new AssetHandle("map", "world.json");
    await am.loadAll([handle]);
    await expect(am.unload(handle)).rejects.toThrow("cleanup failed");
    await expect(am.loadAll([handle])).rejects.toThrow("cleanup failed");
    expect(load).toHaveBeenCalledTimes(1);
  });

  function fakeLoader<T>(factory: (path: string) => T): AssetLoader<T> {
    return {
      load: vi.fn(async (path: string) => factory(path)),
      unload: vi.fn(),
    };
  }

  // ---------- registerLoader / get / has ----------

  it("get() throws when asset is not loaded", () => {
    const handle = new AssetHandle<string>("texture", "foo.png");
    expect(() => am.get(handle)).toThrow(/not loaded.*foo\.png/);
  });

  it("has() returns false for unloaded asset", () => {
    const handle = new AssetHandle<string>("texture", "foo.png");
    expect(am.has(handle)).toBe(false);
  });

  // ---------- loadAll ----------

  it("loads assets and makes them available via get()", async () => {
    const loader = fakeLoader((p) => `loaded:${p}`);
    am.registerLoader("texture", loader);

    const h1 = new AssetHandle<string>("texture", "a.png");
    const h2 = new AssetHandle<string>("texture", "b.png");

    await am.loadAll([h1, h2]);

    expect(am.get(h1)).toBe("loaded:a.png");
    expect(am.get(h2)).toBe("loaded:b.png");
    expect(am.has(h1)).toBe(true);
    expect(am.has(h2)).toBe(true);
  });

  it("skips already-cached assets", async () => {
    const loader = fakeLoader((p) => `loaded:${p}`);
    am.registerLoader("texture", loader);

    const handle = new AssetHandle<string>("texture", "a.png");
    await am.loadAll([handle]);
    await am.loadAll([handle]); // second call

    expect(loader.load).toHaveBeenCalledTimes(1);
  });

  it("throws when no loader is registered for a type", async () => {
    const handle = new AssetHandle<string>("font", "my.ttf");
    await expect(am.loadAll([handle])).rejects.toThrow(
      /No loader.*font.*Missing plugin/,
    );
  });

  it("reports progress via callback", async () => {
    const loader = fakeLoader((p) => p);
    am.registerLoader("texture", loader);

    const handles = [
      new AssetHandle<string>("texture", "a.png"),
      new AssetHandle<string>("texture", "b.png"),
      new AssetHandle<string>("texture", "c.png"),
    ];

    const progress: number[] = [];
    await am.loadAll(handles, (ratio) => progress.push(ratio));

    expect(progress[0]).toBe(0);
    // Final call should be 1
    expect(progress[progress.length - 1]).toBeCloseTo(1);
    // Should have 4 calls: 0, 1/3, 2/3, 1
    expect(progress).toHaveLength(4);
  });

  it("reports progress=1 immediately when all cached", async () => {
    const loader = fakeLoader((p) => p);
    am.registerLoader("texture", loader);

    const handle = new AssetHandle<string>("texture", "a.png");
    await am.loadAll([handle]);

    const progress: number[] = [];
    await am.loadAll([handle], (ratio) => progress.push(ratio));

    expect(progress).toEqual([1]);
  });

  it("loads multiple types in parallel", async () => {
    const texLoader = fakeLoader((p) => `tex:${p}`);
    const sndLoader = fakeLoader((p) => `snd:${p}`);
    am.registerLoader("texture", texLoader);
    am.registerLoader("sound", sndLoader);

    const tex = new AssetHandle<string>("texture", "player.png");
    const snd = new AssetHandle<string>("sound", "jump.wav");

    await am.loadAll([tex, snd]);

    expect(am.get(tex)).toBe("tex:player.png");
    expect(am.get(snd)).toBe("snd:jump.wav");
  });

  // ---------- unload ----------

  it("unload() removes from cache and calls loader.unload()", async () => {
    const loader = fakeLoader((p) => `loaded:${p}`);
    am.registerLoader("texture", loader);

    const handle = new AssetHandle<string>("texture", "a.png");
    await am.loadAll([handle]);
    expect(am.has(handle)).toBe(true);

    am.unload(handle);

    expect(am.has(handle)).toBe(false);
    expect(loader.unload).toHaveBeenCalledWith("a.png", "loaded:a.png");
  });

  it("unload() is a no-op for uncached handles", () => {
    const handle = new AssetHandle<string>("texture", "x.png");
    expect(() => am.unload(handle)).not.toThrow();
  });

  // ---------- reference counting ----------

  it("keeps a shared asset alive until the last reference is released", async () => {
    const loader = fakeLoader((p) => `loaded:${p}`);
    am.registerLoader("texture", loader);

    // Two "scenes" preload the same handle — one load, two references.
    const sceneA = new AssetHandle<string>("texture", "shared.png");
    const sceneB = new AssetHandle<string>("texture", "shared.png");
    await am.loadAll([sceneA]);
    await am.loadAll([sceneB]);
    expect(loader.load).toHaveBeenCalledTimes(1);

    // First unload only decrements — the asset is still held by scene B.
    am.unload(sceneA);
    expect(am.has(sceneA)).toBe(true);
    expect(loader.unload).not.toHaveBeenCalled();

    // Last unload actually frees it.
    am.unload(sceneB);
    expect(am.has(sceneB)).toBe(false);
    expect(loader.unload).toHaveBeenCalledTimes(1);
  });

  it("protects cached handles while another handle in the same call loads", async () => {
    const gate = Promise.withResolvers<string>();
    const shared = new AssetHandle<string>("fake", "shared");
    const slow = new AssetHandle<string>("fake", "slow");
    const unload = vi.fn();
    am.registerLoader("fake", {
      load: async (path) => (path === slow.path ? gate.promise : path),
      unload,
    });
    await am.loadAll([shared]);
    const batch = am.loadAll([shared, slow, shared]);
    am.unload(shared);
    expect(am.has(shared)).toBe(true);
    gate.resolve("done");
    await batch;
    expect(am.get(shared)).toBe("shared");
    am.unload(shared);
    expect(am.has(shared)).toBe(false);
    expect(unload).toHaveBeenCalledExactlyOnceWith("shared", "shared");
  });

  it("protects a newly loaded sibling even when another batch finishes first", async () => {
    const gate = Promise.withResolvers<string>();
    const shared = new AssetHandle<string>("fake", "shared");
    const slow = new AssetHandle<string>("fake", "slow");
    am.registerLoader("fake", {
      load: async (path) => (path === slow.path ? gate.promise : path),
    });
    const batch = am.loadAll([shared, slow]);
    await am.loadAll([shared]);
    am.unload(shared);
    gate.resolve("done");
    await batch;
    expect(am.get(shared)).toBe("shared");
    am.unload(shared);
    expect(am.has(shared)).toBe(false);
  });

  it("finishes a deferred release only after the last pending call fails", async () => {
    const gate = Promise.withResolvers<string>();
    const shared = new AssetHandle<string>("fake", "shared");
    const slow = new AssetHandle<string>("fake", "slow");
    const unload = vi.fn(async () => {});
    am.registerLoader("fake", {
      load: async (path) => (path === slow.path ? gate.promise : path),
      unload,
    });
    await am.loadAll([shared]);
    const batch = am.loadAll([shared, slow]);
    am.unload(shared);
    await expect(
      am.loadAll([shared, new AssetHandle("missing", "x")]),
    ).rejects.toThrow("No loader");
    expect(unload).not.toHaveBeenCalled();
    gate.reject(new Error("network"));
    await expect(batch).rejects.toThrow("network");
    expect(unload).toHaveBeenCalledExactlyOnceWith("shared", "shared");
    expect(am.has(shared)).toBe(false);
  });

  it("reserves cached assets before a synchronous progress callback can release them", async () => {
    const shared = new AssetHandle<string>("fake", "shared");
    am.registerLoader(
      "fake",
      fakeLoader((path) => path),
    );
    await am.loadAll([shared]);
    await am.loadAll([shared], () => {
      am.unload(shared);
    });
    expect(am.get(shared)).toBe("shared");
    am.unload(shared);
    expect(am.has(shared)).toBe(false);
  });

  it("disposes results that arrive after clear instead of re-populating the cache", async () => {
    const handle = new AssetHandle<string>("fake", "delayed");
    const loader = fakeLoader((path) => path);
    am.registerLoader("fake", loader);
    const progress = vi.fn();
    const batch = am.loadAll([handle], progress);
    am.clear();
    await expect(batch).rejects.toThrow("clear");
    expect(loader.unload).toHaveBeenCalledExactlyOnceWith("delayed", "delayed");
    expect(am.has(handle)).toBe(false);
    expect(progress).toHaveBeenCalledExactlyOnceWith(0);
  });

  it("does not start a batch cleared in the initial progress callback", async () => {
    const handle = new AssetHandle<string>("fake", "delayed");
    const loader = fakeLoader((path) => path);
    am.registerLoader("fake", loader);
    await expect(
      am.loadAll([handle], () => {
        am.clear();
      }),
    ).rejects.toThrow("clear");
    expect(loader.load).not.toHaveBeenCalled();
  });

  it("skips a reload cleared while queued behind an async unload", async () => {
    const handle = new AssetHandle<string>("fake", "shared");
    const gate = Promise.withResolvers<undefined>();
    const load = vi.fn(async () => "fresh").mockResolvedValueOnce("old");
    const unload = vi.fn(() => gate.promise);
    am.registerLoader("fake", { load, unload });
    await am.loadAll([handle]);
    const unloading = am.unload(handle);
    const stale = am.loadAll([handle]);
    const cleared = am.clear();
    const next = am.loadAll([handle]);
    gate.resolve(undefined);
    await expect(stale).rejects.toThrow("clear");
    await Promise.all([unloading, cleared, next]);
    expect(load).toHaveBeenCalledTimes(2);
    expect(unload).toHaveBeenCalledExactlyOnceWith("shared", "old");
    expect(am.get(handle)).toBe("fresh");
  });

  it.each(["cached", "initial", "loaded"] as const)(
    "stops without invoking loader cleanup when %s progress throws",
    async (stage) => {
      const shared = new AssetHandle<string>("fake", "shared");
      const extra = new AssetHandle<string>("fake", "extra");
      const loader = fakeLoader((path) => path);
      am.registerLoader("fake", loader);
      await am.loadAll([shared]);
      const manifest = stage === "cached" ? [shared] : [shared, extra];
      const error = new Error("progress failed");
      await expect(
        am.loadAll(manifest, (ratio) => {
          if (ratio !== (stage === "initial" ? 0 : 1)) return;
          am.unload(shared);
          throw error;
        }),
      ).rejects.toBe(error);
      expect(loader.unload).not.toHaveBeenCalled();
      expect(am.has(shared)).toBe(true);
      if (stage === "initial") expect(loader.load).toHaveBeenCalledOnce();
      am.unload(shared);
      expect(am.has(shared)).toBe(false);
    },
  );

  it("retries after clear when the earlier loader fails", async () => {
    const handle = new AssetHandle<string>("fake", "delayed");
    const gate = Promise.withResolvers<string>();
    const load = vi.fn(async () => "fresh").mockReturnValueOnce(gate.promise);
    am.registerLoader("fake", { load });
    const first = am.loadAll([handle]);
    am.clear();
    const next = am.loadAll([handle]);
    gate.reject(new Error("network"));
    await expect(first).rejects.toThrow("network");
    await next;
    expect(am.get(handle)).toBe("fresh");
    am.unload(handle);
    expect(am.has(handle)).toBe(false);
  });

  it("counts a handle once per loadAll call, even if listed twice", async () => {
    const loader = fakeLoader((p) => `loaded:${p}`);
    am.registerLoader("texture", loader);

    const handle = new AssetHandle<string>("texture", "a.png");
    // Duplicate within one call loads once and takes a single reference.
    await am.loadAll([handle, handle]);
    expect(loader.load).toHaveBeenCalledTimes(1);

    am.unload(handle);
    expect(am.has(handle)).toBe(false);
    expect(loader.unload).toHaveBeenCalledTimes(1);
  });

  it("clear() frees shared assets regardless of reference count", async () => {
    const loader = fakeLoader((p) => `loaded:${p}`);
    am.registerLoader("texture", loader);

    const handle = new AssetHandle<string>("texture", "a.png");
    await am.loadAll([handle]);
    await am.loadAll([handle]); // refcount 2

    am.clear();

    expect(am.has(handle)).toBe(false);
    expect(loader.unload).toHaveBeenCalledTimes(1);
  });

  it("a reference taken after clear() reloads and unloads independently", async () => {
    const loader = fakeLoader((p) => `loaded:${p}`);
    am.registerLoader("texture", loader);

    const handle = new AssetHandle<string>("texture", "a.png");
    await am.loadAll([handle]);
    am.clear();

    // Count was reset by clear — a fresh load reloads, and one unload frees it.
    await am.loadAll([handle]);
    expect(loader.load).toHaveBeenCalledTimes(2);
    am.unload(handle);
    expect(am.has(handle)).toBe(false);
    expect(loader.unload).toHaveBeenCalledTimes(2);
  });

  // ---------- clear ----------

  it("clear() unloads all cached assets", async () => {
    const loader = fakeLoader((p) => p);
    am.registerLoader("texture", loader);

    const h1 = new AssetHandle<string>("texture", "a.png");
    const h2 = new AssetHandle<string>("texture", "b.png");
    await am.loadAll([h1, h2]);

    am.clear();

    expect(am.has(h1)).toBe(false);
    expect(am.has(h2)).toBe(false);
    expect(loader.unload).toHaveBeenCalledTimes(2);
  });

  it("clear() frees an asset held by another asset's loader once", async () => {
    const image = new AssetHandle<string>("texture", "tiles.png");
    const imageLoader = fakeLoader((p) => `tex:${p}`);
    am.registerLoader("texture", imageLoader);
    // A map loader that holds its tileset image and releases it on unload.
    am.registerLoader("map", {
      load: async (path: string) => {
        await am.loadAll([image]);
        return `map:${path}`;
      },
      unload: () => am.unload(image),
    });

    await am.loadAll([new AssetHandle<string>("map", "level.json")]);
    am.clear();

    expect(imageLoader.unload).toHaveBeenCalledTimes(1);
  });

  it("counts nothing for a failed loadAll, so a retry frees with one unload", async () => {
    let failing = true;
    const loader: AssetLoader<string> = {
      load: vi.fn(async (path: string) => {
        if (path === "b.png" && failing) throw new Error("network");
        return `loaded:${path}`;
      }),
      unload: vi.fn(),
    };
    am.registerLoader("texture", loader);

    const handles = ["a.png", "b.png", "c.png"].map(
      (path) => new AssetHandle<string>("texture", path),
    );
    await expect(am.loadAll(handles)).rejects.toThrow("network");

    failing = false;
    await am.loadAll(handles);
    for (const handle of handles) am.unload(handle);

    expect(handles.map((handle) => am.has(handle))).toEqual([
      false,
      false,
      false,
    ]);
    expect(loader.unload).toHaveBeenCalledTimes(3);
  });

  // ---------- conflicting declarations ----------

  it("warns when a second declaration of one path carries different data", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const loader = fakeLoader((p) => `loaded:${p}`);
    am.registerLoader("web-font", loader);

    const plain = new AssetHandle<string>("web-font", "Inter.woff2", {
      family: "Inter",
    });
    const baked = new AssetHandle<string>("web-font", "Inter.woff2", {
      family: "Inter",
      bitmap: { size: 24 },
    });
    await am.loadAll([plain]);
    await am.loadAll([baked]);
    await am.loadAll([baked]);

    expect(loader.load).toHaveBeenCalledTimes(1);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0]?.[0]).toContain("Inter.woff2");
    expect(warn.mock.calls[0]?.[0]).toContain('"bitmap":{"size":24}');
    warn.mockRestore();
  });

  it("warns when one call declares the same path twice with different data", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const loader = fakeLoader((p) => `loaded:${p}`);
    am.registerLoader("web-font", loader);

    // A manifest composed from two modules that both declare the same font.
    await am.loadAll([
      new AssetHandle<string>("web-font", "Inter.woff2", { family: "Inter" }),
      new AssetHandle<string>("web-font", "Inter.woff2", {
        family: "Inter",
        bitmap: { size: 24 },
      }),
    ]);

    expect(loader.load).toHaveBeenCalledTimes(1);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0]?.[0]).toContain("Inter.woff2");
    warn.mockRestore();
  });

  it("takes no references when a progress callback throws over a cached manifest", async () => {
    const loader = fakeLoader((p) => `loaded:${p}`);
    am.registerLoader("fake", loader);
    const handle = new AssetHandle<string>("fake", "a.dat");

    await am.loadAll([handle]);
    await expect(
      am.loadAll([handle], () => {
        throw new Error("progress blew up");
      }),
    ).rejects.toThrow("progress blew up");

    am.unload(handle);
    expect(am.has(handle)).toBe(false);
  });

  it("retrying a failed manifest joins a sibling still loading", async () => {
    let release!: (value: string) => void;
    const slow = new Promise<string>((resolve) => (release = resolve));
    const load = vi.fn(async (path: string) =>
      path === "slow.dat" ? slow : Promise.reject(new Error("nope")),
    );
    am.registerLoader("fake", { load, unload: vi.fn() });
    const fast = new AssetHandle<string>("fake", "fails.dat");
    const slowHandle = new AssetHandle<string>("fake", "slow.dat");

    // The fast handle rejects while the slow one is still in flight.
    const first = am.loadAll([fast, slowHandle]);
    await expect(first).rejects.toThrow("nope");
    const retry = am.loadAll([slowHandle]);
    release("loaded");
    await retry;

    // One load, so one asset — the losing copy would never reach `unload`.
    expect(load.mock.calls.filter((c) => c[0] === "slow.dat")).toHaveLength(1);
    expect(am.get(slowHandle)).toBe("loaded");
  });

  it("stays quiet when two declarations of one path agree", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const loader = fakeLoader((p) => `loaded:${p}`);
    am.registerLoader("web-font", loader);

    // Same options, written in the other order.
    await am.loadAll([
      new AssetHandle<string>("web-font", "Inter.woff2", {
        family: "Inter",
        bitmap: true,
      }),
    ]);
    await am.loadAll([
      new AssetHandle<string>("web-font", "Inter.woff2", {
        bitmap: true,
        family: "Inter",
      }),
    ]);

    expect(warn).not.toHaveBeenCalled();
    warn.mockRestore();
  });

  // ---------- key isolation ----------

  it("same path but different types are separate assets", async () => {
    const texLoader = fakeLoader(() => "TEX");
    const dataLoader = fakeLoader(() => "DATA");
    am.registerLoader("texture", texLoader);
    am.registerLoader("data", dataLoader);

    const tex = new AssetHandle<string>("texture", "shared.json");
    const data = new AssetHandle<string>("data", "shared.json");

    await am.loadAll([tex, data]);

    expect(am.get(tex)).toBe("TEX");
    expect(am.get(data)).toBe("DATA");
  });
});
