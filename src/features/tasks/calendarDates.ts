import { addDays, daysBetween, dragDates, weekday, type DatePatch } from "./timelineDates";

/**
 * 日历视图（阶段 6，LYC 2026-12-03）的纯函数。日期是 "YYYY-MM-DD"，月份是 "YYYY-MM"，一周从星期一开始。
 * 任务放在截止日那一格；没有截止日放在开始日；都没有 = 没排期（列在日历旁边，拖进某一天就排上）。
 */

/** 任务在日历上的那一天 */
export function calendarDay(t: { startDate?: string; dueDate?: string }): string | null {
  return t.dueDate ?? t.startDate ?? null;
}

export const monthOf = (date: string) => date.slice(0, 7);

/** 前后翻 n 个月 */
export function shiftMonth(month: string, n: number): string {
  const [y, m] = month.split("-").map(Number);
  const i = y * 12 + (m - 1) + n;
  return `${Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, "0")}`;
}

/** 这个月的格子：从包含 1 号的那个星期一开始，到包含月底的那个星期日为止（4–6 周） */
export function monthGrid(month: string): string[] {
  const first = `${month}-01`;
  const start = addDays(first, -((weekday(first) + 6) % 7));
  const last = addDays(`${shiftMonth(month, 1)}-01`, -1);
  const end = addDays(last, (7 - weekday(last)) % 7);
  return Array.from({ length: daysBetween(start, end) + 1 }, (_, i) => addDays(start, i));
}

/** 拖到另一天之后的新日期：有日期的整体平移（开始和截止一起挪，工期不变）；没排期的排成那一天截止 */
export function moveToDay(t: { startDate?: string; dueDate?: string }, day: string): DatePatch {
  const cur = calendarDay(t);
  if (!cur) return { dueDate: day };
  return dragDates(t, "move", daysBetween(cur, day));
}

/** 按天分组（同一天里保持传进来的顺序） */
export function byDay<T extends { startDate?: string; dueDate?: string }>(tasks: readonly T[]): { days: Map<string, T[]>; unscheduled: T[] } {
  const days = new Map<string, T[]>();
  const unscheduled: T[] = [];
  for (const t of tasks) {
    const d = calendarDay(t);
    if (!d) unscheduled.push(t);
    else days.set(d, [...(days.get(d) ?? []), t]);
  }
  return { days, unscheduled };
}
