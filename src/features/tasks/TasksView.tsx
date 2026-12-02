import { t as tGlobal } from "@lingui/core/macro";
import { Trans, useLingui } from "@lingui/react/macro";
import { ArrowUpRight, Calendar, Check, ChevronDown, ChevronLeft, CircleDot, Copy, FileText, Hash, Loader, PanelRightOpen, Plus, SlidersHorizontal, Text, Trash2, X, type LucideIcon } from "lucide-react";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { outlineErrorText } from "@/features/outline/OutlineView";
import { errorCode } from "@/lib/errorCode";
import { cn } from "@/lib/utils";
import {
  AI_ASSIGNEE,
  PRESETS,
  PRIORITIES,
  STATUS_ORDER,
  applyPreset,
  dateString,
  groupKey,
  groupTasks,
  relativeDate,
  todayString,
  type GroupBy,
  type NodeOption,
  type Person,
  type PresetId,
  type Priority,
  type Status,
  type Task,
} from "./model";
import { ViewEditor } from "./ViewEditor";
import { applySavedView, isGroup, newView, type SavedView } from "./views";

export type TaskPatch = {
  title?: string;
  status?: Status | null;
  assigneeId?: string | null;
  priority?: Priority | null;
  startDate?: string | null;
  dueDate?: string | null;
  estimatedHours?: number | null;
  actualHours?: number | null;
  notes?: string | null;
};

/** 表格 / 看板的全部写操作。真数据页接 Convex，示例页接内存实现。失败时抛带 code 的错误。 */
export type TasksActions = {
  update: (id: string, patch: TaskPatch) => Promise<void>;
  create: (workspaceId: string, title: string, patch: TaskPatch) => Promise<void>;
  addDependency: (fromId: string, toId: string) => Promise<void>;
  removeDependency: (linkId: string) => Promise<void>;
  /** 改「上一层」= 把任务（连同子孙）移到另一个节点下面，只能在同一个空间里 */
  move: (id: string, parentId: string) => Promise<void>;
  /** 「上一层」的候选节点（任务所在空间里的全部节点） */
  parentOptions: (workspaceId: string) => Promise<NodeOption[]>;
};

export type Workspace = { _id: string; name: string };

export function statusLabel(s: Status) {
  switch (s) {
    case "backlog":
      return tGlobal`以后再说`;
    case "pending":
      return tGlobal`待开始`;
    case "in_progress":
      return tGlobal`进行中`;
    case "blocked":
      return tGlobal`卡住了`;
    case "done":
      return tGlobal`完成`;
    case "cancelled":
      return tGlobal`取消`;
  }
}

/** 状态颜色只表达含义（DESIGN.md）：进行中 = accent，卡住 = danger，待开始 = warning，完成 = success */
const STATUS_DOT: Record<Status, string> = {
  backlog: "bg-ink-3",
  pending: "bg-warning",
  in_progress: "bg-accent",
  blocked: "bg-danger",
  done: "bg-success",
  cancelled: "bg-line",
};

const PRIORITY_TEXT: Record<Priority, string> = {
  p0: "text-danger",
  p1: "text-warning",
  p2: "text-ink-3",
};

function presetLabel(id: PresetId) {
  switch (id) {
    case "all":
      return tGlobal`全部任务`;
    case "board":
      return tGlobal`按人看板`;
    case "ai":
      return tGlobal`AI 待办`;
    case "done":
      return tGlobal`已完成`;
    case "deps":
      return tGlobal`依赖`;
  }
}

function tasksErrorText(code: string | undefined) {
  switch (code) {
    case "INVALID_ASSIGNEE":
      return tGlobal`这个人不在任务所在的空间里，不能指派。`;
    case "INVALID_LINK":
      return tGlobal`不能这样连：会让两个任务互相等待。`;
    case "TOO_LONG":
      return tGlobal`内容太长了。`;
    case "OFFLINE":
      return tGlobal`离线时不能修改。`;
    case "CROSS_WORKSPACE":
    case "ROOT_LOCKED":
    case "INVALID_MOVE":
    case "PARENT_DELETED":
      return outlineErrorText(code);
    default:
      return tGlobal`没有成功，请重试。`;
  }
}

export function RelDate({ date, today }: { date: string; today: string }) {
  const { i18n } = useLingui();
  const r = relativeDate(date, today);
  if (r.kind === "today") return <Trans>今天</Trans>;
  if (r.kind === "ago") {
    const days = r.days;
    return <Trans>{days} 天前</Trans>;
  }
  if (r.kind === "in") {
    const days = r.days;
    return <Trans>{days} 天后</Trans>;
  }
  // 5 天以外显示具体日期：中文「11月21日」，英文「Nov 21」（对齐 Notion 里的显示）
  const d = new Date(Date.UTC(+r.date.slice(0, 4), +r.date.slice(5, 7) - 1, +r.date.slice(8, 10)));
  const zh = i18n.locale.startsWith("zh");
  return <>{d.toLocaleDateString(zh ? "zh-CN" : "en-US", { month: zh ? "long" : "short", day: "numeric", timeZone: "UTC" })}</>;
}

/** 本机记住上次打开的视图：预设视图的 id，或 "saved:<命名视图 id>" */
const PRESET_KEY = "tasks.preset";
function loadActive(): string {
  try {
    const v = localStorage.getItem(PRESET_KEY);
    if (v && (PRESETS.some((p) => p.id === v) || v.startsWith("saved:"))) return v;
  } catch {
    /* 隐私模式等读不到本地存储时用默认视图 */
  }
  return "all";
}

/** 命名视图里「全部满足」的「是」条件，在这个视图里新建任务时直接带上（新任务不会一建就从视图里消失） */
function viewDefaults(v: SavedView): TaskPatch {
  const out: TaskPatch = {};
  if (v.filter.op !== "and") return out;
  for (const r of v.filter.rules) {
    if (isGroup(r) || r.op !== "is" || !r.value) continue;
    if (r.field === "assignee") out.assigneeId = r.value;
    if (r.field === "status") out.status = r.value as Status;
    if (r.field === "priority") out.priority = r.value as Priority;
  }
  return out;
}

/**
 * 多维表格（对照 LYC 的 Notion Tasks）：同一批任务的表格 / 看板视图，私人和 EverHarvest 合在一起，
 * 每行标出空间，可以按空间筛选。纯展示，数据和写操作由 TasksPage 或示例页传入。
 */
