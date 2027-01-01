import { describe, expect, test } from "vitest";
import { api, internal } from "../convex/_generated/api";
import { assertNode, getViewerFromApiToken } from "../convex/lib/access";
import {
  CXUQ,
  SECRET,
  expectError,
  expectNoPrivateData,
  setup,
} from "./fixtures";

/**
 * 核心权限测试：以 cxuq 的身份读取或修改你私人空间的任何节点、祖先、连线或笔记，只要成功，测试就不通过。
 * 规则：以后每新增一个读类入口，都必须在这里加上对应用例（见 CLAUDE.md「权限规则」）。
 */
describe("cxuq 碰不到私人空间", () => {
  test("viewer.me 只列出 EverHarvest", async () => {
    const { cxuq, ids } = await setup();
    const me = await cxuq.query(api.viewer.me, {});
    expect(me.userId).toBe(CXUQ.subject);
    expect(me.workspaces.map((w) => w.name)).toEqual(["EverHarvest"]);
    expectNoPrivateData(me, [ids.personalWs, ids.personalRoot]);
  });

  test("按 id 读私人节点：NOT_FOUND，且与不存在的 id 无法区分", async () => {
    const { t, cxuq, ids } = await setup();
    await expectError(
      cxuq.query(api.nodes.get, { nodeId: ids.personalRoot }),
      "NOT_FOUND",
    );
    await expectError(
      cxuq.query(api.nodes.get, { nodeId: ids.personalChild }),
      "NOT_FOUND",
    );
    const deletedId = await t.run(async (ctx) => {
      const id = await ctx.db.insert("nodes", {
        title: "tmp",
        type: "task",
        ancestorIds: [],
        path: "x/",
        depth: 0,
        sortKey: "a0",
        workspaceId: ids.teamWs,
        createdAt: 0,
        updatedAt: 0,
      });
      await ctx.db.delete(id);
      return id;
    });
    await expectError(
      cxuq.query(api.nodes.get, { nodeId: deletedId }),
      "NOT_FOUND",
    );
  });

  test("读 EverHarvest 根节点：祖先链、路径、深度都不暴露私人祖先", async () => {
    const { cxuq, ids } = await setup();
    const root = await cxuq.query(api.nodes.get, { nodeId: ids.teamRoot });
    expect(root.parentId).toBeUndefined();
    expect(root.ancestorIds).toEqual([]);
    expect(root.depth).toBe(0);
    expect(root.path).toBe(`${ids.teamRoot}/`);
    expectNoPrivateData(root, [ids.personalRoot, ids.personalChild, ids.personalWs]);

    const child = await cxuq.query(api.nodes.get, { nodeId: ids.teamChild });
    expect(child.ancestorIds).toEqual([ids.teamRoot]);
    expect(child.depth).toBe(1);
    expectNoPrivateData(child, [ids.personalRoot, ids.personalChild]);
  });

  test("列私人节点的子节点：NOT_FOUND", async () => {
    const { cxuq, ids } = await setup();
    await expectError(
      cxuq.query(api.nodes.listChildren, { parentId: ids.personalRoot }),
      "NOT_FOUND",
    );
  });

  test("列 EverHarvest 子节点：只有团队内容", async () => {
    const { cxuq, ids } = await setup();
    const children = await cxuq.query(api.nodes.listChildren, {
      parentId: ids.teamRoot,
    });
    expect(children.map((c) => c._id)).toEqual([ids.teamChild]);
    expectNoPrivateData(children, [ids.personalRoot, ids.personalChild]);
  });

  test("members.list：看不到私人空间有谁；EverHarvest 成员列表里没有私人数据", async () => {
    const { cxuq, ids } = await setup();
    await expectError(
      cxuq.query(api.members.list, { workspaceId: ids.personalWs }),
      "NOT_FOUND",
    );
    const team = await cxuq.query(api.members.list, { workspaceId: ids.teamWs });
    expectNoPrivateData(team, [ids.personalWs, ids.personalRoot, ids.personalChild]);
  });

  test("回收站里的团队节点对任何人都视为不存在", async () => {
    const { t, cxuq, ids } = await setup();
    await t.run((ctx) => ctx.db.patch(ids.teamChild, { deletedAt: Date.now() }));
    await expectError(
      cxuq.query(api.nodes.get, { nodeId: ids.teamChild }),
      "NOT_FOUND",
    );
    const children = await cxuq.query(api.nodes.listChildren, {
      parentId: ids.teamRoot,
    });
    expect(children).toEqual([]);
  });
  test("用 cxuq 的 API token（MCP 入口）：私人节点 NOT_FOUND，Viewer 里没有私人空间", async () => {
    const { t, ids } = await setup();
    const { token } = await t.action(internal.apiTokens.issue, {
      email: CXUQ.email,
      name: "mcp",
    });
    const hasPersonal = await t.run(async (ctx) =>
      (await getViewerFromApiToken(ctx, token)).workspaceIds.has(ids.personalWs),
    );
    expect(hasPersonal).toBe(false);
    for (const nodeId of [ids.personalRoot, ids.personalChild]) {
      await expectError(
        t.run(async (ctx) => {
          const viewer = await getViewerFromApiToken(ctx, token);
          return (await assertNode(ctx, viewer, nodeId)).title;
        }),
        "NOT_FOUND",
      );
    }
    const team = await t.run(async (ctx) => {
      const viewer = await getViewerFromApiToken(ctx, token);
      return { title: (await assertNode(ctx, viewer, ids.teamChild)).title };
    });
    expectNoPrivateData({ title: team.title }, [ids.personalRoot, ids.personalChild]);
  });
  test("/mcp（HTTP 入口）：cxuq 的 token 调每个读类工具都拿不到私人内容，私人节点 NOT_FOUND", async () => {
    const { t, ids } = await setup();
    const { token } = await t.action(internal.apiTokens.issue, { email: CXUQ.email, name: "mcp" });
    const privateIds = [ids.personalWs, ids.personalRoot, ids.personalChild];
    const call = async (name: string, args: Record<string, unknown>) => {
      const res = await t.fetch("/mcp", {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } }),
      });
      return (await res.json()).result as { isError?: boolean; content: { text: string }[] };
    };
    for (const [name, args] of [
      ["list_spaces", {}],
      ["list_tasks", { include_done: true, limit: 500 }],
      ["today", { date: "2026-12-03" }],
      ["get_node", { id: ids.teamRoot }],
      ["search", { query: SECRET }],
      ["search", { query: "健康" }],
      ["get_node", { id: ids.teamChild }],
    ] as const) {
      const r = await call(name, args);
      expect(r.isError, name).toBeFalsy();
      expectNoPrivateData(JSON.parse(r.content[0].text), privateIds);
      expect(r.content[0].text).not.toContain(SECRET);
    }
    for (const id of [ids.personalRoot, ids.personalChild]) {
      const r = await call("get_node", { id });
      expect(r.isError).toBe(true);
      expect(r.content[0].text).toMatch(/NOT_FOUND/);
      expect(r.content[0].text).not.toContain(SECRET);
    }
  });

  test("statuses.list / 空间标记：cxuq 拿不到私人空间的状态名和标记", async () => {
    const { lyc, cxuq, ids } = await setup();
    const builtin = (["backlog", "pending", "in_progress", "blocked", "done", "cancelled"] as const).map((id) => ({ id, base: id }));
    await lyc.mutation(api.statuses.save, { workspaceId: ids.personalWs, options: [...builtin, { id: "s_secret", base: "pending", name: `私事 ${SECRET}` }] });
    await lyc.mutation(api.workspaces.setMark, { workspaceId: ids.personalWs, icon: "私" });
    expectNoPrivateData(await cxuq.query(api.statuses.list, {}), [ids.personalWs, ids.personalRoot]);
    expectNoPrivateData(await cxuq.query(api.viewer.me, {}), [ids.personalWs, ids.personalRoot]);
  });
});

