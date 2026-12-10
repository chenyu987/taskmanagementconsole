import { cronJobs } from "convex/server";
import { internal } from "./_generated/api";

const crons = cronJobs();

// 自动任务的调度员：每分钟看一次有没有到点的（convex/automationRuns.ts）。具体几点跑在设置页「自动任务」里改
crons.interval("automations", { minutes: 1 }, internal.automationRuns.tick, {});

export default crons;
