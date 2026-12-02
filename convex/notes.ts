import { ProsemirrorSync } from "@convex-dev/prosemirror-sync";
import { components } from "./_generated/api";
import type { DataModel, Id } from "./_generated/dataModel";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import { assertNode, errors, getViewer } from "./lib/access";
import { MERGE_WINDOW_MS, logActivity, sameActor } from "./lib/activity";
import { noteTextFromJson } from "./lib/noteText";

/**
 * 长笔记：每个节点一篇 BlockNote 文档，用 @convex-dev/prosemirror-sync 协同编辑（OT 合并多端修改）。
 * 文档 id = 节点 id。
 *
 * 这几个函数由组件生成，不经过 authedQuery / authedMutation，所以按权限规则 8，
 * checkRead / checkWrite 必须走 lib/access：当前用户是节点所在工作区的成员才能读写，
 * 否则一律 NOT_FOUND（和其他接口一样，不能用 id 试探私人节点是否存在）。回收站里的节点视为不存在。
 */
export const sync = new ProsemirrorSync<Id<"nodes">>(components.prosemirrorSync);

async function check(ctx: QueryCtx, id: string) {
  const nodeId = ctx.db.normalizeId("nodes", id);
  if (!nodeId) throw errors.notFound();
  const viewer = await getViewer(ctx);
  return { viewer, node: await assertNode(ctx, viewer, nodeId) };
}

/**
 * 新快照（编辑停下来约 1 秒后由刚改过的那个客户端提交）：
 * - 把纯文本写进 nodes.noteText（搜索、导出、表格里「有笔记」的标记）
 * - 写一条变更记录「编辑了笔记」；同一个人 10 分钟内连续编辑合并成一条
 */
async function onSnapshot(ctx: MutationCtx, id: string, snapshot: string) {
  const { viewer, node } = await check(ctx, id);
  const noteText = noteTextFromJson(snapshot);
  if (noteText === (node.noteText ?? "")) return;
  const now = Date.now();
  await ctx.db.patch(node._id, { noteText: noteText || undefined, updatedAt: now });

  const last = await ctx.db
    .query("activityLog")
    .withIndex("by_node_at", (q) => q.eq("nodeId", node._id))
    .order("desc")
    .first();
  if (last && last.action === "note" && sameActor(last, viewer) && now - last.at < MERGE_WINDOW_MS) {
    await ctx.db.patch(last._id, { at: now, title: node.title });
  } else {
    await logActivity(ctx, viewer, node, "note", undefined, now);
  }
}

export const { getSnapshot, submitSnapshot, latestVersion, getSteps, submitSteps } = sync.syncApi<DataModel>({
  checkRead: async (ctx, id) => {
    await check(ctx, id);
  },
  checkWrite: async (ctx, id) => {
    await check(ctx, id);
  },
  onSnapshot,
});

/** 导出用：读一篇笔记的最新快照（ProseMirror JSON 字符串），没有就是 null。调用方必须已经检查过节点权限。 */
export async function readNoteJson(ctx: QueryCtx, nodeId: Id<"nodes">): Promise<string | null> {
  const snap = await ctx.runQuery(components.prosemirrorSync.lib.getSnapshot, { id: nodeId });
  return snap.content;
}
