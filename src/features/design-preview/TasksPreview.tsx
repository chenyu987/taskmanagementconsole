import { lazy, Suspense, useMemo, useState } from "react";
import { TaskDetailView, type Comment } from "@/features/tasks/TaskDetailView";
import type { SpaceStatuses } from "@/features/tasks/statusOptions";
import { TasksView, type AreaOption, type TaskPatch, type TasksActions } from "@/features/tasks/TasksView";
import { sampleActivity } from "./activitySample";
import type { Layouts } from "@/features/tasks/layout";
import type { PropertyDef } from "@/features/tasks/properties";
import type { SavedView } from "@/features/tasks/views";
import { AI_ASSIGNEE, type NodeOption, type Person, type Task } from "@/features/tasks/model";
import { LAYERS_LEVEL_NAMES, LAYERS_LINKS, LAYERS_WS, layersNodes } from "./layersSeed";

const PreviewNote = lazy(() => import("./PreviewNote").then((m) => ({ default: m.PreviewNote })));

/**
 * 设计确认 / 截图用：多维表格的样例数据，写操作在内存里完成（可以真的改状态、拖卡片）。
 * 打开方式：本地 /?preview=tasks（固定「今天」= 2026-11-25，截图稳定）
 */
const TODAY = "2026-11-25";
const P = "p";
const E = "e";
const WORKSPACES = [
  { _id: P, name: "私人" },
  { _id: E, name: "EverHarvest" },
];
const PEOPLE: Person[] = [
  { userId: "lyc", email: "lyc@example.com", name: "LYC", pending: false, workspaceIds: [P, E, LAYERS_WS], isMe: true },
  { userId: "team", email: "team@example.com", name: "team", pending: false, workspaceIds: [E], isMe: false },
];
const season = { _id: "season", title: "2026–27 雪季上架" };
const job = { _id: "job", title: "求职" };

/** 树上没有状态的节点（空间根、领域、项目）：用来算上一层 / 下一层 / 层级。EverHarvest 的根挂在私人根下面 */
type Plain = { _id: string; title: string; type: string; workspaceId: string; parentId?: string };
const PLAIN: Plain[] = [
  { _id: "p-root", title: "人生", type: "vision", workspaceId: P },
  { _id: "career", title: "事业", type: "area", workspaceId: P, parentId: "p-root" },
  { _id: "health", title: "健康", type: "area", workspaceId: P, parentId: "p-root" },
  { _id: "job", title: job.title, type: "project", workspaceId: P, parentId: "career" },
  { _id: "e-root", title: "EverHarvest", type: "area", workspaceId: E, parentId: "career" },
  { _id: "season", title: season.title, type: "project", workspaceId: E, parentId: "e-root" },
];

