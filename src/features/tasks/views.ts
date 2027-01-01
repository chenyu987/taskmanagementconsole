import { compareTasks, dateString, sortTasks, type GroupBy, type SortKey, type Task, type ViewKind } from "./model";
import { isCustomStatus } from "./statusOptions";
import { inSpaces } from "../../lib/currentSpace";
import { GROUPABLE, isPropKey, propIdOf, propText, readProp, type PropDefs, type PropertyDef, type PropKey } from "./properties";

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
  | "openDeps"
  /** 完成日期 */
  | "completed"
  | "estimate"
  | "actual"
  /** 层级（树上第几层，空间根 = 0） */
  | "level"
  /** 已写入日历 */
  | "logged"
  | PropKey;

/**
 * 条件：
 * - 单选字段（状态、负责人、空间、领域、优先级、项目）：is / isNot / isEmpty / isNotEmpty，value 是 id（或状态值）
 * - 标题：contains / notContains
 * - 日期：before / after / on / isEmpty / isNotEmpty，value 是 YYYY-MM-DD 或相对的 "today" / "yesterday" / "tomorrow"；
 *   within（在某段时间内），value 是 RELATIVE_RANGES 里的一个（本周、最近 7 天……，按浏览器的「今天」算）
 * - 数字（未完成依赖数、工时、层级）：is（等于）/ gt（大于）/ lt（小于），value 是数字字符串（未完成依赖 0 = 可以开工）
 * - 已写入日历：is，value 是 "true" / "false"
 */
export type FilterOp = "is" | "isNot" | "isEmpty" | "isNotEmpty" | "contains" | "notContains" | "before" | "after" | "on" | "within" | "gt" | "lt";

/** 相对的一天（before / after / on 的值） */
export const RELATIVE_DAYS = ["today", "yesterday", "tomorrow"] as const;
/** within 的值：一段相对的时间（星期一开始） */
export const RELATIVE_RANGES = ["thisWeek", "lastWeek", "nextWeek", "thisMonth", "lastMonth", "nextMonth", "past7", "next7", "past30", "next30"] as const;
export type RelativeRange = (typeof RELATIVE_RANGES)[number];

const addDays = (day: string, n: number) => {
  const d = new Date(Date.UTC(+day.slice(0, 4), +day.slice(5, 7) - 1, +day.slice(8, 10) + n));
  return d.toISOString().slice(0, 10);
};

/** 相对的一天换成 YYYY-MM-DD；本来就是日期的原样返回 */
export function resolveDay(value: string, today: string): string {
  if (value === "today") return today;
  if (value === "yesterday") return addDays(today, -1);
  if (value === "tomorrow") return addDays(today, 1);
  return value;
}

/** 一段相对时间的首尾（都包含），认不得的返回 null */
export function rangeOf(value: string, today: string): [string, string] | null {
  const wd = (new Date(Date.UTC(+today.slice(0, 4), +today.slice(5, 7) - 1, +today.slice(8, 10))).getUTCDay() + 6) % 7;
  const monday = addDays(today, -wd);
  const month = (offset: number): [string, string] => {
    const y = +today.slice(0, 4);
    const m = +today.slice(5, 7) - 1 + offset;
    const first = new Date(Date.UTC(y, m, 1)).toISOString().slice(0, 10);
    const last = new Date(Date.UTC(y, m + 1, 0)).toISOString().slice(0, 10);
    return [first, last];
  };
  switch (value as RelativeRange) {
    case "thisWeek":
      return [monday, addDays(monday, 6)];
    case "lastWeek":
      return [addDays(monday, -7), addDays(monday, -1)];
    case "nextWeek":
      return [addDays(monday, 7), addDays(monday, 13)];
    case "thisMonth":
      return month(0);
    case "lastMonth":
      return month(-1);
    case "nextMonth":
      return month(1);
    case "past7":
      return [addDays(today, -6), today];
    case "next7":
      return [today, addDays(today, 6)];
    case "past30":
      return [addDays(today, -29), today];
    case "next30":
      return [today, addDays(today, 29)];
    default:
      return null;
  }
}

