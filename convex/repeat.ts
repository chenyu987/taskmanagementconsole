import { v } from "convex/values";
import { internalMutation } from "./_generated/server";
import type { Doc } from "./_generated/dataModel";
import type { Viewer } from "./lib/access";
import { logUpdate } from "./lib/activity";
import { nextRepeatAt } from "./lib/repeat";
import { isTimeZone, localDate } from "./lib/schedule";
import { applyStatusChange } from "./lib/status";
import { refreshRollups } from "./lib/rollup";

/**
 * 重复任务的调度（crons.ts 每 15 分钟一次，LYC 2026-12-11）：到了重复日（按设的人的时区，零点起），
 * 已经完成或取消的任务改回「待开始」，开始日期填成今天、已经过了的截止日期清掉；还没做完的不动（LYC：不再生成，留着那条）。
 * 同一条任务重复使用（LYC 选的方式），所以上一次的完成日期会被清掉，变更记录里留着那次「完成」。
 * 变更记录里记成 AI（替设重复的那个人做的）。用 by_repeatNextAt 索引只取到点的。
 */
export const sweep = internalMutation({
  args: { now: v.optional(v.number()) },
  handler: async (ctx, { now = Date.now() }) => {
    const due = await ctx.db
      .query("nodes")
      .withIndex("by_repeatNextAt", (q) => q.gt("repeatNextAt", 0).lte("repeatNextAt", now))
      .take(500);
    let reset = 0;
    for (const n of due) {
      if (!n.repeat) {
        await ctx.db.patch(n._id, { repeatNextAt: undefined });
        continue;
      }
      const tz = n.repeatTz && isTimeZone(n.repeatTz) ? n.repeatTz : "UTC";
      const next = nextRepeatAt(n.repeat, tz, now);
      if (n.deletedAt !== undefined || (n.status !== "done" && n.status !== "cancelled")) {
        await ctx.db.patch(n._id, { repeatNextAt: next });
        continue;
      }
      const today = localDate(now, tz);
      const patch: Partial<Doc<"nodes">> = {
        ...applyStatusChange(n, "pending", now),
        statusOption: undefined,
        startDate: today,
        ...(n.dueDate && n.dueDate < today ? { dueDate: undefined } : {}),
        repeatNextAt: next,
        updatedAt: now,
      };
      await ctx.db.patch(n._id, patch);
      await refreshRollups(ctx, n.parentId);
      const viewer: Viewer = { userId: n.repeatBy ?? "system", workspaceIds: new Set(), roles: new Map(), viaApi: true };
      await logUpdate(ctx, viewer, n, patch, now);
      reset++;
    }
    return { reset };
  },
});
