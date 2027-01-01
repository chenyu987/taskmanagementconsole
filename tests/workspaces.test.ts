import { describe, expect, test } from "vitest";
import { api } from "../convex/_generated/api";
import { expectError, expectNoPrivateData, setup } from "./fixtures";

/** 空间的新建和改名（convex/workspaces.ts），以及 cxuq 看不到 LYC 新建的私人空间 */
describe("workspaces.create / rename", () => {
  test("LYC 新建空间：自己是所有者，根节点挂在「人生」最后面；大纲和表格里看得到", async () => {
    const { lyc, ids } = await setup();
    const { workspaceId, rootNodeId } = await lyc.mutation(api.workspaces.create, { name: "  家里  " });
    const me = await lyc.query(api.viewer.me, {});
    expect(me.workspaces.find((w) => w._id === workspaceId)).toMatchObject({ name: "家里", role: "owner", rootNodeId });
    const outline = await lyc.query(api.nodes.outline, {});
    const root = outline.nodes.find((n) => n._id === rootNodeId)!;
    expect(root).toMatchObject({ title: "家里", type: "area", parentId: ids.personalRoot, workspaceId });
    // 排在「人生」下面已有子节点的后面
    const siblings = outline.nodes.filter((n) => n.parentId === ids.personalRoot).sort((a, b) => (a.sortKey < b.sortKey ? -1 : 1));
    expect(siblings.at(-1)!._id).toBe(rootNodeId);
    // 能在新空间里建任务
    const task = await lyc.mutation(api.nodes.create, { parentId: rootNodeId, title: "交物业费", status: "pending" });
    expect((await lyc.query(api.nodes.get, { nodeId: task })).workspaceId).toBe(workspaceId);
    const members = await lyc.query(api.members.list, { workspaceId });
    expect(members).toEqual([expect.objectContaining({ role: "owner", joined: true, isMe: true })]);
  });

  test("cxuq 看不到 LYC 新建的空间，也改不了名", async () => {
    const { lyc, cxuq } = await setup();
    const { workspaceId, rootNodeId } = await lyc.mutation(api.workspaces.create, { name: "家里" });
    await lyc.mutation(api.nodes.create, { parentId: rootNodeId, title: "家里的秘密" });
    const me = await cxuq.query(api.viewer.me, {});
    expect(me.workspaces.map((w) => w.name)).toEqual(["EverHarvest"]);
    const outline = await cxuq.query(api.nodes.outline, {});
    expectNoPrivateData([me, outline], [workspaceId, rootNodeId, "家里的秘密"]);
    await expectError(cxuq.query(api.members.list, { workspaceId }), "NOT_FOUND");
    await expectError(cxuq.mutation(api.workspaces.rename, { workspaceId, name: "x" }), "NOT_FOUND");
  });

  test("cxuq 自己建的空间：没有只属于他的顶层空间，就单独一棵树；LYC 看不到", async () => {
    const { lyc, cxuq } = await setup();
    const { workspaceId, rootNodeId } = await cxuq.mutation(api.workspaces.create, { name: "cxuq 的事" });
    const outline = await cxuq.query(api.nodes.outline, {});
    expect(outline.rootIds).toContain(rootNodeId);
    expect(outline.nodes.find((n) => n._id === rootNodeId)!.parentId).toBeUndefined();
    const lycMe = await lyc.query(api.viewer.me, {});
    expect(lycMe.workspaces.map((w) => w._id)).not.toContain(workspaceId);
  });

  test("改名：只有所有者；根节点标题和空间名一样时一起改，不一样（私人 / 人生）时不动", async () => {
    const { lyc, cxuq, ids } = await setup();
    await lyc.mutation(api.workspaces.rename, { workspaceId: ids.teamWs, name: "EverHarvest 雪票" });
    expect((await lyc.query(api.nodes.get, { nodeId: ids.teamRoot })).title).toBe("EverHarvest 雪票");
    const before = (await lyc.query(api.nodes.get, { nodeId: ids.personalRoot })).title;
    await lyc.mutation(api.workspaces.rename, { workspaceId: ids.personalWs, name: "我自己" });
    expect((await lyc.query(api.nodes.get, { nodeId: ids.personalRoot })).title).toBe(before);
    expect((await lyc.query(api.viewer.me, {})).workspaces.map((w) => w.name).sort()).toEqual(["EverHarvest 雪票", "我自己"].sort());
    // cxuq 是 EverHarvest 的成员，不是所有者
    await expectError(cxuq.mutation(api.workspaces.rename, { workspaceId: ids.teamWs, name: "x" }), "FORBIDDEN");
    await expectError(lyc.mutation(api.workspaces.rename, { workspaceId: ids.teamWs, name: "   " }), "INVALID_NAME");
    await expectError(lyc.mutation(api.workspaces.create, { name: "x".repeat(61) }), "TOO_LONG");
  });
});

