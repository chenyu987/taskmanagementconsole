import { describe, expect, test } from "vitest";
import { api } from "../convex/_generated/api";
import { CXUQ, LYC, setup } from "./fixtures";

describe("tasks / links", () => {
  test("任务列表：字段、所属项目、依赖和未完成依赖数", async () => {
    const { lyc, ids } = await setup();
    const project = await lyc.mutation(api.nodes.create, { parentId: ids.teamRoot, title: "雪季", type: "project" });
    const a = await lyc.mutation(api.nodes.create, { parentId: project, title: "A", type: "task", status: "pending", priority: "p0", assigneeId: LYC.subject });
    const b = await lyc.mutation(api.nodes.create, { parentId: project, title: "B", type: "task", status: "in_progress" });
    const link = await lyc.mutation(api.links.addDependency, { fromId: a, toId: b });
    // 重复连线不会多一条；反向连线（直接成环）被拒
    expect(await lyc.mutation(api.links.addDependency, { fromId: a, toId: b })).toBe(link);
    await expect(lyc.mutation(api.links.addDependency, { fromId: b, toId: a })).rejects.toThrow(/CYCLE/);
    await expect(lyc.mutation(api.links.addDependency, { fromId: a, toId: a })).rejects.toThrow(/INVALID_LINK/);

    let rows = await lyc.query(api.tasks.list, {});
    const ra = rows.find((r) => r._id === a)!;
    expect(ra).toMatchObject({ title: "A", status: "pending", priority: "p0", assigneeId: LYC.subject, openDeps: 1 });
    expect(ra.project?._id).toBe(project);
    expect(ra.dependsOn.map((d) => d._id)).toEqual([b]);
    expect(rows.find((r) => r._id === b)!.blocking.map((d) => d._id)).toEqual([a]);
    // 没有状态的节点（项目）不在任务列表里
    expect(rows.some((r) => r._id === project)).toBe(false);

    await lyc.mutation(api.nodes.update, { nodeId: b, status: "done" });
    rows = await lyc.query(api.tasks.list, {});
    expect(rows.find((r) => r._id === a)!.openDeps).toBe(0);
    expect(rows.find((r) => r._id === b)!.completedAt).toBeTypeOf("number");

    await lyc.mutation(api.links.remove, { linkId: link });
    rows = await lyc.query(api.tasks.list, {});
    expect(rows.find((r) => r._id === a)!.dependsOn).toEqual([]);
  });

  test("好几个上一层 / 下一层：一条「同时服务于」连线两头都看得到，删掉后两头都没了", async () => {
    const { lyc, ids } = await setup();
    const p1 = await lyc.mutation(api.nodes.create, { parentId: ids.teamRoot, title: "P1", type: "task", status: "pending" });
    const p2 = await lyc.mutation(api.nodes.create, { parentId: ids.teamRoot, title: "P2", type: "task", status: "pending" });
    const c = await lyc.mutation(api.nodes.create, { parentId: p1, title: "C", type: "task", status: "pending" });
    // P2 也是 C 的上一层（C 的主上一层还是 P1）
    const link = await lyc.mutation(api.links.addServes, { fromId: p2, toId: c });
    let rows = await lyc.query(api.tasks.list, {});
    const rc = rows.find((r) => r._id === c)!;
    expect(rc.parent?._id).toBe(p1);
    expect(rc.alsoParents).toEqual([expect.objectContaining({ _id: p2, linkId: link })]);
    expect(rows.find((r) => r._id === p2)!.alsoChildren).toEqual([expect.objectContaining({ _id: c, linkId: link })]);
    // 变更记录写成「挂到下面」，不是「依赖」
    const log = await lyc.query(api.activity.forNode, { nodeId: p2 });
    expect(log[0]).toMatchObject({ action: "link_add", linkKind: "serves" });

    await lyc.mutation(api.links.remove, { linkId: link });
    rows = await lyc.query(api.tasks.list, {});
    expect(rows.find((r) => r._id === c)!.alsoParents).toEqual([]);
    expect(rows.find((r) => r._id === p2)!.alsoChildren).toEqual([]);
  });

  test("上一层 / 下一层 / 层级，以及改上一层（移动）", async () => {
    const { lyc, ids } = await setup();
    const project = await lyc.mutation(api.nodes.create, { parentId: ids.teamRoot, title: "雪季", type: "project" });
    const a = await lyc.mutation(api.nodes.create, { parentId: project, title: "A", type: "task", status: "pending" });
    const sub = await lyc.mutation(api.nodes.create, { parentId: a, title: "A1", type: "task", status: "done" });
    const bullet = await lyc.mutation(api.nodes.create, { parentId: a, title: "要点", type: "bullet" });

    let rows = await lyc.query(api.tasks.list, {});
    const ra = rows.find((r) => r._id === a)!;
    expect(ra.parent).toMatchObject({ _id: project, title: "雪季", type: "project" });
    expect(ra.children.map((c) => c._id).sort()).toEqual([sub, bullet].sort());
    // 人生根(0) → EverHarvest 根(1) → 项目(2) → A(3) → A1(4)
    expect(ra.depth).toBe(3);
    expect(rows.find((r) => r._id === sub)!.depth).toBe(4);

    // 候选里有同空间的全部节点；把 A 挂到空间根下面，子任务跟着上移一层
    const options = await lyc.query(api.tasks.parentOptions, { workspaceId: ids.teamWs });
    expect(options.map((o) => o._id)).toEqual(expect.arrayContaining([ids.teamRoot, project, a, sub]));
    expect(options.find((o) => o._id === sub)!.ancestorIds).toContain(a);
    await lyc.mutation(api.nodes.move, { nodeId: a, parentId: ids.teamRoot });
    rows = await lyc.query(api.tasks.list, {});
    expect(rows.find((r) => r._id === a)!.parent?._id).toBe(ids.teamRoot);
    expect(rows.find((r) => r._id === sub)!.depth).toBe(3);

    // 删除的子节点不算在下一层里
    await lyc.mutation(api.nodes.remove, { nodeId: bullet });
    rows = await lyc.query(api.tasks.list, {});
    expect(rows.find((r) => r._id === a)!.children.map((c) => c._id)).toEqual([sub]);
  });

  test("指派给 AI、写备注、删除的任务不再出现", async () => {
    const { lyc, ids } = await setup();
    await lyc.mutation(api.nodes.update, { nodeId: ids.teamChild, status: "pending", assigneeId: "ai", notes: "n" });
    let rows = await lyc.query(api.tasks.list, {});
    expect(rows.find((r) => r._id === ids.teamChild)).toMatchObject({ assigneeId: "ai", notes: "n" });
    await lyc.mutation(api.nodes.update, { nodeId: ids.teamChild, assigneeId: null, notes: null });
    rows = await lyc.query(api.tasks.list, {});
    expect(rows.find((r) => r._id === ids.teamChild)!.assigneeId).toBeUndefined();
    await lyc.mutation(api.nodes.remove, { nodeId: ids.teamChild });
    rows = await lyc.query(api.tasks.list, {});
    expect(rows.some((r) => r._id === ids.teamChild)).toBe(false);
  });
});

