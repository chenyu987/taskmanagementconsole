import { v } from "convex/values";
import { internalMutation } from "./_generated/server";

/** 完成多少天之后收起（LYC 2026-12-11：「过了一周的完成的」） */
export const ARCHIVE_AFTER_DAYS = 7;
const DAY = 86_400_000;
/** 一次最多收起多少个（第一次跑时旧任务多，剩下的第二天接着收） */
const BATCH = 1000;

/**
 * 收起完成超过 7 天的任务（crons.ts 每天跑一次）：只打上 archivedAt，任务本身不动、不进变更记录。
 * 「全部任务」等视图不再列出它们，「已完成」「待写日历」「日历」里照常有（src/features/tasks/model.ts 的 keepArchived）。
 * 任务重新打开（离开 done）时 lib/status.ts 清掉 archivedAt。
 * 按空间用 by_workspace_completedAt 索引只取完成时间早于界限的（权限规则 7 的取数方式；这里是系统任务，不涉及读者）。
 */
export const sweep = internalMutation({
  args: { now: v.optional(v.number()) },
  handler: async (ctx, { now = Date.now() }) => {
    const cutoff = now - ARCHIVE_AFTER_DAYS * DAY;
    let archived = 0;
    for (const ws of await ctx.db.query("workspaces").collect()) {
      if (ws.deletedAt !== undefined) continue;
      const old = await ctx.db
        .query("nodes")
        .withIndex("by_workspace_completedAt", (q) => q.eq("workspaceId", ws._id).gt("completedAt", 0).lt("completedAt", cutoff))
        .collect();
      for (const n of old) {
        if (archived >= BATCH) return { archived };
        if (n.status !== "done" || n.archivedAt !== undefined || n.deletedAt !== undefined) continue;
        await ctx.db.patch(n._id, { archivedAt: now });
        archived++;
      }
    }
    return { archived };
  },
});
