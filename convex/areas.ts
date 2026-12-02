import { ConvexError, v } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import type { QueryCtx } from "./_generated/server";
import { assertNode, canAccessWorkspace, type Viewer } from "./lib/access";
import { logActivity } from "./lib/activity";
import { authedMutation, authedQuery } from "./lib/functions";

/**
 * 领域（多选，对应 Notion 的 Area）。领域本身就是 type = "area" 的节点；任务上的领域存在 nodes.areaIds。
 * - 没设过 areaIds 的任务，领域按树推算：最近的 type = area 祖先（导入的数据都是这样）。
 * - 设过之后就以 areaIds 为准（可以是空的），和任务在树上的位置无关。
 * 权限：任务上能看到的领域只限读者能看到的空间（权限规则 5 的同一个思路）；
 * 改领域时读者看不到的那些原样保留（cxuq 改 EverHarvest 任务的领域，不会把 LYC 加的私人领域冲掉）。
 */
const MAX_AREAS = 20;

type AreaRef = { _id: Id<"nodes">; title: string };

const usable = (viewer: Viewer, n: Doc<"nodes"> | null): n is Doc<"nodes"> =>
  !!n && n.deletedAt === undefined && n.type === "area" && canAccessWorkspace(viewer, n.workspaceId);

/** 任务当前的领域（读者看得到的部分），按 areaIds 的顺序；没设过时用推算出的祖先领域 */
export async function areasOf(
  ctx: QueryCtx,
  viewer: Viewer,
  node: Doc<"nodes">,
  derived: AreaRef | null,
  get: (id: Id<"nodes">) => Promise<Doc<"nodes"> | null> = (id) => ctx.db.get(id),
): Promise<AreaRef[]> {
  if (node.areaIds === undefined) return derived ? [derived] : [];
  const out: AreaRef[] = [];
  for (const id of node.areaIds) {
    const a = await get(id);
    if (usable(viewer, a)) out.push({ _id: a._id, title: a.title });
  }
  return out;
}

/** 推算出的领域：最近的 type = area 的祖先（读者看得到的） */
async function derivedArea(ctx: QueryCtx, viewer: Viewer, node: Doc<"nodes">): Promise<AreaRef | null> {
  for (let i = node.ancestorIds.length - 1; i >= 0; i--) {
    const a = await ctx.db.get(node.ancestorIds[i]);
    if (usable(viewer, a)) return { _id: a._id, title: a.title };
  }
  return null;
}

/** 可选的领域：读者每个空间里的 area 节点（按空间 + 类型索引取，权限规则 7） */
export const options = authedQuery({
  args: {},
  handler: async (ctx) => {
    const out = [];
    for (const workspaceId of ctx.viewer.workspaceIds) {
      const nodes = await ctx.db
        .query("nodes")
        .withIndex("by_workspace_type", (q) => q.eq("workspaceId", workspaceId).eq("type", "area"))
        .collect();
      for (const n of nodes) {
        if (n.deletedAt === undefined) out.push({ _id: n._id, title: n.title, workspaceId: n.workspaceId });
      }
    }
    return out;
  },
});

/** 设置任务的领域（整份列表）。每个领域都要读者有权限且是 area 节点；读者看不到的已有领域保留 */
export const set = authedMutation({
  args: { nodeId: v.id("nodes"), areaIds: v.array(v.id("nodes")) },
  handler: async (ctx, { nodeId, areaIds }) => {
    const node = await assertNode(ctx, ctx.viewer, nodeId);
    const wanted = [...new Set(areaIds)];
    if (wanted.length > MAX_AREAS) throw new ConvexError({ code: "TOO_LONG" });
    for (const id of wanted) {
      const a = await assertNode(ctx, ctx.viewer, id);
      if (a.type !== "area") throw new ConvexError({ code: "INVALID_AREA" });
    }
    // 读者看不到的已有领域原样留着；读者原来看到的（明确设过的，或推算出的）用来记变更
    const hidden: Id<"nodes">[] = [];
    const shownBefore: Id<"nodes">[] = [];
    if (node.areaIds === undefined) {
      const d = await derivedArea(ctx, ctx.viewer, node);
      if (d) shownBefore.push(d._id);
    } else {
      for (const id of node.areaIds) {
        const a = await ctx.db.get(id);
        if (a && !canAccessWorkspace(ctx.viewer, a.workspaceId)) hidden.push(id);
        else shownBefore.push(id);
      }
    }
    const next = [...hidden, ...wanted];
    await ctx.db.patch(nodeId, { areaIds: next, updatedAt: Date.now() });
    for (const id of wanted) if (!shownBefore.includes(id)) await logActivity(ctx, ctx.viewer, node, "area_add", { otherId: id });
    for (const id of shownBefore) if (!wanted.includes(id)) await logActivity(ctx, ctx.viewer, node, "area_remove", { otherId: id });
  },
});
