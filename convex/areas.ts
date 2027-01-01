import { ConvexError, v } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import type { QueryCtx } from "./_generated/server";
import { assertNode, assertWorkspace, canAccessWorkspace, type Viewer } from "./lib/access";
import { logActivity, logUpdate } from "./lib/activity";
import { authedMutation, authedQuery } from "./lib/functions";

/**
 * 领域（多选，对应 Notion 的 Area）。领域本身就是 type = "area" 的节点；任务上的领域存在 nodes.areaIds。
 * - 没设过 areaIds 的任务，领域按树推算：最近的 type = area 祖先（导入的数据都是这样）。
 * - 设过之后就以 areaIds 为准（可以是空的），和任务在树上的位置无关。
 * 权限：任务上能看到的领域只限读者能看到的空间（权限规则 5 的同一个思路）；
 * 改领域时读者看不到的那些原样保留（cxuq 改 EverHarvest 任务的领域，不会把 LYC 加的私人领域冲掉）。
 * 空间的根不算领域（LYC 2026-12-10「领域里不需要有空间名」）：空间名已经在标题前的空间标记里了；
 * 选项里没有它，任务也不会推算出它，以前设过的读的时候跳过。
 */
const MAX_AREAS = 20;

type AreaRef = { _id: Id<"nodes">; title: string };

/** 读者各空间的根节点 id（这些不算领域） */
export async function spaceRoots(ctx: QueryCtx, viewer: Viewer): Promise<Set<Id<"nodes">>> {
  const out = new Set<Id<"nodes">>();
  for (const id of viewer.workspaceIds) {
    const ws = await ctx.db.get(id);
    if (ws?.rootNodeId) out.add(ws.rootNodeId);
  }
  return out;
}

/** 这个节点是不是它所在空间的根 */
async function isSpaceRoot(ctx: QueryCtx, n: Doc<"nodes">): Promise<boolean> {
  return (await ctx.db.get(n.workspaceId))?.rootNodeId === n._id;
}

const usable = (viewer: Viewer, n: Doc<"nodes"> | null): n is Doc<"nodes"> =>
  !!n && n.deletedAt === undefined && n.type === "area" && canAccessWorkspace(viewer, n.workspaceId);

/** 任务当前的领域（读者看得到的部分），按 areaIds 的顺序；没设过时用推算出的祖先领域 */
export async function areasOf(
  ctx: QueryCtx,
  viewer: Viewer,
  node: Doc<"nodes">,
  derived: AreaRef | null,
  roots: Set<Id<"nodes">>,
  get: (id: Id<"nodes">) => Promise<Doc<"nodes"> | null> = (id) => ctx.db.get(id),
): Promise<AreaRef[]> {
  if (node.areaIds === undefined) return derived ? [derived] : [];
  const out: AreaRef[] = [];
  for (const id of node.areaIds) {
    const a = await get(id);
    if (usable(viewer, a) && !roots.has(a._id)) out.push({ _id: a._id, title: a.title });
  }
  return out;
}

/** 推算出的领域：最近的 type = area 的祖先（读者看得到的） */
async function derivedArea(ctx: QueryCtx, viewer: Viewer, node: Doc<"nodes">): Promise<AreaRef | null> {
  for (let i = node.ancestorIds.length - 1; i >= 0; i--) {
    const a = await ctx.db.get(node.ancestorIds[i]);
    if (usable(viewer, a) && a.workspaceId === node.workspaceId && !(await isSpaceRoot(ctx, a))) return { _id: a._id, title: a.title };
  }
  return null;
}

/** 领域选项的颜色（像 Notion）；不在这里面的值一律当作没设 */
export const AREA_COLORS = ["default", "gray", "brown", "orange", "yellow", "green", "blue", "purple", "pink", "red"] as const;
const MAX_TITLE = 60;
const MAX_ORDER = 500;

/**
 * 可选的领域：读者每个空间里的 area 节点（按空间 + 类型索引取，权限规则 7）。
 * 每个空间里按 workspaces.areaOrder 排（没排过的按建的先后排在后面）；空间的根不列出来。
 */
export const options = authedQuery({
  args: {},
  handler: async (ctx) => {
    const out = [];
    for (const workspaceId of ctx.viewer.workspaceIds) {
      const ws = await ctx.db.get(workspaceId);
      const nodes = await ctx.db
        .query("nodes")
        .withIndex("by_workspace_type", (q) => q.eq("workspaceId", workspaceId).eq("type", "area"))
        .collect();
      const rank = new Map((ws?.areaOrder ?? []).map((id, i) => [id, i]));
      const live = nodes
        .filter((n) => n.deletedAt === undefined && n._id !== ws?.rootNodeId)
        .map((n, i) => ({ n, r: rank.get(n._id) ?? MAX_ORDER + i }))
        .sort((a, b) => a.r - b.r);
      for (const { n } of live) {
        out.push({
          _id: n._id,
          title: n.title,
          workspaceId: n.workspaceId,
          color: n.color,
        });
      }
    }
    return out;
  },
});

