import { describe, expect, test } from "vitest";
import { api, internal } from "../convex/_generated/api";
import { claimInvitesForUser } from "../convex/memberships";
import { CXUQ, LYC, SECRET, expectNoPrivateData, setup } from "./fixtures";

/** 任务表里只看导入的行（夹具自带两个没设状态的任务节点，没有状态的任务也会列在任务表里） */
const imported = <T extends { _id: string }>(rows: T[], ids: { personalChild: string; teamChild: string }) =>
  rows.filter((r) => r._id !== ids.personalChild && r._id !== ids.teamChild);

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

    const rows = imported(await lyc.query(api.tasks.list, {}), ids);
    expect(rows).toHaveLength(4);
    const byTitle = (s: string) => rows.find((r) => r.title.startsWith(s))!;
    // 顺序：同一状态内按 Notion 的顺序（sortKey）
    expect(byTitle("B").sortKey < byTitle("A").sortKey).toBe(true);
    expect(byTitle("B").assigneeId).toBe(`invite:${NEW}`);
    expect(byTitle("B").project?.title).toBe("雪季");
    // Area = EverHarvest 的任务直接放在空间根下面；空间的根不算领域
    expect(byTitle("B").area).toBeNull();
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
    const rows = imported(await cxuq.query(api.tasks.list, {}), ids);
    expect(rows.map((r) => r.title)).toEqual(["团队"]);
    expectNoPrivateData(rows, [ids.personalWs, ids.personalRoot, ids.personalChild]);
    const people = await cxuq.query(api.tasks.people, {});
    expect(people.every((p) => p.workspaceIds.every((w) => w === ids.teamWs))).toBe(true);
    expectNoPrivateData(people, [ids.personalWs]);
  });

  test("importGoals：目标建在空间根的最前面，重复运行只更新；Planned 不设状态、不进任务表", async () => {
    const { t, lyc, cxuq, ids } = await withPendingInvite();
    const args = {
      goals: [
        { notionId: "g1", title: `职业转型 ${SECRET}`, space: "personal" as const, createdAt: 1 },
        { notionId: "g2", title: "业务体系", space: "team" as const, status: "in_progress" as const, dueDate: "2027-03-01", createdAt: 1 },
      ],
    };
    expect(await t.mutation(internal.notionImport.importGoals, args)).toEqual({ created: 2, updated: 0 });
    expect(await t.mutation(internal.notionImport.importGoals, args)).toEqual({ created: 0, updated: 2 });

    const outline = await lyc.query(api.nodes.outline, {});
    const g1 = outline.nodes.find((n) => n.title.startsWith("职业转型"))!;
    const g2 = outline.nodes.find((n) => n.title === "业务体系")!;
    expect(g1).toMatchObject({ type: "goal", parentId: ids.personalRoot });
    expect(g1.status).toBeUndefined();
    expect(g2).toMatchObject({ type: "goal", parentId: ids.teamRoot, status: "in_progress", dueDate: "2027-03-01" });
    // 排在已有子节点前面
    const firstTeamChild = outline.nodes.filter((n) => n.parentId === ids.teamRoot).sort((a, b) => (a.sortKey < b.sortKey ? -1 : 1))[0];
    expect(firstTeamChild._id).toBe(g2._id);
    expect((await lyc.query(api.tasks.list, {})).some((r) => r.title.startsWith("职业转型"))).toBe(false);
    expectNoPrivateData(await cxuq.query(api.nodes.outline, {}), [ids.personalRoot]);
  });

  test("importNotes：Notion 正文变成长笔记；已有笔记的不覆盖；找不到的跳过", async () => {
    const { t, lyc, cxuq, ids } = await withPendingInvite();
    await t.mutation(internal.notionImport.importTasks, {
      names: [],
      projects: [],
      tasks: [
        { ...base, notionId: "a", title: "私人任务", space: "personal" },
        { ...base, notionId: "b", title: "团队任务", space: "team" },
      ],
    });
    const doc = (text: string) => ({
      type: "doc",
      content: [{ type: "blockGroup", content: [{ type: "blockContainer", attrs: { id: "x" }, content: [{ type: "paragraph", content: [{ type: "text", text }] }] }] }],
    });
    const res = await t.mutation(internal.notionImport.importNotes, {
      notes: [
        { notionId: "a", doc: doc(`私人正文 ${SECRET}`) },
        { notionId: "b", doc: doc("团队正文") },
        { notionId: "missing", doc: doc("x") },
      ],
    });
    expect(res).toEqual({ created: 2, skipped: ["missing"] });
    const again = await t.mutation(internal.notionImport.importNotes, { notes: [{ notionId: "b", doc: doc("覆盖？") }] });
    expect(again).toEqual({ created: 0, skipped: ["b"] });

    const rows = imported(await lyc.query(api.tasks.list, {}), ids);
    expect(rows.every((r) => r.hasNote)).toBe(true);
    const team = (await cxuq.query(api.tasks.list, {})).find((r) => r.title === "团队任务")!;
    const snap = await cxuq.query(api.notes.getSnapshot, { id: team._id });
    expect(snap.content).toContain("团队正文");
    expect(snap.content).not.toContain("覆盖");
  });
});

describe("Notion 增量同步（notionImport.syncTasks）", () => {
  test("只改传进来的字段，不动顺序和位置；删掉的不恢复；新任务建在空间根最后；可以重复运行", async () => {
    const { t, lyc, ids } = await withPendingInvite();
    await t.mutation(internal.notionImport.importTasks, {
      names: [],
      projects: [],
      tasks: [
        { ...base, notionId: "t1", title: "一", space: "team" as const, dueDate: "2026-12-09" },
        { ...base, notionId: "t2", title: "二", space: "team" as const },
      ],
    });
    const before = imported(await lyc.query(api.tasks.list, {}), ids);
    const one = before.find((r) => r.title === "一")!;
    const two = before.find((r) => r.title === "二")!;
    await lyc.mutation(api.nodes.remove, { nodeId: two._id });

    const args = {
      updates: [
        { notionId: "t1", status: "done" as const, completedDate: "2026-12-01", logged: true, assignee: NEW },
        { notionId: "t2", status: "done" as const },
        { notionId: "missing", title: "x" },
      ],
      creates: [{ notionId: "t3", title: "新的", status: "in_progress" as const, space: "team" as const, assignee: NEW, createdAt: 5 }],
    };
    expect(await t.mutation(internal.notionImport.syncTasks, args)).toEqual({ updated: 1, created: 1, skipped: ["t2", "missing"] });
    expect(await t.mutation(internal.notionImport.syncTasks, { updates: [], creates: args.creates })).toMatchObject({ created: 0 });

    const rows = imported(await lyc.query(api.tasks.list, {}), ids);
    expect(rows.map((r) => r.title).sort()).toEqual(["一", "新的"]);
    const after = rows.find((r) => r.title === "一")!;
    expect(after).toMatchObject({ status: "done", logged: true, assigneeId: `invite:${NEW}`, dueDate: "2026-12-09", sortKey: one.sortKey, completedAt: Date.UTC(2026, 11, 1, 12) });
    const created = rows.find((r) => r.title === "新的")!;
    expect(created).toMatchObject({ assigneeId: `invite:${NEW}`, status: "in_progress" });
    expect(created.parent?._id).toBe(ids.teamRoot);
    expect(created.sortKey > one.sortKey).toBe(true);
  });
});