describe("自动任务（设置页「自动任务」）", () => {
  test("cxuq 看不到 LYC 的自动任务；自己的预览、运行历史里没有私人内容", async () => {
    const { t, lyc, cxuq, ids } = await setup();
    const at = Date.UTC(2026, 11, 10, 3, 0);
    await t.run(async (ctx) => {
      await ctx.db.patch(ids.personalChild, { status: "done", completedAt: at });
      await ctx.db.patch(ids.teamChild, { status: "done", completedAt: at });
    });
    const mine = await lyc.mutation(api.automations.create, { name: `总结 ${SECRET}`, timeZone: "Asia/Shanghai" });
    expectNoPrivateData(await cxuq.query(api.automations.list, {}), [mine]);
    await expectError(cxuq.query(api.automations.preview, { automationId: mine }), "NOT_FOUND");
    await expectError(cxuq.query(api.automations.runs, { automationId: mine }), "NOT_FOUND");
    const theirs = await cxuq.mutation(api.automations.create, { name: "x", timeZone: "Asia/Shanghai" });
    const p = await cxuq.query(api.automations.preview, { automationId: theirs, date: "2026-12-10" });
    expectNoPrivateData(p, [ids.personalWs, ids.personalRoot, ids.personalChild]);
  });
});

describe("你本人能看到完整的树", () => {
  test("EverHarvest 根节点保留私人父节点", async () => {
    const { lyc, ids } = await setup();
    const root = await lyc.query(api.nodes.get, { nodeId: ids.teamRoot });
    expect(root.parentId).toBe(ids.personalRoot);
    expect(root.ancestorIds).toEqual([ids.personalRoot]);
    expect(root.depth).toBe(1);
  });

  test("私人根节点下同时列出私人子节点和 EverHarvest", async () => {
    const { lyc, ids } = await setup();
    const children = await lyc.query(api.nodes.listChildren, {
      parentId: ids.personalRoot,
    });
    expect(new Set(children.map((c) => c._id))).toEqual(
      new Set([ids.personalChild, ids.teamRoot]),
    );
  });
});

describe("大纲读写（nodes.outline / create / update / move / remove / restore）", () => {
  test("nodes.outline：cxuq 拿到的树里没有任何私人内容和私人 id", async () => {
    const { cxuq, ids } = await setup();
    const tree = await cxuq.query(api.nodes.outline, {});
    expectNoPrivateData(tree, [ids.personalWs, ids.personalRoot, ids.personalChild]);
  });

  test("cxuq 不能在私人节点下新建、不能改 / 移动 / 删除私人节点：一律 NOT_FOUND", async () => {
    const { cxuq, ids } = await setup();
    await expectError(cxuq.mutation(api.nodes.create, { parentId: ids.personalRoot, title: "x" }), "NOT_FOUND");
    await expectError(cxuq.mutation(api.nodes.create, { parentId: ids.personalChild, title: "x" }), "NOT_FOUND");
    await expectError(cxuq.mutation(api.nodes.update, { nodeId: ids.personalChild, title: "x" }), "NOT_FOUND");
    await expectError(cxuq.mutation(api.nodes.update, { nodeId: ids.personalRoot, status: "done" }), "NOT_FOUND");
    await expectError(cxuq.mutation(api.nodes.move, { nodeId: ids.personalChild, parentId: ids.teamRoot }), "NOT_FOUND");
    await expectError(cxuq.mutation(api.nodes.remove, { nodeId: ids.personalChild }), "NOT_FOUND");
    // 把 EverHarvest 的节点挪到私人节点下面也不行（目标父节点读不到）
    await expectError(cxuq.mutation(api.nodes.move, { nodeId: ids.teamChild, parentId: ids.personalRoot }), "NOT_FOUND");
  });

  test("回收站里的私人节点：cxuq 恢复不了，也分辨不出它存在", async () => {
    const { lyc, cxuq, ids } = await setup();
    await lyc.mutation(api.nodes.remove, { nodeId: ids.personalChild });
    await expectError(cxuq.mutation(api.nodes.restore, { nodeId: ids.personalChild }), "NOT_FOUND");
    // 没删除的私人节点也是同一个错误
    await expectError(cxuq.mutation(api.nodes.restore, { nodeId: ids.personalRoot }), "NOT_FOUND");
  });

  test("cxuq 改 EverHarvest 状态会更新 LYC 私人根的汇总，但 cxuq 读不到这个汇总", async () => {
    const { lyc, cxuq, ids } = await setup();
    await cxuq.mutation(api.nodes.update, { nodeId: ids.teamChild, status: "done" });
    expect((await lyc.query(api.nodes.get, { nodeId: ids.personalRoot })).rollup).toEqual({ done: 1, total: 1 });
    const tree = await cxuq.query(api.nodes.outline, {});
    expectNoPrivateData(tree, [ids.personalWs, ids.personalRoot, ids.personalChild]);
  });
});

