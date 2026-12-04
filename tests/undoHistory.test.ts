import { beforeEach, describe, expect, test } from "vitest";
import { clearSnapshot } from "../src/lib/offlineSnapshot";
import { loadUndoHistory, saveUndoHistory, UNDO_MAX, UNDO_TTL_MS } from "../src/lib/undoHistory";

/** 测试环境没有 localStorage，用一个内存版顶上（带 key / length，清理时要遍历） */
function memoryStorage() {
  const m = new Map<string, string>();
  return {
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => void m.set(k, v),
    removeItem: (k: string) => void m.delete(k),
    key: (i: number) => [...m.keys()][i] ?? null,
    get length() {
      return m.size;
    },
  };
}

type E = { at: number; label: string };

describe("任务表的撤销记录（刷新后还在）", () => {
  beforeEach(() => {
    (globalThis as { localStorage?: unknown }).localStorage = memoryStorage();
  });

  test("按人分开存；最多 30 笔；超过 24 小时的不要", () => {
    const now = 1_000_000_000;
    saveUndoHistory<E>("tasks:lyc", [
      { at: now - UNDO_TTL_MS - 1, label: "太旧" },
      { at: now - 1000, label: "隐藏" },
    ]);
    expect(loadUndoHistory<E>("tasks:lyc", now).map((e) => e.label)).toEqual(["隐藏"]);
    expect(loadUndoHistory<E>("tasks:cxuq", now)).toEqual([]);

    saveUndoHistory<E>("tasks:lyc", Array.from({ length: 40 }, (_, i) => ({ at: now, label: String(i) })));
    const list = loadUndoHistory<E>("tasks:lyc", now);
    expect(list).toHaveLength(UNDO_MAX);
    expect(list.at(-1)?.label).toBe("39");
  });

  test("坏数据当作没有；退出登录（clearSnapshot）清掉所有人的撤销记录", () => {
    localStorage.setItem("tasktree.undo:tasks:lyc", "{not json");
    expect(loadUndoHistory("tasks:lyc")).toEqual([]);
    saveUndoHistory<E>("tasks:lyc", [{ at: Date.now(), label: "x" }]);
    saveUndoHistory<E>("tasks:cxuq", [{ at: Date.now(), label: "y" }]);
    clearSnapshot();
    expect(loadUndoHistory("tasks:lyc")).toEqual([]);
    expect(loadUndoHistory("tasks:cxuq")).toEqual([]);
  });
});
