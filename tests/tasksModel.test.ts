import { describe, expect, test } from "vitest";
import { PRESETS, applyPreset, isTodayTask, groupTasks, relativeDate, sortTasks, type Task } from "../src/features/tasks/model";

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
