import { describe, expect, test } from "vitest";
import { api, internal } from "../convex/_generated/api";
import { LYC, expectError, setup } from "./fixtures";

/** 把一棵树导入成新空间（convex/spaceImport.ts） */
const TREE = {
  email: LYC.email,
  spaceName: "分层",
  nodes: [
    { key: "base", title: "基础", type: "vision" },
    { key: "sleep", title: "睡眠", type: "task", parent: "base", status: "in_progress" as const, priority: "p0" as const },
    { key: "move", title: "运动", type: "task", parent: "base", status: "pending" as const },
    { key: "energy", title: "精力", type: "project", parent: "sleep", status: "done" as const },
  ],
  serves: [{ from: "move", to: "energy" }],
  levelNames: { "1": "身体", "2": "能量" },
};

describe("spaceImport.importSpace", () => {
  test("新建独立空间：只有本人看得到；层级、连线、层级名字、进度都对", async () => {
    const { t, lyc, cxuq } = await setup();
    const res = await t.mutation(internal.spaceImport.importSpace, TREE);
    expect(res.nodes).toBe(4);

    const me = await lyc.query(api.viewer.me, {});
    expect(me?.workspaces.map((w) => w.name)).toContain("分层");
    expect((await cxuq.query(api.viewer.me, {}))?.workspaces.map((w) => w.name)).not.toContain("分层");

    const outline = await lyc.query(api.nodes.outline, {});
    const byTitle = new Map(outline.nodes.map((n) => [n.title, n]));
    // 独立一棵树：根是第 0 层，不挂在别的空间下面
    expect(outline.rootIds).toContain(res.rootNodeId);
    expect(byTitle.get("基础")!.parentId).toBeUndefined();
    expect(byTitle.get("睡眠")!.parentId).toBe(res.rootNodeId);
    expect(byTitle.get("精力")!.parentId).toBe(byTitle.get("睡眠")!._id);
    expect(byTitle.get("睡眠")!.rollup).toEqual({ done: 1, total: 1 });

    const links = await lyc.query(api.graph.links, {});
    expect(links.some((l) => l.kind === "serves" && l.fromId === byTitle.get("运动")!._id && l.toId === byTitle.get("精力")!._id)).toBe(true);
    expect(await lyc.query(api.savedViews.levelNames, {})).toEqual({ [res.workspaceId]: { "1": "身体", "2": "能量" } });

    const tasks = await lyc.query(api.tasks.list, {});
    const sleep = tasks.find((x) => x.title === "睡眠")!;
    expect(sleep.assigneeId).toBe(LYC.subject);
    expect(sleep.priority).toBe("p0");
    expect(sleep.depth).toBe(1);
  });

  test("同名空间不重复导入；根不能有父节点；父节点要排在前面", async () => {
    const { t } = await setup();
    await t.mutation(internal.spaceImport.importSpace, TREE);
    await expectError(t.mutation(internal.spaceImport.importSpace, TREE), "EXISTS");
    await expectError(
      t.mutation(internal.spaceImport.importSpace, { ...TREE, spaceName: "b", nodes: [{ key: "x", title: "x", type: "task", parent: "y" }] }),
      "INVALID_VALUE",
    );
    await expectError(
      t.mutation(internal.spaceImport.importSpace, { ...TREE, spaceName: "c", nodes: [TREE.nodes[0], { key: "a", title: "a", type: "task", parent: "later" }] }),
      "INVALID_VALUE",
    );
  });
});

describe("spaceImport.clearStatuses + 任务表里没有状态的任务", () => {
  test("清掉这个空间的状态 / 优先级 / 负责人 / 进度；任务仍在任务表里，状态为空；别的空间不动", async () => {
    const { t, lyc, cxuq } = await setup();
    const res = await t.mutation(internal.spaceImport.importSpace, TREE);
    const before = (await lyc.query(api.tasks.list, {})).filter((x) => x.workspaceId !== res.workspaceId);

    const out = await t.mutation(internal.spaceImport.clearStatuses, { email: LYC.email, spaceName: "分层" });
    expect(out).toEqual({ nodes: 4, cleared: 4 });

    const tasks = await lyc.query(api.tasks.list, {});
    const mine = tasks.filter((x) => x.workspaceId === res.workspaceId);
    // type = task 的两项（睡眠、运动）留在任务表里，状态为空；精力是 project，没有状态就不进任务表
    expect(mine.map((x) => x.title).sort()).toEqual(["睡眠", "运动"]);
    for (const x of mine) {
      expect(x.status).toBeUndefined();
      expect(x.priority).toBeUndefined();
      expect(x.assigneeId).toBeUndefined();
    }
    expect(tasks.filter((x) => x.workspaceId !== res.workspaceId)).toEqual(before);
    const outline = await lyc.query(api.nodes.outline, {});
    expect(outline.nodes.filter((n) => n.workspaceId === res.workspaceId).every((n) => n.rollup === undefined)).toBe(true);

    // cxuq 的任务表里没有这个空间的东西
    expect((await cxuq.query(api.tasks.list, {})).some((x) => x.workspaceId === res.workspaceId)).toBe(false);
    await expectError(t.mutation(internal.spaceImport.clearStatuses, { email: LYC.email, spaceName: "没有这个" }), "NOT_FOUND");
  });
});

describe("spaceImport.retype", () => {
  test("把这个空间里项目改成任务：任务表里多出来；空间根和别的空间不动", async () => {
    const { t, lyc } = await setup();
    const res = await t.mutation(internal.spaceImport.importSpace, TREE);
    await t.mutation(internal.spaceImport.clearStatuses, { email: LYC.email, spaceName: "分层" });
    const before = (await lyc.query(api.tasks.list, {})).filter((x) => x.workspaceId !== res.workspaceId);
    expect(await t.mutation(internal.spaceImport.retype, { email: LYC.email, spaceName: "分层", from: ["project", "vision"], to: "task" })).toEqual({ changed: 1 });
    const tasks = await lyc.query(api.tasks.list, {});
    expect(tasks.filter((x) => x.workspaceId === res.workspaceId).map((x) => x.title).sort()).toEqual(["睡眠", "精力", "运动"]);
    expect(tasks.filter((x) => x.workspaceId !== res.workspaceId)).toEqual(before);
    const outline = await lyc.query(api.nodes.outline, {});
    expect(outline.nodes.find((n) => n._id === res.rootNodeId)!.type).toBe("vision");
  });
});
