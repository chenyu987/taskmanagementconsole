/**
 * 图的样式设置（阶段 2 第三步）：每个人自己的，存在 viewPrefs（view = "graphStyle"，convex/graph.ts 的 style / saveStyle），
 * 思维导图、树状图、依赖图共用一套。
 * - colorBy：节点按什么着色。默认不着色（DESIGN.md：一套灰 + 一个主色）；按状态用已有的状态色；
 *   按类型 / 空间 / 负责人用图专用的标记色 mark-1…6（index.css，浅色 / 深色各一套）。没有负责人的不着色。
 * - shape：节点形状。edge：连线画法。
 * - treeDir：树状图往哪边长。down = 根在最上面（默认）；up = 根在最下面，第 1 层在它上面，一层层往上（像手绘的分层图）。
 */
import type { OutlineNode } from "../outline/tree";

export type ColorBy = "none" | "status" | "type" | "workspace" | "assignee";
export type Shape = "rounded" | "pill" | "plain";
export type EdgeStyle = "curve" | "step" | "straight";
export type TreeDir = "down" | "up";
export type GraphStyle = { colorBy: ColorBy; shape: Shape; edge: EdgeStyle; treeDir: TreeDir };

export const DEFAULT_STYLE: GraphStyle = { colorBy: "none", shape: "rounded", edge: "curve", treeDir: "down" };

export const COLOR_BY: readonly ColorBy[] = ["none", "status", "type", "workspace", "assignee"];
export const SHAPES: readonly Shape[] = ["rounded", "pill", "plain"];
export const EDGES: readonly EdgeStyle[] = ["curve", "step", "straight"];
export const TREE_DIRS: readonly TreeDir[] = ["down", "up"];

/** 存的设置读出来先过一遍：不认识的值换成默认 */
export function normalizeStyle(raw: unknown): GraphStyle {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const pick = <T extends string>(v: unknown, all: readonly T[], d: T): T => (all.includes(v as T) ? (v as T) : d);
  return {
    colorBy: pick(r.colorBy, COLOR_BY, DEFAULT_STYLE.colorBy),
    shape: pick(r.shape, SHAPES, DEFAULT_STYLE.shape),
    edge: pick(r.edge, EDGES, DEFAULT_STYLE.edge),
    treeDir: pick(r.treeDir, TREE_DIRS, DEFAULT_STYLE.treeDir),
  };
}

/** React Flow 的连线类型 */
export function edgeType(style: GraphStyle): "default" | "smoothstep" | "straight" {
  return style.edge === "step" ? "smoothstep" : style.edge === "straight" ? "straight" : "default";
}

const MARKS = 6;
/** 常见类型固定颜色，其他类型按名字散列 */
const TYPE_MARK: Record<string, number> = { vision: 1, goal: 2, area: 3, project: 4, task: 5, bullet: 6, note: 6 };

function hash(s: string): number {
  let h = 0;
  for (const ch of s) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return h;
}

/**
 * 节点的颜色（CSS 变量），不着色返回 null。
 * spaces：图上空间的顺序（按出现顺序），同一张图里不同空间颜色不撞。
 */
export function nodeColor(
  n: OutlineNode,
  style: GraphStyle,
  spaces: readonly string[],
  assignees: readonly string[] = [],
): string | null {
  switch (style.colorBy) {
    case "none":
      return null;
    case "status":
      switch (n.status) {
        case "in_progress":
          return "var(--color-accent)";
        case "blocked":
          return "var(--color-danger)";
        case "done":
          return "var(--color-success)";
        case "pending":
          return "var(--color-warning)";
        case undefined:
          return null;
        default:
          return "var(--color-ink-3)";
      }
    case "type": {
      const i = TYPE_MARK[n.type] ?? (hash(n.type) % MARKS) + 1;
      return `var(--color-mark-${i})`;
    }
    case "workspace": {
      const i = spaces.indexOf(n.workspaceId);
      return `var(--color-mark-${((i < 0 ? hash(n.workspaceId) : i) % MARKS) + 1})`;
    }
    case "assignee": {
      if (!n.assigneeId) return null;
      const i = assignees.indexOf(n.assigneeId);
      return `var(--color-mark-${((i < 0 ? hash(n.assigneeId) : i) % MARKS) + 1})`;
    }
  }
}

/** 图上负责人的顺序（按 id 排序，几张图里同一个人同一个颜色） */
export function assigneeOrder(nodes: readonly OutlineNode[]): string[] {
  return [...new Set(nodes.flatMap((n) => (n.assigneeId ? [n.assigneeId] : [])))].sort();
}

/** 图上空间的出现顺序 */
export function spaceOrder(nodes: readonly OutlineNode[]): string[] {
  const out: string[] = [];
  for (const n of nodes) if (!out.includes(n.workspaceId)) out.push(n.workspaceId);
  return out;
}

/** 节点外框的 class（不含选中状态）：形状 + 颜色（颜色从 CSS 变量 --node-color 读） */
export function nodeBoxClass(style: GraphStyle, colored: boolean): string {
  const radius = style.shape === "pill" ? "rounded-full" : style.shape === "plain" ? "rounded-none" : "rounded-md";
  if (style.shape === "plain") return `${radius} border-b-[1.5px] hover:bg-fill ${colored ? "border-(--node-color)" : "border-ink-3"}`;
  if (colored) return `${radius} bg-[color-mix(in_oklch,var(--node-color)_12%,var(--color-canvas))] ring-[1.5px] ring-(--node-color)`;
  return `${radius} bg-canvas ring-1 ring-line hover:ring-ink-3`;
}
