import { describe, expect, test } from "vitest";
import { api, internal } from "../convex/_generated/api";
import { nextRepeatAt, normalizeRepeat, weekday } from "../convex/lib/repeat";
import { formatRepeat, parseRepeat, repeatKind } from "../src/features/tasks/repeat";
import { setup } from "./fixtures";

/** 重复任务（LYC 2026-12-11）：周几重置成「待开始」 */
describe("重复任务", () => {
  test("规范化和下一次重置时间", () => {
    expect(normalizeRepeat("5,1,3,3,9")).toBe("1,3,5");
    expect(normalizeRepeat("")).toBeNull();
    expect(weekday("2026-12-11")).toBe(5); // 周五
    // 周五上海下午 → 下一个周一（12-14）上海零点
    const fri = Date.UTC(2026, 11, 11, 7);
    expect(nextRepeatAt("1", "Asia/Shanghai", fri)).toBe(Date.UTC(2026, 11, 13, 16));
    // 当天是重复日也从下一个算起
    expect(nextRepeatAt("5", "UTC", fri)).toBe(Date.UTC(2026, 11, 18));
    expect(nextRepeatAt("0,1,2,3,4,5,6", "America/Los_Angeles", fri)).toBe(Date.UTC(2026, 11, 11, 8)); // 洛杉矶还是周四晚上，下一个零点是周五
  });

  test("显示：每天 / 工作日 / 每周一、三、五", () => {
    expect(repeatKind("0,1,2,3,4,5,6")).toBe("daily");
    expect(repeatKind("5,4,3,2,1")).toBe("weekdays");
    expect(repeatKind("6,0")).toBe("weekend");
    expect(repeatKind("0,1,3")).toBe("days");
    expect(repeatKind(undefined)).toBeNull();
    expect(formatRepeat([3, 1, 3])).toBe("1,3");
    expect(parseRepeat("1,x,3")).toEqual([1, 3]);
  });

  test("设了重复的任务到了那天：做完的改回待开始，没做完的不动；取消重复就不再重置", async () => {
    const { t, lyc, ids } = await setup();
    const fri = Date.UTC(2026, 11, 11, 7);
    await lyc.mutation(api.nodes.update, { nodeId: ids.teamChild, status: "done", repeat: "1,5", repeatTz: "UTC" });
    await lyc.mutation(api.nodes.update, { nodeId: ids.personalChild, status: "in_progress", repeat: "1", repeatTz: "UTC" });
    // 让两条都已经到点
    await t.run(async (ctx) => {
      await ctx.db.patch(ids.teamChild, { repeatNextAt: fri - 1, dueDate: "2026-12-01" });
      await ctx.db.patch(ids.personalChild, { repeatNextAt: fri - 1 });
    });
    expect(await t.mutation(internal.repeat.sweep, { now: fri })).toEqual({ reset: 1 });

    const rows = await lyc.query(api.tasks.list, {});
    const team = rows.find((r) => r._id === ids.teamChild)!;
    expect(team.status).toBe("pending");
    expect(team.completedAt).toBeUndefined();
    expect(team.startDate).toBe("2026-12-11");
    expect(team.dueDate).toBeUndefined();
    expect(team.repeat).toBe("1,5");
    expect(rows.find((r) => r._id === ids.personalChild)!.status).toBe("in_progress");

    // 下一次排到了下周一（UTC 零点），再跑不会重复重置
    const node = await t.run((ctx) => ctx.db.get(ids.teamChild));
    expect(node!.repeatNextAt).toBe(Date.UTC(2026, 11, 14));
    expect(await t.mutation(internal.repeat.sweep, { now: fri })).toEqual({ reset: 0 });

    // 变更记录里记成 AI
    const log = await lyc.query(api.activity.forNode, { nodeId: ids.teamChild });
    expect(JSON.stringify(log)).toContain("pending");

    await lyc.mutation(api.nodes.update, { nodeId: ids.teamChild, repeat: null });
    const cleared = await t.run((ctx) => ctx.db.get(ids.teamChild));
    expect(cleared!.repeat).toBeUndefined();
    expect(cleared!.repeatNextAt).toBeUndefined();
  });

  test("cxuq 不能给私人任务设重复", async () => {
    const { cxuq, ids } = await setup();
    await expect(cxuq.mutation(api.nodes.update, { nodeId: ids.personalChild, repeat: "1" })).rejects.toThrow(/NOT_FOUND/);
  });
});