describe("areas（领域多选）", () => {
  test("没设过就按树推算；设过之后以设的为准（可以清空），变更记录里有加 / 去掉领域", async () => {
    const { lyc, ids } = await setup();
    await lyc.mutation(api.nodes.update, { nodeId: ids.teamChild, status: "pending" });
    const row = async () => (await lyc.query(api.tasks.list, {})).find((r) => r._id === ids.teamChild)!;
    // 直接挂在空间根下面：空间的根不算领域，推算不出来
    expect((await row()).areas).toEqual([]);
    const ops = await lyc.mutation(api.nodes.create, { parentId: ids.teamRoot, title: "运营", type: "area" });
    const sales = await lyc.mutation(api.nodes.create, { parentId: ids.teamRoot, title: "销售", type: "area" });
    await lyc.mutation(api.areas.set, { nodeId: ids.teamChild, areaIds: [ops, sales, ops] });
    expect((await row()).areas.map((a) => a.title)).toEqual(["运营", "销售"]);
    expect((await row()).area?._id).toBe(ops);
    await lyc.mutation(api.areas.set, { nodeId: ids.teamChild, areaIds: [] });
    expect((await row()).areas).toEqual([]);
    const history = await lyc.query(api.activity.forNode, { nodeId: ids.teamChild });
    expect(history.filter((h) => h.action === "area_add").map((h) => h.other?.title).sort()).toEqual(["运营", "销售"].sort());
    expect(history.filter((h) => h.action === "area_remove").map((h) => h.other?.title).sort()).toEqual(["运营", "销售"].sort());
  });

  test("依赖不能形成任何长度的环；回收站里的节点不算", async () => {
    const { lyc, ids } = await setup();
    const mk = (title: string) => lyc.mutation(api.nodes.create, { parentId: ids.teamRoot, title, type: "task", status: "pending" });
    const [a, b, c, d] = [await mk("A"), await mk("B"), await mk("C"), await mk("D")];
    // A 依赖 B，B 依赖 C，C 依赖 D
    await lyc.mutation(api.links.addDependency, { fromId: a, toId: b });
    await lyc.mutation(api.links.addDependency, { fromId: b, toId: c });
    await lyc.mutation(api.links.addDependency, { fromId: c, toId: d });
    await expect(lyc.mutation(api.links.addDependency, { fromId: d, toId: a })).rejects.toThrow(/CYCLE/);
    await expect(lyc.mutation(api.links.addDependency, { fromId: c, toId: a })).rejects.toThrow(/CYCLE/);
    // 不成环的（菱形）可以
    await lyc.mutation(api.links.addDependency, { fromId: a, toId: d });
    // 中间的 C 进了回收站：链断了，D → A 不再成环
    await lyc.mutation(api.nodes.remove, { nodeId: c });
    await lyc.mutation(api.links.addDependency, { fromId: d, toId: b });
  });

  test("同时服务于（serves）：可以成环，不能连自己，不重复；graph.links 列出两种线", async () => {
    const { lyc, ids } = await setup();
    const mk = (title: string) => lyc.mutation(api.nodes.create, { parentId: ids.teamRoot, title, type: "task" });
    const [a, b] = [await mk("A"), await mk("B")];
    const s1 = await lyc.mutation(api.links.addServes, { fromId: a, toId: b });
    expect(await lyc.mutation(api.links.addServes, { fromId: a, toId: b })).toBe(s1);
    await lyc.mutation(api.links.addServes, { fromId: b, toId: a });
    await expect(lyc.mutation(api.links.addServes, { fromId: a, toId: a })).rejects.toThrow(/INVALID_LINK/);
    const dep = await lyc.mutation(api.links.addDependency, { fromId: a, toId: b });
    const links = await lyc.query(api.graph.links, {});
    expect(links.filter((l) => l.kind === "serves")).toHaveLength(2);
    expect(links.find((l) => l._id === dep)).toMatchObject({ fromId: a, toId: b, kind: "depends_on" });
    // 删掉一端（进回收站）后两端都要可见才列出
    await lyc.mutation(api.nodes.remove, { nodeId: b });
    expect(await lyc.query(api.graph.links, {})).toEqual([]);
    await lyc.mutation(api.links.remove, { linkId: s1 }).catch(() => undefined);
  });

  test("换空间（changeWorkspace）：整棵子树迁移、清理不可指派负责人与旧属性、按同名映射领域、权限与根保护", async () => {
    const { lyc, cxuq, ids } = await setup();
    const teamOps = await lyc.mutation(api.nodes.create, { parentId: ids.teamRoot, title: "运营", type: "area" });
    const teamSales = await lyc.mutation(api.nodes.create, { parentId: ids.teamRoot, title: "销售", type: "area" });
    const personalOps = await lyc.mutation(api.nodes.create, { parentId: ids.personalRoot, title: "运营", type: "area" });
    const propId = await lyc.mutation(api.properties.create, { workspaceId: ids.teamWs, name: "渠道", type: "text" });

    const task = await lyc.mutation(api.nodes.create, {
      parentId: ids.teamRoot,
      title: "跨空间任务",
      type: "task",
      status: "pending",
      assigneeId: CXUQ.subject,
    });
    const sub = await lyc.mutation(api.nodes.create, {
      parentId: task,
      title: "子任务",
      type: "task",
      status: "done",
      assigneeId: "ai",
    });
    await lyc.mutation(api.areas.set, { nodeId: task, areaIds: [teamOps, teamSales] });
    await lyc.mutation(api.properties.setValue, { nodeId: task, propertyId: propId, value: "小红书" });

    // 无权访问目标空间时拒绝
    await expect(cxuq.mutation(api.nodes.changeWorkspace, { nodeId: task, workspaceId: ids.personalWs })).rejects.toThrow(/NOT_FOUND/);
    // 空间根节点不能换空间
    await expect(lyc.mutation(api.nodes.changeWorkspace, { nodeId: ids.teamRoot, workspaceId: ids.personalWs })).rejects.toThrow(/ROOT_LOCKED/);

    // LYC 把任务（含子任务）从 EverHarvest 移到私人空间
    await lyc.mutation(api.nodes.changeWorkspace, { nodeId: task, workspaceId: ids.personalWs });
    const rows = await lyc.query(api.tasks.list, {});
    const movedTask = rows.find((r) => r._id === task)!;
    const movedSub = rows.find((r) => r._id === sub)!;

    expect(movedTask.workspaceId).toBe(ids.personalWs);
    expect(movedTask.parent?._id).toBe(ids.personalRoot);
    expect(movedTask.depth).toBe(1);
    // cxuq 不在私人空间 → 负责人清空；ai 保留
    expect(movedTask.assigneeId).toBeUndefined();
    expect(movedSub.workspaceId).toBe(ids.personalWs);
    expect(movedSub.depth).toBe(2);
    expect(movedSub.assigneeId).toBe("ai");
    // 同名领域「运营」映射到私人空间，「销售」丢弃；旧空间自定义属性清空
    expect(movedTask.areas.map((a) => a._id)).toEqual([personalOps]);
    expect(movedTask.props).toEqual({});
    // cxuq 不再看得到这个任务
    const cxuqRows = await cxuq.query(api.tasks.list, {});
    expect(cxuqRows.some((r) => r._id === task || r._id === sub)).toBe(false);
  });
});