async function assertArea(ctx: Parameters<typeof assertNode>[0], viewer: Viewer, id: Id<"nodes">) {
  const a = await assertNode(ctx, viewer, id);
  if (a.type !== "area" || (await isSpaceRoot(ctx, a))) throw new ConvexError({ code: "INVALID_AREA" });
  return a;
}

/**
 * 改领域选项（像 Notion 选项的「⋯」菜单）：改名、改颜色（null = 恢复按 id 算的颜色）。
 * 删除领域用 nodes.remove({ children: "lift" })：下面的内容上移一层，不会删掉；任务上的这个领域读的时候自然消失。
 */
export const update = authedMutation({
  args: { areaId: v.id("nodes"), title: v.optional(v.string()), color: v.optional(v.union(v.string(), v.null())) },
  handler: async (ctx, { areaId, title, color }) => {
    const area = await assertArea(ctx, ctx.viewer, areaId);
    const patch: Partial<Doc<"nodes">> = {};
    if (title !== undefined) {
      const t = title.trim();
      if (!t || t.length > MAX_TITLE) throw new ConvexError({ code: "INVALID_NAME" });
      if (t !== area.title) patch.title = t;
    }
    if (color !== undefined) {
      if (color !== null && !(AREA_COLORS as readonly string[]).includes(color)) throw new ConvexError({ code: "INVALID_VALUE" });
      patch.color = color ?? undefined;
    }
    if (Object.keys(patch).length === 0) return;
    const now = Date.now();
    await ctx.db.patch(areaId, { ...patch, updatedAt: now });
    if (patch.title !== undefined) await logUpdate(ctx, ctx.viewer, area, { title: patch.title }, now);
  },
});

/** 拖动排序：一个空间里领域选项的新顺序（同一空间的成员看到同一个顺序）。只能排这个空间里的 area 节点 */
export const reorder = authedMutation({
  args: { workspaceId: v.id("workspaces"), ids: v.array(v.id("nodes")) },
  handler: async (ctx, { workspaceId, ids }) => {
    assertWorkspace(ctx.viewer, workspaceId);
    const wanted = [...new Set(ids)];
    if (wanted.length > MAX_ORDER) throw new ConvexError({ code: "TOO_LONG" });
    for (const id of wanted) {
      const a = await assertArea(ctx, ctx.viewer, id);
      if (a.workspaceId !== workspaceId) throw new ConvexError({ code: "CROSS_WORKSPACE" });
    }
    await ctx.db.patch(workspaceId, { areaOrder: wanted });
  },
});

/** 设置任务的领域（整份列表）。每个领域都要读者有权限且是 area 节点；读者看不到的已有领域保留 */
export const set = authedMutation({
  args: { nodeId: v.id("nodes"), areaIds: v.array(v.id("nodes")) },
  handler: async (ctx, { nodeId, areaIds }) => {
    const node = await assertNode(ctx, ctx.viewer, nodeId);
    const wanted = [...new Set(areaIds)];
    if (wanted.length > MAX_AREAS) throw new ConvexError({ code: "TOO_LONG" });
    // 每个空间有自己的领域（LYC 2026-12-10）：新加的领域必须和任务在同一个空间；以前加的别的空间的领域可以留着、去掉
    for (const id of wanted) {
      const a = await assertArea(ctx, ctx.viewer, id);
      if (a.workspaceId !== node.workspaceId && !(node.areaIds ?? []).includes(id)) throw new ConvexError({ code: "CROSS_WORKSPACE" });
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
        // 以前设过的空间根（现在不算领域）直接去掉，不记变更
        else if (a && (await isSpaceRoot(ctx, a))) continue;
        else shownBefore.push(id);
      }
    }
    const next = [...hidden, ...wanted];
    await ctx.db.patch(nodeId, { areaIds: next, updatedAt: Date.now() });
    for (const id of wanted) if (!shownBefore.includes(id)) await logActivity(ctx, ctx.viewer, node, "area_add", { otherId: id });
    for (const id of shownBefore) if (!wanted.includes(id)) await logActivity(ctx, ctx.viewer, node, "area_remove", { otherId: id });
  },
});
