import { ConvexError, v } from "convex/values";
import { assertNode } from "./lib/access";
import { logActivity } from "./lib/activity";
import { authedMutation, authedQuery } from "./lib/functions";

/**
 * 评论：跟随所属节点（权限规则 5），能读写节点就能读写它的评论。
 * 只有作者能删自己的评论；删除是真删（评论不进回收站），变更记录里那条「评论了」也一起去掉。
 */
const MAX_BODY = 5000;

function fail(code: string): never {
  throw new ConvexError({ code });
}

export const list = authedQuery({
  args: { nodeId: v.id("nodes") },
  handler: async (ctx, { nodeId }) => {
    await assertNode(ctx, ctx.viewer, nodeId);
    const rows = await ctx.db
      .query("comments")
      .withIndex("by_node", (q) => q.eq("nodeId", nodeId))
      .collect();
    return rows
      .sort((a, b) => a.createdAt - b.createdAt)
      .map((c) => ({ _id: c._id, authorId: c.authorId, body: c.body, createdAt: c.createdAt, mine: c.authorId === ctx.viewer.userId }));
  },
});

export const add = authedMutation({
  args: { nodeId: v.id("nodes"), body: v.string() },
  handler: async (ctx, { nodeId, body }) => {
    const node = await assertNode(ctx, ctx.viewer, nodeId);
    const text = body.trim();
    if (!text) fail("EMPTY");
    if (text.length > MAX_BODY) fail("TOO_LONG");
    const now = Date.now();
    const id = await ctx.db.insert("comments", {
      nodeId,
      workspaceId: node.workspaceId,
      authorId: ctx.viewer.userId,
      body: text,
      createdAt: now,
    });
    await logActivity(ctx, ctx.viewer, node, "comment", { commentId: id }, now);
    return id;
  },
});

export const remove = authedMutation({
  args: { commentId: v.id("comments") },
  handler: async (ctx, { commentId }) => {
    const c = await ctx.db.get(commentId);
    if (!c) throw new ConvexError({ code: "NOT_FOUND" });
    await assertNode(ctx, ctx.viewer, c.nodeId);
    if (c.authorId !== ctx.viewer.userId) fail("FORBIDDEN");
    await ctx.db.delete(commentId);
    const logs = await ctx.db
      .query("activityLog")
      .withIndex("by_node_at", (q) => q.eq("nodeId", c.nodeId))
      .collect();
    for (const l of logs) {
      if (l.action === "comment" && (l.changes as { commentId?: string } | undefined)?.commentId === commentId) {
        await ctx.db.delete(l._id);
      }
    }
  },
});
