import { Trans, useLingui } from "@lingui/react/macro";
import { isEnterKey } from "@/lib/keys";
import { t as tGlobal } from "@lingui/core/macro";
import {
  ConnectionMode,
  Handle,
  MarkerType,
  Position,
  ReactFlow,
  ReactFlowProvider,
  useNodesState,
  useReactFlow,
  type Connection,
  type Edge,
  type Node,
  type NodeProps,
} from "@xyflow/react";
import "@xyflow/react/dist/base.css";
import { Check, ChevronLeft, LayoutGrid, Maximize, Plus, Search, Trash2 } from "lucide-react";
import { createContext, use, useEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent as ReactKeyboardEvent } from "react";
import { outlineErrorText } from "@/features/outline/OutlineView";
import type { OutlineNode } from "@/features/outline/tree";
import { errorCode } from "@/lib/errorCode";
import { cn } from "@/lib/utils";
import { connectArgs, depLayout, depSize, openPrereqs, pickNodes, toEdges, type GraphLink, type LinkKind } from "./deps";
import type { Elk, Point, Size } from "./mindmap";
import type { Position2 } from "./MindMapView";
import "./graph.css";
import { StyleMenu } from "./StyleMenu";
import { SpacePicker } from "@/features/tasks/SpacePicker";
import { useCurrentSpaces } from "@/lib/currentSpace";
import { assigneeOrder, edgeType, nodeBoxClass, nodeColor, type GraphStyle } from "./style";

export type DepsActions = {
  addLink: (kind: LinkKind, fromId: string, toId: string) => Promise<void>;
  removeLink: (linkId: string) => Promise<void>;
  saveLayouts: (positions: Position2[]) => Promise<void>;
  clearLayouts: (nodeIds: string[]) => Promise<void>;
};

type Props = {
  /** 自己的样式设置（graph.style），三张图共用 */
  style: GraphStyle;
  onStyle: (style: GraphStyle) => void;
  nodes: OutlineNode[] | undefined;
  links: GraphLink[] | undefined;
  layouts: Position2[] | undefined;
  workspaces: { _id: string; name: string }[];
  actions: DepsActions;
  onBack: () => void;
  elk: Elk;
  /** 手动加到图上、还没连线的节点（存在这台设备上） */
  extra: string[];
  onExtra: (ids: string[]) => void;
};

type DepData = { node: OutlineNode; waiting: number };
type DepNodeType = Node<DepData, "dep">;

const ShowSpace = createContext<Record<string, string> | null>(null);
const StyleCtx = createContext<{ style: GraphStyle; spaces: string[]; assignees: string[] } | null>(null);

export function DepsView(props: Props) {
  return (
    <ReactFlowProvider>
      <Inner {...props} />
    </ReactFlowProvider>
  );
}

function linkErrorText(code: string | undefined) {
  if (code === "CYCLE") return tGlobal`不能这样连：会形成循环依赖，几个任务互相等待。`;
  if (code === "INVALID_LINK") return tGlobal`不能连到它自己。`;
  return outlineErrorText(code);
}

