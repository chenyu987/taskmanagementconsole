import { beforeEach, describe, expect, it } from "vitest";
import { migrateStorageKeys } from "../src/lib/storageMigration";

/** 测试环境没有 localStorage，用一个内存版 */
function memoryStorage(): Storage {
  const m = new Map<string, string>();
  return {
    get length() { return m.size; },
    key: (i) => [...m.keys()][i] ?? null,
    getItem: (k) => m.get(k) ?? null,
    setItem: (k, v) => void m.set(k, String(v)),
    removeItem: (k) => void m.delete(k),
    clear: () => m.clear(),
  };
}

let localStorage: Storage;

describe("migrateStorageKeys", () => {
  beforeEach(() => { localStorage = memoryStorage(); });

  it("把 lifeos.* 搬到 tasktree.*，别的键不动", () => {
    localStorage.setItem("lifeos.currentSpace", '["a"]');
    localStorage.setItem("lifeos.undo:tasks:lyc", "[]");
    localStorage.setItem("locale", "en");
    migrateStorageKeys(localStorage);
    expect(localStorage.getItem("tasktree.currentSpace")).toBe('["a"]');
    expect(localStorage.getItem("tasktree.undo:tasks:lyc")).toBe("[]");
    expect(localStorage.getItem("lifeos.currentSpace")).toBeNull();
    expect(localStorage.getItem("locale")).toBe("en");
  });

  it("已经有新键时不覆盖", () => {
    localStorage.setItem("lifeos.currentSpace", "old");
    localStorage.setItem("tasktree.currentSpace", "new");
    migrateStorageKeys(localStorage);
    expect(localStorage.getItem("tasktree.currentSpace")).toBe("new");
    expect(localStorage.getItem("lifeos.currentSpace")).toBeNull();
  });
});