const DATE_OPS: FilterOp[] = ["before", "after", "on", "within", "isEmpty", "isNotEmpty"];
const NUMBER_OPS: FilterOp[] = ["is", "gt", "lt", "isEmpty", "isNotEmpty"];
/** 是日期字段（值用日期选择器） */
export const isDateOp = (op: FilterOp) => op === "before" || op === "after" || op === "on" || op === "within";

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
  /** 看板的子分组（每一列里再按它分段）；不设 = 按状态，"none" = 不分段 */
  subGroup?: GroupBy;
};

export const FIELD_OPS: Record<Exclude<FilterField, PropKey>, FilterOp[]> = {
  status: ["is", "isNot", "isEmpty", "isNotEmpty"],
  assignee: ["is", "isNot", "isEmpty", "isNotEmpty"],
  workspace: ["is", "isNot"],
  area: ["is", "isNot", "isEmpty", "isNotEmpty"],
  priority: ["is", "isNot", "isEmpty", "isNotEmpty"],
  project: ["is", "isNot", "isEmpty", "isNotEmpty"],
  title: ["contains", "notContains"],
  dueDate: DATE_OPS,
  startDate: DATE_OPS,
  completed: DATE_OPS,
  openDeps: ["is", "gt"],
  estimate: NUMBER_OPS,
  actual: NUMBER_OPS,
  level: ["is", "gt", "lt"],
  logged: ["is"],
};

/** 字段的值是什么样的（编辑器按它选输入方式） */
export function fieldKind(field: FilterField, def?: PropertyDef): "date" | "number" | "bool" | "text" | "choice" {
  if (def) return def.type === "date" ? "date" : def.type === "number" ? "number" : def.type === "checkbox" ? "bool" : def.type === "text" || def.type === "url" ? "text" : "choice";
  switch (field) {
    case "dueDate":
    case "startDate":
    case "completed":
      return "date";
    case "openDeps":
    case "estimate":
    case "actual":
    case "level":
      return "number";
    case "logged":
      return "bool";
    case "title":
      return "text";
    default:
      return "choice";
  }
}

/** 自定义属性按类型能用的条件 */
export function propOps(def: PropertyDef): FilterOp[] {
  switch (def.type) {
    case "text":
    case "url":
      return ["contains", "notContains", "isEmpty", "isNotEmpty"];
    case "number":
      return ["is", "gt", "lt", "isEmpty", "isNotEmpty"];
    case "date":
      return DATE_OPS;
    case "checkbox":
      return ["is"];
    default:
      return ["is", "isNot", "isEmpty", "isNotEmpty"];
  }
}

/** 一个字段能用的条件；自定义属性已删除（defs 里没有）时返回空 */
export function opsFor(field: FilterField, defs?: PropDefs): FilterOp[] {
  if (isPropKey(field)) {
    const def = defs?.get(propIdOf(field));
    return def ? propOps(def) : [];
  }
  return FIELD_OPS[field];
}

/** 能分组的自定义属性 */
export const canGroupBy = (def: PropertyDef) => GROUPABLE.has(def.type);

export const NO_VALUE: FilterOp[] = ["isEmpty", "isNotEmpty"];

export const isGroup = (r: FilterRule | FilterGroup): r is FilterGroup => "rules" in r;

/** 单选字段的取值（空 = 没有值） */
function fieldValue(t: Task, field: Exclude<FilterField, PropKey>): string {
  switch (field) {
    case "status":
      return t.status ?? "";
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
    case "completed":
      return t.completedAt !== undefined ? dateString(t.completedAt) : "";
    case "estimate":
      return t.estimatedHours !== undefined ? String(t.estimatedHours) : "";
    case "actual":
      return t.actualHours !== undefined ? String(t.actualHours) : "";
    case "level":
      return String(t.depth);
    case "logged":
      return t.logged ? "true" : "false";
  }
}

