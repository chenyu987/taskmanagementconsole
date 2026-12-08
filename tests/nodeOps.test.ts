import { describe, expect, test } from "vitest";
import {
  outlineCreate,
  outlineMove,
  outlineRemove,
  outlineRestore,
  sortKeyAmong,
  tasksAddDependency,
  tasksMove,
  tasksRemove,
  tasksRemoveLink,
  tasksRestore,
  type ONode,
  type TRow,
} from "../src/lib/nodeOps";

/** 「先改了再说」的乐观更新（src/lib/nodeOps.ts）：和服务器的规则一致 */
const n = (id: string, parentId: string | undefined, sortKey: string, ws = "w1", ancestorIds: string[] = parentId ? [parentId] : []): ONode => ({
  _id: id,
  parentId,
  sortKey,
  workspaceId: ws,
  title: id,
  type: "bullet",
  ancestorIds,
  path: [...ancestorIds, id].join("/") + "/",
  depth: ancestorIds.length,
});
const data = () => ({
  rootIds: ["r"],
  nodes: [n("r", undefined, "a0"), n("a", "r", "a0"), n("b", "r", "a1"), n("a1", "a", "a0", "w1", ["r", "a"]), n("x", "r", "a2", "w2")],
});
const order = (d: { nodes: ONode[] } | undefined, parent: string) =>
  d!.nodes.filter((x) => x.parentId === parent).sort((p, q) => (p.sortKey < q.sortKey ? -1 : 1)).map((x) => x._id);

describe("大纲", () => {
  test("sortKeyAmong 和服务器一样：省略 = 最后，null = 最前，id = 紧跟在后面", () => {
    const sibs = [{ _id: "a", sortKey: "a0" }, { _id: "b", sortKey: "a1" }];
    expect(sortKeyAmong(sibs, undefined) > "a1").toBe(true);
    expect(sortKeyAmong(sibs, null) < "a0").toBe(true);
    const k = sortKeyAmong(sibs, "a");
    expect(k > "a0" && k < "a1").toBe(true);
  });

  test("新建：插在指定位置，继承空间和层级", () => {
    const d = outlineCreate(data(), { id: "t", parentId: "r", afterId: "a", title: "新", now: 1 });
    expect(order(d, "r")).toEqual(["a", "t", "b", "x"]);
    const t = d!.nodes.find((x) => x._id === "t")!;
    expect(t.workspaceId).toBe("w1");
    expect(t.ancestorIds).toEqual(["r"]);
    expect(t.depth).toBe(1);
    // 同一个临时 id 不重复加
    expect(outlineCreate(d, { id: "t", parentId: "r", now: 1 })).toBe(d);
  });

  test("缩进 / 移动：子孙一起改层级", () => {
    const d = outlineMove(data(), { nodeId: "a", parentId: "b" });
    expect(order(d, "b")).toEqual(["a"]);
    expect(d!.nodes.find((x) => x._id === "a1")!.ancestorIds).toEqual(["r", "b", "a"]);
    expect(d!.nodes.find((x) => x._id === "a1")!.depth).toBe(3);
  });

  test("不能移到自己下面、不能跨空间（和服务器一样拒绝，界面不动）", () => {
    const d = data();
    expect(outlineMove(d, { nodeId: "a", parentId: "a1" })).toBe(d);
    expect(outlineMove(d, { nodeId: "a", parentId: "x" })).toBe(d);
  });

  test("删除整枝 / 只删这一个（下面的上移一层），撤销放回去", () => {
    const d = data();
    const gone = outlineRemove(d, { nodeId: "a" });
    expect(gone!.nodes.map((x) => x._id)).not.toContain("a1");
    const lifted = outlineRemove(d, { nodeId: "a", children: "lift" });
    expect(order(lifted, "r")).toEqual(["a1", "b", "x"]);
    const back = outlineRestore(gone, d.nodes.filter((x) => x._id === "a" || x._id === "a1"));
    expect(back!.nodes).toHaveLength(5);
  });
});

const row = (id: string, parentId: string | undefined, depth: number, extra: Partial<TRow> = {}): TRow => ({
  _id: id,
  parentId,
  title: id,
  type: "task",
  depth,
  parent: parentId ? { _id: parentId, title: parentId, type: "task" } : null,
  children: [],
  dependsOn: [],
  blocking: [],
  openDeps: 0,
  ...extra,
});

describe("任务表", () => {
  const rows = () => [
    row("p", undefined, 1, { children: [{ _id: "c", title: "c", type: "task" }] }),
    row("c", "p", 2),
    row("q", undefined, 1),
  ];

  test("删除：连同子任务，别的行里的引用也去掉；撤销放回", () => {
    const withDep = tasksAddDependency(rows(), { fromId: "q", toId: "c", linkId: "l1" })!;
    expect(withDep.find((r) => r._id === "q")!.openDeps).toBe(1);
    const gone = tasksRemove(withDep, "p")!;
    expect(gone.map((r) => r._id)).toEqual(["q"]);
    expect(gone[0].dependsOn).toEqual([]);
    expect(gone[0].openDeps).toBe(0);
    const back = tasksRestore(gone, withDep.filter((r) => r._id !== "q"))!;
    expect(back.map((r) => r._id).sort()).toEqual(["c", "p", "q"]);
  });

  test("换上一层：parent、children、层级一起改", () => {
    const moved = tasksMove(rows(), { nodeId: "c", parentId: "q" })!;
    expect(moved.find((r) => r._id === "c")!.parent?._id).toBe("q");
    expect(moved.find((r) => r._id === "p")!.children).toEqual([]);
    expect(moved.find((r) => r._id === "q")!.children.map((c) => c._id)).toEqual(["c"]);
  });

  test("删连线：两头一起去掉", () => {
    const withDep = tasksAddDependency(rows(), { fromId: "q", toId: "c", linkId: "l1" })!;
    const gone = tasksRemoveLink(withDep, "l1")!;
    expect(gone.find((r) => r._id === "q")!.dependsOn).toEqual([]);
    expect(gone.find((r) => r._id === "c")!.blocking).toEqual([]);
  });
});
