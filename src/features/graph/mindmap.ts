/**
 * 思维导图的纯函数和自动布局（阶段 2）。
 * - 结构来自大纲同一份数据（nodes.outline → buildTree），折叠沿用节点的 collapsed（和大纲一致）。
 * - 自动布局用 ELK（layered，从左到右，保持兄弟顺序）。像 XMind：根在中间，第一层的前一半放右边、后一半放左边，
 *   左边那一半按从右到左排（镜像）。
 * - 树状图（mode = "tree"）用同一套：根在最上面，子节点往下排（ELK 从上到下），所有节点 side = "down"。
 *   方向选「往上长」时 side = "up"：先按往下排算，再上下镜像（和左边镜像右边一样）。
 * - 手动拖过的节点坐标存在 nodeLayouts（view = "mindmap" / "tree"），优先于自动布局。
 */
import type { ElkNode } from "elkjs/lib/elk-api";
import { VIRTUAL_ROOT, type OutlineNode, type Tree } from "../outline/tree";

export type Side = "right" | "left" | "down" | "up";
export type MapMode = "mindmap" | "tree";
export type Size = { width: number; height: number };
export type Point = { x: number; y: number };

/** 屏幕上的一个节点：在哪一边、第几层、有没有被折叠的子节点 */
export type MapItem = {
  id: string;
  node: OutlineNode | null;
  parentId: string | null;
  side: Side | null;
  depth: number;
  /** 子节点数（不管折没折叠） */
  childCount: number;
  collapsed: boolean;
};

/** 从 rootId 往下展开（折叠的节点不展开子孙）；rootId 可以是 VIRTUAL_ROOT（多个顶层时） */
export function mapItems(tree: Tree, rootId: string, mode: MapMode = "mindmap", treeDir: "down" | "up" = "down"): MapItem[] {
  const out: MapItem[] = [];
  const rootNode = rootId === VIRTUAL_ROOT ? null : (tree.byId.get(rootId) ?? null);
  const first = tree.children.get(rootId) ?? [];
  out.push({ id: rootId, node: rootNode, parentId: null, side: null, depth: 0, childCount: first.length, collapsed: false });
  const half = Math.ceil(first.length / 2);
  const walk = (n: OutlineNode, parentId: string, side: Side, depth: number) => {
    const kids = tree.children.get(n._id) ?? [];
    const collapsed = !!n.collapsed && kids.length > 0;
    out.push({ id: n._id, node: n, parentId, side, depth, childCount: kids.length, collapsed });
    if (!collapsed) for (const k of kids) walk(k, n._id, side, depth + 1);
  };
  first.forEach((n, i) => walk(n, rootId, mode === "tree" ? treeDir : i < half ? "right" : "left", 1));
  return out;
}

/** id 和它所有展开着的子孙（拖动时一起移动） */
export function subtreeIds(items: readonly MapItem[], id: string): Set<string> {
  const out = new Set([id]);
  for (const it of items) if (it.parentId && out.has(it.parentId)) out.add(it.id);
  return out;
}

/** 能不能把 dragged 放到 target 下面：不能是自己或自己的子孙，不能是虚拟根，不能跨空间 */
export function canDropOn(tree: Tree, draggedId: string, targetId: string): boolean {
  if (draggedId === targetId || targetId === VIRTUAL_ROOT) return false;
  const dragged = tree.byId.get(draggedId);
  const target = tree.byId.get(targetId);
  if (!dragged || !target || dragged.workspaceId !== target.workspaceId) return false;
  if (dragged.parentId === targetId) return false;
  let cur: string | undefined = target.parentId;
  while (cur) {
    if (cur === draggedId) return false;
    cur = tree.byId.get(cur)?.parentId;
  }
  return true;
}

// ───────────────────────── 尺寸 ─────────────────────────

export const NODE_HEIGHT = 34;
export const ROOT_HEIGHT = 48;
const MAX_WIDTH = 240;
const ROOT_MAX_WIDTH = 320;

