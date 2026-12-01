import type { ActivityItem } from "@/features/activity/ActivityView";

/** 示例页共用的变更记录样例（时间相对「现在」生成，截图里总是今天和昨天） */
export function sampleActivity(now = Date.now()): ActivityItem[] {
  const today = new Date(now);
  const at = (dayOffset: number, h: number, m: number) =>
    new Date(today.getFullYear(), today.getMonth(), today.getDate() + dayOffset, h, m).getTime();
  const E = "e";
  const P = "p";
  const node = (id: string, title: string) => ({ _id: id, title, type: "task" });
  return [
    { _id: "a1", at: at(0, 10, 42), actorId: "team", actorKind: "user", action: "update", workspaceId: E, node: node("ikon", "更新 Ikon Pass 价格表"), fields: { status: { from: "pending", to: "in_progress" }, estimatedHours: { from: null, to: 3 } } },
    { _id: "a2", at: at(0, 10, 15), actorId: "lyc", actorKind: "user", action: "comment", workspaceId: E, node: node("epic", "确认 Epic Pass 团购报价"), body: "Vail 那边说周三前回复，先别改价格。" },
    { _id: "a3", at: at(0, 9, 30), actorId: "lyc", actorKind: "user", action: "link_add", workspaceId: E, node: node("listing", "上架页面文案（中英文）"), other: { _id: "ikon", title: "更新 Ikon Pass 价格表" } },
    { _id: "a4", at: at(0, 9, 2), actorId: "ai", actorKind: "ai", action: "update", workspaceId: E, node: node("faq", "整理客服常见问题"), fields: { status: { from: "pending", to: "done" } } },
    { _id: "a5", at: at(-1, 21, 40), actorId: "lyc", actorKind: "user", action: "create", workspaceId: P, node: node("run", "每周跑步 3 次"), parent: { _id: "health", title: "健康" } },
    { _id: "a6", at: at(-1, 18, 5), actorId: "team", actorKind: "user", action: "move", workspaceId: E, node: node("refund", "退款政策写清楚"), from: { _id: "e-root", title: "EverHarvest" }, to: { _id: "season", title: "2026–27 雪季上架" } },
    { _id: "a7", at: at(-1, 16, 20), actorId: "lyc", actorKind: "user", action: "update", workspaceId: E, node: node("refund", "退款政策写清楚"), fields: { dueDate: { from: null, to: "2026-12-05" }, assigneeId: { from: "team", to: "lyc" } } },
    { _id: "a8", at: at(-1, 11, 0), actorId: "lyc", actorKind: "user", action: "delete", workspaceId: P, node: { _id: "old", title: "旧的周计划", type: "task", deleted: true } },
  ];
}
