import { v } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import type { QueryCtx } from "./_generated/server";
import { assertNode, canAccessWorkspace, type Viewer } from "./lib/access";
import { authedQuery } from "./lib/functions";

/**
 * 读变更记录（「昨天到今天变了什么」）。写在 convex/lib/activity.ts。
 *
 * 权限：按读者所在的每个空间用 by_workspace_at 索引分别取（权限规则 7）。记录里提到的别的节点
 * （依赖的另一端、移动前后的父节点）读的时候按读者权限解析；依赖的另一端读者看不到时整条跳过（和连线可见规则一致）。
 * 回收站里的节点：标题用记录里的快照，并标记 deleted。
 */
const MAX_ROWS = 300;

type Row = Doc<"activityLog">;

async function present(ctx: QueryCtx, viewer: Viewer, row: Row) {
  const node = await ctx.db.get(row.nodeId);
  const deleted = !node || node.deletedAt !== undefined;
  const title = node && !deleted ? node.title : (row.title ?? "");
  const changes = (row.changes ?? {}) as Record<string, unknown>;

  /** 解析另一个节点的标题；读者看不到就是 null */
  const other = async (id: unknown) => {
    if (typeof id !== "string") return null;
    const n = await ctx.db.get(id as Id<"nodes">);
    if (!n || !canAccessWorkspace(viewer, n.workspaceId)) return null;
    return { _id: n._id, title: n.title, deleted: n.deletedAt !== undefined };
  };

  type Ref = { _id: Id<"nodes">; title: string; deleted: boolean } | null;
  let detail: {
    fields?: Record<string, { from: unknown; to: unknown }>;
    from?: Ref;
    to?: Ref;
    parent?: Ref;
    other?: NonNullable<Ref>;
    /** 连线的种类（depends_on / serves），旧记录没有 = depends_on */
    linkKind?: string;
    body?: string;
    property?: string;
  } = {};
  if (row.action === "link_add" || row.action === "link_remove" || row.action === "area_add" || row.action === "area_remove") {
    const o = await other(changes.otherId);
    if (!o) return null;
    detail = { other: o };
    if (row.action.startsWith("link_") && changes.kind === "serves") detail.linkKind = "serves";
  } else if (row.action === "move") {
    detail = { from: await other(changes.fromParentId), to: await other(changes.toParentId) };
  } else if (row.action === "create") {
    detail = { parent: await other(changes.parentId) };
  } else if (row.action === "comment") {
    const c = typeof changes.commentId === "string" ? await ctx.db.get(changes.commentId as Id<"comments">) : null;
    if (!c) return null;
    detail = { body: c.body };
  } else if (row.action === "prop_set") {
    const p = typeof changes.propertyId === "string" ? await ctx.db.get(changes.propertyId as Id<"properties">) : null;
    if (!p || !canAccessWorkspace(viewer, p.workspaceId)) return null;
    detail = { property: p.name };
  } else if (row.action === "update") {
    const fields = { ...(changes as Record<string, { from: unknown; to: unknown }>) };
    // 新加的状态记的是 id：读的时候换成这个空间里现在的名字（删掉了的显示成空）
    if (fields.statusOption) {
      const ws = await ctx.db.get(row.workspaceId);
      const name = (id: unknown) => (typeof id === "string" ? (ws?.statusOptions?.find((o) => o.id === id)?.name ?? null) : null);
      fields.statusOption = { from: name(fields.statusOption.from), to: name(fields.statusOption.to) };
    }
    detail = { fields };
  }

  return {
    _id: row._id,
    at: row.at,
    actorId: row.actorId,
    actorKind: row.actorKind,
    action: row.action,
    workspaceId: row.workspaceId,
    node: { _id: row.nodeId, title, type: node?.type ?? "", deleted },
    ...detail,
  };
}

/** since 之后读者能看到的全部变更，按时间倒序（最多 300 条） */
export const recent = authedQuery({
  args: { since: v.number() },
  handler: async (ctx, { since }) => {
    const rows: Row[] = [];
    for (const workspaceId of ctx.viewer.workspaceIds) {
      const part = await ctx.db
        .query("activityLog")
        .withIndex("by_workspace_at", (q) => q.eq("workspaceId", workspaceId).gte("at", since))
        .order("desc")
        .take(MAX_ROWS);
      rows.push(...part);
    }
    rows.sort((a, b) => b.at - a.at);
    const out = [];
    for (const row of rows.slice(0, MAX_ROWS)) {
      const p = await present(ctx, ctx.viewer, row);
      if (p) out.push(p);
    }
    return out;
  },
});

/** 一个节点的变更历史（任务详情里用），按时间倒序 */
export const forNode = authedQuery({
  args: { nodeId: v.id("nodes") },
  handler: async (ctx, { nodeId }) => {
    await assertNode(ctx, ctx.viewer, nodeId);
    const rows = await ctx.db
      .query("activityLog")
      .withIndex("by_node_at", (q) => q.eq("nodeId", nodeId))
      .order("desc")
      .take(MAX_ROWS);
    const out = [];
    for (const row of rows) {
      const p = await present(ctx, ctx.viewer, row);
      if (p) out.push(p);
    }
    return out;
  },
});