let ctx2d: CanvasRenderingContext2D | null | undefined;
/** 文字宽度（canvas 量，量不了就按字数估）：中文约一个字号宽，西文约半个 */
export function textWidth(text: string, px: number, weight = 400, display = false): number {
  if (ctx2d === undefined) ctx2d = typeof document === "undefined" ? null : document.createElement("canvas").getContext("2d");
  if (ctx2d) {
    ctx2d.font = display
      ? `${weight} ${px}px "Fraunces Variable", "Noto Serif SC Variable", "Songti SC", serif`
      : `${weight} ${px}px "Geist Variable", "PingFang SC", "HarmonyOS Sans SC", "Microsoft YaHei", sans-serif`;
    // 标题字体可能还没下载完（量的是后备字体），留一点余量
    return Math.ceil(ctx2d.measureText(text).width * (display ? 1.08 : 1.02));
  }
  let w = 0;
  for (const ch of text) w += ch.charCodeAt(0) > 0x2e80 ? px : px * 0.55;
  return Math.ceil(w);
}

/** 树状图里标题一行最多这么宽（约 8 个汉字），长了换行，节点变成块状（LYC 2026-12-03：像手绘图那样，整张图不要太宽） */
export const WRAP_WIDTH = 112;
/** 换行时最多几行，再多截断 */
export const WRAP_LINES = 4;
const LINE_HEIGHT = 20;

/**
 * 按浏览器的方式估算换行：汉字之间随处可断，英文按词断（词后面的空格跟着词走）。
 * 返回行数和最宽一行的宽度；节点宽度按最宽一行定，所以浏览器排出来和这里一样。
 */
export function wrapLines(text: string, px: number, weight: number, display: boolean, max: number): { lines: number; width: number } {
  const tokens = text.match(/[\u2e80-\uffff]|[^\s\u2e80-\uffff]+\s*|\s+/g) ?? [];
  const out: string[] = [];
  let line = "";
  for (const tok of tokens) {
    if (line && textWidth((line + tok).trimEnd(), px, weight, display) > max) {
      out.push(line.trimEnd());
      line = tok.trimStart();
    } else line += tok;
  }
  if (line.trim() || out.length === 0) out.push(line.trimEnd());
  return { lines: out.length, width: Math.max(...out.map((l) => textWidth(l, px, weight, display))) };
}

/**
 * 换行但各行差不多长（不出现「日常公司工 / 作」这种最后一行只剩一个字）：
 * 行数和按上限断行一样，宽度取能保持这个行数的最小值。
 */
export function balancedWrap(text: string, px: number, weight: number, display: boolean, max: number): { lines: number; width: number } {
  const full = wrapLines(text, px, weight, display, max);
  if (full.lines <= 1) return full;
  let lo = 0;
  let hi = full.width;
  while (hi - lo > 1) {
    const mid = (lo + hi) / 2;
    if (wrapLines(text, px, weight, display, mid).lines > full.lines) lo = mid;
    else hi = mid;
  }
  return wrapLines(text, px, weight, display, Math.ceil(hi));
}

/** 节点的尺寸：标题 + 状态点 + 进度数字 + 折叠按钮的位置，超长截断（wrap：树状图里换行成块状） */
export function itemSize(it: MapItem, display: (n: OutlineNode) => boolean, wrap = false): Size {
  if (it.depth === 0) {
    const title = it.node?.title || "TaskTree";
    // 进度数字也在根节点里，要算进宽度，不然标题被截断
    const r = it.node?.rollup;
    const extra = r ? textWidth(`${r.done}/${r.total}`, 11) + 10 : 0;
    return { width: Math.min(ROOT_MAX_WIDTH, Math.max(96, textWidth(title, 18, 600, true) + 40 + extra)), height: ROOT_HEIGHT };
  }
  const n = it.node!;
  const big = display(n);
  // +28：左右内边距 24，再留 4px 余量（canvas 量出来的宽度和实际渲染差一两像素，短标题会被截成「薄…」）
  const title = n.title || "（无标题）";
  const px = big ? 15 : 14;
  const weight = big ? 600 : 400;
  const lines = wrap ? balancedWrap(title, px, weight, big, WRAP_WIDTH) : { lines: 1, width: textWidth(title, px, weight, big) };
  let w = Math.min(lines.width, wrap ? WRAP_WIDTH : Infinity) + 28;
  if (n.status) w += 18;
  if (n.rollup) w += textWidth(`${n.rollup.done}/${n.rollup.total}`, 11) + 10;
  const shown = Math.min(lines.lines, WRAP_LINES);
  return { width: Math.min(MAX_WIDTH, Math.max(56, w)), height: NODE_HEIGHT + (shown - 1) * LINE_HEIGHT };
}

// ───────────────────────── 自动布局 ─────────────────────────

