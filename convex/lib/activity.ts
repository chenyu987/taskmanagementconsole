import type { Doc } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";
import type { Viewer } from "./access";

/**
 * 变更记录（「昨天到今天变了什么」）。所有改节点的入口都调用这里写一条 activityLog。
 *
 * - 记的是 id 和字段值，不记别的节点的标题：读的时候再按读者权限解析（见 convex/activity.ts），
 *   这样一条 EverHarvest 任务依赖私人任务的记录，cxuq 读的时候整条被跳过，不会泄露私人标题。
 * - title 是这个节点当时的标题快照，节点进回收站后读记录时还能显示「删除了 X」。
 * - 同一个人 10 分钟内连续改同一个节点，合并成一条 update（大纲里打字每次保存不会刷屏）。
 */
export type Action =
  | "create"
  | "update"
  | "move"
  | "delete"
  | "restore"
  | "link_add"
  | "link_remove"
  | "area_add"
  | "area_remove"
  | "prop_set"
  | "comment"
  | "note";

export type FieldChange = { from: unknown; to: unknown };

/** 记进变更记录的字段（collapsed 这类界面状态不记） */
export const TRACKED_FIELDS = [
  "title",
  "type",
  "status",
  "statusOption",
  "assigneeId",
  "priority",
  "startDate",
  "dueDate",
  "estimatedHours",
  "actualHours",
  "logged",
  "notes",
  "repeat",
] as const;

export const MERGE_WINDOW_MS = 10 * 60 * 1000;

/** 通过 API token（MCP）改的记成 AI，网页上改的记成本人 */
export const actorKind = (viewer: Viewer): "user" | "ai" => (viewer.viaApi ? "ai" : "user");

/** 合并变更记录时：同一个人、同一种身份（本人在网页上改的和 AI 改的不合并） */
export const sameActor = (last: { actorId: string; actorKind: "user" | "ai" }, viewer: Viewer) =>
  last.actorId === viewer.userId && last.actorKind === actorKind(viewer);

export async function logActivity(
  ctx: MutationCtx,
  viewer: Viewer,
  node: Pick<Doc<"nodes">, "_id" | "workspaceId" | "title">,
  action: Action,
  changes?: Record<string, unknown>,
  now = Date.now(),
) {
  await ctx.db.insert("activityLog", {
    workspaceId: node.workspaceId,
    nodeId: node._id,
    actorId: viewer.userId,
    actorKind: actorKind(viewer),
    action,
    title: node.title,
    changes,
    at: now,
  });
}

/** 字段变化：只记真的变了的字段；和最近一条同人同节点的 update 合并 */
export async function logUpdate(
  ctx: MutationCtx,
  viewer: Viewer,
  before: Doc<"nodes">,
  after: Partial<Doc<"nodes">>,
  now = Date.now(),
) {
  const changes: Record<string, FieldChange> = {};
  for (const f of TRACKED_FIELDS) {
    if (!(f in after)) continue;
    const from = before[f] ?? null;
    const to = after[f] ?? null;
    if (from !== to) changes[f] = { from, to };
  }
  if (Object.keys(changes).length === 0) return;

  const last = await ctx.db
    .query("activityLog")
    .withIndex("by_node_at", (q) => q.eq("nodeId", before._id))
    .order("desc")
    .first();
  if (last && last.action === "update" && sameActor(last, viewer) && now - last.at < MERGE_WINDOW_MS) {
    const merged: Record<string, FieldChange> = { ...(last.changes as Record<string, FieldChange>) };
    for (const [f, c] of Object.entries(changes)) {
      merged[f] = { from: merged[f] ? merged[f].from : c.from, to: c.to };
      if (merged[f].from === merged[f].to) delete merged[f];
    }
    if (Object.keys(merged).length === 0) await ctx.db.delete(last._id);
    else await ctx.db.patch(last._id, { changes: merged, title: after.title ?? before.title, at: now });
    return;
  }
  await logActivity(ctx, viewer, { ...before, title: after.title ?? before.title }, "update", changes, now);
}

