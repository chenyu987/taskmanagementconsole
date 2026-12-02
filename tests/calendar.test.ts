import { describe, expect, test } from "vitest";
import { byDay, calendarDay, monthGrid, moveToDay, shiftMonth } from "../src/features/tasks/calendarDates";

describe("日历视图", () => {
  test("任务放在截止日，没有截止放在开始日，都没有 = 没排期", () => {
    expect(calendarDay({ startDate: "2026-12-01", dueDate: "2026-12-05" })).toBe("2026-12-05");
    expect(calendarDay({ startDate: "2026-12-01" })).toBe("2026-12-01");
    expect(calendarDay({})).toBeNull();
    const { days, unscheduled } = byDay([{ dueDate: "2026-12-05" }, {}, { startDate: "2026-12-05" }]);
    expect(days.get("2026-12-05")).toHaveLength(2);
    expect(unscheduled).toHaveLength(1);
  });

  test("月份格子从星期一开始、到星期日结束；翻月跨年", () => {
    const g = monthGrid("2026-12");
    expect(g[0]).toBe("2026-11-30");
    expect(g.at(-1)).toBe("2027-01-03");
    expect(g.length % 7).toBe(0);
    expect(monthGrid("2026-02")[0]).toBe("2026-01-26");
    expect(shiftMonth("2026-12", 1)).toBe("2027-01");
    expect(shiftMonth("2026-01", -1)).toBe("2025-12");
    expect(shiftMonth("2026-05", -17)).toBe("2024-12");
  });

  test("拖到另一天：开始和截止一起挪；没排期的排成那天截止", () => {
    expect(moveToDay({ startDate: "2026-12-01", dueDate: "2026-12-05" }, "2026-12-08")).toEqual({ startDate: "2026-12-04", dueDate: "2026-12-08" });
    expect(moveToDay({ startDate: "2026-12-01" }, "2026-12-03")).toEqual({ startDate: "2026-12-03" });
    expect(moveToDay({}, "2026-12-03")).toEqual({ dueDate: "2026-12-03" });
    expect(moveToDay({ dueDate: "2026-12-03" }, "2026-12-03")).toEqual({});
  });
});
