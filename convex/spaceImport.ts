import { generateKeyBetween } from "fractional-indexing";
import { ConvexError, v } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import { internalMutation, type MutationCtx } from "./_generated/server";
import { normalizeEmail } from "./lib/email";
import { refreshRollups } from "./lib/rollup";
import { positionUnder } from "./lib/tree";
import { nodePriority, nodeStatus } from "./schema";
import { writeLevelNames } from "./savedViews";

/**
 * 把一棵树导入成一个新空间（LYC 2026-12-02：把手绘的「人生系统」图放进自己的空间）。只能在命令行运行（internal）：
 *
 *   npx convex run --prod spaceImport:importSpace "$(cat space.json)"
 *
 * - 数据从命令行传进来，不写在代码里（仓库是公开的，内容可能是私人的）。
 * - 新空间单独作为一棵树（不挂在别的空间下面），这样根 = 第 0 层，和传入的层级名字对得上。
 *   只有这个邮箱的人是成员（所有者），别人都看不到。
 * - 第一个节点是根（不能有 parent），其余节点的 parent 必须排在它前面。
 * - 有状态的节点指派给这个人；serves 建成「同时服务于」连线；levelNames 存成这个人在这个空间的层级名字。
 * - 同一个人已经有同名空间就拒绝（EXISTS），不会重复导入。
 */
export const importSpace = internalMutation({
  args: {
    email: v.string(),
    spaceName: v.string(),
    nodes: v.array(
      v.object({
        key: v.string(),
        title: v.string(),
        type: v.string(),
        parent: v.optional(v.string()),
        status: v.optional(nodeStatus),
        priority: v.optional(nodePriority),
      }),
    ),
    serves: v.array(v.object({ from: v.string(), to: v.string() })),
    levelNames: v.optional(v.record(v.string(), v.string())),
  },
  handler: async (ctx, { email: rawEmail, spaceName, nodes, serves, levelNames }) => {
    const email = normalizeEmail(rawEmail);
    const name = spaceName.trim();
    if (!name || name.length > 60) throw new ConvexError({ code: "INVALID_NAME" });
    const mine = await ctx.db
      .query("memberships")
      .withIndex("by_email", (q) => q.eq("email", email))
      .collect();
    const userId = mine.find((m) => m.userId)?.userId;
    if (!userId) throw new ConvexError({ code: "NOT_FOUND" });
    for (const m of mine) {
      if ((await ctx.db.get(m.workspaceId))?.name === name) throw new ConvexError({ code: "EXISTS" });
    }
    const [root, ...rest] = nodes;
    if (!root || root.parent !== undefined) throw new ConvexError({ code: "INVALID_VALUE" });

    const now = Date.now();
    const workspaceId = await ctx.db.insert("workspaces", { name, createdBy: email, createdAt: now });
    await ctx.db.insert("memberships", { workspaceId, email, userId, role: "owner", createdAt: now });

    const byKey = new Map<string, Doc<"nodes">>();
    const lastKey = new Map<string, string | null>();
    const insert = async (n: (typeof nodes)[number], parent: Doc<"nodes"> | null) => {
      const sortKey = generateKeyBetween(lastKey.get(n.parent ?? "") ?? null, null);
      lastKey.set(n.parent ?? "", sortKey);
      const id = await ctx.db.insert("nodes", {
        title: n.title,
        type: n.type,
        parentId: parent?._id,
        ancestorIds: [],
        path: "",
        depth: 0,
        sortKey,
        workspaceId,
        status: n.status,
        priority: n.priority,
        assigneeId: n.status ? userId : undefined,
        startedAt: n.status === "in_progress" ? now : undefined,
        createdAt: now,
        updatedAt: now,
      });
      await ctx.db.patch(id, positionUnder(parent, id));
      if (byKey.has(n.key)) throw new ConvexError({ code: "INVALID_VALUE" });
      byKey.set(n.key, (await ctx.db.get(id))!);
    };

    await insert(root, null);
    await ctx.db.patch(workspaceId, { rootNodeId: byKey.get(root.key)!._id });
    for (const n of rest) {
      const parent = n.parent === undefined ? undefined : byKey.get(n.parent);
      if (!parent) throw new ConvexError({ code: "INVALID_VALUE" });
      await insert(n, parent);
    }

    const links: Id<"nodeLinks">[] = [];
    for (const { from, to } of serves) {
      const a = byKey.get(from);
      const b = byKey.get(to);
      if (!a || !b || a._id === b._id) throw new ConvexError({ code: "INVALID_VALUE" });
      links.push(await ctx.db.insert("nodeLinks", { fromId: a._id, toId: b._id, kind: "serves", createdAt: now }));
    }

    // 进度汇总：从每个叶子往上算（某层不变就停）
    const parents = new Set([...byKey.values()].map((n) => n.parentId).filter((id): id is Id<"nodes"> => !!id));
    for (const n of byKey.values()) if (!parents.has(n._id)) await refreshRollups(ctx, n.parentId);

    if (levelNames) await writeLevelNames(ctx, userId, workspaceId, levelNames);
    return { workspaceId, rootNodeId: byKey.get(root.key)!._id, nodes: byKey.size, links: links.length };
  },
});

