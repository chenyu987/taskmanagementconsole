import { beforeEach, describe, expect, test, vi } from "vitest";

/**
 * 秒开缓存（src/lib/queryCache.ts）：按账号分开，退出登录后上一个账号的数据一条都不能留给下一个账号。
 * 测试环境没有 IndexedDB，只测内存这一层和账号切换规则。
 */
class MemoryStorage {
  m = new Map<string, string>();
  getItem(k: string) {
    return this.m.get(k) ?? null;
  }
  setItem(k: string, v: string) {
    this.m.set(k, v);
  }
  removeItem(k: string) {
    this.m.delete(k);
  }
}

let storage: MemoryStorage;
beforeEach(() => {
  storage = new MemoryStorage();
  (globalThis as { localStorage?: unknown }).localStorage = storage;
  vi.resetModules();
});

const load = () => import("../src/lib/queryCache");

describe("queryCache", () => {
  test("写进去就能同步读出来", async () => {
    const c = await load();
    c.setCacheUser("u1");
    c.writeCached(c.cacheKey("tasks:list", {}), [1, 2]);
    expect(c.readCached(c.cacheKey("tasks:list", {}))).toEqual([1, 2]);
    expect(c.readCached(c.cacheKey("tasks:list", { a: 1 }))).toBeUndefined();
    expect(storage.getItem("tasktree.cacheUser")).toBe("u1");
  });

  test("换账号：上一个账号的缓存清掉", async () => {
    const c = await load();
    c.setCacheUser("lyc");
    c.writeCached("k", "私人数据");
    c.setCacheUser("cxuq");
    expect(c.readCached("k")).toBeUndefined();
  });

  test("退出登录后、下一个账号确认前，旧页面回来的结果不收", async () => {
    const c = await load();
    c.setCacheUser("lyc");
    storage.setItem(c.TOKEN_KEY, "jwt");
    c.clearQueryCache();
    expect(storage.getItem(c.TOKEN_KEY)).toBeNull();
    expect(storage.getItem("tasktree.cacheUser")).toBeNull();
    // 退出请求还在路上，LYC 的页面又收到一次结果
    c.writeCached("k", "私人数据");
    c.setCacheUser("cxuq");
    expect(c.readCached("k")).toBeUndefined();
    // 确认之后正常收
    c.writeCached("k", "公司数据");
    expect(c.readCached("k")).toBe("公司数据");
  });

  test("第一次登录前的结果在知道是谁之后保留", async () => {
    const c = await load();
    c.writeCached("k", "v");
    c.setCacheUser("u1");
    expect(c.readCached("k")).toBe("v");
  });
});
