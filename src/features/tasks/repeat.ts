/**
 * 重复任务的值（LYC 2026-12-11）："1,3,5"（0 = 周日，和 convex/lib/repeat.ts 一样）。纯函数，tests/repeat.test.ts。
 * 显示时星期一排第一（和日历视图一样）。
 */

/** 星期一到星期日（0 = 周日放最后） */
export const WEEK: readonly number[] = [1, 2, 3, 4, 5, 6, 0];

export function parseRepeat(repeat: string | undefined): number[] {
  if (!repeat) return [];
  return repeat
    .split(",")
    .filter((s) => s.trim() !== "")
    .map(Number)
    .filter((d) => Number.isInteger(d) && d >= 0 && d <= 6);
}

/** 存的值：排好序、去重；一天都没有 = null（不重复） */
export function formatRepeat(days: readonly number[]): string | null {
  const s = [...new Set(days)].sort((a, b) => a - b);
  return s.length > 0 ? s.join(",") : null;
}

/** 有名字的几种：每天、工作日、周末；别的按星期列出 */
export function repeatKind(repeat: string | undefined): "daily" | "weekdays" | "weekend" | "days" | null {
  const key = formatRepeat(parseRepeat(repeat));
  if (!key) return null;
  if (key === "0,1,2,3,4,5,6") return "daily";
  if (key === "1,2,3,4,5") return "weekdays";
  if (key === "0,6") return "weekend";
  return "days";
}