describe("多维表格（tasks.list / people / projects / links）", () => {
  /** 私人项目（含哨兵）→ 私人任务；EverHarvest 任务依赖私人任务（LYC 两边都是成员，可以连） */
  async function tableSetup() {
    const s = await setup();
    const { lyc, ids } = s;
    const personalProject = await lyc.mutation(api.nodes.create, {
      parentId: ids.personalRoot,
      title: `求职 ${SECRET}`,
      type: "project",
    });
    const personalTask = await lyc.mutation(api.nodes.create, {
      parentId: personalProject,
      title: `投简历 ${SECRET}`,
      type: "task",
      status: "pending",
    });
    await lyc.mutation(api.nodes.update, { nodeId: ids.personalChild, status: "in_progress" });
    await lyc.mutation(api.nodes.update, { nodeId: ids.teamChild, status: "pending" });
    const crossLink = await lyc.mutation(api.links.addDependency, { fromId: ids.teamChild, toId: personalTask });
    await lyc.mutation(api.links.addDependency, { fromId: personalTask, toId: ids.teamChild }).catch(() => undefined);
    const privateIds = [ids.personalWs, ids.personalRoot, ids.personalChild, personalProject, personalTask, crossLink];
    return { ...s, personalProject, personalTask, crossLink, privateIds };
  }

  test("tasks.list：cxuq 只拿到 EverHarvest 的行，依赖里也看不到私人任务", async () => {
    const { lyc, cxuq, ids, privateIds } = await tableSetup();
    const rows = await cxuq.query(api.tasks.list, {});
    expect(rows.map((r) => r._id)).toEqual([ids.teamChild]);
    expect(rows[0].dependsOn).toEqual([]);
    expect(rows[0].openDeps).toBe(0);
    expect(rows[0].parentId).toBe(ids.teamRoot);
    // 上一层 / 层级：cxuq 只看到 EverHarvest 根，层数从 EverHarvest 根算起，不泄露上面有私人层
    expect(rows[0].parent?._id).toBe(ids.teamRoot);
    expect(rows[0].depth).toBe(1);
    expectNoPrivateData(rows, privateIds);
    // LYC 在同一个接口里看到两个空间的全部任务
    const mine = await lyc.query(api.tasks.list, {});
    expect(mine.length).toBe(3);
    expect(mine.find((r) => r._id === ids.teamChild)!.openDeps).toBe(1);
  });

  test("tasks.people / tasks.projects：cxuq 看不到私人空间", async () => {
    const { cxuq, ids, privateIds } = await tableSetup();
    const people = await cxuq.query(api.tasks.people, {});
    expect(people.every((p) => p.workspaceIds.every((w) => w === ids.teamWs))).toBe(true);
    expectNoPrivateData(people, privateIds);
    await expectError(cxuq.query(api.tasks.projects, { workspaceId: ids.personalWs }), "NOT_FOUND");
    expectNoPrivateData(await cxuq.query(api.tasks.projects, { workspaceId: ids.teamWs }), privateIds);
  });

  test("tasks.parentOptions：cxuq 拿不到私人空间的节点，EverHarvest 根的祖先被裁掉", async () => {
    const { lyc, cxuq, ids, privateIds } = await tableSetup();
    await expectError(cxuq.query(api.tasks.parentOptions, { workspaceId: ids.personalWs }), "NOT_FOUND");
    const options = await cxuq.query(api.tasks.parentOptions, { workspaceId: ids.teamWs });
    expect(options.find((o) => o._id === ids.teamRoot)).toMatchObject({ depth: 0, ancestorIds: [] });
    expectNoPrivateData(options, privateIds);
    // cxuq 也看不到私人子任务：LYC 在 EverHarvest 任务下面挂不了私人节点（同空间规则），下一层里不会混入私人内容
    const rows = await cxuq.query(api.tasks.list, {});
    expectNoPrivateData(rows.map((r) => r.children), privateIds);
    // LYC 看同一个节点，层数包含私人根
    const mine = await lyc.query(api.tasks.parentOptions, { workspaceId: ids.teamWs });
    expect(mine.find((o) => o._id === ids.teamRoot)!.depth).toBe(1);
  });

  test("tasks.people：cxuq 看不到私人空间里待注册的邀请；tasks.list 的领域不含私人领域", async () => {
    const { t, cxuq, ids, privateIds } = await tableSetup();
    await t.run(async (ctx) => {
      await ctx.db.insert("memberships", { workspaceId: ids.personalWs, email: `friend-${SECRET}@example.com`, role: "member", createdAt: 0 });
    });
    const people = await cxuq.query(api.tasks.people, {});
    expect(people.some((p) => p.pending)).toBe(false);
    expectNoPrivateData(people, privateIds);
    const rows = await cxuq.query(api.tasks.list, {});
    // 空间的根不算领域；它上面的私人「人生」根也不会被推算成领域
    expect(rows[0].area).toBeNull();
    expectNoPrivateData(rows, privateIds);
  });

  test("areas：cxuq 看不到私人领域；LYC 给 EverHarvest 任务加的私人领域 cxuq 看不到、改领域时也不会冲掉", async () => {
    const { t, lyc, cxuq, ids, privateIds } = await tableSetup();
    const privateArea = await lyc.mutation(api.nodes.create, { parentId: ids.personalRoot, title: `健康 ${SECRET}`, type: "area" });
    const teamArea = await lyc.mutation(api.nodes.create, { parentId: ids.teamRoot, title: "客服", type: "area" });
    const hidden = [...privateIds, privateArea];

    const opts = await cxuq.query(api.areas.options, {});
    expect(opts.map((o) => o._id)).toEqual([teamArea]);
    expectNoPrivateData(opts, hidden);

    // 现在每个空间只能用自己的领域（CROSS_WORKSPACE）；以前留下的跨空间领域直接写进数据库模拟
    await expectError(lyc.mutation(api.areas.set, { nodeId: ids.teamChild, areaIds: [privateArea, teamArea] }), "CROSS_WORKSPACE");
    await t.run((ctx) => ctx.db.patch(ids.teamChild as never, { areaIds: [privateArea, teamArea] } as never));
    const lycRow = (await lyc.query(api.tasks.list, {})).find((r) => r._id === ids.teamChild)!;
    expect(lycRow.areas.map((a) => a._id)).toEqual([privateArea, teamArea]);
    const row = (await cxuq.query(api.tasks.list, {})).find((r) => r._id === ids.teamChild)!;
    expect(row.areas.map((a) => a._id)).toEqual([teamArea]);
    expectNoPrivateData(row, hidden);
    expectNoPrivateData(await cxuq.query(api.exportData.all, {}), hidden);
    const history = await cxuq.query(api.activity.forNode, { nodeId: ids.teamChild });
    expectNoPrivateData(history, hidden);

    // cxuq 去掉「客服」、加上「运营」：私人领域留着
    const ops = await cxuq.mutation(api.nodes.create, { parentId: ids.teamRoot, title: "运营", type: "area" });
    await cxuq.mutation(api.areas.set, { nodeId: ids.teamChild, areaIds: [ops] });
    const after = (await lyc.query(api.tasks.list, {})).find((r) => r._id === ids.teamChild)!;
    expect(after.areas.map((a) => a._id)).toEqual([privateArea, ops]);
    // cxuq 不能用私人领域，也不能把非领域节点当领域
    await expectError(cxuq.mutation(api.areas.set, { nodeId: ids.teamChild, areaIds: [privateArea] }), "NOT_FOUND");
    await expectError(lyc.mutation(api.areas.set, { nodeId: ids.teamChild, areaIds: [ids.personalChild] }), "INVALID_AREA");
  });

  test("exportData.all：cxuq 的导出只有 EverHarvest，不含私人节点、连线、评论、变更记录、坐标", async () => {
    const { t, lyc, cxuq, ids, personalTask, privateIds } = await tableSetup();
    // 私人节点上挂评论 / 变更记录 / 坐标，都带哨兵
    const extra = await t.run(async (ctx) => {
      const c = await ctx.db.insert("comments", { nodeId: personalTask, workspaceId: ids.personalWs, authorId: "user_lyc", body: `私人评论 ${SECRET}`, createdAt: 1 });
      const a = await ctx.db.insert("activityLog", { workspaceId: ids.personalWs, nodeId: personalTask, actorId: "user_lyc", actorKind: "user", action: `改了 ${SECRET}`, at: 1 });
      await ctx.db.insert("nodeLayouts", { nodeId: personalTask, view: "tree", x: 1, y: 2 });
      return [c, a];
    });
    const mine = await cxuq.query(api.exportData.all, {});
    expect(mine.workspaces.map((w) => w._id)).toEqual([ids.teamWs]);
    expect(mine.nodes.map((n) => n._id).sort()).toEqual([ids.teamRoot, ids.teamChild].sort());
    // EverHarvest 根上面的私人祖先被裁掉
    expect(mine.nodes.find((n) => n._id === ids.teamRoot)!.parentId).toBeNull();
    expect(mine.links).toEqual([]);
    expectNoPrivateData(mine, [...privateIds, ...extra]);
    // LYC 导出两个空间的全部内容
    const all = await lyc.query(api.exportData.all, {});
    expect(all.workspaces).toHaveLength(2);
    expect(all.comments.map((c) => c._id)).toContain(extra[0]);
    expect(all.layouts).toHaveLength(1);
  });

  test("activity / comments：cxuq 看不到私人空间的变更和评论，也看不到连到私人任务的依赖记录", async () => {
    const { lyc, cxuq, ids, personalTask, privateIds } = await tableSetup();
    // tableSetup 里已经有 EverHarvest 任务依赖私人任务的连线（记在 EverHarvest 任务上）
    await lyc.mutation(api.comments.add, { nodeId: personalTask, body: `私人评论 ${SECRET}` });
    await lyc.mutation(api.nodes.update, { nodeId: personalTask, title: `改名 ${SECRET}` });
    await lyc.mutation(api.comments.add, { nodeId: ids.teamChild, body: "团队评论" });

    const rows = await cxuq.query(api.activity.recent, { since: 0 });
    expect(rows.length).toBeGreaterThan(0);
    expect(rows.every((r) => r.workspaceId === ids.teamWs)).toBe(true);
    expect(rows.some((r) => r.action === "link_add")).toBe(false);
    expectNoPrivateData(rows, privateIds);
    expectNoPrivateData(await cxuq.query(api.activity.forNode, { nodeId: ids.teamChild }), privateIds);
    await expectError(cxuq.query(api.activity.forNode, { nodeId: personalTask }), "NOT_FOUND");
    await expectError(cxuq.query(api.comments.list, { nodeId: personalTask }), "NOT_FOUND");
    await expectError(cxuq.mutation(api.comments.add, { nodeId: personalTask, body: "x" }), "NOT_FOUND");
    // LYC 能看到那条跨空间的依赖记录
    expect((await lyc.query(api.activity.recent, { since: 0 })).some((r) => r.action === "link_add")).toBe(true);
  });

  test("savedViews：每个人只看得到自己存的视图", async () => {
    const { lyc, cxuq } = await tableSetup();
    await lyc.mutation(api.savedViews.save, { views: [{ id: "v1", name: `私人视图 ${SECRET}` }] });
    expect(await cxuq.query(api.savedViews.get, {})).toEqual([]);
    expectNoPrivateData(await cxuq.query(api.savedViews.get, {}), []);
    await cxuq.mutation(api.savedViews.save, { views: [{ id: "c1", name: "cxuq 的视图" }] });
    expect(await lyc.query(api.savedViews.get, {})).toEqual([{ id: "v1", name: `私人视图 ${SECRET}` }]);
    await expect(lyc.mutation(api.savedViews.save, { views: ["x".repeat(70_000)] })).rejects.toThrow(/TOO_LONG/);
  });

  test("savedViews.widths：列宽每人一份，和命名视图互不覆盖", async () => {
    const { lyc, cxuq } = await tableSetup();
    await lyc.mutation(api.savedViews.save, { views: [{ id: "v1", name: "私人视图" }] });
    await lyc.mutation(api.savedViews.saveWidths, { widths: { title: 520, notes: 5, depth: 9999 } });
    expect(await lyc.query(api.savedViews.widths, {})).toEqual({ title: 520, notes: 40, depth: 1200 });
    expect(await lyc.query(api.savedViews.get, {})).toEqual([{ id: "v1", name: "私人视图" }]);
    expect(await cxuq.query(api.savedViews.widths, {})).toEqual({});
    await lyc.mutation(api.savedViews.save, { views: [] });
    expect(await lyc.query(api.savedViews.widths, {})).toEqual({ title: 520, notes: 40, depth: 1200 });
  });

  test("savedViews.layouts：列显示设置每人一份，和列宽 / 命名视图互不覆盖", async () => {
    const { lyc, cxuq } = await tableSetup();
    await lyc.mutation(api.savedViews.saveWidths, { widths: { title: 520 } });
    const layouts = { all: { hidden: ["notes"], frozen: "title", calc: { estimate: "sum" } }, [`saved:${SECRET}`]: { hidden: ["depth"] } };
    await lyc.mutation(api.savedViews.saveLayouts, { layouts });
    expect(await lyc.query(api.savedViews.layouts, {})).toEqual(layouts);
    expect(await lyc.query(api.savedViews.widths, {})).toEqual({ title: 520 });
    const seen = await cxuq.query(api.savedViews.layouts, {});
    expect(seen).toEqual({});
    expectNoPrivateData(seen, []);
    await expect(lyc.mutation(api.savedViews.saveLayouts, { layouts: { x: "y".repeat(70_000) } })).rejects.toThrow(/TOO_LONG/);
  });

  test("links：cxuq 不能连到私人任务，也不能删跨空间的连线", async () => {
    const { cxuq, ids, personalTask, crossLink } = await tableSetup();
    await expectError(cxuq.mutation(api.links.addDependency, { fromId: ids.teamChild, toId: personalTask }), "NOT_FOUND");
    await expectError(cxuq.mutation(api.links.addDependency, { fromId: personalTask, toId: ids.teamChild }), "NOT_FOUND");
    await expectError(cxuq.mutation(api.links.remove, { linkId: crossLink }), "NOT_FOUND");
  });

  test("指派：私人任务不能指给不在私人空间的人", async () => {
    const { lyc, ids, personalTask } = await tableSetup();
    await expect(
      lyc.mutation(api.nodes.update, { nodeId: personalTask, assigneeId: CXUQ.subject }),
    ).rejects.toThrow(/INVALID_ASSIGNEE/);
    await lyc.mutation(api.nodes.update, { nodeId: ids.teamChild, assigneeId: CXUQ.subject });
  });
});

