import { ConvexError, v } from "convex/values";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import { authedMutation, authedQuery } from "./lib/functions";

/**
 * 任务表的个人设置：命名视图（自己存的筛选 / 排序 / 分组）、列宽、每个视图的列显示设置（隐藏 / 冻结 / 计算）。存在 viewPrefs 表里 view = "tasks" 的那一行，
 * 每个人只读写自己的，不涉及任何工作区数据（视图里只有条件，没有任务内容）。
 * 视图的形状由前端 src/features/tasks/views.ts 的 normalizeViews 校验；这里只限大小。
 */
const TASKS_VIEW = "tasks";
const MAX_BYTES = 64 * 1024;

type Settings = { views?: unknown; widths?: Record<string, number>; layouts?: unknown };

async function row(ctx: QueryCtx | MutationCtx, userId: string) {
  return await ctx.db
    .query("viewPrefs")
    .withIndex("by_user_view", (q) => q.eq("userId", userId).eq("view", TASKS_VIEW))
    .unique();
}

async function patchSettings(ctx: MutationCtx, userId: string, patch: Settings) {
  const cur = await row(ctx, userId);
  const settings = { ...((cur?.settings ?? {}) as Settings), ...patch };
  if (cur) await ctx.db.patch(cur._id, { settings });
  else await ctx.db.insert("viewPrefs", { userId, view: TASKS_VIEW, settings });
}

export const get = authedQuery({
  args: {},
  handler: async (ctx) => ((await row(ctx, ctx.viewer.userId))?.settings as Settings | undefined)?.views ?? [],
});

export const save = authedMutation({
  args: { views: v.array(v.any()) },
  handler: async (ctx, { views }) => {
    if (JSON.stringify(views).length > MAX_BYTES) throw new ConvexError({ code: "TOO_LONG" });
    await patchSettings(ctx, ctx.viewer.userId, { views });
  },
});

/** 表格列宽（像素），所有表格视图共用：{ 列 id: 宽度 } */
export const widths = authedQuery({
  args: {},
  handler: async (ctx) => ((await row(ctx, ctx.viewer.userId))?.settings as Settings | undefined)?.widths ?? {},
});

const MIN_WIDTH = 40;
const MAX_WIDTH = 1200;
const MAX_COLUMNS = 40;

export const saveWidths = authedMutation({
  args: { widths: v.record(v.string(), v.number()) },
  handler: async (ctx, { widths }) => {
    const entries = Object.entries(widths);
    if (entries.length > MAX_COLUMNS || entries.some(([k]) => k.length > 32)) throw new ConvexError({ code: "TOO_LONG" });
    const clean = Object.fromEntries(
      entries.filter(([, w]) => Number.isFinite(w)).map(([k, w]) => [k, Math.round(Math.min(MAX_WIDTH, Math.max(MIN_WIDTH, w)))]),
    );
    await patchSettings(ctx, ctx.viewer.userId, { widths: clean });
  },
});

/**
 * 每个视图的列显示设置：{ 视图键: { hidden, frozen, calc, sort, group } }（形状见 src/features/tasks/layout.ts，
 * 由前端 normalizeLayouts 校验；这里只限大小）
 */
export const layouts = authedQuery({
  args: {},
  handler: async (ctx) => ((await row(ctx, ctx.viewer.userId))?.settings as Settings | undefined)?.layouts ?? {},
});

export const saveLayouts = authedMutation({
  args: { layouts: v.record(v.string(), v.any()) },
  handler: async (ctx, { layouts }) => {
    if (JSON.stringify(layouts).length > MAX_BYTES) throw new ConvexError({ code: "TOO_LONG" });
    await patchSettings(ctx, ctx.viewer.userId, { layouts });
  },
});