/** ELK 的最小接口（测试里用 elk.bundled，页面里用 worker） */
export type Elk = { layout: (graph: ElkNode) => Promise<ElkNode> };

/** 父子之间的水平距离（思维导图）/ 垂直距离（树状图） */
const GAP = 56;
const TREE_GAP = 64;

const LAYOUT_OPTIONS = {
  "elk.algorithm": "layered",
  "elk.direction": "RIGHT",
  "elk.layered.spacing.nodeNodeBetweenLayers": String(GAP),
  "elk.spacing.nodeNode": "10",
  "elk.layered.nodePlacement.strategy": "BRANDES_KOEPF",
  // 兄弟按大纲里的顺序从上到下
  "elk.layered.considerModelOrder.strategy": "NODES_AND_EDGES",
  "elk.layered.crossingMinimization.forceNodeModelOrder": "true",
  "elk.edgeRouting": "SPLINES",
};


/**
 * 自动布局：返回每个节点左上角的坐标（根节点的中心在 (0, 0)）。
 * 左右两边各算一次（都从左到右），左边的结果再镜像过去。
 */
export async function autoLayout(
  elk: Elk,
  items: readonly MapItem[],
  sizes: ReadonlyMap<string, Size>,
  /** 「同时服务于」[from, to]：树状图里同一个父节点下一起汇到某个节点的几项当成一块排 */
  serves: readonly (readonly [string, string])[] = [],
): Promise<Map<string, Point>> {
  const root = items[0];
  const pos = new Map<string, Point>();
  const rs = sizes.get(root.id)!;
  pos.set(root.id, { x: -rs.width / 2, y: -rs.height / 2 });
  // 树状图自己排（对称、整齐，像手绘的分层图），不用 ELK
  for (const side of ["down", "up"] as const) {
    if (!items.some((it) => it.side === side)) continue;
    for (const [id, p] of treeLayout(items, sizes, serves)) {
      if (id === root.id) continue;
      const s = sizes.get(id)!;
      pos.set(id, { x: p.x, y: side === "up" ? -p.y - s.height : p.y });
    }
  }
  for (const side of ["right", "left"] as const) {
    const part = items.filter((it) => it.side === side);
    if (part.length === 0) continue;
    const graph: ElkNode = {
      id: "g",
      layoutOptions: LAYOUT_OPTIONS,
      children: [root, ...part].map((it) => ({ id: it.id, ...sizes.get(it.id)! })),
      edges: part.map((it) => ({ id: `e:${it.id}`, sources: [it.parentId!], targets: [it.id] })),
    };
    const res = await elk.layout(graph);
    const at = new Map((res.children ?? []).map((c) => [c.id, c]));
    const r = at.get(root.id)!;
    // 根的中心对到原点
    const cx = (r.x ?? 0) + rs.width / 2;
    const cy = (r.y ?? 0) + rs.height / 2;
    for (const it of part) {
      const c = at.get(it.id)!;
      const s = sizes.get(it.id)!;
      const x = (c.x ?? 0) - cx;
      const y = (c.y ?? 0) - cy;
      pos.set(it.id, { x: side === "left" ? -x - s.width : x, y });
    }
  }
  return pos;
}

/** 树状图里同一行相邻两项的间距；不同父节点的两组之间多留一点，看得出是两组 */
const SIB_GAP = 16;
const GROUP_GAP = 32;

/**
 * 树状图的布局（往下长；往上长由调用方上下镜像）。返回左上角坐标，根的中心在 (0, 0)。
 * - 每一行一样高（同一行的节点由调用方统一成这一行最高的高度），行与行之间隔 TREE_GAP。
 * - 每个节点在它的子节点正中间（第一个和最后一个子节点的中点），整棵树左右对称，像手绘的分层图。
 * - 一个节点的父节点 P 和「同时服务于」它的几项是兄弟时（底层几项一起汇到上一层的一个节点），
 *   这几项当成一块：并排放在一起，块的正中间对着它们的子孙。
 */
