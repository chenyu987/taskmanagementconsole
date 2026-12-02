import { dateString, type GroupBy, type SortKey, type Task } from "./model";
import type { FilterField, SortRule } from "./views";

/**
 * 表格每个视图自己的显示设置（像 Notion 表头菜单里的那些）：隐藏哪些列、冻结到哪一列、每列底部的计算；
 * 预设视图不能改筛选，排序和分组的改动也存在这里（命名视图的排序 / 分组直接改在视图本身）。
 * 按人存在 viewPrefs（convex/savedViews.ts 的 layouts），键是预设视图 id 或 "saved:<命名视图 id>"。纯函数，不依赖 React。
 */

export const COLUMN_IDS = [
  "title",
  "assignee",
  "status",
  "area",
  "estimate",
  "actual",
  "deps",
  "start",
  "done",
  "due",
  "priority",
  "project",
  "parent",
  "children",
  "depth",
  "notes",
] as const;
export type ColumnId = (typeof COLUMN_IDS)[number];

export type CalcFn = "count" | "filled" | "empty" | "percentFilled" | "sum" | "avg" | "min" | "max";

export type ViewLayout = {
  hidden?: ColumnId[];
  /** 从第一列冻结到这一列（横向滚动时固定在左边） */
  frozen?: ColumnId;
  calc?: Partial<Record<ColumnId, CalcFn>>;
  /** 只用于预设视图：覆盖预设的排序 / 分组 */
  sort?: SortRule[];
  group?: GroupBy;
};
export type Layouts = Record<string, ViewLayout>;

/** 每列对应的排序键 / 筛选字段 / 分组（没有的列表头菜单里就不出现那一项） */
export const COLUMN_SORT: Partial<Record<ColumnId, SortKey>> = {
  title: "title",
  status: "status",
  estimate: "estimate",
  actual: "actual",
  start: "startDate",
  done: "recent",
  due: "dueDate",
  priority: "priority",
};
export const COLUMN_FILTER: Partial<Record<ColumnId, FilterField>> = {
  title: "title",
  assignee: "assignee",
  status: "status",
  area: "area",
  deps: "openDeps",
  start: "startDate",
  due: "dueDate",
  priority: "priority",
  project: "project",
};
export const COLUMN_GROUP: Partial<Record<ColumnId, GroupBy>> = {
  assignee: "assignee",
  status: "status",
  priority: "priority",
  project: "project",
};

export const NUMBER_COLUMNS: ReadonlySet<ColumnId> = new Set(["estimate", "actual", "depth"]);
const BASIC_CALC: CalcFn[] = ["count", "filled", "empty", "percentFilled"];
export function calcFns(col: ColumnId): CalcFn[] {
  return NUMBER_COLUMNS.has(col) ? [...BASIC_CALC, "sum", "avg", "min", "max"] : BASIC_CALC;
}

/** 一列的值：数字列是数字，其他列是字符串；没有值是 undefined */
function cellValue(t: Task, col: ColumnId): string | number | undefined {
  switch (col) {
    case "title":
      return t.title || undefined;
    case "assignee":
      return t.assigneeId;
    case "status":
      return t.status;
    case "area":
      return t.areas.length > 0 ? String(t.areas.length) : undefined;
    case "estimate":
      return t.estimatedHours;
    case "actual":
      return t.actualHours;
    case "deps":
      return t.dependsOn.length > 0 ? String(t.dependsOn.length) : undefined;
    case "start":
      return t.startDate;
    case "done":
      return t.completedAt ? dateString(t.completedAt) : undefined;
    case "due":
      return t.dueDate;
    case "priority":
      return t.priority;
    case "project":
      return t.project?._id;
    case "parent":
      return t.parent?._id;
    case "children":
      return t.children.length > 0 ? String(t.children.length) : undefined;
    case "depth":
      return t.depth;
    case "notes":
      return t.notes || undefined;
  }
}

/** 算一列；结果是数字（百分比返回 0–100），没有可算的值时返回 null */
export function calculate(tasks: readonly Task[], col: ColumnId, fn: CalcFn): number | null {
  const values = tasks.map((t) => cellValue(t, col));
  const filled = values.filter((v) => v !== undefined && v !== "");
  switch (fn) {
    case "count":
      return tasks.length;
    case "filled":
      return filled.length;
    case "empty":
      return tasks.length - filled.length;
    case "percentFilled":
      return tasks.length ? Math.round((filled.length / tasks.length) * 100) : null;
  }
  const nums = filled.filter((v): v is number => typeof v === "number");
  if (nums.length === 0) return null;
  const sum = nums.reduce((a, b) => a + b, 0);
  const round = (n: number) => Math.round(n * 100) / 100;
  switch (fn) {
    case "sum":
      return round(sum);
    case "avg":
      return round(sum / nums.length);
    case "min":
      return Math.min(...nums);
    case "max":
      return Math.max(...nums);
  }
}

const CALC_FNS: CalcFn[] = ["count", "filled", "empty", "percentFilled", "sum", "avg", "min", "max"];
const GROUPS: GroupBy[] = ["assignee", "status", "workspace", "priority", "project", "none"];
const SORT_KEYS: SortKey[] = ["status", "priority", "dueDate", "startDate", "title", "recent", "manual", "estimate", "actual"];
const isColumn = (c: unknown): c is ColumnId => (COLUMN_IDS as readonly unknown[]).includes(c);

/** 从数据库读出来的设置不可信：只留认得的部分；标题列不能隐藏 */
export function normalizeLayouts(raw: unknown): Layouts {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const out: Layouts = {};
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    if (!value || typeof value !== "object") continue;
    const o = value as Record<string, unknown>;
    const l: ViewLayout = {};
    if (Array.isArray(o.hidden)) {
      const hidden = o.hidden.filter((c): c is ColumnId => isColumn(c) && c !== "title");
      if (hidden.length) l.hidden = [...new Set(hidden)];
    }
    if (isColumn(o.frozen)) l.frozen = o.frozen;
    if (o.calc && typeof o.calc === "object") {
      const calc: Partial<Record<ColumnId, CalcFn>> = {};
      for (const [c, fn] of Object.entries(o.calc as Record<string, unknown>)) {
        if (isColumn(c) && CALC_FNS.includes(fn as CalcFn) && calcFns(c).includes(fn as CalcFn)) calc[c] = fn as CalcFn;
      }
      if (Object.keys(calc).length) l.calc = calc;
    }
    if (Array.isArray(o.sort)) {
      l.sort = o.sort
        .filter((s): s is SortRule => !!s && SORT_KEYS.includes((s as SortRule).key))
        .map((s) => ({ key: s.key, dir: s.dir === "desc" ? "desc" : "asc" }));
    }
    if (GROUPS.includes(o.group as GroupBy)) l.group = o.group as GroupBy;
    out[key] = l;
  }
  return out;
}

/** 排序规则里把这一列放到第一位（像 Notion 表头菜单里的「升序 / 降序」） */
export function sortFirst(sort: readonly SortRule[], key: SortKey, dir: "asc" | "desc"): SortRule[] {
  return [{ key, dir }, ...sort.filter((s) => s.key !== key)];
}
