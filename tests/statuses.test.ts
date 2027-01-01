import { describe, expect, test } from "vitest";
import { api } from "../convex/_generated/api";
import { SECRET, expectError, expectNoPrivateData, setup } from "./fixtures";

/** 可以编辑的状态（convex/statuses.ts，LYC 2026-12-10） */
const BUILTIN = [
  { id: "backlog", base: "backlog" },
  { id: "pending", base: "pending" },
  { id: "in_progress", base: "in_progress" },
  { id: "blocked", base: "blocked" },
  { id: "done", base: "done" },
  { id: "cancelled", base: "cancelled" },
] as const;

const optionsOf = async (who: { query: (fn: typeof api.statuses.list, args: object) => Promise<unknown> }, ws: string) =>
  ((await who.query(api.statuses.list, {})) as { workspaceId: string; options: { id: string }[] }[]).find((x) => x.workspaceId === ws)?.options;

describe("可以编辑的状态", () => {
  test("默认是六个内置状态；加「待验证」挂在进行中上，空间成员都看得到", async () => {
    const { lyc, cxuq, ids } = await setup();
    expect((await optionsOf(lyc, ids.teamWs))!.map((o) => o.id)).toEqual(BUILTIN.map((b) => b.id));
    await lyc.mutation(api.statuses.save, {
      workspaceId: ids.teamWs,
      options: [...BUILTIN.slice(0, 3), { id: "s_verify", base: "in_progress", name: "待验证", color: "purple" }, ...BUILTIN.slice(3)],
    });
    expect((await optionsOf(cxuq, ids.teamWs))!.map((o) => o.id)).toEqual(["backlog", "pending", "in_progress", "s_verify", "blocked", "done", "cancelled"]);
  });

  test("任务选「待验证」：status 是进行中（开始时间照常），statusOption 记下；改回内置状态时去掉", async () => {
    const { lyc, ids } = await setup();
    await lyc.mutation(api.statuses.save, { workspaceId: ids.teamWs, options: [...BUILTIN, { id: "s_verify", base: "in_progress", name: "待验证" }] });
    await lyc.mutation(api.nodes.update, { nodeId: ids.teamChild, statusOption: "s_verify", today: "2026-12-10" });
    let row = (await lyc.query(api.tasks.list, {})).find((r) => r._id === ids.teamChild)!;
    expect(row).toMatchObject({ status: "in_progress", statusOption: "s_verify", startDate: "2026-12-10" });

    await lyc.mutation(api.nodes.update, { nodeId: ids.teamChild, status: "in_progress" });
    row = (await lyc.query(api.tasks.list, {})).find((r) => r._id === ids.teamChild)!;
    expect(row.status).toBe("in_progress");
    expect(row.statusOption).toBeUndefined();

    // 新建时直接带上；挂在完成上的算完成
    await lyc.mutation(api.statuses.save, { workspaceId: ids.teamWs, options: [...BUILTIN, { id: "s_shipped", base: "done", name: "已发布" }] });
    const id = await lyc.mutation(api.nodes.create, { parentId: ids.teamRoot, title: "上线", type: "task", statusOption: "s_shipped" });
    const created = (await lyc.query(api.tasks.list, {})).find((r) => r._id === id)!;
    expect(created.status).toBe("done");
    expect(created.completedAt).toBeDefined();
  });

  test("别的空间的、不存在的、内置的 id 都不能当 statusOption", async () => {
    const { lyc, ids } = await setup();
    await lyc.mutation(api.statuses.save, { workspaceId: ids.personalWs, options: [...BUILTIN, { id: "s_mine", base: "pending", name: "想想" }] });
    await expectError(lyc.mutation(api.nodes.update, { nodeId: ids.teamChild, statusOption: "s_mine" }), "INVALID_STATUS");
    await expectError(lyc.mutation(api.nodes.update, { nodeId: ids.teamChild, statusOption: "done" }), "INVALID_STATUS");
  });

  test("保存的规则：内置的不能少、base 不能改；每组至少留一个；新加的要有名字", async () => {
    const { lyc, ids } = await setup();
    const ws = ids.teamWs;
    await expectError(lyc.mutation(api.statuses.save, { workspaceId: ws, options: BUILTIN.slice(1) }), "INVALID_VALUE");
    await expectError(lyc.mutation(api.statuses.save, { workspaceId: ws, options: [{ id: "backlog", base: "done" }, ...BUILTIN.slice(1)] }), "INVALID_VALUE");
    await expectError(
      lyc.mutation(api.statuses.save, { workspaceId: ws, options: BUILTIN.map((b) => (b.id === "done" || b.id === "cancelled" ? { ...b, hidden: true } : b)) }),
      "LAST_STATUS",
    );
    await expectError(lyc.mutation(api.statuses.save, { workspaceId: ws, options: [...BUILTIN, { id: "s_x", base: "pending", name: " " }] }), "INVALID_NAME");
    await expectError(lyc.mutation(api.statuses.save, { workspaceId: ws, options: [...BUILTIN, { id: "s_x", base: "pending", name: "x", color: "rainbow" }] }), "INVALID_VALUE");
    // 内置的可以改名、隐藏（另一个同组的还在）
    await lyc.mutation(api.statuses.save, { workspaceId: ws, options: BUILTIN.map((b) => (b.id === "cancelled" ? { ...b, hidden: true } : b.id === "pending" ? { ...b, name: "待办" } : b)) });
    const opts = (await optionsOf(lyc, ws)) as { id: string; name?: string; hidden?: boolean }[];
    expect(opts.find((o) => o.id === "pending")!.name).toBe("待办");
    expect(opts.find((o) => o.id === "cancelled")!.hidden).toBe(true);
  });

  test("cxuq 看不到、改不了私人空间的状态，也不能用它", async () => {
    const { lyc, cxuq, ids } = await setup();
    await lyc.mutation(api.statuses.save, { workspaceId: ids.personalWs, options: [...BUILTIN, { id: "s_secret", base: "pending", name: `私事 ${SECRET}` }] });
    const list = await cxuq.query(api.statuses.list, {});
    expect(list.map((x) => x.workspaceId)).toEqual([ids.teamWs]);
    expectNoPrivateData(list, [ids.personalWs, ids.personalRoot]);
    await expectError(cxuq.mutation(api.statuses.save, { workspaceId: ids.personalWs, options: [...BUILTIN] }), "NOT_FOUND");
    await expectError(cxuq.mutation(api.nodes.update, { nodeId: ids.teamChild, statusOption: "s_secret" }), "INVALID_STATUS");
  });
});
