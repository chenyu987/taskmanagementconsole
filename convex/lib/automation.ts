import type { Doc, Id } from "../_generated/dataModel";
import type { QueryCtx } from "../_generated/server";
import type { Viewer } from "./access";
import { buildSummary } from "./dailySummary";
import { dayRange } from "./schedule";

const AI_ASSIGNEE = "ai";
const INVITE_PREFIX = "invite:";

export type DayTask = { _id: Id<"nodes">; title: string; person: string | null; workspaceId: Id<"workspaces">; logged: boolean };

/** 自动任务实际包括的空间：设置里勾的（空 = 全部）和主人现在还能看到的取交集（权限规则 7：按空间分别取数） */
export function scopeOf(viewer: Viewer, a: Pick<Doc<"automations">, "config">): Id<"workspaces">[] {
  const all = [...viewer.workspaceIds];
  return a.config.workspaceIds.length ? all.filter((w) => a.config.workspaceIds.includes(w)) : all;
}

/** 某一天（自动任务的时区）完成的任务，按主人的权限、按空间用索引取 */
export async function completedOn(
  ctx: QueryCtx,
  viewer: Viewer,
  a: Pick<Doc<"automations">, "config" | "timeZone">,
  date: string,
): Promise<DayTask[]> {
  const [start, end] = dayRange(date, a.timeZone);
  const out: (DayTask & { completedAt: number })[] = [];
  for (const workspaceId of scopeOf(viewer, a)) {
    const names = new Map<string, string>();
    for (const m of await ctx.db.query("memberships").withIndex("by_workspace_email", (q) => q.eq("workspaceId", workspaceId)).collect()) {
      const name = m.displayName ?? m.email.split("@")[0];
      if (m.userId) names.set(m.userId, name);
      names.set(`${INVITE_PREFIX}${m.email}`, name);
    }
    const nodes = await ctx.db
      .query("nodes")
      .withIndex("by_workspace_completedAt", (q) => q.eq("workspaceId", workspaceId).gte("completedAt", start).lt("completedAt", end))
      .collect();
    for (const n of nodes) {
      if (n.deletedAt !== undefined || n.status !== "done") continue;
      const person = !n.assigneeId ? null : n.assigneeId === AI_ASSIGNEE ? "AI" : (names.get(n.assigneeId) ?? null);
      out.push({ _id: n._id, title: n.title, person, workspaceId, logged: n.logged === true, completedAt: n.completedAt! });
    }
  }
  return out.sort((x, y) => x.completedAt - y.completedAt).map(({ completedAt: _, ...t }) => t);
}

/** 自动任务主人的登录邮箱（成员资格上的 email，和设置页「我的账号」显示的一样）。日历只能写进这个邮箱的日历 */
export async function ownerEmail(ctx: QueryCtx, userId: string): Promise<string | null> {
  const m = await ctx.db.query("memberships").withIndex("by_user", (q) => q.eq("userId", userId)).first();
  return m?.email ?? null;
}

export const NO_ASSIGNEE = "没有负责人";
export const SOURCE = "来源：TaskTree";

/** 不用 AI 的总结（预览、没配 Gemini 或 Gemini 出错时用） */
export function summarize(a: Pick<Doc<"automations">, "config">, tasks: readonly DayTask[]) {
  return buildSummary(tasks, { prefix: a.config.titlePrefix, noAssignee: NO_ASSIGNEE, source: SOURCE });
}
