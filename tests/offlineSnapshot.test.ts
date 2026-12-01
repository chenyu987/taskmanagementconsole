import { beforeEach, describe, expect, test } from "vitest";
import { clearSnapshot, loadSnapshot, saveSnapshot } from "../src/lib/offlineSnapshot";

/** 测试环境没有 localStorage，用一个内存版顶上 */
function memoryStorage() {
  const m = new Map<string, string>();
  return {
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => void m.set(k, v),
    removeItem: (k: string) => void m.delete(k),
  };
}

describe("离线快照（PWA）", () => {
  beforeEach(() => {
    (globalThis as { localStorage?: unknown }).localStorage = memoryStorage();
  });

  test("分两次存（今日 + 任务）会合并；换账号从头存；退出登录清掉", () => {
    expect(loadSnapshot()).toBeNull();
    saveSnapshot("lyc", { workspaces: [{ _id: "w", name: "私人" }], people: [] }, 1);
    saveSnapshot("lyc", { tasks: [] }, 2);
    expect(loadSnapshot()).toMatchObject({ userId: "lyc", savedAt: 2, workspaces: [{ name: "私人" }], tasks: [] });

    saveSnapshot("cxuq", { tasks: [] }, 3);
    const s = loadSnapshot()!;
    expect(s.userId).toBe("cxuq");
    expect(s.workspaces).toEqual([]);

    clearSnapshot();
    expect(loadSnapshot()).toBeNull();
  });

  test("存储坏了或不可用时不报错", () => {
    localStorage.setItem("offline-snapshot:v1", "{坏的");
    expect(loadSnapshot()).toBeNull();
    (globalThis as { localStorage?: unknown }).localStorage = undefined;
    expect(() => saveSnapshot("lyc", {})).not.toThrow();
    expect(loadSnapshot()).toBeNull();
  });
});
