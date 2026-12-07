import { describe, expect, test } from "vitest";
import { PRESETS, applyPreset, descendantIds, isSubItem, isTodayTask, groupTasks, nestRows, relativeDate, sortTasks, type Task } from "../src/features/tasks/model";

const base = (p: Partial<Task> & Pick<Task, "_id" | "status">): Task => ({
  title: p._id,
  type: "task",
  workspaceId: "w",
  createdAt: 0,
  project: null,
  area: null,
  areas: [],
  sortKey: "a0",
  parent: null,
  children: [],
  depth: 1,
  dependsOn: [],
  blocking: [],
  openDeps: 0,
  ...p,
});

describe("多维表格的纯函数", () => {
  test("按状态的自定义顺序 + 优先级排序", () => {
    const rows = [
      base({ _id: "a", status: "backlog" }),
      base({ _id: "b", status: "done" }),
      base({ _id: "c", status: "pending", priority: "p2" }),
      base({ _id: "d", status: "pending", priority: "p0" }),
      base({ _id: "e", status: "blocked" }),
      base({ _id: "f", status: "in_progress" }),
    ];
    expect(sortTasks(rows, ["status", "priority"]).map((r) => r._id)).toEqual(["f", "e", "d", "c", "b", "a"]);
  });

  test("分组：按给定顺序，没有值的放最后", () => {
    const rows = [base({ _id: "a", status: "pending" }), base({ _id: "b", status: "pending", assigneeId: "x" }), base({ _id: "c", status: "pending", assigneeId: "me" })];
    expect(groupTasks(rows, "assignee", ["me", "x"]).map((g) => g.key)).toEqual(["me", "x", ""]);
  });

  test("预设视图：AI 待办只要指给 AI 且没完成的；空间筛选", () => {
    const rows = [
      base({ _id: "a", status: "pending", assigneeId: "ai" }),
      base({ _id: "b", status: "done", assigneeId: "ai" }),
      base({ _id: "c", status: "pending", assigneeId: "ai", workspaceId: "w2" }),
    ];
    const ai = PRESETS.find((p) => p.id === "ai")!;
    expect(applyPreset(rows, ai, null).map((r) => r._id)).toEqual(["a", "c"]);
    expect(applyPreset(rows, ai, ["w2"]).map((r) => r._id)).toEqual(["c"]);
  });

  test("相对日期：前后 5 天内显示几天前 / 几天后", () => {
    expect(relativeDate("2026-11-25", "2026-11-25")).toEqual({ kind: "today" });
    expect(relativeDate("2026-11-20", "2026-11-25")).toEqual({ kind: "ago", days: 5 });
    expect(relativeDate("2026-11-30", "2026-11-25")).toEqual({ kind: "in", days: 5 });
    expect(relativeDate("2026-12-01", "2026-11-25")).toEqual({ kind: "date", date: "2026-12-01" });
    expect(relativeDate("2027-01-01", "2026-12-31")).toEqual({ kind: "in", days: 1 });
  });
});

describe("isTodayTask（任务表「今天要做」）", () => {
  const base = { _id: "x", title: "x", type: "task", workspaceId: "w", createdAt: 0, project: null, area: null, areas: [], sortKey: "a0", parent: null, children: [], depth: 1, dependsOn: [], blocking: [], openDeps: 0 } satisfies Task;
  const env = { today: "2026-12-03", me: "u1" };
  test("逾期、今天到期、已开始、进行中、今天完成的算；别人的、以后的、取消的不算", () => {
    expect(isTodayTask({ ...base, status: "pending", dueDate: "2026-12-01" }, env)).toBe(true);
    expect(isTodayTask({ ...base, status: "pending", dueDate: "2026-12-03" }, env)).toBe(true);
    expect(isTodayTask({ ...base, status: "pending", startDate: "2026-12-02", dueDate: "2026-12-09" }, env)).toBe(true);
    expect(isTodayTask({ ...base, status: "in_progress" }, env)).toBe(true);
    expect(isTodayTask({ ...base, status: "done", completedAt: new Date(2026, 11, 3, 9).getTime() }, env)).toBe(true);
    expect(isTodayTask({ ...base, status: "done", completedAt: new Date(2026, 11, 2, 9).getTime() }, env)).toBe(false);
    expect(isTodayTask({ ...base, status: "in_progress", assigneeId: "u2" }, env)).toBe(false);
    expect(isTodayTask({ ...base, status: "pending", startDate: "2026-12-05" }, env)).toBe(false);
    expect(isTodayTask({ ...base, status: "cancelled", dueDate: "2026-12-01" }, env)).toBe(false);
    expect(isTodayTask({ ...base }, env)).toBe(false);
  });
});

