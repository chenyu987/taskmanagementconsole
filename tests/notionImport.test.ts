import { describe, expect, test } from "vitest";
import { api, internal } from "../convex/_generated/api";
import { claimInvitesForUser } from "../convex/memberships";
import { CXUQ, LYC, SECRET, expectNoPrivateData, setup } from "./fixtures";

const NEW = "new@example.com";

/** 在 EverHarvest 里加一个已邀请、还没注册的成员 */
async function withPendingInvite() {
  const s = await setup();
  await s.t.run(async (ctx) => {
    await ctx.db.insert("memberships", { workspaceId: s.ids.teamWs, email: NEW, role: "member", createdAt: 0 });
  });
  return s;
}

const base = { status: "pending" as const, dependsOn: [], createdAt: 1 };

describe("Notion 导入（notionImport.importTasks）", () => {
  test("按 Notion 顺序建领域 / 项目 / 任务 / 依赖；重复运行不重复建", async () => {
    const { t, lyc, ids } = await withPendingInvite();
    const args = {
      names: [
        { email: LYC.email, name: "LYC" },
        { email: NEW, name: "cxuq" },
      ],
      projects: [
        { notionId: "p-season", title: "雪季", space: "team" as const, priority: "p0" as const },
        { notionId: "p-career", title: "Career", space: "personal" as const, area: "求职" },
      ],
      tasks: [
        { ...base, notionId: "t1", title: "B 任务", status: "in_progress" as const, space: "team" as const, project: "p-season", assignee: NEW },
        { ...base, notionId: "t2", title: "A 任务", status: "in_progress" as const, space: "team" as const, assignee: LYC.email, dependsOn: ["t1"] },
        { ...base, notionId: "t3", title: `投简历 ${SECRET}`, status: "done" as const, space: "personal" as const, area: "求职", project: "p-career", assignee: "ai", completedDate: "2026-11-24" },
        { ...base, notionId: "t4", title: "没有领域", space: "personal" as const, assignee: LYC.email },
      ],
    };
    const first = await t.mutation(internal.notionImport.importTasks, args);
    expect(first).toEqual({ areas: 1, projects: 2, tasks: 4, links: 1 });
    expect(await t.mutation(internal.notionImport.importTasks, args)).toMatchObject({ tasks: 4, links: 0 });

    const rows = await lyc.query(api.tasks.list, {});
    expect(rows).toHaveLength(4);
    const byTitle = (s: string) => rows.find((r) => r.title.startsWith(s))!;
    // 顺序：同一状态内按 Notion 的顺序（sortKey）
    expect(byTitle("B").sortKey < byTitle("A").sortKey).toBe(true);
    expect(byTitle("B").assigneeId).toBe(`invite:${NEW}`);
    expect(byTitle("B").project?.title).toBe("雪季");
    expect(byTitle("B").area?._id).toBe(ids.teamRoot);
    expect(byTitle("A").dependsOn.map((d) => d.title)).toEqual(["B 任务"]);
    expect(byTitle("投简历")).toMatchObject({ assigneeId: "ai", status: "done" });
    expect(byTitle("投简历").area?.title).toBe("求职");
    expect(byTitle("投简历").completedAt).toBe(Date.UTC(2026, 10, 24, 12));
    expect(byTitle("没有领域").area).toBeNull();
    expect(byTitle("没有领域").parent?._id).toBe(ids.personalRoot);

    const people = await lyc.query(api.tasks.people, {});
    expect(people.find((p) => p.isMe)!.name).toBe("LYC");
    expect(people.find((p) => p.userId === `invite:${NEW}`)).toMatchObject({ name: "cxuq", pending: true });
  });

  test("指派给已邀请的人：只能在对方被邀请的空间里；注册后换成真正的用户 id", async () => {
    const { t, lyc, ids } = await withPendingInvite();
    await lyc.mutation(api.nodes.update, { nodeId: ids.teamChild, status: "pending", assigneeId: `invite:${NEW}` });
    // 私人空间没有邀请过这个人
    await expect(
      lyc.mutation(api.nodes.update, { nodeId: ids.personalChild, assigneeId: `invite:${NEW}` }),
    ).rejects.toThrow(/INVALID_ASSIGNEE/);
    await t.run((ctx) => claimInvitesForUser(ctx, "user_new", NEW));
    const rows = await lyc.query(api.tasks.list, {});
    expect(rows.find((r) => r._id === ids.teamChild)!.assigneeId).toBe("user_new");
    // 已经注册了，占位就不能再用
    await expect(
      lyc.mutation(api.nodes.update, { nodeId: ids.teamChild, assigneeId: `invite:${NEW}` }),
    ).rejects.toThrow(/INVALID_ASSIGNEE/);
  });

  test("cxuq 看不到私人领域、私人项目和私人空间的成员", async () => {
    const { t, cxuq, ids } = await withPendingInvite();
    await t.mutation(internal.notionImport.importTasks, {
      names: [],
      projects: [{ notionId: "p", title: `私人项目 ${SECRET}`, space: "personal", area: `领域 ${SECRET}` }],
      tasks: [
        { ...base, notionId: "a", title: `私人 ${SECRET}`, space: "personal", project: "p" },
        { ...base, notionId: "b", title: "团队", space: "team", assignee: CXUQ.email },
      ],
    });
    const rows = await cxuq.query(api.tasks.list, {});
    expect(rows.map((r) => r.title)).toEqual(["团队"]);
    expectNoPrivateData(rows, [ids.personalWs, ids.personalRoot, ids.personalChild]);
    const people = await cxuq.query(api.tasks.people, {});
    expect(people.every((p) => p.workspaceIds.every((w) => w === ids.teamWs))).toBe(true);
    expectNoPrivateData(people, [ids.personalWs]);
  });
});
