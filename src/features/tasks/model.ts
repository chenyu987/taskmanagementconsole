import type { Status } from "@/features/outline/tree";
import { statusRankOf } from "./statusOptions";
import { inSpaces } from "../../lib/currentSpace";
import { compareProp, isPropKey, propGroupKey, propGroupOrder, propIdOf, type PropDefs, type PropKey } from "./properties";

/**
 * 多维表格的纯函数（不依赖 React，方便测试）：预设视图、筛选、排序、分组、相对日期。
 * 数据来自 convex/tasks.ts 的 list；示例页用同样形状的内存数据。
 */
export type { Status };
export type Priority = "p0" | "p1" | "p2";

export type Ref = { linkId?: string; _id: string; title: string; status?: Status };
/** 树上的相邻节点（上一层 / 下一层），可能是项目、领域等没有状态的节点 */
export type TreeRef = { _id: string; title: string; type: string; status?: Status; /** 「同时服务于」连线的 id（只有 alsoParents / alsoChildren 有，用来删掉） */ linkId?: string };
/** 「上一层」选择器的候选节点 */
export type NodeOption = { _id: string; title: string; type: string; depth: number; ancestorIds: string[] };

export type Task = {
  _id: string;
  parentId?: string;
  title: string;
  type: string;
  workspaceId: string;
  /** 没设状态的任务（type = task）没有 */
  status?: Status;
  /** 新加的状态（如「待验证」，statusOptions.ts）：status 是它挂的内置状态 */
  statusOption?: string;
  assigneeId?: string;
  priority?: Priority;
  startDate?: string;
  dueDate?: string;
  completedAt?: number;
  /** 完成超过 7 天、已被每天的 cron 收起（convex/archive.ts）：只有 keepArchived 的预设视图和看已完成的命名视图列出 */
  archived?: boolean;
  /** 重复任务：一周里哪几天重置成待开始（"1,3,5"，0 = 周日；convex/lib/repeat.ts、RepeatPicker.tsx） */
  repeat?: string;
  estimatedHours?: number;
  actualHours?: number;
  /** 已写入日历（Notion 的 Logged） */
  logged?: boolean;
  notes?: string;
  /** 有长笔记（convex/notes.ts） */
  hasNote?: boolean;
  createdAt: number;
  project: Ref | null;
  /** 领域：最近的 type = area 的祖先（对应 Notion 的 Area；EverHarvest 的根就是一个领域） */
  area: Ref | null;
  /** 领域（多选）：明确设过的，或按树推算出的那一个（convex/areas.ts） */
  areas: Ref[];
  /** 同级排序键；表格里同一状态内按它排，对应 Notion 的手动顺序 */
  sortKey: string;
  /** 上一层：直接父节点（读者看不到时为 null） */
  parent: TreeRef | null;
  /** 下一层：直接子节点 */
  children: TreeRef[];
  /** 「同时服务于」：指向这个任务的（另外的上一层）、这个任务指向的（另外的下一层）。旧的离线快照里没有 */
  alsoParents?: TreeRef[];
  alsoChildren?: TreeRef[];
  /** 层级：在读者看得到的树里是第几层（空间根 = 0） */
  depth: number;
  dependsOn: Ref[];
  blocking: Ref[];
  openDeps: number;
  /** 自定义属性的值（convex/properties.ts）：属性 id → 值 */
  props?: Record<string, unknown>;
};

/** 可指派的人。name 是显示名（如 LYC、cxuq）；pending = 已邀请还没注册，userId 是 `invite:<邮箱>` 占位 */
export type Person = { userId: string; email: string; name: string; pending: boolean; workspaceIds: string[]; isMe: boolean };

/** 指派给 AI 的固定值（与 convex/nodes.ts 的 AI_ASSIGNEE 一致） */
export const AI_ASSIGNEE = "ai";

/** 按状态排序的自定义顺序（CLAUDE.md：In Progress → Blocked → Pending → Done → Backlog） */
export const STATUS_ORDER: Status[] = ["in_progress", "blocked", "pending", "done", "backlog", "cancelled"];
export const PRIORITIES: Priority[] = ["p0", "p1", "p2"];

