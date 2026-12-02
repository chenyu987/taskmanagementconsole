import { compareTasks, sortTasks, type GroupBy, type SortKey, type Task, type ViewKind } from "./model";

/**
 * 自己存的命名视图（像 Notion 的视图）：筛选（AND / OR，可以嵌套一层条件组）+ 多列排序 + 分组。
 * 按用户存在 viewPrefs（convex/viewPrefs.ts），每个人只看得到自己的视图。纯函数，不依赖 React。
 */

/** 能筛选的字段 */
export type FilterField =
  | "status"
  | "assignee"
  | "workspace"
  | "area"
  | "priority"
  | "project"
  | "title"
  | "dueDate"
  | "startDate"
  | "openDeps";

/**
 * 条件：
 * - 单选字段（状态、负责人、空间、领域、优先级、项目）：is / isNot / isEmpty / isNotEmpty，value 是 id（或状态值）
 * - 标题：contains / notContains
 * - 日期：before / after / on / isEmpty / isNotEmpty，value 是 YYYY-MM-DD 或 "today"
 * - 未完成依赖数：is（等于）/ gt（大于），value 是数字字符串（0 = 可以开工）
 */
export type FilterOp = "is" | "isNot" | "isEmpty" | "isNotEmpty" | "contains" | "notContains" | "before" | "after" | "on" | "gt";

export type FilterRule = { field: FilterField; op: FilterOp; value?: string };
export type FilterGroup = { op: "and" | "or"; rules: (FilterRule | FilterGroup)[] };
export type SortRule = { key: SortKey; dir: "asc" | "desc" };

export type SavedView = {
  id: string;
  name: string;
  kind: ViewKind;
  filter: FilterGroup;
  sort: SortRule[];
  group: GroupBy;
};

export const FIELD_OPS: Record<FilterField, FilterOp[]> = {
  status: ["is", "isNot"],
  assignee: ["is", "isNot", "isEmpty", "isNotEmpty"],
  workspace: ["is", "isNot"],
  area: ["is", "isNot", "isEmpty", "isNotEmpty"],
  priority: ["is", "isNot", "isEmpty", "isNotEmpty"],
  project: ["is", "isNot", "isEmpty", "isNotEmpty"],
  title: ["contains", "notContains"],
  dueDate: ["before", "after", "on", "isEmpty", "isNotEmpty"],
  startDate: ["before", "after", "on", "isEmpty", "isNotEmpty"],
  openDeps: ["is", "gt"],
};

export const NO_VALUE: FilterOp[] = ["isEmpty", "isNotEmpty"];

export const isGroup = (r: FilterRule | FilterGroup): r is FilterGroup => "rules" in r;

/** 单选字段的取值（空 = 没有值） */
function fieldValue(t: Task, field: FilterField): string {
  switch (field) {
    case "status":
      return t.status;
    case "assignee":
      return t.assigneeId ?? "";
    case "workspace":
      return t.workspaceId;
    case "area":
      // 多选：筛选时单独按「包含」判断（见 matchRule），这里只用来判断空不空
      return t.areas.map((a) => a._id).join(",");
    case "priority":
      return t.priority ?? "";
    case "project":
      return t.project?._id ?? "";
    case "title":
      return t.title;
    case "dueDate":
      return t.dueDate ?? "";
    case "startDate":
      return t.startDate ?? "";
    case "openDeps":
      return String(t.openDeps);
  }
}

/** 一个条件；值还没填的条件不生效（当作满足），编辑时不会一下把所有行都筛掉 */
function matchRule(t: Task, r: FilterRule, today: string): boolean {
  const v = fieldValue(t, r.field);
  if (r.field === "area" && r.value && (r.op === "is" || r.op === "isNot")) {
    const has = t.areas.some((a) => a._id === r.value);
    return r.op === "is" ? has : !has;
  }
  if (r.op === "isEmpty") return v === "";
  if (r.op === "isNotEmpty") return v !== "";
  if (r.value === undefined || r.value === "") return true;
  const want = r.value === "today" ? today : r.value;
  switch (r.op) {
    case "is":
      return r.field === "openDeps" ? Number(v) === Number(want) : v === want;
    case "isNot":
      return v !== want;
    case "contains":
      return v.toLowerCase().includes(want.toLowerCase());
    case "notContains":
      return !v.toLowerCase().includes(want.toLowerCase());
    case "before":
      return v !== "" && v < want;
    case "after":
      return v !== "" && v > want;
    case "on":
      return v === want;
    case "gt":
      return Number(v) > Number(want);
  }
}