export function TasksView({
  tasks,
  people,
  workspaces,
  actions,
  onBack,
  today = todayString(),
  renderDetail,
  savedViews,
  onSaveViews,
  columnWidths,
  onSaveColumnWidths,
}: {
  tasks: Task[] | undefined;
  people: Person[];
  workspaces: Workspace[];
  actions: TasksActions;
  onBack: () => void;
  today?: string;
  /** 任务详情抽屉（评论 + 变更历史），由真数据页或示例页提供 */
  renderDetail?: (task: Task, close: () => void) => ReactNode;
  /** 自己存的命名视图（convex/savedViews.ts）；不传就只有预设视图 */
  savedViews?: SavedView[];
  onSaveViews?: (views: SavedView[]) => void;
  /** 列宽（convex/savedViews.ts 的 widths）；不传就用默认宽度，拖动只在这次打开时有效 */
  columnWidths?: ColumnWidths;
  onSaveColumnWidths?: (widths: Record<string, number>) => void;
}) {
  const { t } = useLingui();
  const cols = useColumnWidths(columnWidths, onSaveColumnWidths);
  const [active, setActive] = useState<string>(loadActive);
  const [editing, setEditing] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  const openTask = openId ? tasks?.find((x) => x._id === openId) : undefined;
  const [space, setSpace] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const saved = active.startsWith("saved:") ? savedViews?.find((v) => `saved:${v.id}` === active) : undefined;
  // 记住的命名视图被删了（或还没加载），就回到预设视图
  const presetId: PresetId = saved ? "all" : PRESETS.some((p) => p.id === active) ? (active as PresetId) : "all";
  const preset = PRESETS.find((p) => p.id === presetId)!;
  const kind = saved ? saved.kind : preset.kind;
  const group = saved ? saved.group : preset.group;

  useEffect(() => {
    try {
      localStorage.setItem(PRESET_KEY, active);
    } catch {
      /* 同上 */
    }
  }, [active]);

  const views = savedViews ?? [];
  const saveView = (v: SavedView) => onSaveViews?.(views.map((x) => (x.id === v.id ? v : x)));
  const addView = () => {
    const v = newView(t`新视图`);
    onSaveViews?.([...views, v]);
    setActive(`saved:${v.id}`);
    setEditing(true);
  };
  const duplicateView = (v: SavedView) => {
    const base = v.name || t`未命名视图`;
    const copy = { ...structuredClone(v), id: newView("").id, name: t`${base} 副本`.slice(0, 60) };
    const i = views.findIndex((x) => x.id === v.id);
    onSaveViews?.([...views.slice(0, i + 1), copy, ...views.slice(i + 1)]);
    setActive(`saved:${copy.id}`);
  };
  // 删除后几秒内可以撤销（放回原来的位置）
  const [undo, setUndo] = useState<{ view: SavedView; index: number; wasActive: boolean } | null>(null);
  const deleteView = (id: string) => {
    const index = views.findIndex((x) => x.id === id);
    if (index < 0) return;
    onSaveViews?.(views.filter((x) => x.id !== id));
    setUndo({ view: views[index], index, wasActive: active === `saved:${id}` });
    setEditing(false);
    if (active === `saved:${id}`) setActive("all");
  };
  const undoName = undo?.view.name || t`未命名视图`;
  const undoDelete = () => {
    if (!undo) return;
    onSaveViews?.([...views.slice(0, undo.index), undo.view, ...views.slice(undo.index)]);
    if (undo.wasActive) setActive(`saved:${undo.view.id}`);
    setUndo(null);
  };
  useEffect(() => {
    if (!undo) return;
    const id = setTimeout(() => setUndo(null), 6000);
    return () => clearTimeout(id);
  }, [undo]);

  useEffect(() => {
    if (!error) return;
    const id = setTimeout(() => setError(null), 4000);
    return () => clearTimeout(id);
  }, [error]);

  const run = (fn: () => Promise<unknown>) =>
    void fn().catch((e: unknown) => setError(tasksErrorText(errorCode(e))));

  const wsName = useMemo(() => Object.fromEntries(workspaces.map((w) => [w._id, w.name])), [workspaces]);
  const personById = useMemo(() => new Map(people.map((p) => [p.userId, p])), [people]);
  const ctx: Ctx = {
    people,
    personById,
    wsName,
    workspaces,
    space,
    tasks: tasks ?? [],
    today,
    run,
    actions,
    multiSpace: workspaces.length > 1,
    defaults: saved ? viewDefaults(saved) : presetDefaults(presetId),
    open: renderDetail ? setOpenId : undefined,
    cols,
  };

  const rows = useMemo(
    () => (!tasks ? [] : saved ? applySavedView(tasks, saved, space, today) : applyPreset(tasks, preset, space)),
    [tasks, saved, preset, space, today],
  );

  return (
    <main className="min-h-dvh px-6 py-10 md:px-10">
      <header className="mb-6 flex flex-wrap items-center gap-x-6 gap-y-3">
        <button
          type="button"
          onClick={onBack}
          aria-label={t`返回`}
          className="grid size-7 place-items-center rounded-sm text-ink-3 transition-colors duration-150 hover:bg-fill hover:text-ink"
        >
          <ChevronLeft size={16} />
        </button>
        <h1 className="font-display text-2xl font-semibold tracking-tight text-ink">
          <Trans context="page">任务</Trans>
        </h1>
        <nav className="flex flex-wrap gap-1" aria-label={t`视图`}>
          {PRESETS.map((p) => (
            <button
              key={p.id}
              type="button"
              aria-pressed={!saved && p.id === presetId}
              onClick={() => setActive(p.id)}
              className={cn(
                "rounded-sm px-2.5 py-1 text-sm transition-colors duration-150",
                !saved && p.id === presetId ? "bg-fill text-ink" : "text-ink-3 hover:text-ink",
              )}
            >
              {presetLabel(p.id)}
            </button>
          ))}
          {views.map((v) => (
            <ViewTab
              key={v.id}
              view={v}
              active={saved?.id === v.id}
              onSelect={() => setActive(`saved:${v.id}`)}
              actions={
                onSaveViews && {
                  rename: (name) => saveView({ ...v, name }),
                  edit: () => {
                    setActive(`saved:${v.id}`);
                    setEditing(true);
                  },
                  duplicate: () => duplicateView(v),
                  remove: () => deleteView(v.id),
                }
              }
            />
          ))}
          {onSaveViews && (
            <button
              type="button"
              onClick={addView}
              aria-label={t`新建视图`}
              title={t`新建视图`}
              className="grid size-7 place-items-center rounded-sm text-ink-3 transition-colors duration-150 hover:bg-fill hover:text-ink"
            >
              <Plus size={14} />
            </button>
          )}
          {saved && onSaveViews && (
            <button
              type="button"
              onClick={() => setEditing(true)}
              className="inline-flex items-center gap-1.5 rounded-sm px-2 py-1 text-sm text-ink-3 transition-colors duration-150 hover:bg-fill hover:text-ink"
            >
              <SlidersHorizontal size={14} />
              <Trans>编辑视图</Trans>
            </button>
          )}
        </nav>
        {workspaces.length > 1 && (
          <div className="ml-auto flex gap-1 text-sm" role="group" aria-label={t`空间`}>
            {[null, ...workspaces.map((w) => w._id)].map((id) => (
              <button
                key={id ?? "all"}
                type="button"
                aria-pressed={space === id}
                onClick={() => setSpace(id)}
                className={cn(
                  "rounded-sm px-2 py-1 transition-colors duration-150",
                  space === id ? "text-ink" : "text-ink-3 hover:text-ink",
                )}
              >
                {id ? wsName[id] : <Trans>全部空间</Trans>}
              </button>
            ))}
          </div>
        )}
      </header>

      {tasks === undefined ? (
        <p className="text-sm text-ink-3">
          <Trans>正在加载…</Trans>
        </p>
      ) : (
        <>
          {kind === "table" ? (
            // 表格即使没有行也显示，最下面有「+ 新建」
            <Table ctx={ctx} rows={rows} group={group} />
          ) : rows.length === 0 ? (
            <p className="py-10 text-sm text-ink-3">
              <Trans>这个视图里没有任务。</Trans>
            </p>
          ) : (
            <Board ctx={ctx} rows={rows} group={group} />
          )}
        </>
      )}

      {openTask && renderDetail?.(openTask, () => setOpenId(null))}
      {saved && editing && (
        <ViewEditor
          view={saved}
          tasks={tasks ?? []}
          people={people}
          workspaces={workspaces}
          onChange={saveView}
          onDelete={() => deleteView(saved.id)}
          onClose={() => setEditing(false)}
        />
      )}

      {error && (
        <div
          role="status"
          className="fixed bottom-6 left-1/2 -translate-x-1/2 rounded-md bg-ink px-4 py-2.5 text-sm text-canvas shadow-pop"
        >
          {error}
        </div>
      )}
      {undo && !error && (
        <div
          role="status"
          className="fixed bottom-6 left-1/2 flex -translate-x-1/2 items-center gap-4 rounded-md bg-ink px-4 py-2.5 text-sm text-canvas shadow-pop"
        >
          <Trans>已删除视图「{undoName}」</Trans>
          <button type="button" onClick={undoDelete} className="font-medium underline-offset-2 hover:underline">
            <Trans>撤销</Trans>
          </button>
        </div>
      )}
    </main>
  );
}