describe("子任务：嵌套 / 只看上层", () => {
  const ref = (id: string) => ({ _id: id, title: id, type: "task" });
  const r = (id: string, parent?: string) => ({ _id: id, parent: parent ? ref(parent) : null });
  // a 下面有 b、c；b 下面有 d；e 的上一层 x 不在这批行里
  const rows = [r("b", "a"), r("a"), r("d", "b"), r("e", "x"), r("c", "a")];

  test("没展开：只列最外层，带子任务数", () => {
    expect(nestRows(rows, new Set()).map((n) => [n.task._id, n.level, n.kids])).toEqual([
      ["a", 0, 2],
      ["e", 0, 0],
    ]);
  });

  test("展开后子任务按原来的先后排在上一层下面，一层层缩进", () => {
    expect(nestRows(rows, new Set(["a", "b"])).map((n) => [n.task._id, n.level])).toEqual([
      ["a", 0],
      ["b", 1],
      ["d", 2],
      ["c", 1],
      ["e", 0],
    ]);
  });

  test("引导线：每一列的竖线在后面还有兄弟时接着往下画", () => {
    expect(nestRows(rows, new Set(["a", "b"])).map((n) => [n.task._id, n.rails])).toEqual([
      ["a", []],
      ["b", [true]], // b 后面还有 c：├
      ["d", [true, false]], // 第 0 列 b 的竖线继续；d 是 b 的最后一个：└
      ["c", [false]], // a 的最后一个：└
      ["e", []],
    ]);
  });

  test("几项一起连着同一个下一层：排在一起连成一组，共同的下一层挂在组下面", () => {
    // p 下面有 s1、x、s2、s3；k 的主上一层是 s1，另外也服务于 s2、s3（同一层的兄弟）
    const k = { _id: "k", parent: ref("s1"), alsoParents: [ref("s2"), ref("s3")] };
    const list = [r("p"), r("s1", "p"), r("x", "p"), r("s2", "p"), r("s3", "p"), k, r("k2", "k")];
    const out = nestRows(list, new Set(["p", "s1", "k"])); // s1 是组的第一项：它的箭头管共同的下一层
    expect(out.map((n) => [n.task._id, n.level, n.kids, n.rails, n.join])).toEqual([
      ["p", 0, 4, [], undefined],
      ["s1", 1, 1, [true], { top: false, down: true }],
      ["s2", 1, 0, [true], { top: true, down: true }],
      ["s3", 1, 0, [true], { top: true, down: true }],
      ["k", 2, 1, [true, false], undefined],
      ["k2", 3, 0, [true, false, false], undefined],
      ["x", 1, 0, [false], undefined],
    ]);
    // 组的第一项收起：组还在一起，共同的下一层不列出来，最后一项下面不再接线
    const shut = nestRows(list, new Set(["p"]));
    expect(shut.map((n) => [n.task._id, n.kids, n.join?.down])).toEqual([
      ["p", 4, undefined],
      ["s1", 1, true],
      ["s2", 0, true],
      ["s3", 0, false],
      ["x", 0, undefined],
    ]);
  });

  test("descendantIds：整枝子孙（⌥ 点箭头一起展开）", () => {
    expect(descendantIds(rows, "a").sort()).toEqual(["b", "c", "d"]);
    expect(descendantIds(rows, "d")).toEqual([]);
  });

  test("isSubItem：上一层是任务表里的任务才算子任务", () => {
    const ids = new Set(["a", "b"]);
    expect(isSubItem(r("b", "a"), ids)).toBe(true);
    expect(isSubItem(r("e", "x"), ids)).toBe(false);
    expect(isSubItem(r("a"), ids)).toBe(false);
  });
});