export function matchFilter(t: Task, g: FilterGroup, today: string): boolean {
  if (g.rules.length === 0) return true;
  const test = (r: FilterRule | FilterGroup) => (isGroup(r) ? matchFilter(t, r, today) : matchRule(t, r, today));
  return g.op === "and" ? g.rules.every(test) : g.rules.some(test);
}

/** 筛选 + 排序（分组由表格 / 看板按 view.group 做）；space 是上方按空间筛选 */
export function applySavedView(tasks: readonly Task[], view: SavedView, space: string | null, today: string): Task[] {
  const rows = tasks.filter((t) => (space ? t.workspaceId === space : true) && matchFilter(t, view.filter, today));
  if (view.sort.length === 0) return sortTasks(rows, ["status", "manual"]);
  return sortByRules(rows, view.sort);
}

/** 这一列没填（排序时不管正序倒序都放最后，像 Notion） */
function emptyFor(t: Task, key: SortKey): boolean {
  switch (key) {
    case "priority":
      return !t.priority;
    case "dueDate":
    case "startDate":
      return !t[key];
    case "estimate":
      return t.estimatedHours === undefined;
    case "actual":
      return t.actualHours === undefined;
    default:
      return false;
  }
}

/** 多列排序（每列正序 / 倒序；没填的总在最后） */
export function sortByRules(rows: readonly Task[], sort: readonly SortRule[]): Task[] {
  return [...rows].sort((a, b) => {
    for (const s of sort) {
      const ea = emptyFor(a, s.key);
      const eb = emptyFor(b, s.key);
      if (ea !== eb) return ea ? 1 : -1;
      const c = compareTasks(a, b, s.key);
      if (c !== 0) return s.dir === "asc" ? c : -c;
    }
    return a.createdAt - b.createdAt;
  });
}

let counter = 0;
/** 新视图：所有任务，按状态排，按负责人分组（和「全部任务」一样的起点） */
export function newView(name: string): SavedView {
  counter += 1;
  return {
    id: `v${Date.now().toString(36)}${counter}`,
    name,
    kind: "table",
    filter: { op: "and", rules: [] },
    sort: [
      { key: "status", dir: "asc" },
      { key: "manual", dir: "asc" },
    ],
    group: "assignee",
  };
}

const GROUPS: GroupBy[] = ["assignee", "status", "workspace", "priority", "project", "none"];
const SORT_KEYS: SortKey[] = ["status", "priority", "dueDate", "startDate", "title", "recent", "manual", "estimate", "actual"];
const FIELDS = Object.keys(FIELD_OPS) as FilterField[];

/** 从数据库读出来的设置不可信（旧版本、手改过）：只留认得的部分 */
export function normalizeViews(raw: unknown): SavedView[] {
  if (!Array.isArray(raw)) return [];
  const group = (g: unknown, depth: number): FilterGroup => {
    const o = (g ?? {}) as { op?: unknown; rules?: unknown };
    const rules = Array.isArray(o.rules) ? o.rules : [];
    return {
      op: o.op === "or" ? "or" : "and",
      rules: rules.flatMap((r): (FilterRule | FilterGroup)[] => {
        if (r && typeof r === "object" && "rules" in r) return depth < 1 ? [group(r, depth + 1)] : [];
        const x = r as Partial<FilterRule>;
        if (!x || !FIELDS.includes(x.field as FilterField)) return [];
        const field = x.field as FilterField;
        if (!FIELD_OPS[field].includes(x.op as FilterOp)) return [];
        return [{ field, op: x.op as FilterOp, ...(typeof x.value === "string" ? { value: x.value } : {}) }];
      }),
    };
  };
  return raw.flatMap((v): SavedView[] => {
    const o = (v ?? {}) as Partial<SavedView>;
    if (typeof o.id !== "string" || typeof o.name !== "string") return [];
    return [
      {
        id: o.id,
        name: o.name.slice(0, 60),
        kind: o.kind === "board" ? "board" : "table",
        filter: group(o.filter, 0),
        sort: (Array.isArray(o.sort) ? o.sort : [])
          .filter((s): s is SortRule => !!s && SORT_KEYS.includes((s as SortRule).key))
          .map((s) => ({ key: s.key, dir: s.dir === "desc" ? "desc" : "asc" })),
        group: GROUPS.includes(o.group as GroupBy) ? (o.group as GroupBy) : "none",
      },
    ];
  });
}

