/**
 * 时间线（甘特图）的纯函数：日期换算、条的位置、拖动后的新日期、可见范围。
 * 日期一律是 "YYYY-MM-DD" 字符串，按 UTC 算天数（不受夏令时影响）。
 */

const DAY = 86_400_000;

function toUtc(date: string): number {
  const [y, m, d] = date.split("-").map(Number);
  return Date.UTC(y, m - 1, d);
}

function fromUtc(ms: number): string {
  const d = new Date(ms);
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}-${String(d.getUTCDate()).padStart(2, "0")}`;
}

/** b 比 a 晚几天（可以是负数） */
export function daysBetween(a: string, b: string): number {
  return Math.round((toUtc(b) - toUtc(a)) / DAY);
}

export function addDays(date: string, n: number): string {
  return fromUtc(toUtc(date) + n * DAY);
}

/** 星期几（0 = 星期日） */
export function weekday(date: string): number {
  return new Date(toUtc(date)).getUTCDay();
}

export type Bar = { start: string; end: string; /** 只有一个日期（只填了开始或截止） */ single: boolean };

/** 任务在时间线上的条：开始 → 截止；只填了一个就是一天；都没填 = 没排期（null） */
export function barOf(t: { startDate?: string; dueDate?: string }): Bar | null {
  const s = t.startDate ?? t.dueDate;
  const e = t.dueDate ?? t.startDate;
  if (!s || !e) return null;
  return s <= e ? { start: s, end: e, single: !t.startDate || !t.dueDate } : { start: e, end: s, single: false };
}

export type DragMode = "move" | "start" | "end";
export type DatePatch = { startDate?: string | null; dueDate?: string | null };

/**
 * 拖动之后的新日期：整条移动 = 开始和截止一起挪；拖左边 = 改开始；拖右边 = 改截止（不会拖到另一头的另一边）。
 * 只填了截止的任务整条移动时只改截止，拖左边会补上开始；只填了开始的同理。
 */
export function dragDates(t: { startDate?: string; dueDate?: string }, mode: DragMode, days: number): DatePatch {
  const bar = barOf(t);
  if (!bar || days === 0) return {};
  if (mode === "move") {
    const out: DatePatch = {};
    if (t.startDate) out.startDate = addDays(t.startDate, days);
    if (t.dueDate) out.dueDate = addDays(t.dueDate, days);
    return out;
  }
  if (mode === "start") {
    const start = addDays(bar.start, days);
    return { startDate: start <= bar.end ? start : bar.end, ...(t.dueDate ? {} : { dueDate: bar.end }) };
  }
  const end = addDays(bar.end, days);
  return { dueDate: end >= bar.start ? end : bar.start, ...(t.startDate ? {} : { startDate: bar.start }) };
}

/** 时间线画多宽：所有条和今天，前面留一周、后面留三周；没有任何条时以今天为中心 */
export function timelineRange(bars: readonly (Bar | null)[], today: string): { from: string; days: number } {
  let min = today;
  let max = today;
  for (const b of bars) {
    if (!b) continue;
    if (b.start < min) min = b.start;
    if (b.end > max) max = b.end;
  }
  const from = addDays(min, -7);
  return { from, days: daysBetween(from, addDays(max, 21)) + 1 };
}

/** 一条依赖：前置任务的截止晚于后续任务的开始 = 排期冲突（画成红线） */
export function depConflict(before: Bar, after: Bar): boolean {
  return before.end >= after.start;
}
