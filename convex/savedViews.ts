import { ConvexError, v } from "convex/values";
import type { Id } from "./_generated/dataModel";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import { assertWorkspace } from "./lib/access";
import { authedMutation, authedQuery } from "./lib/functions";

/**
 * 任务表的个人设置：命名视图（自己存的筛选 / 排序 / 分组）、列宽、每个视图的列显示设置（隐藏 / 冻结 / 计算）。存在 viewPrefs 表里 view = "tasks" 的那一行，
 * 每个人只读写自己的，不涉及任何工作区数据（视图里只有条件，没有任务内容）。
 * 视图的形状由前端 src/features/tasks/views.ts 的 normalizeViews 校验；这里只限大小。
 */
const TASKS_VIEW = "tasks";
const MAX_BYTES = 64 * 1024;

type Settings = {
  views?: unknown;
  widths?: Record<string, number>;
  layouts?: unknown;
  names?: Record<string, string>;
  /** 层级名字：空间 id → { 层级号 → 名字 } */
  levelNamesBySpace?: Record<string, Record<string, string>>;
};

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
const MAX_COLUMNS = 100;

export const saveWidths = authedMutation({
  args: { widths: v.record(v.string(), v.number()) },
  handler: async (ctx, { widths }) => {
    const entries = Object.entries(widths);
    if (entries.length > MAX_COLUMNS || entries.some(([k]) => k.length > 64)) throw new ConvexError({ code: "TOO_LONG" });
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

/**
 * 内置属性（标题、状态、负责人……）的显示名，每人一份：{ 列 id: 名字 }。
 * 内置属性跨空间，改名只影响自己看到的表头，不会让别人看到私人内容。自定义属性的名字存在 properties 表里。
 */
export const names = authedQuery({
  args: {},
  handler: async (ctx) => ((await row(ctx, ctx.viewer.userId))?.settings as Settings | undefined)?.names ?? {},
});

export const saveNames = authedMutation({
  args: { names: v.record(v.string(), v.string()) },
  handler: async (ctx, { names }) => {
    const entries = Object.entries(names);
    if (entries.length > MAX_COLUMNS || entries.some(([k, n]) => k.length > 64 || n.length > 60)) throw new ConvexError({ code: "TOO_LONG" });
    await patchSettings(ctx, ctx.viewer.userId, { names: Object.fromEntries(entries.filter(([, n]) => n.trim()).map(([k, n]) => [k, n.trim()])) });
  },
});

/**
 * 「层级」列每一层的名字（如 0 = 人生、1 = 领域、2 = 项目、3 = 任务）：{ 层级数字: 名字 }，每人一份。
 * 层级按读者看得到的树算（cxuq 从 EverHarvest 根算起），所以名字也是每人自己起。
 */
const MAX_LEVEL = 50;
const MAX_LEVEL_NAME = 30;

/** 层级名字：层级号（"0"…"50"）→ 名字（最多 30 字），空名字去掉；不合法抛 INVALID_VALUE / TOO_LONG */
export function cleanLevelNames(names: Record<string, string>): Record<string, string> {
  const entries = Object.entries(names);
  if (entries.length > MAX_LEVEL + 1) throw new ConvexError({ code: "TOO_LONG" });
  const clean: Record<string, string> = {};
  for (const [k, n] of entries) {
    const level = Number(k);
    if (!Number.isInteger(level) || level < 0 || level > MAX_LEVEL || String(level) !== k) throw new ConvexError({ code: "INVALID_VALUE" });
    if (n.trim().length > MAX_LEVEL_NAME) throw new ConvexError({ code: "TOO_LONG" });
    if (n.trim()) clean[k] = n.trim();
  }
  return clean;
}

/**
 * 层级的名字，按空间分开（LYC 2026-12-02：一个空间的层级名字不能影响别的空间）。
 * 每人一份：空间 id → { 层级号 → 名字 }。只返回读者现在还在的空间（被移出的空间的名字不再给）。
 */
export const levelNames = authedQuery({
  args: {},
  handler: async (ctx) => {
    const all = ((await row(ctx, ctx.viewer.userId))?.settings as Settings | undefined)?.levelNamesBySpace ?? {};
    return Object.fromEntries(Object.entries(all).filter(([ws]) => ctx.viewer.workspaceIds.has(ws as Id<"workspaces">)));
  },
});

/** 写某人在某个空间的层级名字（调用方负责检查权限）；名字全空就删掉这个空间的设置 */
export async function writeLevelNames(ctx: MutationCtx, userId: string, workspaceId: Id<"workspaces">, names: Record<string, string>) {
  const clean = cleanLevelNames(names);
  const all = { ...(((await row(ctx, userId))?.settings as Settings | undefined)?.levelNamesBySpace ?? {}) };
  if (Object.keys(clean).length) all[workspaceId] = clean;
  else delete all[workspaceId];
  await patchSettings(ctx, userId, { levelNamesBySpace: all });
}

export const saveLevelNames = authedMutation({
  args: { workspaceId: v.id("workspaces"), names: v.record(v.string(), v.string()) },
  handler: async (ctx, { workspaceId, names }) => {
    assertWorkspace(ctx.viewer, workspaceId);
    await writeLevelNames(ctx, ctx.viewer.userId, workspaceId, names);
  },
});
