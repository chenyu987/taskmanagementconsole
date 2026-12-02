import { describe, expect, test } from "vitest";
import { addDays, barOf, daysBetween, depConflict, dragDates, timelineRange, weekday } from "../src/features/tasks/timelineDates";

describe("时间线（甘特图）", () => {
  test("日期换算：跨月、跨年、夏令时都按整天算", () => {
    expect(daysBetween("2026-12-30", "2027-01-02")).toBe(3);
    expect(daysBetween("2026-03-07", "2026-03-09")).toBe(2);
    expect(addDays("2026-02-27", 2)).toBe("2026-03-01");
    expect(addDays("2026-01-01", -1)).toBe("2025-12-31");
    expect(weekday("2026-12-03")).toBe(4);
  });

  test("条：开始 → 截止；只有一个日期就是一天；反着填的会对调；没日期 = 没排期", () => {
    expect(barOf({ startDate: "2026-12-01", dueDate: "2026-12-05" })).toEqual({ start: "2026-12-01", end: "2026-12-05", single: false });
    expect(barOf({ dueDate: "2026-12-05" })).toEqual({ start: "2026-12-05", end: "2026-12-05", single: true });
    expect(barOf({ startDate: "2026-12-09", dueDate: "2026-12-05" })).toMatchObject({ start: "2026-12-05", end: "2026-12-09" });
    expect(barOf({})).toBeNull();
  });

  test("拖动：整条移动两头一起挪；拖一边只改那一边，不越过另一头", () => {
    const t = { startDate: "2026-12-01", dueDate: "2026-12-05" };
    expect(dragDates(t, "move", 3)).toEqual({ startDate: "2026-12-04", dueDate: "2026-12-08" });
    expect(dragDates(t, "start", 2)).toEqual({ startDate: "2026-12-03" });
    expect(dragDates(t, "start", 9)).toEqual({ startDate: "2026-12-05" });
    expect(dragDates(t, "end", -10)).toEqual({ dueDate: "2026-12-01" });
    expect(dragDates(t, "move", 0)).toEqual({});
    // 只有截止：整条移动只改截止；拖左边补上开始
    expect(dragDates({ dueDate: "2026-12-05" }, "move", -1)).toEqual({ dueDate: "2026-12-04" });
    expect(dragDates({ dueDate: "2026-12-05" }, "start", -2)).toEqual({ startDate: "2026-12-03" });
    expect(dragDates({ startDate: "2026-12-05" }, "end", 2)).toEqual({ dueDate: "2026-12-07" });
  });

  test("范围：包含所有条和今天，前留一周后留三周", () => {
    const r = timelineRange([barOf({ startDate: "2026-11-20", dueDate: "2026-12-10" }), null], "2026-12-03");
    expect(r.from).toBe("2026-11-13");
    expect(addDays(r.from, r.days - 1)).toBe("2026-12-31");
    expect(timelineRange([], "2026-12-03").from).toBe("2026-11-26");
  });

  test("依赖冲突：前置任务截止不早于后续任务开始", () => {
    const a = barOf({ startDate: "2026-12-01", dueDate: "2026-12-05" })!;
    expect(depConflict(a, barOf({ startDate: "2026-12-06", dueDate: "2026-12-08" })!)).toBe(false);
    expect(depConflict(a, barOf({ startDate: "2026-12-05", dueDate: "2026-12-08" })!)).toBe(true);
  });
});