describe("界面偏好（prefs）", () => {
  test("prefs.get 只读自己的设置：LYC 改了语言，cxuq 读到的仍是自己的", async () => {
    const { lyc, cxuq, ids } = await setup();
    await lyc.mutation(api.prefs.setLocale, { locale: "en" });
    expect(await lyc.query(api.prefs.get, {})).toEqual({ locale: "en" });
    const theirs = await cxuq.query(api.prefs.get, {});
    expect(theirs).toEqual({ locale: null });
    expectNoPrivateData(theirs, [ids.personalWs, ids.personalRoot, ids.personalChild]);
    await cxuq.mutation(api.prefs.setLocale, { locale: "zh-CN" });
    expect(await lyc.query(api.prefs.get, {})).toEqual({ locale: "en" });
  });

  test("profile.get 只返回自己的邮箱和显示名；LYC 改名不影响 cxuq", async () => {
    const { lyc, cxuq, ids } = await setup();
    await lyc.mutation(api.profile.setDisplayName, { name: `LYC ${SECRET}` });
    const theirs = await cxuq.query(api.profile.get, {});
    expect(theirs.displayName).toBeNull();
    expectNoPrivateData(theirs, [ids.personalWs, ids.personalRoot, ids.personalChild]);
    expect(JSON.stringify(theirs)).not.toContain("lyc@");
  });
});

