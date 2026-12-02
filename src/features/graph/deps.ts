/**
 * 依赖图（阶段 2）的纯函数：图上放哪些节点、线怎么画、自动布局。
 * - depends_on：from 依赖 to。画成 to → from 的实线箭头（先做的在左，后做的在右）。
 * - serves：from「同时服务于」to。画成 from → to 的虚线箭头。
 * - 图上的节点 = 有连线的节点 + 用户手动加进来的（还没连线的）节点。
 */
import type { ElkNode } from "elkjs/lib/elk-api";
import type { OutlineNode } from "../outline/tree";
import { textWidth, type Elk, type Point, type Size } from "./mindmap";

export type LinkKind = "depends_on" | "serves";
export type GraphLink = { _id: string; fromId: string; toId: string; kind: LinkKind };

export type DepEdge = { id: string; source: string; target: string; kind: LinkKind };

/** 画在图上的线：依赖从「先做的」指向「后做的」，同时服务于从 from 指向 to */
export function toEdges(links: readonly GraphLink[], showServes: boolean): DepEdge[] {
  return links
    .filter((l) => showServes || l.kind === "depends_on")
    .map((l) =>
      l.kind === "depends_on"
        ? { id: l._id, source: l.toId, target: l.fromId, kind: l.kind }
        : { id: l._id, source: l.fromId, target: l.toId, kind: l.kind },
    );
}

/**
 * 连线时从 source 拖到 target：
 * - 依赖模式：source 先做、target 后做 → target 依赖 source（addDependency(from = target, to = source)）
 * - 同时服务于模式：source 服务于 target（addServes(from = source, to = target)）
 */
export function connectArgs(kind: LinkKind, source: string, target: string): { fromId: string; toId: string } {
  return kind === "depends_on" ? { fromId: target, toId: source } : { fromId: source, toId: target };
}

/** 图上放哪些节点：有（显示着的）连线的 + 手动加的；按空间筛选；回收站 / 看不到的节点不在 byId 里，自然不出现 */
export function pickNodes(
  byId: ReadonlyMap<string, OutlineNode>,
  edges: readonly DepEdge[],
  extra: readonly string[],
  /** 勾选的空间（空 = 全部） */
  spaces: readonly string[],
): OutlineNode[] {
  const ids = new Set<string>();
  for (const e of edges) {
    ids.add(e.source);
    ids.add(e.target);
  }
  for (const id of extra) ids.add(id);
  const out: OutlineNode[] = [];
  for (const id of ids) {
    const n = byId.get(id);
    if (n && (spaces.length === 0 || spaces.includes(n.workspaceId))) out.push(n);
  }
  return out;
}

/** 还没完成的前置任务数（依赖的另一端没完成 / 没取消的个数） */
export function openPrereqs(id: string, links: readonly GraphLink[], byId: ReadonlyMap<string, OutlineNode>): number {
  let n = 0;
  for (const l of links) {
    if (l.kind !== "depends_on" || l.fromId !== id) continue;
    const s = byId.get(l.toId)?.status;
    if (s !== "done" && s !== "cancelled") n++;
  }
  return n;
}

export const DEP_HEIGHT = 40;
const DEP_MAX = 260;

export function depSize(n: OutlineNode, showSpace: boolean, spaceName: string, waiting: number): Size {
  let w = textWidth(n.title || "（无标题）", 14) + 28;
  if (n.status) w += 18;
  if (waiting) w += textWidth(`等 ${waiting} 项`, 11) + 10;
  const sub = showSpace ? textWidth(spaceName, 11) + 28 : 0;
  return { width: Math.min(DEP_MAX, Math.max(80, w, sub)), height: showSpace ? DEP_HEIGHT + 12 : DEP_HEIGHT };
}

const OPTIONS = {
  "elk.algorithm": "layered",
  "elk.direction": "RIGHT",
  "elk.layered.spacing.nodeNodeBetweenLayers": "64",
  "elk.spacing.nodeNode": "16",
  "elk.spacing.componentComponent": "40",
  "elk.layered.nodePlacement.strategy": "BRANDES_KOEPF",
  "elk.layered.considerModelOrder.strategy": "NODES_AND_EDGES",
};

/** 自动布局：每个节点左上角的坐标 */
export async function depLayout(elk: Elk, nodes: readonly OutlineNode[], edges: readonly DepEdge[], sizes: ReadonlyMap<string, Size>): Promise<Map<string, Point>> {
  const ids = new Set(nodes.map((n) => n._id));
  const graph: ElkNode = {
    id: "deps",
    layoutOptions: OPTIONS,
    children: nodes.map((n) => ({ id: n._id, ...sizes.get(n._id)! })),
    edges: edges.filter((e) => ids.has(e.source) && ids.has(e.target)).map((e) => ({ id: e.id, sources: [e.source], targets: [e.target] })),
  };
  const res = await elk.layout(graph);
  return new Map((res.children ?? []).map((c) => [c.id, { x: c.x ?? 0, y: c.y ?? 0 }]));
}
