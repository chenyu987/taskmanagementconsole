import { describe, expect, test } from "vitest";
import { autoStartDate } from "../convex/lib/status";
import { statusDateEffects, withToday } from "../src/lib/statusDates";

// LYC 2026-12-10：标成进行中时开始日期空着就填今天；标成完成就记完成那天
describe("autoStartDate（服务端）", () => {
  test("变成进行中、开始日期空着 → 填今天", () => {
    expect(autoStartDate({ status: "pending" }, "in_progress", undefined, "2026-12-10")).toBe("2026-12-10");
    expect(autoStartDate({}, "in_progress", undefined, "2026-12-10")).toBe("2026-12-10");
  });
  test("已经有开始日期、这次同时改了开始日期、本来就是进行中、变成别的状态 → 不动", () => {
    expect(autoStartDate({ status: "pending", startDate: "2026-11-01" }, "in_progress", undefined, "2026-12-10")).toBeUndefined();
    expect(autoStartDate({ status: "pending" }, "in_progress", "2026-12-01", "2026-12-10")).toBeUndefined();
    expect(autoStartDate({ status: "pending" }, "in_progress", null, "2026-12-10")).toBeUndefined();
    expect(autoStartDate({ status: "in_progress" }, "in_progress", undefined, "2026-12-10")).toBeUndefined();
    expect(autoStartDate({ status: "pending" }, "done", undefined, "2026-12-10")).toBeUndefined();
  });
});

describe("前端：withToday / statusDateEffects", () => {
  const now = new Date(2026, 11, 10, 23, 30); // 本地时间 12 月 10 日晚上
  test("只有改成进行中才带本地日期", () => {
    expect(withToday({ nodeId: "a", status: "in_progress" }, now)).toEqual({ nodeId: "a", status: "in_progress", today: "2026-12-10" });
    expect(withToday({ nodeId: "a", status: "done" }, now)).toEqual({ nodeId: "a", status: "done" });
  });
  test("乐观更新：开始日期、完成日期跟服务器规则一致", () => {
    const t = now.getTime();
    expect(statusDateEffects({ status: "pending" }, { status: "in_progress", today: "2026-12-10" }, t)).toEqual({ startDate: "2026-12-10", completedAt: undefined });
    expect(statusDateEffects({ status: "pending", startDate: "2026-11-01" }, { status: "in_progress" }, t)).toEqual({ completedAt: undefined });
    expect(statusDateEffects({ status: "in_progress" }, { status: "done" }, t)).toEqual({ completedAt: t });
    expect(statusDateEffects({ status: "done", completedAt: 1 }, { status: "pending" }, t)).toEqual({ completedAt: undefined });
    expect(statusDateEffects({ status: "done", completedAt: 1 }, { title: "x" } as never, t)).toEqual({});
  });
});