/** 找这个人自己的、叫这个名字的空间（命令行用） */
async function ownSpace(ctx: MutationCtx, rawEmail: string, spaceName: string) {
  const email = normalizeEmail(rawEmail);
  const mine = await ctx.db
    .query("memberships")
    .withIndex("by_email", (q) => q.eq("email", email))
    .collect();
  for (const m of mine) {
    const ws = m.userId ? await ctx.db.get(m.workspaceId) : null;
    if (ws?.name === spaceName.trim()) return ws;
  }
  throw new ConvexError({ code: "NOT_FOUND" });
}

/**
 * 把一个空间里某些类型的节点改成另一个类型（空间根不动）。只能在命令行运行（internal）：
 *
 *   npx convex run --prod spaceImport:retype '{"email":"…","spaceName":"…","from":["project","note"],"to":"task"}'
 *
 * LYC 2026-12-03：导入「人生系统」时替他标成「项目 / 笔记」的节点改成任务，任务表里各层才齐。
 */
export const retype = internalMutation({
  args: { email: v.string(), spaceName: v.string(), from: v.array(v.string()), to: v.string() },
  handler: async (ctx, { email, spaceName, from, to }) => {
    const ws = await ownSpace(ctx, email, spaceName);
    const nodes = await ctx.db
      .query("nodes")
      .withIndex("by_workspace_path", (q) => q.eq("workspaceId", ws._id))
      .collect();
    let changed = 0;
    for (const n of nodes) {
      if (n._id === ws.rootNodeId || n.deletedAt !== undefined || !from.includes(n.type)) continue;
      await ctx.db.patch(n._id, { type: to, updatedAt: Date.now() });
      changed++;
    }
    return { changed };
  },
});

/**
 * 清掉一个空间里所有节点的状态、优先级、负责人和开始 / 完成时间，进度汇总一起清掉。只能在命令行运行（internal）：
 *
 *   npx convex run --prod spaceImport:clearStatuses '{"email":"…","spaceName":"…"}'
 *
 * LYC 2026-12-03：导入「人生系统」时状态是替他填的，他没定义过，应该没有。只动这个人自己的、叫这个名字的空间。
 */
export const clearStatuses = internalMutation({
  args: { email: v.string(), spaceName: v.string() },
  handler: async (ctx, { email: rawEmail, spaceName }) => {
    const email = normalizeEmail(rawEmail);
    const mine = await ctx.db
      .query("memberships")
      .withIndex("by_email", (q) => q.eq("email", email))
      .collect();
    let workspaceId: Id<"workspaces"> | null = null;
    for (const m of mine) if (m.userId && (await ctx.db.get(m.workspaceId))?.name === spaceName.trim()) workspaceId = m.workspaceId;
    if (!workspaceId) throw new ConvexError({ code: "NOT_FOUND" });
    const nodes = await ctx.db
      .query("nodes")
      .withIndex("by_workspace_path", (q) => q.eq("workspaceId", workspaceId))
      .collect();
    let cleared = 0;
    for (const n of nodes) {
      const had = n.status !== undefined || n.priority !== undefined || n.assigneeId !== undefined || n.rollup !== undefined;
      if (!had) continue;
      await ctx.db.patch(n._id, {
        status: undefined,
        priority: undefined,
        assigneeId: undefined,
        startedAt: undefined,
        completedAt: undefined,
        rollup: undefined,
        updatedAt: Date.now(),
      });
      cleared++;
    }
    return { nodes: nodes.length, cleared };
  },
});
