import { ConvexError, v } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import { internal } from "./_generated/api";
import { errors } from "./lib/access";
import { completedOn, ownerEmail, scopeOf, summarize } from "./lib/automation";
import { normalizeEmail } from "./lib/email";
import { authedMutation, authedQuery } from "./lib/functions";
import { serviceAccount } from "./lib/googleCalendar";
import { isTimeZone, nextRunAt, summaryDate } from "./lib/schedule";

/**
 * 自动任务（设置页「自动任务」，#/settings/automations）。每个自动任务只有主人自己看得到、改得了；
 * 别人的一律 NOT_FOUND（权限规则 3）。真正执行在 automationRuns.ts（internal）。
 */

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const MAX_PER_USER = 20;
const fail = (code: string): never => {
  throw new ConvexError({ code });
};

async function own(ctx: { db: { get: (id: Id<"automations">) => Promise<Doc<"automations"> | null> }; viewer: { userId: string } }, id: Id<"automations">) {
  const a = await ctx.db.get(id);
  if (!a || a.ownerId !== ctx.viewer.userId) throw errors.notFound();
  return a;
}

/** 自己的自动任务 */
export const list = authedQuery({
  args: {},
  handler: async (ctx) => {
    const rows = await ctx.db.query("automations").withIndex("by_owner", (q) => q.eq("ownerId", ctx.viewer.userId)).collect();
    return rows.sort((a, b) => a.createdAt - b.createdAt);
  },
});

/** 日历连接状态：只告诉前端有没有配置、服务账号的邮箱（要把日历共享给它），不给密钥 */
export const calendarStatus = authedQuery({
  args: {},
  handler: async (ctx) => {
    const sa = serviceAccount();
    return { configured: sa !== null, serviceAccountEmail: sa?.client_email ?? null, myEmail: await ownerEmail(ctx, ctx.viewer.userId) };
  },
});

/** 最近 30 次运行 */
export const runs = authedQuery({
  args: { automationId: v.id("automations") },
  handler: async (ctx, { automationId }) => {
    await own(ctx, automationId);
    return await ctx.db
      .query("automationRuns")
      .withIndex("by_automation_started", (q) => q.eq("automationId", automationId))
      .order("desc")
      .take(30);
  },
});

/** 预览：某一天（默认按设置算出来的那天）会写进日历的内容，不写、不改任何东西 */
export const preview = authedQuery({
  args: { automationId: v.id("automations"), date: v.optional(v.string()) },
  handler: async (ctx, { automationId, date }) => {
    const a = await own(ctx, automationId);
    if (date !== undefined && !DATE.test(date)) fail("INVALID_DATE");
    const day = date ?? summaryDate(a.config.day, a.timeZone, Date.now());
    const tasks = await completedOn(ctx, ctx.viewer, a, day);
    const names = new Map<Id<"workspaces">, string>();
    for (const w of scopeOf(ctx.viewer, a)) names.set(w, (await ctx.db.get(w))?.name ?? "");
    return {
      date: day,
      tasks: tasks.map((t) => ({ ...t, workspaceName: names.get(t.workspaceId) ?? "" })),
      ...summarize(a, tasks),
    };
  },
});

export const create = authedMutation({
  args: { name: v.string(), timeZone: v.string() },
  handler: async (ctx, { name, timeZone }) => {
    const mine = await ctx.db.query("automations").withIndex("by_owner", (q) => q.eq("ownerId", ctx.viewer.userId)).collect();
    if (mine.length >= MAX_PER_USER) fail("TOO_MANY");
    if (!isTimeZone(timeZone)) fail("INVALID_TIMEZONE");
    const now = Date.now();
    // 默认像原来 Notion 那个：每天凌晨 2:15 总结前一天。先关着，配好日历再打开
    return await ctx.db.insert("automations", {
      ownerId: ctx.viewer.userId,
      kind: "dailySummary",
      name: name.trim().slice(0, 60) || "每日总结",
      enabled: false,
      hour: 2,
      minute: 15,
      timeZone,
      config: { day: "yesterday", workspaceIds: [], titlePrefix: "📝" },
      createdAt: now,
      updatedAt: now,
    });
  },
});

