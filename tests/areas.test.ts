import { describe, expect, test } from "vitest";
import { api } from "../convex/_generated/api";
import { SECRET, expectError, expectNoPrivateData, setup } from "./fixtures";

/** 领域选项的「⋯」菜单（改名、颜色、删除）和拖动排序（convex/areas.ts，LYC 2026-12-10） */
describe("领域选项", () => {
  test("改名、改颜色、恢复自动颜色；名字不能为空", async () => {
    const { lyc, ids } = await setup();
    const area = await lyc.mutation(api.nodes.create, { parentId: ids.teamRoot, title: "客服", type: "area" });
    await lyc.mutation(api.areas.update, { areaId: area, title: "  售后 ", color: "purple" });
    let opt = (await lyc.query(api.areas.options, {})).find((o) => o._id === area)!;
    expect(opt).toMatchObject({ title: "售后", color: "purple" });

    await lyc.mutation(api.areas.update, { areaId: area, color: null });
    opt = (await lyc.query(api.areas.options, {})).find((o) => o._id === area)!;
    expect(opt.color).toBeUndefined();

    await expectError(lyc.mutation(api.areas.update, { areaId: area, title: "  " }), "INVALID_NAME");
    await expectError(lyc.mutation(api.areas.update, { areaId: area, color: "rainbow" }), "INVALID_VALUE");
    // 改名记进变更记录
    const history = await lyc.query(api.activity.forNode, { nodeId: area });
    expect(JSON.stringify(history)).toContain("售后");
  });

  test("空间的根不算领域（LYC 2026-12-10）：不在选项里、不会推算出来、不能加、不能在这里改；以前设过的读的时候跳过", async () => {
    const { t, lyc, ids } = await setup();
    expect((await lyc.query(api.areas.options, {})).map((o) => o._id)).not.toContain(ids.teamRoot);
    // teamChild 直接挂在 EverHarvest 根下面：没有推算出的领域
    let row = (await lyc.query(api.tasks.list, {})).find((r) => r._id === ids.teamChild)!;
    expect(row.areas).toEqual([]);
    await expectError(lyc.mutation(api.areas.set, { nodeId: ids.teamChild, areaIds: [ids.teamRoot] }), "INVALID_AREA");
    await expectError(lyc.mutation(api.areas.update, { areaId: ids.teamRoot, color: "orange" }), "INVALID_AREA");
    // 以前设过空间根：读的时候跳过；再改领域时顺手去掉
    const ops = await lyc.mutation(api.nodes.create, { parentId: ids.teamRoot, title: "运营", type: "area" });
    await t.run((ctx) => ctx.db.patch(ids.teamChild as never, { areaIds: [ids.teamRoot] } as never));
    row = (await lyc.query(api.tasks.list, {})).find((r) => r._id === ids.teamChild)!;
    expect(row.areas).toEqual([]);
    await lyc.mutation(api.areas.set, { nodeId: ids.teamChild, areaIds: [ops] });
    expect((await t.run((ctx) => ctx.db.get(ids.teamChild as never))) as { areaIds: string[] }).toMatchObject({ areaIds: [ops] });
    await expectError(lyc.mutation(api.areas.update, { areaId: ids.teamChild, color: "red" }), "INVALID_AREA");
  });

  test("拖动排序：同一个空间的成员看到同一个顺序；不能把别的空间的领域排进来", async () => {
    const { lyc, cxuq, ids } = await setup();
    const a = await lyc.mutation(api.nodes.create, { parentId: ids.teamRoot, title: "A", type: "area" });
    const b = await lyc.mutation(api.nodes.create, { parentId: ids.teamRoot, title: "B", type: "area" });
    const team = async () => (await cxuq.query(api.areas.options, {})).filter((o) => o.workspaceId === ids.teamWs).map((o) => o._id);
    expect(await team()).toEqual([a, b]);

    await lyc.mutation(api.areas.reorder, { workspaceId: ids.teamWs, ids: [b, a] });
    expect(await team()).toEqual([b, a]);
    // 没排过的新领域排在最后
    const c = await lyc.mutation(api.nodes.create, { parentId: ids.teamRoot, title: "C", type: "area" });
    expect(await team()).toEqual([b, a, c]);

    const privateArea = await lyc.mutation(api.nodes.create, { parentId: ids.personalRoot, title: "健康", type: "area" });
    await expectError(lyc.mutation(api.areas.reorder, { workspaceId: ids.teamWs, ids: [privateArea, a] }), "CROSS_WORKSPACE");
  });

  test("删除领域（lift）：任务上的这个领域去掉，下面的任务上移一层不删；恢复后都回来", async () => {
    const { lyc, ids } = await setup();
    const area = await lyc.mutation(api.nodes.create, { parentId: ids.teamRoot, title: "客服", type: "area" });
    const kid = await lyc.mutation(api.nodes.create, { parentId: area, title: "回邮件", type: "task", status: "pending" });
    await lyc.mutation(api.areas.set, { nodeId: ids.teamChild, areaIds: [area] });

    const res = await lyc.mutation(api.nodes.remove, { nodeId: area, children: "lift" });
    expect(res.liftedIds).toEqual([kid]);
    expect((await lyc.query(api.areas.options, {})).some((o) => o._id === area)).toBe(false);
    const rows = await lyc.query(api.tasks.list, {});
    expect(rows.find((r) => r._id === ids.teamChild)!.areas).toEqual([]);
    expect(rows.find((r) => r._id === kid)).toBeDefined();

    await lyc.mutation(api.nodes.restore, { nodeId: area });
    await lyc.mutation(api.nodes.move, { nodeId: kid, parentId: area, afterId: null });
    const again = await lyc.query(api.tasks.list, {});
    expect(again.find((r) => r._id === ids.teamChild)!.areas.map((a) => a._id)).toEqual([area]);
    expect((await lyc.query(api.nodes.get, { nodeId: kid })).parentId).toBe(area);
  });

  test("每个空间有自己的领域：任务只能加自己空间的领域；以前留下的别的空间的领域可以留着、去掉", async () => {
    const { t, lyc, ids } = await setup();
    const privateArea = await lyc.mutation(api.nodes.create, { parentId: ids.personalRoot, title: "健康", type: "area" });
    const teamArea = await lyc.mutation(api.nodes.create, { parentId: ids.teamRoot, title: "客服", type: "area" });
    await expectError(lyc.mutation(api.areas.set, { nodeId: ids.teamChild, areaIds: [privateArea] }), "CROSS_WORKSPACE");
    await t.run((ctx) => ctx.db.patch(ids.teamChild as never, { areaIds: [privateArea] } as never));
    // 留着旧的、加上自己空间的
    await lyc.mutation(api.areas.set, { nodeId: ids.teamChild, areaIds: [privateArea, teamArea] });
    // 去掉旧的
    await lyc.mutation(api.areas.set, { nodeId: ids.teamChild, areaIds: [teamArea] });
    const row = (await lyc.query(api.tasks.list, {})).find((r) => r._id === ids.teamChild)!;
    expect(row.areas.map((a) => a._id)).toEqual([teamArea]);
  });

  test("cxuq 改不了、排不了私人领域，也看不到它的颜色和顺序", async () => {
    const { lyc, cxuq, ids } = await setup();
    const privateArea = await lyc.mutation(api.nodes.create, { parentId: ids.personalRoot, title: `健康 ${SECRET}`, type: "area" });
    await lyc.mutation(api.areas.update, { areaId: privateArea, color: "pink" });
    await lyc.mutation(api.areas.reorder, { workspaceId: ids.personalWs, ids: [privateArea] });

    await expectError(cxuq.mutation(api.areas.update, { areaId: privateArea, title: "x" }), "NOT_FOUND");
    await expectError(cxuq.mutation(api.areas.update, { areaId: privateArea, color: "red" }), "NOT_FOUND");
    await expectError(cxuq.mutation(api.areas.reorder, { workspaceId: ids.personalWs, ids: [] }), "NOT_FOUND");
    await expectError(cxuq.mutation(api.areas.reorder, { workspaceId: ids.teamWs, ids: [privateArea] }), "NOT_FOUND");
    expectNoPrivateData(await cxuq.query(api.areas.options, {}), [ids.personalWs, ids.personalRoot, privateArea]);
  });
});
