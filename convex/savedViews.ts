import { ConvexError, v } from "convex/values";
import { authedMutation, authedQuery } from "./lib/functions";

/**
 * 任务表的命名视图（自己存的筛选 / 排序 / 分组）。存在 viewPrefs 表里 view = "tasks" 的那一行，
 * 每个人只读写自己的，不涉及任何工作区数据（视图里只有条件，没有任务内容）。
 * 内容的形状由前端 src/features/tasks/views.ts 的 normalizeViews 校验；这里只限大小。
 */
const TASKS_VIEW = "tasks";
const MAX_BYTES = 64 * 1024;

export const get = authedQuery({
  args: {},
  handler: async (ctx) => {
    const row = await ctx.db
      .query("viewPrefs")
      .withIndex("by_user_view", (q) => q.eq("userId", ctx.viewer.userId).eq("view", TASKS_VIEW))
      .unique();
    return ((row?.settings ?? {}) as { views?: unknown }).views ?? [];
  },
});

export const save = authedMutation({
  args: { views: v.array(v.any()) },
  handler: async (ctx, { views }) => {
    if (JSON.stringify(views).length > MAX_BYTES) throw new ConvexError({ code: "TOO_LONG" });
    const row = await ctx.db
      .query("viewPrefs")
      .withIndex("by_user_view", (q) => q.eq("userId", ctx.viewer.userId).eq("view", TASKS_VIEW))
      .unique();
    if (row) await ctx.db.patch(row._id, { settings: { views } });
    else await ctx.db.insert("viewPrefs", { userId: ctx.viewer.userId, view: TASKS_VIEW, settings: { views } });
  },
});
