import { todayString } from "../features/tasks/model";

/**
 * 改状态时日期跟着变（规则和 convex/lib/status.ts 一致，LYC 2026-12-10）：
 * - 变成进行中、开始日期还空着 → 开始日期 = 今天
 * - 变成完成 → 完成日期 = 现在；离开完成 → 清空完成日期，也不再是「已收起」
 * 服务器按用户本地的「今天」填开始日期，所以发 nodes.update / nodes.create 时用 withToday 带上本地日期。
 */
export function withToday<P extends object>(patch: P, now = new Date()): P & { today?: string } {
  return (patch as { status?: unknown }).status === "in_progress" ? { ...patch, today: todayString(now) } : patch;
}

type Row = { status?: string; startDate?: string; completedAt?: number; archived?: boolean };

/** 乐观更新用：这次改动套到一行上之后，开始日期 / 完成日期应该是什么（只返回要变的字段） */
export function statusDateEffects(
  row: Row,
  patch: { status?: string | null; startDate?: string | null; today?: string },
  now = Date.now(),
): Partial<Pick<Row, "startDate" | "completedAt" | "archived">> {
  if (patch.status === undefined) return {};
  const next = patch.status ?? undefined;
  if (next === row.status) return {};
  const out: Partial<Pick<Row, "startDate" | "completedAt" | "archived">> = {};
  if (next === "in_progress" && !row.startDate && patch.startDate === undefined) {
    out.startDate = patch.today ?? todayString(new Date(now));
  }
  out.completedAt = next === "done" ? now : undefined;
  // 离开完成 = 不再是「已收起」（convex/lib/status.ts 同样清掉 archivedAt）
  if (next !== "done") out.archived = undefined;
  return out;
}
