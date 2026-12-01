import { ConvexError, v } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import { redactNode } from "./lib/access";
import { authedQuery } from "./lib/functions";

/**
 * 今日视图（默认首页）的数据。跨空间合并：对 viewer.workspaceIds 里的每个空间分别按索引取数再合并（权限规则 7），
 * LYC 拿到私人 + EverHarvest，cxuq 调同一个接口只有 EverHarvest。
 *
 * 「我的」= 指派给我，或者没有指派人。
 * - overdue：截止日早于今天、还没完成
 * - today：截止日是今天；或开始日已到、截止日未过；或正在进行；以及今天完成的（done = true）
 * - projects：type = project、未完成、正在进行或已有部分完成的子任务
 * - vision：任一可见空间里第一条 type = vision 的节点标题（不含空间根节点），放在页面顶部
 *
 * 「今天」以浏览器本地日期为准，所以由前端传入 today（YYYY-MM-DD）和本地零点的时间戳。
 */
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const CLOSED = new Set(["done", "cancelled"]);

export const get = authedQuery({
  args: { today: v.string(), dayStart: v.number() },
  handler: async (ctx, { today, dayStart }) => {
    if (!DATE.test(today)) throw new ConvexError({ code: "INVALID_DATE" });
    const me = ctx.viewer.userId;
    const docs = new Map<Id<"nodes">, Doc<"nodes"> | null>();
    const get = async (id: Id<"nodes">) => {
      if (!docs.has(id)) docs.set(id, await ctx.db.get(id));
      return docs.get(id) ?? null;
    };
    const redactCache = new Map<Id<"nodes">, Id<"workspaces"> | null>();
    const roots = new Set<Id<"nodes">>();
    for (const workspaceId of ctx.viewer.workspaceIds) {
      const ws = await ctx.db.get(workspaceId);
      if (ws?.rootNodeId) roots.add(ws.rootNodeId);
    }

    /** 可见祖先里去掉空间根节点后的最后两层，例如「运营 › 周会」 */
    const crumbs = async (n: Doc<"nodes">) => {
      const r = await redactNode(ctx, ctx.viewer, n, redactCache);
      const out: string[] = [];
      for (const id of r.ancestorIds) {
        if (roots.has(id)) continue;
        const a = await get(id);
        if (a && a.deletedAt === undefined) out.push(a.title);
      }
      return out.slice(-2);
    };
    const row = async (n: Doc<"nodes">) => ({
      _id: n._id,
      title: n.title,
      type: n.type,
      workspaceId: n.workspaceId,
      status: n.status!,
      assigneeId: n.assigneeId,
      priority: n.priority,
      startDate: n.startDate,
      dueDate: n.dueDate,
      completedAt: n.completedAt,
      crumbs: await crumbs(n),
    });

    const overdue: Doc<"nodes">[] = [];
    const todayNodes = new Map<Id<"nodes">, Doc<"nodes">>();
    const projects: Doc<"nodes">[] = [];
    let vision: string | null = null;
    const live = (n: Doc<"nodes">) => n.deletedAt === undefined && n.status !== undefined;
    const mine = (n: Doc<"nodes">) => n.assigneeId === undefined || n.assigneeId === me;

    for (const workspaceId of ctx.viewer.workspaceIds) {
      for (const assignee of [me, undefined]) {
        // 截止日早于今天（gte "" 排除没有截止日的：undefined 在索引里排在所有字符串前面）
        const late = await ctx.db
          .query("nodes")
          .withIndex("by_workspace_assignee_due", (q) =>
            q.eq("workspaceId", workspaceId).eq("assigneeId", assignee).gte("dueDate", "").lt("dueDate", today),
          )
          .collect();
        for (const n of late) if (live(n) && !CLOSED.has(n.status!)) overdue.push(n);

        // 截止日在今天或以后：今天到期，或开始日已到
        const upcoming = await ctx.db
          .query("nodes")
          .withIndex("by_workspace_assignee_due", (q) =>
            q.eq("workspaceId", workspaceId).eq("assigneeId", assignee).gte("dueDate", today),
          )
          .collect();
        for (const n of upcoming) {
          if (!live(n) || CLOSED.has(n.status!)) continue;
          if (n.dueDate === today || (n.startDate !== undefined && n.startDate <= today)) todayNodes.set(n._id, n);
        }
      }

      const active = await ctx.db
        .query("nodes")
        .withIndex("by_workspace_status", (q) => q.eq("workspaceId", workspaceId).eq("status", "in_progress"))
        .collect();
      for (const n of active) {
        if (live(n) && mine(n) && !(n.dueDate !== undefined && n.dueDate < today)) todayNodes.set(n._id, n);
      }

      const finished = await ctx.db
        .query("nodes")
        .withIndex("by_workspace_completedAt", (q) => q.eq("workspaceId", workspaceId).gte("completedAt", dayStart))
        .collect();
      for (const n of finished) if (live(n) && mine(n) && n.status === "done") todayNodes.set(n._id, n);

      const ps = await ctx.db
        .query("nodes")
        .withIndex("by_workspace_type", (q) => q.eq("workspaceId", workspaceId).eq("type", "project"))
        .collect();
      for (const p of ps) {
        if (p.deletedAt !== undefined || (p.status && CLOSED.has(p.status))) continue;
        const r = p.rollup;
        const partial = !!r && r.total > 0 && r.done > 0 && r.done < r.total;
        if (p.status === "in_progress" || partial) projects.push(p);
      }

      if (vision === null) {
        const vs = await ctx.db
          .query("nodes")
          .withIndex("by_workspace_type", (q) => q.eq("workspaceId", workspaceId).eq("type", "vision"))
          .take(10);
        vision = vs.find((n) => n.deletedAt === undefined && !roots.has(n._id))?.title ?? null;
      }
    }

    const PRI = { p0: 0, p1: 1, p2: 2 } as const;
    const byPriorityDue = (a: Doc<"nodes">, b: Doc<"nodes">) =>
      (a.priority ? PRI[a.priority] : 3) - (b.priority ? PRI[b.priority] : 3) ||
      (a.dueDate ?? "9999").localeCompare(b.dueDate ?? "9999") ||
      a.createdAt - b.createdAt;
    overdue.sort((a, b) => a.dueDate!.localeCompare(b.dueDate!) || byPriorityDue(a, b));
    const todayList = [...todayNodes.values()].sort(
      (a, b) =>
        Number(a.status === "done") - Number(b.status === "done") ||
        (a.status === "done" ? (a.completedAt ?? 0) - (b.completedAt ?? 0) : byPriorityDue(a, b)),
    );
    projects.sort((a, b) => a.createdAt - b.createdAt);

    return {
      vision,
      overdue: await Promise.all(overdue.map(row)),
      today: await Promise.all(todayList.map(row)),
      projects: await Promise.all(
        projects.map(async (p) => ({
          _id: p._id,
          title: p.title,
          workspaceId: p.workspaceId,
          done: p.rollup?.done ?? 0,
          total: p.rollup?.total ?? 0,
          crumbs: await crumbs(p),
        })),
      ),
    };
  },
});
