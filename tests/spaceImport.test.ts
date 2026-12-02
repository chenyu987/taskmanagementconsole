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
