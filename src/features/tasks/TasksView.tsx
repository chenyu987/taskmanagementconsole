import { t as tGlobal } from "@lingui/core/macro";
import { isEnterKey } from "@/lib/keys";
import { Trans, useLingui } from "@lingui/react/macro";
import {
  ArrowDown,
  ArrowLeftToLine,
  ArrowRightToLine,
  ArrowUp,
  ArrowUpRight,
  Calendar,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  CircleChevronDown,
  CircleDot,
  Copy,
  Ellipsis,
  Eye,
  EyeOff,
  FileText,
  GripVertical,
  Hash,
  Link as LinkIcon,
  List,
  ListFilter,
  ListTree,
  Loader,
  Minus,
  PanelRightOpen,
  Pin,
  PinOff,
  Plus,
  RotateCcw,
  BookmarkPlus,
  Rows3,
  Undo2,
  Settings2,
  Sigma,
  SlidersHorizontal,
  SquareCheck,
  Text,
  Trash2,
  User,
  X,
  Repeat,
  type LucideIcon,
} from "lucide-react";
import {
  autoOptionColor,
  optionColorLabel,
  GRAY_TAG,
  isOptionColor,
  OPTION_COLOR_TAG,
  OPTION_COLORS,
  optionTag,
  STATUS_GROUP_TAG,
  STATUS_TAG,
  tagColor,
  type OptionColor,
} from "./tagColor";
import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from "react";
import { OverflowTooltip } from "@/components/OverflowTooltip";
import { SpaceMark, SpaceMarkContext } from "@/components/SpaceMark";
import { isTemp } from "@/lib/tempIds";
import {
  defaultStatusOpts,
  GROUP_BASE,
  isCustomStatus,
  newStatusId,
  STATUS_GROUP_OF,
  statusKeyOf,
  statusPatchFor,
  statusRankOf,
  type SpaceStatuses,
  type StatusOpt,
} from "./statusOptions";
import { outlineErrorText } from "@/features/outline/OutlineView";
import { errorCode } from "@/lib/errorCode";
import { isNarrow, isTouch } from "@/lib/touch";
import { cn } from "@/lib/utils";
import {
  AI_ASSIGNEE,
  PRESETS,
  PRIORITIES,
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
import {
  descendantIds,
  isSubItem,
  nestRows,
  STATUS_ORDER,
  type NestedRow,
  type Preset,
  type PresetEnv,
} from "./model";
import {
  defaultRule,
  SortEditor,
  useFilterChoices,
  ViewEditor,
} from "./ViewEditor";
import { FilterBar, ViewControls, type BarOpen } from "./FilterBar";
import { BulkBar } from "./BulkBar";
import {
  DECIMAL_CHOICES,
  defaultDivideBy,
  fillFraction,
  formatNumber,
  NUMBER_STYLES,
  normalizeNumberFormat,
  type NumberDisplay,
  type NumberFormat,
  type NumberStyle,
} from "./numberFormat";
import { Timeline } from "./Timeline";
import { Calendar as CalendarView } from "./Calendar";
import { LogToCalendar } from "./LogToCalendar";
import {
  COLUMN_FILTER,
  COLUMN_GROUP,
  COLUMN_IDS,
  COLUMN_SORT,
  calcFns,
  calculate,
  DEFAULT_HIDDEN,
  defaultLayout,
  hiddenColumns,
  insertColumn,
  orderColumns,
  normalizeLayouts,
  sortFirst,
  type BuiltinColumn,
  type CalcFn,
  type ColumnId,
  type Layouts,
  type SubItems,
  type ViewLayout,
  FORMAT_COLUMNS,
} from "./layout";
import {
  GROUPABLE,
  PROPERTY_TYPES,
  STATUS_GROUPS,
  isPropKey,
  newOptionId,
  orderedStatus,
  propIdOf,
  propKey,
  readProp,
  type PropDefs,
  type PropertyDef,
  type PropertyType,
  type PropOption,
  type StatusGroup,
} from "./properties";
import { loadUndoHistory, saveUndoHistory, UNDO_MAX } from "@/lib/undoHistory";
import { inSpaces, useCurrentSpaces } from "@/lib/currentSpace";
import { RepeatMark, RepeatPicker } from "./RepeatPicker";
import { onOpenNode, takePendingOpen } from "@/lib/openNode";
import { navigate } from "@/lib/useHashRoute";
import { slideIn, useSwipeNav } from "@/lib/useSwipeNav";
import { MENU_ITEM, Popover } from "./Popover";
import { SpacePicker } from "./SpacePicker";
import {
  applySavedView,
  isGroup,
  newView,
  normalizeViews,
  resolveDay,
  sortByRules,
  type FilterField,
  type FilterGroup,
  type FilterRule,
  type SavedView,
  type SortRule,
} from "./views";

export type TaskPatch = {
  title?: string;
  status?: Status | null;
  /** 新加的状态（「待验证」，statusOptions.ts）：同时带上 status = 它挂的内置状态；只改 status 时服务器会去掉原来的 */
  statusOption?: string | null;
  assigneeId?: string | null;
  priority?: Priority | null;
  startDate?: string | null;
  dueDate?: string | null;
  estimatedHours?: number | null;
  actualHours?: number | null;
  notes?: string | null;
  /** 已写入日历（Notion 的 Logged） */
  logged?: boolean;
  /** 重复任务："1,3,5"（0 = 周日），null = 不重复（RepeatPicker.tsx） */
  repeat?: string | null;
};

/** 表格 / 看板的全部写操作。真数据页接 Convex，示例页接内存实现。失败时抛带 code 的错误。 */
export type TasksActions = {
  update: (id: string, patch: TaskPatch) => Promise<void>;
  /** 新建任务，返回新任务的 id（用来接着填自定义属性）；parentId 不传 = 建在空间根下面 */
  /** props：这个新任务要填的自定义属性值，只用来在服务器确认前先显示（真正写入还是 setProp） */
  create: (
    workspaceId: string,
    title: string,
    patch: TaskPatch,
    parentId?: string,
    props?: Record<string, unknown>,
  ) => Promise<string | null | void>;
  addDependency: (fromId: string, toId: string) => Promise<void>;
  /** 删掉一条连线（依赖或「同时服务于」，convex/links.ts 的 remove） */
  removeDependency: (linkId: string) => Promise<void>;
  /** 加一条「同时服务于」：from 成为 to 的另一个上一层（to 是 from 的另一个下一层）；不传就不能加 */
  addServes?: (fromId: string, toId: string) => Promise<void>;
  /** 改「上一层」= 把任务（连同子孙）移到另一个节点下面，只能在同一个空间里 */
  move: (id: string, parentId: string) => Promise<void>;
  /** 换空间：把任务（连同子孙）移到另一个空间的根下面；不传就不能换空间 */
  changeWorkspace?: (id: string, workspaceId: string) => Promise<void>;
  /** 「上一层」的候选节点（任务所在空间里的全部节点） */
  parentOptions: (workspaceId: string) => Promise<NodeOption[]>;
  /** 设置任务的领域（整份列表，convex/areas.ts） */
  setAreas?: (id: string, areaIds: string[]) => Promise<void>;
  /** 在空间根下面新建一个领域，返回新领域的 id */
  createArea?: (workspaceId: string, title: string) => Promise<string | null>;
  /** 领域选项的「⋯」菜单（像 Notion）：改名、改颜色（null = 恢复自动的颜色），convex/areas.ts 的 update */
  updateArea?: (id: string, patch: AreaPatch) => Promise<void>;
  /** 拖动排序：一个空间里领域的新顺序 */
  reorderAreas?: (workspaceId: string, ids: string[]) => Promise<void>;
  /** 删除领域：只删这个领域节点，下面的内容上移一层（nodes.remove 的 lift）；返回上移了的子节点（撤销时挪回去） */
  removeArea?: (id: string) => Promise<string[]>;
  restoreArea?: (id: string, lifted: string[]) => Promise<void>;
  /** 保存一个空间的整份状态列表（改名、颜色、隐藏、新加、删除、排序，convex/statuses.ts）；不传 = 状态不能编辑 */
  saveStatuses?: (workspaceId: string, options: StatusOpt[]) => Promise<void>;
  /** 自定义属性（convex/properties.ts）；不传就不能加 / 改属性 */
  setProp?: (
    nodeId: string,
    propertyId: string,
    value: unknown,
  ) => Promise<void>;
  createProperty?: (
    workspaceId: string,
    name: string,
    type: PropertyType,
  ) => Promise<string>;
  updateProperty?: (id: string, patch: PropPatch) => Promise<void>;
  duplicateProperty?: (id: string, name: string) => Promise<string>;
  removeProperty?: (id: string) => Promise<void>;
  restoreProperty?: (id: string) => Promise<void>;
  /** 删除任务（连同下面的子节点进回收站，convex/nodes.ts 的 remove）和撤销删除；不传 = 批量工具条里没有删除 */
  remove?: (id: string) => Promise<void>;
  restore?: (id: string) => Promise<void>;
};

/** 详情抽屉里的标题和属性（和表格同一套编辑器） */
export type DetailPanel = {
  title: ReactNode;
  properties: ReactNode;
  /** 删除这个任务（进回收站，可以撤销）；不传 = 不能删 */
  onDelete?: () => void;
};

/** 可选的领域（读者各空间里 type = area 的节点） */
export type AreaOption = {
  _id: string;
  title: string;
  workspaceId: string;
  color?: string;
};
/** 改领域选项：名字、颜色（null = 恢复按 id 算的颜色） */
export type AreaPatch = { title?: string; color?: OptionColor | null };

export type Workspace = {
  _id: string;
  name: string;
  icon?: string;
  color?: string;
};

/** 一笔可以撤销的操作 */
/** 改自定义属性：名字 / 类型 / 选项 / 数字的显示格式（null = 恢复默认） */
export type PropPatch = {
  name?: string;
  type?: PropertyType;
  options?: PropOption[];
  numberFormat?: NumberFormat | null;
};
/** 怎么改回去：都是可以存进 localStorage 的数据（刷新页面后还能撤销） */
type UndoAction =
  | { kind: "layouts"; prev: Layouts }
  | { kind: "views"; prev: SavedView[]; activate?: string }
  | { kind: "names"; prev: Record<string, string> }
  | { kind: "propUpdate"; id: string; patch: PropPatch }
  | { kind: "propRestore"; id: string }
  /** 撤销插入 / 复制属性：删掉新属性，列设置改回去 */
  | { kind: "propRemove"; id: string; layouts: Layouts }
  /** 撤销批量修改：每个任务改回原来的值 */
  | { kind: "taskPatch"; items: { id: string; patch: TaskPatch }[] }
  | { kind: "taskAreas"; items: { id: string; areaIds: string[] }[] }
  /** 撤销换空间：移回原来的空间 */
  | { kind: "taskWorkspace"; id: string; prevWorkspaceId: string }
  /** 撤销批量删除：按顺序恢复（上层的先恢复） */
  | { kind: "taskRestore"; ids: string[] }
  /** 领域选项：改回原来的名字 / 颜色、原来的顺序；撤销删除 = 恢复领域，再把上移了的内容挪回去 */
  | { kind: "areaUpdate"; id: string; patch: AreaPatch }
  | { kind: "areaOrder"; workspaceId: string; ids: string[] }
  | { kind: "areaRestore"; id: string; lifted: string[] }
  /** 状态列表改回原来的样子 */
  | {
      kind: "statusOptions";
      items: { workspaceId: string; prev: StatusOpt[] }[];
    };
type UndoEntry = { id: string; at: number; label: string; action: UndoAction };
let undoSeq = 0;
function makeUndoEntry(label: string, action: UndoAction): UndoEntry {
  const now = Date.now();
  return { id: `${now.toString(36)}-${++undoSeq}`, at: now, label, action };
}
/** layouts 里不属于任何视图的键：所有视图都不显示的列（删除的内置属性） */
const ALL_VIEWS = "*";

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

export const PRIORITY_TEXT: Record<Priority, string> = {
  p0: "text-danger",
  p1: "text-warning",
  p2: "text-ink-3",
};

function presetLabel(id: PresetId) {
  switch (id) {
    case "all":
      return tGlobal`全部任务`;
    case "today":
      return tGlobal`今天要做`;
    case "board":
      return tGlobal`按人看板`;
    case "timeline":
      return tGlobal`时间线`;
    case "calendar":
      return tGlobal`日历`;
    case "unlogged":
      return tGlobal`待写日历`;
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
      return tGlobal`不能连到它自己。`;
    case "CYCLE":
      return tGlobal`不能这样连：会形成循环依赖，几个任务互相等待。`;
    case "TOO_LONG":
      return tGlobal`内容太长了。`;
    case "INVALID_AREA":
      return tGlobal`只能选领域类型的节点。`;
    case "INVALID_VALUE":
      return tGlobal`这个值不符合属性的类型。`;
    case "INVALID_NAME":
      return tGlobal`名字不能为空，也不能超过 60 个字。`;
    case "OFFLINE":
      return tGlobal`离线时不能修改。`;
    case "CROSS_WORKSPACE":
    case "CONTAINS_WORKSPACE":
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
  const d = new Date(
    Date.UTC(
      +r.date.slice(0, 4),
      +r.date.slice(5, 7) - 1,
      +r.date.slice(8, 10),
    ),
  );
  const zh = i18n.locale.startsWith("zh");
  return (
    <>
      {d.toLocaleDateString(zh ? "zh-CN" : "en-US", {
        month: zh ? "long" : "short",
        day: "numeric",
        timeZone: "UTC",
      })}
    </>
  );
}

/** 本机记住上次打开的视图：预设视图的 id，或 "saved:<命名视图 id>" */
const PRESET_KEY = "tasks.preset";
function loadActive(): string {
  try {
    const v = localStorage.getItem(PRESET_KEY);
    if (v && (PRESETS.some((p) => p.id === v) || v.startsWith("saved:")))
      return v;
  } catch {
    /* 隐私模式等读不到本地存储时用默认视图 */
  }
  return "all";
}

/** 这个视图显示的行：命名视图按它的筛选和排序；预设视图按预设（排序可以被覆盖）；「只看上层」藏起子任务 */
function viewRows(
  tasks: Task[] | undefined,
  saved: SavedView | undefined,
  preset: Preset,
  spaces: string[],
  today: string,
  sort: SortRule[] | undefined,
  subItems: SubItems | undefined,
  defs: PropDefs,
  presetEnv: PresetEnv,
): Task[] {
  if (!tasks) return [];
  const shown = saved
    ? applySavedView(tasks, saved, spaces, today, defs)
    : sort
      ? sortByRules(applyPreset(tasks, preset, spaces, presetEnv), sort, defs)
      : applyPreset(tasks, preset, spaces, presetEnv);
  // 「只看上层」：上一层也是任务的（子任务）不列出来
  if (subItems !== "parents") return shown;
  const ids = new Set(tasks.map((x) => x._id));
  return shown.filter((x) => !isSubItem(x, ids));
}

/** 视图标签：选中的下面一道深色线（像 Notion），其他是浅色文字 */
function tabClass(active: boolean) {
  return cn(
    "border-b-2 px-2.5 pb-2 pt-1 text-sm transition-colors duration-150",
    active
      ? "border-ink text-ink"
      : "border-transparent text-ink-3 hover:text-ink",
  );
}

/** 工具栏右边的小图标按钮 */
const ICON_BTN =
  "inline-flex size-7 items-center justify-center rounded-sm text-ink-3 transition-colors duration-150 hover:bg-fill hover:text-ink";

/** 预设视图的筛选换成命名视图的条件（从预设视图点「筛选」时新建的视图用；「依赖」视图里「有依赖」这一条没法表达，只保留未完成） */
function presetRules(id: PresetId): FilterRule[] {
  const open: FilterRule[] = [
    { field: "status", op: "isNot", value: "done" },
    { field: "status", op: "isNot", value: "cancelled" },
  ];
  switch (id) {
    case "all":
      return [];
    case "today":
      // 「今天要做」的规则（逾期 / 今天到期 / 已开始 / 进行中 / 今天完成）写不成筛选条件，存成命名视图时从未完成的开始
      return open;
    case "ai":
      return [{ field: "assignee", op: "is", value: AI_ASSIGNEE }, ...open];
    case "done":
    case "unlogged":
      // 「还没写进日历」写不成筛选条件，存成命名视图时只带「已完成」
      return [{ field: "status", op: "is", value: "done" }];
    case "calendar":
      return [];
    case "board":
    case "timeline":
    case "deps":
      return open;
  }
}

/** 工具栏上的「子任务」（像 Notion 的 Sub-items）：平铺 / 嵌套（折叠在上一层下面）/ 只看上层 */
function SubItemsPicker({
  value,
  onPick,
}: {
  value: SubItems | undefined;
  onPick: (v: SubItems | undefined) => void;
}) {
  const { t } = useLingui();
  const [open, setOpen] = useState(false);
  const options: [SubItems | undefined, string][] = [
    [undefined, t`平铺：子任务和上一层一样列出来`],
    ["nested", t`嵌套：折叠在上一层下面`],
    ["parents", t`只看上层：藏起子任务`],
  ];
  return (
    <div className="relative">
      <button
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        aria-label={t`子任务`}
        title={t`子任务`}
        className={cn(ICON_BTN, value && "text-ink")}
      >
        <ListTree size={14} />
      </button>
      {open && (
        <Popover onClose={() => setOpen(false)} align="right" wide>
          <p className="px-2 pb-1 pt-0.5 text-xs text-ink-3">
            <Trans>子任务</Trans>
          </p>
          {options.map(([v, label]) => (
            <button
              key={v ?? "flat"}
              type="button"
              role="menuitemradio"
              aria-checked={value === v}
              className={MENU_ITEM}
              onClick={() => {
                setOpen(false);
                if (v !== value) onPick(v);
              }}
            >
              <span className="truncate">{label}</span>
              {value === v && <Check size={12} className="shrink-0" />}
            </button>
          ))}
        </Popover>
      )}
    </div>
  );
}

/** 命名视图里「全部满足」的自定义属性「是」条件：新建任务时也带上（属性 id → 值） */
function viewPropDefaults(
  v: SavedView | undefined,
  defs: PropDefs,
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  if (!v || v.filter.op !== "and") return out;
  for (const r of v.filter.rules) {
    if (isGroup(r) || r.op !== "is" || !r.value || !isPropKey(r.field))
      continue;
    const def = defs.get(propIdOf(r.field));
    if (def) out[def._id] = propValueFor(def, r.value);
  }
  return out;
}

/** 分组键 / 筛选值（字符串）换成这个属性要存的值 */
function propValueFor(def: PropertyDef, key: string): unknown {
  if (def.type === "checkbox") return key === "1" || key === "true";
  if (def.type === "number") return Number(key);
  if (def.type === "multi_select") return [key];
  return key;
}

/** 命名视图里「全部满足」的「是」条件，在这个视图里新建任务时直接带上（新任务不会一建就从视图里消失） */
function viewDefaults(v: SavedView): TaskPatch {
  const out: TaskPatch = {};
  if (v.filter.op !== "and") return out;
  for (const r of v.filter.rules) {
    if (isGroup(r) || r.op !== "is" || !r.value) continue;
    if (r.field === "assignee") out.assigneeId = r.value;
    if (r.field === "status") {
      if (isCustomStatus(r.value)) out.statusOption = r.value;
      else out.status = r.value as Status;
    }
    if (r.field === "priority") out.priority = r.value as Priority;
  }
  return out;
}

/**
 * 多维表格（对照 LYC 的 Notion Tasks）：同一批任务的表格 / 看板视图，私人和 EverHarvest 合在一起，
 * 每行标出空间，可以按空间筛选。纯展示，数据和写操作由 TasksPage 或示例页传入。
 */
export function TasksView({
  tasks: rawTasks,
  people,
  workspaces,
  actions,
  onBack,
  nav,
  today = todayString(),
  renderDetail,
  savedViews,
  onSaveViews,
  columnWidths,
  onSaveColumnWidths,
  layouts,
  onSaveLayouts,
  areaOptions,
  statusOptions,
  properties,
  columnNames,
  onSaveColumnNames,
  levelNames,
  onSaveLevelNames,
  onCreateSpace,
  undoKey,
}: {
  tasks: Task[] | undefined;
  people: Person[];
  workspaces: Workspace[];
  actions: TasksActions;
  /** 不传：没有返回按钮（任务表是首页时） */
  onBack?: () => void;
  /** 首页的导航（今天、大纲、图……），放在最上面右边 */
  nav?: ReactNode;
  today?: string;
  /** 任务详情抽屉（属性 + 笔记 + 评论 + 变更历史），由真数据页或示例页提供；panel 是可以直接编辑的标题和全部属性 */
  renderDetail?: (
    task: Task,
    close: () => void,
    panel: DetailPanel,
  ) => ReactNode;
  /** 自己存的命名视图（convex/savedViews.ts）；不传就只有预设视图 */
  savedViews?: SavedView[];
  onSaveViews?: (views: SavedView[]) => void;
  /** 列宽（convex/savedViews.ts 的 widths）；不传就用默认宽度，拖动只在这次打开时有效 */
  columnWidths?: ColumnWidths;
  onSaveColumnWidths?: (widths: Record<string, number>) => void;
  /** 每个视图的列显示设置（convex/savedViews.ts 的 layouts）；不传就不能用表头菜单 */
  layouts?: Layouts;
  onSaveLayouts?: (layouts: Layouts) => void;
  /** 领域的候选（convex/areas.ts 的 options）；不传就只能看，不能改 */
  areaOptions?: AreaOption[];
  /** 各空间的状态列表（可编辑的状态，convex/statuses.ts）；不传 = 只有内置的六个 */
  statusOptions?: SpaceStatuses[];
  /** 自定义属性（convex/properties.ts 的 list） */
  properties?: PropertyDef[];
  /** 内置列改过的名字（每人一份，convex/savedViews.ts 的 names） */
  columnNames?: Record<string, string>;
  onSaveColumnNames?: (names: Record<string, string>) => void;
  /** 「层级」每一层的名字，按空间分开（每人一份，convex/savedViews.ts 的 levelNames：空间 id → 层级号 → 名字）；不传就只显示数字 */
  levelNames?: Record<string, Record<string, string>>;
  onSaveLevelNames?: (
    workspaceId: string,
    names: Record<string, string>,
  ) => void;
  /** 在空间筛选里新建空间（不传就没有这个按钮） */
  onCreateSpace?: (name: string) => Promise<{ id: string } | { error: string }>;
  /** 撤销记录存在本机的键（按人区分）；不传就只在这次打开期间有效（示例页） */
  undoKey?: string;
}) {
  // 各空间的状态列表（没传 = 默认六个）；任务上的新状态在列表里已经删掉的，当作它挂的内置状态
  const statusLists = useMemo(
    () => new Map((statusOptions ?? []).map((x) => [x.workspaceId, x.options])),
    [statusOptions],
  );
  const tasks = useMemo(
    () =>
      rawTasks?.map((x) =>
        x.statusOption &&
        !statusLists.get(x.workspaceId)?.some((o) => o.id === x.statusOption)
          ? { ...x, statusOption: undefined }
          : x,
      ),
    [rawTasks, statusLists],
  );
  const { t } = useLingui();
  const [active, setActive] = useState<string>(loadActive);
  const [editing, setEditing] = useState(false);
  // ⌘K 搜索打开的节点（src/lib/openNode.ts）：任务表里有就打开详情，没有（项目、要点……）就去大纲放大到它
  const [openId, setOpenId] = useState<string | null>(takePendingOpen);
  useEffect(() => onOpenNode(setOpenId), []);
  const openTask = openId ? tasks?.find((x) => x._id === openId) : undefined;
  const openMissing = !!openId && tasks !== undefined && !openTask;
  useEffect(() => {
    if (openMissing && openId) navigate(`/outline/${openId}`);
  }, [openMissing, openId]);
  // 当前空间：和图、大纲共用（src/lib/currentSpace.ts）
  const [spaces, setSpaces] = useCurrentSpaces(workspaces);
  // 只勾了一个空间：新建任务、新建属性都在这个空间里
  const space = spaces.length === 1 ? spaces[0] : null;
  const [error, setError] = useState<string | null>(null);
  // 删掉的预设视图（每人一份，存在 layouts 的 "*" 里）
  const removedPresets = useMemo(
    () => layouts?.[ALL_VIEWS]?.removedPresets ?? [],
    [layouts],
  );
  const shownPresets = useMemo(
    () => PRESETS.filter((p) => !removedPresets.includes(p.id)),
    [removedPresets],
  );
  // 记住的命名视图被删了（或还没加载），就回到第一个预设视图；预设视图全删了就是第一个命名视图
  const saved = active.startsWith("saved:")
    ? savedViews?.find((v) => `saved:${v.id}` === active)
    : !shownPresets.some((p) => p.id === active) && shownPresets.length === 0
      ? savedViews?.[0]
      : undefined;
  const presetId: PresetId = saved
    ? "all"
    : shownPresets.some((p) => p.id === active)
      ? (active as PresetId)
      : (shownPresets[0]?.id ?? "all");
  const preset = PRESETS.find((p) => p.id === presetId)!;
  const viewKey = saved ? `saved:${saved.id}` : presetId;
  const [tableWidth, setTableWidth] = useState(() =>
    typeof window === "undefined" ? 1280 : window.innerWidth,
  );
  const contentRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = contentRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(([entry]) =>
      setTableWidth(entry.contentRect.width),
    );
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const allLayouts = layouts ?? {};
  const layout = allLayouts[viewKey] ?? defaultLayout(viewKey);
  const kind = saved ? saved.kind : preset.kind;
  // 预设视图的排序 / 分组可以在表头菜单里改，改动存在 layout 里；命名视图直接改在视图上
  const group = saved ? saved.group : (layout.group ?? preset.group);
  // 看板的子分组（每列里再分段）：默认按状态
  const subGroup: GroupBy = saved
    ? (saved.subGroup ?? "status")
    : (layout.subGroup ?? preset.subGroup ?? "status");
  const presetSort: SortRule[] =
    layout.sort ?? preset.sort.map((key) => ({ key, dir: "asc" }));
  const currentSort = saved ? saved.sort : presetSort;

  // 自定义属性：每个属性属于一个空间；上方筛选了空间时只显示那个空间的属性
  const defs: PropDefs = useMemo(
    () => new Map((properties ?? []).map((p) => [p._id, p])),
    [properties],
  );
  const cols = useColumnWidths(columnWidths, onSaveColumnWidths, defs);
  const allColumns = useMemo(
    () =>
      [
        ...COLUMN_IDS,
        ...(properties ?? [])
          .filter((p) => inSpaces(spaces, p.workspaceId))
          .map((p) => propKey(p._id)),
      ] as ColumnId[],
    [properties, spaces],
  );
  const names = columnNames ?? {};
  const columnLabel = (col: ColumnId) =>
    isPropKey(col)
      ? (defs.get(propIdOf(col))?.name ?? "")
      : (names[col] ?? COLUMN_META[col].label());

  useEffect(() => {
    try {
      localStorage.setItem(PRESET_KEY, active);
    } catch {
      /* 同上 */
    }
  }, [active]);

  const views = savedViews ?? [];
  const saveView = (v: SavedView) =>
    onSaveViews?.(views.map((x) => (x.id === v.id ? v : x)));
  const addView = () => {
    const v = newView(t`新视图`);
    onSaveViews?.([...views, v]);
    setActive(`saved:${v.id}`);
    setEditing(true);
  };
  const duplicateView = (v: SavedView) => {
    const base = v.name || t`未命名视图`;
    const copy = {
      ...structuredClone(v),
      id: newView("").id,
      name: t`${base} 副本`.slice(0, 60),
    };
    const i = views.findIndex((x) => x.id === v.id);
    onSaveViews?.([...views.slice(0, i + 1), copy, ...views.slice(i + 1)]);
    const from = allLayouts[`saved:${v.id}`];
    if (from) onSaveLayouts?.({ ...allLayouts, [`saved:${copy.id}`]: from });
    setActive(`saved:${copy.id}`);
  };

  /**
   * 撤销（像 Notion 的 ⌘Z）：表头上的每个操作都记一笔「怎么改回去」，最多记 30 笔。
   * 工具栏有撤销按钮，⌘Z / Ctrl+Z（不在输入框里时）也行；刚做完的操作下面会弹出提示和「撤销」。
   */
  const run = (fn: () => Promise<unknown>) =>
    void fn().catch((e: unknown) => setError(tasksErrorText(errorCode(e))));
  // 撤销记录跟着 undoKey（登录的人）：键变了（比如刚加载出是谁）就读那个人存的记录
  const [undoState, setUndoState] = useState<{
    key?: string;
    stack: UndoEntry[];
  }>(() => ({
    key: undoKey,
    stack: undoKey ? loadUndoHistory<UndoEntry>(undoKey) : [],
  }));
  if (undoState.key !== undoKey)
    setUndoState({
      key: undoKey,
      stack: undoKey ? loadUndoHistory<UndoEntry>(undoKey) : [],
    });
  const undoStack = undoState.stack;
  const setUndoStack = (fn: (st: UndoEntry[]) => UndoEntry[]) =>
    setUndoState((cur) => ({ ...cur, stack: fn(cur.stack) }));
  useEffect(() => {
    if (undoState.key) saveUndoHistory(undoState.key, undoState.stack);
  }, [undoState]);
  const [toast, setToast] = useState<UndoEntry | null>(null);
  const pushUndo = (label: string, action: UndoAction) => {
    const entry = makeUndoEntry(label, action);
    setUndoStack((st) => [...st.slice(-(UNDO_MAX - 1)), entry]);
    setToast(entry);
  };
  const revert = (a: UndoAction) => {
    switch (a.kind) {
      case "layouts":
        onSaveLayouts?.(normalizeLayouts(a.prev));
        return;
      case "views":
        onSaveViews?.(normalizeViews(a.prev));
        if (a.activate) setActive(a.activate);
        return;
      case "names":
        onSaveColumnNames?.(a.prev);
        return;
      case "propUpdate":
        if (actions.updateProperty)
          run(() => actions.updateProperty!(a.id, a.patch));
        return;
      case "propRestore":
        if (actions.restoreProperty) run(() => actions.restoreProperty!(a.id));
        return;
      case "propRemove":
        onSaveLayouts?.(normalizeLayouts(a.layouts));
        if (actions.removeProperty) run(() => actions.removeProperty!(a.id));
        return;
      case "taskPatch":
        run(() =>
          Promise.all(a.items.map((x) => actions.update(x.id, x.patch))),
        );
        return;
      case "taskAreas":
        if (actions.setAreas)
          run(() =>
            Promise.all(a.items.map((x) => actions.setAreas!(x.id, x.areaIds))),
          );
        return;
      case "taskRestore":
        if (actions.restore)
          run(async () => {
            for (const id of a.ids) await actions.restore!(id);
          });
        return;
      case "areaUpdate":
        if (actions.updateArea) run(() => actions.updateArea!(a.id, a.patch));
        return;
      case "areaOrder":
        if (actions.reorderAreas)
          run(() => actions.reorderAreas!(a.workspaceId, a.ids));
        return;
      case "areaRestore":
        if (actions.restoreArea)
          run(() => actions.restoreArea!(a.id, a.lifted));
        return;
      case "statusOptions":
        if (actions.saveStatuses)
          run(() =>
            Promise.all(
              a.items.map((x) => actions.saveStatuses!(x.workspaceId, x.prev)),
            ),
          );
        return;
      case "taskWorkspace":
        if (actions.changeWorkspace)
          run(() => actions.changeWorkspace!(a.id, a.prevWorkspaceId));
        return;
    }
  };
  const undoLast = () => {
    const last = undoStack.at(-1);
    if (!last) return;
    setUndoStack((st) => st.slice(0, -1));
    setToast(null);
    revert(last.action);
  };
  useEffect(() => {
    if (!toast) return;
    const id = setTimeout(() => setToast(null), 6000);
    return () => clearTimeout(id);
  }, [toast]);
  // 每次渲染都重新挂一次（undoLast 拿的是最新的撤销记录），开销很小
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (
        !(e.metaKey || e.ctrlKey) ||
        e.shiftKey ||
        e.key.toLowerCase() !== "z"
      )
        return;
      const el = e.target as HTMLElement | null;
      // 输入框里的 ⌘Z 留给输入框自己
      if (
        el &&
        (el.isContentEditable ||
          el.tagName === "INPUT" ||
          el.tagName === "TEXTAREA" ||
          el.tagName === "SELECT")
      )
        return;
      e.preventDefault();
      undoLast();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  });

  /** 数字列的显示格式：自定义属性看属性上的，内置的预估 / 实际看自己的设置 */
  const numberFormatOf = (col: ColumnId): NumberFormat | undefined =>
    isPropKey(col)
      ? defs.get(propIdOf(col))?.numberFormat
      : allLayouts[ALL_VIEWS]?.numberFormats?.[col as BuiltinColumn];
  /** 存整份 layouts；带 label 时记一笔撤销（改回这次之前的整份设置） */
  const saveAllLayouts = (next: Layouts, label?: string) => {
    if (!onSaveLayouts) return;
    const prev = allLayouts;
    onSaveLayouts(next);
    if (label) pushUndo(label, { kind: "layouts", prev });
  };
  const cleanLayout = (l: ViewLayout): ViewLayout => {
    const next: ViewLayout = { ...l };
    // 去掉 undefined / 空的字段，存进数据库的设置保持干净
    for (const k of Object.keys(next) as (keyof ViewLayout)[]) {
      const value = next[k];
      if (
        value === undefined ||
        (Array.isArray(value) && value.length === 0) ||
        (typeof value === "object" &&
          !Array.isArray(value) &&
          Object.keys(value).length === 0)
      )
        delete next[k];
    }
    return next;
  };
  const setLayout = (patch: Partial<ViewLayout>, label?: string) =>
    saveAllLayouts(
      { ...allLayouts, [viewKey]: cleanLayout({ ...layout, ...patch }) },
      label,
    );
  /** 改命名视图本身（排序 / 分组），记一笔撤销 */
  const changeView = (v: SavedView, label: string) => {
    const prev = views;
    saveView(v);
    pushUndo(label, { kind: "views", prev });
  };
  // 工具栏「筛选 / 排序 / 分组」和下面一行条件标签（FilterBar）：现在打开的是哪个弹出框
  const [barOpen, setBarOpen] = useState<BarOpen>(null);
  /** 加一个筛选条件，并打开它的标签让人填值。预设视图的条件写死：先复制成命名视图（带上预设的条件和列设置）再加 */
  const addRule = (rule: FilterRule) => {
    if (saved) {
      changeView(
        {
          ...saved,
          filter: { ...saved.filter, rules: [...saved.filter.rules, rule] },
        },
        t`已加筛选条件`,
      );
      setBarOpen({ kind: "rule", index: saved.filter.rules.length });
      return;
    }
    if (!onSaveViews) return;
    const base = presetLabel(presetId);
    const rules = [...presetRules(presetId), rule];
    const v: SavedView = {
      ...newView(t`${base} 副本`),
      kind: preset.kind,
      group,
      ...(kind === "board" ? { subGroup } : {}),
      sort: currentSort,
      filter: { op: "and", rules },
    };
    const prev = views;
    onSaveViews([...views, v]);
    pushUndo(t`已新建视图「${v.name}」`, { kind: "views", prev });
    const display: ViewLayout = {
      order: layout.order,
      hidden: layout.hidden,
      shown: layout.shown,
      frozen: layout.frozen,
      calc: layout.calc,
      subItems: layout.subItems,
    };
    if (
      display.order ||
      display.hidden ||
      display.shown ||
      display.frozen ||
      display.calc ||
      display.subItems
    )
      onSaveLayouts?.({
        ...allLayouts,
        [`saved:${v.id}`]: cleanLayout(display),
      });
    setActive(`saved:${v.id}`);
    setBarOpen({ kind: "rule", index: rules.length - 1 });
  };
  const setFilter = (filter: FilterGroup) =>
    saved && changeView({ ...saved, filter }, t`已修改筛选条件`);
  const setSort = (sort: SortRule[]) => {
    if (saved) changeView({ ...saved, sort }, t`已修改排序`);
    else setLayout({ sort }, t`已修改排序`);
  };
  const setGroupBy = (g: GroupBy) => {
    const label = g === "none" ? t`已取消分组` : t`已修改分组`;
    if (saved) changeView({ ...saved, group: g }, label);
    else setLayout({ group: g }, label);
  };
  const setSubGroup = (g: GroupBy) => {
    if (saved) changeView({ ...saved, subGroup: g }, t`已修改子分组`);
    else setLayout({ subGroup: g }, t`已修改子分组`);
  };
  /** 预设视图改过排序 / 分组：存成一个新的命名视图，预设视图回到默认 */
  const savePresetAsView = () => {
    duplicatePreset(presetId, presetLabel(presetId));
  };
  // 删除内置属性 = 在所有视图里都不显示（数据还在），记在 layouts 的 "*" 里；「已隐藏」里可以加回来
  const removedBuiltins = allLayouts[ALL_VIEWS]?.hidden ?? [];
  const hiddenHere = [
    ...new Set([...hiddenColumns(layout), ...removedBuiltins]),
  ].filter((c) => allColumns.includes(c));
  const showColumns = (cols: ColumnId[]) => {
    const keep = (l: ViewLayout | undefined) =>
      cleanLayout({
        ...l,
        hidden: (l?.hidden ?? []).filter((c) => !cols.includes(c)),
      });
    // 默认隐藏的列（已写入日历）要记一笔「这个视图里显示」
    const shown = [
      ...new Set([
        ...(layout.shown ?? []),
        ...cols.filter((c) => DEFAULT_HIDDEN.includes(c)),
      ]),
    ];
    saveAllLayouts(
      {
        ...allLayouts,
        [viewKey]: cleanLayout({ ...keep(layout), shown }),
        [ALL_VIEWS]: keep(allLayouts[ALL_VIEWS]),
      },
      t`已显示隐藏的列`,
    );
  };
  // 「完成」列按最近完成排（recent 本身是新的在前），升序 = 早的在前，所以方向反过来
  const flip = (col: ColumnId, dir: "asc" | "desc") =>
    col === "done" ? (dir === "asc" ? "desc" : "asc") : dir;
  const colSort = (col: ColumnId) => (isPropKey(col) ? col : COLUMN_SORT[col]);
  const colFilter = (col: ColumnId): FilterField | undefined =>
    isPropKey(col)
      ? defs.has(propIdOf(col))
        ? col
        : undefined
      : COLUMN_FILTER[col];
  const colGroup = (col: ColumnId): GroupBy | undefined => {
    if (!isPropKey(col)) return COLUMN_GROUP[col];
    const def = defs.get(propIdOf(col));
    return def && GROUPABLE.has(def.type) ? col : undefined;
  };
  const viewActions: ViewActions | undefined = onSaveLayouts && {
    isPreset: !saved,
    group,
    frozen: layout.frozen,
    sortDir: (col) => {
      // 默认排序（按状态 + 手动顺序）不显示箭头，免得表头一直挂着一个箭头
      if (!saved && !layout.sort) return undefined;
      if (
        saved &&
        JSON.stringify(saved.sort) === JSON.stringify(newView("").sort)
      )
        return undefined;
      const key = colSort(col);
      const first = currentSort[0];
      return key && first?.key === key ? flip(col, first.dir) : undefined;
    },
    sort: (col, dir) => {
      const key = colSort(col);
      if (!key) return;
      const sort = sortFirst(currentSort, key, flip(col, dir));
      const label = t`已按「${columnLabel(col)}」排序`;
      if (saved) changeView({ ...saved, sort }, label);
      else setLayout({ sort }, label);
    },
    canSort: (col) => !!colSort(col),
    canFilter: (col) => !!colFilter(col),
    groupFor: colGroup,
    filter: (col) => {
      const field = colFilter(col);
      if (field) addRule(defaultRule(field, defs));
    },
    setGroup: setGroupBy,
    calc: (col) => layout.calc?.[col],
    setCalc: (col, fn) => {
      const calc = { ...layout.calc };
      if (fn) calc[col] = fn;
      else delete calc[col];
      setLayout({ calc }, t`已修改「${columnLabel(col)}」的计算`);
    },
    freeze: (col) =>
      setLayout(
        { frozen: col ?? undefined },
        col ? t`已冻结到「${columnLabel(col)}」` : t`已取消冻结`,
      ),
    columns: orderColumns(allColumns, layout.order).filter(
      (c) => c !== "title",
    ),
    hidden: hiddenHere,
    show: showColumns,
    hide: (col) =>
      setLayout(
        {
          hidden: [...(layout.hidden ?? []), col],
          shown: (layout.shown ?? []).filter((c) => c !== col),
          frozen: layout.frozen === col ? undefined : layout.frozen,
        },
        t`已隐藏「${columnLabel(col)}」`,
      ),
    move: (from, to, side) => {
      if (from === to || from === "title") return;
      setLayout(
        { order: insertColumn(allColumns, layout.order, to, from, side) },
        t`已调整列顺序`,
      );
    },
    label: columnLabel,
    rename: (col, name) => {
      const v = name.trim().slice(0, 60);
      if (isPropKey(col)) {
        if (v) updateProp(propIdOf(col), { name: v }, t`已改名为「${v}」`);
        return;
      }
      if (!onSaveColumnNames) return;
      const prev = names;
      const next = { ...names };
      // 改回默认名字（或清空）= 不存
      if (!v || v === COLUMN_META[col].label()) delete next[col];
      else next[col] = v;
      onSaveColumnNames(next);
      pushUndo(t`已改名为「${v || COLUMN_META[col].label()}」`, {
        kind: "names",
        prev,
      });
    },
    canRename: (col) =>
      isPropKey(col) ? !!actions.updateProperty : !!onSaveColumnNames,
    def: (col) => (isPropKey(col) ? defs.get(propIdOf(col)) : undefined),
    updateProperty:
      actions.updateProperty &&
      ((id, patch) => {
        const name = defs.get(id)?.name ?? "";
        updateProp(
          id,
          patch,
          patch.type
            ? t`已更改「${name}」的类型`
            : patch.numberFormat !== undefined
              ? t`已修改「${name}」的显示格式`
              : t`已修改「${name}」的选项`,
        );
      }),
    insertSpaces: actions.createProperty
      ? workspaces.filter((w) => inSpaces(spaces, w._id))
      : [],
    insert: (anchor, side, workspaceId, type) => {
      const { createProperty } = actions;
      if (!createProperty) return;
      run(async () => {
        const id = await createProperty(workspaceId, typeLabel(type), type);
        onSaveLayouts?.({
          ...allLayouts,
          [viewKey]: cleanLayout({
            ...layout,
            order: insertColumn(
              allColumns,
              layout.order,
              anchor,
              propKey(id),
              side,
            ),
          }),
        });
        pushUndo(t`已插入属性`, {
          kind: "propRemove",
          id,
          layouts: allLayouts,
        });
      });
    },
    duplicate: actions.duplicateProperty
      ? (col) => {
          const def = isPropKey(col) ? defs.get(propIdOf(col)) : undefined;
          if (!def) return;
          const base = def.name;
          run(async () => {
            const id = await actions.duplicateProperty!(
              def._id,
              t`${base} 副本`.slice(0, 60),
            );
            onSaveLayouts?.({
              ...allLayouts,
              [viewKey]: cleanLayout({
                ...layout,
                order: insertColumn(
                  allColumns,
                  layout.order,
                  col,
                  propKey(id),
                  "right",
                ),
              }),
            });
            pushUndo(t`已创建「${base}」的副本`, {
              kind: "propRemove",
              id,
              layouts: allLayouts,
            });
          });
        }
      : undefined,
    remove: (col) => {
      if (col === "title") return;
      const label = columnLabel(col);
      if (!isPropKey(col)) {
        // 内置属性：数据在任务的字段上，删除 = 所有视图都不显示
        const all = allLayouts[ALL_VIEWS];
        saveAllLayouts(
          {
            ...allLayouts,
            [viewKey]: cleanLayout({
              ...layout,
              frozen: layout.frozen === col ? undefined : layout.frozen,
            }),
            [ALL_VIEWS]: cleanLayout({
              ...all,
              hidden: [...(all?.hidden ?? []), col],
            }),
          },
          t`已删除「${label}」（数据还在，可从隐藏的列里加回）`,
        );
        return;
      }
      const def = defs.get(propIdOf(col));
      const { removeProperty } = actions;
      if (!def || !removeProperty) return;
      run(async () => {
        await removeProperty(def._id);
        pushUndo(t`已删除属性「${label}」`, {
          kind: "propRestore",
          id: def._id,
        });
      });
    },
    canRemove: (col) =>
      col !== "title" && (!isPropKey(col) || !!actions.removeProperty),
    numberFormat: (col) => numberFormatOf(col),
    canFormat: (col) => {
      if (isPropKey(col))
        return (
          defs.get(propIdOf(col))?.type === "number" && !!actions.updateProperty
        );
      return FORMAT_COLUMNS.includes(col as BuiltinColumn) && !!onSaveLayouts;
    },
    setNumberFormat: (col, raw) => {
      const fmt = normalizeNumberFormat(raw);
      const label = columnLabel(col);
      if (isPropKey(col)) {
        const def = defs.get(propIdOf(col));
        if (def)
          updateProp(
            def._id,
            { numberFormat: fmt ?? null },
            t`已修改「${label}」的显示格式`,
          );
        return;
      }
      // 内置的预估 / 实际：只影响自己，所有视图共用
      const all = allLayouts[ALL_VIEWS];
      const fmts = { ...all?.numberFormats };
      if (fmt) fmts[col as BuiltinColumn] = fmt;
      else delete fmts[col as BuiltinColumn];
      saveAllLayouts(
        {
          ...allLayouts,
          [ALL_VIEWS]: cleanLayout({ ...all, numberFormats: fmts }),
        },
        t`已修改「${label}」的显示格式`,
      );
    },
  };
  /** 改自定义属性（名字 / 类型 / 选项），记一笔撤销：把改到的字段改回原来的值 */
  function updateProp(id: string, patch: PropPatch, label: string) {
    const { updateProperty } = actions;
    const def = defs.get(id);
    if (!updateProperty || !def) return;
    const back: PropPatch = {};
    if (patch.name !== undefined) back.name = def.name;
    if (patch.numberFormat !== undefined)
      back.numberFormat = def.numberFormat ?? null;
    if (patch.type !== undefined || patch.options !== undefined) {
      if (patch.type !== undefined) back.type = def.type;
      back.options = def.options;
    }
    run(() => updateProperty(id, patch));
    pushUndo(label, { kind: "propUpdate", id, patch: back });
  }
  // 删除视图后可以撤销（放回原来的位置）
  const deleteView = (id: string) => {
    const index = views.findIndex((x) => x.id === id);
    if (index < 0) return;
    const prev = views;
    const wasActive = active === `saved:${id}`;
    const name = views[index].name || t`未命名视图`;
    onSaveViews?.(views.filter((x) => x.id !== id));
    setEditing(false);
    if (wasActive) setActive(shownPresets[0]?.id ?? "all");
    pushUndo(t`已删除视图「${name}」`, {
      kind: "views",
      prev,
      activate: wasActive ? `saved:${id}` : undefined,
    });
  };

  /** 删掉预设视图 = 不再显示（存在 layouts 的 "*" 里，可以撤销，「+」里能加回来）；至少留一个视图 */
  const canRemovePreset =
    !!onSaveLayouts && shownPresets.length + views.length > 1;
  const removePreset = (id: PresetId) => {
    const all = allLayouts[ALL_VIEWS];
    saveAllLayouts(
      {
        ...allLayouts,
        [ALL_VIEWS]: cleanLayout({
          ...all,
          removedPresets: [...removedPresets, id],
        }),
      },
      t`已删除视图「${presetLabel(id)}」`,
    );
    if (!saved && presetId === id) {
      const next = shownPresets.find((p) => p.id !== id);
      setActive(next ? next.id : views[0] ? `saved:${views[0].id}` : "all");
    }
  };
  const restorePreset = (id: PresetId) => {
    const all = allLayouts[ALL_VIEWS];
    saveAllLayouts(
      {
        ...allLayouts,
        [ALL_VIEWS]: cleanLayout({
          ...all,
          removedPresets: removedPresets.filter((x) => x !== id),
        }),
      },
      t`已加回视图「${presetLabel(id)}」`,
    );
    setActive(id);
  };
  /** 复制预设视图 = 新建一个命名视图，带上预设的筛选、排序、分组和列设置 */
  /** resetPreset：同时把预设视图的排序 / 分组改回默认（「存成新视图」用，像 Notion 的 Save as new view） */
  const duplicatePreset = (id: PresetId, name?: string) => {
    const p = PRESETS.find((x) => x.id === id)!;
    const l = allLayouts[id] ?? defaultLayout(id);
    const sub = l.subGroup ?? p.subGroup;
    const v: SavedView = {
      ...newView((name ?? t`${presetLabel(id)} 副本`).slice(0, 60)),
      kind: p.kind,
      group: l.group ?? p.group,
      ...(p.kind === "board" && sub ? { subGroup: sub } : {}),
      sort: l.sort ?? p.sort.map((key) => ({ key, dir: "asc" as const })),
      filter: { op: "and", rules: presetRules(id) },
    };
    onSaveViews?.([...views, v]);
    const display: ViewLayout = {
      order: l.order,
      hidden: l.hidden,
      shown: l.shown,
      frozen: l.frozen,
      calc: l.calc,
      subItems: l.subItems,
    };
    const next: Layouts = { ...allLayouts };
    if (
      display.order ||
      display.hidden ||
      display.shown ||
      display.frozen ||
      display.calc ||
      display.subItems
    )
      next[`saved:${v.id}`] = cleanLayout(display);
    if (name)
      next[id] = cleanLayout({
        ...l,
        sort: undefined,
        group: undefined,
        subGroup: undefined,
      });
    if (next[`saved:${v.id}`] || name) onSaveLayouts?.(next);
    setActive(`saved:${v.id}`);
  };

  useEffect(() => {
    if (!error) return;
    const id = setTimeout(() => setError(null), 4000);
    return () => clearTimeout(id);
  }, [error]);

  const wsName = useMemo(
    () => Object.fromEntries(workspaces.map((w) => [w._id, w.name])),
    [workspaces],
  );
  const personById = useMemo(
    () => new Map(people.map((p) => [p.userId, p])),
    [people],
  );
  const me = people.find((p) => p.isMe)?.userId;
  const presetEnv = useMemo(() => ({ today, me }), [today, me]);
  // 勾选（批量修改）：只在表格布局里；换视图就清掉，只算这个视图里还在的行
  const pickKey = `${viewKey}|${kind}`;
  const [pick, setPick] = useState<{
    key: string;
    ids: string[];
    anchor: string | null;
  }>({ key: pickKey, ids: [], anchor: null });
  if (pick.key !== pickKey) setPick({ key: pickKey, ids: [], anchor: null });
  const picked = pick.ids;
  const setPicked = (
    fn: string[] | ((cur: string[]) => string[]),
    anchor?: string,
  ) =>
    setPick((p) => ({
      ...p,
      ids: typeof fn === "function" ? fn(p.ids) : fn,
      anchor: anchor ?? p.anchor,
    }));
  const rowIds = useMemo(
    () => new Set((tasks ?? []).map((x) => x._id)),
    [tasks],
  );
  const pickedSet = useMemo(
    () => new Set(picked.filter((id) => rowIds.has(id))),
    [picked, rowIds],
  );
  const pickedTasks = useMemo(
    () => (tasks ?? []).filter((x) => pickedSet.has(x._id)),
    [tasks, pickedSet],
  );
  // 手机上左右滑内容区 = 切到旁边的视图标签（LYC 2026-12-07）。抽屉、勾选工具条开着时不切换，到头了不循环
  const viewOrder = [
    ...shownPresets.map((p) => p.id as string),
    ...views.map((v) => `saved:${v.id}`),
  ];
  useSwipeNav(
    contentRef,
    (dir) => {
      const i = viewOrder.indexOf(viewKey);
      const next = viewOrder[i + (dir === "next" ? 1 : -1)];
      if (i < 0 || !next) return;
      setActive(next);
      slideIn(contentRef.current, dir);
    },
    !openTask && !editing && pickedTasks.length === 0,
  );
  const touch = isTouch();
  const select: Selection | undefined =
    kind === "table"
      ? {
          has: (id) => pickedSet.has(id),
          any: pickedSet.size > 0,
          touch,
          toggle: (id, range) => {
            const from = pick.anchor;
            if (range && from && range.includes(from) && range.includes(id)) {
              // Shift：从上次点的那一行到这一行全部勾上
              const [a, b] = [range.indexOf(from), range.indexOf(id)].sort(
                (x, y) => x - y,
              );
              setPicked(
                (cur) => [...new Set([...cur, ...range.slice(a, b + 1)])],
                id,
              );
            } else {
              setPicked(
                (cur) =>
                  cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id],
                id,
              );
            }
          },
          setMany: (ids, on) =>
            setPicked((cur) =>
              on
                ? [...new Set([...cur, ...ids])]
                : cur.filter((x) => !ids.includes(x)),
            ),
        }
      : undefined;
  const clearPicked = () => setPicked([]);
  /** 批量改字段：记下每个任务原来的值，可以撤销 */
  const bulkPatch = (patch: TaskPatch) => {
    const keys = Object.keys(patch) as (keyof TaskPatch)[];
    const items = pickedTasks.map((x) => ({
      id: x._id,
      patch: Object.fromEntries(
        keys.map((k) => [k, (x as Record<string, unknown>)[k] ?? null]),
      ) as TaskPatch,
    }));
    const ids = pickedTasks.map((x) => x._id);
    run(() => Promise.all(ids.map((id) => actions.update(id, patch))));
    pushUndo(t`改了 ${ids.length} 个任务`, { kind: "taskPatch", items });
  };
  /** 批量改领域：全部都有这个领域就去掉，否则给同一个空间里没有的加上 */
  const bulkArea = (area: AreaOption) => {
    if (!actions.setAreas) return;
    const inWs = pickedTasks.filter((x) => x.workspaceId === area.workspaceId);
    const has = (x: Task) => x.areas.some((r) => r._id === area._id);
    const remove = inWs.every(has);
    const changed = inWs.filter((x) => (remove ? true : !has(x)));
    if (changed.length === 0) return;
    const items = changed.map((x) => ({
      id: x._id,
      areaIds: x.areas.map((r) => r._id),
    }));
    run(() =>
      Promise.all(
        changed.map((x) => {
          const ids = x.areas.map((r) => r._id);
          return actions.setAreas!(
            x._id,
            remove ? ids.filter((id) => id !== area._id) : [...ids, area._id],
          );
        }),
      ),
    );
    pushUndo(
      remove
        ? t`从 ${changed.length} 个任务去掉了「${area.title}」`
        : t`给 ${changed.length} 个任务加上了「${area.title}」`,
      { kind: "taskAreas", items },
    );
  };
  /** 批量删除（进回收站，可以撤销）：下层的先删；勾了的任务在另一个勾了的任务下面时只删上面那个（整棵一起进回收站） */
  const bulkDelete = () => deleteTasks(pickedTasks);
  const deleteTasks = (list: Task[]) => {
    if (!actions.remove || list.length === 0) return;
    const ids = new Set(list.map((x) => x._id));
    const isUnderPicked = (x: Task) => {
      let p = x.parentId;
      const byId = new Map((tasks ?? []).map((y) => [y._id, y]));
      while (p) {
        if (ids.has(p)) return true;
        p = byId.get(p)?.parentId;
      }
      return false;
    };
    const tops = list
      .filter((x) => !isUnderPicked(x))
      .sort((a, b) => b.depth - a.depth);
    const count = list.length;
    clearPicked();
    if (openId && ids.has(openId)) setOpenId(null);
    run(async () => {
      for (const x of tops) await actions.remove!(x._id);
    });
    const name = list[0].title || t`（无标题）`;
    pushUndo(count === 1 ? t`删除了「${name}」` : t`删除了 ${count} 个任务`, {
      kind: "taskRestore",
      ids: [...tops].reverse().map((x) => x._id),
    });
  };
  // Esc 取消勾选；Delete / Backspace 删除勾选的任务；点空白处取消勾选
  useEffect(() => {
    if (pickedSet.size === 0) return;
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      if (
        el &&
        (el.isContentEditable ||
          el.tagName === "INPUT" ||
          el.tagName === "TEXTAREA" ||
          el.tagName === "SELECT")
      )
        return;
      if (document.querySelector("[role=menu]")) return;
      if (e.key === "Escape") setPicked([]);
      else if (
        (e.key === "Delete" || e.key === "Backspace") &&
        actions.remove
      ) {
        e.preventDefault();
        bulkDelete();
      }
    };
    const onClick = (e: MouseEvent) => {
      const el = e.target as Element | null;
      if (!el) return;
      if (
        el.closest(
          '[role="toolbar"], [role="menu"], [role="dialog"], [data-row-select]',
        )
      )
        return;
      setPicked([]);
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("click", onClick);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("click", onClick);
    };
  });

  // 领域选项的颜色、「⋯」菜单（像 Notion）：改名 / 改颜色 / 删除 / 拖动排序都能撤销
  const areaById = useMemo(
    () => new Map((areaOptions ?? []).map((o) => [o._id, o])),
    [areaOptions],
  );
  const areaTag = (id: string) => optionTag(id, areaById.get(id)?.color);
  const areaEdit: AreaEdit | undefined = actions.updateArea
    ? {
        update: (o, patch) => {
          const back: AreaPatch = {};
          if (patch.title !== undefined) back.title = o.title;
          if (patch.color !== undefined)
            back.color = isOptionColor(o.color) ? o.color : null;
          run(() => actions.updateArea!(o._id, patch));
          pushUndo(
            patch.title !== undefined
              ? t`已把领域改名为「${patch.title}」`
              : t`已改领域「${o.title}」的颜色`,
            { kind: "areaUpdate", id: o._id, patch: back },
          );
        },
        reorder: actions.reorderAreas
          ? (workspaceId, ids) => {
              const prev = (areaOptions ?? [])
                .filter((o) => o.workspaceId === workspaceId)
                .map((o) => o._id);
              run(() => actions.reorderAreas!(workspaceId, ids));
              pushUndo(t`已调整领域的顺序`, {
                kind: "areaOrder",
                workspaceId,
                ids: prev,
              });
            }
          : undefined,
        remove:
          actions.removeArea && actions.restoreArea
            ? (o) =>
                run(async () => {
                  const lifted = await actions.removeArea!(o._id);
                  pushUndo(t`已删除领域「${o.title}」`, {
                    kind: "areaRestore",
                    id: o._id,
                    lifted,
                  });
                })
            : undefined,
      }
    : undefined;

  // 这张表里有不止一个空间的任务时，标题前面放空间的标记（LYC 2026-12-10）
  const wsById = useMemo(
    () => new Map(workspaces.map((w) => [w._id, w])),
    [workspaces],
  );
  const shownSpaces = new Set(
    (tasks ?? [])
      .filter((x) => inSpaces(spaces, x.workspaceId))
      .map((x) => x.workspaceId),
  );
  const spaceMark =
    shownSpaces.size > 1
      ? (wsId: string, taskId?: string) => {
          const w = wsById.get(wsId);
          if (!w) return null;
          if (taskId && actions.changeWorkspace && workspaces.length > 1 && !isTemp(taskId)) {
            return (
              <SpaceSwitch
                ws={w}
                workspaces={workspaces}
                onPick={(nextWsId) => {
                  const nextName = wsById.get(nextWsId)?.name ?? "";
                  run(() => actions.changeWorkspace!(taskId, nextWsId));
                  pushUndo(t`已移到「${nextName}」`, {
                    kind: "taskWorkspace",
                    id: taskId,
                    prevWorkspaceId: wsId,
                  });
                }}
              />
            );
          }
          return <SpaceMark ws={w} />;
        }
      : undefined;

  // 可以编辑的状态（LYC 2026-12-10）：每次改整份列表都记一笔撤销
  const statusesOf = (wsId: string) =>
    statusLists.get(wsId) ?? defaultStatusOpts();
  // 状态大家共用（LYC 2026-12-10「状态共享」）：在一个空间里改，读者所在的每个空间都改成同一份；
  // 别的空间里有、这里没有的新状态（别人在那边加的）留着，除非这次就是删它
  const statusEdit = actions.saveStatuses
    ? (wsId: string, next: StatusOpt[], label: string) => {
        const removed = new Set(
          statusesOf(wsId)
            .filter((o) => !next.some((n) => n.id === o.id))
            .map((o) => o.id),
        );
        const items = workspaces.map((w) => {
          const prev = statusesOf(w._id);
          const list =
            w._id === wsId
              ? next
              : [
                  ...next,
                  ...prev.filter(
                    (o) =>
                      isCustomStatus(o.id) &&
                      !next.some((n) => n.id === o.id) &&
                      !removed.has(o.id),
                  ),
                ];
          return { workspaceId: w._id, prev, list };
        });
        run(() =>
          Promise.all(
            items.map((x) => actions.saveStatuses!(x.workspaceId, x.list)),
          ),
        );
        pushUndo(label, {
          kind: "statusOptions",
          items: items.map(({ workspaceId, prev }) => ({ workspaceId, prev })),
        });
      }
    : undefined;

  // 表格按某列分组时，那一列每个值都和组标题一样，自动隐藏（不改动用户保存的隐藏列；取消分组自动回来；按截止日分组保留列以显示具体日期）
  const groupHiddenCol: ColumnId | null =
    group === "assignee" ||
    group === "status" ||
    group === "priority" ||
    group === "project" ||
    group === "area" ||
    isPropKey(group)
      ? group
      : null;
  const tableHidden =
    groupHiddenCol && !hiddenHere.includes(groupHiddenCol)
      ? [...hiddenHere, groupHiddenCol]
      : hiddenHere;

  const ctx: Ctx = {
    people,
    personById,
    wsName,
    workspaces,
    spaces,
    space,
    tasks: tasks ?? [],
    today,
    run,
    actions,
    multiSpace: workspaces.length > 1,
    defaults: saved ? viewDefaults(saved) : presetDefaults(presetId),
    defaultProps: viewPropDefaults(saved, defs),
    open: renderDetail ? setOpenId : undefined,
    cols,
    areaOptions: areaOptions ?? [],
    areaTag,
    areaEdit,
    spaceMark,
    statusesOf,
    statusEdit,
    defs,
    // 左边勾选框那一格：电脑上一直有（悬停才显示勾选框）；手机上长按开始勾选之后才有
    grid: makeGrid(
      cols,
      { ...layout, hidden: tableHidden },
      tableWidth * 0.7,
      orderColumns(allColumns, layout.order),
      select && (!touch || select.any) ? 28 : 0,
    ),
    layout,
    view: viewActions,
    levelNames: levelNames ?? {},
    saveLevelNames: onSaveLevelNames,
    subItems: layout.subItems,
    select,
    numFmt: numberFormatOf,
  };

  // 详情抽屉：全部属性（不管这个视图隐藏了哪些列；「删除属性」删掉的内置列不显示），按这个视图的列顺序
  const detailColumns = useMemo(
    () =>
      orderColumns(
        [
          ...COLUMN_IDS,
          ...(properties ?? []).map((p) => propKey(p._id)),
        ] as ColumnId[],
        layout.order,
      ).filter(
        (c) =>
          c !== "title" && !(layouts?.[ALL_VIEWS]?.hidden ?? []).includes(c),
      ),
    [properties, layout.order, layouts],
  );

  // 排序改过（不是默认的「按状态 + 手动顺序」，预设视图是改过它自己的排序）才在条件标签那一行显示
  const sortCustomized = saved
    ? JSON.stringify(saved.sort) !== JSON.stringify(newView("").sort) &&
      saved.sort.length > 0
    : !!layout.sort;
  const sortEditor = (
    <SortEditor sort={currentSort} defs={defs} onChange={setSort} />
  );
  const filterChoices = useFilterChoices(
    tasks ?? [],
    people,
    workspaces,
    properties ?? [],
    statusOptions,
  );
  // 不手写 useMemo：交给 React Compiler 记忆（手写的依赖里有 saved，编译器判断它之后可能被改，lint 会拦）
  const rows = viewRows(
    tasks,
    saved,
    preset,
    spaces,
    today,
    layout.sort,
    layout.subItems,
    defs,
    presetEnv,
  );
  // 「全部任务」里收起了几个完成超过 7 天的任务（convex/archive.ts）：表格下面提示一句，点了到「已完成」
  const archivedCount =
    !saved && preset.id === "all" && tasks && !removedPresets.includes("done")
      ? tasks.filter((t) => t.archived && inSpaces(spaces, t.workspaceId)).length
      : 0;

  return (
    <main
      className={cn(
        "flex min-h-dvh flex-col px-4 pb-10 sm:px-6 sm:pt-10 md:px-10",
        !nav && "pt-5",
      )}
    >
      {/* 导航放在 header 外面：手机上它钉在屏幕最上面（sticky 要 main 的直接子元素才钉得住） */}
      {nav}
      <header className={cn("mb-6", nav && "mt-3 sm:mt-6")}>
        <div className="mb-3 flex items-center gap-3 sm:mb-5">
          {onBack && (
            <button
              type="button"
              onClick={onBack}
              aria-label={t`返回`}
              className="grid size-7 place-items-center rounded-sm text-ink-3 transition-colors duration-150 hover:bg-fill hover:text-ink"
            >
              <ChevronLeft size={16} />
            </button>
          )}
          <h1 className="font-display text-2xl font-semibold tracking-tight text-ink">
            <Trans context="page">任务</Trans>
          </h1>
        </div>
        {/* 像 Notion：一条横线上左边是视图标签（选中的下面有一道线），右边是这个视图的操作和空间筛选；
            标签多了不换行、横着滑，右边缘淡出，横线永远紧贴标签。
            手机上放不下，操作和空间筛选放到横线下面靠右（LYC 2026-12-04）。 */}
        <div className="sm:flex sm:items-end sm:gap-x-4 sm:border-b sm:border-line">
          <div className="max-sm:border-b max-sm:border-line sm:min-w-0 sm:flex-1">
            <nav
              className="-mb-px flex items-end overflow-x-auto [scrollbar-width:none] [&>*]:shrink-0 max-sm:-mx-4 max-sm:px-4 sm:pr-6 sm:[mask-image:linear-gradient(to_right,black_calc(100%-1.5rem),transparent)]"
              aria-label={t`视图`}
            >
              {shownPresets.map((p) => (
                <ViewTab
                  key={p.id}
                  name={presetLabel(p.id)}
                  active={!saved && p.id === presetId}
                  onSelect={() => setActive(p.id)}
                  actions={
                    onSaveViews && {
                      duplicate: () => duplicatePreset(p.id),
                      remove: canRemovePreset
                        ? () => removePreset(p.id)
                        : undefined,
                    }
                  }
                />
              ))}
              {views.map((v) => (
                <ViewTab
                  key={v.id}
                  name={v.name}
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
                      remove:
                        shownPresets.length + views.length > 1
                          ? () => deleteView(v.id)
                          : undefined,
                    }
                  }
                />
              ))}
              {onSaveViews && (
                <AddViewButton
                  removed={PRESETS.filter((p) =>
                    removedPresets.includes(p.id),
                  ).map((p) => ({ id: p.id, label: presetLabel(p.id) }))}
                  onAdd={addView}
                  onRestore={(id) => restorePreset(id as PresetId)}
                />
              )}
            </nav>
          </div>
          <div className="flex items-center justify-end gap-1 max-sm:pt-2 sm:shrink-0 sm:pb-1.5">
            {!saved &&
              onSaveLayouts &&
              (layout.sort || layout.group || layout.subGroup) && (
                <button
                  type="button"
                  onClick={() =>
                    setLayout(
                      {
                        sort: undefined,
                        group: undefined,
                        subGroup: undefined,
                      },
                      t`已恢复默认排序和分组`,
                    )
                  }
                  aria-label={t`恢复默认排序和分组`}
                  title={t`恢复默认排序和分组`}
                  className={ICON_BTN}
                >
                  <RotateCcw size={14} />
                </button>
              )}
            {/* 改过预设视图的排序 / 分组：存成新视图（和「恢复默认」放在一起，不单独占一行） */}
            {!saved &&
              onSaveViews &&
              (layout.sort || layout.group || layout.subGroup) && (
                <button
                  type="button"
                  onClick={savePresetAsView}
                  aria-label={t`存成新视图`}
                  title={t`存成新视图`}
                  className={ICON_BTN}
                >
                  <BookmarkPlus size={14} />
                </button>
              )}
            {undoStack.length > 0 && (
              <button
                type="button"
                onClick={undoLast}
                aria-label={t`撤销：${undoStack.at(-1)!.label}`}
                title={t`撤销：${undoStack.at(-1)!.label}（⌘Z）`}
                className={ICON_BTN}
              >
                <Undo2 size={14} />
              </button>
            )}
            {onSaveLayouts && (
              <ViewControls
                open={barOpen}
                setOpen={setBarOpen}
                defs={defs}
                filterCount={saved?.filter.rules.length ?? 0}
                sortActive={sortCustomized}
                group={group}
                subGroup={kind === "board" ? subGroup : undefined}
                properties={properties ?? []}
                onAddRule={addRule}
                sortEditor={sortEditor}
                onGroup={setGroupBy}
                onSubGroup={setSubGroup}
              />
            )}
            {kind === "table" && onSaveLayouts && (
              <SubItemsPicker
                value={layout.subItems}
                onPick={(v) =>
                  setLayout(
                    { subItems: v },
                    v === "nested"
                      ? t`子任务：嵌套显示`
                      : v === "parents"
                        ? t`子任务：只看上层`
                        : t`子任务：平铺`,
                  )
                }
              />
            )}
            {presetId === "unlogged" && !saved && (
              <LogToCalendar
                rows={rows}
                today={ctx.today}
                className={ICON_BTN}
                onMarkLogged={(ids) =>
                  ctx.run(() =>
                    Promise.all(
                      ids.map((id) => actions.update(id, { logged: true })),
                    ),
                  )
                }
              />
            )}
            {saved && onSaveViews && (
              <button
                type="button"
                onClick={() => setEditing(true)}
                aria-label={t`编辑视图`}
                title={t`编辑视图`}
                className={ICON_BTN}
              >
                <SlidersHorizontal size={14} />
              </button>
            )}
            {(workspaces.length > 1 || onCreateSpace) && (
              <SpacePicker
                workspaces={workspaces}
                value={spaces}
                onChange={setSpaces}
                onCreate={onCreateSpace}
              />
            )}
          </div>
        </div>
      </header>
      {onSaveLayouts && (
        <FilterBar
          open={barOpen}
          setOpen={setBarOpen}
          filter={saved?.filter ?? null}
          sort={currentSort}
          showSort={sortCustomized}
          choices={filterChoices}
          defs={defs}
          onFilter={setFilter}
          onAddRule={addRule}
          sortEditor={sortEditor}
        />
      )}

      {/* 内容区撑满屏幕剩下的高度：任务少时表格下面也是一大片空白，横向滚动条贴在屏幕底部 */}
      <div ref={contentRef} className="flex flex-1 flex-col">
        {tasks === undefined ? (
          <p className="text-sm text-ink-3">
            <Trans>正在加载…</Trans>
          </p>
        ) : (
          <SpaceMarkContext.Provider value={spaceMark}>
            {kind === "table" ? (
              // 表格即使没有行也显示，最下面有「+ 新建」
              <>
                <Table
                  key={`${viewKey}|${group}`}
                  ctx={ctx}
                  rows={rows}
                  group={group}
                  memoryKey={`${viewKey}|${group}`}
                />
                {archivedCount > 0 && (
                  <button
                    type="button"
                    onClick={() => setActive("done")}
                    className="mt-3 self-start rounded-sm px-2 py-1 text-xs text-ink-3 transition-colors duration-150 hover:bg-fill hover:text-ink"
                  >
                    <Trans>
                      已收起 {archivedCount} 个完成超过 7 天的任务 · 在「已完成」里查看
                    </Trans>
                  </button>
                )}
              </>
            ) : kind === "timeline" ? (
              <TimelineView ctx={ctx} rows={rows} group={group} />
            ) : kind === "calendar" ? (
              <CalendarView
                tasks={rows}
                today={ctx.today}
                onUpdate={(id, patch) =>
                  ctx.run(() => ctx.actions.update(id, patch))
                }
                onOpen={ctx.open}
              />
            ) : rows.length === 0 ? (
              <p className="py-10 text-sm text-ink-3">
                <Trans>这个视图里没有任务。</Trans>
              </p>
            ) : (
              <Board ctx={ctx} rows={rows} group={group} subGroup={subGroup} />
            )}
          </SpaceMarkContext.Provider>
        )}
      </div>

      {openTask &&
        renderDetail?.(openTask, () => setOpenId(null), {
          title: <DetailTitle ctx={ctx} task={openTask} />,
          properties: (
            <TaskProperties ctx={ctx} task={openTask} columns={detailColumns} />
          ),
          onDelete: actions.remove ? () => deleteTasks([openTask]) : undefined,
        })}
      {saved && editing && (
        <ViewEditor
          view={saved}
          tasks={tasks ?? []}
          people={people}
          workspaces={workspaces}
          properties={properties ?? []}
          statusOptions={statusOptions}
          onChange={saveView}
          onDelete={() => deleteView(saved.id)}
          onClose={() => setEditing(false)}
        />
      )}

      {select && pickedTasks.length > 0 && (
        <BulkBar
          tasks={pickedTasks}
          people={people}
          areaOptions={actions.setAreas ? areaOptions : undefined}
          allSelected={rows.every((x) => pickedSet.has(x._id))}
          onPatch={bulkPatch}
          onToggleArea={actions.setAreas ? bulkArea : undefined}
          onDelete={actions.remove ? bulkDelete : undefined}
          onOpen={
            pickedTasks.length === 1 && ctx.open
              ? () => ctx.open!(pickedTasks[0]._id)
              : undefined
          }
          onSelectAll={() => setPicked(rows.map((x) => x._id))}
          onClear={clearPicked}
        />
      )}
      {error && (
        <div
          role="status"
          className={cn(
            "fixed bottom-6 left-1/2 z-50 -translate-x-1/2 rounded-md bg-ink px-4 py-2.5 text-sm text-canvas shadow-pop",
            pickedTasks.length > 0 && "bottom-20",
          )}
        >
          {error}
        </div>
      )}
      {toast && !error && (
        <div
          role="status"
          className={cn(
            "fixed bottom-6 left-1/2 z-50 flex max-w-[calc(100vw-2rem)] -translate-x-1/2 items-center gap-4 rounded-md bg-ink px-4 py-2.5 text-sm text-canvas shadow-pop",
            pickedTasks.length > 0 && "bottom-20",
          )}
        >
          <span className="min-w-0 truncate">{toast.label}</span>
          {undoStack.at(-1)?.id === toast.id && (
            <button
              type="button"
              onClick={undoLast}
              className="shrink-0 font-medium underline-offset-2 hover:underline"
            >
              <Trans>撤销</Trans>
            </button>
          )}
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
  /** 上方按空间筛选勾选的空间 id（空 = 全部） */
  spaces: string[];
  /** 上方按空间筛选选中的空间（null = 全部） */
  space: string | null;
  /** 在这个视图里新建时默认带上的值，让新任务留在当前视图里 */
  defaults: TaskPatch;
  /** 同上，自定义属性的值（属性 id → 值） */
  defaultProps: Record<string, unknown>;
  /** 打开任务详情（没有详情抽屉时为空） */
  open?: (id: string) => void;
  /** 列宽 */
  cols: Columns;
  /** 可选的领域 */
  areaOptions: AreaOption[];
  /** 领域标签的颜色（选过颜色用选的，没选过按 id 算） */
  areaTag: (id: string) => string;
  /** 领域选项的「⋯」菜单；不能改时为空 */
  areaEdit?: AreaEdit;
  /** 空间的标记（放在标题前面）；表里只有一个空间时为空，不显示。传了 taskId 且可换空间时点它能直接切空间 */
  spaceMark?: (workspaceId: string, taskId?: string) => ReactNode;
  /** 某个空间的状态列表（顺序 = 选择器里的顺序） */
  statusesOf: (workspaceId: string) => StatusOpt[];
  /** 改一个空间的状态列表（整份）；不能改时为空 */
  statusEdit?: (
    workspaceId: string,
    next: StatusOpt[],
    undoLabel: string,
  ) => void;
  /** 自定义属性（id → 定义） */
  defs: PropDefs;
  /** 当前视图显示哪些列、冻结 */
  grid: Grid;
  /** 当前视图的列显示设置（计算等） */
  layout: ViewLayout;
  /** 表头菜单（不能保存设置时为空，表头只能看） */
  view?: ViewActions;
  /** 层级的名字（层级数字 → 名字） */
  levelNames: Record<string, Record<string, string>>;
  /** 改层级的名字（不能保存时为空，只能看） */
  saveLevelNames?: (workspaceId: string, names: Record<string, string>) => void;
  /** 子任务怎么显示（不设 = 平铺） */
  subItems?: SubItems;
  /** 勾选（批量修改，像 Notion）；不传 = 不能勾选（看板、时间线） */
  select?: Selection;
  /** 数字列的显示格式（numberFormat.ts） */
  numFmt: (col: ColumnId) => NumberFormat | undefined;
};

/** 领域选项的编辑（每一项都记一笔撤销） */
type AreaEdit = {
  update: (o: AreaOption, patch: AreaPatch) => void;
  reorder?: (workspaceId: string, ids: string[]) => void;
  remove?: (o: AreaOption) => void;
};

/** 表格左边的勾选（LYC 2026-12-04，像 Notion）：勾了几行，下面出现批量修改的工具条 */
type Selection = {
  has: (id: string) => boolean;
  /** 有没有勾选的行（手机上有勾选时才显示勾选框那一格） */
  any: boolean;
  /** 勾上 / 取消一行；range = 按住 Shift 点时这一组的顺序，从上次点的那一行到这一行全部勾上 */
  toggle: (id: string, range?: string[]) => void;
  /** 一组全选 / 全不选（表头的勾选框） */
  setMany: (ids: string[], on: boolean) => void;
  /** 手机上长按一行开始勾选 */
  touch: boolean;
};

type Grid = {
  visible: ColumnId[];
  template: string;
  /** 最左边勾选框那一格的宽度（0 = 没有这一格） */
  gutter: number;
  /** 勾选框那一格：有冻结列时跟着贴在左边 */
  gutterSticky?: { className: string; style: CSSProperties };
  /** 冻结的列：横向滚动时贴在左边 */
  sticky: (
    id: ColumnId,
  ) => { className: string; style: CSSProperties } | undefined;
};

const END_WIDTH = 64;

/** 按当前视图的隐藏列和冻结列算出表格网格 */
function makeGrid(
  cols: Columns,
  layout: ViewLayout,
  maxFrozen: number,
  ordered: ColumnId[],
  gutter = 0,
): Grid {
  const hidden = new Set(layout.hidden ?? []);
  // 标题列总在最左边（像 Notion 的 Name）
  const visible = [
    "title" as ColumnId,
    ...ordered.filter((id) => id !== "title" && !hidden.has(id)),
  ];
  const width = cols.width;
  // 最后多一格放「+ 新建属性」和「⋯」（像 Notion 表头的最右边）
  const template = [
    ...(gutter ? [`${gutter}px`] : []),
    ...visible.map((id) => `${width(id)}px`),
    `${END_WIDTH}px`,
  ].join(" ");
  let frozenAt = layout.frozen ? visible.indexOf(layout.frozen) : -1;
  // 冻结的部分太宽（窗口窄）就先不冻结，否则右边的列滚不出来（Notion 也是这样）
  const frozenWidth = visible
    .slice(0, frozenAt + 1)
    .reduce((sum, id) => sum + width(id), 0);
  if (frozenWidth > maxFrozen) frozenAt = -1;
  const left = new Map<ColumnId, number>();
  let x = gutter;
  for (let i = 0; i <= frozenAt; i++) {
    left.set(visible[i], x);
    x += width(visible[i]);
  }
  return {
    visible,
    template,
    gutter,
    gutterSticky:
      frozenAt >= 0 && gutter
        ? {
            className:
              "sticky z-[1] bg-canvas group-hover/row:bg-fill group-data-[selected]/row:bg-selected",
            style: { left: 0 },
          }
        : undefined,
    sticky: (id) => {
      const l = left.get(id);
      if (l === undefined) return undefined;
      return {
        // 不透明底色，滚过去的内容不会透出来；行悬停时跟着变色
        className: cn(
          "sticky z-[1] bg-canvas group-hover/row:bg-fill group-data-[selected]/row:bg-selected",
          id === visible[frozenAt] && "border-r border-line",
        ),
        style: { left: l },
      };
    },
  };
}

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

/** 分组标题的颜色：按状态分组用状态色，空组灰色，其他按 key 算（和这一组里标签的颜色一样） */
function groupTagColor(
  ctx: Ctx,
  by: GroupBy,
  key: string,
  sample?: Task,
): string {
  if (!key) return GRAY_TAG;
  if (by === "area") return ctx.areaTag(key);
  if (by === "status")
    return statusLook(ctx, sample?.workspaceId, key, sample?.status).tag;
  if (by === "priority" || by === "dueDate") return GRAY_TAG;
  return tagColor(key);
}

function dueBucketLabel(key: string): ReactNode {
  switch (key) {
    case "past":
      return <Trans>已过截止日</Trans>;
    case "today":
      return <Trans>今天</Trans>;
    case "tomorrow":
      return <Trans>明天</Trans>;
    case "thisWeek":
      return <Trans>本周</Trans>;
    case "nextWeek":
      return <Trans>下周</Trans>;
    case "later":
      return <Trans>以后</Trans>;
    default:
      return <Trans>没有截止日</Trans>;
  }
}

function groupTitle(
  ctx: Ctx,
  by: GroupBy,
  key: string,
  sample: Task,
): ReactNode {
  if (by === "assignee")
    return assigneeName(ctx, key || undefined) ?? <Trans>没有负责人</Trans>;
  if (by === "status")
    return statusLook(ctx, sample?.workspaceId, key, sample?.status).label;
  if (by === "workspace") return ctx.wsName[key];
  if (by === "priority")
    return key ? key.toUpperCase() : <Trans>没有优先级</Trans>;
  if (by === "project")
    return sample.project?.title ?? <Trans>不属于任何项目</Trans>;
  if (by === "area")
    return (
      sample.areas.find((a) => a._id === key)?.title ?? <Trans>没有领域</Trans>
    );
  if (by === "dueDate") return dueBucketLabel(key);
  if (isPropKey(by)) {
    const def = ctx.defs.get(propIdOf(by));
    if (!def || !key) return <Trans>未填写</Trans>;
    if (def.type === "checkbox") return <Trans>已勾选</Trans>;
    if (def.type === "person") return assigneeName(ctx, key);
    return def.options.find((o) => o.id === key)?.name ?? key;
  }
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
  ["repeat", 144],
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
  ["depth", 96],
  ["notes", 224],
  ["logged", 96],
] as const;
export type ColumnWidths = Partial<Record<string, number>>;
const MIN_COL = 40;
const MAX_COL = 1200;
const clampWidth = (w: number) =>
  Math.round(Math.min(MAX_COL, Math.max(MIN_COL, w)));

/** 列宽：服务器存的 + 这次会话里拖过的（null = 恢复默认）。拖动时只改本地，松手才保存。 */
/** 自定义属性列的默认宽度（按类型） */
const PROP_WIDTH: Record<PropertyType, number> = {
  text: 192,
  number: 88,
  select: 128,
  multi_select: 176,
  status: 128,
  person: 104,
  date: 104,
  checkbox: 72,
  url: 176,
};
function defaultWidth(id: ColumnId, defs?: PropDefs) {
  if (isPropKey(id)) return PROP_WIDTH[defs?.get(propIdOf(id))?.type ?? "text"];
  return COLUMNS.find((c) => c[0] === id)![1];
}

function useColumnWidths(
  saved: ColumnWidths | undefined,
  onSave: ((w: Record<string, number>) => void) | undefined,
  defs: PropDefs,
) {
  const [local, setLocal] = useState<Record<string, number | null>>({});
  const width = (id: ColumnId) => {
    const l = local[id];
    const w =
      l === null
        ? defaultWidth(id, defs)
        : (l ?? saved?.[id] ?? defaultWidth(id, defs));
    // 手机竖屏：标题列最多占屏幕的 55%，右边的负责人、状态能露出来（横着滑看更多）
    return id === "title" && isNarrow()
      ? Math.min(w, Math.max(160, Math.round(window.innerWidth * 0.55)))
      : w;
  };
  const set = (id: ColumnId, w: number | null) =>
    setLocal((cur) => ({ ...cur, [id]: w === null ? null : clampWidth(w) }));
  const commit = (id: ColumnId, w: number | null) => {
    set(id, w);
    if (!onSave) return;
    const next: Record<string, number> = {};
    for (const [k, v] of Object.entries({
      ...saved,
      ...local,
      [id]: w === null ? null : clampWidth(w),
    })) {
      if (typeof v === "number") next[k] = v;
    }
    onSave(next);
  };
  return { width, set, commit };
}
type Columns = ReturnType<typeof useColumnWidths>;

/** 每列的表头：类型小图标（和 Notion 的属性类型图标一样）+ 名字；数字列右对齐 */
export const COLUMN_META: Record<
  BuiltinColumn,
  { icon: LucideIcon; right?: boolean; label: () => string }
> = {
  title: { icon: Text, label: () => tGlobal`标题` },
  assignee: { icon: CircleDot, label: () => tGlobal`负责人` },
  status: { icon: Loader, label: () => tGlobal`状态` },
  repeat: { icon: Repeat, label: () => tGlobal`重复` },
  area: { icon: CircleDot, label: () => tGlobal`领域` },
  estimate: { icon: Hash, right: true, label: () => tGlobal`预估` },
  actual: { icon: Hash, right: true, label: () => tGlobal`实际` },
  deps: { icon: ArrowUpRight, label: () => tGlobal`依赖` },
  start: { icon: Calendar, label: () => tGlobal`开始` },
  done: { icon: Calendar, label: () => tGlobal`完成` },
  due: { icon: Calendar, label: () => tGlobal`截止` },
  priority: { icon: CircleDot, label: () => tGlobal`优先级` },
  project: { icon: ArrowUpRight, label: () => tGlobal`项目` },
  parent: { icon: ArrowUpRight, label: () => tGlobal`上一层` },
  children: { icon: ArrowUpRight, label: () => tGlobal`下一层` },
  depth: { icon: Hash, right: true, label: () => tGlobal`层级` },
  notes: { icon: Text, label: () => tGlobal`备注` },
  logged: { icon: SquareCheck, label: () => tGlobal`已写入日历` },
};

/** 自定义属性按类型的图标（和 Notion 的属性类型图标对应） */
const TYPE_ICON: Record<PropertyType, LucideIcon> = {
  text: Text,
  number: Hash,
  select: CircleChevronDown,
  multi_select: List,
  status: Loader,
  person: User,
  date: Calendar,
  checkbox: SquareCheck,
  url: LinkIcon,
};

export function typeLabel(type: PropertyType) {
  switch (type) {
    case "text":
      return tGlobal`文本`;
    case "number":
      return tGlobal`数字`;
    case "select":
      return tGlobal`单选`;
    case "multi_select":
      return tGlobal`多选`;
    case "status":
      return tGlobal`状态`;
    case "person":
      return tGlobal`人员`;
    case "date":
      return tGlobal`日期`;
    case "checkbox":
      return tGlobal`复选框`;
    case "url":
      return tGlobal`链接`;
  }
}

export function statusGroupLabel(g: StatusGroup) {
  switch (g) {
    case "todo":
      return tGlobal`未开始`;
    case "doing":
      return tGlobal`进行中`;
    case "done":
      return tGlobal`完成`;
  }
}

function columnIcon(
  ctx: Ctx,
  col: ColumnId,
): { icon: LucideIcon; right?: boolean } {
  if (!isPropKey(col)) return COLUMN_META[col];
  const def = ctx.defs.get(propIdOf(col));
  return {
    icon: def ? TYPE_ICON[def.type] : Text,
    right: def?.type === "number",
  };
}

/** 拖动表头换列顺序时 dataTransfer 里的类型 */
const COLUMN_DRAG = "application/x-tasktree-column";

/** 表头一格：点名字弹出列菜单（像 Notion），拖动名字换列顺序，右边缘拖动改列宽 */
function Head({ ctx, col }: { ctx: Ctx; col: ColumnId }) {
  const [menu, setMenu] = useState(false);
  const [dropSide, setDropSide] = useState<"left" | "right" | null>(null);
  const view = ctx.view;
  // 标题列固定在最左边，不能拖
  const draggable = !!view && col !== "title";
  const { icon: Icon, right } = columnIcon(ctx, col);
  const label =
    ctx.view?.label(col) ??
    (isPropKey(col)
      ? (ctx.defs.get(propIdOf(col))?.name ?? "")
      : COLUMN_META[col].label());
  const sticky = ctx.grid.sticky(col);
  const sortDir = ctx.view?.sortDir(col);
  return (
    <span
      role="columnheader"
      // 菜单打开时整格提到最上层，不被下面行里冻结的格子盖住
      className={cn("relative flex min-w-0", sticky?.className, menu && "z-30")}
      style={sticky?.style}
      onDragOver={(e) => {
        if (!view || !e.dataTransfer.types.includes(COLUMN_DRAG)) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = "move";
        const r = e.currentTarget.getBoundingClientRect();
        setDropSide(
          col === "title" || e.clientX > r.left + r.width / 2
            ? "right"
            : "left",
        );
      }}
      onDragLeave={() => setDropSide(null)}
      onDrop={(e) => {
        const from = e.dataTransfer.getData(COLUMN_DRAG) as ColumnId;
        const side = dropSide;
        setDropSide(null);
        if (view && from && side && from !== col) {
          e.preventDefault();
          view.move(from, col, side);
        }
      }}
    >
      {/* 放下的位置：一条竖线 */}
      {dropSide && (
        <span
          aria-hidden
          className={cn(
            "pointer-events-none absolute inset-y-0 z-20 w-0.5 bg-accent",
            dropSide === "left" ? "-left-px" : "-right-px",
          )}
        />
      )}
      <button
        type="button"
        draggable={draggable}
        onDragStart={(e) => {
          e.dataTransfer.setData(COLUMN_DRAG, col);
          e.dataTransfer.effectAllowed = "move";
          setMenu(false);
        }}
        title={draggable ? ctx.view?.label(col) : undefined}
        disabled={!ctx.view}
        aria-haspopup="menu"
        aria-expanded={menu}
        onClick={() => setMenu((m) => !m)}
        className={cn(
          "flex min-w-0 flex-1 items-center gap-1.5 px-2 py-1.5 text-xs font-normal text-ink-3 transition-colors duration-150 enabled:hover:bg-fill enabled:hover:text-ink-2",
          draggable && "cursor-grab active:cursor-grabbing",
          right && "justify-end",
          menu && "bg-fill text-ink-2",
        )}
      >
        <Icon size={12} className="shrink-0" />
        <span className="truncate">{label}</span>
        {sortDir &&
          (sortDir === "asc" ? (
            <ArrowUp size={12} className="shrink-0" />
          ) : (
            <ArrowDown size={12} className="shrink-0" />
          ))}
      </button>
      <ResizeHandle col={col} cols={ctx.cols} />
      {menu && ctx.view && (
        <ColumnMenu
          ctx={ctx}
          view={ctx.view}
          col={col}
          onClose={() => setMenu(false)}
        />
      )}
    </span>
  );
}

/** 表头菜单能做的事（作用在当前视图上），由 TasksView 按当前是预设视图还是命名视图实现 */
type ViewActions = {
  sortDir: (col: ColumnId) => "asc" | "desc" | undefined;
  sort: (col: ColumnId, dir: "asc" | "desc") => void;
  canSort: (col: ColumnId) => boolean;
  canFilter: (col: ColumnId) => boolean;
  groupFor: (col: ColumnId) => GroupBy | undefined;
  filter: (col: ColumnId) => void;
  /** 当前是预设视图：筛选会新建一个命名视图 */
  isPreset: boolean;
  group: GroupBy;
  setGroup: (g: GroupBy) => void;
  calc: (col: ColumnId) => CalcFn | undefined;
  setCalc: (col: ColumnId, fn: CalcFn | null) => void;
  frozen?: ColumnId;
  freeze: (col: ColumnId | null) => void;
  hide: (col: ColumnId) => void;
  /** 全部列（按当前顺序，不含标题）、这个视图里隐藏的列、把隐藏的列显示回来（表头最右边的「⋯」） */
  columns: ColumnId[];
  hidden: ColumnId[];
  show: (cols: ColumnId[]) => void;
  /** 列名（内置列可以改成自己的名字，自定义属性就是属性名） */
  label: (col: ColumnId) => string;
  rename: (col: ColumnId, name: string) => void;
  canRename: (col: ColumnId) => boolean;
  def: (col: ColumnId) => PropertyDef | undefined;
  updateProperty?: (id: string, patch: PropPatch) => void;
  /** 能在哪些空间里新建属性（空 = 不能新建） */
  insertSpaces: Workspace[];
  insert: (
    anchor: ColumnId,
    side: "left" | "right",
    workspaceId: string,
    type: PropertyType,
  ) => void;
  duplicate?: (col: ColumnId) => void;
  remove: (col: ColumnId) => void;
  canRemove: (col: ColumnId) => boolean;
  /** 拖动表头换顺序：把 from 放到 to 的左边 / 右边 */
  move: (from: ColumnId, to: ColumnId, side: "left" | "right") => void;
  /** 数字列的显示格式（「编辑属性」）：自定义属性存在属性上，内置的预估 / 实际只影响自己 */
  numberFormat: (col: ColumnId) => NumberFormat | undefined;
  canFormat: (col: ColumnId) => boolean;
  setNumberFormat: (col: ColumnId, fmt: NumberFormat | undefined) => void;
};

function numberStyleLabel(style: NumberStyle) {
  switch (style) {
    case "number":
      return tGlobal`数字`;
    case "comma":
      return tGlobal`带千位分隔符的数字`;
    case "percent":
      return tGlobal`百分比`;
    case "usd":
      return tGlobal`美元`;
    case "cad":
      return tGlobal`加元`;
    case "cny":
      return tGlobal`人民币`;
    case "eur":
      return tGlobal`欧元`;
  }
}

function numberDisplayLabel(d: NumberDisplay) {
  switch (d) {
    case "number":
      return tGlobal`数字`;
    case "bar":
      return tGlobal`条形`;
    case "ring":
      return tGlobal`圆圈`;
  }
}

/** 条形 / 圆圈的「除以」：松手或回车时存；空 = 默认 */
function DivideByInput({
  value,
  placeholder,
  onSave,
}: {
  value: number | undefined;
  placeholder: number;
  onSave: (v: number | undefined) => void;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const save = () => {
    if (draft === null) return;
    const n = draft.trim() === "" ? undefined : Number(draft);
    setDraft(null);
    if (n === undefined || (Number.isFinite(n) && n > 0)) {
      if (n !== value) onSave(n);
    }
  };
  return (
    <input
      inputMode="decimal"
      value={draft ?? (value === undefined ? "" : String(value))}
      placeholder={String(placeholder)}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={save}
      onKeyDown={(e) => isEnterKey(e) && e.currentTarget.blur()}
      className="w-20 rounded-sm border border-line bg-canvas px-2 py-0.5 text-right font-mono text-xs text-ink outline-none focus:border-accent touch:text-base"
    />
  );
}

function calcLabel(fn: CalcFn) {
  switch (fn) {
    case "count":
      return tGlobal`计数`;
    case "filled":
      return tGlobal`已填写`;
    case "empty":
      return tGlobal`未填写`;
    case "percentFilled":
      return tGlobal`已填写百分比`;
    case "sum":
      return tGlobal`求和`;
    case "avg":
      return tGlobal`平均值`;
    case "min":
      return tGlobal`最小值`;
    case "max":
      return tGlobal`最大值`;
  }
}

type MenuPage =
  | { name: "main" }
  | { name: "calc" }
  | { name: "type" }
  | { name: "options" }
  | { name: "insert"; side: "left" | "right"; workspaceId?: string }
  | { name: "format" }
  | { name: "formatStyle" }
  | { name: "formatDecimals" };

/**
 * 列菜单（对照 Notion 的表头菜单）：最上面改名字；自定义属性可以编辑选项、更改类型；
 * 筛选、升序 / 降序、按这列分组、计算；冻结、隐藏；在左侧 / 右侧插入属性、创建属性副本、删除属性。
 * 内置列（标题、状态……）的类型固定，不能改类型、不能删除，名字可以改成自己的（只影响自己）。
 */
function ColumnMenu({
  ctx,
  view,
  col,
  onClose,
}: {
  ctx: Ctx;
  view: ViewActions;
  col: ColumnId;
  onClose: () => void;
}) {
  const { t } = useLingui();
  const [page, setPage] = useState<MenuPage>({ name: "main" });
  const [name, setName] = useState(() => view.label(col));
  const run = (fn: () => void) => () => {
    onClose();
    fn();
  };
  const def = view.def(col);
  const groupBy = view.groupFor(col);
  const calc = view.calc(col);
  const dir = view.sortDir(col);
  const icon = "size-3.5 shrink-0 text-ink-3";
  const item = cn(MENU_ITEM, "justify-start");
  const back = (title: ReactNode, to: MenuPage = { name: "main" }) => (
    <>
      <button type="button" className={item} onClick={() => setPage(to)}>
        <ChevronLeft className={icon} />
        {title}
      </button>
      <div className="my-1 h-px bg-line" />
    </>
  );
  const commitName = () => {
    if (name.trim() && name.trim() !== view.label(col)) view.rename(col, name);
  };

  if (page.name === "calc") {
    return (
      <Popover onClose={onClose} tall>
        {back(<Trans>计算</Trans>)}
        {[null, ...calcFns(col, ctx.defs)].map((fn) => (
          <button
            key={fn ?? "none"}
            type="button"
            role="menuitem"
            className={MENU_ITEM}
            onClick={run(() => view.setCalc(col, fn))}
          >
            {fn ? calcLabel(fn) : <Trans>不计算</Trans>}
            {(calc ?? null) === fn && <Check size={12} />}
          </button>
        ))}
      </Popover>
    );
  }
  if (page.name === "type" && def) {
    return (
      <Popover onClose={onClose} tall>
        {back(<Trans>更改类型</Trans>)}
        {PROPERTY_TYPES.map((type) => {
          const Icon = TYPE_ICON[type];
          return (
            <button
              key={type}
              type="button"
              role="menuitem"
              className={MENU_ITEM}
              onClick={run(
                () =>
                  type !== def.type && view.updateProperty?.(def._id, { type }),
              )}
            >
              <span className="flex items-center gap-2">
                <Icon className={icon} />
                {typeLabel(type)}
              </span>
              {type === def.type && <Check size={12} />}
            </button>
          );
        })}
      </Popover>
    );
  }
  if (
    page.name === "format" ||
    page.name === "formatStyle" ||
    page.name === "formatDecimals"
  ) {
    const fmt = view.numberFormat(col);
    const set = (patch: Partial<NumberFormat>) =>
      view.setNumberFormat(col, { ...fmt, ...patch });
    if (page.name === "formatStyle") {
      return (
        <Popover onClose={onClose} tall>
          {back(<Trans>数字格式</Trans>, { name: "format" })}
          {NUMBER_STYLES.map((style) => (
            <button
              key={style}
              type="button"
              role="menuitem"
              className={MENU_ITEM}
              onClick={() => (
                set({ format: style }),
                setPage({ name: "format" })
              )}
            >
              <span className="flex min-w-0 items-center gap-2">
                {numberStyleLabel(style)}
                <span className="font-mono text-xs text-ink-3">
                  {formatNumber(style === "percent" ? 0.42 : 1234.5, {
                    format: style,
                  })}
                </span>
              </span>
              {(fmt?.format ?? "number") === style && <Check size={12} />}
            </button>
          ))}
        </Popover>
      );
    }
    if (page.name === "formatDecimals") {
      return (
        <Popover onClose={onClose} tall>
          {back(<Trans>小数位数</Trans>, { name: "format" })}
          {[undefined, ...DECIMAL_CHOICES].map((d) => (
            <button
              key={d ?? "default"}
              type="button"
              role="menuitem"
              className={MENU_ITEM}
              onClick={() => (
                set({ decimals: d }),
                setPage({ name: "format" })
              )}
            >
              <span className="flex items-center gap-2">
                {d === undefined ? <Trans>默认</Trans> : d}
                <span className="font-mono text-xs text-ink-3">
                  {formatNumber(fmt?.format === "percent" ? 0.42 : 42, {
                    ...fmt,
                    decimals: d,
                  })}
                </span>
              </span>
              {fmt?.decimals === d && <Check size={12} />}
            </button>
          ))}
        </Popover>
      );
    }
    const display = fmt?.display ?? "number";
    return (
      <Popover onClose={onClose} wide tall>
        {back(<Trans>编辑属性</Trans>)}
        <button
          type="button"
          role="menuitem"
          className={MENU_ITEM}
          onClick={() => setPage({ name: "formatStyle" })}
        >
          <Trans>数字格式</Trans>
          <span className="flex items-center gap-1 text-xs text-ink-3">
            {numberStyleLabel(fmt?.format ?? "number")}
            <ChevronRight size={12} />
          </span>
        </button>
        <button
          type="button"
          role="menuitem"
          className={MENU_ITEM}
          onClick={() => setPage({ name: "formatDecimals" })}
        >
          <Trans>小数位数</Trans>
          <span className="flex items-center gap-1 text-xs text-ink-3">
            {fmt?.decimals === undefined ? <Trans>默认</Trans> : fmt.decimals}
            <ChevronRight size={12} />
          </span>
        </button>
        <div className="my-1 h-px bg-line" />
        <p className="px-2 pb-1.5 pt-1 text-xs text-ink-3">
          <Trans>显示为</Trans>
        </p>
        <div
          className="grid grid-cols-3 gap-1.5 px-1 pb-1"
          role="radiogroup"
          aria-label={t`显示为`}
        >
          {(["number", "bar", "ring"] as const).map((d) => (
            <button
              key={d}
              type="button"
              role="radio"
              aria-checked={display === d}
              onClick={() => set({ display: d })}
              className={cn(
                "flex h-16 flex-col items-center justify-center gap-1.5 rounded-md border text-xs transition-colors duration-150",
                display === d
                  ? "border-accent text-accent"
                  : "border-line text-ink-2 hover:bg-fill",
              )}
            >
              {d === "number" ? (
                <span className="font-mono text-base leading-4">42</span>
              ) : (
                <span className="flex h-4 w-12 items-center justify-center">
                  <NumberVisual
                    display={d}
                    fraction={0.5}
                    className={d === "bar" ? "flex-none w-12" : undefined}
                  />
                </span>
              )}
              {numberDisplayLabel(d)}
            </button>
          ))}
        </div>
        {display !== "number" && (
          <>
            <label className="flex items-center justify-between gap-3 px-2 py-1.5 text-sm text-ink">
              <Trans>除以</Trans>
              <DivideByInput
                value={fmt?.divideBy}
                placeholder={defaultDivideBy(fmt)}
                onSave={(divideBy) => set({ divideBy })}
              />
            </label>
            <label className="flex cursor-pointer items-center justify-between gap-3 px-2 py-1.5 text-sm text-ink">
              <Trans>显示数字</Trans>
              <input
                type="checkbox"
                checked={fmt?.showNumber !== false}
                onChange={(e) =>
                  set({ showNumber: e.target.checked ? undefined : false })
                }
                className="size-4 accent-[var(--color-accent)]"
              />
            </label>
          </>
        )}
        <p className="px-2 pb-1 pt-2 text-xs leading-5 text-ink-3">
          {def ? (
            <Trans>
              改了之后，显示这个属性的所有视图都按这个样子显示（这个空间的人看到的都一样）。
            </Trans>
          ) : (
            <Trans>只改你自己看到的样子，所有视图都一样。</Trans>
          )}
        </p>
      </Popover>
    );
  }
  if (page.name === "options" && def) {
    return (
      <Popover onClose={onClose} wide tall>
        {back(<Trans>编辑选项</Trans>)}
        <OptionsEditor
          def={def}
          onChange={(options) => view.updateProperty?.(def._id, { options })}
        />
      </Popover>
    );
  }
  if (page.name === "insert") {
    // 多个空间、上方没筛选时先选建在哪个空间（属性属于一个空间，只有那个空间的成员看得到）
    const spaces = view.insertSpaces;
    const ws =
      page.workspaceId ?? (spaces.length === 1 ? spaces[0]._id : undefined);
    if (!ws) {
      return (
        <Popover onClose={onClose} tall>
          {back(
            page.side === "left" ? (
              <Trans>在左侧插入</Trans>
            ) : (
              <Trans>在右侧插入</Trans>
            ),
          )}
          <p className="px-2 pb-1 text-xs text-ink-3">
            <Trans>属性建在哪个空间（只有这个空间的成员看得到）</Trans>
          </p>
          {spaces.map((w) => (
            <button
              key={w._id}
              type="button"
              role="menuitem"
              className={MENU_ITEM}
              onClick={() => setPage({ ...page, workspaceId: w._id })}
            >
              <span className="truncate">{w.name}</span>
              <ChevronRight size={12} className="shrink-0 text-ink-3" />
            </button>
          ))}
        </Popover>
      );
    }
    return (
      <Popover onClose={onClose} tall>
        {back(
          <Trans>选择类型</Trans>,
          spaces.length > 1
            ? { name: "insert", side: page.side }
            : { name: "main" },
        )}
        {PROPERTY_TYPES.map((type) => {
          const Icon = TYPE_ICON[type];
          return (
            <button
              key={type}
              type="button"
              role="menuitem"
              className={item}
              onClick={run(() => view.insert(col, page.side, ws, type))}
            >
              <Icon className={icon} />
              {typeLabel(type)}
            </button>
          );
        })}
      </Popover>
    );
  }

  const hasOptions =
    def &&
    (def.type === "select" ||
      def.type === "multi_select" ||
      def.type === "status");
  return (
    <Popover onClose={onClose} tall>
      {view.canRename(col) && (
        <>
          <input
            value={name}
            aria-label={t`属性名字`}
            onChange={(e) => setName(e.target.value.slice(0, 60))}
            onBlur={commitName}
            onKeyDown={(e) => {
              if (isEnterKey(e)) {
                commitName();
                onClose();
              }
            }}
            className="mb-1 w-full rounded-sm border border-line bg-canvas px-2 py-1 text-sm text-ink outline-none focus:border-accent"
          />
          <p className="flex items-center gap-1.5 px-2 pb-1 text-xs text-ink-3">
            {(() => {
              const Icon = columnIcon(ctx, col).icon;
              return <Icon size={12} />;
            })()}
            {def ? typeLabel(def.type) : <Trans>内置属性</Trans>}
            {def && ctx.multiSpace && (
              <span className="truncate">· {ctx.wsName[def.workspaceId]}</span>
            )}
          </p>
          <div className="my-1 h-px bg-line" />
        </>
      )}
      {view.canFormat(col) && (
        <button
          type="button"
          role="menuitem"
          className={MENU_ITEM}
          onClick={() => setPage({ name: "format" })}
        >
          <span className="flex items-center gap-2">
            <SlidersHorizontal className={icon} />
            <Trans>编辑属性</Trans>
          </span>
          <span className="flex items-center gap-1 text-xs text-ink-3">
            {numberStyleLabel(view.numberFormat(col)?.format ?? "number")}
            <ChevronRight size={12} />
          </span>
        </button>
      )}
      {hasOptions && view.updateProperty && (
        <button
          type="button"
          role="menuitem"
          className={MENU_ITEM}
          onClick={() => setPage({ name: "options" })}
        >
          <span className="flex items-center gap-2">
            <Settings2 className={icon} />
            <Trans>编辑选项</Trans>
          </span>
          <ChevronRight size={12} className="text-ink-3" />
        </button>
      )}
      {def && view.updateProperty && (
        <button
          type="button"
          role="menuitem"
          className={MENU_ITEM}
          onClick={() => setPage({ name: "type" })}
        >
          <span className="flex items-center gap-2">
            {(() => {
              const Icon = TYPE_ICON[def.type];
              return <Icon className={icon} />;
            })()}
            <Trans>更改类型</Trans>
          </span>
          <span className="flex items-center gap-1 text-xs text-ink-3">
            {typeLabel(def.type)}
            <ChevronRight size={12} />
          </span>
        </button>
      )}
      {((hasOptions || def) && view.updateProperty) || view.canFormat(col) ? (
        <div className="my-1 h-px bg-line" />
      ) : null}
      {view.canFilter(col) && (
        <button
          type="button"
          role="menuitem"
          className={item}
          onClick={run(() => view.filter(col))}
        >
          <ListFilter className={icon} />
          {view.isPreset ? (
            <Trans>筛选（新建视图）</Trans>
          ) : (
            <Trans>筛选</Trans>
          )}
        </button>
      )}
      {view.canSort(col) && (
        <>
          <button
            type="button"
            role="menuitem"
            className={MENU_ITEM}
            onClick={run(() => view.sort(col, "asc"))}
          >
            <span className="flex items-center gap-2">
              <ArrowUp className={icon} />
              <Trans>升序</Trans>
            </span>
            {dir === "asc" && <Check size={12} />}
          </button>
          <button
            type="button"
            role="menuitem"
            className={MENU_ITEM}
            onClick={run(() => view.sort(col, "desc"))}
          >
            <span className="flex items-center gap-2">
              <ArrowDown className={icon} />
              <Trans>降序</Trans>
            </span>
            {dir === "desc" && <Check size={12} />}
          </button>
        </>
      )}
      {groupBy && (
        <button
          type="button"
          role="menuitem"
          className={item}
          onClick={run(() =>
            view.setGroup(view.group === groupBy ? "none" : groupBy),
          )}
        >
          <Rows3 className={icon} />
          {view.group === groupBy ? (
            <Trans>取消分组</Trans>
          ) : (
            <Trans>按这一列分组</Trans>
          )}
        </button>
      )}
      <button
        type="button"
        role="menuitem"
        className={MENU_ITEM}
        onClick={() => setPage({ name: "calc" })}
      >
        <span className="flex items-center gap-2">
          <Sigma className={icon} />
          <Trans>计算</Trans>
        </span>
        <span className="flex items-center gap-1 text-xs text-ink-3">
          {calc && calcLabel(calc)}
          <ChevronRight size={12} />
        </span>
      </button>
      <div className="my-1 h-px bg-line" />
      {view.frozen !== col && (
        <button
          type="button"
          role="menuitem"
          className={item}
          onClick={run(() => view.freeze(col))}
        >
          <Pin className={icon} />
          <Trans>冻结到这一列</Trans>
        </button>
      )}
      {/* 任何一列的菜单里都能取消冻结（冻结的那一列可能已经滚出去了） */}
      {view.frozen && (
        <button
          type="button"
          role="menuitem"
          className={item}
          onClick={run(() => view.freeze(null))}
        >
          <PinOff className={icon} />
          <Trans>取消冻结</Trans>
        </button>
      )}
      {col !== "title" && (
        <button
          type="button"
          role="menuitem"
          className={item}
          onClick={run(() => view.hide(col))}
        >
          <EyeOff className={icon} />
          <Trans>隐藏</Trans>
        </button>
      )}
      {view.insertSpaces.length > 0 && (
        <>
          <div className="my-1 h-px bg-line" />
          {col !== "title" && (
            <button
              type="button"
              role="menuitem"
              className={item}
              onClick={() => setPage({ name: "insert", side: "left" })}
            >
              <ArrowLeftToLine className={icon} />
              <Trans>在左侧插入</Trans>
            </button>
          )}
          <button
            type="button"
            role="menuitem"
            className={item}
            onClick={() => setPage({ name: "insert", side: "right" })}
          >
            <ArrowRightToLine className={icon} />
            <Trans>在右侧插入</Trans>
          </button>
        </>
      )}
      {def && view.duplicate && (
        <button
          type="button"
          role="menuitem"
          className={item}
          onClick={run(() => view.duplicate!(col))}
        >
          <Copy className={icon} />
          <Trans>创建属性副本</Trans>
        </button>
      )}
      {view.canRemove(col) && (
        <button
          type="button"
          role="menuitem"
          className={cn(item, "hover:text-danger")}
          onClick={run(() => view.remove(col))}
        >
          <Trash2 className={icon} />
          <Trans>删除属性</Trans>
        </button>
      )}
    </Popover>
  );
}

/**
 * 编辑单选 / 多选 / 状态属性的选项：改名、删除、新增；状态的选项分成未开始 / 进行中 / 完成三组（像 Notion）。
 * 删掉的选项，任务上的值读的时候当作没填。
 */
function OptionsEditor({
  def,
  onChange,
}: {
  def: PropertyDef;
  onChange: (options: PropOption[]) => void;
}) {
  const { t } = useLingui();
  const [draft, setDraft] = useState<Record<string, string>>({});
  const [adding, setAdding] = useState<{
    group?: StatusGroup;
    name: string;
  } | null>(null);
  const options = def.options;
  const save = (next: PropOption[]) => onChange(next);
  const rename = (id: string) => {
    const v = draft[id]?.trim();
    setDraft(({ [id]: _, ...rest }) => rest);
    if (v && v !== options.find((o) => o.id === id)?.name)
      save(
        options.map((o) => (o.id === id ? { ...o, name: v.slice(0, 60) } : o)),
      );
  };
  const add = () => {
    const v = adding?.name.trim();
    if (!v) return setAdding(null);
    save([
      ...options,
      {
        id: newOptionId(options),
        name: v.slice(0, 60),
        ...(adding?.group ? { group: adding.group } : {}),
      },
    ]);
    setAdding({ ...adding!, name: "" });
  };
  const row = (o: PropOption) => (
    <div key={o.id} className="flex items-center gap-1">
      <input
        value={draft[o.id] ?? o.name}
        aria-label={t`选项名字`}
        onChange={(e) => setDraft((d) => ({ ...d, [o.id]: e.target.value }))}
        onBlur={() => rename(o.id)}
        onKeyDown={(e) => isEnterKey(e) && e.currentTarget.blur()}
        className={cn(
          TAG,
          "min-w-0 flex-1 bg-fill py-1 text-sm outline-none focus:ring-1 focus:ring-accent",
        )}
      />
      <button
        type="button"
        aria-label={t`删除选项 ${o.name}`}
        onClick={() => save(options.filter((x) => x.id !== o.id))}
        className="grid size-6 shrink-0 place-items-center rounded-sm text-ink-3 hover:bg-line/60 hover:text-danger"
      >
        <X size={12} />
      </button>
    </div>
  );
  const addRow = (group?: StatusGroup) =>
    adding && adding.group === group ? (
      <input
        autoFocus
        value={adding.name}
        aria-label={t`新选项`}
        placeholder={t`新选项…`}
        onChange={(e) => setAdding({ group, name: e.target.value })}
        onBlur={add}
        onKeyDown={(e) => {
          if (isEnterKey(e)) add();
          if (e.key === "Escape") {
            e.stopPropagation();
            setAdding(null);
          }
        }}
        className="w-full rounded-sm border border-line bg-canvas px-2 py-1 text-sm text-ink outline-none placeholder:text-ink-3 focus:border-accent"
      />
    ) : (
      <button
        type="button"
        className={cn(MENU_ITEM, "justify-start text-ink-3")}
        onClick={() => setAdding({ group, name: "" })}
      >
        <Plus size={12} />
        <Trans>添加选项</Trans>
      </button>
    );
  if (def.type === "status") {
    return (
      <div className="space-y-2 px-1">
        {STATUS_GROUPS.map((g) => (
          <div key={g} className="space-y-1">
            <p className="text-xs text-ink-3">{statusGroupLabel(g)}</p>
            {orderedStatus(options)
              .filter((o) => (o.group ?? "todo") === g)
              .map(row)}
            {addRow(g)}
          </div>
        ))}
      </div>
    );
  }
  return (
    <div className="space-y-1 px-1">
      {options.map(row)}
      {addRow()}
    </div>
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
        if (drag.current)
          cols.set(col, drag.current.w + e.clientX - drag.current.x);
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
          cols.commit(
            col,
            cols.width(col) + (e.key === "ArrowRight" ? step : -step),
          );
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

/** 像 Notion 的选项标签（LYC 2026-12-07 起带颜色：颜色由 id 算，见 tagColor.ts）；不传颜色的是中性灰 */
const TAG =
  "inline-flex max-w-full items-center rounded-sm bg-fill px-1.5 text-sm leading-5 text-ink-2";

/** 按人分组时：自己排第一，然后是其他成员、AI，没有负责人的放最后 */
function groupOrder(ctx: Ctx, group: GroupBy): string[] | undefined {
  const personProp =
    isPropKey(group) && ctx.defs.get(propIdOf(group))?.type === "person";
  if (group !== "assignee" && !personProp) return undefined;
  const people = [...ctx.people].sort(
    (a, b) => Number(b.isMe) - Number(a.isMe),
  );
  return [...people.map((p) => p.userId), AI_ASSIGNEE];
}

const EXPANDED_KEY = "tasks.expanded";
function loadExpanded(): ReadonlySet<string> {
  try {
    const v: unknown = JSON.parse(localStorage.getItem(EXPANDED_KEY) ?? "[]");
    return new Set(
      Array.isArray(v)
        ? v.filter((x): x is string => typeof x === "string")
        : [],
    );
  } catch {
    return new Set();
  }
}
function saveExpanded(ids: ReadonlySet<string>) {
  try {
    // 只存 id，最多 500 个（最近展开的在后面）
    localStorage.setItem(EXPANDED_KEY, JSON.stringify([...ids].slice(-500)));
  } catch {
    /* 存不了就只在这次打开里有效 */
  }
}

const COLLAPSED_KEY = "tasktree.collapsedGroups";
function readCollapsed(): Record<string, string[]> {
  try {
    const v: unknown = JSON.parse(localStorage.getItem(COLLAPSED_KEY) ?? "{}");
    return v && typeof v === "object" && !Array.isArray(v)
      ? (v as Record<string, string[]>)
      : {};
  } catch {
    return {};
  }
}
function loadCollapsed(memoryKey: string): ReadonlySet<string> {
  const v = readCollapsed()[memoryKey];
  return new Set(
    Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [],
  );
}
function saveCollapsed(memoryKey: string, keys: ReadonlySet<string>) {
  try {
    const all = readCollapsed();
    if (keys.size) all[memoryKey] = [...keys].slice(-200);
    else delete all[memoryKey];
    localStorage.setItem(COLLAPSED_KEY, JSON.stringify(all));
  } catch {
    /* 存不了就只在这次打开里有效 */
  }
}

function Table({
  ctx,
  rows,
  group,
  memoryKey,
}: {
  ctx: Ctx;
  rows: Task[];
  group: GroupBy;
  memoryKey: string;
}) {
  const groups = groupTasks(
    rows,
    group,
    groupOrder(ctx, group),
    ctx.defs,
    ctx.today,
  );
  // 分组可以折叠（像 Notion 的 ▼ LYC）；折叠了哪些组按「视图 + 分组方式」记在这台设备上，刷新、换视图回来都还在
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(() =>
    loadCollapsed(memoryKey),
  );
  const toggle = (key: string) =>
    setCollapsed((c) => {
      const next = new Set(c);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      saveCollapsed(memoryKey, next);
      return next;
    });
  // 嵌套显示时哪些任务展开了（记在这台设备上，刷新后还在）
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(loadExpanded);
  // deep（⌥ 点箭头）：这个任务连同下面所有层一起展开 / 收起（LYC 2026-12-07「一键展开下面的子任务」）
  const toggleRow = (id: string, deep = false) =>
    setExpanded((c) => {
      const next = new Set(c);
      const open = !next.has(id);
      for (const x of deep ? [id, ...descendantIds(rows, id)] : [id]) {
        if (open) next.add(x);
        else next.delete(x);
      }
      saveExpanded(next);
      return next;
    });
  // 换空间时回到最左边（不然新空间一打开标题列在屏幕外）
  const scroller = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (scroller.current) scroller.current.scrollLeft = 0;
  }, [ctx.space]);
  // 每组显示出来的行（折叠的组没有）；Shift 点勾选框时按这个顺序勾一段
  const shown = groups.map((g) => ({
    g,
    shut: collapsed.has(g.key),
    list: collapsed.has(g.key)
      ? []
      : ctx.subItems === "nested"
        ? nestRows(g.tasks, expanded)
        : g.tasks.map((task): NestedRow<Task> => ({
            task,
            level: 0,
            kids: 0,
            rails: [],
          })),
  }));
  const order = shown.flatMap((x) => x.list.map((r) => r.task._id));
  const gutter = ctx.grid.gutter;
  // 左边留出勾选框那一格（像 Notion，勾选框在标题左边的页边上），标题列仍和上面的标题对齐
  const inset = { paddingLeft: 8 + gutter };
  return (
    // 触摸设备上不撑满剩下的高度：表格下面的空白不属于横向滚动区，在那里左右滑是切换视图（useSwipeNav），不是滚表格
    <div
      ref={scroller}
      className={cn(
        "flex-1 overflow-x-auto pb-6 touch:flex-none",
        gutter ? "-mr-2 max-sm:-ml-2 sm:-ml-9" : "-mx-2",
      )}
    >
      <OverflowTooltip container={scroller} />
      <div role="table" className="min-w-max">
        {/* 不分组时表头只在最上面；分组时每组下面各有一行表头（像 Notion） */}
        {(group === "none" || groups.length === 0) && (
          <HeaderRow ctx={ctx} ids={rows.map((r) => r._id)} />
        )}
        {shown.map(({ g, shut, list }) => {
          return (
            <div key={g.key} role="rowgroup">
              {group !== "none" && (
                <button
                  type="button"
                  aria-expanded={!shut}
                  onClick={() => toggle(g.key)}
                  // 横向滚动时组名留在左边
                  className="sticky left-0 flex items-center gap-2 px-2 pb-1 pt-5 text-sm"
                  style={inset}
                >
                  <ChevronDown
                    size={14}
                    className={cn(
                      "text-ink-3 transition-transform duration-150 motion-reduce:transition-none",
                      shut && "-rotate-90",
                    )}
                  />
                  <span
                    className={cn(
                      TAG,
                      "text-sm font-medium",
                      groupTagColor(ctx, group, g.key, g.tasks[0]),
                    )}
                  >
                    {groupTitle(ctx, group, g.key, g.tasks[0])}
                  </span>
                  <span className="font-mono text-xs text-ink-3">
                    {g.tasks.length}
                  </span>
                </button>
              )}
              {!shut && group !== "none" && (
                <HeaderRow ctx={ctx} ids={g.tasks.map((x) => x._id)} />
              )}
              {list.map(({ task, level, kids, rails, join }) => (
                <TaskRow
                  key={task._id}
                  ctx={ctx}
                  task={task}
                  order={order}
                  nest={
                    ctx.subItems === "nested"
                      ? {
                          level,
                          kids,
                          rails,
                          join,
                          open: expanded.has(task._id),
                          onToggle: (deep) => toggleRow(task._id, deep),
                        }
                      : undefined
                  }
                />
              ))}
              {!shut && <AddRow ctx={ctx} group={group} groupKey={g.key} />}
              {!shut && <CalcRow ctx={ctx} tasks={g.tasks} />}
            </div>
          );
        })}
        {groups.length === 0 && (
          <>
            <p className="px-2 pb-2 pt-6 text-sm text-ink-3" style={inset}>
              <Trans>这个视图里没有任务。</Trans>
            </p>
            <AddRow ctx={ctx} group="none" groupKey="" />
          </>
        )}
      </div>
    </div>
  );
}

/** 时间线布局：和表格同样的行和分组，交给 Timeline 画 */
function TimelineView({
  ctx,
  rows,
  group,
}: {
  ctx: Ctx;
  rows: Task[];
  group: GroupBy;
}) {
  const groups = groupTasks(
    rows,
    group,
    groupOrder(ctx, group),
    ctx.defs,
    ctx.today,
  ).map((g) => ({
    key: g.key,
    title: group === "none" ? null : groupTitle(ctx, group, g.key, g.tasks[0]),
    tasks: g.tasks,
  }));
  return (
    <Timeline
      groups={groups}
      today={ctx.today}
      onUpdate={(id, patch) => ctx.run(() => ctx.actions.update(id, patch))}
      onOpen={ctx.open}
    />
  );
}

/** 一行表头（列名 + 类型图标）；最左边的勾选框 = 这一组全选 / 全不选 */
function HeaderRow({ ctx, ids }: { ctx: Ctx; ids: string[] }) {
  const { t } = useLingui();
  const sel = ctx.select;
  const picked = sel ? ids.filter((id) => sel.has(id)).length : 0;
  const all = ids.length > 0 && picked === ids.length;
  return (
    <div
      role="row"
      className="group/head grid border-b border-line"
      style={{ gridTemplateColumns: ctx.grid.template }}
    >
      {ctx.grid.gutter > 0 && (
        <span
          role="columnheader"
          className={cn(
            "flex items-center justify-center",
            ctx.grid.gutterSticky?.className,
          )}
          style={ctx.grid.gutterSticky?.style}
        >
          {sel && ids.length > 0 && (
            <SelectBox
              checked={all}
              mixed={picked > 0 && !all}
              label={all ? t`全部取消勾选` : t`全部勾选`}
              onClick={() => sel.setMany(ids, !all)}
              className={cn(
                picked === 0 &&
                  !sel.any &&
                  "opacity-0 group-hover/head:opacity-100 focus-visible:opacity-100",
              )}
            />
          )}
        </span>
      )}
      {ctx.grid.visible.map((id) => (
        <Head key={id} ctx={ctx} col={id} />
      ))}
      {ctx.view && <HeadEnd ctx={ctx} view={ctx.view} />}
    </div>
  );
}

/** 表头最右边（像 Notion）：「+」新建属性（加在最后一列），「⋯」看全部属性、隐藏 / 显示 */
function HeadEnd({ ctx, view }: { ctx: Ctx; view: ViewActions }) {
  const { t } = useLingui();
  const [menu, setMenu] = useState<"add" | "props" | null>(null);
  const btn = (on: boolean) =>
    cn(
      "grid size-6 place-items-center rounded-sm text-ink-3 transition-colors duration-150 hover:bg-fill hover:text-ink-2",
      on && "bg-fill text-ink-2",
    );
  const last =
    view.columns.filter((c) => !view.hidden.includes(c)).at(-1) ?? "title";
  return (
    <span
      role="columnheader"
      className={cn("relative flex items-center gap-0.5 px-1", menu && "z-30")}
    >
      {view.insertSpaces.length > 0 && (
        <span className="relative">
          <button
            type="button"
            aria-haspopup="menu"
            aria-expanded={menu === "add"}
            aria-label={t`新建属性`}
            title={t`新建属性`}
            onClick={() => setMenu((m) => (m === "add" ? null : "add"))}
            className={btn(menu === "add")}
          >
            <Plus size={14} />
          </button>
          {menu === "add" && (
            <AddPropertyMenu
              view={view}
              anchor={last}
              onClose={() => setMenu(null)}
            />
          )}
        </span>
      )}
      <span className="relative">
        <button
          type="button"
          aria-haspopup="menu"
          aria-expanded={menu === "props"}
          aria-label={t`属性`}
          title={t`属性`}
          onClick={() => setMenu((m) => (m === "props" ? null : "props"))}
          className={btn(menu === "props")}
        >
          <Ellipsis size={14} />
        </button>
        {menu === "props" && (
          <PropertiesMenu ctx={ctx} view={view} onClose={() => setMenu(null)} />
        )}
      </span>
    </span>
  );
}

/** 「+」：选空间（多个空间、上方没筛选时）→ 选类型 → 建在最后一列后面 */
function AddPropertyMenu({
  view,
  anchor,
  onClose,
}: {
  view: ViewActions;
  anchor: ColumnId;
  onClose: () => void;
}) {
  const spaces = view.insertSpaces;
  const [ws, setWs] = useState<string | undefined>(
    spaces.length === 1 ? spaces[0]._id : undefined,
  );
  const icon = "size-3.5 shrink-0 text-ink-3";
  if (!ws) {
    return (
      <Popover onClose={onClose} align="right" tall>
        <p className="px-2 pb-1 pt-0.5 text-xs text-ink-3">
          <Trans>属性建在哪个空间（只有这个空间的成员看得到）</Trans>
        </p>
        {spaces.map((w) => (
          <button
            key={w._id}
            type="button"
            role="menuitem"
            className={MENU_ITEM}
            onClick={() => setWs(w._id)}
          >
            <span className="truncate">{w.name}</span>
            <ChevronRight size={12} className="shrink-0 text-ink-3" />
          </button>
        ))}
      </Popover>
    );
  }
  return (
    <Popover onClose={onClose} align="right" tall>
      {spaces.length > 1 ? (
        <>
          <button
            type="button"
            className={cn(MENU_ITEM, "justify-start")}
            onClick={() => setWs(undefined)}
          >
            <ChevronLeft className={icon} />
            <Trans>选择类型</Trans>
          </button>
          <div className="my-1 h-px bg-line" />
        </>
      ) : (
        <p className="px-2 pb-1 pt-0.5 text-xs text-ink-3">
          <Trans>选择类型</Trans>
        </p>
      )}
      {PROPERTY_TYPES.map((type) => {
        const Icon = TYPE_ICON[type];
        return (
          <button
            key={type}
            type="button"
            role="menuitem"
            className={cn(MENU_ITEM, "justify-start")}
            onClick={() => {
              onClose();
              view.insert(anchor, "right", ws, type);
            }}
          >
            <Icon className={icon} />
            {typeLabel(type)}
          </button>
        );
      })}
    </Popover>
  );
}

/** 「⋯」：这个视图的全部属性，点眼睛隐藏 / 显示（像 Notion 视图设置里的「属性」） */
function PropertiesMenu({
  ctx,
  view,
  onClose,
}: {
  ctx: Ctx;
  view: ViewActions;
  onClose: () => void;
}) {
  const hidden = new Set(view.hidden);
  const shown = view.columns.filter((c) => !hidden.has(c));
  const off = view.columns.filter((c) => hidden.has(c));
  const row = (col: ColumnId, isShown: boolean) => {
    const { icon: Icon } = columnIcon(ctx, col);
    return (
      <button
        key={col}
        type="button"
        role="menuitemcheckbox"
        aria-checked={isShown}
        className={MENU_ITEM}
        onClick={() => (isShown ? view.hide(col) : view.show([col]))}
      >
        <span className="flex min-w-0 items-center gap-2">
          <Icon size={12} className="shrink-0 text-ink-3" />
          <span className={cn("truncate", !isShown && "text-ink-3")}>
            {view.label(col)}
          </span>
        </span>
        {isShown ? (
          <Eye size={12} className="shrink-0 text-ink-2" />
        ) : (
          <EyeOff size={12} className="shrink-0 text-ink-3" />
        )}
      </button>
    );
  };
  return (
    <Popover onClose={onClose} align="right" tall>
      <p className="px-2 pb-1 pt-0.5 text-xs text-ink-3">
        <Trans>显示的属性</Trans>
      </p>
      {shown.map((c) => row(c, true))}
      {off.length > 0 && (
        <>
          <div className="my-1 h-px bg-line" />
          <div className="flex items-center justify-between px-2 pb-1 pt-0.5 text-xs text-ink-3">
            <Trans>隐藏的属性</Trans>
            <button
              type="button"
              className="rounded-sm px-1 text-ink-2 hover:bg-fill hover:text-ink"
              onClick={() => view.show(off)}
            >
              <Trans>全部显示</Trans>
            </button>
          </div>
          {off.map((c) => row(c, false))}
        </>
      )}
    </Popover>
  );
}

/** 每组最下面的计算行（像 Notion）：只在这个视图设了计算时出现 */
/** 这几种计算的结果和这一列的值是同一个单位，按这一列的格式显示（计数、百分比不按） */
const CALC_KEEPS_FORMAT: ReadonlySet<CalcFn> = new Set([
  "sum",
  "avg",
  "min",
  "max",
]);

function CalcRow({ ctx, tasks }: { ctx: Ctx; tasks: Task[] }) {
  const { i18n } = useLingui();
  const calc = ctx.layout.calc ?? {};
  if (!ctx.grid.visible.some((id) => calc[id])) return null;
  return (
    <div
      role="row"
      className="grid"
      style={{ gridTemplateColumns: ctx.grid.template }}
    >
      {ctx.grid.gutter > 0 && (
        <span
          aria-hidden
          className={ctx.grid.gutterSticky?.className}
          style={ctx.grid.gutterSticky?.style}
        />
      )}
      {ctx.grid.visible.map((id) => {
        const fn = calc[id];
        const value = fn ? calculate(tasks, id, fn, ctx.defs) : null;
        const sticky = ctx.grid.sticky(id);
        return (
          <div
            key={id}
            role="cell"
            title={fn ? calcLabel(fn) : undefined}
            className={cn(
              "flex min-h-7 min-w-0 items-center justify-end gap-1.5 whitespace-nowrap px-2 text-xs",
              sticky?.className,
            )}
            style={sticky?.style}
          >
            {fn && value !== null && (
              <>
                {/* 窄列只显示数字，名字放在悬停提示里 */}
                {ctx.cols.width(id) >= 112 && (
                  <span className="truncate text-ink-3">{calcLabel(fn)}</span>
                )}
                <span className="font-mono text-ink-2">
                  {fn === "percentFilled"
                    ? `${value}%`
                    : CALC_KEEPS_FORMAT.has(fn) && ctx.numFmt(id)
                      ? formatNumber(value, ctx.numFmt(id), i18n.locale)
                      : value}
                </span>
              </>
            )}
          </div>
        );
      })}
    </div>
  );
}

/** 点标题前的空间标记直接切换空间（LYC 2026-12-11） */
function SpaceSwitch({
  ws,
  workspaces,
  onPick,
}: {
  ws: Workspace;
  workspaces: readonly Workspace[];
  onPick: (workspaceId: string) => void;
}) {
  const { t } = useLingui();
  const [open, setOpen] = useState(false);
  return (
    <span className="relative inline-flex">
      <button
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={t`切换空间（当前：${ws.name}）`}
        title={ws.name}
        onClick={(e) => {
          e.stopPropagation();
          setOpen((o) => !o);
        }}
        className="inline-flex cursor-pointer rounded-sm transition-opacity duration-150 hover:opacity-80 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ink-3"
      >
        <SpaceMark ws={ws} />
      </button>
      {open && (
        <Popover onClose={() => setOpen(false)}>
          {workspaces.map((item) => (
            <button
              key={item._id}
              type="button"
              role="menuitemradio"
              aria-checked={item._id === ws._id}
              className={cn(MENU_ITEM, "justify-between")}
              onClick={(e) => {
                e.stopPropagation();
                setOpen(false);
                if (item._id !== ws._id) onPick(item._id);
              }}
            >
              <span className="flex min-w-0 items-center gap-2">
                <SpaceMark ws={item} />
                <span className="truncate">{item.name}</span>
              </span>
              {item._id === ws._id && (
                <Check size={12} className="shrink-0 text-ink" />
              )}
            </button>
          ))}
        </Popover>
      )}
    </span>
  );
}

/**
 * 每组最下面的「+ 新建」（像 Notion）：点开输入标题，回车建一条，并带上这一组的值
 *（按负责人分组就指派给这个人，按状态 / 优先级分组就用这个状态 / 优先级）。
 * 建在上方筛选的空间里；没筛选时用第一个空间，但如果这个人不在那个空间，就换到他所在的空间（私人任务不能指给 cxuq）。
 * 多空间视图里可以在输入框前面点空间标记切换要建到哪个空间。
 */
function AddRow({
  ctx,
  group,
  groupKey,
}: {
  ctx: Ctx;
  group: GroupBy;
  groupKey: string;
}) {
  const { t } = useLingui();
  const [editing, setEditing] = useState(false);
  const [title, setTitle] = useState("");
  const [pickedSpace, setPickedSpace] = useState<string | undefined>(undefined);
  const [spaceMenuOpen, setSpaceMenuOpen] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (editing) inputRef.current?.focus({ preventScroll: true });
  }, [editing]);

  // 不替 LYC 定状态（LYC 2026-12-03）：只有视图的条件或分组要求时才带上
  const patch: TaskPatch = { ...ctx.defaults };
  if (group === "assignee" && groupKey) patch.assigneeId = groupKey;
  if (group === "status" && groupKey) {
    if (isCustomStatus(groupKey)) patch.statusOption = groupKey;
    else patch.status = groupKey as Status;
  }
  if (group === "priority" && groupKey) patch.priority = groupKey as Priority;
  // 按截止日分组：在「今天」「明天」下面新建就截止在那天
  if (group === "dueDate" && (groupKey === "today" || groupKey === "tomorrow"))
    patch.dueDate = resolveDay(groupKey, ctx.today);
  let defaultTarget =
    (group === "workspace" ? groupKey : ctx.space) ?? ctx.workspaces[0]?._id;
  const person = patch.assigneeId
    ? ctx.personById.get(patch.assigneeId)
    : undefined;
  if (person && defaultTarget && !person.workspaceIds.includes(defaultTarget))
    defaultTarget = person.workspaceIds[0];
  // 按自定义属性分组：新任务建在这个属性的空间里，并填上这一组的值
  const props: Record<string, unknown> = { ...ctx.defaultProps };
  const groupDef = isPropKey(group) ? ctx.defs.get(propIdOf(group)) : undefined;
  if (groupDef && groupKey) {
    props[groupDef._id] = propValueFor(groupDef, groupKey);
    defaultTarget = groupDef.workspaceId;
  }

  // 多空间且没被当前分组锁死在某个空间时，允许在「+ 新建」里选空间
  const locked = group === "workspace" || !!(groupDef && groupKey);
  const visibleSpaces = ctx.spaces.length
    ? ctx.workspaces.filter((w) => ctx.spaces.includes(w._id))
    : ctx.workspaces;
  const eligibleSpaces = person
    ? visibleSpaces.filter((w) => person.workspaceIds.includes(w._id))
    : visibleSpaces;
  const allowedSpaces = eligibleSpaces.length ? eligibleSpaces : visibleSpaces;
  const canPickSpace = !locked && allowedSpaces.length > 1;
  const target =
    canPickSpace &&
    pickedSpace &&
    allowedSpaces.some((w) => w._id === pickedSpace)
      ? pickedSpace
      : defaultTarget;
  const targetWs = target
    ? ctx.workspaces.find((w) => w._id === target)
    : undefined;

  const submit = () => {
    const value = title.trim();
    setTitle("");
    if (!value || !target) return;
    const ws = target;
    const { setProp } = ctx.actions;
    // 属性只能填在同一个空间的任务上
    const fill = Object.entries(props).filter(
      ([id]) => ctx.defs.get(id)?.workspaceId === ws,
    );
    ctx.run(async () => {
      const id = await ctx.actions.create(
        ws,
        value,
        patch,
        undefined,
        Object.fromEntries(fill),
      );
      if (id && setProp)
        for (const [propertyId, v] of fill) await setProp(id, propertyId, v);
    });
  };

  if (!editing) {
    return (
      <button
        type="button"
        onClick={() => setEditing(true)}
        className="flex min-h-9 w-full items-center border-b border-line/70 px-2 text-left text-sm text-ink-3 transition-colors duration-150 hover:bg-fill hover:text-ink-2"
        style={{ paddingLeft: 8 + ctx.grid.gutter }}
      >
        <span
          className="sticky flex items-center gap-2"
          style={{ left: 8 + ctx.grid.gutter }}
        >
          <Plus size={14} />
          <Trans>新建</Trans>
        </span>
      </button>
    );
  }
  return (
    <div
      className="flex min-h-9 w-full items-center border-b border-line/70 px-2"
      style={{ paddingLeft: 8 + ctx.grid.gutter }}
    >
      <div
        className="sticky flex w-full max-w-[min(36rem,calc(100vw-3rem))] items-center gap-2"
        style={{ left: 8 + ctx.grid.gutter }}
      >
        {canPickSpace && targetWs ? (
          <span className="relative inline-flex shrink-0">
            <button
              type="button"
              aria-haspopup="menu"
              aria-expanded={spaceMenuOpen}
              aria-label={t`选择空间（当前：${targetWs.name}）`}
              title={targetWs.name}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => setSpaceMenuOpen((o) => !o)}
              className="inline-flex cursor-pointer items-center gap-0.5 rounded-sm transition-opacity duration-150 hover:opacity-80 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ink-3"
            >
              <SpaceMark ws={targetWs} />
              <ChevronDown size={11} className="text-ink-3" />
            </button>
            {spaceMenuOpen && (
              <Popover
                onClose={() => {
                  setSpaceMenuOpen(false);
                  inputRef.current?.focus({ preventScroll: true });
                }}
              >
                {allowedSpaces.map((w) => (
                  <button
                    key={w._id}
                    type="button"
                    role="menuitemradio"
                    aria-checked={w._id === targetWs._id}
                    className={cn(MENU_ITEM, "justify-between")}
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => {
                      setPickedSpace(w._id);
                      setSpaceMenuOpen(false);
                      inputRef.current?.focus({ preventScroll: true });
                    }}
                  >
                    <span className="flex min-w-0 items-center gap-2">
                      <SpaceMark ws={w} />
                      <span className="truncate">{w.name}</span>
                    </span>
                    {w._id === targetWs._id && (
                      <Check size={12} className="shrink-0 text-ink" />
                    )}
                  </button>
                ))}
              </Popover>
            )}
          </span>
        ) : (
          <Plus size={14} className="shrink-0 text-ink-3" />
        )}
        <input
          ref={inputRef}
          value={title}
          aria-label={t`新建任务`}
          onChange={(e) => setTitle(e.target.value)}
          onKeyDown={(e) => {
            // 回车建好后留在输入框，可以连续加；Esc 收起
            if (isEnterKey(e)) submit();
            if (e.key === "Escape") {
              setTitle("");
              setSpaceMenuOpen(false);
              setEditing(false);
            }
          }}
          onBlur={() => {
            if (spaceMenuOpen) return;
            submit();
            setEditing(false);
          }}
          className="min-w-0 flex-1 bg-transparent py-1 text-sm text-ink outline-none"
        />
      </div>
    </div>
  );
}

