/**
 * 自动任务的时间计算（按 IANA 时区，比如 Asia/Shanghai、America/New_York），纯函数，tests/automations.test.ts。
 * Convex 运行环境里没有时区库，用 Intl.DateTimeFormat 算某个时刻在某个时区是几月几号几点。
 */

export function isTimeZone(tz: string): boolean {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

type Parts = { y: number; m: number; d: number; h: number; mi: number; s: number };

function zonedParts(ms: number, tz: string): Parts {
  const f = new Intl.DateTimeFormat("en-US", {
    timeZone: tz,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
  const get = (type: string) => Number(f.formatToParts(new Date(ms)).find((p) => p.type === type)!.value);
  return { y: get("year"), m: get("month"), d: get("day"), h: get("hour"), mi: get("minute"), s: get("second") };
}

const pad = (n: number) => String(n).padStart(2, "0");

/** 这个时刻在这个时区是哪一天（YYYY-MM-DD） */
export function localDate(ms: number, tz: string): string {
  const p = zonedParts(ms, tz);
  return `${p.y}-${pad(p.m)}-${pad(p.d)}`;
}

export function addDays(date: string, n: number): string {
  const t = Date.UTC(+date.slice(0, 4), +date.slice(5, 7) - 1, +date.slice(8, 10)) + n * 86_400_000;
  return new Date(t).toISOString().slice(0, 10);
}

/** 这个时区里 date 那天 hour:minute 是哪个时刻（毫秒）。夏令时跳过的时刻往后挪到存在的时刻 */
export function zonedTime(date: string, hour: number, minute: number, tz: string): number {
  const wall = Date.UTC(+date.slice(0, 4), +date.slice(5, 7) - 1, +date.slice(8, 10), hour, minute);
  let guess = wall;
  for (let i = 0; i < 3; i++) {
    const p = zonedParts(guess, tz);
    const shown = Date.UTC(p.y, p.m - 1, p.d, p.h, p.mi, p.s);
    const next = guess + (wall - shown);
    if (next === guess) break;
    guess = next;
  }
  return guess;
}

/** 这个时区里 date 那一天的范围 [开始, 结束) */
export function dayRange(date: string, tz: string): [number, number] {
  return [zonedTime(date, 0, 0, tz), zonedTime(addDays(date, 1), 0, 0, tz)];
}

/** now 之后下一次 hour:minute（这个时区）是什么时候 */
export function nextRunAt(hour: number, minute: number, tz: string, now: number): number {
  const today = localDate(now, tz);
  const t = zonedTime(today, hour, minute, tz);
  return t > now ? t : zonedTime(addDays(today, 1), hour, minute, tz);
}

/** 这次跑总结的是哪一天 */
export function summaryDate(day: "yesterday" | "today", tz: string, now: number): string {
  const today = localDate(now, tz);
  return day === "yesterday" ? addDays(today, -1) : today;
}
