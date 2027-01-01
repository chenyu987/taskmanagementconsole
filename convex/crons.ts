import { cronJobs } from "convex/server";
import { internal } from "./_generated/api";

const crons = cronJobs();

// 自动任务的调度员：每分钟看一次有没有到点的（convex/automationRuns.ts）。具体几点跑在设置页「自动任务」里改
crons.interval("automations", { minutes: 1 }, internal.automationRuns.tick, {});

// 每天收起完成超过 7 天的任务（convex/archive.ts，LYC 2026-12-11）。UTC 10:00 = 太平洋时间凌晨 2、3 点
crons.daily("archive done tasks", { hourUTC: 10, minuteUTC: 0 }, internal.archive.sweep, {});

// 重复任务：到了重复日把做完的改回「待开始」（convex/repeat.ts，LYC 2026-12-11）。各人的零点不同，所以每 15 分钟看一次
crons.interval("repeat tasks", { minutes: 15 }, internal.repeat.sweep, {});

export default crons;
