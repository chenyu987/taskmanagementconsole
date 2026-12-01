import { describe, expect, test } from "vitest";
import type { Task } from "../src/features/tasks/model";
import { applySavedView, matchFilter, newView, normalizeViews, type SavedView } from "../src/features/tasks/views";

const TODAY = "2026-12-01";
const base = (p: Partial<Task> & Pick<Task, "_id" | "status">): Task => ({
  title: p._id,
  type: "task",
  workspaceId: "e",
  createdAt: 0,
  project: null,
  area: null,
  sortKey: p._id,
  parent: null,
  children: [],
  depth: 1,
  dependsOn: [],
  blocking: [],
  openDeps: 0,
  ...p,
});

const tasks = [
  base({ _id: "a", status: "in_progress", assigneeId: "lyc", priority: "p1", dueDate: "2026-11-28", title: "更新简历" }),
  base({ _id: "b", status: "pending", assigneeId: "team", priority: "p0", dueDate: "2026-12-05", openDeps: 2 }),
  base({ _id: "c", status: "done", workspaceId: "p", title: "跑步" }),
  base({ _id: "d", status: "backlog", assigneeId: "lyc", project: { _id: "season", title: "雪季" } }),
];
const ids = (v: SavedView, space: string | null = null) => applySavedView(tasks, v, space, TODAY).map((t) => t._id);

describe("命名视图（筛选 / 排序）", () => {
  test("AND / OR，嵌套一层条件组", () => {
    const v = newView("我的");
    v.filter = { op: "and", rules: [{ field: "assignee", op: "is", value: "lyc" }, { field: "status", op: "isNot", value: "done" }] };
    expect(ids(v)).toEqual(["a", "d"]);
    v.filter = {
      op: "or",
      rules: [
        { field: "priority", op: "is", value: "p0" },
        { op: "and", rules: [{ field: "workspace", op: "is", value: "p" }, { field: "title", op: "contains", value: "跑" }] },
      ],
    };
    expect(ids(v).sort()).toEqual(["b", "c"]);
  });

  test("日期（含 today）、空值、未完成依赖数、值没填的条件不生效", () => {
    const f = (rules: SavedView["filter"]["rules"]) => tasks.filter((t) => matchFilter(t, { op: "and", rules }, TODAY)).map((t) => t._id);
    expect(f([{ field: "dueDate", op: "before", value: "today" }])).toEqual(["a"]);
    expect(f([{ field: "dueDate", op: "isEmpty" }])).toEqual(["c", "d"]);
    expect(f([{ field: "project", op: "isNotEmpty" }])).toEqual(["d"]);
    expect(f([{ field: "openDeps", op: "gt", value: "0" }])).toEqual(["b"]);
    expect(f([{ field: "openDeps", op: "is", value: "0" }])).toEqual(["a", "c", "d"]);
    expect(f([{ field: "assignee", op: "is" }])).toHaveLength(4);
  });

  test("多列排序，可以倒序；上方的空间筛选也生效", () => {
    const v = newView("按优先级");
    v.sort = [{ key: "priority", dir: "asc" }, { key: "title", dir: "desc" }];
    // 没有优先级的 c（跑步）和 d 并列，再按标题倒序
    expect(ids(v)).toEqual(["b", "a", "c", "d"]);
    v.sort = [{ key: "dueDate", dir: "desc" }];
    const order = ids(v);
    expect(order.indexOf("b")).toBeLessThan(order.indexOf("a"));
    expect(ids(newView("x"), "p")).toEqual(["c"]);
  });

  test("从数据库读出的设置：不认识的字段、条件和超过一层的嵌套都丢掉", () => {
    const raw = [
      { id: "1", name: "好的", kind: "board", group: "status", sort: [{ key: "dueDate", dir: "desc" }, { key: "nope" }], filter: { op: "or", rules: [
        { field: "status", op: "is", value: "done" },
        { field: "status", op: "contains", value: "x" },
        { field: "hacker", op: "is" },
        { op: "and", rules: [{ field: "title", op: "contains", value: "a" }, { op: "or", rules: [] }] },
      ] } },
      { name: "没有 id" },
      "垃圾",
    ];
    const [v, ...rest] = normalizeViews(raw);
    expect(rest).toEqual([]);
    expect(v).toMatchObject({ id: "1", kind: "board", group: "status", sort: [{ key: "dueDate", dir: "desc" }] });
    expect(v.filter).toEqual({ op: "or", rules: [{ field: "status", op: "is", value: "done" }, { op: "and", rules: [{ field: "title", op: "contains", value: "a" }] }] });
    expect(normalizeViews(null)).toEqual([]);
  });
});
