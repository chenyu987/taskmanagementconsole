import { Trans, useLingui } from "@lingui/react/macro";
import { canonical } from "@/lib/tempIds";
import { isEnterKey } from "@/lib/keys";
import {
  Handle,
  MarkerType,
  Position,
  ReactFlow,
  ReactFlowProvider,
  useNodesState,
  useReactFlow,
  ViewportPortal,
  type Edge,
  type Node,
  type NodeProps,
} from "@xyflow/react";
import "@xyflow/react/dist/base.css";
import { Check, ChevronLeft, ChevronRight, Crosshair, LayoutGrid, Maximize } from "lucide-react";
import { generateKeyBetween } from "fractional-indexing";
import { createContext, use, useEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from "react";
import { outlineErrorText } from "@/features/outline/OutlineView";
import { ancestorsOf, buildTree, DISPLAY_TYPES, VIRTUAL_ROOT, type OutlineNode } from "@/features/outline/tree";
import { errorCode } from "@/lib/errorCode";
import { cn } from "@/lib/utils";
import type { GraphLink } from "./deps";
import { autoLayout, canDropOn, centerOnServes, itemSize, mapItems, mergeManual, subtreeIds, textWidth, type Elk, type MapItem, type MapMode, type Point, type Size } from "./mindmap";
import { StyleMenu } from "./StyleMenu";
import { assigneeOrder, edgeType, nodeBoxClass, nodeColor, spaceOrder, type GraphStyle } from "./style";
import "./graph.css";

export type Position2 = { nodeId: string; x: number; y: number };

/** 图上能做的写操作（真数据走 Convex，示例页在内存里） */
export type MapActions = {
  create: (parentId: string, afterId: string | null | undefined, title: string) => Promise<string>;
  update: (id: string, patch: { title?: string; collapsed?: boolean }) => Promise<void>;
  /** afterId：省略 = 排最后，null = 排最前（撤销时放回原位） */
  move: (id: string, parentId: string, afterId?: string | null) => Promise<void>;
  remove: (id: string) => Promise<void>;
  restore: (id: string) => Promise<void>;
  saveLayouts: (positions: Position2[]) => Promise<void>;
  clearLayouts: (nodeIds: string[]) => Promise<void>;
};

type Props = {
  /** 思维导图（根在中间、左右展开）或树状图（根在上面、往下展开） */
  mode?: MapMode;
  /** 自己的样式设置（graph.style），三张图共用 */
  style: GraphStyle;
  onStyle: (style: GraphStyle) => void;
  rootIds: string[];
  nodes: OutlineNode[] | undefined;
  /** 手动拖过的坐标（graph.layouts） */
  layouts: Position2[] | undefined;
  /** 连线（graph.links）：「同时服务于」画成虚线；依赖在依赖图里看，这里不画 */
  links?: GraphLink[];
  focusId: string | null;
  /** 选了某个空间时，这个空间的根：位置导航从它开始（不显示「全部」和它上面的层） */
  homeId?: string | null;
  onFocus: (id: string | null) => void;
  actions: MapActions;
  onBack: () => void;
  elk: Elk;
  /** 每一层的名字（savedViews.levelNames：空间 id → 层级号 → 名字）：树状图在每一层左边标出来，用这一行节点所在空间的名字 */
  levelNames?: Record<string, Record<string, string>>;
  /** 工具栏最前面多放的东西（真页面放空间筛选） */
  toolbar?: ReactNode;
};

type MindData = { item: MapItem };
type MindNodeType = Node<MindData, "mind">;

/** 节点组件读的状态（放 context 里，节点的 data 不用每次都变） */
type Ctx = {
  style: GraphStyle;
  spaces: string[];
  assignees: string[];
  editingId: string | null;
  dropId: string | null;
  commit: (id: string, title: string | null) => void;
  startEdit: (id: string) => void;
  toggle: (item: MapItem) => void;
  /** 树状图：长标题换行 */
  wrap: boolean;
};
const MapCtx = createContext<Ctx | null>(null);

export function MindMapView(props: Props) {
  return (
    <ReactFlowProvider>
      <Inner {...props} />
    </ReactFlowProvider>
  );
}

const isDisplay = (n: OutlineNode) => DISPLAY_TYPES.has(n.type);
/** 草稿节点的 id（还没新建） */
const DRAFT = "__draft__";

function Inner({ mode = "mindmap", style, onStyle, rootIds, nodes, layouts, links, focusId, onFocus, actions, onBack, elk, levelNames, toolbar, homeId }: Props) {
  const { t } = useLingui();
  const flow = useReactFlow();
  // 草稿：按 Tab / Enter 后先在图上出现一个输入框，确认了才真的新建（不用等服务器，打字不会丢）
  const [draft, setDraft] = useState<{ parentId: string; afterId?: string } | null>(null);
  const tree = useMemo(() => {
    const list = nodes ?? [];
    const parent = draft && list.find((n) => n._id === draft.parentId);
    if (!draft || !parent) return buildTree(list, rootIds);
    const sibs = list.filter((n) => n.parentId === draft.parentId).sort((a, b) => (a.sortKey < b.sortKey ? -1 : a.sortKey > b.sortKey ? 1 : 0));
    const i = draft.afterId ? sibs.findIndex((n) => n._id === draft.afterId) : sibs.length - 1;
    const sortKey = generateKeyBetween(sibs[i]?.sortKey ?? null, sibs[i + 1]?.sortKey ?? null);
    const fake: OutlineNode = { _id: DRAFT, parentId: draft.parentId, title: "", type: "bullet", sortKey, workspaceId: parent.workspaceId };
    return buildTree([...list, fake], rootIds);
  }, [nodes, rootIds, draft]);
  const rootId = focusId && tree.byId.has(focusId) ? focusId : rootIds.length === 1 ? rootIds[0] : VIRTUAL_ROOT;
  // 树状图「往上长」：手动坐标按「往下长」存（同一份 view = "tree"），显示时上下镜像，切换方向不乱
  const up = mode === "tree" && style.treeDir === "up";
  const items = useMemo(() => mapItems(tree, rootId, mode, style.treeDir), [tree, rootId, mode, style.treeDir]);
  const spaces = useMemo(() => spaceOrder(nodes ?? []), [nodes]);
  const assignees = useMemo(() => assigneeOrder(nodes ?? []), [nodes]);
  // 字体（标题字体按需分片下载）加载完后重新量宽度，否则标题会被截断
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
    () => new Map<string, Size>(sameRowHeight(items, itemSize, mode === "tree")),
    // fontsLoaded：字体变了要重新量
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [items, fontsLoaded, mode],
  );
  const crumbs = useMemo(() => (rootId === VIRTUAL_ROOT ? [] : ancestorsOf(tree, rootId)), [tree, rootId]);
  const home = homeId && tree.byId.has(homeId) ? homeId : null;
  const navCrumbs = home ? crumbs.slice(crumbs.findIndex((c) => c._id === home) + 1) : crumbs;

  const servesPairs = useMemo(
    () => (mode === "tree" ? (links ?? []).filter((l) => l.kind === "serves").map((l) => [l.fromId, l.toId] as const) : []),
    [mode, links],
  );
  // 自动布局：结构、尺寸或「同时服务于」变了才重算（思维导图用 ELK，在 worker 里，异步）
  const layoutKey = useMemo(
    () =>
      items.map((it) => `${it.id}:${it.parentId}:${it.side}:${sizes.get(it.id)!.width}:${sizes.get(it.id)!.height}`).join("|") +
      "#" +
      servesPairs.map((p) => p.join(">")).join("|"),
    [items, sizes, servesPairs],
  );
  const [auto, setAuto] = useState<{ key: string; pos: Map<string, Point> } | null>(null);
  useEffect(() => {
    if (nodes === undefined) return;
    let stale = false;
    void autoLayout(elk, items, sizes, servesPairs).then((pos) => {
      if (!stale) setAuto({ key: layoutKey, pos });
    });
    return () => {
      stale = true;
    };
    // layoutKey 已经概括了 items / sizes
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [layoutKey, elk, nodes === undefined]);

  const manual = useMemo(
    () => new Map((layouts ?? []).map((l) => [l.nodeId, { x: l.x, y: up ? -l.y - (sizes.get(l.nodeId)?.height ?? 0) : l.y }])),
    [layouts, up, sizes],
  );
  // 树状图：被好几项指向的节点放到它们正中间（centerOnServes）
  const autoPos = useMemo(
    () => (auto ? (servesPairs.length ? centerOnServes(items, auto.pos, sizes, servesPairs) : auto.pos) : null),
    [auto, items, sizes, servesPairs],
  );
  const positions = useMemo(() => (autoPos ? mergeManual(items, autoPos, manual, sizes) : null), [items, autoPos, manual, sizes]);

  // 树状图每一层左边的名字（像手绘分层图左边的箭头）：层级号是在整棵树里的层数（空间根 = 0），
  // 只看某一枝时也一样；标在这一层最左边节点的左边，竖直方向对齐这一层
  const levelLabels = useMemo(() => {
    if (mode !== "tree" || !positions || !levelNames || Object.keys(levelNames).length === 0) return [];
    const base = rootId === VIRTUAL_ROOT ? -1 : crumbs.length;
    let minX = Infinity;
    const rows = new Map<number, { top: number; bottom: number; name?: string }>();
    for (const it of items) {
      const p = positions.get(it.id);
      const s = sizes.get(it.id);
      if (!p || !s || it.id === VIRTUAL_ROOT) continue;
      minX = Math.min(minX, p.x);
      const level = it.depth + base;
      const r = rows.get(level);
      // 这一行里第一个有名字的空间说了算（一行通常只有一个空间）
      const name = r?.name ?? (it.node ? levelNames[it.node.workspaceId]?.[String(level)] : undefined);
      rows.set(level, r ? { top: Math.min(r.top, p.y), bottom: Math.max(r.bottom, p.y + s.height), name } : { top: p.y, bottom: p.y + s.height, name });
    }
    return [...rows].flatMap(([level, r]) => (r.name ? [{ level, name: r.name, x: minX - 32, y: (r.top + r.bottom) / 2 }] : []));
  }, [mode, positions, levelNames, rootId, crumbs, items, sizes]);

  // ── 状态 ──
  const [selectedRaw, setSelected] = useState<string | null>(null);
  // 刚新建的节点先用临时 id，服务器建好后换成真 id：选中状态跟着换（src/lib/tempIds.ts）
  const selected = selectedRaw ? canonical(selectedRaw) : null;
  const [editingId, setEditingId] = useState<string | null>(null);
  const [dropId, setDropId] = useState<string | null>(null);
  const [toast, setToast] = useState<{ text: string; undo?: () => void } | null>(null);
  const toastTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const say = (text: string, undo?: () => void) => {
    clearTimeout(toastTimer.current);
    setToast({ text, undo });
    toastTimer.current = setTimeout(() => setToast(null), 6000);
  };
  const run = (p: Promise<unknown>) => p.catch((e) => say(outlineErrorText(errorCode(e))));

  // ── React Flow 的节点（自己的状态，拖动时 React Flow 直接改位置） ──
  const [rfNodes, setRfNodes, onNodesChange] = useNodesState<MindNodeType>([]);
  useEffect(() => {
    if (!positions) return;
    setRfNodes((prev) => {
      const old = new Map(prev.map((n) => [n.id, n]));
      return items
        .filter((it) => positions.has(it.id))
        .map((it) => {
          const size = sizes.get(it.id)!;
          return {
            ...old.get(it.id),
            id: it.id,
            type: "mind" as const,
            position: positions.get(it.id)!,
            data: { item: it },
            width: size.width,
            height: size.height,
            draggable: it.depth > 0 && it.id !== DRAFT,
            selected: it.id === selected,
          };
        });
    });
  }, [positions, items, sizes, selected, setRfNodes]);

  const edges: Edge[] = useMemo(
    () =>
      items
        .filter((it) => it.parentId)
        .map((it): Edge => ({
          id: `e:${it.id}`,
          source: it.parentId!,
          target: it.id,
          sourceHandle: it.side === "down" ? "b-s" : it.side === "up" ? "t-s" : it.side === "left" ? "l-s" : "r-s",
          targetHandle: it.side === "down" ? "t-t" : it.side === "up" ? "b-t" : it.side === "left" ? "r-t" : "l-t",
          type: edgeType(style),
          selectable: false,
          focusable: false,
        }))
        .concat(servesEdges(links, items, positions, sizes, style, mode === "tree")),
    [items, links, positions, sizes, style, mode],
  );

  // 第一次排好、换了放大的节点、换了树的方向时，整张图放进窗口
  // （刚打开的一小会儿里布局还会变：字体下载完重新量宽度、ELK 重算，大图要好几秒。所以每变一次就再放一次，
  //  并把期限往后延 1.5 秒；用户自己拖动 / 缩放画布之后就不再自动放）
  const fitWindow = useRef<{ root: string; up: boolean; until: number } | null>(null);
  // 整张图放进窗口。树状图左边有层级名字时也要放进来（React Flow 的 fitView 只算节点），所以自己算范围
  const fitAll = (duration: number) => {
    if (levelLabels.length === 0 || !positions) return void flow.fitView({ padding: 48, maxZoom: 1.1, duration });
    const pane = wrapRef.current?.querySelector(".react-flow")?.getBoundingClientRect();
    if (!pane) return;
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const it of items) {
      const p = positions.get(it.id);
      const sz = sizes.get(it.id);
      if (!p || !sz) continue;
      x0 = Math.min(x0, p.x);
      y0 = Math.min(y0, p.y);
      x1 = Math.max(x1, p.x + sz.width);
      y1 = Math.max(y1, p.y + sz.height);
    }
    // 标签：文字 + 左右内边距 + 箭头图标
    for (const l of levelLabels) x0 = Math.min(x0, l.x - textWidth(l.name, 14, 500) - 40);
    const pad = 48;
    const zoom = Math.max(0.2, Math.min(1.1, (pane.width - pad * 2) / (x1 - x0), (pane.height - pad * 2) / (y1 - y0)));
    void flow.setViewport({ x: pane.width / 2 - ((x0 + x1) / 2) * zoom, y: pane.height / 2 - ((y0 + y1) / 2) * zoom, zoom }, { duration });
  };
  useEffect(() => {
    if (!positions || rfNodes.length === 0) return;
    if (fitWindow.current?.root !== rootId || fitWindow.current.up !== up) fitWindow.current = { root: rootId, up, until: Date.now() + 1500 };
    if (Date.now() > fitWindow.current.until) return;
    fitWindow.current.until = Date.now() + 1500;
    requestAnimationFrame(() => fitAll(0));
    // fitAll 每次渲染都是新的，依赖它会每次都放
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [positions, rfNodes.length, rootId, up, flow, levelLabels]);

  // ── 拖动：整枝一起动；放到另一个节点上 = 移到它下面，放空白处 = 记住位置 ──
  const drag = useRef<{ ids: Set<string>; start: Map<string, Point> } | null>(null);
  // 放下的目标：被拖节点的中心落在哪个节点上（不算自己这一枝）
  const hitAt = (node: MindNodeType, skip: ReadonlySet<string>): string | null => {
    const cx = node.position.x + (node.width ?? 0) / 2;
    const cy = node.position.y + (node.height ?? 0) / 2;
    const hit = flow
      .getNodes()
      .find(
        (n) =>
          !skip.has(n.id) &&
          cx >= n.position.x &&
          cx <= n.position.x + (n.width ?? 0) &&
          cy >= n.position.y - 4 &&
          cy <= n.position.y + (n.height ?? 0) + 4,
      );
    return hit?.id ?? null;
  };
  const targetAt = (node: MindNodeType, skip: ReadonlySet<string>): string | null => {
    const hit = hitAt(node, skip);
    return hit && canDropOn(tree, node.id, hit) ? hit : null;
  };

  const ctx: Ctx = {
    wrap: mode === "tree",
    style,
    spaces,
    assignees,
    editingId,
    dropId,
    startEdit: (id) => {
      if (id === VIRTUAL_ROOT) return;
      setSelected(id);
      setEditingId(id);
    },
    commit: (id, title) => {
      setEditingId(null);
      if (id === DRAFT) {
        const d = draft;
        setDraft(null);
        setSelected(d?.afterId ?? d?.parentId ?? null);
        wrapRef.current?.focus();
        if (d && title?.trim()) {
          void run(
            actions.create(d.parentId, d.afterId, title.trim()).then((newId) => {
              setSelected(newId);
            }),
          );
        }
        return;
      }
      const n = tree.byId.get(id);
      if (title !== null && n && title !== n.title) void run(actions.update(id, { title }));
      wrapRef.current?.focus();
    },
    toggle: (item) => {
      if (!item.node || item.childCount === 0) return;
      void run(actions.update(item.id, { collapsed: !item.collapsed }));
    },
  };

  // ── 键盘（像 XMind / 大纲）──
  const wrapRef = useRef<HTMLDivElement>(null);
  const byId = useMemo(() => new Map(items.map((it) => [it.id, it])), [items]);
  const addChild = (parent: MapItem) => {
    if (!parent.node) return;
    if (parent.collapsed) void run(actions.update(parent.id, { collapsed: false }));
    setDraft({ parentId: parent.id });
    setSelected(DRAFT);
    setEditingId(DRAFT);
  };
  const addSibling = (it: MapItem) => {
    if (!it.parentId || it.parentId === VIRTUAL_ROOT) return;
    setDraft({ parentId: it.parentId, afterId: it.id });
    setSelected(DRAFT);
    setEditingId(DRAFT);
  };
  const removeItem = async (it: MapItem) => {
    if (!it.node || it.depth === 0) return;
    const title = it.node.title || t`（无标题）`;
    await actions.remove(it.id);
    setSelected(it.parentId);
    say(t`已删除「${title}」`, () => void run(actions.restore(it.id)));
  };
  const neighbor = (it: MapItem, dir: "left" | "right" | "up" | "down"): string | null => {
    if (mode === "tree") {
      // 树状图：朝根 = 父节点，背离根 = 第一个子节点，左右 = 兄弟（往上长时上下反过来）
      const toParent = up ? "down" : "up";
      if (dir === toParent) return it.parentId;
      if (dir !== "left" && dir !== "right") return it.collapsed ? null : (items.find((c) => c.parentId === it.id)?.id ?? null);
      const sibs = items.filter((c) => c.parentId === it.parentId);
      const i = sibs.findIndex((c) => c.id === it.id);
      return sibs[dir === "left" ? i - 1 : i + 1]?.id ?? null;
    }
    const kids = (side: string | null) => items.filter((c) => c.parentId === it.id && (side === null || c.side === side));
    if (dir === "left" || dir === "right") {
      if (it.depth === 0) return kids(dir)[0]?.id ?? null;
      const outward = it.side === dir;
      return outward ? (it.collapsed ? null : (kids(null)[0]?.id ?? null)) : it.parentId;
    }
    const sibs = items.filter((c) => c.parentId === it.parentId && c.side === it.side);
    const i = sibs.findIndex((c) => c.id === it.id);
    return sibs[dir === "up" ? i - 1 : i + 1]?.id ?? null;
  };
  const onKeyDown = (e: ReactKeyboardEvent) => {
    if (editingId) return;
    const it = selected ? byId.get(selected) : undefined;
    if (!it) {
      if (e.key.startsWith("Arrow")) {
        setSelected(rootId);
        e.preventDefault();
      }
      return;
    }
    const go = (id: string | null) => {
      if (!id) return;
      setSelected(id);
      // 选中的节点跑出窗口了才挪视图
      const n = flow.getNode(id);
      const box = wrapRef.current?.getBoundingClientRect();
      if (!n || !box) return;
      const w = n.width ?? 0;
      const h = n.height ?? 0;
      const a = flow.flowToScreenPosition(n.position);
      const b = flow.flowToScreenPosition({ x: n.position.x + w, y: n.position.y + h });
      if (a.x < box.left + 24 || b.x > box.right - 24 || a.y < box.top + 24 || b.y > box.bottom - 24) {
        void flow.setCenter(n.position.x + w / 2, n.position.y + h / 2, { zoom: flow.getZoom(), duration: 150 });
      }
    };
    if (e.key === "Tab") {
      e.preventDefault();
      addChild(it);
    } else if (isEnterKey(e)) {
      e.preventDefault();
      if (it.depth === 0) ctx.startEdit(it.id);
      else addSibling(it);
    } else if (e.key === "F2" || e.key === " ") {
      e.preventDefault();
      ctx.startEdit(it.id);
    } else if (e.key === "Delete" || e.key === "Backspace") {
      e.preventDefault();
      void run(removeItem(it));
    } else if (e.key === "Escape") {
      setSelected(null);
    } else if (e.key === "ArrowLeft" || e.key === "ArrowRight" || e.key === "ArrowUp" || e.key === "ArrowDown") {
      e.preventDefault();
      go(neighbor(it, e.key.slice(5).toLowerCase() as "left" | "right" | "up" | "down"));
    } else if ((e.key === "." && (e.metaKey || e.ctrlKey)) || e.key === "/") {
      e.preventDefault();
      ctx.toggle(it);
    }
  };

  const resetLayout = () => {
    const ids = items.filter((it) => manual.has(it.id)).map((it) => it.id);
    if (ids.length === 0) return;
    const prev = (layouts ?? []).filter((l) => ids.includes(l.nodeId));
    void run(actions.clearLayouts(ids));
    say(t`已自动排版`, () => void run(actions.saveLayouts(prev)));
  };

  const btn = "flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-sm px-2 py-1 text-sm text-ink-3 transition-colors duration-150 hover:bg-fill hover:text-ink disabled:opacity-40 disabled:hover:bg-transparent";
  const rootTitle = rootId === VIRTUAL_ROOT ? "TaskTree" : tree.byId.get(rootId)?.title;

  return (
    <MapCtx value={ctx}>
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
            {mode === "tree" ? <Trans>树状图</Trans> : <Trans>思维导图</Trans>}
          </h1>
          {focusId && rootId !== home && (
            <nav aria-label={t`位置`} className="flex min-w-0 items-center gap-1 text-sm text-ink-3">
              <button type="button" className="rounded-sm px-1 hover:bg-fill hover:text-ink" onClick={() => onFocus(null)}>
                {home ? tree.byId.get(home)?.title || t`（无标题）` : <Trans>全部</Trans>}
              </button>
              {navCrumbs.map((c) => (
                <span key={c._id} className="flex min-w-0 items-center gap-1">
                  <span aria-hidden>/</span>
                  <button type="button" className="truncate rounded-sm px-1 hover:bg-fill hover:text-ink" onClick={() => onFocus(c._id)}>
                    {c.title || t`（无标题）`}
                  </button>
                </span>
              ))}
              <span aria-hidden>/</span>
              <span className="truncate text-ink-2">{rootTitle}</span>
            </nav>
          )}
          <div className="ml-auto flex flex-wrap items-center gap-1">
            {toolbar}
            <button
              type="button"
              className={btn}
              disabled={!selected || selected === rootId || !byId.get(selected)?.childCount}
              onClick={() => selected && onFocus(selected)}
              title={t`只看这一枝`}
            >
              <Crosshair size={14} />
              <span className="max-sm:sr-only">
                <Trans>只看这一枝</Trans>
              </span>
            </button>
            <StyleMenu style={style} onChange={onStyle} treeDir={mode === "tree"} />
            <button type="button" className={btn} onClick={resetLayout} disabled={!items.some((it) => manual.has(it.id))} title={t`去掉手动拖过的位置，回到自动排版`}>
              <LayoutGrid size={14} />
              <span className="max-sm:sr-only">
                <Trans>自动排版</Trans>
              </span>
            </button>
            <button type="button" className={btn} onClick={() => fitAll(200)} title={t`整张图放进窗口`}>
              <Maximize size={14} />
              <span className="max-sm:sr-only">
                <Trans>适应窗口</Trans>
              </span>
            </button>
          </div>
        </header>

        <div
          ref={wrapRef}
          tabIndex={0}
          onKeyDown={onKeyDown}
          aria-label={mode === "tree" ? t`树状图` : t`思维导图`}
          className="tasktree-graph relative min-h-0 flex-1 outline-none"
        >
          {nodes === undefined || !positions ? (
            <p className="px-6 text-sm text-ink-3">
              <Trans>正在加载…</Trans>
            </p>
          ) : (
            <ReactFlow<MindNodeType>
              nodes={rfNodes}
              edges={edges}
              nodeTypes={NODE_TYPES}
              onNodesChange={onNodesChange}
              nodesConnectable={false}
              deleteKeyCode={null}
              selectionKeyCode={null}
              multiSelectionKeyCode={null}
              zoomOnDoubleClick={false}
              minZoom={0.2}
              maxZoom={2}
              proOptions={{ hideAttribution: true }}
              onMoveStart={(e) => {
                // 用户自己动了画布（程序调用 fitView 时 e 为 null）：不再自动放进窗口
                if (e && fitWindow.current) fitWindow.current.until = 0;
              }}
              onPaneClick={() => setSelected(null)}
              onNodeClick={(_, n) => {
                setSelected(n.id);
                wrapRef.current?.focus();
              }}
              onNodeDoubleClick={(_, n) => ctx.startEdit(n.id)}
              onNodeDragStart={(_, node) => {
                const ids = subtreeIds(items, node.id);
                const start = new Map(flow.getNodes().filter((n) => ids.has(n.id)).map((n) => [n.id, { ...n.position }]));
                drag.current = { ids, start };
                setSelected(node.id);
              }}
              onNodeDrag={(_, node) => {
                const d = drag.current;
                if (!d) return;
                const s = d.start.get(node.id)!;
                const dx = node.position.x - s.x;
                const dy = node.position.y - s.y;
                setRfNodes((all) =>
                  all.map((n) => (n.id !== node.id && d.ids.has(n.id) ? { ...n, position: { x: d.start.get(n.id)!.x + dx, y: d.start.get(n.id)!.y + dy } } : n)),
                );
                setDropId(targetAt(node, d.ids));
              }}
              onNodeDragStop={(_, node) => {
                const d = drag.current;
                drag.current = null;
                setDropId(null);
                if (!d) return;
                const s = d.start.get(node.id)!;
                const dx = node.position.x - s.x;
                const dy = node.position.y - s.y;
                if (Math.abs(dx) < 2 && Math.abs(dy) < 2) return;
                const snapBack = () => setRfNodes((all) => all.map((n) => (d.ids.has(n.id) ? { ...n, position: d.start.get(n.id)! } : n)));
                const hit = hitAt(node, d.ids);
                const target = targetAt(node, d.ids);
                if (hit && !target) {
                  // 放到了不能放的节点上（另一个空间、原来的父节点、虚拟根）：弹回去；跨空间时说为什么
                  snapBack();
                  const a = tree.byId.get(node.id);
                  const b = tree.byId.get(hit);
                  if (a && b && a.workspaceId !== b.workspaceId) say(outlineErrorText("CROSS_WORKSPACE"));
                  return;
                }
                if (target) {
                  const title = tree.byId.get(target)?.title || t`（无标题）`;
                  const self = tree.byId.get(node.id)!;
                  const from = self.parentId!;
                  const sibs = tree.children.get(from) ?? [];
                  const before = sibs[sibs.findIndex((n) => n._id === node.id) - 1]?._id ?? null;
                  // 换父节点：这一枝回到自动排版（清掉手动坐标），排在新父节点的最后
                  const ids = [...d.ids].filter((id) => manual.has(id));
                  void run(
                    actions.move(node.id, target).then(async () => {
                      if (ids.length) await actions.clearLayouts(ids);
                      say(t`已移到「${title}」下面`, () => void run(actions.move(node.id, from, before)));
                    }),
                  );
                  // 拖回原位，等数据回来再排
                  snapBack();
                  return;
                }
                void run(
                  actions.saveLayouts(
                    [...d.ids].map((id) => {
                      const y = d.start.get(id)!.y + dy;
                      return { nodeId: id, x: d.start.get(id)!.x + dx, y: up ? -y - (sizes.get(id)?.height ?? 0) : y };
                    }),
                  ),
                );
              }}
            >
              {levelLabels.length > 0 && (
                <ViewportPortal>
                  {levelLabels.map((l) => (
                    <div
                      key={l.level}
                      title={t`第 ${l.level} 层`}
                      style={{ transform: `translate(${l.x}px, ${l.y}px) translate(-100%, -50%)` }}
                      className="pointer-events-none absolute left-0 top-0 flex items-center gap-1.5 whitespace-nowrap rounded-sm bg-fill py-1 pl-2.5 pr-2 text-sm font-medium text-ink-2"
                    >
                      {l.name}
                      <ChevronRight size={14} className="text-ink-3" />
                    </div>
                  ))}
                </ViewportPortal>
              )}
            </ReactFlow>
          )}
          <p className="pointer-events-none absolute bottom-3 left-6 hidden text-xs text-ink-3 sm:block">
            <Trans>Tab 加子节点 · Enter 加同级 · 双击改名 · 拖到另一个节点上 = 移过去 · Delete 删除</Trans>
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
    </MapCtx>
  );
}

const NODE_TYPES = { mind: MindNode };

/** 一个节点：标题 + 状态 + 进度；被折叠的显示子节点数，点了展开 */
function MindNode({ id, data, selected }: NodeProps<MindNodeType>) {
  const { t } = useLingui();
  const ctx = use(MapCtx)!;
  const { item } = data;
  const n = item.node;
  const root = item.depth === 0;
  const display = !root && n ? isDisplay(n) : false;
  const done = n?.status === "done";
  const cancelled = n?.status === "cancelled";
  const editing = ctx.editingId === id;
  const r = n?.rollup;
  // 折叠按钮放在朝外的一边
  const outward = item.side === "down" || item.side === "up" ? item.side : item.side === "left" ? "left" : "right";
  const color = n && !root ? nodeColor(n, ctx.style, ctx.spaces, ctx.assignees) : null;
  const shape = ctx.style.shape;
  return (
    <div
      style={color ? ({ "--node-color": color } as CSSProperties) : undefined}
      className={cn(
        "group relative flex h-full w-full items-center gap-1.5 px-3 transition-colors duration-150",
        root ? cn("bg-ink text-canvas", shape === "pill" ? "rounded-full" : "rounded-md") : nodeBoxClass(ctx.style, !!color),
        selected && !root && "ring-2 ring-accent hover:ring-accent",
        selected && root && "ring-2 ring-accent ring-offset-2 ring-offset-canvas",
        ctx.dropId === id && "bg-fill ring-2 ring-accent",
      )}
    >
      <Handle type="source" id="r-s" position={Position.Right} isConnectable={false} />
      <Handle type="source" id="l-s" position={Position.Left} isConnectable={false} />
      <Handle type="target" id="r-t" position={Position.Right} isConnectable={false} />
      <Handle type="target" id="l-t" position={Position.Left} isConnectable={false} />
      <Handle type="source" id="b-s" position={Position.Bottom} isConnectable={false} />
      <Handle type="target" id="t-t" position={Position.Top} isConnectable={false} />
      <Handle type="source" id="t-s" position={Position.Top} isConnectable={false} />
      <Handle type="target" id="b-t" position={Position.Bottom} isConnectable={false} />
      {n?.status && !root && (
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
      {editing ? (
        <TitleInput initial={n?.title ?? ""} onDone={(v) => ctx.commit(id, v)} display={display || root} />
      ) : (
        <span
          title={n?.title}
          className={cn(
            "min-w-0 flex-1",
            // 树状图：长标题换行成块状（宽度由 itemSize 按同样的规则算好）
            ctx.wrap && !root ? "line-clamp-4 leading-5 break-words" : "truncate",
            root ? "font-display text-lg font-semibold" : display ? "font-display text-[15px] font-semibold text-ink" : "text-sm text-ink",
            (done || cancelled) && !root && (cancelled ? "text-ink-3" : "text-ink-2"),
            !n?.title && !root && "text-ink-3",
          )}
        >
          {root ? n?.title || "TaskTree" : n?.title || t`（无标题）`}
        </span>
      )}
      {r && !editing && (
        <span className={cn("shrink-0 font-mono text-[11px] tabular-nums", root ? "text-canvas/70" : "text-ink-3")}>
          {r.done}/{r.total}
        </span>
      )}
      {/* 进度条：贴在底边 */}
      {r && r.total > 0 && (
        <span aria-hidden className="pointer-events-none absolute inset-x-3 bottom-1 h-0.5 overflow-hidden rounded-full bg-line">
          <span className={cn("block h-full rounded-full", r.done === r.total ? "bg-success" : "bg-accent")} style={{ width: `${(r.done / r.total) * 100}%` }} />
        </span>
      )}
      {!root && item.childCount > 0 && (
        <button
          type="button"
          aria-label={item.collapsed ? t`展开（${item.childCount} 项）` : t`折叠`}
          title={item.collapsed ? t`展开（${item.childCount} 项）` : t`折叠`}
          onClick={(e) => {
            e.stopPropagation();
            ctx.toggle(item);
          }}
          className={cn(
            "nodrag absolute top-1/2 z-10 grid h-4 min-w-4 -translate-y-1/2 place-items-center rounded-full bg-canvas px-1 font-mono text-[10px] tabular-nums leading-none text-ink-3 ring-1 ring-line transition-opacity duration-150 hover:text-ink hover:ring-ink-3",
            outward === "down"
              ? "-bottom-2 left-1/2 top-auto -translate-x-1/2 translate-y-full"
              : outward === "up"
                ? "-top-2 left-1/2 -translate-x-1/2 -translate-y-full"
              : outward === "right"
                ? "-right-2 translate-x-full"
                : "-left-2 -translate-x-full",
            item.collapsed ? "opacity-100" : "opacity-0 group-hover:opacity-100 focus-visible:opacity-100",
          )}
        >
          {item.collapsed ? item.childCount : "−"}
        </button>
      )}
    </div>
  );
}

function TitleInput({ initial, onDone, display }: { initial: string; onDone: (v: string | null) => void; display: boolean }) {
  const { t } = useLingui();
  const [v, setV] = useState(initial);
  const done = useRef(false);
  const finish = (value: string | null) => {
    if (done.current) return;
    done.current = true;
    onDone(value);
  };
  return (
    <input
      autoFocus
      value={v}
      aria-label={t`标题`}
      onChange={(e) => setV(e.target.value)}
      onFocus={(e) => e.currentTarget.select()}
      onBlur={() => finish(v)}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (isEnterKey(e)) finish(v);
        if (e.key === "Escape") finish(null);
      }}
      className={cn("nodrag min-w-0 flex-1 bg-transparent outline-none", display ? "font-display text-[15px] font-semibold" : "text-sm")}
    />
  );
}

/** 节点尺寸；树状图里同一行一样高（像手绘图里一排一样大的块，连线也能汇到同一条横线上） */
function sameRowHeight(items: readonly MapItem[], size: typeof itemSize, tree: boolean): Map<string, Size> {
  const out = new Map<string, Size>(items.map((it) => [it.id, size(it, isDisplay, tree)]));
  if (!tree) return out;
  const rowH = new Map<number, number>();
  for (const it of items) if (it.depth > 0) rowH.set(it.depth, Math.max(rowH.get(it.depth) ?? 0, out.get(it.id)!.height));
  for (const it of items) if (it.depth > 0) out.set(it.id, { ...out.get(it.id)!, height: rowH.get(it.depth)! });
  return out;
}

/** 「同时服务于」连线：两端都在图上才画；从左往右还是从右往左看两个节点的相对位置 */
function servesEdges(
  links: GraphLink[] | undefined,
  items: readonly MapItem[],
  positions: ReadonlyMap<string, Point> | null | undefined,
  sizes: ReadonlyMap<string, Size>,
  style: GraphStyle,
  /** 树状图：不在同一层的一律从上下两边连（和树的连线一样直上直下） */
  tree = false,
): Edge[] {
  if (!links?.length || !positions) return [];
  const shown = new Set(items.map((it) => it.id));
  const parentOf = new Map(items.map((it) => [it.id, it.parentId]));
  const depthOf = new Map(items.map((it) => [it.id, it.depth]));
  const center = (id: string) => {
    const p = positions.get(id);
    const s = sizes.get(id);
    return p && s ? { x: p.x + s.width / 2, y: p.y + s.height / 2, h: s.height } : null;
  };
  const out: Edge[] = [];
  for (const l of links) {
    if (l.kind !== "serves" || !shown.has(l.fromId) || !shown.has(l.toId)) continue;
    const a = center(l.fromId);
    const b = center(l.toId);
    if (a === null || b === null) continue;
    // 上下隔得比左右远（树状图里跨层的线）：从上下两边连；否则从左右两边连
    const vertical = Math.abs(b.y - a.y) > Math.max(a.h, b.h) && (tree || Math.abs(b.y - a.y) > Math.abs(b.x - a.x) / 2);
    const rightward = b.x >= a.x;
    const upward = b.y < a.y;
    // 树状图里和目标的父节点在同一层（几项一起汇到同一个节点，像手绘图里底层四项都指向上一层）：
    // 画得和父子连线一样（实线、没有箭头），几条线平等地汇过去
    const parent = parentOf.get(l.toId);
    // 按层号比，不按 y：长标题换行后同一层的节点高矮不一
    const converge = tree && vertical && !!parent && depthOf.get(parent) === depthOf.get(l.fromId);
    out.push({
      id: `s:${l._id}`,
      source: l.fromId,
      target: l.toId,
      sourceHandle: vertical ? (upward ? "t-s" : "b-s") : rightward ? "r-s" : "l-s",
      targetHandle: vertical ? (upward ? "b-t" : "t-t") : rightward ? "l-t" : "r-t",
      className: converge ? undefined : "tasktree-serves",
      type: edgeType(style),
      markerEnd: converge ? undefined : { type: MarkerType.ArrowClosed, width: 14, height: 14 },
      selectable: false,
      focusable: false,
    });
  }
  return out;
}
