import { describe, expect, test } from "vitest";
import { api } from "../convex/_generated/api";
import { setup } from "./fixtures";

describe("导出 JSON（exportData.all）", () => {
  test("格式和版本号；回收站里的节点和指向它的连线不导出", async () => {
    const { lyc, ids } = await setup();
    const a = await lyc.mutation(api.nodes.create, { parentId: ids.teamRoot, title: "A", type: "task", status: "pending" });
    const b = await lyc.mutation(api.nodes.create, { parentId: ids.teamRoot, title: "B", type: "task", status: "pending" });
    await lyc.mutation(api.links.addDependency, { fromId: a, toId: b });

    let out = await lyc.query(api.exportData.all, {});
    expect(out).toMatchObject({ format: "taskmanagementconsole-export", version: 1 });
    expect(out.links).toHaveLength(1);
    expect(out.nodes.find((n) => n._id === a)).toMatchObject({ title: "A", status: "pending", parentId: ids.teamRoot });
    expect(out.workspaces.find((w) => w._id === ids.teamWs)!.members.length).toBeGreaterThan(0);

    await lyc.mutation(api.nodes.remove, { nodeId: b });
    out = await lyc.query(api.exportData.all, {});
    expect(out.nodes.some((n) => n._id === b)).toBe(false);
    expect(out.links).toEqual([]);
  });

  test("不属于任何空间的账号导出为空", async () => {
    const { stranger } = await setup();
    const out = await stranger.query(api.exportData.all, {});
    expect(out.workspaces).toEqual([]);
    expect(out.nodes).toEqual([]);
  });
});