const CELL = "flex min-h-9 items-center px-2 text-sm";

/** 一个任务每一列的编辑器（表格的一行和详情抽屉的属性共用）：[格子的 class, 内容] */
function useTaskCells(
  ctx: Ctx,
  task: Task,
): Record<BuiltinColumn, [string, ReactNode]> {
  const { t } = useLingui();
  const up = (patch: TaskPatch) =>
    ctx.run(() => ctx.actions.update(task._id, patch));
  const cell = CELL;
  return {
    title: [
      cell,
      <>
        {ctx.spaceMark && (
          <span className="mr-1.5 flex shrink-0">
            {ctx.spaceMark(task.workspaceId, task._id)}
          </span>
        )}
        {ctx.open && isTouch() ? (
          // 手机上（像 Notion）：点标题打开详情，在详情里改标题；不然一点就弹键盘
          <button
            type="button"
            onClick={() => ctx.open!(task._id)}
            className={cn(
              "min-w-0 flex-1 truncate py-1 text-left font-medium text-ink",
              task.status === "done" && "text-ink-2",
              task.status === "cancelled" && "text-ink-3",
            )}
          >
            {task.title || <span className="text-ink-3">{t`（无标题）`}</span>}
          </button>
        ) : (
          <TextCell
            value={task.title}
            ariaLabel={t`标题`}
            onSave={(title) => up({ title })}
            // 表格里不放勾选框（LYC 要求，和 Notion 一样），完成看「状态」列；文字不划线，只淡一档（DESIGN.md「完成状态」）
            className={cn(
              "font-medium text-ink",
              task.status === "done" && "text-ink-2",
              task.status === "cancelled" && "text-ink-3",
            )}
          />
        )}
        <RepeatMark repeat={task.repeat} />
        {ctx.open && (
          <button
            type="button"
            onClick={() => ctx.open!(task._id)}
            aria-label={task.hasNote ? t`打开笔记` : t`打开详情`}
            title={task.hasNote ? t`打开笔记` : t`打开详情`}
            className={cn(
              "grid size-6 shrink-0 place-items-center rounded-sm text-ink-3 transition-opacity duration-150 hover:bg-line/60 hover:text-ink focus-visible:opacity-100",
              // 有笔记时一直显示笔记图标（像 Notion 的页面图标），没有时悬停才出现
              !task.hasNote &&
                "opacity-0 group-hover/row:opacity-100 touch:hidden",
            )}
          >
            {task.hasNote ? (
              <FileText size={14} />
            ) : (
              <PanelRightOpen size={14} />
            )}
          </button>
        )}
      </>,
    ],
    assignee: [
      cell,
      <>
        <AssigneePicker
          ctx={ctx}
          task={task}
          onPick={(assigneeId) => up({ assigneeId })}
        />
      </>,
    ],
    status: [
      cell,
      <>
        <TaskStatusPicker
          ctx={ctx}
          task={task}
          onPick={(key, list) =>
            up(statusPatchFor(key, list ?? ctx.statusesOf(task.workspaceId)))
          }
        />
      </>,
    ],
    repeat: [
      cn(cell, "min-w-0"),
      <RepeatPicker repeat={task.repeat} onChange={(repeat) => up({ repeat })} />,
    ],
    area: [cn(cell, "min-w-0"), <AreaPicker ctx={ctx} task={task} />],
    estimate: [
      cn(cell, "justify-end"),
      <>
        <NumberCell
          value={task.estimatedHours}
          ariaLabel={t`预估工时`}
          format={ctx.numFmt("estimate")}
          onSave={(estimatedHours) => up({ estimatedHours })}
        />
      </>,
    ],
    actual: [
      cn(cell, "justify-end"),
      <>
        <NumberCell
          value={task.actualHours}
          ariaLabel={t`实际工时`}
          format={ctx.numFmt("actual")}
          onSave={(actualHours) => up({ actualHours })}
        />
      </>,
    ],
    deps: [
      cn(cell, "gap-1 overflow-hidden"),
      <>
        <Deps ctx={ctx} task={task} />
      </>,
    ],
    start: [
      cell,
      <>
        <DateCell
          value={task.startDate}
          today={ctx.today}
          ariaLabel={t`开始`}
          onSave={(startDate) => up({ startDate })}
        />
      </>,
    ],
    done: [
      cn(cell, "text-ink-3"),
      <>
        {task.completedAt && (
          <RelDate date={dateString(task.completedAt)} today={ctx.today} />
        )}
      </>,
    ],
    due: [
      cell,
      <>
        <DateCell
          value={task.dueDate}
          today={ctx.today}
          ariaLabel={t`截止`}
          overdue={
            !!task.dueDate &&
            task.dueDate < ctx.today &&
            task.status !== "done" &&
            task.status !== "cancelled"
          }
          onSave={(dueDate) => up({ dueDate })}
        />
      </>,
    ],
    priority: [
      cell,
      <>
        <Picker
          label={
            task.priority ? (
              <span
                className={cn(
                  "font-mono text-xs",
                  PRIORITY_TEXT[task.priority],
                )}
              >
                {task.priority.toUpperCase()}
              </span>
            ) : null
          }
          ariaLabel={t`优先级`}
          options={[
            { value: null, label: tGlobal`无` },
            ...PRIORITIES.map((p) => ({ value: p, label: p.toUpperCase() })),
          ]}
          value={task.priority ?? null}
          onPick={(v) => up({ priority: v as Priority | null })}
        />
      </>,
    ],
    project: [
      cn(cell, "text-ink-2"),
      <>
        <span className="truncate">{task.project?.title}</span>
      </>,
    ],
    parent: [
      cell,
      <>
        <ParentPicker ctx={ctx} task={task} />
      </>,
    ],
    children: [
      cn(cell, "min-w-0"),
      <>
        <ChildrenCell ctx={ctx} task={task} />
      </>,
    ],
    depth: [
      cn(cell, "justify-end"),
      <>
        <LevelCell ctx={ctx} depth={task.depth} ws={task.workspaceId} />
      </>,
    ],
    notes: [
      cell,
      <>
        <TextCell
          value={task.notes ?? ""}
          ariaLabel={t`备注`}
          onSave={(notes) => up({ notes: notes || null })}
          className="text-ink-2"
        />
      </>,
    ],
    logged: [
      cell,
      <>
        <input
          type="checkbox"
          checked={!!task.logged}
          aria-label={t`已写入日历`}
          onChange={(e) => up({ logged: e.target.checked })}
          className="size-4 cursor-pointer accent-accent"
        />
      </>,
    ],
  };
}

