import { ConvexError, v } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import type { QueryCtx } from "./_generated/server";
import { assertWorkspace, type Viewer } from "./lib/access";
import { logActivity, logUpdate } from "./lib/activity";
import { authedMutation, authedQuery } from "./lib/functions";
import { AREA_COLORS } from "./areas";
import { refreshRollups } from "./lib/rollup";
import { subtree } from "./nodes";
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
 * - 删除（LYC 2026-12-03）：只有所有者。软删除：空间和里面的全部节点打上同一个 deletedAt，所有成员的 Viewer 里都不再有它
 *   （lib/access.ts），读接口自然看不到；成员资格留着。下面还挂着别的空间（还没删的）时不能删（CONTAINS_WORKSPACE），
 *   要先删或挪走那个空间；至少留一个空间（LAST_SPACE）。所有者可以在「空间与成员」页面的「已删除的空间」里恢复。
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

/**
 * 空间的标记（图标 + 颜色，LYC 2026-12-10）：只有所有者能改（和改名一样），这个空间的人看到的都一样。
 * icon：一个 emoji 或最多 2 个字，空字符串 / null = 用名字的第一个字；color：null = 按 id 算。
 */
export const setMark = authedMutation({
  args: {
    workspaceId: v.id("workspaces"),
    icon: v.optional(v.union(v.string(), v.null())),
    color: v.optional(v.union(v.string(), v.null())),
  },
  handler: async (ctx, { workspaceId, icon, color }) => {
    assertWorkspace(ctx.viewer, workspaceId, "owner");
    const patch: Partial<Doc<"workspaces">> = {};
    if (icon !== undefined) {
      const v = icon?.trim() ?? "";
      // 按字素算（一个 emoji 可能由好几个码点组成）
      const count =
        typeof Intl.Segmenter === "function" ? [...new Intl.Segmenter(undefined, { granularity: "grapheme" }).segment(v)].length : Math.ceil([...v].length / 4);
      if (count > 2 || v.length > 32) throw new ConvexError({ code: "TOO_LONG" });
      patch.icon = v || undefined;
    }
    if (color !== undefined) {
      if (color !== null && !(AREA_COLORS as readonly string[]).includes(color)) throw new ConvexError({ code: "INVALID_VALUE" });
      patch.color = color ?? undefined;
    }
    if (Object.keys(patch).length) await ctx.db.patch(workspaceId, patch);
  },
});

export const remove = authedMutation({
  args: { workspaceId: v.id("workspaces") },
  handler: async (ctx, { workspaceId }) => {
    assertWorkspace(ctx.viewer, workspaceId, "owner");
    if (ctx.viewer.workspaceIds.size <= 1) fail("LAST_SPACE");
    const ws = (await ctx.db.get(workspaceId))!;
    const root = ws.rootNodeId ? await ctx.db.get(ws.rootNodeId) : null;
    const deletedAt = Date.now();
    if (root) {
      // 子树里还有别的（没删的）空间的节点：先处理那个空间
      for (const d of await subtree(ctx, root)) {
        if (d.workspaceId === workspaceId || d.deletedAt !== undefined) continue;
        const other = await ctx.db.get(d.workspaceId);
        if (other && other.deletedAt === undefined) fail("CONTAINS_WORKSPACE");
      }
    }
    const nodes = await ctx.db
      .query("nodes")
      .withIndex("by_workspace_path", (q) => q.eq("workspaceId", workspaceId))
      .collect();
    for (const n of nodes) if (n.deletedAt === undefined) await ctx.db.patch(n._id, { deletedAt });
    await ctx.db.patch(workspaceId, { deletedAt });
    if (root) {
      await logActivity(ctx, ctx.viewer, root, "delete", { space: true }, deletedAt);
      await refreshRollups(ctx, root.parentId);
    }
    return { deletedAt };
  },
});

/** 自己是所有者的、已删除的空间（恢复用）。Viewer 里没有它们，所以直接按自己的成员资格查。 */
async function ownedDeleted(ctx: QueryCtx, viewer: Viewer) {
  const mine = await ctx.db
    .query("memberships")
    .withIndex("by_user", (q) => q.eq("userId", viewer.userId))
    .collect();
  const out: Doc<"workspaces">[] = [];
  for (const m of mine) {
    if (m.role !== "owner") continue;
    const ws = await ctx.db.get(m.workspaceId);
    if (ws && ws.deletedAt !== undefined) out.push(ws);
  }
  return out;
}

export const deleted = authedQuery({
  args: {},
  handler: async (ctx) =>
    (await ownedDeleted(ctx, ctx.viewer))
      .sort((a, b) => b.deletedAt! - a.deletedAt!)
      .map((w) => ({ _id: w._id, name: w.name, deletedAt: w.deletedAt! })),
});

export const restore = authedMutation({
  args: { workspaceId: v.id("workspaces") },
  handler: async (ctx, { workspaceId }) => {
    // 不是自己（所有者）删掉的空间：和不存在一样
    const ws = (await ownedDeleted(ctx, ctx.viewer)).find((w) => w._id === workspaceId);
    if (!ws) throw new ConvexError({ code: "NOT_FOUND" });
    const root = ws.rootNodeId ? await ctx.db.get(ws.rootNodeId) : null;
    if (root?.parentId) {
      const parent = await ctx.db.get(root.parentId);
      if (!parent || parent.deletedAt !== undefined) fail("PARENT_DELETED");
    }
    const nodes = await ctx.db
      .query("nodes")
      .withIndex("by_workspace_path", (q) => q.eq("workspaceId", workspaceId))
      .collect();
    for (const n of nodes) if (n.deletedAt === ws.deletedAt) await ctx.db.patch(n._id, { deletedAt: undefined });
    await ctx.db.patch(workspaceId, { deletedAt: undefined });
    if (root) {
      const viewer = { ...ctx.viewer, workspaceIds: new Set([...ctx.viewer.workspaceIds, workspaceId]) };
      await logActivity(ctx, viewer, root, "restore", { space: true });
      await refreshRollups(ctx, root.parentId);
    }
  },
});
