import { describe, expect, test } from "vitest";
import { api } from "../convex/_generated/api";
import { defaultLayout, hiddenColumns, normalizeLayouts } from "../src/features/tasks/layout";
import { PRESETS, type Task } from "../src/features/tasks/model";
import { setup } from "./fixtures";

/** 已写入日历（Notion 的 Logged，阶段 6）：字段、「待写日历」视图、默认隐藏的列 */
describe("已写入日历（logged）", () => {
  test("nodes.update 能改 logged，任务表读得到，变更记录里有", async () => {
    const { lyc, ids } = await setup();
    await lyc.mutation(api.nodes.update, { nodeId: ids.teamChild, status: "done" });
    await lyc.mutation(api.nodes.update, { nodeId: ids.teamChild, logged: true });
    const row = (await lyc.query(api.tasks.list, {})).find((r) => r._id === ids.teamChild)!;
    expect(row.logged).toBe(true);
    const log = await lyc.query(api.activity.forNode, { nodeId: ids.teamChild });
    expect(JSON.stringify(log)).toContain("logged");
  });

  test("「待写日历」= 做完了还没写进日历的", () => {
    const p = PRESETS.find((x) => x.id === "unlogged")!;
    const env = { today: "2026-12-03", me: "u" };
    const t = (extra: Partial<Task>) => ({ status: "done", ...extra }) as Task;
    expect(p.filter(t({}), env)).toBe(true);
    expect(p.filter(t({ logged: true }), env)).toBe(false);
    expect(p.filter(t({ status: "in_progress" }), env)).toBe(false);
  });

  test("「已写入日历」列默认隐藏，只有「待写日历」默认显示；打开过的视图记在 shown 里", () => {
    expect(hiddenColumns({})).toEqual(["logged"]);
    expect(hiddenColumns({ shown: ["logged"] })).toEqual([]);
    expect(hiddenColumns({ shown: ["logged"], hidden: ["logged"] })).toEqual(["logged"]);
    const u = defaultLayout("unlogged");
    expect(hiddenColumns(u)).not.toContain("logged");
    expect(hiddenColumns(u)).toContain("deps");
    expect(u.order).toEqual(["title", "assignee", "area", "actual", "done", "logged"]);
    expect(defaultLayout("all")).toEqual({});
    // shown 只认默认隐藏的列
    expect(normalizeLayouts({ all: { shown: ["logged", "status", 3] } })).toEqual({ all: { shown: ["logged"] } });
  });
});