/** p:<属性 id> = 按自定义属性分组 / 排序 */
export type GroupBy = "assignee" | "status" | "workspace" | "priority" | "project" | "area" | "dueDate" | "none" | PropKey;
/** manual = 手动顺序（sortKey），对应 Notion 里没有排序条件时的行顺序 */
export type SortKey =
  | "status"
  | "priority"
  | "dueDate"
  | "startDate"
  | "title"
  | "recent"
  | "manual"
  | "estimate"
  | "actual"
  /** 完成日期（早的在前；没完成的排最后） */
  | "completed"
  /** 所属项目的名字 */
  | "project"
  /** 第一个领域的名字 */
  | "area"
  /** 层级（树上第几层） */
  | "level"
  | PropKey;

export type ViewKind = "table" | "board" | "timeline" | "calendar";

/** 预设视图筛选时要知道的：今天（浏览器本地日期 YYYY-MM-DD）和我是谁 */
export type PresetEnv = { today: string; me?: string };
export type PresetId = "all" | "today" | "board" | "timeline" | "calendar" | "ai" | "done" | "unlogged" | "deps";

export type Preset = {
  id: PresetId;
  kind: ViewKind;
  filter: (t: Task, env: PresetEnv) => boolean;
  sort: SortKey[];
  group: GroupBy;
  /** 看板的子分组（每一列里再按它分段） */
  subGroup?: GroupBy;
  /** 也列出已收起的（完成超过 7 天的）任务；其他预设视图不列（LYC 2026-12-11） */
  keepArchived?: true;
};

const open = (t: Task) => t.status !== "done" && t.status !== "cancelled";

/** 对照 LYC 的 Notion Tasks 复刻的视图（时间线、日历、待写日历是 2026-12-03 加的） */
export const PRESETS: Preset[] = [
  // 和 Notion「Default view」一样：按负责人分组，只按状态排（In Progress → Blocked → Pending → Done → Backlog），同状态保持手动顺序
  { id: "all", kind: "table", filter: () => true, sort: ["status", "manual"], group: "assignee" },
  // 今天要做（和今日视图 convex/today.ts 同样的规则，LYC 2026-12-03：任务表做首页，看今天要做什么是其中一个视图）
  { id: "today", kind: "table", filter: (t, env) => isTodayTask(t, env), sort: ["dueDate", "status", "priority"], group: "none" },
  { id: "board", kind: "board", filter: open, sort: ["priority", "dueDate"], group: "assignee", subGroup: "status" },
  // 时间线（甘特图，LYC 2026-12-03）：没完成的任务按开始日排，没排期的在最后
  { id: "timeline", kind: "timeline", filter: open, sort: ["startDate", "dueDate"], group: "none" },
  // 日历（阶段 6）：全部任务按截止日放进月历，同一天里按状态、优先级排
  { id: "calendar", kind: "calendar", filter: () => true, sort: ["status", "priority"], group: "none", keepArchived: true },
  { id: "ai", kind: "table", filter: (t) => t.assigneeId === AI_ASSIGNEE && open(t), sort: ["priority", "dueDate"], group: "none" },
  {
    id: "done",
    kind: "table",
    filter: (t) => t.status === "done",
    sort: ["recent"],
    group: "none",
    // 收起的任务都在这里（LYC 2026-12-11）
    keepArchived: true,
  },
  // 待写日历（Notion 的「📅 待写日历」）：做完了、还没写进日历（Logged）的
  { id: "unlogged", kind: "table", filter: (t) => t.status === "done" && !t.logged, sort: ["recent"], group: "none", keepArchived: true },
  {
    id: "deps",
    kind: "table",
    filter: (t) => open(t) && (t.dependsOn.length > 0 || t.blocking.length > 0),
    sort: ["status", "priority"],
    group: "project",
  },
];

/**
 * 今天要做：指派给我或没有指派人的任务里，逾期的、今天到期的、开始日已到且没过截止日的、正在进行的，
 * 外加今天完成的（打勾留在列表里）。
 */