/** 树形引导线的一段（嵌套子任务） */
const RAIL = "pointer-events-none absolute bg-ink-3/40";
/** 每一层子任务往右缩进多少（LYC 2026-12-07：20px 太挤，上下层要隔开一点） */
const NEST_INDENT = 28;

type Nest = {
  level: number;
  kids: number;
  rails: boolean[];
  join?: { top: boolean; down: boolean };
  open: boolean;
  onToggle: (deep: boolean) => void;
};

function TaskRow({
  ctx,
  task,
  nest,
  order,
}: {
  ctx: Ctx;
  task: Task;
  nest?: Nest;
  order?: string[];
}) {
  const { t } = useLingui();
  const cells = useTaskCells(ctx, task);
  const sel = ctx.select;
  const picked = !!sel?.has(task._id);
  const press = useLongPress(
    sel?.touch ? () => sel.toggle(task._id) : undefined,
  );
  const cell = CELL;
  // 嵌套显示：标题前面缩进 + 展开箭头（有子任务时），旁边是子任务数。
  // 树形引导线（LYC 2026-12-07「子任务不够明显」，像文件树）：展开的上一层从箭头下面垂下一条线，
  // 每个子任务从这条线拐进来（├ / └），一眼看出谁挂在谁下面
  const prefix = nest && (
    <>
      <span
        aria-hidden
        className="relative shrink-0 self-stretch"
        style={{ width: nest.level * NEST_INDENT }}
      >
        {nest.rails.map((more, i) => {
          const own = i === nest.level - 1;
          if (!own && !more) return null;
          return (
            <span key={i}>
              <span
                className={cn(
                  RAIL,
                  "w-px",
                  own && !more ? "top-0 h-1/2" : "inset-y-0",
                )}
                style={{ left: i * NEST_INDENT + 9.5 }}
              />
              {own && (
                <span
                  className={cn(RAIL, "top-1/2 h-px")}
                  style={{
                    left: i * NEST_INDENT + 10,
                    width: nest.kids > 0 ? NEST_INDENT - 8 : NEST_INDENT + 4,
                  }}
                />
              )}
            </span>
          );
        })}
      </span>
      {nest.kids > 0 ? (
        <span className="relative grid w-5 shrink-0 place-items-center self-stretch">
          {(nest.open || nest.join?.down) && (
            <span
              aria-hidden
              className={cn(
                RAIL,
                "bottom-0 top-[calc(50%+8px)] left-[9.5px] w-px",
              )}
            />
          )}
          {nest.join?.top && (
            <span
              aria-hidden
              className={cn(
                RAIL,
                "top-0 bottom-[calc(50%+8px)] left-[9.5px] w-px",
              )}
            />
          )}
          <button
            type="button"
            aria-expanded={nest.open}
            aria-label={
              nest.open ? t`收起子任务` : t`展开子任务（${nest.kids} 项）`
            }
            title={
              nest.open
                ? t`收起子任务（⌥ 点击：连同下面所有层）`
                : t`展开子任务（${nest.kids} 项；⌥ 点击：展开下面所有层）`
            }
            onClick={(e) => nest.onToggle(e.altKey)}
            className="grid size-5 shrink-0 place-items-center rounded-sm text-ink-3 transition-colors duration-150 hover:bg-line/60 hover:text-ink"
          >
            <ChevronRight
              size={14}
              className={cn(
                "transition-transform duration-150 motion-reduce:transition-none",
                nest.open && "rotate-90",
              )}
            />
          </button>
        </span>
      ) : nest.join ? (
        // 和别的几项一起连着同一个下一层：这一列画线把它们连起来，中间一个小圆点
        <span aria-hidden className="relative w-5 shrink-0 self-stretch">
          {nest.join.top && (
            <span className={cn(RAIL, "top-0 h-1/2 left-[9.5px] w-px")} />
          )}
          {nest.join.down && (
            <span className={cn(RAIL, "bottom-0 h-1/2 left-[9.5px] w-px")} />
          )}
          <span className="absolute top-1/2 left-[7.5px] size-[5px] -translate-y-1/2 rounded-full bg-ink-3/70" />
        </span>
      ) : (
        <span aria-hidden className="size-5 shrink-0" />
      )}
    </>
  );
  return (
    <div
      role="row"
      aria-selected={sel ? picked : undefined}
      data-selected={picked || undefined}
      className="group/row grid border-b border-line/70 transition-colors duration-150 hover:bg-fill data-[selected]:bg-selected touch:select-none touch:[-webkit-touch-callout:none]"
      style={{ gridTemplateColumns: ctx.grid.template }}
      {...press.handlers}
      onClickCapture={(e) => {
        // 长按松手的那一下不算；手机上勾选了几行时（像 Notion 的选择模式）：点一行 = 勾上 / 取消，不打开格子
        const longPressed = press.justFired();
        if (!longPressed && !(sel?.touch && sel.any)) return;
        e.preventDefault();
        e.stopPropagation();
        if (!longPressed) sel!.toggle(task._id);
      }}
    >
      {ctx.grid.gutter > 0 && (
        <div
          role="cell"
          className={cn(
            "flex items-center justify-center",
            ctx.grid.gutterSticky?.className,
          )}
          style={ctx.grid.gutterSticky?.style}
        >
          {sel && (
            <SelectBox
              checked={picked}
              label={t`勾选`}
              onClick={(e) =>
                sel.toggle(task._id, e.shiftKey ? order : undefined)
              }
              className={cn(
                !picked &&
                  !(sel.touch && sel.any) &&
                  "opacity-0 group-hover/row:opacity-100 focus-visible:opacity-100",
              )}
            />
          )}
        </div>
      )}
      {ctx.grid.visible.map((id) => {
        const sticky = ctx.grid.sticky(id);
        if (isPropKey(id)) {
          const def = ctx.defs.get(propIdOf(id));
          return (
            <div
              key={id}
              role="cell"
              className={cn(
                cell,
                "min-w-0",
                def?.type === "number" && "justify-end",
                sticky?.className,
              )}
              style={sticky?.style}
            >
              {def && <PropCell ctx={ctx} task={task} def={def} />}
            </div>
          );
        }
        return (
          <div
            key={id}
            role="cell"
            // 子任务的标题用常规字重，上一层保持加粗，层次更清楚
            className={cn(
              cells[id][0],
              id === "title" &&
                nest &&
                nest.level > 0 &&
                "[&_input]:font-normal [&>button]:font-normal",
              sticky?.className,
            )}
            style={sticky?.style}
          >
            {id === "title" && prefix}
            {cells[id][1]}
            {id === "title" && nest && nest.kids > 0 && !nest.open && (
              <span
                className="shrink-0 font-mono text-xs text-ink-3"
                title={t`${nest.kids} 个子任务`}
              >
                {nest.kids}
              </span>
            )}
          </div>
        );
      })}
    </div>
  );
}

