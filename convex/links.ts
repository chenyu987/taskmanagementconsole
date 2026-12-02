import { ConvexError, v } from "convex/values";
import type { Id } from "./_generated/dataModel";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import { assertLink, assertNode, type Viewer } from "./lib/access";
import { logActivity } from "./lib/activity";
import { authedMutation } from "./lib/functions";

/**
 * 连线：
 * - depends_on：from 依赖 to，to 没完成 from 就不能开工。不能连自己，不能形成任何长度的环（CYCLE）。
 * - serves：from「同时服务于」to（主父节点之外的另一个归属）。形状不限（可以成环），但不能连自己、不能重复。
 * 权限规则 5：两端都可写才可改（读者是两端所在空间的成员）；不存在和无权一律 NOT_FOUND。
 */
function fail(code: string): never {
  throw new ConvexError({ code });
}

/** 依赖链最多查这么多个节点（防止异常数据把一次写入拖得太久） */
const MAX_WALK = 5000;

/**
 * 从 start 沿 depends_on 往下走，能不能走到 target（走到了 = 再加 target → start 就成环）。
 * 走所有连线，包括读者看不到的（否则 LYC 那边会出现环）；回收站里的节点不算。
 * 代价：cxuq 加依赖被拒时，只知道「有一条他看不到的链」，拿不到任何 id 和标题。
 */
async function reaches(ctx: QueryCtx, start: Id<"nodes">, target: Id<"nodes">): Promise<boolean> {
  const seen = new Set<string>([start]);
  const queue: Id<"nodes">[] = [start];
  while (queue.length) {
    if (seen.size > MAX_WALK) fail("TOO_LONG");
    const id = queue.shift()!;
    const out = await ctx.db
      .query("nodeLinks")
      .withIndex("by_from", (q) => q.eq("fromId", id).eq("kind", "depends_on"))
      .collect();
    for (const l of out) {
      if (l.toId === target) return true;
      if (seen.has(l.toId)) continue;
      seen.add(l.toId);
      const next = await ctx.db.get(l.toId);
      if (next && next.deletedAt === undefined) queue.push(l.toId);
    }
  }
  return false;
}

async function addLink(ctx: MutationCtx, viewer: Viewer, fromId: Id<"nodes">, toId: Id<"nodes">, kind: "depends_on" | "serves") {
  const from = await assertNode(ctx, viewer, fromId);
  await assertNode(ctx, viewer, toId);
  if (fromId === toId) fail("INVALID_LINK");
  const existing = await ctx.db
    .query("nodeLinks")
    .withIndex("by_from", (q) => q.eq("fromId", fromId).eq("kind", kind))
    .collect();
  const dup = existing.find((l) => l.toId === toId);
  if (dup) return dup._id;
  // 依赖不能成环：to 已经（直接或间接）依赖 from
  if (kind === "depends_on" && (await reaches(ctx, toId, fromId))) fail("CYCLE");
  const id = await ctx.db.insert("nodeLinks", { fromId, toId, kind, createdAt: Date.now() });
  // 记在 from 上；另一端的标题读的时候按权限解析（见 convex/activity.ts）
  await logActivity(ctx, viewer, from, "link_add", { otherId: toId, kind });
  return id;
}

export const addDependency = authedMutation({
  args: { fromId: v.id("nodes"), toId: v.id("nodes") },
  handler: async (ctx, { fromId, toId }) => await addLink(ctx, ctx.viewer, fromId, toId, "depends_on"),
});

/** from「同时服务于」to */
export const addServes = authedMutation({
  args: { fromId: v.id("nodes"), toId: v.id("nodes") },
  handler: async (ctx, { fromId, toId }) => await addLink(ctx, ctx.viewer, fromId, toId, "serves"),
});

export const remove = authedMutation({
  args: { linkId: v.id("nodeLinks") },
  handler: async (ctx, { linkId }) => {
    const link = await assertLink(ctx, ctx.viewer, linkId);
    await ctx.db.delete(linkId);
    const from = await ctx.db.get(link.fromId);
    if (from) await logActivity(ctx, ctx.viewer, from, "link_remove", { otherId: link.toId, kind: link.kind });
  },
});