type Ctx = {
  people: Person[];
  personById: Map<string, Person>;
  wsName: Record<string, string>;
  tasks: Task[];
  today: string;
  run: (fn: () => Promise<unknown>) => void;
  actions: TasksActions;
  multiSpace: boolean;
  workspaces: Workspace[];
  /** 上方按空间筛选选中的空间（null = 全部） */
  space: string | null;
  /** 在这个视图里新建时默认带上的值，让新任务留在当前视图里 */
  defaults: TaskPatch;
  /** 打开任务详情（没有详情抽屉时为空） */
  open?: (id: string) => void;
  /** 列宽 */
  cols: Columns;
};

function presetDefaults(id: PresetId): TaskPatch {
  if (id === "ai") return { assigneeId: AI_ASSIGNEE };
  if (id === "done") return { status: "done" };
  return {};
}

function assigneeName(ctx: Ctx, id: string | undefined) {
  if (!id) return null;
  if (id === AI_ASSIGNEE) return "AI";
  const p = ctx.personById.get(id);
  return p ? p.name : "—";
}

function groupTitle(ctx: Ctx, by: GroupBy, key: string, sample: Task): ReactNode {
  if (by === "assignee") return assigneeName(ctx, key || undefined) ?? <Trans>没有负责人</Trans>;
  if (by === "status") return statusLabel(key as Status);
  if (by === "workspace") return ctx.wsName[key];
  if (by === "priority") return key ? key.toUpperCase() : <Trans>没有优先级</Trans>;
  if (by === "project") return sample.project?.title ?? <Trans>不属于任何项目</Trans>;
  return null;
}

/**
 * 列顺序对齐 LYC 的 Notion Tasks「Default view」：Name、Assignee、Status、Area、Est Hours、Actual Hours、
 * Depends On、开始、完成、截止、Priority、Project；之后是本系统多出来的上一层 / 下一层 / 层级和备注。
 * 列宽固定，标题列最宽；放不下时横向滚动（像 Notion）。
 */
/** 表格的列（顺序对齐 Notion 的 Default view）和默认宽度（像素）。宽度可以拖动表头右边缘调整，按人保存（convex/savedViews.ts） */
const COLUMNS = [
  ["title", 416],
  ["assignee", 104],
  ["status", 120],
  ["area", 128],
  ["estimate", 64],
  ["actual", 64],
  ["deps", 192],
  ["start", 88],
  ["done", 88],
  ["due", 88],
  ["priority", 64],
  ["project", 160],
  ["parent", 160],
  ["children", 192],
  ["depth", 56],
  ["notes", 224],
] as const;
export type ColumnId = (typeof COLUMNS)[number][0];
export type ColumnWidths = Partial<Record<string, number>>;
const MIN_COL = 40;
const MAX_COL = 1200;
const clampWidth = (w: number) => Math.round(Math.min(MAX_COL, Math.max(MIN_COL, w)));

/** 列宽：服务器存的 + 这次会话里拖过的（null = 恢复默认）。拖动时只改本地，松手才保存。 */
function useColumnWidths(saved: ColumnWidths | undefined, onSave: ((w: Record<string, number>) => void) | undefined) {
  const [local, setLocal] = useState<Record<string, number | null>>({});
  const width = (id: ColumnId) => {
    const l = local[id];
    if (l === null) return COLUMNS.find((c) => c[0] === id)![1];
    return l ?? saved?.[id] ?? COLUMNS.find((c) => c[0] === id)![1];
  };
  const template = COLUMNS.map(([id]) => `${width(id)}px`).join(" ");
  const set = (id: ColumnId, w: number | null) => setLocal((cur) => ({ ...cur, [id]: w === null ? null : clampWidth(w) }));
  const commit = (id: ColumnId, w: number | null) => {
    set(id, w);
    if (!onSave) return;
    const next: Record<string, number> = {};
    for (const [k, v] of Object.entries({ ...saved, ...local, [id]: w === null ? null : clampWidth(w) })) {
      if (typeof v === "number") next[k] = v;
    }
    onSave(next);
  };
  return { template, width, set, commit };
}
type Columns = ReturnType<typeof useColumnWidths>;

/** 表头前的小图标，和 Notion 的属性类型图标一样表示「这是什么类型的列」 */
function Head({
  icon: Icon,
  children,
  right,
  col,
  cols,
}: {
  icon: LucideIcon;
  children: ReactNode;
  right?: boolean;
  col: ColumnId;
  cols: Columns;
}) {
  return (
    <span
      role="columnheader"
      className={cn("relative flex min-w-0 items-center gap-1.5 px-2 py-1.5 text-xs font-normal text-ink-3", right && "justify-end")}
    >
      <Icon size={12} className="shrink-0" />
      <span className="truncate">{children}</span>
      <ResizeHandle col={col} cols={cols} />
    </span>
  );
}