export function isTodayTask(t: Task, { today, me }: PresetEnv): boolean {
  if (t.assigneeId && t.assigneeId !== me) return false;
  if (t.status === "cancelled") return false;
  if (t.status === "done") return t.completedAt !== undefined && dateString(t.completedAt) === today;
  if (t.status === "in_progress") return true;
  if (t.dueDate && t.dueDate <= today) return true;
  return !!t.startDate && t.startDate <= today && (!t.dueDate || t.dueDate >= today);
}

/** 按一列比较两个任务（升序；"recent" 本身是最近的在前） */
export function compareTasks(a: Task, b: Task, key: SortKey, defs?: PropDefs): number {
  if (isPropKey(key)) {
    const def = defs?.get(propIdOf(key));
    return def ? compareProp(a, b, def) : 0;
  }
  switch (key) {
    case "status":
      // 没有状态的排最后
      return statusRank(a.status) - statusRank(b.status);
    case "priority":
      // 没有优先级排最后
      return (a.priority ? PRIORITIES.indexOf(a.priority) : 9) - (b.priority ? PRIORITIES.indexOf(b.priority) : 9);
    case "dueDate":
    case "startDate": {
      const x = a[key];
      const y = b[key];
      if (x === y) return 0;
      if (!x) return 1;
      if (!y) return -1;
      return x < y ? -1 : 1;
    }
    case "title":
      return a.title.localeCompare(b.title);
    case "recent":
      // 最近完成 / 最近创建的在前
      return (b.completedAt ?? b.createdAt) - (a.completedAt ?? a.createdAt);
    case "manual":
      return a.sortKey < b.sortKey ? -1 : a.sortKey > b.sortKey ? 1 : 0;
    case "completed": {
      const x = a.completedAt;
      const y = b.completedAt;
      if (x === y) return 0;
      if (x === undefined) return 1;
      if (y === undefined) return -1;
      return x - y;
    }
    case "project":
    case "area": {
      // 没有的排最后
      const x = key === "project" ? a.project?.title : a.areas[0]?.title;
      const y = key === "project" ? b.project?.title : b.areas[0]?.title;
      if (x === y) return 0;
      if (x === undefined) return 1;
      if (y === undefined) return -1;
      return x.localeCompare(y);
    }
    case "level":
      return a.depth - b.depth;
    case "estimate":
    case "actual": {
      // 没填的排最后
      const field = key === "estimate" ? "estimatedHours" : "actualHours";
      const x = a[field];
      const y = b[field];
      if (x === y) return 0;
      if (x === undefined) return 1;
      if (y === undefined) return -1;
      return x - y;
    }
  }
}

export function sortTasks(tasks: readonly Task[], keys: readonly SortKey[], defs?: PropDefs): Task[] {
  return [...tasks].sort((a, b) => {
    for (const k of keys) {
      const c = compareTasks(a, b, k, defs);
      if (c !== 0) return c;
    }
    return a.createdAt - b.createdAt;
  });
}

const statusRank = (s: Status | undefined) => (s ? STATUS_ORDER.indexOf(s) : STATUS_ORDER.length);

/**
 * 按截止日分组的几段（像 Notion 按日期分组）：已过 / 今天 / 明天 / 本周（星期一开始）/ 下周 / 以后；没有截止日 = ""。
 * 已完成的任务截止日过了也在「已过」里。
 */
export const DUE_BUCKETS = ["past", "today", "tomorrow", "thisWeek", "nextWeek", "later"] as const;
export type DueBucket = (typeof DUE_BUCKETS)[number];
export function dueBucket(date: string | undefined, today: string): DueBucket | "" {
  if (!date) return "";
  const d = dayDiff(date, today);
  if (d < 0) return "past";
  if (d === 0) return "today";
  if (d === 1) return "tomorrow";
  // 今天是星期几（星期一 = 0）
  const wd = (new Date(Date.UTC(+today.slice(0, 4), +today.slice(5, 7) - 1, +today.slice(8, 10))).getUTCDay() + 6) % 7;
  if (d <= 6 - wd) return "thisWeek";
  if (d <= 13 - wd) return "nextWeek";
  return "later";
}

