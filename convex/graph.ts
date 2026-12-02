import { ConvexError, v } from "convex/values";
import type { Id } from "./_generated/dataModel";
import { assertNode, canAccessWorkspace } from "./lib/access";
import { authedMutation, authedQuery } from "./lib/functions";
import { graphView } from "./schema";

/**
 * 图（阶段 2）：节点在每张图上的坐标（nodeLayouts，三张图各一份）。
 * 树的结构和进度用 nodes.outline，这里只管坐标。
 * - 坐标属于节点：同一个空间的成员看到同一张图（LYC 和 cxuq 看到的 EverHarvest 位置一样）。
 * - 读：按读者的每个空间分别用 by_workspace_view 取（权限规则 7）；回收站里的节点跳过。
 * - 写：每个节点都要 assertNode；不存在 / 无权 / 回收站一律 NOT_FOUND。
 */
const MAX_BATCH = 500;
const LIMIT = 1e6;

function fail(code: string): never {
  throw new ConvexError({ code });
}

export const layouts = authedQuery({
  args: { view: graphView },
  handler: async (ctx, { view }) => {
    const out: { nodeId: Id<"nodes">; x: number; y: number }[] = [];
    for (const workspaceId of ctx.viewer.workspaceIds) {
      const rows = await ctx.db
        .query("nodeLayouts")
        .withIndex("by_workspace_view", (q) => q.eq("workspaceId", workspaceId).eq("view", view))
        .collect();
      for (const r of rows) {
        const node = await ctx.db.get(r.nodeId);
        // 节点只能在空间内移动，这里再核一次，防止坐标表和节点不一致时泄露
        if (!node || node.deletedAt !== undefined || !canAccessWorkspace(ctx.viewer, node.workspaceId)) continue;
        out.push({ nodeId: r.nodeId, x: r.x, y: r.y });
      }
    }
    return out;
  },
});

/** 保存一批节点的坐标（拖动一个节点时连同它的子孙一起） */
export const saveLayouts = authedMutation({
  args: { view: graphView, positions: v.array(v.object({ nodeId: v.id("nodes"), x: v.number(), y: v.number() })) },
  handler: async (ctx, { view, positions }) => {
    if (positions.length > MAX_BATCH) fail("TOO_LONG");
    for (const { nodeId, x, y } of positions) {
      if (!Number.isFinite(x) || !Number.isFinite(y) || Math.abs(x) > LIMIT || Math.abs(y) > LIMIT) fail("INVALID_VALUE");
      const node = await assertNode(ctx, ctx.viewer, nodeId);
      const existing = await ctx.db
        .query("nodeLayouts")
        .withIndex("by_node_view", (q) => q.eq("nodeId", nodeId).eq("view", view))
        .first();
      if (existing) await ctx.db.patch(existing._id, { x, y, workspaceId: node.workspaceId });
      else await ctx.db.insert("nodeLayouts", { nodeId, view, x, y, workspaceId: node.workspaceId });
    }
  },
});

/** 清掉一批节点在这张图上的坐标（「自动排版」：回到自动布局的位置） */
export const clearLayouts = authedMutation({
  args: { view: graphView, nodeIds: v.array(v.id("nodes")) },
  handler: async (ctx, { view, nodeIds }) => {
    if (nodeIds.length > MAX_BATCH * 4) fail("TOO_LONG");
    for (const nodeId of nodeIds) {
      await assertNode(ctx, ctx.viewer, nodeId);
      const existing = await ctx.db
        .query("nodeLayouts")
        .withIndex("by_node_view", (q) => q.eq("nodeId", nodeId).eq("view", view))
        .first();
      if (existing) await ctx.db.delete(existing._id);
    }
  },
});

/**
 * 读者能看到的全部连线（depends_on + serves）：两端都可读、都不在回收站（权限规则 5）。
 * 按读者的每个空间分别用 by_workspace_path 取节点，再按 by_from 取每个节点出去的线（权限规则 7）。
 */
export const links = authedQuery({
  args: {},
  handler: async (ctx) => {
    const out: { _id: Id<"nodeLinks">; fromId: Id<"nodes">; toId: Id<"nodes">; kind: "depends_on" | "serves" }[] = [];
    const visible = new Map<string, boolean>();
    const isVisible = async (id: Id<"nodes">) => {
      let ok = visible.get(id);
      if (ok === undefined) {
        const n = await ctx.db.get(id);
        ok = !!n && n.deletedAt === undefined && canAccessWorkspace(ctx.viewer, n.workspaceId);
        visible.set(id, ok);
      }
      return ok;
    };
    for (const workspaceId of ctx.viewer.workspaceIds) {
      const nodes = await ctx.db
        .query("nodes")
        .withIndex("by_workspace_path", (q) => q.eq("workspaceId", workspaceId))
        .collect();
      for (const n of nodes) {
        if (n.deletedAt !== undefined) continue;
        visible.set(n._id, true);
        for (const kind of ["depends_on", "serves"] as const) {
          const rows = await ctx.db
            .query("nodeLinks")
            .withIndex("by_from", (q) => q.eq("fromId", n._id).eq("kind", kind))
            .collect();
          for (const l of rows) {
            if (await isVisible(l.toId)) out.push({ _id: l._id, fromId: l.fromId, toId: l.toId, kind: l.kind });
          }
        }
      }
    }
    return out;
  },
});

// ───────────────────────── 样式设置（每个人自己的） ─────────────────────────

/**
 * 图的样式（着色依据、节点形状、连线画法），每个人一份，三张图共用。存在 viewPrefs 的 view = "graphStyle"；
 * 只有设置，没有任何节点内容，所以只按 userId 读写自己的。前端 src/features/graph/style.ts 的 normalizeStyle 再校验一遍。
 */
const STYLE_VIEW = "graphStyle";
const graphStyle = v.object({
  colorBy: v.union(v.literal("none"), v.literal("status"), v.literal("type"), v.literal("workspace"), v.literal("assignee")),
  shape: v.union(v.literal("rounded"), v.literal("pill"), v.literal("plain")),
  edge: v.union(v.literal("curve"), v.literal("step"), v.literal("straight")),
  // 树状图的方向（down = 根在上；up = 根在下，往上长）；旧数据没有这个字段
  treeDir: v.optional(v.union(v.literal("down"), v.literal("up"))),
});

export const style = authedQuery({
  args: {},
  handler: async (ctx) => {
    const row = await ctx.db
      .query("viewPrefs")
      .withIndex("by_user_view", (q) => q.eq("userId", ctx.viewer.userId).eq("view", STYLE_VIEW))
      .unique();
    return (row?.settings as unknown) ?? null;
  },
});

export const saveStyle = authedMutation({
  args: { style: graphStyle },
  handler: async (ctx, { style }) => {
    const row = await ctx.db
      .query("viewPrefs")
      .withIndex("by_user_view", (q) => q.eq("userId", ctx.viewer.userId).eq("view", STYLE_VIEW))
      .unique();
    if (row) await ctx.db.patch(row._id, { settings: style });
    else await ctx.db.insert("viewPrefs", { userId: ctx.viewer.userId, view: STYLE_VIEW, settings: style });
  },
});