/** 勾选框（表格最左边那一格；mixed = 这一组勾了一部分） */
function SelectBox({
  checked,
  mixed,
  label,
  onClick,
  className,
}: {
  checked: boolean;
  mixed?: boolean;
  label: string;
  onClick: (e: ReactMouseEvent) => void;
  className?: string;
}) {
  return (
    <button
      type="button"
      role="checkbox"
      data-row-select=""
      aria-checked={mixed ? "mixed" : checked}
      aria-label={label}
      title={label}
      onClick={onClick}
      className={cn(
        "grid size-4 shrink-0 place-items-center rounded-sm border transition-[opacity,background-color,border-color] duration-150",
        checked || mixed
          ? "border-accent bg-accent text-canvas"
          : "border-ink-3 bg-canvas hover:border-ink-2",
        className,
      )}
    >
      {checked ? (
        <Check size={12} strokeWidth={3} />
      ) : mixed ? (
        <Minus size={12} strokeWidth={3} />
      ) : null}
    </button>
  );
}

/** 手机上长按（约半秒）一行 = 勾上它，开始勾选；长按之后松手的那一下点击不算 */
function useLongPress(onLong: (() => void) | undefined) {
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const start = useRef<{ x: number; y: number } | null>(null);
  const fired = useRef(0);
  const cancel = () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    start.current = null;
  };
  useEffect(() => cancel, []);
  const handlers = {
    onPointerDown: (e: ReactPointerEvent) => {
      if (!onLong || e.pointerType !== "touch") return;
      start.current = { x: e.clientX, y: e.clientY };
      timer.current = setTimeout(() => {
        timer.current = null;
        fired.current = Date.now();
        // 长按是在勾选，不是选字：万一系统已经选中了几个字，清掉
        window.getSelection()?.removeAllRanges();
        navigator.vibrate?.(10);
        onLong();
      }, 450);
    },
    onPointerMove: (e: ReactPointerEvent) => {
      // 手指动了（在滑动）就不算长按
      if (
        start.current &&
        Math.hypot(e.clientX - start.current.x, e.clientY - start.current.y) > 8
      )
        cancel();
    },
    onPointerUp: cancel,
    onPointerCancel: cancel,
    // 长按时 iPhone 会弹出系统菜单（拷贝、查询…），勾选时不要。
    // 触摸设备上整行本来就不能选字（行的 touch:select-none），手机上长按只用来勾选（LYC 2026-12-07）
    onContextMenu: (e: ReactMouseEvent) => {
      if (onLong && Date.now() - fired.current < 1000) e.preventDefault();
    },
  };
  /** 刚长按过：松手后的这一下点击要吞掉 */
  return { handlers, justFired: () => Date.now() - fired.current < 700 };
}