export const update = authedMutation({
  args: {
    automationId: v.id("automations"),
    name: v.optional(v.string()),
    enabled: v.optional(v.boolean()),
    hour: v.optional(v.number()),
    minute: v.optional(v.number()),
    timeZone: v.optional(v.string()),
    day: v.optional(v.union(v.literal("yesterday"), v.literal("today"))),
    workspaceIds: v.optional(v.array(v.id("workspaces"))),
    calendarId: v.optional(v.union(v.string(), v.null())),
    titlePrefix: v.optional(v.string()),
  },
  handler: async (ctx, { automationId, ...f }) => {
    const a = await own(ctx, automationId);
    if (f.hour !== undefined && !(Number.isInteger(f.hour) && f.hour >= 0 && f.hour <= 23)) fail("INVALID_TIME");
    if (f.minute !== undefined && !(Number.isInteger(f.minute) && f.minute >= 0 && f.minute <= 59)) fail("INVALID_TIME");
    if (f.timeZone !== undefined && !isTimeZone(f.timeZone)) fail("INVALID_TIMEZONE");
    // 只能勾自己是成员的空间（看不到的空间一律 NOT_FOUND，不泄露它存在）
    for (const w of f.workspaceIds ?? []) if (!ctx.viewer.workspaceIds.has(w)) throw errors.notFound();
    // 只能写进自己账号的日历（LYC 2026-12-10「cron 跟着每个独立账号」）：服务账号是全站共用的，
    // 不限制的话，谁都能填别人的邮箱，往已经共享给服务账号的别人日历里写
    let calendarId = f.calendarId === undefined ? a.config.calendarId : f.calendarId?.trim() || undefined;
    if (f.calendarId) {
      const mine = await ownerEmail(ctx, ctx.viewer.userId);
      if (!mine || normalizeEmail(f.calendarId) !== normalizeEmail(mine)) return fail("CALENDAR_NOT_YOURS");
      calendarId = mine;
    }
    const next = {
      name: f.name !== undefined ? f.name.trim().slice(0, 60) || a.name : a.name,
      enabled: f.enabled ?? a.enabled,
      hour: f.hour ?? a.hour,
      minute: f.minute ?? a.minute,
      timeZone: f.timeZone ?? a.timeZone,
      config: {
        day: f.day ?? a.config.day,
        workspaceIds: f.workspaceIds ?? a.config.workspaceIds,
        calendarId,
        titlePrefix: f.titlePrefix !== undefined ? f.titlePrefix.trim().slice(0, 10) : a.config.titlePrefix,
      },
    };
    const now = Date.now();
    await ctx.db.patch(automationId, {
      ...next,
      nextRunAt: next.enabled ? nextRunAt(next.hour, next.minute, next.timeZone, now) : undefined,
      updatedAt: now,
    });
  },
});

export const remove = authedMutation({
  args: { automationId: v.id("automations") },
  handler: async (ctx, { automationId }) => {
    await own(ctx, automationId);
    const runs = await ctx.db.query("automationRuns").withIndex("by_automation_started", (q) => q.eq("automationId", automationId)).collect();
    for (const r of runs) await ctx.db.delete(r._id);
    await ctx.db.delete(automationId);
  },
});

/** 现在跑一次（总结哪一天和定时跑一样；也可以指定日期补写） */
export const runNow = authedMutation({
  args: { automationId: v.id("automations"), date: v.optional(v.string()) },
  handler: async (ctx, { automationId, date }) => {
    const a = await own(ctx, automationId);
    if (date !== undefined && !DATE.test(date)) fail("INVALID_DATE");
    const now = Date.now();
    const runId = await ctx.db.insert("automationRuns", {
      automationId,
      ownerId: a.ownerId,
      trigger: "manual",
      date: date ?? summaryDate(a.config.day, a.timeZone, now),
      startedAt: now,
      code: "RUNNING",
    });
    await ctx.scheduler.runAfter(0, internal.automationRuns.execute, { runId });
    return runId;
  },
});
