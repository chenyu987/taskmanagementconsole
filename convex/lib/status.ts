import type { Doc } from "../_generated/dataModel";

type Status = NonNullable<Doc<"nodes">["status"]>;

export type StatusPatch = {
  status: Status | undefined;
  startedAt: number | undefined;
  completedAt: number | undefined;
  /** 离开 done 时清掉「已收起」（convex/archive.ts），重新打开的任务回到「全部任务」 */
  archivedAt?: undefined;
};

/**
 * 状态变化时自动维护 startedAt / completedAt。所有改状态的入口都必须用它，客户端不能直接写这两个字段。
 * - 变成 in_progress：写 startedAt；已有则保留第一次的值
 * - 变成 done：写 completedAt
 * - 不再是 done：清空 completedAt 和 archivedAt
 */
export function applyStatusChange(
  prev: Pick<Doc<"nodes">, "status" | "startedAt" | "completedAt">,
  next: Status | undefined,
  now: number,
): StatusPatch {
  let startedAt = prev.startedAt;
  let completedAt = prev.completedAt;
  if (next === "in_progress" && startedAt === undefined) startedAt = now;
  if (next === "done") {
    if (prev.status !== "done" || completedAt === undefined) completedAt = now;
  } else {
    completedAt = undefined;
  }
  return { status: next, startedAt, completedAt, ...(next !== "done" ? { archivedAt: undefined } : {}) };
}

/** 服务器上的「今天」（UTC），只在客户端没传本地日期时兜底用 */
export function utcToday(now: number): string {
  return new Date(now).toISOString().slice(0, 10);
}

/**
 * 变成「进行中」时，开始日期还空着就填成今天（LYC 2026-12-10）。
 * 只在状态真的变成 in_progress 时填；已经有开始日期、或这次同时改了开始日期，都不动。
 * today 是用户本地的日期（前端传 YYYY-MM-DD），没传就用 UTC 的今天。
 */
export function autoStartDate(
  prev: { status?: Status; startDate?: string },
  next: Status | undefined,
  startDateArg: string | null | undefined,
  today: string,
): string | undefined {
  if (next !== "in_progress" || prev.status === "in_progress") return undefined;
  if (prev.startDate || startDateArg !== undefined) return undefined;
  return today;
}