type Seed = Partial<Omit<Task, "areas">> & Pick<Task, "_id" | "title" | "workspaceId" | "status"> & { areaIds?: string[] };
const SEED: Seed[] = [
  { _id: "ikon", title: "更新 Ikon Pass 价格表", workspaceId: E, status: "in_progress", assigneeId: "team", priority: "p0", startDate: "2026-11-23", dueDate: "2026-11-26", estimatedHours: 3, actualHours: 2, project: season },
  { _id: "epic", title: "确认 Epic Pass 团购报价", workspaceId: E, status: "blocked", assigneeId: "lyc", priority: "p0", dueDate: "2026-11-24", estimatedHours: 1, project: season, notes: "等 Vail 回邮件", hasNote: true, props: { "prop-channel": "wx" } },
  { _id: "listing", title: "上架页面文案（中英文）", workspaceId: E, status: "pending", assigneeId: "team", priority: "p1", dueDate: "2026-11-28", estimatedHours: 2, project: season },
  { _id: "listing-zh", title: "中文文案", workspaceId: E, status: "done", assigneeId: "team", parentId: "listing", completedAt: Date.UTC(2026, 10, 24, 6) },
  { _id: "listing-en", title: "英文文案", workspaceId: E, status: "pending", assigneeId: "lyc", parentId: "listing", dueDate: "2026-11-28" },
  { _id: "refund", title: "退款政策写清楚", workspaceId: E, status: "pending", assigneeId: "lyc", priority: "p2", dueDate: "2026-12-05", estimatedHours: 1.5, project: season },
  { _id: "faq", title: "整理客服常见问题", workspaceId: E, status: "pending", assigneeId: AI_ASSIGNEE, priority: "p1", estimatedHours: 1, project: season },
  { _id: "price-scan", title: "每天比对各渠道雪票价格", workspaceId: E, status: "in_progress", assigneeId: AI_ASSIGNEE, priority: "p2" },
  { _id: "cs", title: "回复退款邮件", workspaceId: E, status: "done", assigneeId: "team", completedAt: Date.UTC(2026, 10, 24, 4), estimatedHours: 0.5, actualHours: 0.5 },
  { _id: "resume", title: "更新简历", workspaceId: P, status: "in_progress", assigneeId: "lyc", priority: "p1", startDate: "2026-11-24", dueDate: "2026-11-27", estimatedHours: 2, project: job },
  { _id: "apply", title: "投三家公司", workspaceId: P, status: "pending", assigneeId: "lyc", priority: "p1", dueDate: "2026-11-30", project: job },
  { _id: "run", title: "每周跑步 3 次", workspaceId: P, status: "in_progress", assigneeId: "lyc", priority: "p2", parentId: "health" },
  { _id: "checkup", title: "预约年度体检", workspaceId: P, status: "done", assigneeId: "lyc", completedAt: Date.UTC(2026, 10, 22, 4), parentId: "health" },
  { _id: "golf", title: "约一场 17 Mile Drive 的高尔夫", workspaceId: P, status: "backlog" },
];
const DEPS: [from: string, to: string][] = [
  ["listing", "ikon"],
  ["listing", "epic"],
  ["apply", "resume"],
];

/** 一份示例数据：默认是上面的样例；/?preview=layerstasks 换成分层示例（layersSeed.ts） */
type Dataset = {
  workspaces: { _id: string; name: string }[];
  plain: Plain[];
  seed: Seed[];
  deps: [from: string, to: string][];
  levelNames: Record<string, Record<string, string>>;
  /** 「同时服务于」[from, to]：表格的上一层 / 下一层也显示 */
  serves?: [from: string, to: string][];
};
const DEFAULT_DATA: Dataset = { workspaces: WORKSPACES, plain: PLAIN, seed: SEED, deps: DEPS, levelNames: { [P]: { "3": "任务" } } };

/** 分层示例：有状态的节点是表格的行，没状态的（根、复盘）只在树上 */
function layersData(): Dataset {
  const nodes = layersNodes();
  const plain: Plain[] = nodes.filter((n) => !n.status).map((n) => ({ _id: n._id, title: n.title, type: n.type, workspaceId: n.workspaceId, parentId: n.parentId }));
  const seed: Seed[] = nodes
    .filter((n) => n.status)
    .map((n) => ({
      _id: n._id,
      title: n.title,
      type: n.type,
      workspaceId: n.workspaceId,
      status: n.status as Task["status"],
      parentId: n.parentId,
      assigneeId: "lyc",
      // 标了 * 的是重点
      priority: n.title.startsWith("*") ? "p0" : undefined,
    }));
  return { workspaces: [{ _id: LAYERS_WS, name: "分层示例" }], plain, seed, deps: [], levelNames: { [LAYERS_WS]: LAYERS_LEVEL_NAMES }, serves: LAYERS_LINKS.map((l) => [l.fromId, l.toId]) };
}

export function LayersTasksPreview() {
  return <TasksPreview data={layersData()} />;
}

let counter = 0;

/** 没写 parentId 的任务挂在所属项目下，没有项目就挂在空间根下 */
const parentOf = (t: Seed) => t.parentId ?? t.project?._id ?? (t.workspaceId === P ? "p-root" : "e-root");