export function treeLayout(
  items: readonly MapItem[],
  sizes: ReadonlyMap<string, Size>,
  serves: readonly (readonly [string, string])[] = [],
): Map<string, Point> {
  const root = items[0];
  const byId = new Map(items.map((it) => [it.id, it]));
  const kids = new Map<string, MapItem[]>();
  for (const it of items) if (it.parentId && byId.has(it.parentId)) kids.set(it.parentId, [...(kids.get(it.parentId) ?? []), it]);

  // 块：P + 和 P 同一个父节点、也指向 P 的子节点 X 的那几项
  const cluster = new Map<string, string>();
  for (const [from, to] of serves) {
    const x = byId.get(to);
    const p = x?.parentId ? byId.get(x.parentId) : undefined;
    const f = byId.get(from);
    if (!p || !f || f.id === p.id || f.parentId !== p.parentId || !p.parentId) continue;
    const key = cluster.get(p.id) ?? p.id;
    if (cluster.has(f.id) && cluster.get(f.id) !== key) continue;
    cluster.set(p.id, key);
    cluster.set(f.id, key);
  }
  type Unit = { members: MapItem[]; children: MapItem[] };
  const unitsOf = (list: readonly MapItem[]): Unit[] => {
    const out: Unit[] = [];
    const seen = new Set<string>();
    for (const it of list) {
      if (seen.has(it.id)) continue;
      const key = cluster.get(it.id);
      const members = key ? list.filter((o) => cluster.get(o.id) === key) : [it];
      for (const m of members) seen.add(m.id);
      out.push({ members, children: members.flatMap((m) => kids.get(m.id) ?? []) });
    }
    return out;
  };

  // 每一行的高度和顶边
  const rowH = new Map<number, number>();
  for (const it of items) rowH.set(it.depth, Math.max(rowH.get(it.depth) ?? 0, sizes.get(it.id)!.height));
  const rowTop = new Map<number, number>();
  let y = 0;
  for (let d = 0; rowH.has(d); d++) {
    rowTop.set(d, y);
    y += rowH.get(d)! + TREE_GAP;
  }

  const rowWidth = (u: Unit) => u.members.reduce((w, m) => w + sizes.get(m.id)!.width, 0) + SIB_GAP * (u.members.length - 1);
  const gap = (a: Unit, b: Unit) => (a.children.length || b.children.length ? GROUP_GAP : SIB_GAP);
  const widthMemo = new Map<Unit, number>();
  const childUnits = new Map<Unit, Unit[]>();
  const kidsOf = (u: Unit) => {
    if (!childUnits.has(u)) childUnits.set(u, unitsOf(u.children));
    return childUnits.get(u)!;
  };
  const spanOf = (list: Unit[]) => list.reduce((w, k, i) => w + width(k) + (i ? gap(list[i - 1], k) : 0), 0);
  const width = (u: Unit): number => {
    if (!widthMemo.has(u)) widthMemo.set(u, Math.max(rowWidth(u), spanOf(kidsOf(u))));
    return widthMemo.get(u)!;
  };

  const pos = new Map<string, Point>();
  const place = (u: Unit, left: number) => {
    const w = width(u);
    const ks = kidsOf(u);
    let center = left + w / 2;
    if (ks.length) {
      let x = left + (w - spanOf(ks)) / 2;
      const centers: number[] = [];
      for (let i = 0; i < ks.length; i++) {
        if (i) x += gap(ks[i - 1], ks[i]);
        centers.push(place(ks[i], x));
        x += width(ks[i]);
      }
      center = (centers[0] + centers[centers.length - 1]) / 2;
    }
    const rw = rowWidth(u);
    let x = Math.min(Math.max(center - rw / 2, left), left + w - rw);
    for (const m of u.members) {
      const s = sizes.get(m.id)!;
      pos.set(m.id, { x, y: rowTop.get(m.depth)! + (rowH.get(m.depth)! - s.height) / 2 });
      x += s.width + SIB_GAP;
    }
    return x - SIB_GAP - rw / 2;
  };
  place({ members: [root], children: kids.get(root.id) ?? [] }, 0);

  const r = pos.get(root.id)!;
  const rs = sizes.get(root.id)!;
  const dx = r.x + rs.width / 2;
  const dy = r.y + rs.height / 2;
  return new Map([...pos].map(([id, p]) => [id, { x: p.x - dx, y: p.y - dy }]));
}

/**
 * 树状图：被好几项「同时服务于」指向的节点（像「精力」← 睡眠 / 运动 / 饮食），
 * 放到这几项（加上它在树里的父节点）的正中间，比只对齐父节点好看。连同上面的整枝一起挪。
 * 只在父节点和这几项都在同一行时挪；挪过去会和这一枝以外的节点重叠就不挪。浅的先挪（深的按挪过的位置算）。
 * links：[from, to]，from 服务于 to。
 */