/** 分组的键；没有值的统一用 ""。领域是多选：这里只给第一个（groupTasks 里一个任务会进它每个领域的组） */
export function groupKey(t: Task, by: GroupBy, defs?: PropDefs, today: string = todayString()): string {
  if (isPropKey(by)) {
    const def = defs?.get(propIdOf(by));
    return def ? propGroupKey(t, def) : "";
  }
  switch (by) {
    case "assignee":
      return t.assigneeId ?? "";
    case "status":
      return t.statusOption ?? t.status ?? "";
    case "workspace":
      return t.workspaceId;
    case "priority":
      return t.priority ?? "";
    case "project":
      return t.project?._id ?? "";
    case "area":
      return t.areas[0]?._id ?? "";
    case "dueDate":
      return dueBucket(t.dueDate, today);
    case "none":
      return "";
  }
}

export type Group = { key: string; tasks: Task[] };

/**
 * 分组并保持组内顺序。组的顺序：状态 / 优先级按固定顺序，其他按第一次出现，「没有值」放最后。
 */
export function groupTasks(tasks: readonly Task[], by: GroupBy, order?: readonly string[], defs?: PropDefs, today: string = todayString()): Group[] {
  const map = new Map<string, Task[]>();
  const put = (k: string, t: Task) => {
    const list = map.get(k);
    if (list) list.push(t);
    else map.set(k, [t]);
  };
  for (const t of tasks) {
    // 领域是多选（像 Notion 按多选分组）：有几个领域就出现在几个组里
    if (by === "area" && t.areas.length > 0) for (const a of t.areas) put(a._id, t);
    else put(groupKey(t, by, defs, today), t);
  }
  const def = isPropKey(by) ? defs?.get(propIdOf(by)) : undefined;
  const fixed =
    by === "status" ? STATUS_ORDER : by === "priority" ? PRIORITIES : by === "dueDate" ? DUE_BUCKETS : def ? (propGroupOrder(def) ?? order) : order;
  // 按状态分组：新加的状态排在它挂的内置状态后面
  const statusRank = (k: string) => statusRankOf(k, map.get(k)?.[0]?.status, STATUS_ORDER);
  const keys = [...map.keys()].sort((a, b) => {
    if (a === "") return 1;
    if (b === "") return -1;
    if (by === "status") return statusRank(a) - statusRank(b);
    if (!fixed) return 0;
    const ia = fixed.indexOf(a as never);
    const ib = fixed.indexOf(b as never);
    return (ia < 0 ? 999 : ia) - (ib < 0 ? 999 : ib);
  });
  return keys.map((key) => ({ key, tasks: map.get(key)! }));
}

/** spaces：勾选的空间（空 / null = 全部） */
export function applyPreset(tasks: readonly Task[], preset: Preset, spaces: readonly string[] | null, env: PresetEnv = { today: todayString() }): Task[] {
  const rows = tasks.filter(
    (t) => inSpaces(spaces, t.workspaceId) && (preset.keepArchived || !t.archived) && preset.filter(t, env),
  );
  return sortTasks(rows, preset.sort);
}

/** 本地日期（YYYY-MM-DD）之间相差的天数 */
export function dayDiff(date: string, today: string): number {
  const a = Date.UTC(+date.slice(0, 4), +date.slice(5, 7) - 1, +date.slice(8, 10));
  const b = Date.UTC(+today.slice(0, 4), +today.slice(5, 7) - 1, +today.slice(8, 10));
  return Math.round((a - b) / 86_400_000);
}

