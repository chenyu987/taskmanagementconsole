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
