import { describe, expect, test } from "vitest";
import { api, internal } from "../convex/_generated/api";
import { applyPreset, PRESETS, type Task } from "../src/features/tasks/model";
import { applySavedView, showsArchived, type SavedView } from "../src/features/tasks/views";
import { statusDateEffects } from "../src/lib/statusDates";
import { setup } from "./fixtures";

const DAY = 86_400_000;
const NOW = Date.UTC(2026, 11, 11, 10);

/** 收起完成超过 7 天的任务（LYC 2026-12-11）：convex/archive.ts 的 cron + 任务表的视图 */
describe("收起完成超过 7 天的任务", () => {
  test("cron 只收起完成超过 7 天的 done 任务；重新打开就不再是收起的", async () => {
    const { t, lyc, ids } = await setup();
    await t.run(async (ctx) => {
      await ctx.db.patch(ids.teamChild, { status: "done", completedAt: NOW - 8 * DAY });
      await ctx.db.patch(ids.personalChild, { status: "done", completedAt: NOW - 3 * DAY });
    });
    expect(await t.mutation(internal.archive.sweep, { now: NOW })).toEqual({ archived: 1 });
    // 再跑一次不重复收
    expect(await t.mutation(internal.archive.sweep, { now: NOW })).toEqual({ archived: 0 });

    const rows = await lyc.query(api.tasks.list, {});
    expect(rows.find((r) => r._id === ids.teamChild)!.archived).toBe(true);
    expect(rows.find((r) => r._id === ids.personalChild)!.archived).toBe(false);

    await lyc.mutation(api.nodes.update, { nodeId: ids.teamChild, status: "in_progress" });
    const after = await lyc.query(api.tasks.list, {});
    expect(after.find((r) => r._id === ids.teamChild)!.archived).toBe(false);
  });

  test("「全部任务」不列收起的，「已完成」「待写日历」「日历」照常列出", () => {
    const tasks = [
      { _id: "a", workspaceId: "w", status: "done", archived: true, completedAt: 1, createdAt: 1, sortKey: "a" },
      { _id: "b", workspaceId: "w", status: "done", completedAt: 2, createdAt: 2, sortKey: "b" },
    ] as Task[];
    const ids = (id: string) => applyPreset(tasks, PRESETS.find((p) => p.id === id)!, null).map((r) => r._id).sort();
    expect(ids("all")).toEqual(["b"]);
    expect(ids("done")).toEqual(["a", "b"]);
    expect(ids("unlogged")).toEqual(["a", "b"]);
    expect(ids("calendar")).toEqual(["a", "b"]);

    const view = (rules: SavedView["filter"]["rules"]): SavedView => ({
      id: "v",
      name: "v",
      kind: "table",
      filter: { op: "and", rules },
      sort: [],
      group: "none",
    });
    const shown = (v: SavedView) => applySavedView(tasks, v, null, "2026-12-11").map((r) => r._id).sort();
    expect(shown(view([]))).toEqual(["b"]);
    expect(shown(view([{ field: "status", op: "is", value: "done" }]))).toEqual(["a", "b"]);
    expect(showsArchived({ op: "and", rules: [{ op: "or", rules: [{ field: "completed", op: "within", value: "last30" }] }] })).toBe(true);
    expect(showsArchived({ op: "and", rules: [{ field: "completed", op: "isEmpty" }] })).toBe(false);
  });

  test("乐观更新：离开完成就不再是收起的", () => {
    expect(statusDateEffects({ status: "done", archived: true }, { status: "pending" })).toHaveProperty("archived", undefined);
    expect(statusDateEffects({ status: "pending" }, { status: "done" }, 5)).not.toHaveProperty("archived");
  });
});