export function todayString(now = new Date()): string {
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${now.getFullYear()}-${m}-${d}`;
}

export function dateString(ms: number): string {
  return todayString(new Date(ms));
}

/** 前后 5 天内显示相对日期（CLAUDE.md），否则显示日期；返回的是要翻译的种类 + 天数 */
export type RelativeDate =
  | { kind: "today" }
  | { kind: "ago"; days: number }
  | { kind: "in"; days: number }
  | { kind: "date"; date: string };

export function relativeDate(date: string, today: string): RelativeDate {
  const d = dayDiff(date, today);
  if (d === 0) return { kind: "today" };
  if (d < 0 && d >= -5) return { kind: "ago", days: -d };
  if (d > 0 && d <= 5) return { kind: "in", days: d };
  return { kind: "date", date };
}

/** 显示名：邮箱 @ 前面的部分 */
export function personName(email: string): string {
  return email.split("@")[0];
}

/** 子任务：上一层也是任务表里的任务（不算「同时服务于」） */
export function isSubItem(task: Pick<Task, "parent">, taskIds: ReadonlySet<string>): boolean {
  return !!task.parent && taskIds.has(task.parent._id);
}

/**
 * rails：画树形引导线用（LYC 2026-12-07「子任务不够明显」）。长度 = level；
 * rails[i] = 第 i 列那条竖线在这一行下面还要不要接着往下画（i = level - 1 是自己的拐角「└ / ├」，前面的是祖先那几列）。
 */
export type NestedRow<T> = {
  task: T;
  level: number;
  kids: number;
  rails: boolean[];
  /**
   * 几项一起连着同一个下一层（LYC 2026-12-07：饮食、控制AV、睡眠、薄肌一起连着「精力/注意力分配」）：
   * 这几项排在一起，自己那一列（第 level 列，箭头那一列）画一条线把它们连起来，一直连到下面共同的下一层。
   * top = 这一行上半截有线（不是第一项），down = 下半截有线（后面还有这一组的行）
   */
  join?: { top: boolean; down: boolean };
};

/** 一个任务在这批行里的全部子孙（主上一层 + 「同时服务于」都算，组下面共同的下一层也包括）；⌥ 点展开箭头时整枝一起展开 / 收起 */
export function descendantIds<T extends Pick<Task, "_id" | "parent"> & NestParent>(rows: readonly T[], id: string): string[] {
  const kids = new Map<string, string[]>();
  for (const r of rows) {
    for (const p of [r.parent, ...(r.alsoParents ?? [])]) {
      if (!p || p._id === r._id) continue;
      const list = kids.get(p._id);
      if (list) list.push(r._id);
      else kids.set(p._id, [r._id]);
    }
  }
  const out: string[] = [];
  const seen = new Set([id]);
  const stack = [...(kids.get(id) ?? [])];
  while (stack.length) {
    const x = stack.pop()!;
    if (seen.has(x)) continue;
    seen.add(x);
    out.push(x);
    stack.push(...(kids.get(x) ?? []));
  }
  return out;
}

type NestParent = { _id: string; parent?: { _id: string } | null; alsoParents?: readonly { _id: string }[] };

/**
 * 嵌套显示（LYC 2026-12-03，像 Notion 的「Sub-items：嵌套」）：rows 是已经筛选、排序好的行，
 * 上一层也在 rows 里的行挪到上一层下面（保持原来的先后），只有展开了的才把下面的列出来。
 * 上一层不在这批行里（被筛掉了、在别的组）的就留在最外层。
 * 一个任务有好几个上一层（主上一层 + 「同时服务于」），而且这几个上一层是同一层的兄弟时：
 * 这几个上一层排在一起连成一组，这个任务挂在这一组下面（排在组的最后一项后面），由组的第一项（最上面）的箭头展开 / 收起。
 */
export function nestRows<T extends Pick<Task, "_id" | "parent"> & NestParent>(rows: readonly T[], expanded: ReadonlySet<string>): NestedRow<T>[] {
  const ids = new Set(rows.map((r) => r._id));
  const ROOT = "";
  const nestParentOf = (r: T) => (r.parent && ids.has(r.parent._id) && r.parent._id !== r._id ? r.parent._id : ROOT);
  const kids = new Map<string, T[]>();
  for (const r of rows) {
    const p = nestParentOf(r);
    const list = kids.get(p);
    if (list) list.push(r);
    else kids.set(p, [r]);
  }
  const byId = new Map(rows.map((r) => [r._id, r]));

  // 找「几项一起连着同一个下一层」的组：这个任务看得到的上一层 ≥ 2 个，而且都在同一个上一层下面（兄弟）
  type Group = { members: string[]; shared: T[] };
  const groupOf = new Map<string, Group>(); // 成员 id → 组
  const sharedIds = new Set<string>();
  for (const r of rows) {
    if (!r.parent || !ids.has(r.parent._id) || r.parent._id === r._id) continue;
    const ps = [...new Set([r.parent._id, ...(r.alsoParents ?? []).map((p) => p._id)])].filter((id) => id !== r._id && ids.has(id));
    if (ps.length < 2) continue;
    const home = nestParentOf(byId.get(ps[0])!);
    if (!ps.every((id) => nestParentOf(byId.get(id)!) === home)) continue;
    const key = [...ps].sort().join(",");
    const existing = groupOf.get(ps[0]);
    if (existing && [...existing.members].sort().join(",") === key) {
      existing.shared.push(r);
      sharedIds.add(r._id);
      continue;
    }
    if (ps.some((id) => groupOf.has(id))) continue; // 一项只进一个组
    const sibs = kids.get(home) ?? [];
    const g: Group = { members: sibs.filter((x) => ps.includes(x._id)).map((x) => x._id), shared: [r] };
    for (const id of g.members) groupOf.set(id, g);
    sharedIds.add(r._id);
  }
  // 共同的下一层不再挂在主上一层下面单独列（改成挂在组下面）
  const own = (id: string) => (kids.get(id) ?? []).filter((c) => !sharedIds.has(c._id));

  const out: NestedRow<T>[] = [];
  const seen = new Set<string>();
  // tail：这一串后面（同一列）还有东西，最后一项的竖线也要接着往下画
  const walkList = (list: T[], level: number, rails: boolean[], tail: boolean) => {
    const items: (T | Group)[] = [];
    const used = new Set<Group>();
    for (const r of list) {
      const g = groupOf.get(r._id);
      if (g && g.members.length > 1) {
        if (!used.has(g)) {
          used.add(g);
          items.push(g);
        }
      } else items.push(r);
    }
    items.forEach((it, i) => {
      const more = i < items.length - 1 || tail;
      // 最外层（level 0）没有拐角，rails 是空的
      const mine0 = level === 0 ? [] : [...rails, more];
      if (!("members" in it)) return walk(it, level, mine0);
      // 组里几项同等重要，展开 / 收起共同的下一层的箭头放在组的第一项（最上面）上，只看位置、不看谁是主上一层（LYC 2026-12-07）
      const head = it.members[0];
      const shared = expanded.has(head) ? it.shared : [];
      it.members.forEach((id, j) => {
        const m = byId.get(id)!;
        if (seen.has(id)) return;
        seen.add(id);
        const last = j === it.members.length - 1;
        const mine = own(id);
        const open = expanded.has(id) && mine.length > 0;
        const down = !last || open || shared.length > 0;
        // 组里不是最后一项：上一层那一列的竖线要接着往下（下面还有同一组的兄弟）
        const mr = level === 0 ? [] : [...rails, more || !last];
        out.push({ task: m, level, kids: mine.length + (id === head ? it.shared.length : 0), rails: mr, join: { top: j > 0, down } });
        if (open) walkList(mine, level + 1, mr, !last || shared.length > 0);
      });
      walkList(shared, level + 1, mine0, false);
    });
  };
  const walk = (r: T, level: number, rails: boolean[]) => {
    if (seen.has(r._id)) return;
    seen.add(r._id);
    const children = own(r._id).filter((c) => !seen.has(c._id));
    out.push({ task: r, level, kids: children.length, rails });
    if (expanded.has(r._id)) walkList(children, level + 1, rails, false);
  };
  walkList(kids.get(ROOT) ?? [], 0, [], false);
  return out;
}