describe("workspaces.remove / restore / deleted（删除空间）", () => {
  test("所有者删除：空间里的节点对所有成员都不见了；恢复后原样回来", async () => {
    const { lyc, cxuq, ids } = await setup();
    const { workspaceId, rootNodeId } = await lyc.mutation(api.workspaces.create, { name: "家里" });
    const task = await lyc.mutation(api.nodes.create, { parentId: rootNodeId, title: "交物业费", status: "pending" });
    const before = (await lyc.query(api.nodes.get, { nodeId: ids.personalRoot })).rollup;

    await lyc.mutation(api.workspaces.remove, { workspaceId });
    expect((await lyc.query(api.viewer.me, {})).workspaces.map((w) => w._id)).not.toContain(workspaceId);
    await expectError(lyc.query(api.nodes.get, { nodeId: task }), "NOT_FOUND");
    expect((await lyc.query(api.tasks.list, {})).map((r) => r._id)).not.toContain(task);
    expect((await lyc.query(api.nodes.outline, {})).nodes.map((n) => n._id)).not.toContain(rootNodeId);
    expect(await lyc.query(api.workspaces.deleted, {})).toMatchObject([{ _id: workspaceId, name: "家里" }]);
    // 删除了的空间里的东西不能单独恢复、不能写
    await expectError(lyc.mutation(api.nodes.restore, { nodeId: task }), "NOT_FOUND");
    await expectError(lyc.mutation(api.nodes.create, { parentId: rootNodeId, title: "x" }), "NOT_FOUND");
    // cxuq 不是成员：看不到这个已删除的空间
    expect(await cxuq.query(api.workspaces.deleted, {})).toEqual([]);
    await expectError(cxuq.mutation(api.workspaces.restore, { workspaceId }), "NOT_FOUND");

    await lyc.mutation(api.workspaces.restore, { workspaceId });
    expect((await lyc.query(api.nodes.get, { nodeId: task })).title).toBe("交物业费");
    expect(await lyc.query(api.workspaces.deleted, {})).toEqual([]);
    expect((await lyc.query(api.nodes.get, { nodeId: ids.personalRoot })).rollup).toEqual(before);
  });

  test("删 EverHarvest：cxuq（成员不是所有者）不能删，删了以后也看不到、恢复不了", async () => {
    const { lyc, cxuq, ids } = await setup();
    await expectError(cxuq.mutation(api.workspaces.remove, { workspaceId: ids.teamWs }), "FORBIDDEN");
    await lyc.mutation(api.workspaces.remove, { workspaceId: ids.teamWs });
    expect((await cxuq.query(api.viewer.me, {})).workspaces).toEqual([]);
    expect(await cxuq.query(api.tasks.list, {})).toEqual([]);
    await expectError(cxuq.query(api.nodes.get, { nodeId: ids.teamChild }), "NOT_FOUND");
    expect(await cxuq.query(api.workspaces.deleted, {})).toEqual([]);
    await expectError(cxuq.mutation(api.workspaces.restore, { workspaceId: ids.teamWs }), "NOT_FOUND");
    await lyc.mutation(api.workspaces.restore, { workspaceId: ids.teamWs });
    expect((await cxuq.query(api.nodes.get, { nodeId: ids.teamChild })).title).toBe("雪票采购");
  });

  test("下面挂着没删的空间时不能删；挂着的空间删了以后就可以；最后一个空间不能删", async () => {
    const { lyc, ids } = await setup();
    // 私人空间下面挂着 EverHarvest
    await expectError(lyc.mutation(api.workspaces.remove, { workspaceId: ids.personalWs }), "CONTAINS_WORKSPACE");
    const { workspaceId } = await lyc.mutation(api.workspaces.create, { name: "家里" });
    await lyc.mutation(api.workspaces.remove, { workspaceId: ids.teamWs });
    await expectError(lyc.mutation(api.workspaces.remove, { workspaceId: ids.personalWs }), "CONTAINS_WORKSPACE");
    await lyc.mutation(api.workspaces.remove, { workspaceId });
    await expectError(lyc.mutation(api.workspaces.remove, { workspaceId: ids.personalWs }), "LAST_SPACE");
    expect((await lyc.query(api.workspaces.deleted, {})).map((w) => w._id).sort()).toEqual([ids.teamWs, workspaceId].sort());
  });
});

describe("空间的标记（setMark）", () => {
  test("所有者改图标和颜色，成员看到同样的；空字符串 / null 恢复默认", async () => {
    const { lyc, cxuq, ids } = await setup();
    await lyc.mutation(api.workspaces.setMark, { workspaceId: ids.teamWs, icon: " 🏂 ", color: "blue" });
    const team = (await cxuq.query(api.viewer.me, {})).workspaces.find((w) => w._id === ids.teamWs)!;
    expect(team).toMatchObject({ icon: "🏂", color: "blue" });
    await lyc.mutation(api.workspaces.setMark, { workspaceId: ids.teamWs, icon: "", color: null });
    const after = (await lyc.query(api.viewer.me, {})).workspaces.find((w) => w._id === ids.teamWs)!;
    expect(after.icon).toBeUndefined();
    expect(after.color).toBeUndefined();
  });

  test("图标最多两个字（emoji 算一个）；颜色只能是那几种", async () => {
    const { lyc, ids } = await setup();
    await lyc.mutation(api.workspaces.setMark, { workspaceId: ids.teamWs, icon: "雪票" });
    await lyc.mutation(api.workspaces.setMark, { workspaceId: ids.teamWs, icon: "👨‍👩‍👧" });
    await expectError(lyc.mutation(api.workspaces.setMark, { workspaceId: ids.teamWs, icon: "雪票业" }), "TOO_LONG");
    await expectError(lyc.mutation(api.workspaces.setMark, { workspaceId: ids.teamWs, color: "rainbow" }), "INVALID_VALUE");
  });

  test("成员不能改，碰不到的空间一律 NOT_FOUND", async () => {
    const { cxuq, ids } = await setup();
    await expectError(cxuq.mutation(api.workspaces.setMark, { workspaceId: ids.teamWs, color: "red" }), "FORBIDDEN");
    await expectError(cxuq.mutation(api.workspaces.setMark, { workspaceId: ids.personalWs, color: "red" }), "NOT_FOUND");
  });
});