/** 日期条件（before / after / on / within），v 是 YYYY-MM-DD 或空 */
function matchDate(v: string, op: FilterOp, value: string, today: string): boolean {
  if (v === "") return false;
  if (op === "within") {
    const r = rangeOf(value, today);
    return r ? v >= r[0] && v <= r[1] : true;
  }
  const want = resolveDay(value, today);
  if (op === "before") return v < want;
  if (op === "after") return v > want;
  return v === want;
}

/** 一个条件；值还没填的条件不生效（当作满足），编辑时不会一下把所有行都筛掉 */
function matchRule(t: Task, r: FilterRule, today: string, defs?: PropDefs): boolean {
  if (isPropKey(r.field)) {
    const def = defs?.get(propIdOf(r.field));
    // 属性被删了（或看不到）：条件不生效
    return def ? matchProp(t, def, r, today) : true;
  }
  const v = fieldValue(t, r.field);
  // 新加的状态（「待验证」）按它自己比；内置状态按 status 比（挂在它上面的新状态也算，比如「不是 完成」不会漏掉「已发布」）
  if (r.field === "status" && isCustomStatus(r.value) && (r.op === "is" || r.op === "isNot")) {
    return (t.statusOption === r.value) === (r.op === "is");
  }
  if (r.field === "area" && r.value && (r.op === "is" || r.op === "isNot")) {
    const has = t.areas.some((a) => a._id === r.value);
    return r.op === "is" ? has : !has;
  }
  if (r.op === "isEmpty") return v === "";
  if (r.op === "isNotEmpty") return v !== "";
  if (r.value === undefined || r.value === "") return true;
  if (isDateOp(r.op)) return matchDate(v, r.op, r.value, today);
  const want = r.value;
  const numeric = fieldKind(r.field) === "number";
  switch (r.op) {
    case "is":
      return numeric ? v !== "" && Number(v) === Number(want) : v === want;
    case "isNot":
      return v !== want;
    case "contains":
      return v.toLowerCase().includes(want.toLowerCase());
    case "notContains":
      return !v.toLowerCase().includes(want.toLowerCase());
    case "gt":
      return v !== "" && Number(v) > Number(want);
    case "lt":
      return v !== "" && Number(v) < Number(want);
    default:
      return true;
  }
}

function matchProp(t: Task, def: PropertyDef, r: FilterRule, today: string): boolean {
  const v = readProp(t, def);
  if (def.type === "checkbox") return r.value === "false" ? v !== true : r.value === "true" ? v === true : true;
  if (r.op === "isEmpty") return v === undefined;
  if (r.op === "isNotEmpty") return v !== undefined;
  if (r.value === undefined || r.value === "") return true;
  if (isDateOp(r.op)) return matchDate(typeof v === "string" ? v : "", r.op, r.value, today);
  const want = r.value;
  switch (r.op) {
    case "is":
      if (def.type === "number") return v !== undefined && Number(v) === Number(want);
      return Array.isArray(v) ? v.includes(want) : v === want;
    case "isNot":
      return Array.isArray(v) ? !v.includes(want) : v !== want;
    case "contains":
      return propText(t, def).toLowerCase().includes(want.toLowerCase());
    case "notContains":
      return !propText(t, def).toLowerCase().includes(want.toLowerCase());
    case "gt":
      return v !== undefined && Number(v) > Number(want);
    case "lt":
      return v !== undefined && Number(v) < Number(want);
    default:
      return true;
  }
}

export function matchFilter(t: Task, g: FilterGroup, today: string, defs?: PropDefs): boolean {
  if (g.rules.length === 0) return true;
  const test = (r: FilterRule | FilterGroup) => (isGroup(r) ? matchFilter(t, r, today, defs) : matchRule(t, r, today, defs));
  return g.op === "and" ? g.rules.every(test) : g.rules.some(test);
}

/**
 * 这个视图是在看已完成的：筛选里有「状态是完成」或「完成日期」的条件（不算「完成日期为空」）。
 * 这样的命名视图也列出已收起的任务（完成超过 7 天的，convex/archive.ts），其他命名视图和「全部任务」一样不列。
 */
