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
