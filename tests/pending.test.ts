import { describe, expect, test } from "vitest";
import { addPending, applyPending, onBackgroundError, pendingCount } from "../src/lib/pending";
import { cacheKey } from "../src/lib/queryCache";
import { canonical, newTempId, resolveArgs, stableKey } from "../src/lib/tempIds";
import { wrapMutation } from "../src/lib/useMutation";
import { api } from "../convex/_generated/api";

/** 修改先显示、服务器确认后去掉（src/lib/pending.ts、tempIds.ts、useMutation.ts） */
const KEY = cacheKey("nodes:outline", {});
const outline = (titles: string[]) => ({ rootIds: [], nodes: titles.map((t) => ({ _id: t, title: t })) });

describe("还没确认的修改", () => {
  test("套在服务器的值上，去掉后回到服务器的值", () => {
    const off = addPending((store) => {
      const cur = store.getQuery(api.nodes.outline, {}) as unknown as ReturnType<typeof outline> | undefined;
      if (cur) store.setQuery(api.nodes.outline, {}, { ...cur, nodes: [...cur.nodes, { _id: "new", title: "new" }] } as never);
    }, {});
    const base = outline(["a"]);
    expect((applyPending(KEY, base) as typeof base).nodes.map((n) => n._id)).toEqual(["a", "new"]);
    off();
    expect(pendingCount()).toBe(0);
    expect(applyPending(KEY, base)).toBe(base);
  });

  test("服务器确认后才去掉；失败了也去掉", async () => {
    let finish!: (v: unknown) => void;
    const m = wrapMutation<typeof api.nodes.update>(() => new Promise((r) => (finish = r)), () => {});
    const p = m({ nodeId: "n" as never });
    expect(pendingCount()).toBe(1);
    await new Promise((r) => setTimeout(r, 0));
    expect(pendingCount()).toBe(1);
    finish(null);
    await p;
    expect(pendingCount()).toBe(0);
    const bad = wrapMutation<typeof api.nodes.update>(() => Promise.reject(new Error("x")), () => {});
    const errors: unknown[] = [];
    const stop = onBackgroundError((e) => errors.push(e));
    bad.fire({ nodeId: "n" as never });
    await new Promise((r) => setTimeout(r, 0));
    stop();
    expect(pendingCount()).toBe(0);
    expect(errors).toHaveLength(1);
  });
});

describe("临时 id", () => {
  test("新建立刻拿到临时 id；之后对它的修改等真 id 再发", async () => {
    let finishCreate!: (id: string) => void;
    const create = wrapMutation<typeof api.nodes.create>(() => new Promise((r) => (finishCreate = r as (id: string) => void)), null);
    const tempId = create.withTempId(() => () => {})({ parentId: "p" as never });
    expect(tempId.startsWith("optimistic:")).toBe(true);
    await new Promise((r) => setTimeout(r, 0));

    const sent: unknown[] = [];
    const update = wrapMutation<typeof api.nodes.update>(async (a) => void sent.push(a), null);
    const p = update({ nodeId: tempId as never, title: "打字" });
    await new Promise((r) => setTimeout(r, 0));
    expect(sent).toEqual([]); // 还没有真 id，先不发

    finishCreate("real1");
    await p;
    expect(sent).toEqual([{ nodeId: "real1", title: "打字" }]);
    expect(canonical(tempId)).toBe("real1");
    // React key 不变，输入框不重新挂载
    expect(stableKey("real1")).toBe(tempId);
  });

  test("resolveArgs 换掉嵌套的临时 id", async () => {
    expect(await resolveArgs({ a: [1, "x"], b: { c: "y" } })).toEqual({ a: [1, "x"], b: { c: "y" } });
    const id = newTempId();
    const { resolveTemp } = await import("../src/lib/tempIds");
    resolveTemp(id, "r9");
    expect(await resolveArgs({ list: [id] })).toEqual({ list: ["r9"] });
  });
});