export function showsArchived(g: FilterGroup): boolean {
  return g.rules.some((r) =>
    isGroup(r)
      ? showsArchived(r)
      : (r.field === "status" && r.op === "is" && r.value === "done") || (r.field === "completed" && r.op !== "isEmpty"),
  );
}

/** 筛选 + 排序（分组由表格 / 看板按 view.group 做）；space 是上方按空间筛选 */
export function applySavedView(tasks: readonly Task[], view: SavedView, spaces: readonly string[] | null, today: string, defs?: PropDefs): Task[] {
  const keep = showsArchived(view.filter);
  const rows = tasks.filter(
    (t) => inSpaces(spaces, t.workspaceId) && (keep || !t.archived) && matchFilter(t, view.filter, today, defs),
  );
  if (view.sort.length === 0) return sortTasks(rows, ["status", "manual"]);
  return sortByRules(rows, view.sort, defs);
}

/** 这一列没填（排序时不管正序倒序都放最后，像 Notion） */
function emptyFor(t: Task, key: SortKey, defs?: PropDefs): boolean {
  if (isPropKey(key)) {
    const def = defs?.get(propIdOf(key));
    return !def || readProp(t, def) === undefined;
  }
  switch (key) {
    case "priority":
      return !t.priority;
    case "dueDate":
    case "startDate":
      return !t[key];
    case "completed":
      return t.completedAt === undefined;
    case "project":
      return !t.project;
    case "area":
      return t.areas.length === 0;
    case "estimate":
      return t.estimatedHours === undefined;
    case "actual":
      return t.actualHours === undefined;
    default:
      return false;
  }
}

/** 多列排序（每列正序 / 倒序；没填的总在最后） */
export function sortByRules(rows: readonly Task[], sort: readonly SortRule[], defs?: PropDefs): Task[] {
  return [...rows].sort((a, b) => {
    for (const s of sort) {
      const ea = emptyFor(a, s.key, defs);
      const eb = emptyFor(b, s.key, defs);
      if (ea !== eb) return ea ? 1 : -1;
      const c = compareTasks(a, b, s.key, defs);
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

export const GROUPS: GroupBy[] = ["assignee", "status", "workspace", "priority", "project", "area", "dueDate", "none"];
export const SORT_KEYS: SortKey[] = ["status", "priority", "dueDate", "startDate", "completed", "estimate", "actual", "title", "project", "area", "level", "recent", "manual"];
export const FIELDS = Object.keys(FIELD_OPS) as FilterField[];
const ALL_OPS: FilterOp[] = ["is", "isNot", "isEmpty", "isNotEmpty", "contains", "notContains", "before", "after", "on", "within", "gt", "lt"];
/** 自定义属性的字段 / 排序 / 分组键形状对就留着（属性删了不生效，撤销删除后又回来） */
export const isSortKey = (k: unknown): k is SortKey => SORT_KEYS.includes(k as SortKey) || isPropKey(k);
export const isGroupBy = (g: unknown): g is GroupBy => GROUPS.includes(g as GroupBy) || isPropKey(g);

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
        if (!x) return [];
        if (isPropKey(x.field)) {
          if (!ALL_OPS.includes(x.op as FilterOp)) return [];
          return [{ field: x.field, op: x.op as FilterOp, ...(typeof x.value === "string" ? { value: x.value } : {}) }];
        }
        if (!FIELDS.includes(x.field as FilterField)) return [];
        const field = x.field as Exclude<FilterField, PropKey>;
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
        kind: o.kind === "board" || o.kind === "timeline" || o.kind === "calendar" ? o.kind : "table",
        filter: group(o.filter, 0),
        sort: (Array.isArray(o.sort) ? o.sort : [])
          .filter((s): s is SortRule => !!s && isSortKey((s as SortRule).key))
          .map((s) => ({ key: s.key, dir: s.dir === "desc" ? "desc" : "asc" })),
        group: isGroupBy(o.group) ? o.group : "none",
        ...(isGroupBy(o.subGroup) ? { subGroup: o.subGroup } : {}),
      },
    ];
  });
}