describe("今日视图（today.get）", () => {
  test("cxuq 的今日视图里没有私人任务、项目、愿景或祖先", async () => {
    const { lyc, cxuq, stranger, ids } = await setup();
    const vision = await lyc.mutation(api.nodes.create, { parentId: ids.personalRoot, title: `愿景 ${SECRET}`, type: "vision" });
    const project = await lyc.mutation(api.nodes.create, { parentId: ids.personalChild, title: `私人项目 ${SECRET}`, type: "project", status: "in_progress" });
    const privTask = await lyc.mutation(api.nodes.create, { parentId: project, title: `私人任务 ${SECRET}`, type: "task", status: "in_progress" });
    const privLate = await lyc.mutation(api.nodes.create, { parentId: project, title: `私人逾期 ${SECRET}`, type: "task", status: "pending" });
    await lyc.mutation(api.nodes.update, { nodeId: privLate, dueDate: "2026-11-01" });
    const privDone = await lyc.mutation(api.nodes.create, { parentId: project, title: `私人完成 ${SECRET}`, type: "task", status: "done" });
    // EverHarvest 任务挂在私人根下面的 EverHarvest 根里：面包屑不能带出私人祖先
    await lyc.mutation(api.nodes.update, { nodeId: ids.teamChild, status: "in_progress" });
    const privateIds = [ids.personalWs, ids.personalRoot, ids.personalChild, vision, project, privTask, privLate, privDone];

    const args = { today: "2026-12-01", dayStart: 0 };
    const theirs = await cxuq.query(api.today.get, args);
    expect(theirs.vision).toBeNull();
    expect(theirs.today.map((t) => t._id)).toEqual([ids.teamChild]);
    expect(theirs.today[0].crumbs).toEqual([]);
    expect(theirs.overdue).toEqual([]);
    expect(theirs.projects).toEqual([]);
    expectNoPrivateData(theirs, privateIds);

    const none = await stranger.query(api.today.get, args);
    expect(none).toEqual({ vision: null, overdue: [], today: [], projects: [] });

    // LYC 同一个接口能看到全部
    const mine = await lyc.query(api.today.get, args);
    expect(mine.vision).toContain(SECRET);
    expect(mine.overdue.map((t) => t._id)).toEqual([privLate]);
  });
});

