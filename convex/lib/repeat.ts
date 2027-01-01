import { addDays, isTimeZone, localDate, zonedTime } from "./schedule";

/**
 * 重复任务（LYC 2026-12-11）：在一周里的哪几天重置成「待开始」。纯函数，tests/repeat.test.ts。
 * 存成字符串 "1,3,5"（0 = 周日 … 6 = 周六，和 Date.getDay 一样），变更记录里好比较、好显示。
 */

/** 解析并规范化：去重、排序、只留 0–6；一天都没有 = null（不重复） */
export function normalizeRepeat(raw: string): string | null {
  const days = [...new Set(raw.split(",").filter((s) => s.trim() !== "").map((s) => Number(s.trim())))]
    .filter((d) => Number.isInteger(d) && d >= 0 && d <= 6)
    .sort((a, b) => a - b);
  return days.length > 0 ? days.join(",") : null;
}

export function repeatDays(repeat: string): number[] {
  return repeat.split(",").map(Number);
}

/** YYYY-MM-DD 是星期几（0 = 周日） */
export function weekday(date: string): number {
  return new Date(Date.UTC(+date.slice(0, 4), +date.slice(5, 7) - 1, +date.slice(8, 10))).getUTCDay();
}

/** now 之后下一个重复日的零点（这个时区）。设好时已经是那天的话从下一个重复日算起 */
export function nextRepeatAt(repeat: string, tz: string, now: number): number {
  const zone = isTimeZone(tz) ? tz : "UTC";
  const days = new Set(repeatDays(repeat));
  const today = localDate(now, zone);
  for (let i = 1; i <= 7; i++) {
    const date = addDays(today, i);
    if (days.has(weekday(date))) return zonedTime(date, 0, 0, zone);
  }
  // normalizeRepeat 之后不会走到这里
  return zonedTime(addDays(today, 7), 0, 0, zone);
}
