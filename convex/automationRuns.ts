import { v } from "convex/values";
import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import { internalAction, internalMutation, internalQuery } from "./_generated/server";
import { viewerForUserId } from "./lib/access";
import { logUpdate } from "./lib/activity";
import { composeAiSummary, geminiConfig, geminiSummary } from "./lib/aiSummary";
import { NO_ASSIGNEE, SOURCE, completedOn, ownerEmail, summarize } from "./lib/automation";
import { serviceAccount, upsertAllDayEvent } from "./lib/googleCalendar";
import { nextRunAt, summaryDate } from "./lib/schedule";

/**
 * 自动任务的执行（internal，前端调不到）。crons.ts 每分钟调一次 tick：找出到点的、打开着的自动任务，
 * 记一条运行、算好下次时间、交给 execute。execute 用主人的身份（viewerForUserId，和网页登录同一套成员资格）取数，
 * 所以只会总结主人能看到的空间。
 */

export const tick = internalMutation({
  args: {},
  handler: async (ctx) => {
    const now = Date.now();
    const due = await ctx.db
      .query("automations")
      .withIndex("by_due", (q) => q.eq("enabled", true).lte("nextRunAt", now))
      .take(20);
    for (const a of due) {
      await ctx.db.patch(a._id, { nextRunAt: nextRunAt(a.hour, a.minute, a.timeZone, now) });
      const runId = await ctx.db.insert("automationRuns", {
        automationId: a._id,
        ownerId: a.ownerId,
        trigger: "schedule",
        date: summaryDate(a.config.day, a.timeZone, now),
        startedAt: now,
        code: "RUNNING",
      });
      await ctx.scheduler.runAfter(0, internal.automationRuns.execute, { runId });
    }
  },
});

/** 这次运行要用的东西：自动任务、这天完成的任务、总结文字、同一天上次写的事件 id */
export const collect = internalQuery({
  args: { runId: v.id("automationRuns") },
  handler: async (ctx, { runId }): Promise<Job | null> => {
    const run = await ctx.db.get(runId);
    const a = run && (await ctx.db.get(run.automationId));
    if (!run || !a) return null;
    const viewer = await viewerForUserId(ctx, a.ownerId);
    const tasks = await completedOn(ctx, viewer, a, run.date);
    const earlier = await ctx.db
      .query("automationRuns")
      .withIndex("by_automation_date", (q) => q.eq("automationId", a._id).eq("date", run.date))
      .collect();
    const eventId = earlier
      .filter((r) => r.eventId)
      .sort((x, y) => y.startedAt - x.startedAt)[0]?.eventId;
    // 写进主人现在的登录邮箱的日历（就算设置里存的是改邮箱之前的地址，也不会写到别人那里）
    const calendarId = a.config.calendarId ? ((await ownerEmail(ctx, a.ownerId)) ?? undefined) : undefined;
    return {
      date: run.date,
      calendarId,
      taskIds: tasks.map((t) => t._id),
      eventId,
      prefix: a.config.titlePrefix,
      tasks: tasks.map((t) => ({ title: t.title, person: t.person })),
      ...summarize(a, tasks),
    };
  },
});

type Job = {
  date: string;
  calendarId?: string;
  taskIds: Id<"nodes">[];
  eventId?: string;
  prefix: string;
  tasks: { title: string; person: string | null }[];
  title: string;
  description: string;
};

export const finish = internalMutation({
  args: {
    runId: v.id("automationRuns"),
    code: v.string(),
    detail: v.optional(v.string()),
    taskIds: v.optional(v.array(v.id("nodes"))),
    eventId: v.optional(v.string()),
    title: v.optional(v.string()),
  },
  handler: async (ctx, { runId, code, detail, taskIds, eventId, title }) => {
    const run = await ctx.db.get(runId);
    if (!run) return;
    const now = Date.now();
    await ctx.db.patch(runId, { code, detail, eventId, title, taskCount: taskIds?.length ?? 0, finishedAt: now });
    const a = await ctx.db.get(run.automationId);
    if (a) await ctx.db.patch(a._id, { lastRun: { at: now, code } });
    // 写进日历了：把这些任务标成「已写入日历」，变更记录里记成 AI（自动任务）做的
    if (code === "OK" && taskIds?.length) {
      const viewer = { ...(await viewerForUserId(ctx, run.ownerId)), viaApi: true };
      for (const id of taskIds) {
        const n = (await ctx.db.get(id)) as Doc<"nodes"> | null;
        if (!n || n.logged || !viewer.workspaceIds.has(n.workspaceId)) continue;
        await ctx.db.patch(id, { logged: true, updatedAt: now });
        await logUpdate(ctx, viewer, n, { logged: true }, now);
      }
    }
  },
});

export const execute = internalAction({
  args: { runId: v.id("automationRuns") },
  handler: async (ctx, { runId }): Promise<void> => {
    const done = async (r: { code: string; detail?: string; taskIds?: Id<"nodes">[]; eventId?: string; title?: string }): Promise<void> => {
      await ctx.runMutation(internal.automationRuns.finish, { runId, ...r });
    };
    try {
      const collected: Job | null = await ctx.runQuery(internal.automationRuns.collect, { runId });
      if (!collected) return;
      if (collected.taskIds.length === 0) return await done({ code: "NO_TASKS" });
      // 配了 GEMINI_API_KEY 就让 Gemini 写一句话总结；失败了用截短的标题，照样写日历（detail 里记下原因）
      let job = collected;
      let aiNote: string | undefined;
      const gemini = geminiConfig();
      if (gemini) {
        try {
          const ai = await geminiSummary(gemini, job.tasks, NO_ASSIGNEE);
          job = { ...job, ...composeAiSummary(ai, job.tasks, { prefix: job.prefix, noAssignee: NO_ASSIGNEE, source: SOURCE }) };
        } catch (e) {
          aiNote = `AI_FALLBACK: ${String(e).slice(0, 400)}`;
        }
      }
      const sa = serviceAccount();
      if (!sa || !job.calendarId) return await done({ code: "NO_CALENDAR", title: job.title, taskIds: [] });
      try {
        const eventId = await upsertAllDayEvent(sa, job.calendarId, job.eventId, job);
        await done({ code: "OK", detail: aiNote, taskIds: job.taskIds, eventId, title: job.title });
      } catch (e) {
        await done({ code: "CALENDAR_ERROR", detail: String(e).slice(0, 500), title: job.title });
      }
    } catch (e) {
      await done({ code: "ERROR", detail: String(e).slice(0, 500) });
    }
  },
});