/**
 * 表头右边缘的拖动条（像 Notion）：拖动改列宽，松手保存；双击恢复默认宽度。
 * 键盘：聚焦后左右方向键每次 16px。
 */
function ResizeHandle({ col, cols }: { col: ColumnId; cols: Columns }) {
  const { t } = useLingui();
  const drag = useRef<{ x: number; w: number } | null>(null);
  const [active, setActive] = useState(false);
  const step = 16;
  return (
    <span
      role="separator"
      aria-orientation="vertical"
      aria-label={t`调整列宽`}
      aria-valuenow={cols.width(col)}
      aria-valuemin={MIN_COL}
      aria-valuemax={MAX_COL}
      tabIndex={0}
      title={t`拖动调整列宽，双击恢复默认`}
      onPointerDown={(e) => {
        e.preventDefault();
        e.currentTarget.setPointerCapture(e.pointerId);
        drag.current = { x: e.clientX, w: cols.width(col) };
        setActive(true);
      }}
      onPointerMove={(e) => {
        if (drag.current) cols.set(col, drag.current.w + e.clientX - drag.current.x);
      }}
      onPointerUp={(e) => {
        if (!drag.current) return;
        const w = drag.current.w + e.clientX - drag.current.x;
        drag.current = null;
        setActive(false);
        cols.commit(col, w);
      }}
      onPointerCancel={() => {
        drag.current = null;
        setActive(false);
      }}
      onDoubleClick={() => cols.commit(col, null)}
      onKeyDown={(e) => {
        if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
          e.preventDefault();
          cols.commit(col, cols.width(col) + (e.key === "ArrowRight" ? step : -step));
        }
      }}
      className={cn(
        "absolute inset-y-1 -right-1 z-10 w-2 cursor-col-resize touch-none rounded-sm outline-none",
        "after:absolute after:inset-y-0 after:left-1/2 after:w-px after:-translate-x-1/2 after:transition-colors after:duration-150",
        "hover:after:bg-ink-3 focus-visible:after:bg-accent",
        active && "after:bg-accent hover:after:bg-accent",
      )}
    />
  );
}

/** 像 Notion 的选项标签：中性底色，不用彩虹色（DESIGN.md：颜色只表达含义） */
const TAG = "inline-flex max-w-full items-center rounded-sm bg-fill px-1.5 py-0.5 text-xs text-ink-2";

/** 按人分组时：自己排第一，然后是其他成员、AI，没有负责人的放最后 */
function groupOrder(ctx: Ctx, group: GroupBy): string[] | undefined {
  if (group !== "assignee") return undefined;
  const people = [...ctx.people].sort((a, b) => Number(b.isMe) - Number(a.isMe));
  return [...people.map((p) => p.userId), AI_ASSIGNEE];
}