type TreeNode = { _id: string; title: string; type: string; workspaceId: string; parentId?: string; status?: Task["status"] };

function treeNodes(base: Seed[], plain: Plain[]): TreeNode[] {
  return [...plain, ...base.map((t) => ({ _id: t._id, title: t.title, type: t.type ?? "task", workspaceId: t.workspaceId, parentId: parentOf(t), status: t.status }))];
}

function ancestors(nodes: Map<string, TreeNode>, id: string): string[] {
  const out: string[] = [];
  for (let p = nodes.get(id)?.parentId; p; p = nodes.get(p)?.parentId) out.unshift(p);
  return out;
}

/** areas：全部可选的领域（已经套上了改名、删除）；删掉的领域不在里面，任务上也就不显示 */
function derive(base: Seed[], deps: { id: string; from: string; to: string }[], areas: AreaOption[], serves: readonly [string, string][] = [], plain: Plain[] = []): Task[] {
  const areaTitle = new Map(areas.map((a) => [a._id, a.title]));
  const byId = new Map(base.map((t) => [t._id, t]));
  const nodes = new Map(treeNodes(base, plain).map((n) => [n._id, n]));
  const ref = (id: string, linkId: string) => {
    const t = byId.get(id)!;
    return { linkId, _id: id, title: t.title, status: t.status };
  };
  const treeRef = (n: TreeNode) => ({ _id: n._id, title: n.title, type: n.type, status: n.status });
  return base.map((t, i) => {
    // 另一端删掉了（示例页的删除只藏这一行）的连线不显示，和服务端一样
    const dependsOn = deps.filter((d) => d.from === t._id && byId.has(d.to)).map((d) => ref(d.to, d.id));
    const blocking = deps.filter((d) => d.to === t._id && byId.has(d.from)).map((d) => ref(d.from, d.id));
    const parent = nodes.get(parentOf(t));
    const anc = ancestors(nodes, t._id);
    const projectId = [...anc].reverse().find((a) => nodes.get(a)?.type === "project");
    const areaId = [...anc].reverse().find((a) => nodes.get(a)?.type === "area" && nodes.get(a)?.workspaceId === t.workspaceId && !/(^|-)root$/.test(a));
    // 领域：设过就用设的，没设过按树推算（和 convex/areas.ts 一样）
    const areas = (t.areaIds ?? (areaId ? [areaId] : [])).flatMap((id) => (areaTitle.has(id) ? [{ _id: id, title: areaTitle.get(id)! }] : []));
    const { areaIds: _ignored, ...rest } = t;
    void _ignored;
    return {
      type: "task",
      createdAt: 0,
      ...rest,
      project: projectId ? { _id: projectId, title: nodes.get(projectId)!.title } : null,
      area: areas[0] ?? null,
      areas,
      sortKey: String(i).padStart(4, "0"),
      parentId: parent?._id,
      parent: parent ? treeRef(parent) : null,
      children: [...nodes.values()].filter((n) => n.parentId === t._id).map(treeRef),
      alsoParents: serves.filter(([, to]) => to === t._id).flatMap(([from, to]) => (nodes.has(from) ? [{ ...treeRef(nodes.get(from)!), linkId: `${from}>${to}` }] : [])),
      alsoChildren: serves.filter(([from]) => from === t._id).flatMap(([from, to]) => (nodes.has(to) ? [{ ...treeRef(nodes.get(to)!), linkId: `${from}>${to}` }] : [])),
      depth: anc.length,
      dependsOn,
      blocking,
      openDeps: dependsOn.filter((d) => d.status !== "done" && d.status !== "cancelled").length,
    };
  });
}