describe("全文搜索（search.nodes）", () => {
  test("cxuq 搜私人标题和私人笔记里的词都搜不到；EverHarvest 任务的面包屑不带私人祖先", async () => {
    const { lyc, cxuq, ids } = await setup();
    const sub = await lyc.mutation(api.nodes.create, { parentId: ids.teamChild, title: "雪票 子任务", type: "task" });
    const privateIds = [ids.personalWs, ids.personalRoot, ids.personalChild];
    for (const q of [SECRET, "健康", "人生", "雪票"]) {
      const r = await cxuq.query(api.search.nodes, { q });
      expectNoPrivateData(r, privateIds);
      expect(JSON.stringify(r)).not.toContain(SECRET);
    }
    const team = await cxuq.query(api.search.nodes, { q: "雪票" });
    expect(team.map((x) => x._id).sort()).toEqual([ids.teamChild, sub].sort());
    expect(team.find((x) => x._id === sub)!.crumbs).toEqual(["雪票采购"]);
    // LYC 同一个接口能搜到私人标题和私人笔记
    const mine = await lyc.query(api.search.nodes, { q: "健康" });
    expect(mine.map((x) => x._id)).toContain(ids.personalChild);
    // 回收站里的不返回
    await lyc.mutation(api.nodes.remove, { nodeId: sub });
    expect((await lyc.query(api.search.nodes, { q: "子任务" })).map((x) => x._id)).not.toContain(sub);
  });
});

describe("已删除的空间（workspaces.deleted / restore）", () => {
  test("cxuq 看不到 LYC 删掉的私人空间，也恢复不了；EverHarvest 被删后他也看不到这个列表", async () => {
    const { lyc, cxuq, ids } = await setup();
    const { workspaceId, rootNodeId } = await lyc.mutation(api.workspaces.create, { name: `家里 ${SECRET}` });
    await lyc.mutation(api.workspaces.remove, { workspaceId });
    await lyc.mutation(api.workspaces.remove, { workspaceId: ids.teamWs });
    const theirs = await cxuq.query(api.workspaces.deleted, {});
    expect(theirs).toEqual([]);
    expectNoPrivateData(theirs, [workspaceId, rootNodeId, ids.personalWs]);
    await expectError(cxuq.mutation(api.workspaces.restore, { workspaceId }), "NOT_FOUND");
    await expectError(cxuq.mutation(api.workspaces.restore, { workspaceId: ids.teamWs }), "NOT_FOUND");
  });
});

describe("未登录和非成员", () => {
  test("未登录调用任何函数都抛 UNAUTHENTICATED", async () => {
    const { t, ids } = await setup();
    await expectError(t.query(api.viewer.me, {}), "UNAUTHENTICATED");
    await expectError(
      t.query(api.nodes.get, { nodeId: ids.teamRoot }),
      "UNAUTHENTICATED",
    );
  });

  test("登录但没有成员资格：什么都看不到", async () => {
    const { stranger, ids } = await setup();
    const me = await stranger.query(api.viewer.me, {});
    expect(me.workspaces).toEqual([]);
    for (const nodeId of [ids.personalRoot, ids.teamRoot, ids.teamChild]) {
      await expectError(stranger.query(api.nodes.get, { nodeId }), "NOT_FOUND");
    }
  });
});

describe("长笔记（notes.getSnapshot / latestVersion / getSteps，prosemirror-sync）", () => {
  test("cxuq 读不到私人节点的笔记，也写不进去", async () => {
    const { lyc, cxuq, ids } = await setup();
    const content = JSON.stringify({ type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: `私人笔记 ${SECRET}` }] }] });
    await lyc.mutation(api.notes.submitSnapshot, { id: ids.personalChild, version: 1, content });
    await expectError(cxuq.query(api.notes.getSnapshot, { id: ids.personalChild }), "NOT_FOUND");
    await expectError(cxuq.query(api.notes.latestVersion, { id: ids.personalChild }), "NOT_FOUND");
    await expectError(cxuq.query(api.notes.getSteps, { id: ids.personalChild, version: 0 }), "NOT_FOUND");
    await expectError(cxuq.mutation(api.notes.submitSnapshot, { id: ids.personalRoot, version: 1, content }), "NOT_FOUND");
    // EverHarvest 的笔记 cxuq 能读，里面没有私人内容
    await lyc.mutation(api.notes.submitSnapshot, { id: ids.teamChild, version: 1, content: content.replace(`私人笔记 ${SECRET}`, "团队笔记") });
    expectNoPrivateData(await cxuq.query(api.notes.getSnapshot, { id: ids.teamChild }), [ids.personalChild, ids.personalRoot]);
  });
});

