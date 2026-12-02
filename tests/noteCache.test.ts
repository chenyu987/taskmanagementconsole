import { beforeEach, describe, expect, test } from "vitest";
import { cacheNote, clearNotes, isEmptyDoc, loadNote, planMerge, saveDraft, settleNote, withoutIds } from "../src/lib/noteCache";

/** 测试环境没有 localStorage：用内存里的一个代替 */
class MemoryStorage {
  private m = new Map<string, string>();
  getItem(k: string) {
    return this.m.get(k) ?? null;
  }
  setItem(k: string, v: string) {
    this.m.set(k, v);
  }
  removeItem(k: string) {
    this.m.delete(k);
  }
  keys() {
    return [...this.m.keys()];
  }
}

const p = (text: string, id = text) => ({ id, type: "paragraph", content: [{ type: "text", text }], children: [] });
const EMPTY = [{ id: "e", type: "paragraph", content: [], children: [] }];

beforeEach(() => {
  const store = new MemoryStorage();
  // clearNotes 用 Object.keys(localStorage) 枚举：给它一个能枚举键的代理
  (globalThis as { localStorage?: unknown }).localStorage = new Proxy(store, {
    ownKeys: () => store.keys(),
    getOwnPropertyDescriptor: () => ({ enumerable: true, configurable: true }),
  });
});

describe("笔记的离线副本（noteCache）", () => {
  test("在线缓存不覆盖未合并的草稿；离线第一次修改时记下 base", () => {
    cacheNote("n1", [p("A")]);
    saveDraft("n1", [p("A"), p("B")]);
    saveDraft("n1", [p("A"), p("B"), p("C")]);
    let n = loadNote("n1")!;
    expect(n.draft).toBe(true);
    expect(n.base).toEqual([p("A")]);
    cacheNote("n1", [p("X")]);
    expect(loadNote("n1")!.doc).toHaveLength(3);
    settleNote("n1", [p("A"), p("B"), p("C")]);
    n = loadNote("n1")!;
    expect(n.draft).toBe(false);
    expect(n.base).toBeNull();
  });

  test("合并：服务器没变 → 替换；别人改过 → 接在后面；已经同步 → 不动", () => {
    const draft = { doc: [p("A"), p("B")], base: [p("A")], draft: true, savedAt: 1 };
    expect(planMerge([p("A")], draft)).toBe("replace");
    expect(planMerge([p("A"), p("Z")], draft)).toBe("append");
    expect(planMerge([p("A"), p("B")], draft)).toBe("none");
    expect(planMerge([p("A")], { ...draft, draft: false })).toBe("none");
  });

  test("离线时新写的笔记（base = null）：服务器上是空文档就替换，否则接在后面；空草稿不合并", () => {
    const draft = { doc: [p("新")], base: null, draft: true, savedAt: 1 };
    expect(planMerge(EMPTY, draft)).toBe("replace");
    expect(planMerge([p("别人写的")], draft)).toBe("append");
    expect(planMerge([p("别人写的")], { ...draft, doc: EMPTY })).toBe("none");
  });

  test("isEmptyDoc / withoutIds / clearNotes", () => {
    expect(isEmptyDoc(EMPTY)).toBe(true);
    expect(isEmptyDoc([p("x")])).toBe(false);
    expect(withoutIds([{ ...p("x"), children: [p("y")] }])).toEqual([
      { type: "paragraph", content: [{ type: "text", text: "x" }], children: [{ type: "paragraph", content: [{ type: "text", text: "y" }], children: [] }] },
    ]);
    cacheNote("n2", [p("x")]);
    clearNotes();
    expect(loadNote("n2")).toBeNull();
  });
});
