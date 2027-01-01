import { dateString, type GroupBy, type SortKey, type Task } from "./model";
import { isPropKey, propIdOf, readProp, type PropDefs, type PropKey } from "./properties";
import { normalizeNumberFormat, type NumberFormat } from "./numberFormat";
import { isGroupBy, isSortKey, type FilterField, type SortRule } from "./views";

/**
 * 表格每个视图自己的显示设置（像 Notion 表头菜单里的那些）：隐藏哪些列、冻结到哪一列、每列底部的计算；
 * 预设视图不能改筛选，排序和分组的改动也存在这里（命名视图的排序 / 分组直接改在视图本身）。
 * 按人存在 viewPrefs（convex/savedViews.ts 的 layouts），键是预设视图 id 或 "saved:<命名视图 id>"。纯函数，不依赖 React。
 */

export const COLUMN_IDS = [
  "title",
  "assignee",
  "status",
  "repeat",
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
  "logged",
] as const;
export type BuiltinColumn = (typeof COLUMN_IDS)[number];
/** 列：内置的，或自定义属性 "p:<属性 id>" */
export type ColumnId = BuiltinColumn | PropKey;

export type CalcFn = "count" | "filled" | "empty" | "percentFilled" | "sum" | "avg" | "min" | "max";

export type ViewLayout = {
  /** 列的顺序（在左侧 / 右侧插入属性时记下）；没列出的列按默认顺序排在后面 */
  order?: ColumnId[];
  hidden?: ColumnId[];
  /** 默认不显示的列（DEFAULT_HIDDEN，例如「已写入日历」）在这个视图里显示了 */
  shown?: ColumnId[];
  /** 从第一列冻结到这一列（横向滚动时固定在左边） */
  frozen?: ColumnId;
  calc?: Partial<Record<ColumnId, CalcFn>>;
  /** 只用于预设视图：覆盖预设的排序 / 分组 */
  sort?: SortRule[];
  group?: GroupBy;
  /** 只用于预设视图：看板的子分组（覆盖预设的；"none" = 不分段） */
  subGroup?: GroupBy;
  /** 子任务怎么显示（像 Notion 的 Sub-items）：不设 = 平铺；nested = 折叠在上一层下面；parents = 只看上层（藏起子任务） */
  subItems?: SubItems;
  /** 只用在 "*" 键：删掉（不显示）的预设视图 id */
  removedPresets?: string[];
  /** 只用在 "*" 键：内置数字列（预估、实际）的显示格式，所有视图共用（自定义属性的格式存在属性上） */
  numberFormats?: Partial<Record<BuiltinColumn, NumberFormat>>;
};
export type SubItems = "nested" | "parents";
export const SUB_ITEMS: readonly SubItems[] = ["nested", "parents"];
export type Layouts = Record<string, ViewLayout>;

/** 每列对应的排序键 / 筛选字段 / 分组（没有的列表头菜单里就不出现那一项） */
export const COLUMN_SORT: Partial<Record<BuiltinColumn, SortKey>> = {
  title: "title",
  status: "status",
  estimate: "estimate",
  actual: "actual",
  start: "startDate",
  done: "recent",
  due: "dueDate",
  priority: "priority",
  project: "project",
  area: "area",
  depth: "level",
};
export const COLUMN_FILTER: Partial<Record<BuiltinColumn, FilterField>> = {
  title: "title",
  assignee: "assignee",
  status: "status",
  area: "area",
  deps: "openDeps",
  start: "startDate",
  due: "dueDate",
  priority: "priority",
  project: "project",
  done: "completed",
  estimate: "estimate",
  actual: "actual",
  depth: "level",
  logged: "logged",
};
export const COLUMN_GROUP: Partial<Record<BuiltinColumn, GroupBy>> = {
  assignee: "assignee",
  status: "status",
  priority: "priority",
  project: "project",
  area: "area",
  due: "dueDate",
};

export const NUMBER_COLUMNS: ReadonlySet<ColumnId> = new Set(["estimate", "actual", "depth"]);
/** 能改显示格式的内置数字列（层级是树算出来的，不改） */
export const FORMAT_COLUMNS: readonly BuiltinColumn[] = ["estimate", "actual"];
const BASIC_CALC: CalcFn[] = ["count", "filled", "empty", "percentFilled"];
const NUMBER_CALC: CalcFn[] = [...BASIC_CALC, "sum", "avg", "min", "max"];
/** 这一列能用的计算；不传 defs 时自定义属性按数字列算（读设置时还不知道类型，用的时候再按类型算） */
export function calcFns(col: ColumnId, defs?: PropDefs): CalcFn[] {
  if (isPropKey(col)) return !defs || defs.get(propIdOf(col))?.type === "number" ? NUMBER_CALC : BASIC_CALC;
  return NUMBER_COLUMNS.has(col) ? NUMBER_CALC : BASIC_CALC;
}

/** 一列的值：数字列是数字，其他列是字符串；没有值是 undefined */
function cellValue(t: Task, col: ColumnId, defs?: PropDefs): string | number | undefined {
  if (isPropKey(col)) {
    const def = defs?.get(propIdOf(col));
    const v = def ? readProp(t, def) : undefined;
    if (v === undefined) return undefined;
    return typeof v === "number" ? v : Array.isArray(v) ? String(v.length) : String(v);
  }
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
    case "logged":
      return t.logged ? "1" : undefined;
    case "repeat":
      return t.repeat || undefined;
  }
}