export default function TasksPreview({ data = DEFAULT_DATA }: { data?: Dataset }) {
  const [{ plain }] = useState(data);
  const [serves, setServes] = useState<readonly [string, string][]>(data.serves ?? []);
  const [rows, setRows] = useState<Seed[]>(data.seed.map((s, i) => ({ ...s, createdAt: i })));
  // 详情抽屉的评论（内存里），先放一条示例
  const [comments, setComments] = useState<Record<string, Comment[]>>(() => ({
    epic: [{ _id: "c1", authorId: "team", body: "Vail 那边说周三前回复，先别改价格。", createdAt: Date.now() - 3600_000, mine: false }],
  }));
  // 命名视图存在内存里；先放一个示例「我的进行中」
  const [layouts, setLayouts] = useState<Layouts>({ all: { calc: { estimate: "sum", actual: "sum" } } });
  const [views, setViews] = useState<SavedView[]>([
    {
      id: "mine",
      name: "我的进行中",
      kind: "table",
      filter: { op: "and", rules: [{ field: "assignee", op: "is", value: "lyc" }, { field: "status", op: "isNot", value: "done" }] },
      sort: [{ key: "priority", dir: "asc" }, { key: "dueDate", dir: "asc" }],
      group: "status",
    },
  ]);
  const [deps, setDeps] = useState(data.deps.map(([from, to], i) => ({ id: `l${i}`, from, to })));
  const [extraAreas, setExtraAreas] = useState<AreaOption[]>([]);
  // 领域选项的改名 / 颜色 / 删除 / 排序（内存里，和 convex/areas.ts 一样的效果）
  const [areaEdits, setAreaEdits] = useState<Record<string, { title?: string; color?: string | null }>>({});
  // 可以编辑的状态（内存里）
  const [statusOptions, setStatusOptions] = useState<SpaceStatuses[]>([]);
  const [areaOrder, setAreaOrder] = useState<Record<string, string[]>>({});
  const [deletedAreas, setDeletedAreas] = useState<ReadonlySet<string>>(new Set());
  const areaOptions = useMemo(() => {
    const all: AreaOption[] = [...plain.filter((n) => n.type === "area" && !/(^|-)root$/.test(n._id)).map((n) => ({ _id: n._id, title: n.title, workspaceId: n.workspaceId })), ...extraAreas]
      .filter((a) => !deletedAreas.has(a._id))
      .map((a) => {
        const e = areaEdits[a._id];
        return e ? { ...a, ...(e.title !== undefined ? { title: e.title } : {}), ...(e.color !== undefined ? { color: e.color ?? undefined } : {}) } : a;
      });
    const rank = (a: AreaOption) => {
      const i = areaOrder[a.workspaceId]?.indexOf(a._id) ?? -1;
      return i < 0 ? 1e6 + all.indexOf(a) : i;
    };
    return [...all].sort((a, b) => (a.workspaceId === b.workspaceId ? rank(a) - rank(b) : 0));
  }, [extraAreas, plain, areaEdits, areaOrder, deletedAreas]);
  const tasks = useMemo(() => derive(rows, deps, areaOptions, serves, plain), [rows, deps, areaOptions, plain, serves]);
  // 自定义属性（内存里）：EverHarvest 一个「渠道」单选
  const [properties, setProperties] = useState<PropertyDef[]>([
    {
      _id: "prop-channel",
      workspaceId: E,
      name: "渠道",
      type: "select",
      options: [
        { id: "xhs", name: "小红书" },
        { id: "dy", name: "抖音" },
        { id: "wx", name: "微信群" },
      ],
    },
  ]);
  const [deletedProps, setDeletedProps] = useState<PropertyDef[]>([]);
  const [columnNames, setColumnNames] = useState<Record<string, string>>({});
  const [workspaces, setWorkspaces] = useState(data.workspaces);
  const [levelNames, setLevelNames] = useState(data.levelNames);

  const [trash] = useState(() => new Map<string, Seed>());
  const actions: TasksActions = {
    update: async (id, patch: TaskPatch) => {
      setRows((rs) =>
        rs.map((r) => {
          if (r._id !== id) return r;
          const next: Seed = { ...r };
          for (const [k, v] of Object.entries(patch)) (next as Record<string, unknown>)[k] = v ?? undefined;
          // 只改内置状态：新加的状态一起去掉（和服务器一样）
          if (patch.status !== undefined && patch.statusOption === undefined) (next as Record<string, unknown>).statusOption = undefined;
          if (patch.status === "done" && r.status !== "done") next.completedAt = Date.UTC(2026, 10, 25, 4);
          if (patch.status && patch.status !== "done") next.completedAt = undefined;
          return next;
        }),
      );
    },
    create: async (workspaceId, title, patch, parentId) => {
      counter += 1;
      setRows((rs) => [
        { _id: `new-${counter}`, title, workspaceId, ...(parentId ? { parentId } : {}), status: patch.status ?? undefined, assigneeId: patch.assigneeId ?? undefined, priority: patch.priority ?? undefined, createdAt: 100 + counter },
        ...rs,
      ]);
      return `new-${counter}`;
    },
    addDependency: async (from, to) => {
      counter += 1;
      setDeps((ds) => [...ds, { id: `l-new-${counter}`, from, to }]);
    },
    removeDependency: async (linkId) => {
      setDeps((ds) => ds.filter((d) => d.id !== linkId));
      setServes((ss) => ss.filter(([from, to]) => `${from}>${to}` !== linkId));
    },
    addServes: async (from, to) => {
      setServes((ss) => (from === to || ss.some(([f, t]) => f === from && t === to) ? ss : [...ss, [from, to]]));
    },
    move: async (id, parentId) => {
      setRows((rs) => rs.map((r) => (r._id === id ? { ...r, parentId, project: undefined } : r)));
    },
    // 示例页的删除：先藏起来，撤销时放回来（只删这一行，不管子节点）
    remove: async (id) => {
      setRows((rs) => {
        const row = rs.find((r) => r._id === id);
        if (row) trash.set(id, row);
        return rs.filter((r) => r._id !== id);
      });
    },
    restore: async (id) => {
      const row = trash.get(id);
      if (row) setRows((rs) => [row, ...rs]);
    },
    setAreas: async (id, areaIds) => {
      setRows((rs) => rs.map((r) => (r._id === id ? { ...r, areaIds } : r)));
    },
    saveStatuses: async (workspaceId, options) => {
      setStatusOptions((all) => [...all.filter((x) => x.workspaceId !== workspaceId), { workspaceId, options }]);
    },
    updateArea: async (id, patch) => {
      setAreaEdits((m) => ({ ...m, [id]: { ...m[id], ...patch } }));
    },
    reorderAreas: async (workspaceId, ids) => {
      setAreaOrder((m) => ({ ...m, [workspaceId]: ids }));
    },
    removeArea: async (id) => {
      setDeletedAreas((s) => new Set([...s, id]));
      return [];
    },
    restoreArea: async (id) => {
      setDeletedAreas((s) => new Set([...s].filter((x) => x !== id)));
    },
    createArea: async (workspaceId, title) => {
      counter += 1;
      const id = `area-new-${counter}`;
      setExtraAreas((as) => [...as, { _id: id, title, workspaceId }]);
      return id;
    },
    setProp: async (nodeId, propertyId, value) => {
      setRows((rs) =>
        rs.map((r) => {
          if (r._id !== nodeId) return r;
          const props = { ...r.props };
          if (value === null) delete props[propertyId];
          else props[propertyId] = value;
          return { ...r, props };
        }),
      );
    },
    createProperty: async (workspaceId, name, type) => {
      counter += 1;
      const id = `prop-new-${counter}`;
      const options =
        type === "status"
          ? [
              { id: "todo", name: "未开始", group: "todo" as const },
              { id: "doing", name: "进行中", group: "doing" as const },
              { id: "done", name: "完成", group: "done" as const },
            ]
          : [];
      setProperties((ps) => [...ps, { _id: id, workspaceId, name, type, options }]);
      return id;
    },
    updateProperty: async (id, patch) => {
      setProperties((ps) =>
        ps.map((p) => {
          if (p._id !== id) return p;
          const next = { ...p, ...patch, numberFormat: patch.numberFormat === undefined ? p.numberFormat : (patch.numberFormat ?? undefined) };
          if (patch.type === "status" && !next.options.some((o) => o.group))
            next.options = next.options.length ? next.options.map((o) => ({ ...o, group: "todo" as const })) : [
              { id: "todo", name: "未开始", group: "todo" },
              { id: "doing", name: "进行中", group: "doing" },
              { id: "done", name: "完成", group: "done" },
            ];
          return next;
        }),
      );
    },
    duplicateProperty: async (id, name) => {
      counter += 1;
      const copy = `prop-new-${counter}`;
      setProperties((ps) => {
        const i = ps.findIndex((p) => p._id === id);
        return [...ps.slice(0, i + 1), { ...ps[i], _id: copy, name }, ...ps.slice(i + 1)];
      });
      setRows((rs) => rs.map((r) => (r.props && id in r.props ? { ...r, props: { ...r.props, [copy]: r.props[id] } } : r)));
      return copy;
    },
    removeProperty: async (id) => {
      const p = properties.find((x) => x._id === id);
      if (p) setDeletedProps((d) => [...d, p]);
      setProperties((ps) => ps.filter((x) => x._id !== id));
    },
    restoreProperty: async (id) => {
      const p = deletedProps.find((x) => x._id === id);
      if (p) setProperties((ps) => [...ps, p]);
      setDeletedProps((d) => d.filter((x) => x._id !== id));
    },
    parentOptions: async (workspaceId): Promise<NodeOption[]> => {
      const all = treeNodes(rows, plain);
      const map = new Map(all.map((n) => [n._id, n]));
      return all
        .filter((n) => n.workspaceId === workspaceId)
        .map((n) => {
          const anc = ancestors(map, n._id);
          return { _id: n._id, title: n.title, type: n.type, depth: anc.length, ancestorIds: anc };
        });
    },
  };

  return (
    <TasksView
      tasks={tasks}
      people={PEOPLE}
      workspaces={workspaces}
      actions={actions}
      onBack={() => window.location.assign("?preview=today")}
      today={TODAY}
      renderDetail={(task, close, panel) => (
        <TaskDetailView
          task={task}
          panel={panel}
          note={
            <Suspense fallback={null}>
              <PreviewNote key={task._id} taskId={task._id} />
            </Suspense>
          }
          comments={comments[task._id] ?? []}
          history={sampleActivity().filter((a) => a.node._id === task._id)}
          people={PEOPLE}
          wsName={Object.fromEntries(workspaces.map((w) => [w._id, w.name]))}
          onClose={close}
          actions={{
            addComment: async (body) => {
              counter += 1;
              const c = { _id: `c-new-${counter}`, authorId: "lyc", body, createdAt: Date.now(), mine: true };
              setComments((all) => ({ ...all, [task._id]: [...(all[task._id] ?? []), c] }));
            },
            removeComment: async (id) => {
              setComments((all) => ({ ...all, [task._id]: (all[task._id] ?? []).filter((c) => c._id !== id) }));
            },
          }}
        />
      )}
      savedViews={views}
      onSaveViews={setViews}
      layouts={layouts}
      areaOptions={areaOptions}
      statusOptions={statusOptions}
      onSaveLayouts={setLayouts}
      properties={properties}
      columnNames={columnNames}
      onSaveColumnNames={setColumnNames}
      onCreateSpace={async (name) => {
        const id = `ws-new-${Date.now()}`;
        setWorkspaces((all) => [...all, { _id: id, name }]);
        return { id };
      }}
      levelNames={levelNames}
      onSaveLevelNames={(ws, names) => setLevelNames((all) => ({ ...all, [ws]: names }))}
    />
  );
}
