import { ConvexError, v } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import type { QueryCtx } from "./_generated/server";
import { assertWorkspace, type Viewer } from "./lib/access";
import { logActivity, logUpdate } from "./lib/activity";
import { authedMutation } from "./lib/functions";
import { sortKeyAt } from "./lib/order";
import { positionUnder } from "./lib/tree";

/**
 * 空间（工作区）本身的管理：新建、改名。成员管理在 members.ts。
 *
 * 空间 = 谁能看到（权限边界）；领域 = 自己的分类标签（areas.ts）。只有需要另一组人看到时才建新空间。
 *
 * - 新建：建的人是唯一的所有者。新空间的根节点（type = area，标题 = 空间名）挂在「只有你一个人的顶层空间」
 *   （LYC 的「人生」）的最后面，这样大纲和图里都看得到；挂载规则（父空间成员 ⊆ 子空间成员）天然满足，
 *   之后往新空间里邀请人也不破坏它。找不到这样的空间就单独作为一棵树。
 * - 改名：只有所有者。根节点的标题原来和空间名一样时（如 EverHarvest）一起改，不一样时（私人 / 人生）不动。
 */

const MAX_NAME = 60;
/** 一个人最多建这么多空间（防止误操作刷出一堆） */
const MAX_OWNED = 30;

function fail(code: string): never {
  throw new ConvexError({ code });
}

function cleanName(name: string): string {
  const n = name.trim();
  if (!n) fail("INVALID_NAME");
  if (n.length > MAX_NAME) fail("TOO_LONG");
  return n;
}

/** 当前用户的邮箱：从他已有的成员资格里取（Viewer 里不带邮箱） */
async function viewerEmail(ctx: QueryCtx, viewer: Viewer): Promise<string> {
  const m = await ctx.db
    .query("memberships")
    .withIndex("by_user", (q) => q.eq("userId", viewer.userId))
    .first();
  if (!m) fail("FORBIDDEN");
  return m.email;
}

/** 新空间挂在哪：自己是唯一成员、根节点在最顶层的空间（按建立时间取最早的） */
async function mountParent(ctx: QueryCtx, viewer: Viewer): Promise<Doc<"nodes"> | null> {
  const candidates: { ws: Doc<"workspaces">; root: Doc<"nodes"> }[] = [];
  for (const workspaceId of viewer.workspaceIds) {
    if (viewer.roles.get(workspaceId) !== "owner") continue;
    const ws = await ctx.db.get(workspaceId);
    if (!ws?.rootNodeId) continue;
    const root = await ctx.db.get(ws.rootNodeId);
    if (!root || root.parentId || root.deletedAt !== undefined) continue;
    const members = await ctx.db
      .query("memberships")
      .withIndex("by_workspace_email", (q) => q.eq("workspaceId", workspaceId))
      .collect();
    if (members.every((m) => m.userId === viewer.userId)) candidates.push({ ws, root });
  }
  candidates.sort((a, b) => a.ws.createdAt - b.ws.createdAt);
  return candidates[0]?.root ?? null;
}

export const create = authedMutation({
  args: { name: v.string() },
  handler: async (ctx, args): Promise<{ workspaceId: Id<"workspaces">; rootNodeId: Id<"nodes"> }> => {
    const name = cleanName(args.name);
    const email = await viewerEmail(ctx, ctx.viewer);
    const owned = [...ctx.viewer.roles.values()].filter((r) => r === "owner").length;
    if (owned >= MAX_OWNED) fail("TOO_MANY");

    const now = Date.now();
    const parent = await mountParent(ctx, ctx.viewer);
    const workspaceId = await ctx.db.insert("workspaces", { name, createdBy: email, createdAt: now });
    const rootNodeId = await ctx.db.insert("nodes", {
      title: name,
      type: "area",
      parentId: parent?._id,
      ancestorIds: [],
      path: "",
      depth: 0,
      sortKey: parent ? await sortKeyAt(ctx, parent._id, undefined) : "a0",
      workspaceId,
      createdAt: now,
      updatedAt: now,
    });
    await ctx.db.patch(rootNodeId, positionUnder(parent, rootNodeId));
    await ctx.db.patch(workspaceId, { rootNodeId });
    await ctx.db.insert("memberships", { workspaceId, email, userId: ctx.viewer.userId, role: "owner", createdAt: now });
    await logActivity(ctx, ctx.viewer, { _id: rootNodeId, workspaceId, title: name }, "create", { parentId: parent?._id ?? null }, now);
    return { workspaceId, rootNodeId };
  },
});

export const rename = authedMutation({
  args: { workspaceId: v.id("workspaces"), name: v.string() },
  handler: async (ctx, { workspaceId, name: raw }) => {
    assertWorkspace(ctx.viewer, workspaceId, "owner");
    const name = cleanName(raw);
    const ws = (await ctx.db.get(workspaceId))!;
    if (ws.name === name) return;
    await ctx.db.patch(workspaceId, { name });
    const root = ws.rootNodeId ? await ctx.db.get(ws.rootNodeId) : null;
    if (root && root.title === ws.name) {
      const now = Date.now();
      const patch = { title: name, updatedAt: now };
      await ctx.db.patch(root._id, patch);
      await logUpdate(ctx, ctx.viewer, root, patch, now);
    }
  },
});