/** 详情抽屉的标题：直接改名。长标题整段换行显示，不截断（LYC 2026-12-07：标题里写的东西很重要，要全部看得到） */
function DetailTitle({ ctx, task }: { ctx: Ctx; task: Task }) {
  const { t } = useLingui();
  const [draft, setDraft] = useState<string | null>(null);
  const ref = useRef<HTMLTextAreaElement>(null);
  const value = draft ?? task.title;
  // 高度跟着内容走（textarea 不会自己长高）
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${el.scrollHeight}px`;
  }, [value]);
  const save = () => {
    const title = draft?.trim();
    if (title && title !== task.title)
      ctx.run(() => ctx.actions.update(task._id, { title }));
    setDraft(null);
  };
  return (
    <textarea
      ref={ref}
      rows={1}
      value={value}
      aria-label={t`标题`}
      // 标题是一行：粘贴进来的换行换成空格
      onChange={(e) => setDraft(e.target.value.replace(/\s*\n\s*/g, " "))}
      onBlur={save}
      onKeyDown={(e) => {
        if (isEnterKey(e)) {
          e.preventDefault();
          e.currentTarget.blur();
        }
        if (e.key === "Escape") {
          setDraft(null);
          setTimeout(() => (e.target as HTMLTextAreaElement).blur());
        }
      }}
      className="block w-full resize-none overflow-hidden bg-transparent py-1 text-lg font-semibold leading-7 break-words text-ink outline-none"
    />
  );
}

/**
 * 详情抽屉里的全部属性（像 Notion 打开一页时上面那一列属性），每一项和表格里同一个编辑器，改了立刻保存。
 * 自定义属性只显示这个任务所在空间的；「下一层」列出全部，点一下打开那一项，还能直接加子任务。
 */
function TaskProperties({
  ctx,
  task,
  columns,
}: {
  ctx: Ctx;
  task: Task;
  columns: ColumnId[];
}) {
  const cells = useTaskCells(ctx, task);
  return (
    <dl className="space-y-0.5">
      {columns.map((col) => {
        let content: ReactNode;
        let className: string;
        if (isPropKey(col)) {
          const def = ctx.defs.get(propIdOf(col));
          if (!def || def.workspaceId !== task.workspaceId) return null;
          content = <PropCell ctx={ctx} task={task} def={def} />;
          className = cn(CELL, "min-w-0");
        } else if (col === "children") {
          content = <DetailChildren ctx={ctx} task={task} />;
          className = "min-w-0 px-2 py-1.5 text-sm";
        } else {
          [className, content] = cells[col];
          // 数字在详情里靠左，和其他属性对齐
          className = cn(className.replace("justify-end", ""), "min-w-0");
        }
        const { icon: Icon } = columnIcon(ctx, col);
        const label =
          ctx.view?.label(col) ??
          (isPropKey(col)
            ? (ctx.defs.get(propIdOf(col))?.name ?? "")
            : COLUMN_META[col].label());
        return (
          <div
            key={col}
            className="group/row grid grid-cols-[9rem_minmax(0,1fr)] items-start rounded-sm transition-colors duration-150 hover:bg-fill"
          >
            <dt className="flex min-h-9 items-center gap-1.5 px-2 text-sm text-ink-3">
              <Icon size={14} className="shrink-0" />
              <span className="truncate">{label}</span>
            </dt>
            <dd className={className}>{content}</dd>
          </div>
        );
      })}
    </dl>
  );
}

/** 详情里的「下一层」：全部子节点（实底）+「同时服务于」指向的（虚线框）；在任务表里的点一下打开它；最后一行直接加子任务 */
function DetailChildren({ ctx, task }: { ctx: Ctx; task: Task }) {
  const { t } = useLingui();
  const [draft, setDraft] = useState("");
  const [linking, setLinking] = useState(false);
  const inTable = new Set(ctx.tasks.map((x) => x._id));
  const all = [
    ...task.children.map((c) => ({ ...c, serves: false })),
    ...(task.alsoChildren ?? []).map((c) => ({ ...c, serves: true })),
  ];
  const add = () => {
    const title = draft.trim();
    if (!title) return;
    setDraft("");
    ctx.run(() => ctx.actions.create(task.workspaceId, title, {}, task._id));
  };
  return (
    <div className="flex flex-wrap items-center gap-1">
      {all.map((c) => {
        const done = c.status === "done" || c.status === "cancelled";
        const cls = cn(
          "inline-flex max-w-full items-center rounded-sm px-1.5 py-0.5 text-xs",
          c.serves ? "border border-dashed border-line" : "bg-fill",
          done ? "text-ink-3" : "text-ink-2",
        );
        const label = c.serves ? t`${c.title}（同时服务于）` : c.title;
        return ctx.open && inTable.has(c._id) ? (
          <button
            key={`${c.serves ? "s" : "c"}:${c._id}`}
            type="button"
            title={label}
            onClick={() => ctx.open!(c._id)}
            className={cn(cls, "transition-colors duration-150 hover:text-ink")}
          >
            <span className="truncate">{c.title}</span>
          </button>
        ) : (
          <span
            key={`${c.serves ? "s" : "c"}:${c._id}`}
            title={label}
            className={cls}
          >
            <span className="truncate">{c.title}</span>
          </span>
        );
      })}
      <input
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={(e) => {
          if (isEnterKey(e)) {
            e.preventDefault();
            add();
          }
          if (e.key === "Escape") {
            e.stopPropagation();
            setDraft("");
            e.currentTarget.blur();
          }
        }}
        onBlur={add}
        aria-label={t`加子任务`}
        placeholder={t`+ 加子任务`}
        className="min-w-24 flex-1 bg-transparent px-1 py-0.5 text-xs text-ink outline-none placeholder:text-ink-3"
      />
      {ctx.actions.addServes && (
        <div className="relative">
          <button
            type="button"
            aria-expanded={linking}
            onClick={() => setLinking((v) => !v)}
            className="rounded-sm px-1.5 py-0.5 text-xs text-ink-3 transition-colors duration-150 hover:bg-line/60 hover:text-ink"
          >
            <Trans>连已有的…</Trans>
          </button>
          {linking && (
            <LinkPicker
              ctx={ctx}
              task={task}
              side="child"
              onClose={() => setLinking(false)}
            />
          )}
        </div>
      )}
    </div>
  );
}

export function DoneBox({
  status,
  onToggle,
}: {
  status: Status;
  onToggle: () => void;
}) {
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
        if (isEnterKey(e)) e.currentTarget.blur();
        if (e.key === "Escape") {
          setDraft(null);
          setTimeout(() => (e.target as HTMLInputElement).blur());
        }
      }}
      className={cn(
        "min-w-0 flex-1 truncate bg-transparent py-1 outline-none",
        className,
      )}
    />
  );
}

function NumberCell({
  value,
  onSave,
  ariaLabel,
  allowNegative,
  format,
}: {
  value: number | undefined;
  onSave: (v: number | null) => void;
  ariaLabel: string;
  allowNegative?: boolean;
  /** 显示格式（「编辑属性」）；编辑时总是显示原来的数字 */
  format?: NumberFormat;
}) {
  const { i18n } = useLingui();
  const [draft, setDraft] = useState<string | null>(null);
  const [focused, setFocused] = useState(false);
  const save = () => {
    if (draft !== null) {
      const n = draft.trim() === "" ? null : Number(draft);
      if (n === null || (Number.isFinite(n) && (allowNegative || n >= 0))) {
        if ((n ?? undefined) !== value) onSave(n);
      }
    }
    setDraft(null);
    setFocused(false);
  };
  const raw = value === undefined ? "" : String(value);
  const shown = focused
    ? (draft ?? raw)
    : value === undefined
      ? ""
      : formatNumber(value, format, i18n.locale);
  const visual =
    format?.display && value !== undefined ? format.display : undefined;
  const input = (
    <input
      inputMode="decimal"
      value={shown}
      aria-label={ariaLabel}
      onFocus={() => setFocused(true)}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={save}
      onKeyDown={(e) => isEnterKey(e) && e.currentTarget.blur()}
      className={cn(
        "bg-transparent py-1 text-right font-mono text-xs text-ink-2 outline-none",
        visual && !focused
          ? "w-auto min-w-0 shrink-0 [field-sizing:content]"
          : "w-full",
        // 只显示条形 / 圆圈时数字藏起来（点这一格还是能改）
        visual && !focused && format?.showNumber === false && "sr-only",
      )}
    />
  );
  // 条形 / 圆圈：点整格都能改（label 把点击转给输入框）。结构不随编辑变，不然输入框会被换掉、丢了焦点
  return (
    <label className="flex w-full min-w-0 cursor-text items-center justify-end gap-2">
      {input}
      {visual && !focused && (
        <NumberVisual
          display={visual}
          fraction={fillFraction(value!, format)}
        />
      )}
    </label>
  );
}

/** 数字显示成条形 / 圆圈（像 Notion）：颜色用 accent，底色用 line */
function NumberVisual({
  display,
  fraction,
  className,
}: {
  display: NumberDisplay;
  fraction: number;
  className?: string;
}) {
  if (display === "bar") {
    return (
      <span
        aria-hidden
        className={cn(
          "h-1.5 min-w-8 flex-1 overflow-hidden rounded-full bg-line",
          className,
        )}
      >
        <span
          className="block h-full rounded-full bg-accent"
          style={{ width: `${fraction * 100}%` }}
        />
      </span>
    );
  }
  const r = 6;
  const c = 2 * Math.PI * r;
  return (
    <svg
      aria-hidden
      viewBox="0 0 16 16"
      className={cn("size-4 shrink-0 -rotate-90", className)}
    >
      <circle
        cx="8"
        cy="8"
        r={r}
        fill="none"
        strokeWidth="2.5"
        className="stroke-line"
      />
      {fraction > 0 && (
        <circle
          cx="8"
          cy="8"
          r={r}
          fill="none"
          strokeWidth="2.5"
          strokeLinecap="round"
          strokeDasharray={`${fraction * c} ${c}`}
          className="stroke-accent"
        />
      )}
    </svg>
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
          if (isEnterKey(e)) e.currentTarget.blur();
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
      {value ? (
        <RelDate date={value} today={today} />
      ) : (
        <span className="text-ink-3">—</span>
      )}
    </button>
  );
}

type Option = { value: string | null; label: ReactNode };

/** 通用的单选下拉（状态、负责人、优先级、空间） */
function Picker({
  label,
  ariaLabel,
  options,
  sections,
  value,
  onPick,
  align = "left",
  className = "w-full",
}: {
  label: ReactNode;
  ariaLabel: string;
  options: Option[];
  /** 分组的选项（每组上面一行小标题）；有它时接在 options 后面 */
  sections?: { title: ReactNode; options: Option[] }[];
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
        {label ?? (
          <span className="text-ink-3 opacity-0 group-hover/row:opacity-100">
            —
          </span>
        )}
      </button>
      {open && (
        <Popover onClose={() => setOpen(false)} align={align}>
          {[{ title: null as ReactNode, options }, ...(sections ?? [])].map(
            (sec, i) => (
              <div key={i} role="group">
                {sec.title && (
                  <p className="px-2 pb-0.5 pt-1.5 text-xs text-ink-3">
                    {sec.title}
                  </p>
                )}
                {sec.options.map((o) => (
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
              </div>
            ),
          )}
        </Popover>
      )}
    </div>
  );
}

type ViewTabActions = {
  /** 预设视图没有改名、编辑（复制一份再改） */
  rename?: (name: string) => void;
  edit?: () => void;
  duplicate: () => void;
  /** 不传：不能删（只剩这一个视图时） */
  remove?: () => void;
};

/** 视图标签后面的「+」：没有删掉的预设视图时直接新建；有的话弹出菜单，可以新建，也可以把删掉的加回来 */
function AddViewButton({
  removed,
  onAdd,
  onRestore,
}: {
  removed: { id: string; label: string }[];
  onAdd: () => void;
  onRestore: (id: string) => void;
}) {
  const { t } = useLingui();
  const [open, setOpen] = useState(false);
  return (
    <div className="relative mb-1.5 ml-1">
      <button
        type="button"
        onClick={() => (removed.length ? setOpen((o) => !o) : onAdd())}
        aria-haspopup={removed.length ? "menu" : undefined}
        aria-expanded={removed.length ? open : undefined}
        aria-label={t`新建视图`}
        title={t`新建视图`}
        className={ICON_BTN}
      >
        <Plus size={14} />
      </button>
      {open && (
        <Popover onClose={() => setOpen(false)}>
          <button
            type="button"
            role="menuitem"
            className={MENU_ITEM}
            onClick={() => {
              setOpen(false);
              onAdd();
            }}
          >
            <Trans>新建视图</Trans>
            <Plus size={12} className="text-ink-3" />
          </button>
          <div className="my-1 h-px bg-line" />
          <p className="px-2 pb-1 pt-0.5 text-xs text-ink-3">
            <Trans>加回删掉的视图</Trans>
          </p>
          {removed.map((r) => (
            <button
              key={r.id}
              type="button"
              role="menuitem"
              className={MENU_ITEM}
              onClick={() => {
                setOpen(false);
                onRestore(r.id);
              }}
            >
              <span className="truncate">{r.label}</span>
            </button>
          ))}
        </Popover>
      )}
    </div>
  );
}

/**
 * 命名视图的标签。像 Notion：点已选中的标签（或右键）弹出菜单，可以改名、编辑、复制、删除。
 */
function ViewTab({
  name: viewName,
  active,
  onSelect,
  actions,
}: {
  name: string;
  active: boolean;
  onSelect: () => void;
  actions?: ViewTabActions | false;
}) {
  const { t } = useLingui();
  const [menu, setMenu] = useState(false);
  const [name, setName] = useState(viewName);
  const close = () => {
    const next = name.trim().slice(0, 60);
    if (actions && actions.rename && next && next !== viewName)
      actions.rename(next);
    setMenu(false);
  };
  const open = () => {
    setName(viewName);
    setMenu(true);
  };
  const run = (fn: () => void) => () => {
    setMenu(false);
    fn();
  };
  // 选中的标签露出来：左右滑切到被挡住的视图时，标签那一行跟着横着滚（只滚这一行，不动整页）
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = box.current;
    const nav = el?.parentElement;
    if (!active || !el || !nav) return;
    const a = el.getBoundingClientRect();
    const b = nav.getBoundingClientRect();
    const pad = 24;
    const dx =
      a.left < b.left + pad
        ? a.left - b.left - pad
        : a.right > b.right - pad
          ? a.right - b.right + pad
          : 0;
    if (dx) nav.scrollBy({ left: dx, behavior: "smooth" });
  }, [active]);
  return (
    <div ref={box} className="relative">
      <button
        type="button"
        aria-pressed={active}
        aria-haspopup={actions ? "menu" : undefined}
        aria-expanded={actions ? menu : undefined}
        title={
          actions && active
            ? actions.rename
              ? t`再点一次：改名、复制、删除`
              : t`再点一次：复制、删除`
            : undefined
        }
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
          tabClass(active),
          "inline-flex max-w-44 items-center gap-1 whitespace-nowrap",
        )}
      >
        <span className="truncate">{viewName || t`未命名视图`}</span>
        {active && actions && (
          <ChevronDown size={12} className="shrink-0 text-ink-3" />
        )}
      </button>
      {menu && actions && (
        <Popover onClose={close}>
          {actions.rename && (
            <input
              autoFocus
              value={name}
              aria-label={t`视图名称`}
              onChange={(e) => setName(e.target.value.slice(0, 60))}
              onFocus={(e) => e.target.select()}
              onKeyDown={(e) => {
                if (isEnterKey(e)) close();
              }}
              className="mb-1 w-full rounded-sm border border-line bg-canvas px-2 py-1 text-sm text-ink outline-none focus:border-accent"
            />
          )}
          {actions.edit && (
            <button
              type="button"
              role="menuitem"
              className={MENU_ITEM}
              onClick={run(actions.edit)}
            >
              <Trans>编辑视图</Trans>
              <SlidersHorizontal size={12} className="text-ink-3" />
            </button>
          )}
          <button
            type="button"
            role="menuitem"
            className={MENU_ITEM}
            onClick={run(actions.duplicate)}
          >
            <Trans>复制视图</Trans>
            <Copy size={12} className="text-ink-3" />
          </button>
          {actions.remove && (
            <>
              <div className="my-1 h-px bg-line" />
              <button
                type="button"
                role="menuitem"
                className={cn(MENU_ITEM, "hover:text-danger")}
                onClick={run(actions.remove)}
              >
                <Trans>删除视图</Trans>
                <Trash2 size={12} />
              </button>
            </>
          )}
        </Popover>
      )}
    </div>
  );
}

export function StatusChip({ status, tag }: { status: Status; tag?: boolean }) {
  return (
    <span
      className={
        tag
          ? cn(TAG, "gap-1.5", STATUS_TAG[status])
          : "inline-flex items-center gap-1.5 text-sm text-ink-2"
      }
    >
      {/* 标签里的点和字同色（像 Notion），不用鲜艳的状态色 */}
      <span
        className={cn(
          "size-2 rounded-full",
          tag ? "bg-current opacity-80" : STATUS_DOT[status],
        )}
      />
      {statusLabel(status)}
    </span>
  );
}

/** 某个状态键（内置的或新加的）在某个空间里叫什么、什么颜色；新加的找不到时退回它挂的内置状态 */
function statusLook(
  ctx: Ctx,
  wsId: string | undefined,
  key: string,
  base?: Status,
): { label: string; tag: string; dot: string; base?: Status } {
  const opts = wsId ? ctx.statusesOf(wsId) : [];
  const o =
    opts.find((x) => x.id === key) ??
    (isCustomStatus(key)
      ? ctx.workspaces
          .flatMap((w) => ctx.statusesOf(w._id))
          .find((x) => x.id === key)
      : undefined);
  const b = (o?.base ??
    base ??
    (isCustomStatus(key) ? undefined : (key as Status))) as Status | undefined;
  const label = o?.name || (b ? statusLabel(b) : key);
  const tag = isOptionColor(o?.color)
    ? OPTION_COLOR_TAG[o.color]
    : b
      ? STATUS_TAG[b]
      : GRAY_TAG;
  return { label, tag, dot: b ? STATUS_DOT[b] : "bg-ink-3", base: b };
}

/** 任务的状态标签（可编辑的状态：显示这个空间里的名字和颜色） */
function TaskStatusChip({
  ctx,
  wsId,
  statusKey,
  base,
  tag,
}: {
  ctx: Ctx;
  wsId?: string;
  statusKey: string;
  base?: Status;
  tag?: boolean;
}) {
  const look = statusLook(ctx, wsId, statusKey, base);
  return (
    <span
      className={
        tag
          ? cn(TAG, "gap-1.5", look.tag)
          : "inline-flex min-w-0 items-center gap-1.5 text-sm text-ink-2"
      }
    >
      <span
        className={cn(
          "size-2 shrink-0 rounded-full",
          tag ? "bg-current opacity-80" : look.dot,
        )}
      />
      <span className="truncate">{look.label}</span>
    </span>
  );
}

/** 状态分三组（像 Notion）：未开始 = 以后再说 / 待开始，进行中 = 进行中 / 卡住了，完成 = 完成 / 取消 */
export const STATUS_GROUPED: [StatusGroup, Status[]][] = [
  ["todo", ["backlog", "pending"]],
  ["doing", ["in_progress", "blocked"]],
  ["done", ["done", "cancelled"]],
];

/**
 * 状态（可以编辑，LYC 2026-12-10，像 Notion 的状态属性）：列出任务所在空间的状态，分「未开始 / 进行中 / 完成」三组。
 * 每组右边「+」加一个新状态（挂在这一组的内置状态上）；每项左边拖动柄在组里换顺序，右边「⋯」改名、改颜色、删除（内置的是隐藏）。
 * 改的是这个空间共用的列表（convex/statuses.ts），都能撤销。
 */
function TaskStatusPicker({
  ctx,
  task,
  onPick,
}: {
  ctx: Ctx;
  task: Task;
  onPick: (key: string, list?: StatusOpt[]) => void;
}) {
  const { t } = useLingui();
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);
  const [adding, setAdding] = useState<{
    group: StatusGroup;
    name: string;
  } | null>(null);
  const [showHidden, setShowHidden] = useState(false);
  const [drag, setDrag] = useState<{ id: string; over: string | null } | null>(
    null,
  );
  const ws = task.workspaceId;
  const opts = ctx.statusesOf(ws);
  const current = statusKeyOf(task);
  const edit = ctx.statusEdit;
  const close = () => {
    setOpen(false);
    setEditing(null);
    setAdding(null);
    setShowHidden(false);
  };
  const add = () => {
    const name = adding?.name.trim().slice(0, 30);
    if (!adding || !name || !edit) return setAdding(null);
    const id = newStatusId(opts);
    const base = GROUP_BASE[adding.group];
    // 放在这一组最后一个后面
    const lastIdx = opts.reduce(
      (acc, o, i) => (STATUS_GROUP_OF[o.base] === adding.group ? i : acc),
      -1,
    );
    const next = [...opts];
    next.splice(lastIdx + 1, 0, { id, base, name });
    edit(ws, next, t`已新建状态「${name}」`);
    setAdding(null);
    // 刚加的状态还不在 ctx 的列表里：带上新列表
    onPick(id, next);
    close();
  };
  const dropOn = (from: string, to: string) => {
    const a = opts.find((o) => o.id === from);
    const b = opts.find((o) => o.id === to);
    if (
      !a ||
      !b ||
      a.id === b.id ||
      STATUS_GROUP_OF[a.base] !== STATUS_GROUP_OF[b.base] ||
      !edit
    )
      return;
    const next = [...opts];
    const toIdx = next.findIndex((o) => o.id === to);
    next.splice(
      next.findIndex((o) => o.id === from),
      1,
    );
    next.splice(toIdx, 0, a);
    edit(ws, next, t`已调整状态的顺序`);
  };
  const dragFrom = drag ? opts.find((o) => o.id === drag.id) : undefined;
  const hidden = opts.filter((o) => o.hidden);

  const row = (o: StatusOpt) => {
    const over =
      drag &&
      drag.over === o.id &&
      drag.id !== o.id &&
      dragFrom &&
      STATUS_GROUP_OF[dragFrom.base] === STATUS_GROUP_OF[o.base];
    const fromIdx = dragFrom ? opts.indexOf(dragFrom) : -1;
    return (
      <div
        key={o.id}
        onDragOver={(e) => {
          if (
            !drag ||
            !dragFrom ||
            STATUS_GROUP_OF[dragFrom.base] !== STATUS_GROUP_OF[o.base]
          )
            return;
          e.preventDefault();
          if (drag.over !== o.id) setDrag({ ...drag, over: o.id });
        }}
        onDrop={(e) => {
          e.preventDefault();
          if (drag) dropOn(drag.id, o.id);
          setDrag(null);
        }}
        className={cn(
          "group/opt flex items-center rounded-sm hover:bg-line/60",
          editing === o.id && "bg-line/60",
          drag?.id === o.id && "opacity-50",
          o.hidden && "opacity-60",
          over &&
            (fromIdx < opts.indexOf(o)
              ? "shadow-[inset_0_-2px_0_var(--color-ink-3)]"
              : "shadow-[inset_0_2px_0_var(--color-ink-3)]"),
        )}
      >
        {edit && !o.hidden && (
          <span
            draggable
            role="button"
            tabIndex={-1}
            aria-label={t`拖动换顺序`}
            title={t`拖动换顺序`}
            onDragStart={(e) => {
              e.dataTransfer.effectAllowed = "move";
              e.dataTransfer.setData("text/plain", o.id);
              setDrag({ id: o.id, over: null });
            }}
            onDragEnd={() => setDrag(null)}
            className="grid h-7 w-4 shrink-0 cursor-grab place-items-center text-ink-3 opacity-0 transition-opacity duration-150 hover:text-ink active:cursor-grabbing group-hover/opt:opacity-100 touch:hidden"
          >
            <GripVertical size={12} />
          </span>
        )}
        <button
          type="button"
          role="menuitemradio"
          aria-checked={current === o.id}
          disabled={o.hidden}
          className={cn(
            MENU_ITEM,
            "min-w-0 flex-1 hover:bg-transparent disabled:cursor-default",
            edit && !o.hidden && "pl-1",
          )}
          onClick={() => {
            onPick(o.id);
            close();
          }}
        >
          <TaskStatusChip ctx={ctx} wsId={ws} statusKey={o.id} tag />
          {current === o.id && <Check size={12} className="shrink-0" />}
        </button>
        {edit && (
          <span className="relative shrink-0">
            <button
              type="button"
              aria-label={t`编辑状态 ${statusLook(ctx, ws, o.id).label}`}
              aria-expanded={editing === o.id}
              onClick={() => setEditing((cur) => (cur === o.id ? null : o.id))}
              className={cn(
                "mr-0.5 grid size-6 place-items-center rounded-sm text-ink-3 transition-opacity duration-150 hover:bg-line hover:text-ink",
                editing === o.id
                  ? "opacity-100"
                  : "opacity-0 group-hover/opt:opacity-100 focus-visible:opacity-100 touch:opacity-100",
              )}
            >
              <Ellipsis size={14} />
            </button>
            {editing === o.id && (
              <StatusOptionMenu
                ctx={ctx}
                ws={ws}
                option={o}
                onClose={() => setEditing(null)}
              />
            )}
          </span>
        )}
      </div>
    );
  };

  return (
    <div className="relative w-full">
      <button
        type="button"
        aria-label={t`状态`}
        aria-expanded={open}
        onClick={() => (open ? close() : setOpen(true))}
        className="flex h-7 w-full min-w-0 items-center overflow-hidden rounded-sm text-left text-sm"
      >
        {current ? (
          <TaskStatusChip
            ctx={ctx}
            wsId={ws}
            statusKey={current}
            base={task.status}
            tag
          />
        ) : (
          <span className="text-ink-3 opacity-0 group-hover/row:opacity-100">
            —
          </span>
        )}
      </button>
      {open && (
        <Popover wide onClose={close}>
          {STATUS_GROUPED.map(([g]) => (
            <div key={g} className="pb-1">
              <div className="group/grp flex items-center justify-between px-2 pb-0.5 pt-1">
                <span className="text-xs text-ink-3">
                  {statusGroupLabel(g)}
                </span>
                {edit && (
                  <button
                    type="button"
                    aria-label={t`在「${statusGroupLabel(g)}」里加一个状态`}
                    title={t`加一个状态`}
                    onClick={() => setAdding({ group: g, name: "" })}
                    className="grid size-5 place-items-center rounded-sm text-ink-3 opacity-0 transition-opacity duration-150 hover:bg-line hover:text-ink group-hover/grp:opacity-100 touch:opacity-100"
                  >
                    <Plus size={12} />
                  </button>
                )}
              </div>
              {opts
                .filter((o) => !o.hidden && STATUS_GROUP_OF[o.base] === g)
                .map(row)}
              {adding?.group === g && (
                <input
                  autoFocus
                  value={adding.name}
                  maxLength={30}
                  aria-label={t`新状态的名字`}
                  placeholder={t`新状态的名字，如：待验证`}
                  onChange={(e) =>
                    setAdding({ group: g, name: e.target.value })
                  }
                  onBlur={() => (adding.name.trim() ? add() : setAdding(null))}
                  onKeyDown={(e) => {
                    if (isEnterKey(e)) {
                      e.preventDefault();
                      add();
                    }
                    if (e.key === "Escape") {
                      e.stopPropagation();
                      setAdding(null);
                    }
                  }}
                  className="mx-1 my-0.5 w-[calc(100%-0.5rem)] rounded-sm border border-line bg-canvas px-2 py-1 text-sm text-ink outline-none placeholder:text-ink-3 focus:border-accent"
                />
              )}
            </div>
          ))}
          {hidden.length > 0 && (
            <div className="border-t border-line pt-1">
              <button
                type="button"
                className={cn(MENU_ITEM, "justify-start text-xs text-ink-3")}
                onClick={() => setShowHidden((v) => !v)}
              >
                {showHidden ? (
                  <ChevronDown size={12} />
                ) : (
                  <ChevronRight size={12} />
                )}
                <Trans>隐藏的状态 {hidden.length}</Trans>
              </button>
              {showHidden && hidden.map(row)}
            </div>
          )}
        </Popover>
      )}
    </div>
  );
}

/**
 * 状态选项的「⋯」小菜单（像 Notion）：改名、颜色；新加的可以删除（用着它的任务变回它挂的内置状态），
 * 内置的只能隐藏（选择器里不再出现，已经用着的照常显示），每组至少留一个。
 */
function StatusOptionMenu({
  ctx,
  ws,
  option,
  onClose,
}: {
  ctx: Ctx;
  ws: string;
  option: StatusOpt;
  onClose: () => void;
}) {
  const { t } = useLingui();
  const edit = ctx.statusEdit!;
  const opts = ctx.statusesOf(ws);
  const custom = isCustomStatus(option.id);
  const look = statusLook(ctx, ws, option.id);
  const [name, setName] = useState(
    option.name ?? (custom ? "" : statusLabel(option.base)),
  );
  const [confirming, setConfirming] = useState(false);
  const replace = (patch: Partial<StatusOpt>, label: string) =>
    edit(
      ws,
      opts.map((o) => (o.id === option.id ? { ...o, ...patch } : o)),
      label,
    );
  const saveName = () => {
    const v = name.trim().slice(0, 30);
    // 内置的：名字和默认的一样（或空着）= 用默认名字（跟着界面语言）
    const next = custom
      ? v || option.name
      : v && v !== statusLabel(option.base)
        ? v
        : undefined;
    if (next === option.name)
      return setName(option.name ?? statusLabel(option.base));
    replace(
      { name: next },
      t`已把状态改名为「${next ?? statusLabel(option.base)}」`,
    );
  };
  const autoColor: OptionColor = (OPTION_COLORS.find(
    (c) => OPTION_COLOR_TAG[c] === STATUS_TAG[option.base],
  ) ?? "gray") as OptionColor;
  const current: OptionColor = isOptionColor(option.color)
    ? option.color
    : autoColor;
  const group = STATUS_GROUP_OF[option.base];
  const lastInGroup =
    opts.filter((o) => !o.hidden && STATUS_GROUP_OF[o.base] === group).length <=
    1;
  const used = ctx.tasks.filter(
    (x) => x.workspaceId === ws && x.statusOption === option.id,
  ).length;
  return (
    <Popover
      nested
      onClose={() => {
        saveName();
        onClose();
      }}
    >
      <input
        autoFocus
        value={name}
        maxLength={30}
        aria-label={t`状态的名字`}
        onFocus={(e) => e.currentTarget.select()}
        onChange={(e) => setName(e.target.value)}
        onBlur={saveName}
        onKeyDown={(e) => {
          if (isEnterKey(e)) {
            e.preventDefault();
            saveName();
            onClose();
          }
        }}
        className="mb-1 w-full rounded-sm border border-line bg-canvas px-2 py-1 text-sm text-ink outline-none focus:border-accent"
      />
      {!custom && (
        <p className="px-2 pb-1 text-xs text-ink-3">
          <Trans>内置状态，系统按「{statusLabel(option.base)}」算。</Trans>
        </p>
      )}
      {custom && (
        <p className="px-2 pb-1 text-xs text-ink-3">
          <Trans>
            系统把它当作「{statusLabel(option.base)}
            」（今日、进度、完成日期都按这个算）。
          </Trans>
        </p>
      )}
      {custom ? (
        confirming ? (
          <div className="space-y-1 rounded-sm bg-fill px-2 py-1.5">
            <p className="text-xs text-ink-2">
              {used > 0 ? (
                <Trans>
                  {used} 个任务会变回「{statusLabel(option.base)}」。
                </Trans>
              ) : (
                <Trans>删除「{look.label}」？</Trans>
              )}
            </p>
            <div className="flex justify-end gap-1">
              <button
                type="button"
                className="rounded-sm px-2 py-0.5 text-xs text-ink-2 hover:bg-line/60"
                onClick={() => setConfirming(false)}
              >
                <Trans>取消</Trans>
              </button>
              <button
                type="button"
                className="rounded-sm bg-danger px-2 py-0.5 text-xs text-canvas hover:opacity-90"
                onClick={() => {
                  edit(
                    ws,
                    opts.filter((o) => o.id !== option.id),
                    t`已删除状态「${look.label}」`,
                  );
                  onClose();
                }}
              >
                <Trans>删除</Trans>
              </button>
            </div>
          </div>
        ) : (
          <button
            type="button"
            role="menuitem"
            className={cn(MENU_ITEM, "justify-start hover:text-danger")}
            onClick={() => setConfirming(true)}
          >
            <Trash2 size={14} className="shrink-0" />
            <Trans>删除</Trans>
          </button>
        )
      ) : (
        <button
          type="button"
          role="menuitem"
          disabled={!option.hidden && lastInGroup}
          title={
            !option.hidden && lastInGroup ? t`每组至少留一个状态` : undefined
          }
          className={cn(
            MENU_ITEM,
            "justify-start disabled:cursor-not-allowed disabled:opacity-50",
          )}
          onClick={() => {
            replace(
              { hidden: option.hidden ? undefined : true },
              option.hidden
                ? t`已显示状态「${look.label}」`
                : t`已隐藏状态「${look.label}」`,
            );
            onClose();
          }}
        >
          {option.hidden ? (
            <Eye size={14} className="shrink-0" />
          ) : (
            <EyeOff size={14} className="shrink-0" />
          )}
          {option.hidden ? (
            <Trans>重新显示</Trans>
          ) : (
            <Trans>隐藏（已经用着的不受影响）</Trans>
          )}
        </button>
      )}
      <div className="my-1 h-px bg-line" />
      <p className="px-2 pb-0.5 pt-1 text-xs text-ink-3">
        <Trans>颜色</Trans>
      </p>
      {OPTION_COLORS.map((c) => (
        <button
          key={c}
          type="button"
          role="menuitemradio"
          aria-checked={current === c}
          className={MENU_ITEM}
          onClick={() =>
            c !== current &&
            replace(
              { color: c === autoColor ? undefined : c },
              t`已改状态「${look.label}」的颜色`,
            )
          }
        >
          <span className="flex items-center gap-2">
            <span
              className={cn(
                "size-4 shrink-0 rounded-sm ring-1 ring-inset ring-line",
                OPTION_COLOR_TAG[c],
              )}
            />
            {optionColorLabel(c)}
          </span>
          {current === c && <Check size={12} className="shrink-0" />}
        </button>
      ))}
    </Popover>
  );
}

/** 只列出任务所在空间的成员 + AI（私人任务不能指派给不在私人空间的人，服务端也会拦） */
function AssigneePicker({
  ctx,
  task,
  onPick,
}: {
  ctx: Ctx;
  task: Task;
  onPick: (v: string | null) => void;
}) {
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
      label={
        task.assigneeId ? (
          <span className={cn(TAG, "truncate", tagColor(task.assigneeId))}>
            {assigneeName(ctx, task.assigneeId)}
          </span>
        ) : null
      }
      ariaLabel={t`负责人`}
      options={options}
      value={task.assigneeId ?? null}
      onPick={onPick}
    />
  );
}

/**
 * 领域（多选，像 Notion 的 multi-select）：格子里是领域标签；点开可以搜索、勾选 / 取消，
 * 输入一个没有的名字可以直接新建（建在任务所在空间的根下面，type = area）。
 * 每个选项像 Notion 一样：左边拖动柄换顺序（同一个空间里），右边「⋯」改名、改颜色、删除（LYC 2026-12-10）。
 */
function AreaPicker({ ctx, task }: { ctx: Ctx; task: Task }) {
  const { t } = useLingui();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  /** 正在改的选项（「⋯」打开的小菜单） */
  const [editing, setEditing] = useState<string | null>(null);
  const [drag, setDrag] = useState<{ id: string; over: string | null } | null>(
    null,
  );
  const { setAreas, createArea } = ctx.actions;
  const editable = !!setAreas;
  const chosen = task.areas.map((a) => a._id);
  const set = (ids: string[]) =>
    setAreas && ctx.run(() => setAreas(task._id, ids));
  const toggle = (id: string) =>
    set(chosen.includes(id) ? chosen.filter((x) => x !== id) : [...chosen, id]);

  const q = query.trim();
  // 每个空间有自己的领域（LYC 2026-12-10）：只列任务所在空间的，按排好的顺序（服务器返回的就是）
  const options = ctx.areaOptions.filter(
    (o) =>
      o.workspaceId === task.workspaceId &&
      (!q || o.title.toLowerCase().includes(q.toLowerCase())),
  );
  const exact = ctx.areaOptions.some(
    (o) => o.workspaceId === task.workspaceId && o.title === q,
  );
  /** 新建一个叫 q 的领域并加到这个任务上 */
  const add = () => {
    if (!q || !createArea) return;
    setQuery("");
    ctx.run(async () => {
      const id = await createArea(task.workspaceId, q);
      if (id && setAreas) await setAreas(task._id, [...chosen, id]);
    });
  };
  const reorder = ctx.areaEdit?.reorder;
  /** 把 from 拖到 to 的位置（只能在同一个空间里换顺序） */
  const dropOn = (from: string, to: string) => {
    const a = ctx.areaOptions.find((o) => o._id === from);
    const b = ctx.areaOptions.find((o) => o._id === to);
    if (
      !a ||
      !b ||
      a._id === b._id ||
      a.workspaceId !== b.workspaceId ||
      !reorder
    )
      return;
    // 往下拖放在目标后面，往上拖放在目标前面（和拖动时的那条线一致）
    const ids = ctx.areaOptions
      .filter((o) => o.workspaceId === a.workspaceId)
      .map((o) => o._id);
    const toIdx = ids.indexOf(to);
    ids.splice(ids.indexOf(from), 1);
    ids.splice(toIdx, 0, from);
    reorder(a.workspaceId, ids);
  };
  const dragFrom = drag
    ? ctx.areaOptions.find((o) => o._id === drag.id)
    : undefined;
  const sameSpaceIdx = (id: string) =>
    ctx.areaOptions
      .filter((o) => o.workspaceId === dragFrom?.workspaceId)
      .findIndex((o) => o._id === id);

  const tags = task.areas.map((a) => (
    <span key={a._id} className={cn(TAG, "shrink-0", ctx.areaTag(a._id))}>
      {a.title}
    </span>
  ));
  if (!editable)
    return <span className="flex min-w-0 gap-1 overflow-hidden">{tags}</span>;
  return (
    <div className="relative w-full">
      <button
        type="button"
        aria-label={t`领域`}
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className="flex h-7 w-full min-w-0 items-center gap-1 overflow-hidden rounded-sm text-left text-sm"
      >
        {tags.length ? (
          tags
        ) : (
          <span className="text-ink-3 opacity-0 group-hover/row:opacity-100">
            —
          </span>
        )}
      </button>
      {open && (
        <Popover
          wide
          onClose={() => {
            setOpen(false);
            setQuery("");
            setEditing(null);
          }}
        >
          {task.areas.length > 0 && (
            <div className="flex flex-wrap gap-1 px-1 pb-1.5 pt-0.5">
              {task.areas.map((a) => (
                <span
                  key={a._id}
                  className={cn(TAG, "gap-1 pr-0.5", ctx.areaTag(a._id))}
                >
                  {a.title}
                  <button
                    type="button"
                    onClick={() => toggle(a._id)}
                    aria-label={t`去掉领域 ${a.title}`}
                    className="grid size-4 place-items-center rounded-sm text-ink-3 hover:bg-line/60 hover:text-ink"
                  >
                    <X size={10} />
                  </button>
                </span>
              ))}
            </div>
          )}
          <input
            autoFocus
            value={query}
            aria-label={t`搜索或新建领域`}
            placeholder={t`搜索或新建领域…`}
            onChange={(e) => setQuery(e.target.value.slice(0, 60))}
            onKeyDown={(e) => {
              // 回车：有同名的就勾上 / 取消，没有就新建
              if (!isEnterKey(e) || !q) return;
              e.preventDefault();
              const hit = options.find((o) => o.title === q);
              if (hit) toggle(hit._id);
              else add();
            }}
            className="mb-1 w-full rounded-sm border border-line bg-canvas px-2 py-1 text-sm text-ink outline-none placeholder:text-ink-3 focus:border-accent"
          />
          {options.length > 0 && (
            <p className="flex items-center gap-1.5 px-2 pb-0.5 pt-1 text-xs text-ink-3">
              {ctx.multiSpace ? (
                <>
                  {ctx.spaceMark?.(task.workspaceId)}
                  <Trans>{ctx.wsName[task.workspaceId]} 的领域</Trans>
                </>
              ) : (
                <Trans>选择或新建一个领域</Trans>
              )}
            </p>
          )}
          {options.map((o) => {
            const canDrag = !!reorder && !q;
            const over =
              drag &&
              drag.over === o._id &&
              drag.id !== o._id &&
              dragFrom?.workspaceId === o.workspaceId;
            return (
              <div
                key={o._id}
                onDragOver={(e) => {
                  if (!drag || dragFrom?.workspaceId !== o.workspaceId) return;
                  e.preventDefault();
                  if (drag.over !== o._id) setDrag({ ...drag, over: o._id });
                }}
                onDrop={(e) => {
                  e.preventDefault();
                  if (drag) dropOn(drag.id, o._id);
                  setDrag(null);
                }}
                className={cn(
                  "group/opt flex items-center rounded-sm hover:bg-line/60",
                  editing === o._id && "bg-line/60",
                  drag?.id === o._id && "opacity-50",
                  over &&
                    (sameSpaceIdx(drag.id) < sameSpaceIdx(o._id)
                      ? "shadow-[inset_0_-2px_0_var(--color-ink-3)]"
                      : "shadow-[inset_0_2px_0_var(--color-ink-3)]"),
                )}
              >
                {canDrag && (
                  <span
                    draggable
                    role="button"
                    tabIndex={-1}
                    aria-label={t`拖动换顺序`}
                    title={t`拖动换顺序`}
                    onDragStart={(e) => {
                      e.dataTransfer.effectAllowed = "move";
                      e.dataTransfer.setData("text/plain", o._id);
                      setDrag({ id: o._id, over: null });
                    }}
                    onDragEnd={() => setDrag(null)}
                    className="grid h-7 w-4 shrink-0 cursor-grab place-items-center text-ink-3 opacity-0 transition-opacity duration-150 hover:text-ink active:cursor-grabbing group-hover/opt:opacity-100 touch:hidden"
                  >
                    <GripVertical size={12} />
                  </span>
                )}
                <button
                  type="button"
                  role="menuitemcheckbox"
                  aria-checked={chosen.includes(o._id)}
                  className={cn(
                    MENU_ITEM,
                    "min-w-0 flex-1 hover:bg-transparent",
                    canDrag && "pl-1",
                  )}
                  onClick={() => toggle(o._id)}
                >
                  <span className="flex min-w-0 items-center gap-2">
                    <span className={cn(TAG, "truncate", ctx.areaTag(o._id))}>
                      {o.title}
                    </span>
                  </span>
                  {chosen.includes(o._id) && (
                    <Check size={12} className="shrink-0" />
                  )}
                </button>
                {ctx.areaEdit && (
                  <span className="relative shrink-0">
                    <button
                      type="button"
                      aria-label={t`编辑领域 ${o.title}`}
                      aria-expanded={editing === o._id}
                      onClick={() =>
                        setEditing((cur) => (cur === o._id ? null : o._id))
                      }
                      className={cn(
                        "mr-0.5 grid size-6 place-items-center rounded-sm text-ink-3 transition-opacity duration-150 hover:bg-line hover:text-ink",
                        editing === o._id
                          ? "opacity-100"
                          : "opacity-0 group-hover/opt:opacity-100 focus-visible:opacity-100 touch:opacity-100",
                      )}
                    >
                      <Ellipsis size={14} />
                    </button>
                    {editing === o._id && (
                      <AreaOptionMenu
                        ctx={ctx}
                        option={o}
                        edit={ctx.areaEdit}
                        onClose={() => setEditing(null)}
                      />
                    )}
                  </span>
                )}
              </div>
            );
          })}
          {q && !exact && createArea && (
            <button
              type="button"
              role="menuitem"
              className={cn(MENU_ITEM, "justify-start")}
              onClick={add}
            >
              <Plus size={12} className="shrink-0 text-ink-3" />
              <span className="truncate">
                <Trans>新建领域「{q}」</Trans>
              </span>
            </button>
          )}
        </Popover>
      )}
    </div>
  );
}

/**
 * 领域选项的「⋯」小菜单（像 Notion）：最上面改名（回车或点外面保存），删除，颜色。
 * 空间的根（如 EverHarvest）只能改颜色：名字在「空间与成员」里改，空间也不能在这里删。
 * 删除只删这个领域：任务上的这个领域去掉，挂在它下面的内容上移一层，不会删掉；可以撤销。
 */
function AreaOptionMenu({
  ctx,
  option,
  edit,
  onClose,
}: {
  ctx: Ctx;
  option: AreaOption;
  edit: AreaEdit;
  onClose: () => void;
}) {
  const { t } = useLingui();
  const [name, setName] = useState(option.title);
  const [confirming, setConfirming] = useState(false);
  const saveName = () => {
    const v = name.trim().slice(0, 60);
    if (v && v !== option.title) edit.update(option, { title: v });
    else setName(option.title);
  };
  const current: OptionColor = isOptionColor(option.color)
    ? option.color
    : autoOptionColor(option._id);
  const used = ctx.tasks.filter((x) =>
    x.areas.some((a) => a._id === option._id),
  ).length;
  return (
    <Popover
      nested
      onClose={() => {
        saveName();
        onClose();
      }}
    >
      <>
        <input
          autoFocus
          value={name}
          maxLength={60}
          aria-label={t`领域的名字`}
          onFocus={(e) => e.currentTarget.select()}
          onChange={(e) => setName(e.target.value)}
          onBlur={saveName}
          onKeyDown={(e) => {
            if (isEnterKey(e)) {
              e.preventDefault();
              saveName();
              onClose();
            }
          }}
          className="mb-1 w-full rounded-sm border border-line bg-canvas px-2 py-1 text-sm text-ink outline-none focus:border-accent"
        />
        {edit.remove &&
          (confirming ? (
            <div className="space-y-1 rounded-sm bg-fill px-2 py-1.5">
              <p className="text-xs text-ink-2">
                {used > 0 ? (
                  <Trans>
                    {used} 个任务上的「{option.title}
                    」会去掉。挂在它下面的内容会上移一层，不会删掉。
                  </Trans>
                ) : (
                  <Trans>
                    挂在「{option.title}」下面的内容会上移一层，不会删掉。
                  </Trans>
                )}
              </p>
              <div className="flex justify-end gap-1">
                <button
                  type="button"
                  className="rounded-sm px-2 py-0.5 text-xs text-ink-2 hover:bg-line/60"
                  onClick={() => setConfirming(false)}
                >
                  <Trans>取消</Trans>
                </button>
                <button
                  type="button"
                  className="rounded-sm bg-danger px-2 py-0.5 text-xs text-canvas hover:opacity-90"
                  onClick={() => {
                    edit.remove!(option);
                    onClose();
                  }}
                >
                  <Trans>删除</Trans>
                </button>
              </div>
            </div>
          ) : (
            <button
              type="button"
              role="menuitem"
              className={cn(MENU_ITEM, "justify-start hover:text-danger")}
              onClick={() => setConfirming(true)}
            >
              <Trash2 size={14} className="shrink-0" />
              <Trans>删除</Trans>
            </button>
          ))}
        <div className="my-1 h-px bg-line" />
      </>
      <p className="px-2 pb-0.5 pt-1 text-xs text-ink-3">
        <Trans>颜色</Trans>
      </p>
      {OPTION_COLORS.map((c) => (
        <button
          key={c}
          type="button"
          role="menuitemradio"
          aria-checked={current === c}
          className={MENU_ITEM}
          onClick={() => {
            if (c !== current || !isOptionColor(option.color))
              edit.update(option, { color: c });
          }}
        >
          <span className="flex items-center gap-2">
            <span
              className={cn(
                "size-4 shrink-0 rounded-sm ring-1 ring-inset ring-line",
                OPTION_COLOR_TAG[c],
              )}
            />
            {optionColorLabel(c)}
          </span>
          {current === c && <Check size={12} className="shrink-0" />}
        </button>
      ))}
    </Popover>
  );
}

/**
 * 层级：数字 + 这一层的名字（如「3 任务」）。点开给每一层起名字（每人一份，按空间分开：改的是这个任务所在空间的）：
 * 列出 0 到表里最深的一层再多一层，当前这一层排在焦点上。
 */
function LevelCell({
  ctx,
  depth,
  ws,
}: {
  ctx: Ctx;
  depth: number;
  ws: string;
}) {
  const { t } = useLingui();
  const [open, setOpen] = useState(false);
  /** 正在拖的层 / 拖到的位置 */
  const [drag, setDrag] = useState<{ from: number; over: number } | null>(null);
  const levelNames = ctx.levelNames[ws] ?? {};
  const name = levelNames[String(depth)];
  const label = (
    <span className="flex min-w-0 items-baseline justify-end gap-1.5">
      <span className="font-mono text-xs text-ink-3">{depth}</span>
      {name && <span className="truncate text-sm text-ink-2">{name}</span>}
    </span>
  );
  if (!ctx.saveLevelNames) return label;
  const save = (next: Record<string, string>) => ctx.saveLevelNames?.(ws, next);
  const max =
    Math.max(
      depth,
      ...ctx.tasks.filter((x) => x.workspaceId === ws).map((x) => x.depth),
      ...Object.keys(levelNames).map(Number),
    ) + 1;
  /** 把第 from 层的名字挪到第 to 层，中间的名字依次让开（像拖动列表排序） */
  const moveName = (from: number, to: number) => {
    if (from === to) return;
    const list = Array.from(
      { length: max + 1 },
      (_, i) => levelNames[String(i)] ?? "",
    );
    const [item] = list.splice(from, 1);
    list.splice(to, 0, item);
    const next: Record<string, string> = {};
    list.forEach((n, i) => n && (next[String(i)] = n));
    save(next);
  };
  return (
    <div className="relative min-w-0">
      <button
        type="button"
        aria-label={t`层级的名字`}
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className="flex h-7 w-full min-w-0 items-center justify-end rounded-sm transition-colors duration-150 hover:text-ink"
      >
        {label}
      </button>
      {open && (
        <Popover onClose={() => setOpen(false)} align="right" wide>
          <p className="px-2 pb-1 pt-1.5 text-xs text-ink-3">
            <Trans>给每一层起个名字（只有你看得到）</Trans>
          </p>
          {Array.from({ length: max + 1 }, (_, level) => (
            <div
              key={level}
              onDragOver={(e) => {
                if (!drag) return;
                e.preventDefault();
                if (drag.over !== level) setDrag({ ...drag, over: level });
              }}
              onDrop={(e) => {
                e.preventDefault();
                if (drag) moveName(drag.from, level);
                setDrag(null);
              }}
              className={cn(
                "group/level flex items-center gap-1 rounded-sm py-1 pl-0.5 pr-2",
                level === depth && "bg-fill",
                drag?.from === level && "opacity-50",
                drag &&
                  drag.over === level &&
                  drag.from !== level &&
                  (drag.from < level
                    ? "shadow-[inset_0_-2px_0_var(--color-ink-3)]"
                    : "shadow-[inset_0_2px_0_var(--color-ink-3)]"),
              )}
            >
              <span
                draggable
                role="button"
                tabIndex={-1}
                aria-label={t`拖动换层`}
                title={t`拖动换层`}
                onDragStart={(e) => {
                  e.dataTransfer.effectAllowed = "move";
                  e.dataTransfer.setData("text/plain", String(level));
                  setDrag({ from: level, over: level });
                }}
                onDragEnd={() => setDrag(null)}
                className="grid h-6 w-4 shrink-0 cursor-grab place-items-center text-ink-3 opacity-0 transition-opacity duration-150 hover:text-ink active:cursor-grabbing group-hover/level:opacity-100"
              >
                <GripVertical size={12} />
              </span>
              <span className="w-5 shrink-0 text-right font-mono text-xs text-ink-3">
                {level}
              </span>
              <input
                key={levelNames[String(level)] ?? ""}
                autoFocus={level === depth}
                defaultValue={levelNames[String(level)] ?? ""}
                maxLength={30}
                aria-label={t`第 ${level} 层的名字`}
                placeholder={
                  level === 0
                    ? t`如：人生`
                    : level === 1
                      ? t`如：领域`
                      : level === 2
                        ? t`如：项目`
                        : level === 3
                          ? t`如：任务`
                          : ""
                }
                onBlur={(e) => {
                  const v = e.currentTarget.value.trim();
                  if (v === (levelNames[String(level)] ?? "")) return;
                  const next = { ...levelNames };
                  if (v) next[String(level)] = v;
                  else delete next[String(level)];
                  save(next);
                }}
                onKeyDown={(e) => {
                  if (isEnterKey(e)) e.currentTarget.blur();
                  // ⌥↑ / ⌥↓：键盘换层
                  if (
                    e.altKey &&
                    (e.key === "ArrowUp" || e.key === "ArrowDown")
                  ) {
                    e.preventDefault();
                    const to = level + (e.key === "ArrowUp" ? -1 : 1);
                    if (to >= 0 && to <= max) moveName(level, to);
                  }
                }}
                className="h-7 min-w-0 flex-1 rounded-sm bg-transparent px-1.5 text-sm text-ink outline-none ring-1 ring-line placeholder:text-ink-3 focus:ring-ink-3"
              />
            </div>
          ))}
        </Popover>
      )}
    </div>
  );
}

/** 依赖：显示这个任务在等的任务（没完成的用 warning 点标出），可以加和删 */
function Deps({ ctx, task }: { ctx: Ctx; task: Task }) {
  const { t } = useLingui();
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const taken = new Set([task._id, ...task.dependsOn.map((d) => d._id)]);
  const candidates = ctx.tasks
    .filter(
      (x) =>
        !taken.has(x._id) && x.title.toLowerCase().includes(q.toLowerCase()),
    )
    .slice(0, 8);
  return (
    <>
      {/* 依赖多了放不下时只裁掉标签，后面的「+」一直留在格子里 */}
      <div
        className="flex min-w-0 items-center gap-1 overflow-hidden"
        title={task.dependsOn.map((d) => d.title).join("\n") || undefined}
      >
        {task.dependsOn.map((d) => {
          const done = d.status === "done" || d.status === "cancelled";
          return (
            <span
              key={d._id}
              className="group/dep inline-flex max-w-40 shrink-0 items-center gap-1 rounded-sm bg-fill px-1.5 py-0.5 text-xs text-ink-2"
            >
              {!done && (
                <span className="size-1.5 shrink-0 rounded-full bg-warning" />
              )}
              <span className="truncate">{d.title}</span>
              <button
                type="button"
                aria-label={t`去掉依赖`}
                onClick={() =>
                  d.linkId &&
                  ctx.run(() => ctx.actions.removeDependency(d.linkId!))
                }
                className="hidden text-ink-3 hover:text-ink group-hover/dep:inline"
              >
                <X size={10} />
              </button>
            </span>
          );
        })}
      </div>
      <div className="relative shrink-0">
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
/**
 * 上一层 / 下一层的选择器（LYC 2026-12-03：一个节点可以有好几个上一层、好几个下一层）。
 * 一个节点只有一个「主上一层」（决定它在大纲里的位置、层级、进度往哪里汇总、属于哪个空间）；
 * 另外的上一层 / 下一层都是「同时服务于」连线：一条连线两头都看得到（A 加了 B 做下一层，B 的上一层里自动有 A），不用连两次。
 * 候选只在同一个空间里（不会把私人节点连进 EverHarvest）。
 */
function LinkPicker({
  ctx,
  task,
  side,
  onClose,
}: {
  ctx: Ctx;
  task: Task;
  side: "parent" | "child";
  onClose: () => void;
}) {
  const { t } = useLingui();
  const [q, setQ] = useState("");
  const [options, setOptions] = useState<NodeOption[] | null>(null);
  useEffect(() => {
    let alive = true;
    ctx.actions.parentOptions(task.workspaceId).then(
      (o) => alive && setOptions(o),
      () => alive && setOptions([]),
    );
    return () => {
      alive = false;
    };
  }, [ctx.actions, task.workspaceId]);
  const canLink = !!ctx.actions.addServes;
  const extras =
    (side === "parent" ? task.alsoParents : task.alsoChildren) ?? [];
  const linked = new Set([
    task._id,
    ...extras.map((x) => x._id),
    ...(side === "parent"
      ? task.parent
        ? [task.parent._id]
        : []
      : task.children.map((c) => c._id)),
  ]);
  const self = options?.find((o) => o._id === task._id);
  // 上一层不能是自己的子孙，下一层不能是自己的祖先（不然树和图上会绕回来）
  const candidates = (options ?? [])
    .filter((o) => !linked.has(o._id))
    .filter((o) =>
      side === "parent"
        ? !o.ancestorIds.includes(task._id)
        : !self?.ancestorIds.includes(o._id),
    )
    .filter((o) => o.title.toLowerCase().includes(q.toLowerCase()))
    .slice(0, 30);
  const link = (otherId: string) => {
    const add = ctx.actions.addServes!;
    ctx.run(() =>
      side === "parent" ? add(otherId, task._id) : add(task._id, otherId),
    );
  };
  const unlink = (linkId: string) =>
    ctx.run(() => ctx.actions.removeDependency(linkId));
  const move = (parentId: string) => {
    onClose();
    if (parentId !== task.parent?._id)
      ctx.run(() => ctx.actions.move(task._id, parentId));
  };
  // 去掉主上一层：有「同时服务于」的上一层就把第一个升成主上一层；没有就上移一层（挂到上一层的上一层）。
  // 主上一层是空间根时没有更上面的地方可去（根的上面是别的空间或没有），不能去掉。
  const parentOpt = task.parent
    ? options?.find((o) => o._id === task.parent!._id)
    : undefined;
  const grandId = parentOpt?.ancestorIds.at(-1);
  const promote = side === "parent" ? extras.find((x) => x.linkId) : undefined;
  const removeMain =
    side !== "parent" || !task.parent || !ctx.actions.move
      ? undefined
      : promote
        ? () => {
            onClose();
            ctx.run(async () => {
              await ctx.actions.move(task._id, promote._id);
              await ctx.actions.removeDependency(promote.linkId!);
            });
          }
        : grandId && options?.some((o) => o._id === grandId)
          ? () => {
              onClose();
              ctx.run(() => ctx.actions.move(task._id, grandId));
            }
          : undefined;
  const current = (
    title: string,
    badge: ReactNode,
    onRemove?: () => void,
    key?: string,
  ) => (
    <div
      key={key}
      className="flex min-h-7 items-center gap-2 rounded-sm px-2 text-sm text-ink"
    >
      <span className="min-w-0 flex-1 truncate">{title}</span>
      {badge}
      {onRemove && (
        <button
          type="button"
          onClick={onRemove}
          aria-label={t`去掉「${title}」`}
          title={t`去掉`}
          className="grid size-5 shrink-0 place-items-center rounded-sm text-ink-3 transition-colors duration-150 hover:bg-fill hover:text-danger"
        >
          <X size={12} />
        </button>
      )}
    </div>
  );
  const mainBadge = (
    <span className="shrink-0 text-xs text-ink-3">
      {side === "parent" ? t`主` : t`子节点`}
    </span>
  );
  return (
    <Popover onClose={onClose} wide>
      <p className="px-2 pb-1 pt-0.5 text-xs text-ink-3">
        {side === "parent" ? <Trans>上一层</Trans> : <Trans>下一层</Trans>}
      </p>
      {side === "parent"
        ? task.parent && current(task.parent.title, mainBadge, removeMain)
        : task.children.map((c) =>
            current(c.title, mainBadge, undefined, c._id),
          )}
      {extras.map((x) =>
        current(
          x.title,
          <span className="shrink-0 text-xs text-ink-3">
            <Trans>同时服务于</Trans>
          </span>,
          x.linkId ? () => unlink(x.linkId!) : undefined,
          `s:${x._id}`,
        ),
      )}
      {!task.parent && side === "parent" && extras.length === 0 && (
        <p className="px-2 py-1 text-xs text-ink-3">
          <Trans>还没有</Trans>
        </p>
      )}
      <div className="my-1 h-px bg-line" />
      <input
        autoFocus
        value={q}
        onChange={(e) => setQ(e.target.value)}
        placeholder={
          side === "parent" ? t`搜索，加一个上一层` : t`搜索，加一个下一层`
        }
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
          <div key={c._id} className="group/opt flex items-center gap-1">
            <button
              type="button"
              role="menuitem"
              className={cn(MENU_ITEM, "min-w-0 flex-1")}
              // 有「同时服务于」时点一下是加一个；没有（只读示例等）就是换主上一层
              onClick={() =>
                canLink
                  ? link(c._id)
                  : side === "parent"
                    ? move(c._id)
                    : undefined
              }
            >
              <span className="flex min-w-0 items-baseline gap-2">
                <span className="shrink-0 font-mono text-xs text-ink-3">
                  {c.depth}
                </span>
                <span className="truncate">{c.title}</span>
              </span>
              {canLink && <Plus size={12} className="shrink-0 text-ink-3" />}
            </button>
            {side === "parent" && canLink && (
              <button
                type="button"
                onClick={() => move(c._id)}
                title={t`移到这下面（换主上一层，连同下面的一起移动）`}
                className="shrink-0 rounded-sm px-1.5 py-1 text-xs text-ink-3 opacity-0 transition-opacity duration-150 hover:bg-fill hover:text-ink focus-visible:opacity-100 group-hover/opt:opacity-100"
              >
                <Trans>移到这下面</Trans>
              </button>
            )}
          </div>
        ))
      )}
    </Popover>
  );
}

function ParentPicker({ ctx, task }: { ctx: Ctx; task: Task }) {
  const { t } = useLingui();
  const [open, setOpen] = useState(false);
  return (
    <div className="relative w-full min-w-0">
      <button
        type="button"
        aria-label={t`上一层`}
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        title={[
          task.parent?.title,
          ...(task.alsoParents ?? []).map((p) => t`${p.title}（同时服务于）`),
        ]
          .filter(Boolean)
          .join("\n")}
        className="flex h-7 w-full min-w-0 items-center rounded-sm text-left text-sm text-ink-2 transition-colors duration-150 hover:text-ink"
      >
        {task.parent || task.alsoParents?.length ? (
          // 主上一层在前；「同时服务于」的几项接在后面，颜色淡一点
          <span className="truncate">
            {task.parent?.title}
            {task.alsoParents?.length ? (
              <span className="text-ink-3">
                {task.parent ? "、" : ""}
                {task.alsoParents.map((p) => p.title).join("、")}
              </span>
            ) : null}
          </span>
        ) : (
          <span className="text-ink-3 opacity-0 group-hover/row:opacity-100">
            —
          </span>
        )}
      </button>
      {open && (
        <LinkPicker
          ctx={ctx}
          task={task}
          side="parent"
          onClose={() => setOpen(false)}
        />
      )}
    </div>
  );
}

/** 下一层：直接子节点（子任务、要点等），最多显示三个，其余显示数量 */
/** 下一层：直接子节点（实底标签）+「同时服务于」指向的（虚线框标签，LYC 2026-12-03） */
function Children({ task }: { task: Task }) {
  const { t } = useLingui();
  const all = [
    ...task.children.map((c) => ({ ...c, serves: false })),
    ...(task.alsoChildren ?? []).map((c) => ({ ...c, serves: true })),
  ];
  const shown = all.slice(0, 3);
  const more = all.length - shown.length;
  return (
    <>
      {shown.map((c) => {
        const done = c.status === "done" || c.status === "cancelled";
        return (
          <span
            key={`${c.serves ? "s" : "c"}:${c._id}`}
            title={c.serves ? t`${c.title}（同时服务于）` : c.title}
            className={cn(
              "inline-flex max-w-32 items-center rounded-sm px-1.5 py-0.5 text-xs",
              c.serves ? "border border-dashed border-line" : "bg-fill",
              done ? "text-ink-3" : "text-ink-2",
            )}
          >
            <span className="truncate">{c.title}</span>
          </span>
        );
      })}
      {more > 0 && (
        <span className="shrink-0 font-mono text-xs text-ink-3">+{more}</span>
      )}
    </>
  );
}

/** 表格里的「下一层」：点一下弹出选择器，可以加 / 去掉「同时服务于」的下一层 */
function ChildrenCell({ ctx, task }: { ctx: Ctx; task: Task }) {
  const { t } = useLingui();
  const [open, setOpen] = useState(false);
  const empty = task.children.length === 0 && !task.alsoChildren?.length;
  return (
    <div className="relative w-full min-w-0">
      <button
        type="button"
        aria-label={t`下一层`}
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className="flex h-7 w-full min-w-0 items-center gap-1 overflow-hidden rounded-sm text-left"
      >
        {empty ? (
          <span className="text-sm text-ink-3 opacity-0 group-hover/row:opacity-100">
            —
          </span>
        ) : (
          <Children task={task} />
        )}
      </button>
      {open && (
        <LinkPicker
          ctx={ctx}
          task={task}
          side="child"
          onClose={() => setOpen(false)}
        />
      )}
    </div>
  );
}

/** 看板：按人分列，每列里按状态分段；拖动卡片换负责人 / 换状态 */
/**
 * 拖到另一组 = 改成这一组的值（负责人 / 状态 / 优先级 / 自定义属性）；空间、项目、领域、截止日的分组拖过去不改。
 */
function applyGroupDrop(
  ctx: Ctx,
  task: Task,
  by: GroupBy,
  key: string,
  patch: TaskPatch,
): void {
  if (by === "none" || groupKey(task, by, ctx.defs, ctx.today) === key) return;
  if (by === "assignee") patch.assigneeId = key || null;
  else if (by === "status") {
    // 新加的状态只在它的空间里有：拖到别的空间的「待验证」不改
    if (
      isCustomStatus(key) &&
      !ctx.statusesOf(task.workspaceId).some((o) => o.id === key)
    )
      return;
    Object.assign(
      patch,
      statusPatchFor(key || null, ctx.statusesOf(task.workspaceId)),
    );
  } else if (by === "priority")
    patch.priority = (key || null) as Priority | null;
  else if (isPropKey(by)) {
    // 按自定义属性分组的看板：拖到别的列 = 改这个属性的值
    const { setProp } = ctx.actions;
    const def = ctx.defs.get(propIdOf(by));
    if (setProp && def && def.workspaceId === task.workspaceId)
      ctx.run(() =>
        setProp(
          task._id,
          def._id,
          def.type === "checkbox" ? key === "1" : key || null,
        ),
      );
  }
}

/** 看板：按分组分列，每列里再按子分组分段（默认按状态，像 Notion 的「分组 + 子分组」） */
function Board({
  ctx,
  rows,
  group,
  subGroup,
}: {
  ctx: Ctx;
  rows: Task[];
  group: GroupBy;
  subGroup: GroupBy;
}) {
  const { t } = useLingui();
  const columns = groupTasks(
    rows,
    group,
    groupOrder(ctx, group),
    ctx.defs,
    ctx.today,
  );
  const [dragId, setDragId] = useState<string | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const drop = (colKey: string, laneKey: string) => {
    const task = rows.find((r) => r._id === dragId);
    setDragId(null);
    setOver(null);
    if (!task) return;
    const patch: TaskPatch = {};
    applyGroupDrop(ctx, task, subGroup, laneKey, patch);
    applyGroupDrop(ctx, task, group, colKey, patch);
    if (Object.keys(patch).length)
      ctx.run(() => ctx.actions.update(task._id, patch));
  };
  // 按状态分段时，拖动中把没有卡片的状态也露出来，可以拖进去（取消的不露）
  const dragLanes: string[] =
    subGroup === "status" ? STATUS_ORDER.filter((x) => x !== "cancelled") : [];
  return (
    <div
      className="-mx-2 flex flex-1 gap-4 overflow-x-auto px-2 pb-6"
      data-no-tab-swipe={dragId ? "" : undefined}
    >
      {columns.map((col) => {
        const lanes = groupTasks(
          col.tasks,
          subGroup,
          groupOrder(ctx, subGroup),
          ctx.defs,
          ctx.today,
        );
        const keys = dragId
          ? [...new Set([...lanes.map((l) => l.key), ...dragLanes])]
          : lanes.map((l) => l.key);
        if (subGroup === "status") {
          const baseOf = (k: string) =>
            lanes.find((l) => l.key === k)?.tasks[0]?.status ??
            (isCustomStatus(k) ? undefined : (k as Status));
          keys.sort((a, b) =>
            a === ""
              ? 1
              : b === ""
                ? -1
                : statusRankOf(a, baseOf(a), STATUS_ORDER) -
                  statusRankOf(b, baseOf(b), STATUS_ORDER),
          );
        }
        return (
          <section key={col.key} className="w-72 shrink-0">
            <header className="flex items-baseline gap-2 px-1 pb-2 pt-1 text-sm">
              <span className="font-medium text-ink">
                {groupTitle(ctx, group, col.key, col.tasks[0])}
              </span>
              <span className="font-mono text-xs text-ink-3">
                {col.tasks.length}
              </span>
            </header>
            {keys.map((laneKey) => {
              const cards = lanes.find((l) => l.key === laneKey)?.tasks ?? [];
              const id = `${col.key}:${laneKey}`;
              return (
                <div
                  key={laneKey || "none"}
                  onDragOver={(e) => {
                    e.preventDefault();
                    setOver(id);
                  }}
                  onDragLeave={() => setOver((o) => (o === id ? null : o))}
                  onDrop={() => drop(col.key, laneKey)}
                  className={cn(
                    "mb-3 rounded-md p-1 transition-colors duration-150",
                    over === id && "bg-fill",
                  )}
                >
                  {subGroup !== "none" && (
                    <p className="flex items-center gap-2 px-1 pb-1 text-xs text-ink-3">
                      {subGroup === "status" && laneKey ? (
                        <TaskStatusChip
                          ctx={ctx}
                          wsId={cards[0]?.workspaceId}
                          statusKey={laneKey}
                          base={cards[0]?.status}
                        />
                      ) : subGroup === "status" ? (
                        <span>{t`没有状态`}</span>
                      ) : (
                        <span
                          className={cn(
                            TAG,
                            "truncate",
                            groupTagColor(ctx, subGroup, laneKey, cards[0]),
                          )}
                        >
                          {cards[0]
                            ? groupTitle(ctx, subGroup, laneKey, cards[0])
                            : laneKey}
                        </span>
                      )}
                      {subGroup !== "status" && (
                        <span className="font-mono">{cards.length}</span>
                      )}
                    </p>
                  )}
                  <div className="space-y-1.5">
                    {cards.map((task) => (
                      <Card
                        key={task._id}
                        ctx={ctx}
                        task={task}
                        dragging={dragId === task._id}
                        onDrag={setDragId}
                      />
                    ))}
                  </div>
                </div>
              );
            })}
            <AddRow ctx={ctx} group={group} groupKey={col.key} />
          </section>
        );
      })}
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
      <p className="text-sm font-medium leading-5 text-ink">
        {ctx.spaceMark && (
          <span className="mr-1.5 inline-flex translate-y-0.5 align-top">
            {ctx.spaceMark(task.workspaceId, task._id)}
          </span>
        )}
        {task.title}
      </p>
      <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-ink-3">
        {task.priority && (
          <span className={cn("font-mono", PRIORITY_TEXT[task.priority])}>
            {task.priority.toUpperCase()}
          </span>
        )}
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

/**
 * 自定义属性的一格，按类型显示和编辑。属性只能填在同一个空间的任务上：别的空间的任务这一格是空的、不能点。
 */
function PropCell({
  ctx,
  task,
  def,
}: {
  ctx: Ctx;
  task: Task;
  def: PropertyDef;
}) {
  const { t, i18n } = useLingui();
  const { setProp } = ctx.actions;
  if (def.workspaceId !== task.workspaceId) return null;
  const value = readProp(task, def);
  const set = (v: unknown) =>
    setProp && ctx.run(() => setProp(task._id, def._id, v));
  const label = def.name;
  const optionTag = (o: PropOption) => (
    <span
      key={o.id}
      className={cn(
        TAG,
        "shrink-0 gap-1.5",
        "truncate",
        def.type === "status"
          ? STATUS_GROUP_TAG[o.group ?? "todo"]
          : tagColor(o.id),
      )}
    >
      {def.type === "status" && (
        <span className="size-2 shrink-0 rounded-full bg-current opacity-80" />
      )}
      {o.name}
    </span>
  );
  const readonly = !setProp;
  switch (def.type) {
    case "text":
      return readonly ? (
        <span className="truncate text-ink-2">{value as string}</span>
      ) : (
        <TextCell
          value={(value as string) ?? ""}
          ariaLabel={label}
          onSave={(v) => set(v || null)}
          className="text-ink-2"
        />
      );
    case "url":
      return (
        <>
          {readonly ? (
            <span className="truncate text-ink-2">{value as string}</span>
          ) : (
            <TextCell
              value={(value as string) ?? ""}
              ariaLabel={label}
              onSave={(v) => set(v || null)}
              className="text-ink-2 underline decoration-line underline-offset-2"
            />
          )}
          {typeof value === "string" && /^https?:\/\//i.test(value) && (
            <a
              href={value}
              target="_blank"
              rel="noopener noreferrer"
              aria-label={t`打开链接`}
              title={t`打开链接`}
              className="grid size-6 shrink-0 place-items-center rounded-sm text-ink-3 opacity-0 transition-opacity duration-150 hover:bg-line/60 hover:text-ink focus-visible:opacity-100 group-hover/row:opacity-100"
            >
              <ArrowUpRight size={14} />
            </a>
          )}
        </>
      );
    case "number":
      return readonly ? (
        value === undefined ? null : (
          <span className="flex w-full min-w-0 items-center justify-end gap-2">
            {def.numberFormat?.showNumber !== false ||
            !def.numberFormat?.display ? (
              <span className="font-mono text-xs text-ink-2">
                {formatNumber(value as number, def.numberFormat, i18n.locale)}
              </span>
            ) : null}
            {def.numberFormat?.display && (
              <NumberVisual
                display={def.numberFormat.display}
                fraction={fillFraction(value as number, def.numberFormat)}
              />
            )}
          </span>
        )
      ) : (
        <NumberCell
          value={value as number | undefined}
          ariaLabel={label}
          allowNegative
          format={def.numberFormat}
          onSave={(v) => set(v)}
        />
      );
    case "date":
      return readonly ? (
        value ? (
          <RelDate date={value as string} today={ctx.today} />
        ) : null
      ) : (
        <DateCell
          value={value as string | undefined}
          today={ctx.today}
          ariaLabel={label}
          onSave={(v) => set(v)}
        />
      );
    case "checkbox":
      return (
        <button
          type="button"
          role="checkbox"
          aria-checked={value === true}
          aria-label={label}
          disabled={readonly}
          onClick={() => set(value !== true)}
          className={cn(
            "grid size-4 shrink-0 place-items-center rounded-sm border transition-colors duration-150 active:scale-95",
            value === true
              ? "border-accent bg-accent text-canvas"
              : "border-ink-3 enabled:hover:border-ink-2",
          )}
        >
          {value === true && <Check size={12} strokeWidth={3} />}
        </button>
      );
    case "person": {
      const options: Option[] = [
        { value: null, label: tGlobal`空` },
        ...ctx.people
          .filter(
            (p) => !p.pending && p.workspaceIds.includes(task.workspaceId),
          )
          .map((p) => ({ value: p.userId, label: p.name })),
        { value: AI_ASSIGNEE, label: "AI" },
      ];
      const tag = value ? (
        <span className={cn(TAG, "truncate", tagColor(value as string))}>
          {assigneeName(ctx, value as string)}
        </span>
      ) : null;
      return readonly ? (
        tag
      ) : (
        <Picker
          label={tag}
          ariaLabel={label}
          options={options}
          value={(value as string) ?? null}
          onPick={set}
        />
      );
    }
    case "select":
    case "status": {
      const chosen = def.options.find((o) => o.id === value);
      const tag = chosen ? optionTag(chosen) : null;
      if (readonly) return tag;
      const toOption = (o: PropOption): Option => ({
        value: o.id,
        label: optionTag(o),
      });
      return def.type === "status" ? (
        <Picker
          label={tag}
          ariaLabel={label}
          options={[]}
          sections={STATUS_GROUPS.map((g) => ({
            title: statusGroupLabel(g),
            options: orderedStatus(def.options)
              .filter((o) => (o.group ?? "todo") === g)
              .map(toOption),
          }))}
          value={(value as string) ?? null}
          onPick={set}
        />
      ) : (
        <OptionPicker
          ctx={ctx}
          def={def}
          chosen={chosen ? [chosen.id] : []}
          multi={false}
          onChange={(ids) => set(ids[0] ?? null)}
          label={tag}
        />
      );
    }
    case "multi_select": {
      const ids = (value as string[] | undefined) ?? [];
      const tags = ids.flatMap((id) => {
        const o = def.options.find((x) => x.id === id);
        return o ? [optionTag(o)] : [];
      });
      const shown = tags.length ? (
        <span className="flex min-w-0 gap-1 overflow-hidden">{tags}</span>
      ) : null;
      if (readonly) return shown;
      return (
        <OptionPicker
          ctx={ctx}
          def={def}
          chosen={ids}
          multi
          onChange={(next) => set(next.length ? next : null)}
          label={shown}
        />
      );
    }
  }
}

/**
 * 单选 / 多选属性的选择器（像 Notion）：搜索选项、勾选 / 取消；输入没有的名字回车就新建一个选项。
 */
function OptionPicker({
  ctx,
  def,
  chosen,
  multi,
  onChange,
  label,
}: {
  ctx: Ctx;
  def: PropertyDef;
  chosen: string[];
  multi: boolean;
  onChange: (ids: string[]) => void;
  label: ReactNode;
}) {
  const { t } = useLingui();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const q = query.trim();
  const options = def.options.filter(
    (o) => !q || o.name.toLowerCase().includes(q.toLowerCase()),
  );
  const exact = def.options.find((o) => o.name === q);
  const pick = (id: string) => {
    if (multi)
      onChange(
        chosen.includes(id) ? chosen.filter((x) => x !== id) : [...chosen, id],
      );
    else {
      onChange(chosen[0] === id ? [] : [id]);
      setOpen(false);
    }
    setQuery("");
  };
  const { updateProperty } = ctx.actions;
  const create = () => {
    if (!q || !updateProperty) return;
    const id = newOptionId(def.options);
    setQuery("");
    ctx.run(async () => {
      await updateProperty(def._id, {
        options: [...def.options, { id, name: q.slice(0, 60) }],
      });
      onChange(multi ? [...chosen, id] : [id]);
    });
    if (!multi) setOpen(false);
  };
  return (
    <div className="relative w-full min-w-0">
      <button
        type="button"
        aria-label={def.name}
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className="flex h-7 w-full min-w-0 items-center gap-1 overflow-hidden rounded-sm text-left text-sm"
      >
        {label ?? (
          <span className="text-ink-3 opacity-0 group-hover/row:opacity-100">
            —
          </span>
        )}
      </button>
      {open && (
        <Popover
          onClose={() => {
            setOpen(false);
            setQuery("");
          }}
        >
          <input
            autoFocus
            value={query}
            aria-label={t`搜索或新建选项`}
            placeholder={t`搜索或新建选项…`}
            onChange={(e) => setQuery(e.target.value.slice(0, 60))}
            onKeyDown={(e) => {
              if (!isEnterKey(e) || !q) return;
              e.preventDefault();
              if (exact) pick(exact.id);
              else create();
            }}
            className="mb-1 w-full rounded-sm border border-line bg-canvas px-2 py-1 text-sm text-ink outline-none placeholder:text-ink-3 focus:border-accent"
          />
          {options.map((o) => (
            <button
              key={o.id}
              type="button"
              role={multi ? "menuitemcheckbox" : "menuitemradio"}
              aria-checked={chosen.includes(o.id)}
              className={MENU_ITEM}
              onClick={() => pick(o.id)}
            >
              <span
                className={cn(
                  TAG,
                  "truncate",
                  def.type === "status"
                    ? STATUS_GROUP_TAG[o.group ?? "todo"]
                    : tagColor(o.id),
                )}
              >
                {o.name}
              </span>
              {chosen.includes(o.id) && (
                <Check size={12} className="shrink-0" />
              )}
            </button>
          ))}
          {q && !exact && updateProperty && (
            <button
              type="button"
              role="menuitem"
              className={cn(MENU_ITEM, "justify-start")}
              onClick={create}
            >
              <Plus size={12} className="shrink-0 text-ink-3" />
              <span className="truncate">
                <Trans>新建选项「{q}」</Trans>
              </span>
            </button>
          )}
          {def.options.length === 0 && !q && (
            <p className="px-2 py-1 text-xs text-ink-3">
              <Trans>还没有选项，输入名字回车新建。</Trans>
            </p>
          )}
        </Popover>
      )}
    </div>
  );
}
