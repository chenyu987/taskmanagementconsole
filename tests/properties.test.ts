import { describe, expect, test } from "vitest";
import { api } from "../convex/_generated/api";
import { CXUQ, LYC, setup } from "./fixtures";

describe("自定义属性（convex/properties.ts）", () => {
  test("建、改名、加选项、填值、复制（连值）、删除和撤销", async () => {
    const { lyc, ids } = await setup();
    await lyc.mutation(api.nodes.update, { nodeId: ids.teamChild, status: "pending" });
    const where = await lyc.mutation(api.properties.create, { workspaceId: ids.teamWs, name: "地点", type: "select" });
    await lyc.mutation(api.properties.update, {
      propertyId: where,
      name: "城市",
      options: [
        { id: "van", name: "温哥华" },
        { id: "sea", name: "西雅图" },
      ],
    });
    await lyc.mutation(api.properties.setValue, { nodeId: ids.teamChild, propertyId: where, value: "van" });
    const row = async () => (await lyc.query(api.tasks.list, {})).find((r) => r._id === ids.teamChild)!;
    expect((await row()).props[where]).toBe("van");
    await expect(lyc.mutation(api.properties.setValue, { nodeId: ids.teamChild, propertyId: where, value: "nope" })).rejects.toThrow(/INVALID_VALUE/);

    const copy = await lyc.mutation(api.properties.duplicate, { propertyId: where, name: "城市 副本" });
    expect((await row()).props[copy]).toBe("van");
    const list = await lyc.query(api.properties.list, {});
    expect(list.filter((p) => p.workspaceId === ids.teamWs).map((p) => p.name)).toEqual(["城市", "城市 副本"]);

    await lyc.mutation(api.properties.remove, { propertyId: copy });
    expect((await lyc.query(api.properties.list, {})).some((p) => p._id === copy)).toBe(false);
    await lyc.mutation(api.properties.restore, { propertyId: copy });
    expect((await lyc.query(api.properties.list, {})).some((p) => p._id === copy)).toBe(true);

    // 清空
    await lyc.mutation(api.properties.setValue, { nodeId: ids.teamChild, propertyId: where, value: null });
    expect(where in (await row()).props).toBe(false);
  });

  test("按类型检查值；状态属性默认三组选项；人只能是本空间成员或 AI", async () => {
    const { lyc, ids } = await setup();
    const n = await lyc.mutation(api.properties.create, { workspaceId: ids.teamWs, name: "数", type: "number" });
    await expect(lyc.mutation(api.properties.setValue, { nodeId: ids.teamChild, propertyId: n, value: "3" })).rejects.toThrow(/INVALID_VALUE/);
    await lyc.mutation(api.properties.setValue, { nodeId: ids.teamChild, propertyId: n, value: 3.5 });
    const st = await lyc.mutation(api.properties.create, { workspaceId: ids.teamWs, name: "进度", type: "status", statusNames: ["未开始", "进行中", "完成"] });
    const def = (await lyc.query(api.properties.list, {})).find((p) => p._id === st)!;
    expect(def.options.map((o) => [o.name, o.group])).toEqual([["未开始", "todo"], ["进行中", "doing"], ["完成", "done"]]);
    const who = await lyc.mutation(api.properties.create, { workspaceId: ids.teamWs, name: "审核人", type: "person" });
    await lyc.mutation(api.properties.setValue, { nodeId: ids.teamChild, propertyId: who, value: CXUQ.subject });
    await lyc.mutation(api.properties.setValue, { nodeId: ids.teamChild, propertyId: who, value: "ai" });
    await expect(lyc.mutation(api.properties.setValue, { nodeId: ids.teamChild, propertyId: who, value: "stranger" })).rejects.toThrow(/INVALID_VALUE/);
    // 私人空间只有 LYC：cxuq 不能填到私人空间的人属性里
    const pw = await lyc.mutation(api.properties.create, { workspaceId: ids.personalWs, name: "陪同", type: "person" });
    await lyc.mutation(api.properties.setValue, { nodeId: ids.personalChild, propertyId: pw, value: LYC.subject });
    await expect(lyc.mutation(api.properties.setValue, { nodeId: ids.personalChild, propertyId: pw, value: CXUQ.subject })).rejects.toThrow(/INVALID_VALUE/);
    // 属性只能填在同一个空间的任务上
    await expect(lyc.mutation(api.properties.setValue, { nodeId: ids.teamChild, propertyId: pw, value: LYC.subject })).rejects.toThrow(/CROSS_WORKSPACE/);
  });

  test("数字的显示格式（编辑属性）：存在属性上，空间成员都看得到；复制时带上；null 恢复默认；不合理的值拒绝", async () => {
    const { lyc, cxuq, ids } = await setup();
    const n = await lyc.mutation(api.properties.create, { workspaceId: ids.teamWs, name: "预算", type: "number" });
    const fmt = { format: "usd" as const, decimals: 2, display: "bar" as const, divideBy: 500, showNumber: false };
    await lyc.mutation(api.properties.update, { propertyId: n, numberFormat: fmt });
    // 同一个空间的 cxuq 看到的也是这个格式
    expect((await cxuq.query(api.properties.list, {})).find((p) => p._id === n)?.numberFormat).toEqual(fmt);
    const copy = await lyc.mutation(api.properties.duplicate, { propertyId: n, name: "预算 副本" });
    expect((await lyc.query(api.properties.list, {})).find((p) => p._id === copy)?.numberFormat).toEqual(fmt);
    await expect(lyc.mutation(api.properties.update, { propertyId: n, numberFormat: { decimals: 9 } })).rejects.toThrow(/INVALID_VALUE/);
    await expect(lyc.mutation(api.properties.update, { propertyId: n, numberFormat: { display: "ring", divideBy: 0 } })).rejects.toThrow(/INVALID_VALUE/);
    await lyc.mutation(api.properties.update, { propertyId: n, numberFormat: null });
    expect((await lyc.query(api.properties.list, {})).find((p) => p._id === n)?.numberFormat).toBeUndefined();
  });
});