export function centerOnServes(
  items: readonly MapItem[],
  auto: ReadonlyMap<string, Point>,
  sizes: ReadonlyMap<string, Size>,
  links: readonly (readonly [string, string])[],
): Map<string, Point> {
  const pos = new Map(auto);
  const depth = new Map(items.map((it) => [it.id, it.depth]));
  const sources = new Map<string, string[]>();
  for (const [from, to] of links) sources.set(to, [...(sources.get(to) ?? []), from]);
  const cx = (id: string) => pos.get(id)!.x + sizes.get(id)!.width / 2;
  const box = (id: string) => {
    const p = pos.get(id)!;
    const s = sizes.get(id)!;
    return { x0: p.x, x1: p.x + s.width, y0: p.y, y1: p.y + s.height };
  };
  for (const it of [...items].sort((a, b) => a.depth - b.depth)) {
    const from = sources.get(it.id);
    if (!from || !it.parentId || !pos.has(it.id)) continue;
    const group = [it.parentId, ...from.filter((f) => f !== it.parentId)];
    if (group.length < 2 || !group.every((g) => pos.has(g) && sizes.has(g))) continue;
    // 都在父节点那一层（按层号比：长标题换行后同一层的节点高矮不一，y 不一样）
    const row = depth.get(it.parentId);
    if (!group.every((g) => depth.get(g) === row)) continue;
    const centers = group.map(cx);
    const dx = (Math.min(...centers) + Math.max(...centers)) / 2 - cx(it.id);
    if (Math.abs(dx) < 1) continue;
    const branch = subtreeIds(items, it.id);
    const moved = [...branch].filter((id) => pos.has(id) && sizes.has(id)).map((id) => {
      const b = box(id);
      return { x0: b.x0 + dx, x1: b.x1 + dx, y0: b.y0, y1: b.y1 };
    });
    const others = items.filter((o) => !branch.has(o.id) && pos.has(o.id) && sizes.has(o.id)).map((o) => box(o.id));
    const overlap = moved.some((m) => others.some((o) => m.x0 < o.x1 + 8 && o.x0 < m.x1 + 8 && m.y0 < o.y1 && o.y0 < m.y1));
    if (overlap) continue;
    for (const id of branch) {
      const p = pos.get(id);
      if (p) pos.set(id, { x: p.x + dx, y: p.y });
    }
  }
  return pos;
}

/**
 * 合并手动坐标：手动拖过的节点用存下的位置；没拖过的节点如果祖先被拖过，跟着祖先平移同样的距离
 * （这样拖一个分支之后，在里面新加的子节点也出现在分支旁边）。
 * 自动布局还没算出来的新节点（刚新建，ELK 在 worker 里还没算完）先放在父节点旁边，算完再挪到正确位置。
 */
export function mergeManual(
  items: readonly MapItem[],
  auto: ReadonlyMap<string, Point>,
  manual: ReadonlyMap<string, Point>,
  sizes: ReadonlyMap<string, Size>,
): Map<string, Point> {
  const out = new Map<string, Point>();
  const shift = new Map<string, Point>();
  for (const it of items) {
    const a = auto.get(it.id);
    if (!a) {
      const p = it.parentId ? out.get(it.parentId) : undefined;
      const ps = it.parentId ? sizes.get(it.parentId) : undefined;
      const s = sizes.get(it.id);
      if (!p || !ps || !s) continue;
      if (it.side === "down" || it.side === "up") {
        const y = it.side === "up" ? p.y - TREE_GAP - s.height : p.y + ps.height + TREE_GAP;
        out.set(it.id, { x: p.x + (ps.width - s.width) / 2, y });
      } else {
        const x = it.side === "left" ? p.x - GAP - s.width : p.x + ps.width + GAP;
        out.set(it.id, { x, y: p.y + (ps.height - s.height) / 2 });
      }
      shift.set(it.id, { x: 0, y: 0 });
      continue;
    }
    const m = manual.get(it.id);
    if (m) {
      out.set(it.id, m);
      shift.set(it.id, { x: m.x - a.x, y: m.y - a.y });
      continue;
    }
    const d = (it.parentId && shift.get(it.parentId)) || { x: 0, y: 0 };
    shift.set(it.id, d);
    out.set(it.id, { x: a.x + d.x, y: a.y + d.y });
  }
  return out;
}