describe("自定义属性（properties.list / setValue，tasks.list 的 props，savedViews.names）", () => {
  test("cxuq 看不到私人空间的属性（名字和值），也改不了；变更记录里也没有", async () => {
    const { lyc, cxuq, ids } = await setup();
    await lyc.mutation(api.nodes.update, { nodeId: ids.personalChild, status: "pending" });
    await lyc.mutation(api.nodes.update, { nodeId: ids.teamChild, status: "pending" });
    const secret = await lyc.mutation(api.properties.create, { workspaceId: ids.personalWs, name: `心情 ${SECRET}`, type: "text" });
    await lyc.mutation(api.properties.setValue, { nodeId: ids.personalChild, propertyId: secret, value: `不开心 ${SECRET}` });
    const team = await lyc.mutation(api.properties.create, { workspaceId: ids.teamWs, name: "渠道", type: "text" });
    await lyc.mutation(api.properties.setValue, { nodeId: ids.teamChild, propertyId: team, value: "小红书" });

    const privateIds = [ids.personalWs, ids.personalRoot, ids.personalChild, secret];
    const props = await cxuq.query(api.properties.list, {});
    expect(props.map((p) => p._id)).toEqual([team]);
    expectNoPrivateData(props, privateIds);
    const rows = await cxuq.query(api.tasks.list, {});
    expect(rows.find((r) => r._id === ids.teamChild)!.props).toEqual({ [team]: "小红书" });
    expectNoPrivateData(rows, privateIds);
    expectNoPrivateData(await cxuq.query(api.exportData.all, {}), privateIds);
    expectNoPrivateData(await cxuq.query(api.activity.recent, { since: 0 }), privateIds);

    await expect(cxuq.mutation(api.properties.update, { propertyId: secret, name: "x" })).rejects.toThrow(/NOT_FOUND/);
    await expect(cxuq.mutation(api.properties.remove, { propertyId: secret })).rejects.toThrow(/NOT_FOUND/);
    await expect(cxuq.mutation(api.properties.duplicate, { propertyId: secret, name: "x" })).rejects.toThrow(/NOT_FOUND/);
    await expect(cxuq.mutation(api.properties.create, { workspaceId: ids.personalWs, name: "x", type: "text" })).rejects.toThrow(/NOT_FOUND/);
    await expect(cxuq.mutation(api.properties.setValue, { nodeId: ids.teamChild, propertyId: secret, value: "x" })).rejects.toThrow(/NOT_FOUND/);
    // cxuq 能用 EverHarvest 的属性，变更记录里显示属性名
    await cxuq.mutation(api.properties.setValue, { nodeId: ids.teamChild, propertyId: team, value: "抖音" });
    const history = await cxuq.query(api.activity.forNode, { nodeId: ids.teamChild });
    expect(history.find((h) => h.action === "prop_set")).toMatchObject({ property: "渠道" });
  });

  test("内置属性的显示名每人一份", async () => {
    const { lyc, cxuq } = await setup();
    await lyc.mutation(api.savedViews.saveNames, { names: { status: "进度", title: " " } });
    expect(await lyc.query(api.savedViews.names, {})).toEqual({ status: "进度" });
    expect(await cxuq.query(api.savedViews.names, {})).toEqual({});
  });
});