function Table({ ctx, rows, group }: { ctx: Ctx; rows: Task[]; group: GroupBy }) {
  const groups = groupTasks(rows, group, groupOrder(ctx, group));
  // 分组可以折叠（像 Notion 的 ▼ LYC）
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(new Set());
  const toggle = (key: string) =>
    setCollapsed((c) => {
      const next = new Set(c);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  return (
    <div className="-mx-2 overflow-x-auto pb-6">
      <div role="table" className="min-w-max">
        {/* 不分组时表头只在最上面；分组时每组下面各有一行表头（像 Notion） */}
        {(group === "none" || groups.length === 0) && <HeaderRow cols={ctx.cols} />}
        {groups.map((g) => {
          const shut = collapsed.has(g.key);
          return (
            <div key={g.key} role="rowgroup">
              {group !== "none" && (
                <button
                  type="button"
                  aria-expanded={!shut}
                  onClick={() => toggle(g.key)}
                  className="flex items-center gap-2 px-2 pb-1 pt-5 text-sm"
                >
                  <ChevronDown
                    size={14}
                    className={cn("text-ink-3 transition-transform duration-150 motion-reduce:transition-none", shut && "-rotate-90")}
                  />
                  <span className={cn(TAG, "text-sm font-medium text-ink")}>{groupTitle(ctx, group, g.key, g.tasks[0])}</span>
                  <span className="font-mono text-xs text-ink-3">{g.tasks.length}</span>
                </button>
              )}
              {!shut && group !== "none" && <HeaderRow cols={ctx.cols} />}
              {!shut && g.tasks.map((task) => <TaskRow key={task._id} ctx={ctx} task={task} />)}
              {!shut && <AddRow ctx={ctx} group={group} groupKey={g.key} />}
            </div>
          );
        })}
        {groups.length === 0 && (
          <>
            <p className="px-2 pb-2 pt-6 text-sm text-ink-3">
              <Trans>这个视图里没有任务。</Trans>
            </p>
            <AddRow ctx={ctx} group="none" groupKey="" />
          </>
        )}
      </div>
    </div>
  );
}

/** 一行表头（列名 + 类型图标） */
function HeaderRow({ cols }: { cols: Columns }) {
  return (
    <div role="row" className="grid border-b border-line" style={{ gridTemplateColumns: cols.template }}>
      <Head col="title" cols={cols} icon={Text}><Trans>标题</Trans></Head>
      <Head col="assignee" cols={cols} icon={CircleDot}><Trans>负责人</Trans></Head>
      <Head col="status" cols={cols} icon={Loader}><Trans>状态</Trans></Head>
      <Head col="area" cols={cols} icon={CircleDot}><Trans>领域</Trans></Head>
      <Head col="estimate" cols={cols} icon={Hash} right><Trans>预估</Trans></Head>
      <Head col="actual" cols={cols} icon={Hash} right><Trans>实际</Trans></Head>
      <Head col="deps" cols={cols} icon={ArrowUpRight}><Trans>依赖</Trans></Head>
      <Head col="start" cols={cols} icon={Calendar}><Trans>开始</Trans></Head>
      <Head col="done" cols={cols} icon={Calendar}><Trans>完成</Trans></Head>
      <Head col="due" cols={cols} icon={Calendar}><Trans>截止</Trans></Head>
      <Head col="priority" cols={cols} icon={CircleDot}><Trans>优先级</Trans></Head>
      <Head col="project" cols={cols} icon={ArrowUpRight}><Trans>项目</Trans></Head>
      <Head col="parent" cols={cols} icon={ArrowUpRight}><Trans>上一层</Trans></Head>
      <Head col="children" cols={cols} icon={ArrowUpRight}><Trans>下一层</Trans></Head>
      <Head col="depth" cols={cols} icon={Hash} right><Trans>层级</Trans></Head>
      <Head col="notes" cols={cols} icon={Text}><Trans>备注</Trans></Head>
    </div>
  );
}

/**
 * 每组最下面的「+ 新建」（像 Notion）：点开输入标题，回车建一条，并带上这一组的值
 *（按负责人分组就指派给这个人，按状态 / 优先级分组就用这个状态 / 优先级）。
 * 建在上方筛选的空间里；没筛选时用第一个空间，但如果这个人不在那个空间，就换到他所在的空间（私人任务不能指给 cxuq）。
 */
function AddRow({ ctx, group, groupKey }: { ctx: Ctx; group: GroupBy; groupKey: string }) {
  const { t } = useLingui();
  const [editing, setEditing] = useState(false);
  const [title, setTitle] = useState("");

  const patch: TaskPatch = { status: "pending", ...ctx.defaults };
  if (group === "assignee" && groupKey) patch.assigneeId = groupKey;
  if (group === "status" && groupKey) patch.status = groupKey as Status;
  if (group === "priority" && groupKey) patch.priority = groupKey as Priority;
  let target = (group === "workspace" ? groupKey : ctx.space) ?? ctx.workspaces[0]?._id;
  const person = patch.assigneeId ? ctx.personById.get(patch.assigneeId) : undefined;
  if (person && target && !person.workspaceIds.includes(target)) target = person.workspaceIds[0];

  const submit = () => {
    const value = title.trim();
    setTitle("");
    if (!value || !target) return;
    ctx.run(() => ctx.actions.create(target, value, patch));
  };

  if (!editing) {
    return (
      <button
        type="button"
        onClick={() => setEditing(true)}
        className="flex min-h-9 w-full items-center gap-2 border-b border-line/70 px-2 text-left text-sm text-ink-3 transition-colors duration-150 hover:bg-fill hover:text-ink-2"
      >
        <Plus size={14} />
        <Trans>新建</Trans>
      </button>
    );
  }
  return (
    <div className="flex min-h-9 items-center gap-2 border-b border-line/70 px-2">
      <Plus size={14} className="text-ink-3" />
      <input
        autoFocus
        value={title}
        aria-label={t`新建任务`}
        onChange={(e) => setTitle(e.target.value)}
        onKeyDown={(e) => {
          // 回车建好后留在输入框，可以连续加；Esc 收起
          if (e.key === "Enter" && !e.nativeEvent.isComposing) submit();
          if (e.key === "Escape") {
            setTitle("");
            setEditing(false);
          }
        }}
        onBlur={() => {
          submit();
          setEditing(false);
        }}
        className="min-w-0 flex-1 bg-transparent py-1 text-sm text-ink outline-none"
      />
    </div>
  );
}

function TaskRow({ ctx, task }: { ctx: Ctx; task: Task }) {
  const { t } = useLingui();
  const up = (patch: TaskPatch) => ctx.run(() => ctx.actions.update(task._id, patch));
  const cell = "flex min-h-9 items-center px-2 text-sm";
  return (
    <div
      role="row"
      className="group/row grid border-b border-line/70 transition-colors duration-150 hover:bg-fill"
      style={{ gridTemplateColumns: ctx.cols.template }}
    >
      <div role="cell" className={cell}>
        <TextCell
          value={task.title}
          ariaLabel={t`标题`}
          onSave={(title) => up({ title })}
          // 表格里不放勾选框（LYC 要求，和 Notion 一样），完成看「状态」列；文字不划线，只淡一档（DESIGN.md「完成状态」）
          className={cn("text-ink", task.status === "done" && "text-ink-2", task.status === "cancelled" && "text-ink-3")}
        />
        {ctx.open && (
          <button
            type="button"
            onClick={() => ctx.open!(task._id)}
            aria-label={task.hasNote ? t`打开笔记` : t`打开详情`}
            title={task.hasNote ? t`打开笔记` : t`打开详情`}
            className={cn(
              "grid size-6 shrink-0 place-items-center rounded-sm text-ink-3 transition-opacity duration-150 hover:bg-line/60 hover:text-ink focus-visible:opacity-100",
              // 有笔记时一直显示笔记图标（像 Notion 的页面图标），没有时悬停才出现
              !task.hasNote && "opacity-0 group-hover/row:opacity-100",
            )}
          >
            {task.hasNote ? <FileText size={14} /> : <PanelRightOpen size={14} />}
          </button>
        )}
      </div>
      <div role="cell" className={cell}>
        <AssigneePicker ctx={ctx} task={task} onPick={(assigneeId) => up({ assigneeId })} />
      </div>
      <div role="cell" className={cell}>
        <StatusPicker status={task.status} onPick={(status) => up({ status })} />
      </div>
      <div role="cell" className={cell}>
        {task.area && <span className={cn(TAG, "truncate")}>{task.area.title}</span>}
      </div>
      <div role="cell" className={cn(cell, "justify-end")}>
        <NumberCell value={task.estimatedHours} ariaLabel={t`预估工时`} onSave={(estimatedHours) => up({ estimatedHours })} />
      </div>
      <div role="cell" className={cn(cell, "justify-end")}>
        <NumberCell value={task.actualHours} ariaLabel={t`实际工时`} onSave={(actualHours) => up({ actualHours })} />
      </div>
      <div role="cell" className={cn(cell, "gap-1 overflow-hidden")}>
        <Deps ctx={ctx} task={task} />
      </div>
      <div role="cell" className={cell}>
        <DateCell value={task.startDate} today={ctx.today} ariaLabel={t`开始`} onSave={(startDate) => up({ startDate })} />
      </div>
      <div role="cell" className={cn(cell, "text-ink-3")}>
        {task.completedAt && <RelDate date={dateString(task.completedAt)} today={ctx.today} />}
      </div>
      <div role="cell" className={cell}>
        <DateCell
          value={task.dueDate}
          today={ctx.today}
          ariaLabel={t`截止`}
          overdue={!!task.dueDate && task.dueDate < ctx.today && task.status !== "done" && task.status !== "cancelled"}
          onSave={(dueDate) => up({ dueDate })}
        />
      </div>
      <div role="cell" className={cell}>
        <Picker
          label={task.priority ? <span className={cn("font-mono text-xs", PRIORITY_TEXT[task.priority])}>{task.priority.toUpperCase()}</span> : null}
          ariaLabel={t`优先级`}
          options={[{ value: null, label: tGlobal`无` }, ...PRIORITIES.map((p) => ({ value: p, label: p.toUpperCase() }))]}
          value={task.priority ?? null}
          onPick={(v) => up({ priority: v as Priority | null })}
        />
      </div>
      <div role="cell" className={cn(cell, "text-ink-2")}>
        <span className="truncate">{task.project?.title}</span>
      </div>
      <div role="cell" className={cell}>
        <ParentPicker ctx={ctx} task={task} />
      </div>
      <div role="cell" className={cn(cell, "gap-1 overflow-hidden")}>
        <Children task={task} />
      </div>
      <div role="cell" className={cn(cell, "justify-end font-mono text-xs text-ink-3")}>
        {task.depth}
      </div>
      <div role="cell" className={cell}>
        <TextCell
          value={task.notes ?? ""}
          ariaLabel={t`备注`}
          onSave={(notes) => up({ notes: notes || null })}
          className="text-ink-2"
        />
      </div>
    </div>
  );
}

export function DoneBox({ status, onToggle }: { status: Status; onToggle: () => void }) {
  const { t } = useLingui();
  return (
    <button
      type="button"
      aria-label={status === "done" ? t`标为未完成` : t`标为完成`}
      aria-pressed={status === "done"}
      onClick={onToggle}
      className={cn(
        "grid size-4 shrink-0 place-items-center rounded-sm border transition-colors duration-150 active:scale-95",
        status === "done"
          ? "border-success bg-success text-canvas"
          : status === "in_progress"
            ? "border-accent"
            : status === "blocked"
              ? "border-danger"
              : "border-ink-3 hover:border-ink-2",
      )}
    >
      {status === "done" && <Check size={12} strokeWidth={3} />}
    </button>
  );
}

/** 单行文字：本地草稿，回车或失焦保存，Esc 放弃 */
function TextCell({
  value,
  onSave,
  ariaLabel,
  className,
}: {
  value: string;
  onSave: (v: string) => void;
  ariaLabel: string;
  className?: string;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const save = () => {
    if (draft !== null && draft.trim() !== value) onSave(draft.trim());
    setDraft(null);
  };
  return (
    <input
      value={draft ?? value}
      aria-label={ariaLabel}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={save}
      onKeyDown={(e) => {
        if (e.key === "Enter" && !e.nativeEvent.isComposing) e.currentTarget.blur();
        if (e.key === "Escape") {
          setDraft(null);
          setTimeout(() => (e.target as HTMLInputElement).blur());
        }
      }}
      className={cn("min-w-0 flex-1 truncate bg-transparent py-1 outline-none", className)}
    />
  );
}

function NumberCell({
  value,
  onSave,
  ariaLabel,
}: {
  value: number | undefined;
  onSave: (v: number | null) => void;
  ariaLabel: string;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const save = () => {
    if (draft !== null) {
      const n = draft.trim() === "" ? null : Number(draft);
      if (n === null || (Number.isFinite(n) && n >= 0)) {
        if ((n ?? undefined) !== value) onSave(n);
      }
    }
    setDraft(null);
  };
  return (
    <input
      inputMode="decimal"
      value={draft ?? (value === undefined ? "" : String(value))}
      aria-label={ariaLabel}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={save}
      onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
      className="w-full bg-transparent py-1 text-right font-mono text-xs text-ink-2 outline-none"
    />
  );
}

/** 日期：平时显示相对日期，点开是系统日期选择器 */
function DateCell({
  value,
  today,
  onSave,
  ariaLabel,
  overdue,
}: {
  value: string | undefined;
  today: string;
  onSave: (v: string | null) => void;
  ariaLabel: string;
  overdue?: boolean;
}) {
  const [editing, setEditing] = useState(false);
  if (editing) {
    return (
      <input
        type="date"
        autoFocus
        defaultValue={value}
        aria-label={ariaLabel}
        onBlur={(e) => {
          setEditing(false);
          const v = e.target.value || null;
          if ((v ?? undefined) !== value) onSave(v);
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter") e.currentTarget.blur();
          if (e.key === "Escape") setEditing(false);
        }}
        className="w-full bg-transparent text-xs text-ink outline-none"
      />
    );
  }
  return (
    <button
      type="button"
      aria-label={ariaLabel}
      onClick={() => setEditing(true)}
      className={cn(
        "h-7 w-full rounded-sm text-left text-sm transition-colors duration-150",
        overdue ? "text-danger" : "text-ink-2",
        !value && "opacity-0 group-hover/row:opacity-100",
      )}
    >
      {value ? <RelDate date={value} today={today} /> : <span className="text-ink-3">—</span>}
    </button>
  );
}

type Option = { value: string | null; label: ReactNode };

/** 通用的单选下拉（状态、负责人、优先级、空间） */
function Picker({
  label,
  ariaLabel,
  options,
  value,
  onPick,
  align = "left",
  className = "w-full",
}: {
  label: ReactNode;
  ariaLabel: string;
  options: Option[];
  value: string | null;
  onPick: (v: string | null) => void;
  align?: "left" | "right";
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  return (
    <div className={cn("relative", className)}>
      <button
        type="button"
        aria-label={ariaLabel}
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className="flex h-7 w-full items-center rounded-sm text-left text-sm text-ink-2 transition-colors duration-150 hover:text-ink"
      >
        {label ?? <span className="text-ink-3 opacity-0 group-hover/row:opacity-100">—</span>}
      </button>
      {open && (
        <Popover onClose={() => setOpen(false)} align={align}>
          {options.map((o) => (
            <button
              key={o.value ?? "none"}
              type="button"
              role="menuitem"
              className={MENU_ITEM}
              onClick={() => {
                setOpen(false);
                if (o.value !== value) onPick(o.value);
              }}
            >
              {o.label}
              {o.value === value && <Check size={12} />}
            </button>
          ))}
        </Popover>
      )}
    </div>
  );
}

type ViewTabActions = {
  rename: (name: string) => void;
  edit: () => void;
  duplicate: () => void;
  remove: () => void;
};

/**
 * 命名视图的标签。像 Notion：点已选中的标签（或右键）弹出菜单，可以改名、编辑、复制、删除。
 */
function ViewTab({
  view,
  active,
  onSelect,
  actions,
}: {
  view: SavedView;
  active: boolean;
  onSelect: () => void;
  actions?: ViewTabActions | false;
}) {
  const { t } = useLingui();
  const [menu, setMenu] = useState(false);
  const [name, setName] = useState(view.name);
  const close = () => {
    const next = name.trim().slice(0, 60);
    if (actions && next && next !== view.name) actions.rename(next);
    setMenu(false);
  };
  const open = () => {
    setName(view.name);
    setMenu(true);
  };
  const run = (fn: () => void) => () => {
    setMenu(false);
    fn();
  };
  return (
    <div className="relative">
      <button
        type="button"
        aria-pressed={active}
        aria-haspopup={actions ? "menu" : undefined}
        aria-expanded={actions ? menu : undefined}
        title={actions && active ? t`再点一次：改名、复制、删除` : undefined}
        onClick={() => {
          if (!active) onSelect();
          else if (actions && menu) close();
          else if (actions) open();
        }}
        onContextMenu={(e) => {
          if (!actions) return;
          e.preventDefault();
          onSelect();
          open();
        }}
        className={cn(
          "inline-flex max-w-40 items-center gap-1 rounded-sm px-2.5 py-1 text-sm transition-colors duration-150",
          active ? "bg-fill text-ink" : "text-ink-3 hover:text-ink",
        )}
      >
        <span className="truncate">{view.name || t`未命名视图`}</span>
        {active && actions && <ChevronDown size={12} className="shrink-0 text-ink-3" />}
      </button>
      {menu && actions && (
        <Popover onClose={close}>
          <input
            autoFocus
            value={name}
            aria-label={t`视图名称`}
            onChange={(e) => setName(e.target.value.slice(0, 60))}
            onFocus={(e) => e.target.select()}
            onKeyDown={(e) => {
              if (e.key === "Enter") close();
            }}
            className="mb-1 w-full rounded-sm border border-line bg-canvas px-2 py-1 text-sm text-ink outline-none focus:border-accent"
          />
          <button type="button" role="menuitem" className={MENU_ITEM} onClick={run(actions.edit)}>
            <Trans>编辑视图</Trans>
            <SlidersHorizontal size={12} className="text-ink-3" />
          </button>
          <button type="button" role="menuitem" className={MENU_ITEM} onClick={run(actions.duplicate)}>
            <Trans>复制视图</Trans>
            <Copy size={12} className="text-ink-3" />
          </button>
          <div className="my-1 h-px bg-line" />
          <button type="button" role="menuitem" className={cn(MENU_ITEM, "hover:text-danger")} onClick={run(actions.remove)}>
            <Trans>删除视图</Trans>
            <Trash2 size={12} />
          </button>
        </Popover>
      )}
    </div>
  );
}

const MENU_ITEM =
  "flex w-full items-center justify-between gap-3 rounded-sm px-2 py-1 text-left text-sm text-ink-2 transition-colors duration-150 hover:bg-line/60 hover:text-ink";

function Popover({ children, onClose, align = "left" }: { children: ReactNode; onClose: () => void; align?: "left" | "right" }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) onClose();
    };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [onClose]);
  return (
    <div
      ref={ref}
      role="menu"
      className={cn(
        "absolute top-8 z-20 max-h-72 w-52 overflow-y-auto rounded-md bg-raised p-1 shadow-pop",
        align === "right" ? "right-0" : "left-0",
      )}
    >
      {children}
    </div>
  );
}

function StatusChip({ status, tag }: { status: Status; tag?: boolean }) {
  return (
    <span className={tag ? cn(TAG, "gap-1.5") : "inline-flex items-center gap-1.5 text-sm text-ink-2"}>
      <span className={cn("size-2 rounded-full", STATUS_DOT[status])} />
      {statusLabel(status)}
    </span>
  );
}

function StatusPicker({ status, onPick }: { status: Status; onPick: (s: Status) => void }) {
  const { t } = useLingui();
  return (
    <Picker
      label={<StatusChip status={status} tag />}
      ariaLabel={t`状态`}
      options={STATUS_ORDER.map((s) => ({ value: s, label: <StatusChip status={s} /> }))}
      value={status}
      onPick={(v) => v && onPick(v as Status)}
    />
  );
}

/** 只列出任务所在空间的成员 + AI（私人任务不能指派给不在私人空间的人，服务端也会拦） */
function AssigneePicker({ ctx, task, onPick }: { ctx: Ctx; task: Task; onPick: (v: string | null) => void }) {
  const { t } = useLingui();
  const options: Option[] = [
    { value: null, label: tGlobal`没有负责人` },
    ...ctx.people
      .filter((p) => p.workspaceIds.includes(task.workspaceId))
      .map((p) => ({ value: p.userId, label: p.name })),
    { value: AI_ASSIGNEE, label: "AI" },
  ];
  return (
    <Picker
      label={task.assigneeId ? <span className={cn(TAG, "truncate")}>{assigneeName(ctx, task.assigneeId)}</span> : null}
      ariaLabel={t`负责人`}
      options={options}
      value={task.assigneeId ?? null}
      onPick={onPick}
    />
  );
}

/** 依赖：显示这个任务在等的任务（没完成的用 warning 点标出），可以加和删 */
function Deps({ ctx, task }: { ctx: Ctx; task: Task }) {
  const { t } = useLingui();
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const taken = new Set([task._id, ...task.dependsOn.map((d) => d._id)]);
  const candidates = ctx.tasks
    .filter((x) => !taken.has(x._id) && x.title.toLowerCase().includes(q.toLowerCase()))
    .slice(0, 8);
  return (
    <>
      {task.dependsOn.map((d) => {
        const done = d.status === "done" || d.status === "cancelled";
        return (
          <span key={d._id} className="group/dep inline-flex max-w-40 items-center gap-1 rounded-sm bg-fill px-1.5 py-0.5 text-xs text-ink-2">
            {!done && <span className="size-1.5 shrink-0 rounded-full bg-warning" />}
            <span className="truncate">{d.title}</span>
            <button
              type="button"
              aria-label={t`去掉依赖`}
              onClick={() => d.linkId && ctx.run(() => ctx.actions.removeDependency(d.linkId!))}
              className="hidden text-ink-3 hover:text-ink group-hover/dep:inline"
            >
              <X size={10} />
            </button>
          </span>
        );
      })}
      <div className="relative">
        <button
          type="button"
          aria-label={t`加依赖`}
          aria-expanded={open}
          onClick={() => setOpen((v) => !v)}
          className="grid size-5 place-items-center rounded-sm text-ink-3 opacity-0 transition-opacity duration-150 hover:text-ink group-hover/row:opacity-100"
        >
          <Plus size={12} />
        </button>
        {open && (
          <Popover onClose={() => setOpen(false)}>
            <input
              autoFocus
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder={t`搜索要等的任务`}
              className="mb-1 w-full rounded-sm bg-fill px-2 py-1 text-sm text-ink outline-none placeholder:text-ink-3"
            />
            {candidates.map((c) => (
              <button
                key={c._id}
                type="button"
                role="menuitem"
                className={MENU_ITEM}
                onClick={() => {
                  setOpen(false);
                  setQ("");
                  ctx.run(() => ctx.actions.addDependency(task._id, c._id));
                }}
              >
                <span className="truncate">{c.title}</span>
              </button>
            ))}
            {candidates.length === 0 && (
              <p className="px-2 py-1 text-xs text-ink-3">
                <Trans>没有找到</Trans>
              </p>
            )}
          </Popover>
        )}
      </div>
    </>
  );
}

/** 上一层：直接父节点。点开可以换到同一个空间里的任意节点下面（连同子孙一起移动） */
function ParentPicker({ ctx, task }: { ctx: Ctx; task: Task }) {
  const { t } = useLingui();
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const [options, setOptions] = useState<NodeOption[] | null>(null);
  useEffect(() => {
    if (!open) return;
    let alive = true;
    ctx.actions.parentOptions(task.workspaceId).then(
      (o) => alive && setOptions(o),
      () => alive && setOptions([]),
    );
    return () => {
      alive = false;
    };
  }, [open, ctx.actions, task.workspaceId]);
  // 不能挂到自己或自己的子孙下面
  const candidates = (options ?? [])
    .filter((o) => o._id !== task._id && !o.ancestorIds.includes(task._id))
    .filter((o) => o.title.toLowerCase().includes(q.toLowerCase()))
    .slice(0, 30);
  const close = () => {
    setOpen(false);
    setQ("");
  };
  return (
    <div className="relative w-full min-w-0">
      <button
        type="button"
        aria-label={t`上一层`}
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        title={task.parent?.title}
        className="flex h-7 w-full min-w-0 items-center rounded-sm text-left text-sm text-ink-2 transition-colors duration-150 hover:text-ink"
      >
        {task.parent ? (
          <span className="truncate">{task.parent.title}</span>
        ) : (
          <span className="text-ink-3 opacity-0 group-hover/row:opacity-100">—</span>
        )}
      </button>
      {open && (
        <Popover onClose={close}>
          <input
            autoFocus
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder={t`搜索要挂到哪个节点下面`}
            className="mb-1 w-full rounded-sm bg-fill px-2 py-1 text-sm text-ink outline-none placeholder:text-ink-3"
          />
          {options === null ? (
            <p className="px-2 py-1 text-xs text-ink-3">
              <Trans>正在加载…</Trans>
            </p>
          ) : candidates.length === 0 ? (
            <p className="px-2 py-1 text-xs text-ink-3">
              <Trans>没有找到</Trans>
            </p>
          ) : (
            candidates.map((c) => (
              <button
                key={c._id}
                type="button"
                role="menuitem"
                className={MENU_ITEM}
                onClick={() => {
                  close();
                  if (c._id !== task.parent?._id) ctx.run(() => ctx.actions.move(task._id, c._id));
                }}
              >
                <span className="flex min-w-0 items-baseline gap-2">
                  <span className="shrink-0 font-mono text-xs text-ink-3">{c.depth}</span>
                  <span className="truncate">{c.title}</span>
                </span>
                {c._id === task.parent?._id && <Check size={12} className="shrink-0" />}
              </button>
            ))
          )}
        </Popover>
      )}
    </div>
  );
}

/** 下一层：直接子节点（子任务、要点等），最多显示三个，其余显示数量 */
function Children({ task }: { task: Task }) {
  const shown = task.children.slice(0, 3);
  const more = task.children.length - shown.length;
  return (
    <>
      {shown.map((c) => {
        const done = c.status === "done" || c.status === "cancelled";
        return (
          <span
            key={c._id}
            title={c.title}
            className={cn(
              "inline-flex max-w-32 items-center rounded-sm bg-fill px-1.5 py-0.5 text-xs",
              done ? "text-ink-3" : "text-ink-2",
            )}
          >
            <span className="truncate">{c.title}</span>
          </span>
        );
      })}
      {more > 0 && <span className="shrink-0 font-mono text-xs text-ink-3">+{more}</span>}
    </>
  );
}

/** 看板：按人分列，每列里按状态分段；拖动卡片换负责人 / 换状态 */
function Board({ ctx, rows, group }: { ctx: Ctx; rows: Task[]; group: GroupBy }) {
  const columns = groupTasks(rows, group, groupOrder(ctx, group));
  const [dragId, setDragId] = useState<string | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const drop = (colKey: string, status: Status) => {
    const task = rows.find((r) => r._id === dragId);
    setDragId(null);
    setOver(null);
    if (!task) return;
    const patch: TaskPatch = {};
    if (task.status !== status) patch.status = status;
    if (group === "assignee" && groupKey(task, group) !== colKey) patch.assigneeId = colKey || null;
    if (Object.keys(patch).length) ctx.run(() => ctx.actions.update(task._id, patch));
  };
  const lanes: Status[] = ["in_progress", "blocked", "pending", "backlog"];
  return (
    <div className="-mx-2 flex gap-4 overflow-x-auto px-2 pb-6">
      {columns.map((col) => (
        <section key={col.key} className="w-72 shrink-0">
          <header className="flex items-baseline gap-2 px-1 pb-2 pt-1 text-sm">
            <span className="font-medium text-ink">{groupTitle(ctx, group, col.key, col.tasks[0])}</span>
            <span className="font-mono text-xs text-ink-3">{col.tasks.length}</span>
          </header>
          {lanes.map((status) => {
            const cards = col.tasks.filter((t) => t.status === status);
            const id = `${col.key}:${status}`;
            if (cards.length === 0 && !dragId) return null;
            return (
              <div
                key={status}
                onDragOver={(e) => {
                  e.preventDefault();
                  setOver(id);
                }}
                onDragLeave={() => setOver((o) => (o === id ? null : o))}
                onDrop={() => drop(col.key, status)}
                className={cn(
                  "mb-3 rounded-md p-1 transition-colors duration-150",
                  over === id && "bg-fill",
                )}
              >
                <p className="px-1 pb-1">
                  <StatusChip status={status} />
                </p>
                <div className="space-y-1.5">
                  {cards.map((task) => (
                    <Card key={task._id} ctx={ctx} task={task} dragging={dragId === task._id} onDrag={setDragId} />
                  ))}
                </div>
              </div>
            );
          })}
          <AddRow ctx={ctx} group={group} groupKey={col.key} />
        </section>
      ))}
    </div>
  );
}

function Card({
  ctx,
  task,
  dragging,
  onDrag,
}: {
  ctx: Ctx;
  task: Task;
  dragging: boolean;
  onDrag: (id: string | null) => void;
}) {
  const est = task.estimatedHours;
  const deps = task.openDeps;
  return (
    <article
      draggable
      onDragStart={(e) => {
        e.dataTransfer.effectAllowed = "move";
        onDrag(task._id);
      }}
      onDragEnd={() => onDrag(null)}
      className={cn(
        "cursor-grab rounded-md border border-line bg-canvas px-3 py-2 transition-[opacity,border-color] duration-150 hover:border-ink-3 active:cursor-grabbing",
        dragging && "opacity-40",
      )}
    >
      <p className="text-sm leading-5 text-ink">{task.title}</p>
      <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-ink-3">
        {ctx.multiSpace && <span className="rounded-sm bg-fill px-1.5 py-0.5 text-ink-2">{ctx.wsName[task.workspaceId]}</span>}
        {task.priority && <span className={cn("font-mono", PRIORITY_TEXT[task.priority])}>{task.priority.toUpperCase()}</span>}
        {est !== undefined && (
          <span className="font-mono">
            <Trans>{est} 小时</Trans>
          </span>
        )}
        {deps > 0 && (
          <span className="inline-flex items-center gap-1">
            <span className="size-1.5 rounded-full bg-warning" />
            <Trans>等 {deps} 项</Trans>
          </span>
        )}
        {task.dueDate && (
          <span className={cn(task.dueDate < ctx.today && "text-danger")}>
            <RelDate date={task.dueDate} today={ctx.today} />
          </span>
        )}
      </div>
    </article>
  );
}
