import { describe, expect, test } from "vitest";
import { buildIcs, foldLine } from "../src/features/tasks/ics";

describe("导出日历文件（.ics）", () => {
  test("全天事件：完成那天开始、第二天结束；标题里的特殊字符转义", () => {
    const ics = buildIcs([{ uid: "abc", date: "2026-12-31", title: "开会; 写周报, 发给\\团队", description: "实际 2 小时\n第二行" }], new Date("2026-12-03T10:20:30.456Z"));
    expect(ics.startsWith("BEGIN:VCALENDAR\r\n")).toBe(true);
    expect(ics).toContain("DTSTART;VALUE=DATE:20261231\r\n");
    expect(ics).toContain("DTEND;VALUE=DATE:20270101\r\n");
    expect(ics).toContain("DTSTAMP:20261203T102030Z\r\n");
    expect(ics).toContain("SUMMARY:开会\\; 写周报\\, 发给\\\\团队\r\n");
    expect(ics).toContain("DESCRIPTION:实际 2 小时\\n第二行\r\n");
    expect(ics.trimEnd().endsWith("END:VCALENDAR")).toBe(true);
  });

  test("长行按字节折行，不拆开一个汉字", () => {
    const line = "SUMMARY:" + "雪".repeat(40);
    const folded = foldLine(line).split("\r\n");
    expect(folded.length).toBeGreaterThan(1);
    for (const part of folded) expect(new TextEncoder().encode(part).length).toBeLessThanOrEqual(75);
    expect(folded.map((p, i) => (i ? p.slice(1) : p)).join("")).toBe(line);
  });
});
