import { describe, expect, test } from "vitest";
import { dueBucket, groupTasks, type Task } from "../src/features/tasks/model";
import { calcFns, calculate, insertColumn, normalizeLayouts, orderColumns, sortFirst } from "../src/features/tasks/layout";
import { readProp, type PropertyDef } from "../src/features/tasks/properties";
import { applySavedView, matchFilter, newView, normalizeViews, rangeOf, sortByRules, type SavedView } from "../src/features/tasks/views";

const TODAY = "2026-12-01";
const base = (p: Partial<Task> & Pick<Task, "_id" | "status">): Task => ({
  title: p._id,
  type: "task",
  workspaceId: "e",
  createdAt: 0,
  project: null,
  area: null,
  areas: [],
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
const ids = (v: SavedView, space: string | null = null) => applySavedView(tasks, v, space ? [space] : null, TODAY).map((t) => t._id);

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

describe("表头菜单的列设置（layout.ts）", () => {
  const hours = [
    base({ _id: "x", status: "pending", estimatedHours: 2, actualHours: 1 }),
    base({ _id: "y", status: "pending", estimatedHours: 1.5 }),
    base({ _id: "z", status: "pending" }),
  ];
  test("计算：计数 / 已填写 / 百分比 / 求和 / 平均 / 最小 / 最大", () => {
    expect(calculate(hours, "estimate", "count")).toBe(3);
    expect(calculate(hours, "estimate", "filled")).toBe(2);
    expect(calculate(hours, "estimate", "empty")).toBe(1);
    expect(calculate(hours, "estimate", "percentFilled")).toBe(67);
    expect(calculate(hours, "estimate", "sum")).toBe(3.5);
    expect(calculate(hours, "estimate", "avg")).toBe(1.75);
    expect(calculate(hours, "estimate", "min")).toBe(1.5);
    expect(calculate(hours, "actual", "max")).toBe(1);
    expect(calculate([], "actual", "sum")).toBeNull();
    expect(calcFns("title")).not.toContain("sum");
  });

  test("按预估工时排序：没填的排最后，正倒序都一样", () => {
    expect(sortByRules(hours, [{ key: "estimate", dir: "asc" }]).map((t) => t._id)).toEqual(["y", "x", "z"]);
    expect(sortByRules(hours, [{ key: "estimate", dir: "desc" }]).map((t) => t._id)).toEqual(["x", "y", "z"]);
    expect(sortFirst([{ key: "status", dir: "asc" }, { key: "title", dir: "asc" }], "title", "desc")).toEqual([
      { key: "title", dir: "desc" },
      { key: "status", dir: "asc" },
    ]);
  });

  test("normalizeLayouts：只留认得的；标题列不能隐藏；数字计算只在数字列", () => {
    expect(
      normalizeLayouts({
        all: { hidden: ["title", "notes", "notes", "bogus"], frozen: "status", calc: { estimate: "sum", title: "sum", status: "count" }, group: "status", sort: [{ key: "estimate", dir: "desc" }, { key: "x" }] },
        bad: "x",
        "saved:v1": { frozen: "nope" },
      }),
    ).toEqual({
      all: { hidden: ["notes"], frozen: "status", calc: { estimate: "sum", status: "count" }, group: "status", sort: [{ key: "estimate", dir: "desc" }] },
      "saved:v1": {},
    });
    expect(normalizeLayouts(null)).toEqual({});
    expect(normalizeLayouts([])).toEqual({});
  });
});

describe("领域多选的筛选", () => {
  test("是 / 不是 = 包含 / 不包含；为空 = 一个领域都没有", () => {
    const rows = [
      base({ _id: "m", status: "pending", areas: [{ _id: "work", title: "事业" }, { _id: "health", title: "健康" }] }),
      base({ _id: "n", status: "pending", areas: [{ _id: "work", title: "事业" }] }),
      base({ _id: "o", status: "pending" }),
    ];
    const v = newView("x");
    const run = (rule: Parameters<typeof matchFilter>[1]["rules"][number]) => {
      v.filter = { op: "and", rules: [rule] };
      return applySavedView(rows, v, null, TODAY).map((t) => t._id).sort();
    };
    expect(run({ field: "area", op: "is", value: "health" })).toEqual(["m"]);
    expect(run({ field: "area", op: "isNot", value: "health" })).toEqual(["n", "o"]);
    expect(run({ field: "area", op: "isEmpty" })).toEqual(["o"]);
    expect(run({ field: "area", op: "isNotEmpty" })).toEqual(["m", "n"]);
  });
});

describe("自定义属性（筛选 / 排序 / 分组 / 计算 / 列顺序）", () => {
  const channel: PropertyDef = {
    _id: "ch",
    workspaceId: "e",
    name: "渠道",
    type: "select",
    options: [
      { id: "dy", name: "抖音" },
      { id: "xhs", name: "小红书" },
    ],
  };
  const stage: PropertyDef = {
    _id: "st",
    workspaceId: "e",
    name: "阶段",
    type: "status",
    options: [
      { id: "done", name: "完成", group: "done" },
      { id: "todo", name: "未开始", group: "todo" },
      { id: "doing", name: "进行中", group: "doing" },
    ],
  };
  const money: PropertyDef = { _id: "m", workspaceId: "e", name: "金额", type: "number", options: [] };
  const tags: PropertyDef = { _id: "tg", workspaceId: "e", name: "标签", type: "multi_select", options: channel.options };
  const defs = new Map([channel, stage, money, tags].map((d) => [d._id, d]));
  const rows = [
    base({ _id: "a", status: "pending", props: { ch: "xhs", st: "done", m: 30, tg: ["dy", "xhs"] } }),
    base({ _id: "b", status: "pending", props: { ch: "dy", st: "todo", m: -5 } }),
    // 选项被删了的值当作没填
    base({ _id: "c", status: "pending", props: { ch: "gone", st: "doing", m: "12" } }),
  ];
  const view = (patch: Partial<SavedView>): SavedView => ({ ...newView("x"), ...patch });
  const run = (v: SavedView) => applySavedView(rows, v, null, TODAY, defs).map((t) => t._id);

  test("筛选：单选是 / 为空，多选包含，数字大于", () => {
    expect(run(view({ filter: { op: "and", rules: [{ field: "p:ch", op: "is", value: "dy" }] } }))).toEqual(["b"]);
    expect(run(view({ filter: { op: "and", rules: [{ field: "p:ch", op: "isEmpty" }] } }))).toEqual(["c"]);
    expect(run(view({ filter: { op: "and", rules: [{ field: "p:tg", op: "is", value: "xhs" }] } }))).toEqual(["a"]);
    expect(run(view({ filter: { op: "and", rules: [{ field: "p:m", op: "gt", value: "0" }] } }))).toEqual(["a"]);
    // 属性被删了（defs 里没有）：条件不生效
    expect(run(view({ filter: { op: "and", rules: [{ field: "p:nope", op: "is", value: "x" }] } }))).toHaveLength(3);
  });

  test("排序：状态按组（未开始 → 进行中 → 完成），数字按大小，没填的总在最后", () => {
    expect(run(view({ sort: [{ key: "p:st", dir: "asc" }] }))).toEqual(["b", "c", "a"]);
    expect(run(view({ sort: [{ key: "p:m", dir: "desc" }] }))).toEqual(["a", "b", "c"]);
    expect(run(view({ sort: [{ key: "p:ch", dir: "asc" }] }))).toEqual(["b", "a", "c"]);
  });

  test("分组：按选项顺序，没填的放最后", () => {
    expect(groupTasks(rows, "p:st", undefined, defs).map((g) => g.key)).toEqual(["todo", "doing", "done"]);
    expect(groupTasks(rows, "p:ch", undefined, defs).map((g) => g.key)).toEqual(["dy", "xhs", ""]);
  });

  test("计算：数字属性求和，只算读得懂的值", () => {
    expect(calculate(rows, "p:m", "sum", defs)).toBe(25);
    expect(calculate(rows, "p:ch", "filled", defs)).toBe(2);
    expect(calcFns("p:ch", defs)).not.toContain("sum");
    expect(calcFns("p:m", defs)).toContain("sum");
  });

  test("单选 ↔ 多选改类型时值还读得懂", () => {
    expect(readProp(rows[0], { ...channel, type: "multi_select" })).toEqual(["xhs"]);
    expect(readProp(rows[0], { ...tags, type: "select" })).toBe("dy");
  });

  test("设置里的自定义列、列顺序留着；插入列放在指定位置", () => {
    const l = normalizeLayouts({ v: { order: ["status", "p:ch", 3, "bogus"], hidden: ["p:ch"], group: "p:st", sort: [{ key: "p:m", dir: "desc" }] } });
    expect(l.v).toEqual({ order: ["status", "p:ch"], hidden: ["p:ch"], group: "p:st", sort: [{ key: "p:m", dir: "desc" }] });
    const all = ["title", "status", "due", "p:ch"] as const;
    expect(orderColumns([...all], ["due", "p:gone"])).toEqual(["due", "title", "status", "p:ch"]);
    expect(insertColumn([...all, "p:new"], undefined, "status", "p:new", "left")).toEqual(["title", "p:new", "status", "due", "p:ch"]);
    expect(normalizeViews([{ id: "x", name: "x", filter: { op: "and", rules: [{ field: "p:ch", op: "is", value: "dy" }] }, sort: [{ key: "p:m", dir: "asc" }], group: "p:ch" }])[0]).toMatchObject({
      filter: { rules: [{ field: "p:ch", op: "is", value: "dy" }] },
      sort: [{ key: "p:m", dir: "asc" }],
      group: "p:ch",
    });
  });
});

test("normalizeLayouts：子任务显示方式、删掉的预设视图", () => {
  expect(
    normalizeLayouts({
      all: { subItems: "nested" },
      done: { subItems: "bogus" },
      "*": { removedPresets: ["ai", "ai", 3, "deps"] },
    }),
  ).toEqual({ all: { subItems: "nested" }, done: {}, "*": { removedPresets: ["ai", "deps"] } });
});

describe("筛选 / 排序 / 分组补全（2026-12-08）", () => {
  // 2026-12-01 是星期二
  const f = (rules: SavedView["filter"]["rules"], list: Task[] = tasks) =>
    list.filter((t) => matchFilter(t, { op: "and", rules }, TODAY)).map((t) => t._id);

  test("相对日期：昨天 / 明天、本周、上周、最近 7 天、本月", () => {
    const list = [
      base({ _id: "mon", status: "pending", dueDate: "2026-11-30" }),
      base({ _id: "sun", status: "pending", dueDate: "2026-12-06" }),
      base({ _id: "next", status: "pending", dueDate: "2026-12-07" }),
      base({ _id: "last", status: "pending", dueDate: "2026-11-23" }),
      base({ _id: "none", status: "pending" }),
    ];
    expect(f([{ field: "dueDate", op: "on", value: "yesterday" }], list)).toEqual(["mon"]);
    expect(f([{ field: "dueDate", op: "within", value: "thisWeek" }], list)).toEqual(["mon", "sun"]);
    expect(f([{ field: "dueDate", op: "within", value: "nextWeek" }], list)).toEqual(["next"]);
    expect(f([{ field: "dueDate", op: "within", value: "lastWeek" }], list)).toEqual(["last"]);
    expect(f([{ field: "dueDate", op: "within", value: "past7" }], list)).toEqual(["mon"]);
    expect(f([{ field: "dueDate", op: "within", value: "thisMonth" }], list)).toEqual(["sun", "next"]);
    expect(f([{ field: "dueDate", op: "within", value: "lastMonth" }], list)).toEqual(["mon", "last"]);
    expect(rangeOf("next30", TODAY)).toEqual(["2026-12-01", "2026-12-30"]);
  });

  test("没有状态、完成日期、工时、层级、已写入日历", () => {
    const list = [
      base({ _id: "x", status: undefined, estimatedHours: 3, depth: 2 }),
      base({ _id: "y", status: "done", completedAt: new Date(2026, 11, 1, 10).getTime(), logged: true, depth: 1 }),
      base({ _id: "z", status: "done", completedAt: new Date(2026, 10, 20, 10).getTime(), actualHours: 1, depth: 3 }),
    ];
    expect(f([{ field: "status", op: "isEmpty" }], list)).toEqual(["x"]);
    expect(f([{ field: "completed", op: "on", value: "today" }], list)).toEqual(["y"]);
    expect(f([{ field: "completed", op: "before", value: "today" }], list)).toEqual(["z"]);
    expect(f([{ field: "estimate", op: "gt", value: "2" }], list)).toEqual(["x"]);
    expect(f([{ field: "actual", op: "isNotEmpty" }], list)).toEqual(["z"]);
    expect(f([{ field: "level", op: "lt", value: "3" }], list)).toEqual(["x", "y"]);
    expect(f([{ field: "logged", op: "is", value: "false" }], list)).toEqual(["x", "z"]);
  });

  test("按完成日期、层级、项目排序，没填的在最后", () => {
    const list = [
      base({ _id: "p", status: "done", completedAt: 5, depth: 2, project: { _id: "1", title: "b" } }),
      base({ _id: "q", status: "pending", depth: 1 }),
      base({ _id: "r", status: "done", completedAt: 2, depth: 3, project: { _id: "2", title: "a" } }),
    ];
    expect(sortByRules(list, [{ key: "completed", dir: "desc" }]).map((t) => t._id)).toEqual(["p", "r", "q"]);
    expect(sortByRules(list, [{ key: "level", dir: "asc" }]).map((t) => t._id)).toEqual(["q", "p", "r"]);
    expect(sortByRules(list, [{ key: "project", dir: "asc" }]).map((t) => t._id)).toEqual(["r", "p", "q"]);
  });

  test("按截止日分组：已过 / 今天 / 明天 / 本周 / 下周 / 以后 / 没有", () => {
    expect(dueBucket("2026-11-30", TODAY)).toBe("past");
    expect(dueBucket("2026-12-01", TODAY)).toBe("today");
    expect(dueBucket("2026-12-02", TODAY)).toBe("tomorrow");
    expect(dueBucket("2026-12-06", TODAY)).toBe("thisWeek");
    expect(dueBucket("2026-12-13", TODAY)).toBe("nextWeek");
    expect(dueBucket("2026-12-14", TODAY)).toBe("later");
    expect(dueBucket(undefined, TODAY)).toBe("");
    expect(groupTasks(tasks, "dueDate", undefined, undefined, TODAY).map((g) => g.key)).toEqual(["past", "thisWeek", ""]);
  });

  test("按领域分组：多个领域的任务出现在每个组里，没有领域的在最后", () => {
    const list = [
      base({ _id: "m", status: "pending", areas: [{ _id: "work", title: "工作" }, { _id: "life", title: "生活" }] }),
      base({ _id: "n", status: "pending" }),
      base({ _id: "o", status: "pending", areas: [{ _id: "life", title: "生活" }] }),
    ];
    expect(groupTasks(list, "area").map((g) => [g.key, g.tasks.map((t) => t._id)])).toEqual([
      ["work", ["m"]],
      ["life", ["m", "o"]],
      ["", ["n"]],
    ]);
  });

  test("命名视图存子分组；认不得的丢掉", () => {
    const v = normalizeViews([{ ...newView("看板"), kind: "board", subGroup: "priority" }, { ...newView("x"), subGroup: "bogus" }]);
    expect(v[0].subGroup).toBe("priority");
    expect(v[1].subGroup).toBeUndefined();
    expect(normalizeLayouts({ board: { subGroup: "none", group: "dueDate" } }).board).toEqual({ subGroup: "none", group: "dueDate" });
    const w = normalizeViews([{ ...newView("y"), filter: { op: "and", rules: [{ field: "dueDate", op: "within", value: "thisWeek" }, { field: "completed", op: "gt" }] } }]);
    expect(w[0].filter.rules).toEqual([{ field: "dueDate", op: "within", value: "thisWeek" }]);
  });
});