/**
 * 默认不显示的列：「已写入日历」（Logged）只在「待写日历」里有用，其他视图要在「已隐藏的列」里加回来才显示
 * （加在 2026-12-03，不在已经存过的视图里突然多出一列）。
 */
export const DEFAULT_HIDDEN: readonly ColumnId[] = ["logged"];

/** 还没存过设置的视图的默认设置：「待写日历」对齐 Notion 的「📅 待写日历」（标题、负责人、领域、实际工时、完成、已写入日历） */
export function defaultLayout(viewKey: string): ViewLayout {
  if (viewKey !== "unlogged") return {};
  const order: ColumnId[] = ["title", "assignee", "area", "actual", "done", "logged"];
  return { order, shown: ["logged"], hidden: COLUMN_IDS.filter((c) => !order.includes(c)) };
}

/** 这个视图实际隐藏的列：自己隐藏的 + 默认隐藏而这个视图没打开的 */
export function hiddenColumns(layout: ViewLayout): ColumnId[] {
  const shown = new Set(layout.shown ?? []);
  return [...new Set([...(layout.hidden ?? []), ...DEFAULT_HIDDEN.filter((c) => !shown.has(c))])];
}

/** 算一列；结果是数字（百分比返回 0–100），没有可算的值时返回 null */
export function calculate(tasks: readonly Task[], col: ColumnId, fn: CalcFn, defs?: PropDefs): number | null {
  const values = tasks.map((t) => cellValue(t, col, defs));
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
export const isColumn = (c: unknown): c is ColumnId => (COLUMN_IDS as readonly unknown[]).includes(c) || isPropKey(c);

/** 从数据库读出来的设置不可信：只留认得的部分；标题列不能隐藏 */
export function normalizeLayouts(raw: unknown): Layouts {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const out: Layouts = {};
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    if (!value || typeof value !== "object") continue;
    const o = value as Record<string, unknown>;
    const l: ViewLayout = {};
    if (Array.isArray(o.order)) {
      const order = o.order.filter(isColumn);
      if (order.length) l.order = [...new Set(order)];
    }
    if (Array.isArray(o.hidden)) {
      const hidden = o.hidden.filter((c): c is ColumnId => isColumn(c) && c !== "title");
      if (hidden.length) l.hidden = [...new Set(hidden)];
    }
    if (Array.isArray(o.shown)) {
      const shown = o.shown.filter((c): c is ColumnId => DEFAULT_HIDDEN.includes(c as ColumnId));
      if (shown.length) l.shown = [...new Set(shown)];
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
        .filter((s): s is SortRule => !!s && isSortKey((s as SortRule).key))
        .map((s) => ({ key: s.key, dir: s.dir === "desc" ? "desc" : "asc" }));
    }
    if (isGroupBy(o.group)) l.group = o.group;
    if (isGroupBy(o.subGroup)) l.subGroup = o.subGroup;
    if (SUB_ITEMS.includes(o.subItems as SubItems)) l.subItems = o.subItems as SubItems;
    if (Array.isArray(o.removedPresets)) {
      const ids = o.removedPresets.filter((x): x is string => typeof x === "string" && x.length <= 40);
      if (ids.length) l.removedPresets = [...new Set(ids)];
    }
    if (o.numberFormats && typeof o.numberFormats === "object") {
      const fmts: Partial<Record<BuiltinColumn, NumberFormat>> = {};
      for (const [c, f] of Object.entries(o.numberFormats as Record<string, unknown>)) {
        const fmt = FORMAT_COLUMNS.includes(c as BuiltinColumn) ? normalizeNumberFormat(f) : undefined;
        if (fmt) fmts[c as BuiltinColumn] = fmt;
      }
      if (Object.keys(fmts).length) l.numberFormats = fmts;
    }
    out[key] = l;
  }
  return out;
}

/** 排序规则里把这一列放到第一位（像 Notion 表头菜单里的「升序 / 降序」） */
export function sortFirst(sort: readonly SortRule[], key: SortKey, dir: "asc" | "desc"): SortRule[] {
  return [{ key, dir }, ...sort.filter((s) => s.key !== key)];
}

/** 视图里列的顺序：记下的顺序在前，没记下的（新加的属性等）按默认顺序接在后面；不存在的列去掉 */
export function orderColumns(all: readonly ColumnId[], order: readonly ColumnId[] | undefined): ColumnId[] {
  if (!order?.length) return [...all];
  const known = new Set(all);
  const first = order.filter((c) => known.has(c));
  const seen = new Set(first);
  return [...first, ...all.filter((c) => !seen.has(c))];
}

/** 在 anchor 的左边 / 右边插入一列（返回新的完整顺序） */
export function insertColumn(all: readonly ColumnId[], order: readonly ColumnId[] | undefined, anchor: ColumnId, col: ColumnId, side: "left" | "right"): ColumnId[] {
  const cur = orderColumns(all, order).filter((c) => c !== col);
  const i = cur.indexOf(anchor);
  if (i < 0) return [...cur, col];
  cur.splice(side === "left" ? i : i + 1, 0, col);
  return cur;
}
