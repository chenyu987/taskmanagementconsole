import { describe, expect, test } from "vitest";
import { api } from "../convex/_generated/api";
import { CXUQ, LYC, setup } from "./fixtures";

const TODAY = "2026-12-01";
const args = { today: TODAY, dayStart: 0 };

describe("today.get", () => {
  test("逾期 / 今天要做 / 今天完成 / 进行中的项目，跨空间合并", async () => {
    const { lyc, cxuq, ids } = await setup();
    const make = (parentId: typeof ids.teamRoot, title: string, extra: Record<string, unknown> = {}) =>
      lyc.mutation(api.nodes.create, { parentId, title, type: "task", status: "pending", ...extra });

    const project = await lyc.mutation(api.nodes.create, { parentId: ids.teamRoot, title: "雪季上架", type: "project" });
    const late = await make(project, "逾期的", { assigneeId: LYC.subject });
    await lyc.mutation(api.nodes.update, { nodeId: late, dueDate: "2026-11-28" });
    const dueToday = await make(project, "今天到期");
    await lyc.mutation(api.nodes.update, { nodeId: dueToday, dueDate: TODAY });
    const started = await make(ids.personalChild, "开始日已到");
    await lyc.mutation(api.nodes.update, { nodeId: started, startDate: "2026-11-30", dueDate: "2026-12-05" });
    const future = await make(ids.personalChild, "下周才开始");
    await lyc.mutation(api.nodes.update, { nodeId: future, startDate: "2026-12-07", dueDate: "2026-12-09" });
    const active = await make(ids.personalChild, "进行中", { status: "in_progress" });
    const finished = await make(project, "已完成", { status: "done" });
    const others = await make(project, "cxuq 的", { assigneeId: CXUQ.subject });
    await lyc.mutation(api.nodes.update, { nodeId: others, dueDate: TODAY });
    await lyc.mutation(api.nodes.create, { parentId: ids.personalRoot, title: "身体和家人优先", type: "vision" });

    const r = await lyc.query(api.today.get, args);
    expect(r.overdue.map((t) => t._id)).toEqual([late]);
    const todayIds = r.today.map((t) => t._id);
    expect(new Set(todayIds)).toEqual(new Set([dueToday, started, active, finished]));
    // 完成的排在最后
    expect(todayIds.at(-1)).toBe(finished);
    expect(r.today.find((t) => t._id === dueToday)!.crumbs).toEqual(["雪季上架"]);
    expect(r.projects.map((p) => p._id)).toEqual([project]);
    expect(r.projects[0]).toMatchObject({ done: 1 });
    expect(r.vision).toBe("身体和家人优先");

    // cxuq：只有 EverHarvest；指派给 LYC 的不算他的
    const c = await cxuq.query(api.today.get, args);
    expect(c.overdue).toEqual([]);
    expect(new Set(c.today.map((t) => t._id))).toEqual(new Set([dueToday, finished, others]));
  });

  test("删除的任务不出现；今天之前完成的不算今天完成", async () => {
    const { lyc, ids } = await setup();
    const a = await lyc.mutation(api.nodes.create, { parentId: ids.teamRoot, title: "A", type: "task", status: "done" });
    const b = await lyc.mutation(api.nodes.create, { parentId: ids.teamRoot, title: "B", type: "task", status: "in_progress" });
    await lyc.mutation(api.nodes.remove, { nodeId: b });
    expect((await lyc.query(api.today.get, args)).today.map((t) => t._id)).toEqual([a]);
    const r = await lyc.query(api.today.get, { today: TODAY, dayStart: Date.now() + 60_000 });
    expect(r.today).toEqual([]);
  });

  test("日期格式错误被拒", async () => {
    const { lyc } = await setup();
    await expect(lyc.query(api.today.get, { today: "12/01", dayStart: 0 })).rejects.toThrow(/INVALID_DATE/);
  });
});
