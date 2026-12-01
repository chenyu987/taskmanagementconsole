import { describe, expect, test } from "vitest";
import { api } from "../convex/_generated/api";
import { CXUQ, setup } from "./fixtures";

describe("变更记录（activity）", () => {
  test("新建、改字段（合并）、移动、删除、恢复、依赖、评论都有记录", async () => {
    const { lyc, ids } = await setup();
    const a = await lyc.mutation(api.nodes.create, { parentId: ids.teamRoot, title: "A", type: "task", status: "pending" });
    const b = await lyc.mutation(api.nodes.create, { parentId: ids.teamRoot, title: "B", type: "task", status: "pending" });
    // 连续改两次，合并成一条；改回原值的字段被去掉
    await lyc.mutation(api.nodes.update, { nodeId: a, title: "A1", status: "in_progress" });
    await lyc.mutation(api.nodes.update, { nodeId: a, title: "A2", status: "pending" });
    await lyc.mutation(api.nodes.update, { nodeId: a, collapsed: true }); // 界面状态不记
    await lyc.mutation(api.nodes.move, { nodeId: a, parentId: ids.teamChild });
    await lyc.mutation(api.links.addDependency, { fromId: a, toId: b });
    await lyc.mutation(api.comments.add, { nodeId: a, body: "看一下" });
    const { deletedAt } = await lyc.mutation(api.nodes.remove, { nodeId: b });
    expect(deletedAt).toBeTypeOf("number");

    const rows = await lyc.query(api.activity.recent, { since: 0 });
    const forA = rows.filter((r) => r.node._id === a).map((r) => r.action);
    expect(forA.sort()).toEqual(["comment", "create", "link_add", "move", "update"].sort());
    const upd = rows.find((r) => r.node._id === a && r.action === "update")!;
    expect(upd).toMatchObject({ fields: { title: { from: "A", to: "A2" } } });
    expect(upd.fields!.status).toBeUndefined();
    expect(rows.find((r) => r.action === "move")).toMatchObject({ from: { _id: ids.teamRoot }, to: { _id: ids.teamChild } });
    expect(rows.find((r) => r.action === "comment")).toMatchObject({ body: "看一下" });
    // 删除的节点用快照标题
    expect(rows.find((r) => r.action === "delete")!.node).toMatchObject({ title: "B", deleted: true });

    await lyc.mutation(api.nodes.restore, { nodeId: b });
    const forB = await lyc.query(api.activity.forNode, { nodeId: b });
    expect(forB.map((r) => r.action)).toEqual(["restore", "delete", "create"]);
  });

  test("10 分钟以后再改是新的一条", async () => {
    const { t, lyc, ids } = await setup();
    await lyc.mutation(api.nodes.update, { nodeId: ids.teamChild, title: "一" });
    // 把上一条的时间往前挪 11 分钟，模拟过了合并窗口
    await t.run(async (ctx) => {
      const last = await ctx.db.query("activityLog").withIndex("by_node_at", (q) => q.eq("nodeId", ids.teamChild)).first();
      await ctx.db.patch(last!._id, { at: last!.at - 11 * 60 * 1000 });
    });
    await lyc.mutation(api.nodes.update, { nodeId: ids.teamChild, title: "二" });
    const rows = await lyc.query(api.activity.forNode, { nodeId: ids.teamChild });
    expect(rows.filter((r) => r.action === "update")).toHaveLength(2);
  });

  test("评论：只有作者能删，删了变更记录里也没了", async () => {
    const { lyc, cxuq, ids } = await setup();
    const c = await lyc.mutation(api.comments.add, { nodeId: ids.teamChild, body: "LYC 的评论" });
    await expect(cxuq.mutation(api.comments.remove, { commentId: c })).rejects.toThrow(/FORBIDDEN/);
    await expect(lyc.mutation(api.comments.add, { nodeId: ids.teamChild, body: "   " })).rejects.toThrow(/EMPTY/);
    const list = await cxuq.query(api.comments.list, { nodeId: ids.teamChild });
    expect(list).toMatchObject([{ body: "LYC 的评论", mine: false }]);
    await lyc.mutation(api.comments.remove, { commentId: c });
    expect(await cxuq.query(api.comments.list, { nodeId: ids.teamChild })).toEqual([]);
    expect((await lyc.query(api.activity.recent, { since: 0 })).some((r) => r.action === "comment")).toBe(false);
    // 用 CXUQ 只是为了确认读的人能看到别人的评论
    expect(CXUQ.subject).toBeTruthy();
  });
});
