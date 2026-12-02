import ELK from "elkjs/lib/elk.bundled.js";
import { describe, expect, test } from "vitest";
import { autoLayout, canDropOn, centerOnServes, mapItems, mergeManual, subtreeIds, treeLayout, balancedWrap, wrapLines, type Size } from "../src/features/graph/mindmap";
import { buildTree, VIRTUAL_ROOT, type OutlineNode } from "../src/features/outline/tree";

/** 思维导图的纯函数：展开、左右分边、拖放规则、自动布局 + 手动坐标 */
const n = (id: string, parentId: string | undefined, sortKey: string, ws = "p", extra: Partial<OutlineNode> = {}): OutlineNode => ({
  _id: id,
  parentId,
  title: id,
  type: "task",
  sortKey,
  workspaceId: ws,
  ...extra,
});

const NODES = [
  n("root", undefined, "a0"),
  n("a", "root", "a0"),
  n("a1", "a", "a0"),
  n("a2", "a", "a1"),
  n("b", "root", "a1", "p", { collapsed: true }),
  n("b1", "b", "a0"),
  n("c", "root", "a2", "e"),
  n("c1", "c", "a0", "e"),
];
const tree = buildTree(NODES, ["root"]);

describe("mapItems", () => {
  test("第一层前一半在右、后一半在左；折叠的节点不展开，但记得有几个子节点", () => {
    const items = mapItems(tree, "root");
    expect(items.map((i) => i.id)).toEqual(["root", "a", "a1", "a2", "b", "c", "c1"]);
    const side = Object.fromEntries(items.map((i) => [i.id, i.side]));
    expect(side).toMatchObject({ root: null, a: "right", a1: "right", b: "right", c: "left", c1: "left" });
    const b = items.find((i) => i.id === "b")!;
    expect(b).toMatchObject({ collapsed: true, childCount: 1 });
  });

  test("放大到某一枝：它是根，子节点按同样规则分边", () => {
    const items = mapItems(tree, "a");
    expect(items.map((i) => [i.id, i.side, i.depth])).toEqual([
      ["a", null, 0],
      ["a1", "right", 1],
      ["a2", "left", 1],
    ]);
  });

  test("多个顶层（虚拟根）", () => {
    const t = buildTree([n("x", undefined, "a0"), n("y", undefined, "a1")], ["x", "y"]);
    const items = mapItems(t, VIRTUAL_ROOT);
    expect(items[0]).toMatchObject({ id: VIRTUAL_ROOT, node: null, childCount: 2 });
  });

  test("subtreeIds：自己和展开着的子孙", () => {
    const items = mapItems(tree, "root");
    expect([...subtreeIds(items, "a")].sort()).toEqual(["a", "a1", "a2"]);
    expect([...subtreeIds(items, "b")]).toEqual(["b"]);
  });
});

describe("canDropOn", () => {
  test("不能放到自己、自己的子孙、原来的父节点、虚拟根、另一个空间", () => {
    expect(canDropOn(tree, "a1", "b")).toBe(true);
    expect(canDropOn(tree, "a", "a")).toBe(false);
    expect(canDropOn(tree, "a", "a2")).toBe(false);
    expect(canDropOn(tree, "a1", "a")).toBe(false);
    expect(canDropOn(tree, "a1", VIRTUAL_ROOT)).toBe(false);
    expect(canDropOn(tree, "a1", "c")).toBe(false);
  });
});

