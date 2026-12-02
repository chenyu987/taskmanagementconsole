import { describe, expect, test } from "vitest";
import { api } from "../convex/_generated/api";
import type { Id } from "../convex/_generated/dataModel";
import { noteTextFromJson } from "../convex/lib/noteText";
import { SECRET, expectError, expectNoPrivateData, setup } from "./fixtures";

/** BlockNote 存进去的 ProseMirror JSON 长这样：doc → blockGroup → blockContainer → paragraph / heading */
function doc(...paras: string[]) {
  return JSON.stringify({
    type: "doc",
    content: [
      {
        type: "blockGroup",
        content: paras.map((text, i) => ({
          type: "blockContainer",
          attrs: { id: String(i) },
          content: [{ type: i === 0 ? "heading" : "paragraph", content: text ? [{ type: "text", text }] : [] }],
        })),
      },
    ],
  });
}

const notesSetup = setup;

describe("长笔记（notes）", () => {
  test("纯文本：块之间换行，坏 JSON 返回空", () => {
    expect(noteTextFromJson(doc("标题", "第一段", "", "第二段"))).toBe("标题\n第一段\n第二段");
    expect(noteTextFromJson("{oops")).toBe("");
  });

  test("LYC 写私人笔记：noteText 更新，变更记录合并成一条「编辑了笔记」", async () => {
    const { lyc, ids, t } = await notesSetup();
    const id = ids.personalChild;
    await lyc.mutation(api.notes.submitSnapshot, { id, version: 1, content: doc("计划", "每周跑三次") });
    expect((await lyc.query(api.notes.getSnapshot, { id })).content).toContain("每周跑三次");
    let node = await t.run((ctx) => ctx.db.get(id));
    expect(node!.noteText).toBe("计划\n每周跑三次");

    await lyc.mutation(api.notes.submitSnapshot, { id, version: 2, content: doc("计划", "每周跑四次") });
    node = await t.run((ctx) => ctx.db.get(id));
    expect(node!.noteText).toBe("计划\n每周跑四次");
    const log = await lyc.query(api.activity.forNode, { nodeId: id });
    expect(log.filter((r) => r.action === "note")).toHaveLength(1);
  });

  test("cxuq 读不到、写不了私人笔记；EverHarvest 的笔记两个人都能编辑", async () => {
    const { lyc, cxuq, ids } = await notesSetup();
    await lyc.mutation(api.notes.submitSnapshot, { id: ids.personalChild, version: 1, content: doc(`私人 ${SECRET}`) });

    for (const q of [
      cxuq.query(api.notes.getSnapshot, { id: ids.personalChild }),
      cxuq.query(api.notes.latestVersion, { id: ids.personalChild }),
      cxuq.query(api.notes.getSteps, { id: ids.personalChild, version: 0 }),
      cxuq.mutation(api.notes.submitSnapshot, { id: ids.personalChild, version: 2, content: doc("x") }),
      cxuq.mutation(api.notes.submitSteps, { id: ids.personalChild, version: 1, clientId: "c", steps: [] }),
    ]) {
      await expectError(q, "NOT_FOUND");
    }
    // 不是节点 id 的字符串也一样 NOT_FOUND
    await expectError(cxuq.query(api.notes.getSnapshot, { id: "whatever" as Id<"nodes"> }), "NOT_FOUND");

    await cxuq.mutation(api.notes.submitSnapshot, { id: ids.teamChild, version: 1, content: doc("雪票", "先问价") });
    expect((await lyc.query(api.notes.getSnapshot, { id: ids.teamChild })).content).toContain("先问价");
    expectNoPrivateData(await cxuq.query(api.exportData.all, {}), [ids.personalChild]);
  });

  test("回收站里的节点：笔记视为不存在", async () => {
    const { lyc, ids } = await notesSetup();
    await lyc.mutation(api.notes.submitSnapshot, { id: ids.personalChild, version: 1, content: doc("a") });
    await lyc.mutation(api.nodes.remove, { nodeId: ids.personalChild });
    await expectError(lyc.query(api.notes.getSnapshot, { id: ids.personalChild }), "NOT_FOUND");
  });

  test("导出带上笔记全文", async () => {
    const { lyc, ids } = await notesSetup();
    await lyc.mutation(api.notes.submitSnapshot, { id: ids.teamChild, version: 1, content: doc("雪票", "先问价") });
    const all = await lyc.query(api.exportData.all, {});
    const n = all.nodes.find((x) => x._id === ids.teamChild)!;
    expect(n.noteText).toBe("雪票\n先问价");
    expect(JSON.stringify(n.noteDoc)).toContain("先问价");
  });

  test("未登录读不到", async () => {
    const { t, ids } = await notesSetup();
    await expectError(t.query(api.notes.getSnapshot, { id: ids.teamChild }), "UNAUTHENTICATED");
  });
});

describe("大纲里的笔记标记", () => {
  test("outline 只给 hasNote，不下发笔记全文", async () => {
    const { lyc, ids } = await setup();
    await lyc.mutation(api.notes.submitSnapshot, { id: ids.teamChild, version: 1, content: doc("雪票", "先问价") });
    const { nodes } = await lyc.query(api.nodes.outline, {});
    const team = nodes.find((n) => n._id === ids.teamChild)!;
    expect(team.hasNote).toBe(true);
    expect("noteText" in team).toBe(false);
    expect(nodes.find((n) => n._id === ids.teamRoot)!.hasNote).toBe(false);
  });
});
