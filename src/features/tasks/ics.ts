import { addDays } from "./timelineDates";

/**
 * 导出日历文件（.ics，阶段 6）：「待写日历」里做完的任务导成全天事件（完成那天），导进 Google Calendar 等任何日历，
 * 再一键标成「已写入日历」。不接 Google 的授权（不依赖第三方登录，见 CLAUDE.md 的关键决定），文件在浏览器里生成。
 */
export type IcsEvent = { uid: string; date: string; title: string; description?: string };

function escapeText(s: string): string {
  return s.replace(/[\\;,]/g, (c) => "\\" + c).replace(/\r?\n/g, "\\n");
}

/** RFC 5545：每行最多 75 个字节，超过的折到下一行（下一行以空格开头），不把一个字拆开 */
export function foldLine(line: string): string {
  const enc = new TextEncoder();
  const out: string[] = [];
  let cur = "";
  let bytes = 0;
  for (const ch of line) {
    const n = enc.encode(ch).length;
    const limit = out.length === 0 ? 75 : 74;
    if (bytes + n > limit) {
      out.push(cur);
      cur = "";
      bytes = 0;
    }
    cur += ch;
    bytes += n;
  }
  out.push(cur);
  return out.join("\r\n ");
}

const compact = (date: string) => date.replace(/-/g, "");

export function buildIcs(events: readonly IcsEvent[], now: Date): string {
  const stamp = now.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
  const lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//TaskTree//Tasks//EN", "CALSCALE:GREGORIAN"];
  for (const e of events) {
    lines.push(
      "BEGIN:VEVENT",
      `UID:${e.uid}@tasktree`,
      `DTSTAMP:${stamp}`,
      `DTSTART;VALUE=DATE:${compact(e.date)}`,
      `DTEND;VALUE=DATE:${compact(addDays(e.date, 1))}`,
      `SUMMARY:${escapeText(e.title)}`,
      ...(e.description ? [`DESCRIPTION:${escapeText(e.description)}`] : []),
      "END:VEVENT",
    );
  }
  lines.push("END:VCALENDAR");
  return lines.map(foldLine).join("\r\n") + "\r\n";
}