describe("autoLayout + mergeManual", () => {
  const items = mapItems(tree, "root");
  const sizes = new Map<string, Size>(items.map((i) => [i.id, { width: 80, height: 34 }]));

  test("根居中；右边的在根右边、左边的在根左边；兄弟按顺序从上到下", async () => {
    const pos = await autoLayout(new ELK(), items, sizes);
    expect(pos.get("root")).toEqual({ x: -40, y: -17 });
    expect(pos.get("a")!.x).toBeGreaterThan(40);
    expect(pos.get("a1")!.x).toBeGreaterThan(pos.get("a")!.x);
    expect(pos.get("c")!.x + 80).toBeLessThan(-40);
    expect(pos.get("c1")!.x).toBeLessThan(pos.get("c")!.x);
    expect(pos.get("a1")!.y).toBeLessThan(pos.get("a2")!.y);
    expect(pos.get("a")!.y).toBeLessThan(pos.get("b")!.y);
  });

  test("手动拖过的节点用存下的位置，没拖过的子孙跟着平移；还没算出来的新节点放在父节点旁边", () => {
    const auto = new Map([
      ["root", { x: 0, y: 0 }],
      ["a", { x: 100, y: 0 }],
      ["a1", { x: 200, y: -20 }],
      ["a2", { x: 200, y: 20 }],
      ["c", { x: -100, y: 0 }],
    ]);
    const manual = new Map([["a", { x: 100, y: 300 }]]);
    const out = mergeManual(items, auto, manual, sizes);
    expect(out.get("a")).toEqual({ x: 100, y: 300 });
    expect(out.get("a1")).toEqual({ x: 200, y: 280 });
    expect(out.get("c")).toEqual({ x: -100, y: 0 });
    // b、c1 没有自动坐标：b 放在根的右边，c1 放在 c 的左边
    expect(out.get("b")).toEqual({ x: 80 + 56, y: 0 });
    expect(out.get("c1")).toEqual({ x: -100 - 56 - 80, y: 0 });
  });
});

describe("树状图（mode = tree）", () => {
  const items = mapItems(tree, "root", "tree");
  const sizes = new Map<string, Size>(items.map((i) => [i.id, { width: 80, height: 34 }]));

  test("所有节点 side = down；子节点在父节点下面，兄弟从左到右按顺序", async () => {
    expect(items.filter((i) => i.depth > 0).every((i) => i.side === "down")).toBe(true);
    const pos = await autoLayout(new ELK(), items, sizes);
    expect(pos.get("a")!.y).toBeGreaterThan(pos.get("root")!.y + 34);
    expect(pos.get("a1")!.y).toBeGreaterThan(pos.get("a")!.y + 34);
    expect(pos.get("a")!.x).toBeLessThan(pos.get("b")!.x);
    expect(pos.get("b")!.x).toBeLessThan(pos.get("c")!.x);
    expect(pos.get("a1")!.x).toBeLessThan(pos.get("a2")!.x);
  });

  test("还没算出来的新节点放在父节点正下方", () => {
    const out = mergeManual(items, new Map([["root", { x: 0, y: 0 }]]), new Map(), sizes);
    expect(out.get("a")).toEqual({ x: 0, y: 34 + 64 });
  });
});

describe("树状图往上长（treeDir = up）", () => {
  const items = mapItems(tree, "root", "tree", "up");
  const sizes = new Map<string, Size>(items.map((i) => [i.id, { width: 80, height: 34 }]));

  test("所有节点 side = up；子节点在父节点上面（和往下长上下镜像），兄弟顺序不变", async () => {
    expect(items.filter((i) => i.depth > 0).every((i) => i.side === "up")).toBe(true);
    const pos = await autoLayout(new ELK(), items, sizes);
    const down = await autoLayout(new ELK(), mapItems(tree, "root", "tree"), sizes);
    expect(pos.get("a")!.y + 34).toBeLessThan(pos.get("root")!.y);
    expect(pos.get("a1")!.y + 34).toBeLessThan(pos.get("a")!.y);
    for (const id of ["a", "a1", "b", "c"]) {
      expect(pos.get(id)!.x).toBe(down.get(id)!.x);
      expect(pos.get(id)!.y).toBe(-down.get(id)!.y - 34);
    }
  });

  test("还没算出来的新节点放在父节点正上方", () => {
    const out = mergeManual(items, new Map([["root", { x: 0, y: 0 }]]), new Map(), sizes);
    expect(out.get("a")).toEqual({ x: 0, y: -64 - 34 });
  });
});