describe("图的坐标（graph.layouts / saveLayouts / clearLayouts）", () => {
  test("cxuq 读不到私人节点的坐标，也写不了、清不了", async () => {
    const { lyc, cxuq, ids } = await setup();
    const privateIds = [ids.personalWs, ids.personalRoot, ids.personalChild];
    await lyc.mutation(api.graph.saveLayouts, {
      view: "mindmap",
      positions: [
        { nodeId: ids.personalChild, x: 10, y: 20 },
        { nodeId: ids.teamChild, x: 30, y: 40 },
      ],
    });
    const mine = await cxuq.query(api.graph.layouts, { view: "mindmap" });
    expect(mine).toEqual([{ nodeId: ids.teamChild, x: 30, y: 40 }]);
    expectNoPrivateData(mine, privateIds);
    expect(await lyc.query(api.graph.layouts, { view: "mindmap" })).toHaveLength(2);
    // 别的图没有坐标
    expect(await lyc.query(api.graph.layouts, { view: "tree" })).toEqual([]);

    await expectError(cxuq.mutation(api.graph.saveLayouts, { view: "mindmap", positions: [{ nodeId: ids.personalChild, x: 0, y: 0 }] }), "NOT_FOUND");
    await expectError(cxuq.mutation(api.graph.clearLayouts, { view: "mindmap", nodeIds: [ids.personalChild] }), "NOT_FOUND");
    // cxuq 可以改 EverHarvest 节点的坐标，LYC 看到同一个位置
    await cxuq.mutation(api.graph.saveLayouts, { view: "mindmap", positions: [{ nodeId: ids.teamChild, x: 1, y: 2 }] });
    expect(await lyc.query(api.graph.layouts, { view: "mindmap" })).toContainEqual({ nodeId: ids.teamChild, x: 1, y: 2 });
    await cxuq.mutation(api.graph.clearLayouts, { view: "mindmap", nodeIds: [ids.teamChild] });
    expect(await lyc.query(api.graph.layouts, { view: "mindmap" })).toEqual([{ nodeId: ids.personalChild, x: 10, y: 20 }]);
  });

  test("回收站里的节点坐标不返回；坐标值要是有限数", async () => {
    const { lyc, ids } = await setup();
    await lyc.mutation(api.graph.saveLayouts, { view: "mindmap", positions: [{ nodeId: ids.teamChild, x: 5, y: 5 }] });
    await lyc.mutation(api.nodes.remove, { nodeId: ids.teamChild });
    expect(await lyc.query(api.graph.layouts, { view: "mindmap" })).toEqual([]);
    await expect(lyc.mutation(api.graph.saveLayouts, { view: "mindmap", positions: [{ nodeId: ids.personalChild, x: Infinity, y: 0 }] })).rejects.toThrow();
  });

  test("graph.links：cxuq 看不到一端是私人节点的连线；也加不了、删不了", async () => {
    const { lyc, cxuq, ids } = await setup();
    const privateIds = [ids.personalWs, ids.personalRoot, ids.personalChild];
    const cross = await lyc.mutation(api.links.addServes, { fromId: ids.personalChild, toId: ids.teamChild });
    const dep = await lyc.mutation(api.links.addDependency, { fromId: ids.teamChild, toId: ids.personalChild });
    const team = await lyc.mutation(api.nodes.create, { parentId: ids.teamRoot, title: "团队任务" });
    const teamLink = await cxuq.mutation(api.links.addDependency, { fromId: team, toId: ids.teamChild });
    const mine = await cxuq.query(api.graph.links, {});
    expect(mine.map((l) => l._id)).toEqual([teamLink]);
    expectNoPrivateData(mine, [...privateIds, cross, dep]);
    expect((await lyc.query(api.graph.links, {})).map((l) => l._id).sort()).toEqual([cross, dep, teamLink].sort());
    await expectError(cxuq.mutation(api.links.addServes, { fromId: ids.teamChild, toId: ids.personalChild }), "NOT_FOUND");
    await expectError(cxuq.mutation(api.links.remove, { linkId: cross }), "NOT_FOUND");
  });

  test("tasks.list 的上一层 / 下一层（「同时服务于」）：另一端是私人节点时 cxuq 看不到", async () => {
    const { lyc, cxuq, ids } = await setup();
    const privateIds = [ids.personalWs, ids.personalRoot, ids.personalChild];
    await lyc.mutation(api.links.addServes, { fromId: ids.personalChild, toId: ids.teamChild });
    const team = await lyc.mutation(api.nodes.create, { parentId: ids.teamRoot, title: "团队任务" });
    await lyc.mutation(api.nodes.update, { nodeId: team, type: "task" });
    await lyc.mutation(api.links.addServes, { fromId: ids.teamChild, toId: team });
    await lyc.mutation(api.links.addServes, { fromId: team, toId: ids.personalChild });

    const rows = await cxuq.query(api.tasks.list, {});
    const child = rows.find((r) => r._id === ids.teamChild)!;
    expect(child.alsoParents).toEqual([]);
    expect(child.alsoChildren.map((c) => c._id)).toEqual([team]);
    expect(rows.find((r) => r._id === team)!.alsoChildren).toEqual([]);
    expectNoPrivateData(rows, privateIds);

    const mine = (await lyc.query(api.tasks.list, {})).find((r) => r._id === ids.teamChild)!;
    expect(mine.alsoParents.map((p) => p._id)).toEqual([ids.personalChild]);
  });

  test("graph.style：每人一份，cxuq 读不到 LYC 的样式；不认识的值被拒绝", async () => {
    const { lyc, cxuq } = await setup();
    expect(await lyc.query(api.graph.style, {})).toBeNull();
    await lyc.mutation(api.graph.saveStyle, { style: { colorBy: "type", shape: "pill", edge: "step" } });
    expect(await lyc.query(api.graph.style, {})).toEqual({ colorBy: "type", shape: "pill", edge: "step" });
    expect(await cxuq.query(api.graph.style, {})).toBeNull();
    await cxuq.mutation(api.graph.saveStyle, { style: { colorBy: "none", shape: "plain", edge: "curve" } });
    expect(await lyc.query(api.graph.style, {})).toEqual({ colorBy: "type", shape: "pill", edge: "step" });
    await expect(
      lyc.mutation(api.graph.saveStyle, { style: { colorBy: "rainbow", shape: "pill", edge: "step" } as never }),
    ).rejects.toThrow();
  });

  test("savedViews.levelNames：按空间分开、每人一份；cxuq 读不到 LYC 的，也写不进私人空间；层级号和长度要合法", async () => {
    const { lyc, cxuq, ids } = await setup();
    expect(await lyc.query(api.savedViews.levelNames, {})).toEqual({});
    await lyc.mutation(api.savedViews.saveLevelNames, { workspaceId: ids.personalWs, names: { "0": ` 人生 ${SECRET} `, "3": "任务", "4": "  " } });
    await lyc.mutation(api.savedViews.saveLevelNames, { workspaceId: ids.teamWs, names: { "1": "项目" } });
    expect(await lyc.query(api.savedViews.levelNames, {})).toEqual({ [ids.personalWs]: { "0": `人生 ${SECRET}`, "3": "任务" }, [ids.teamWs]: { "1": "项目" } });
    // cxuq 自己的一份是空的，看不到 LYC 的；私人空间他写不进去（NOT_FOUND）
    expectNoPrivateData(await cxuq.query(api.savedViews.levelNames, {}), [ids.personalWs]);
    expect(await cxuq.query(api.savedViews.levelNames, {})).toEqual({});
    await expectError(cxuq.mutation(api.savedViews.saveLevelNames, { workspaceId: ids.personalWs, names: { "1": "x" } }), "NOT_FOUND");
    await cxuq.mutation(api.savedViews.saveLevelNames, { workspaceId: ids.teamWs, names: { "2": "任务" } });
    expect(await cxuq.query(api.savedViews.levelNames, {})).toEqual({ [ids.teamWs]: { "2": "任务" } });
    expect((await lyc.query(api.savedViews.levelNames, {}))[ids.teamWs]).toEqual({ "1": "项目" });
    // 全部清空 = 删掉这个空间的设置
    await lyc.mutation(api.savedViews.saveLevelNames, { workspaceId: ids.teamWs, names: {} });
    expect(Object.keys(await lyc.query(api.savedViews.levelNames, {}))).toEqual([ids.personalWs]);
    await expectError(lyc.mutation(api.savedViews.saveLevelNames, { workspaceId: ids.personalWs, names: { x: "a" } }), "INVALID_VALUE");
    await expectError(lyc.mutation(api.savedViews.saveLevelNames, { workspaceId: ids.personalWs, names: { "51": "a" } }), "INVALID_VALUE");
    await expectError(lyc.mutation(api.savedViews.saveLevelNames, { workspaceId: ids.personalWs, names: { "1": "a".repeat(31) } }), "TOO_LONG");
  });
});