function Inner({ style, onStyle, nodes, links, layouts, workspaces, actions, onBack, elk, extra, onExtra }: Props) {
  const { t } = useLingui();
  const flow = useReactFlow();
  const [spaces, setSpaces] = useCurrentSpaces(workspaces);
  const space = spaces.length === 1 ? spaces[0] : null;
  const [showServes, setShowServes] = useState(true);
  const [mode, setMode] = useState<LinkKind>("depends_on");
  const [selectedEdge, setSelectedEdge] = useState<string | null>(null);
  const [toast, setToast] = useState<{ text: string; undo?: () => void } | null>(null);
  const toastTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const say = (text: string, undo?: () => void) => {
    clearTimeout(toastTimer.current);
    setToast({ text, undo });
    toastTimer.current = setTimeout(() => setToast(null), 6000);
  };
  const run = (p: Promise<unknown>) => p.catch((e) => say(linkErrorText(errorCode(e))));

  const byId = useMemo(() => new Map((nodes ?? []).map((n) => [n._id, n])), [nodes]);
  const assignees = useMemo(() => assigneeOrder(nodes ?? []), [nodes]);
  const wsName = useMemo(() => Object.fromEntries(workspaces.map((w) => [w._id, w.name])), [workspaces]);
  const multi = workspaces.length > 1 && !space;
  const allEdges = useMemo(() => toEdges(links ?? [], showServes), [links, showServes]);
  const shown = useMemo(() => pickNodes(byId, allEdges, extra, spaces), [byId, allEdges, extra, spaces]);
  const shownIds = useMemo(() => new Set(shown.map((n) => n._id)), [shown]);
  const edges = useMemo(() => allEdges.filter((e) => shownIds.has(e.source) && shownIds.has(e.target)), [allEdges, shownIds]);
  const waiting = useMemo(() => new Map(shown.map((n) => [n._id, openPrereqs(n._id, links ?? [], byId)])), [shown, links, byId]);

  // 字体加载完重新量宽度
  const [fontsLoaded, setFontsLoaded] = useState(0);
  useEffect(() => {
    const fonts = document.fonts;
    if (!fonts) return;
    const bump = () => setFontsLoaded((n) => n + 1);
    void fonts.ready.then(bump);
    fonts.addEventListener("loadingdone", bump);
    return () => fonts.removeEventListener("loadingdone", bump);
  }, []);
  const sizes = useMemo(
    () => new Map<string, Size>(shown.map((n) => [n._id, depSize(n, multi, wsName[n.workspaceId] ?? "", waiting.get(n._id) ?? 0)])),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [shown, multi, wsName, waiting, fontsLoaded],
  );

  // 自动布局（结构或尺寸变了才重算）
  const layoutKey = useMemo(
    () => shown.map((n) => `${n._id}:${sizes.get(n._id)!.width}:${sizes.get(n._id)!.height}`).join("|") + "#" + edges.map((e) => e.id).join(","),
    [shown, sizes, edges],
  );
  const [auto, setAuto] = useState<Map<string, Point> | null>(null);
  useEffect(() => {
    if (nodes === undefined || links === undefined) return;
    let stale = false;
    void depLayout(elk, shown, edges, sizes).then((pos) => {
      if (!stale) setAuto(pos);
    });
    return () => {
      stale = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [layoutKey, elk, nodes === undefined, links === undefined]);

  const manual = useMemo(() => new Map((layouts ?? []).map((l) => [l.nodeId, { x: l.x, y: l.y }])), [layouts]);
  // 手动拖过的用存下的位置；自动布局还没算出来的新节点先放在最下面
  const positions = useMemo(() => {
    if (!auto) return null;
    const out = new Map<string, Point>();
    let bottom = 0;
    for (const p of auto.values()) bottom = Math.max(bottom, p.y + 60);
    for (const n of shown) {
      const p = manual.get(n._id) ?? auto.get(n._id);
      if (p) out.set(n._id, p);
      else {
        out.set(n._id, { x: 0, y: bottom });
        bottom += 60;
      }
    }
    return out;
  }, [auto, manual, shown]);

  const [rfNodes, setRfNodes, onNodesChange] = useNodesState<DepNodeType>([]);
  useEffect(() => {
    if (!positions) return;
    setRfNodes((prev) => {
      const old = new Map(prev.map((n) => [n.id, n]));
      return shown.map((n) => ({
        ...old.get(n._id),
        id: n._id,
        type: "dep" as const,
        position: positions.get(n._id)!,
        data: { node: n, waiting: waiting.get(n._id) ?? 0 },
        width: sizes.get(n._id)!.width,
        height: sizes.get(n._id)!.height,
      }));
    });
  }, [positions, shown, sizes, waiting, setRfNodes]);

  const rfEdges: Edge[] = useMemo(
    () =>
      edges.map((e) => ({
        id: e.id,
        source: e.source,
        target: e.target,
        className: e.kind === "serves" ? "tasktree-serves" : undefined,
        type: edgeType(style),
        markerEnd: { type: MarkerType.ArrowClosed, width: 14, height: 14 },
        selected: e.id === selectedEdge,
        focusable: true,
        interactionWidth: 16,
      })),
    [edges, selectedEdge, style],
  );

  // 第一次排好时整张图放进窗口（刚打开的一小会儿里布局还会变）
  const fitUntil = useRef<number | null>(null);
  useEffect(() => {
    if (!positions || rfNodes.length === 0) return;
    fitUntil.current ??= Date.now() + 1500;
    if (Date.now() > fitUntil.current) return;
    requestAnimationFrame(() => void flow.fitView({ padding: 48, maxZoom: 1.1, duration: 0 }));
  }, [positions, rfNodes.length, flow]);

  // ── 连线 / 删线 ──
  const onConnect = (c: Connection) => {
    if (!c.source || !c.target || c.source === c.target) return;
    const { fromId, toId } = connectArgs(mode, c.source, c.target);
    const a = byId.get(c.source)?.title || t`（无标题）`;
    const b = byId.get(c.target)?.title || t`（无标题）`;
    void run(
      actions.addLink(mode, fromId, toId).then(() => {
        // 连上了就不再是「手动加的」
        onExtra(extra.filter((id) => id !== c.source && id !== c.target));
        say(mode === "depends_on" ? t`「${b}」现在要等「${a}」完成` : t`「${a}」同时服务于「${b}」`);
      }),
    );
  };
  const removeSelected = () => {
    const link = (links ?? []).find((l) => l._id === selectedEdge);
    if (!link) return;
    setSelectedEdge(null);
    void run(
      actions.removeLink(link._id).then(() => {
        // 删了线之后两端留在图上（不然会突然消失）
        const keep = [link.fromId, link.toId].filter((id) => !extra.includes(id));
        if (keep.length) onExtra([...extra, ...keep]);
        say(t`已删除连线`, () => void run(actions.addLink(link.kind, link.fromId, link.toId)));
      }),
    );
  };
  const onKeyDown = (e: ReactKeyboardEvent) => {
    if ((e.target as HTMLElement).closest("input")) return;
    if ((e.key === "Delete" || e.key === "Backspace") && selectedEdge) {
      e.preventDefault();
      removeSelected();
    } else if (e.key === "Escape") setSelectedEdge(null);
  };

  const resetLayout = () => {
    const ids = shown.filter((n) => manual.has(n._id)).map((n) => n._id);
    if (!ids.length) return;
    const prev = (layouts ?? []).filter((l) => ids.includes(l.nodeId));
    void run(actions.clearLayouts(ids));
    say(t`已自动排版`, () => void run(actions.saveLayouts(prev)));
  };

  const btn = "flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-sm px-2 py-1 text-sm text-ink-3 transition-colors duration-150 hover:bg-fill hover:text-ink disabled:opacity-40 disabled:hover:bg-transparent";
  const tab = (on: boolean) => cn("rounded-sm px-2 py-1 text-sm transition-colors duration-150", on ? "bg-fill text-ink" : "text-ink-3 hover:text-ink");
  const loading = nodes === undefined || links === undefined || !positions;

  return (
    <StyleCtx value={{ style, spaces: workspaces.map((w) => w._id), assignees }}>
    <ShowSpace value={multi ? wsName : null}>
      <main className="flex h-dvh flex-col">
        <header className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 pb-3 pt-4 sm:px-6 sm:pt-6">
          <button
            type="button"
            onClick={onBack}
            aria-label={t`返回`}
            className="grid size-7 place-items-center rounded-sm text-ink-3 transition-colors duration-150 hover:bg-fill hover:text-ink"
          >
            <ChevronLeft size={16} />
          </button>
          <h1 className="font-display text-2xl font-semibold tracking-tight text-ink">
            <Trans>依赖图</Trans>
          </h1>
          <div className="flex items-center gap-1" role="group" aria-label={t`新连线的类型`}>
            <span className="mr-1 text-xs text-ink-3">
              <Trans>拖线表示</Trans>
            </span>
            <button type="button" aria-pressed={mode === "depends_on"} className={tab(mode === "depends_on")} onClick={() => setMode("depends_on")}>
              <Trans>依赖</Trans>
            </button>
            <button type="button" aria-pressed={mode === "serves"} className={tab(mode === "serves")} onClick={() => setMode("serves")}>
              <Trans>同时服务于</Trans>
            </button>
          </div>
          <AddTask nodes={nodes ?? []} shown={shownIds} space={space} wsName={multi ? wsName : null} onAdd={(id) => onExtra([...extra.filter((x) => x !== id), id])} />
          <div className="ml-auto flex flex-wrap items-center gap-1">
            {selectedEdge && (
              <button type="button" className={btn} onClick={removeSelected}>
                <Trash2 size={14} />
                <Trans>删除这条线</Trans>
              </button>
            )}
            <label className="flex cursor-pointer items-center gap-1.5 px-2 py-1 text-sm text-ink-3 hover:text-ink">
              <input type="checkbox" checked={showServes} onChange={(e) => setShowServes(e.target.checked)} className="accent-accent" />
              <Trans>显示「同时服务于」</Trans>
            </label>
            {workspaces.length > 1 && (
              <SpacePicker workspaces={workspaces} value={spaces} onChange={setSpaces} />
            )}
            <StyleMenu style={style} onChange={onStyle} />
            <button type="button" className={btn} onClick={resetLayout} disabled={!shown.some((n) => manual.has(n._id))} title={t`去掉手动拖过的位置，回到自动排版`}>
              <LayoutGrid size={14} />
              <span className="max-sm:sr-only">
                <Trans>自动排版</Trans>
              </span>
            </button>
            <button type="button" className={btn} onClick={() => void flow.fitView({ padding: 48, maxZoom: 1.1, duration: 200 })} title={t`整张图放进窗口`}>
              <Maximize size={14} />
              <span className="max-sm:sr-only">
                <Trans>适应窗口</Trans>
              </span>
            </button>
          </div>
        </header>

        <div tabIndex={0} onKeyDown={onKeyDown} aria-label={t`依赖图`} className="tasktree-graph relative min-h-0 flex-1 outline-none">
          {loading ? (
            <p className="px-6 text-sm text-ink-3">
              <Trans>正在加载…</Trans>
            </p>
          ) : shown.length === 0 ? (
            <div className="mx-auto max-w-md px-6 pt-16 text-sm text-ink-3">
              <p className="text-ink-2">
                <Trans>还没有依赖。</Trans>
              </p>
              <p className="mt-2">
                <Trans>用上面的「加任务」把几个任务放到图上，再从一个任务右边的小圆点拖一条线到另一个任务：左边的先做，右边的要等它完成。</Trans>
              </p>
            </div>
          ) : (
            <ReactFlow<DepNodeType>
              nodes={rfNodes}
              edges={rfEdges}
              nodeTypes={NODE_TYPES}
              onNodesChange={onNodesChange}
              onConnect={onConnect}
              connectionMode={ConnectionMode.Loose}
              connectionRadius={36}
              deleteKeyCode={null}
              selectionKeyCode={null}
              multiSelectionKeyCode={null}
              zoomOnDoubleClick={false}
              minZoom={0.2}
              maxZoom={2}
              proOptions={{ hideAttribution: true }}
              className={mode === "serves" ? "tasktree-connect-serves" : undefined}
              onEdgeClick={(_, e) => setSelectedEdge(e.id)}
              onPaneClick={() => setSelectedEdge(null)}
              onNodeDragStop={(_, node) => void run(actions.saveLayouts([{ nodeId: node.id, x: node.position.x, y: node.position.y }]))}
            />
          )}
          <p className="pointer-events-none absolute bottom-3 left-6 hidden text-xs text-ink-3 sm:block">
            <Trans>从任务右边的小圆点拖到另一个任务 = 连线 · 点线再按 Delete 删除 · 实线：右边的等左边的完成 · 虚线：同时服务于</Trans>
          </p>
          {toast && (
            <div role="status" className="absolute bottom-12 left-1/2 flex -translate-x-1/2 items-center gap-3 rounded-md bg-raised px-3 py-2 text-sm text-ink shadow-pop">
              {toast.text}
              {toast.undo && (
                <button
                  type="button"
                  className="font-medium text-accent hover:underline"
                  onClick={() => {
                    toast.undo?.();
                    setToast(null);
                  }}
                >
                  <Trans>撤销</Trans>
                </button>
              )}
            </div>
          )}
        </div>
      </main>
    </ShowSpace>
    </StyleCtx>
  );
}

const NODE_TYPES = { dep: DepNode };

function DepNode({ data, selected }: NodeProps<DepNodeType>) {
  const { t } = useLingui();
  const spaces = use(ShowSpace);
  const look = use(StyleCtx)!;
  const { node: n, waiting } = data;
  const done = n.status === "done";
  const cancelled = n.status === "cancelled";
  const color = nodeColor(n, look.style, look.spaces, look.assignees);
  return (
    <div
      style={color ? ({ "--node-color": color } as CSSProperties) : undefined}
      className={cn(
        "group relative flex h-full w-full flex-col justify-center px-3 transition-colors duration-150",
        nodeBoxClass(look.style, !!color),
        selected && "ring-2 ring-accent hover:ring-accent",
      )}
    >
      <Handle type="target" position={Position.Left} className="tasktree-port" />
      <Handle type="source" position={Position.Right} className="tasktree-port" />
      <div className="flex min-w-0 items-center gap-1.5">
        {n.status && (
          <span
            aria-label={done ? t`已完成` : undefined}
            className={cn(
              "grid size-3.5 shrink-0 place-items-center rounded-full",
              done ? "bg-success text-canvas" : n.status === "in_progress" ? "ring-[1.5px] ring-accent" : n.status === "blocked" ? "ring-[1.5px] ring-danger" : "ring-1 ring-ink-3",
            )}
          >
            {done && <Check size={9} strokeWidth={3} />}
          </span>
        )}
        <span title={n.title} className={cn("min-w-0 flex-1 truncate text-sm", done ? "text-ink-2" : cancelled ? "text-ink-3" : "text-ink", !n.title && "text-ink-3")}>
          {n.title || t`（无标题）`}
        </span>
        {waiting > 0 && !done && (
          <span className="shrink-0 font-mono text-[11px] tabular-nums text-warning" title={t`还有 ${waiting} 个前置任务没完成`}>
            <Trans>等 {waiting} 项</Trans>
          </span>
        )}
      </div>
      {spaces && <span className="truncate text-[11px] leading-4 text-ink-3">{spaces[n.workspaceId]}</span>}
    </div>
  );
}

/** 「加任务」：搜一个节点放到图上（还没连线的先留在这台设备上） */
function AddTask({
  nodes,
  shown,
  space,
  wsName,
  onAdd,
}: {
  nodes: OutlineNode[];
  shown: ReadonlySet<string>;
  space: string | null;
  wsName: Record<string, string> | null;
  onAdd: (id: string) => void;
}) {
  const { t } = useLingui();
  const [q, setQ] = useState("");
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const matches = useMemo(() => {
    const s = q.trim().toLowerCase();
    if (!s) return [];
    return nodes
      .filter((n) => !shown.has(n._id) && (!space || n.workspaceId === space) && n.title.toLowerCase().includes(s))
      // 有状态的（任务）排前面
      .sort((a, b) => Number(!!b.status) - Number(!!a.status))
      .slice(0, 8);
  }, [q, nodes, shown, space]);
  const pick = (id: string) => {
    onAdd(id);
    setQ("");
    setActive(0);
  };
  return (
    <div className="relative">
      <label className="flex items-center gap-1.5 rounded-sm px-2 py-1 text-sm text-ink-3 ring-1 ring-line focus-within:ring-accent">
        <Search size={14} className="shrink-0" />
        <input
          value={q}
          onChange={(e) => {
            setQ(e.target.value);
            setOpen(true);
            setActive(0);
          }}
          onFocus={() => setOpen(true)}
          onBlur={() => setTimeout(() => setOpen(false), 150)}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown") {
              e.preventDefault();
              setActive((a) => Math.min(a + 1, matches.length - 1));
            } else if (e.key === "ArrowUp") {
              e.preventDefault();
              setActive((a) => Math.max(a - 1, 0));
            } else if (isEnterKey(e) && matches[active]) {
              e.preventDefault();
              pick(matches[active]._id);
            } else if (e.key === "Escape") setQ("");
          }}
          placeholder={t`加任务…`}
          aria-label={t`加任务到图上`}
          className="w-40 bg-transparent text-ink outline-none placeholder:text-ink-3"
        />
      </label>
      {open && matches.length > 0 && (
        <div role="listbox" className="absolute left-0 top-full z-50 mt-1 w-72 rounded-md bg-raised p-1 shadow-pop">
          {matches.map((n, i) => (
            <button
              key={n._id}
              type="button"
              role="option"
              aria-selected={i === active}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => pick(n._id)}
              className={cn("flex w-full items-center gap-2 rounded-sm px-2 py-1.5 text-left text-sm text-ink", i === active ? "bg-fill" : "hover:bg-fill")}
            >
              <Plus size={12} className="shrink-0 text-ink-3" />
              <span className="min-w-0 flex-1 truncate">{n.title || t`（无标题）`}</span>
              {wsName && <span className="shrink-0 text-xs text-ink-3">{wsName[n.workspaceId]}</span>}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