describe("centerOnServes：被好几项指向的节点放到它们正中间", () => {
  // root 下面一行 p、q、r；x 挂在 p 下面（上面还有 x1），q、r 也指向 x
  const it = (id: string, parentId: string | null, depth: number) => ({ id, node: null, parentId, side: "down" as const, depth, childCount: 0, collapsed: false });
  const items = [it("root", null, 0), it("p", "root", 1), it("x", "p", 2), it("x1", "x", 3), it("q", "root", 1), it("r", "root", 1)];
  const sizes = new Map(items.map((i) => [i.id, { width: 40, height: 20 }]));
  const auto = new Map([
    ["root", { x: 100, y: 0 }],
    ["p", { x: 0, y: 60 }],
    ["q", { x: 100, y: 60 }],
    ["r", { x: 200, y: 60 }],
    ["x", { x: 0, y: 120 }],
    ["x1", { x: 0, y: 180 }],
  ]);

  test("挪到父节点和指向它的几项的中间，上面整枝一起挪", () => {
    const out = centerOnServes(items, auto, sizes, [["q", "x"], ["r", "x"]]);
    expect(out.get("x")).toEqual({ x: 100, y: 120 });
    expect(out.get("x1")).toEqual({ x: 100, y: 180 });
    expect(out.get("q")).toEqual({ x: 100, y: 60 });
  });

  test("不在同一行、或者挪过去会重叠，就不挪", () => {
    expect(centerOnServes(items, auto, sizes, [["root", "x"]]).get("x")).toEqual({ x: 0, y: 120 });
    const crowded = new Map(auto).set("q", { x: 100, y: 120 });
    expect(centerOnServes(items, crowded, sizes, [["r", "x"]]).get("x")).toEqual({ x: 0, y: 120 });
  });
});

describe("wrapLines（树状图的长标题换行）", () => {
  // 测试环境没有 canvas：汉字按 px 宽，其他字符按 0.55px 估
  test("短标题一行", () => {
    expect(wrapLines("饮食", 14, 400, false, 120)).toEqual({ lines: 1, width: 28 });
  });
  test("汉字之间随处可断，每行不超过上限", () => {
    const r = wrapLines("每天和AI聊天让AI讲书提升认知", 14, 400, false, 120);
    expect(r.lines).toBe(2);
    expect(r.width).toBeLessThanOrEqual(120);
  });
  test("英文按词断，不把词拆开", () => {
    const r = wrapLines("持续认识新人 App/Social", 14, 400, false, 120);
    expect(r.lines).toBe(2);
  });
});

describe("treeLayout（树状图：对称、整齐）", () => {
  const it = (id: string, parentId: string | null, depth: number) => ({ id, node: null, parentId, side: "down" as const, depth, childCount: 0, collapsed: false });
  const center = (pos: Map<string, { x: number }>, id: string) => pos.get(id)!.x + 20;

  test("每个节点在子节点正中间；同一行一样的 y", () => {
    const items = [it("root", null, 0), it("a", "root", 1), it("a1", "a", 2), it("a2", "a", 2), it("a3", "a", 2), it("b", "root", 1)];
    const sizes = new Map(items.map((i) => [i.id, { width: 40, height: 30 }]));
    const pos = treeLayout(items, sizes);
    expect(center(pos, "a")).toBeCloseTo((center(pos, "a1") + center(pos, "a3")) / 2);
    expect(center(pos, "root")).toBeCloseTo((center(pos, "a") + center(pos, "b")) / 2);
    expect(new Set(["a1", "a2", "a3"].map((id) => pos.get(id)!.y)).size).toBe(1);
    expect(pos.get("a1")!.y - pos.get("a")!.y).toBe(30 + 64);
  });

  test("几项一起汇到同一个节点：并排成一块，汇到的节点在块的正中间", () => {
    // root 下面 p、q、r；x 挂在 q 下面，p、r 也指向 x
    const items = [it("root", null, 0), it("p", "root", 1), it("q", "root", 1), it("x", "q", 2), it("x1", "x", 3), it("x2", "x", 3), it("r", "root", 1)];
    const sizes = new Map(items.map((i) => [i.id, { width: 40, height: 30 }]));
    const pos = treeLayout(items, sizes, [["p", "x"], ["r", "x"]]);
    // p、q、r 挨着（间距 16），x 在 p 和 r 的正中间
    expect(pos.get("q")!.x - pos.get("p")!.x).toBe(56);
    expect(pos.get("r")!.x - pos.get("q")!.x).toBe(56);
    expect(center(pos, "x")).toBeCloseTo((center(pos, "p") + center(pos, "r")) / 2);
  });
});

test("balancedWrap：各行差不多长，不留一个字的尾巴", () => {
  // 测试环境：汉字 14px 一个
  expect(wrapLines("一二三四五六七八九", 14, 400, false, 112)).toEqual({ lines: 2, width: 112 });
  expect(balancedWrap("一二三四五六七八九", 14, 400, false, 112)).toEqual({ lines: 2, width: 70 });
});
