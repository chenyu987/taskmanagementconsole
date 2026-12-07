import { generateKeyBetween } from "fractional-indexing";
import { ConvexError, v } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import { assertNode, assertWorkspace, type Viewer } from "./lib/access";
import { logActivity, MERGE_WINDOW_MS, sameActor } from "./lib/activity";
import { authedMutation, authedQuery } from "./lib/functions";
import { AI_ASSIGNEE } from "./nodes";
import { numberFormat, propertyOption, propertyType } from "./schema";

/**
 * 自定义属性（任务表的列，像 Notion 的属性）。
 * - 每个属性属于一个空间：只有这个空间的成员看得到它的名字和值，也只能填在这个空间的任务上。
 *   所以值跟着任务走，读任务的人一定也能读这个属性（不需要额外裁剪）。
 * - 值存在 nodes.props[属性 id]。删除属性是软删除，值留着（撤销时回来）；改类型时值也留着，前端按新类型解读，读不懂的显示为空。
 * - 内置属性（标题、状态、负责人……）不在这张表里，它们的类型固定。
 */
const MAX_NAME = 60;
const MAX_OPTIONS = 100;
const MAX_TEXT = 2000;
const MAX_PROPERTIES = 50;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

type PropertyType = Doc<"properties">["type"];
type Option = NonNullable<Doc<"properties">["options"]>[number];

function fail(code: string): never {
  throw new ConvexError({ code });
}

/** 属性必须存在、没删、读者是它所在空间的成员；否则一律 NOT_FOUND */
async function assertProperty(ctx: QueryCtx, viewer: Viewer, id: Id<"properties">) {
  const p = await ctx.db.get(id);
  if (!p || p.deletedAt !== undefined) throw new ConvexError({ code: "NOT_FOUND" });
  assertWorkspace(viewer, p.workspaceId);
  return p;
}

async function live(ctx: QueryCtx, workspaceId: Id<"workspaces">) {
  const rows = await ctx.db
    .query("properties")
    .withIndex("by_workspace", (q) => q.eq("workspaceId", workspaceId))
    .collect();
  return rows.filter((p) => p.deletedAt === undefined);
}

function checkName(name: string) {
  if (!name.trim() || name.length > MAX_NAME) fail("INVALID_NAME");
}

function checkOptions(options: Option[] | undefined) {
  if (!options) return;
  if (options.length > MAX_OPTIONS) fail("TOO_LONG");
  const ids = new Set<string>();
  for (const o of options) {
    if (!o.id || o.id.length > 40 || ids.has(o.id)) fail("INVALID_OPTIONS");
    ids.add(o.id);
    checkName(o.name);
  }
}

/** 状态属性的默认选项（像 Notion：未开始 / 进行中 / 完成 三组各一个），名字由前端传入（后端不放界面文字） */
function defaultOptions(type: PropertyType, names?: string[]): Option[] | undefined {
  if (type !== "status") return type === "select" || type === "multi_select" ? [] : undefined;
  const [a = "Not started", b = "In progress", c = "Done"] = names ?? [];
  return [
    { id: "todo", name: a, group: "todo" },
    { id: "doing", name: b, group: "doing" },
    { id: "done", name: c, group: "done" },
  ];
}

/** 读者各空间里的属性（按空间 + 排序键索引取，权限规则 7） */
export const list = authedQuery({
  args: {},
  handler: async (ctx) => {
    const out = [];
    for (const workspaceId of ctx.viewer.workspaceIds) {
      for (const p of await live(ctx, workspaceId)) {
        out.push({ _id: p._id, workspaceId: p.workspaceId, name: p.name, type: p.type, options: p.options ?? [], numberFormat: p.numberFormat, sortKey: p.sortKey });
      }
    }
    return out;
  },
});

export const create = authedMutation({
  args: {
    workspaceId: v.id("workspaces"),
    name: v.string(),
    type: propertyType,
    /** 状态属性三个默认选项的名字（按界面语言） */
    statusNames: v.optional(v.array(v.string())),
  },
  handler: async (ctx, { workspaceId, name, type, statusNames }) => {
    assertWorkspace(ctx.viewer, workspaceId);
    checkName(name);
    const existing = await live(ctx, workspaceId);
    if (existing.length >= MAX_PROPERTIES) fail("TOO_LONG");
    const now = Date.now();
    return await ctx.db.insert("properties", {
      workspaceId,
      name: name.trim(),
      type,
      options: defaultOptions(type, statusNames),
      sortKey: generateKeyBetween(existing.at(-1)?.sortKey ?? null, null),
      createdAt: now,
      updatedAt: now,
    });
  },
});

/** 改名字 / 类型 / 选项。改类型时值不动（前端按新类型解读）；改成状态时没有选项就补上默认的三组 */
export const update = authedMutation({
  args: {
    propertyId: v.id("properties"),
    name: v.optional(v.string()),
    type: v.optional(propertyType),
    options: v.optional(v.array(propertyOption)),
    statusNames: v.optional(v.array(v.string())),
    /** 数字的显示格式；null = 恢复默认 */
    numberFormat: v.optional(v.union(numberFormat, v.null())),
  },
  handler: async (ctx, { propertyId, name, type, options, statusNames, numberFormat: fmt }) => {
    const p = await assertProperty(ctx, ctx.viewer, propertyId);
    if (name !== undefined) checkName(name);
    checkOptions(options);
    const patch: Partial<Doc<"properties">> = { updatedAt: Date.now() };
    if (name !== undefined) patch.name = name.trim();
    if (options !== undefined) patch.options = options;
    if (fmt !== undefined) {
      if (fmt && fmt.decimals !== undefined && !(Number.isInteger(fmt.decimals) && fmt.decimals >= 0 && fmt.decimals <= 6)) fail("INVALID_VALUE");
      if (fmt && fmt.divideBy !== undefined && !(Number.isFinite(fmt.divideBy) && fmt.divideBy > 0)) fail("INVALID_VALUE");
      patch.numberFormat = fmt ?? undefined;
    }
    if (type !== undefined && type !== p.type) {
      patch.type = type;
      const opts = options ?? p.options ?? [];
      // 改成状态：原来的选项都放进「未开始」组（值保留）；没有选项就用默认的三组
      if (type === "status" && !opts.some((o) => o.group))
        patch.options = opts.length ? opts.map((o) => ({ ...o, group: "todo" as const })) : defaultOptions("status", statusNames);
      else if ((type === "select" || type === "multi_select") && options === undefined) patch.options = p.options ?? [];
    }
    await ctx.db.patch(propertyId, patch);
  },
});

/** 本空间里填过这个属性的节点（按 by_workspace_path 取整个空间；数据量小，够用） */
async function nodesWith(ctx: MutationCtx, workspaceId: Id<"workspaces">, propertyId: string) {
  const all = await ctx.db
    .query("nodes")
    .withIndex("by_workspace_path", (q) => q.eq("workspaceId", workspaceId))
    .collect();
  return all.filter((n) => n.props && propertyId in n.props);
}

/** 创建属性副本（连同值一起复制），排在原属性后面 */
export const duplicate = authedMutation({
  args: { propertyId: v.id("properties"), name: v.string() },
  handler: async (ctx, { propertyId, name }) => {
    const p = await assertProperty(ctx, ctx.viewer, propertyId);
    checkName(name);
    const siblings = await live(ctx, p.workspaceId);
    if (siblings.length >= MAX_PROPERTIES) fail("TOO_LONG");
    const i = siblings.findIndex((x) => x._id === p._id);
    const now = Date.now();
    const id = await ctx.db.insert("properties", {
      workspaceId: p.workspaceId,
      name: name.trim(),
      type: p.type,
      options: p.options,
      numberFormat: p.numberFormat,
      sortKey: generateKeyBetween(p.sortKey, siblings[i + 1]?.sortKey ?? null),
      createdAt: now,
      updatedAt: now,
    });
    for (const n of await nodesWith(ctx, p.workspaceId, p._id)) {
      await ctx.db.patch(n._id, { props: { ...n.props, [id]: n.props![p._id] } });
    }
    return id;
  },
});

/** 删除属性（软删除，可以 restore 撤销） */
export const remove = authedMutation({
  args: { propertyId: v.id("properties") },
  handler: async (ctx, { propertyId }) => {
    await assertProperty(ctx, ctx.viewer, propertyId);
    await ctx.db.patch(propertyId, { deletedAt: Date.now() });
  },
});

export const restore = authedMutation({
  args: { propertyId: v.id("properties") },
  handler: async (ctx, { propertyId }) => {
    const p = await ctx.db.get(propertyId);
    if (!p) fail("NOT_FOUND");
    assertWorkspace(ctx.viewer, p.workspaceId);
    await ctx.db.patch(propertyId, { deletedAt: undefined, updatedAt: Date.now() });
  },
});

/** 按类型检查值；null 表示清空 */
async function checkValue(ctx: QueryCtx, p: Doc<"properties">, value: unknown): Promise<unknown> {
  if (value === null) return null;
  const optionIds = new Set((p.options ?? []).map((o) => o.id));
  switch (p.type) {
    case "text":
    case "url":
      if (typeof value !== "string" || value.length > MAX_TEXT) fail("INVALID_VALUE");
      return value === "" ? null : value;
    case "number":
      if (typeof value !== "number" || !Number.isFinite(value)) fail("INVALID_VALUE");
      return value;
    case "checkbox":
      if (typeof value !== "boolean") fail("INVALID_VALUE");
      return value || null;
    case "date":
      if (typeof value !== "string" || !DATE.test(value)) fail("INVALID_VALUE");
      return value;
    case "select":
    case "status":
      if (typeof value !== "string" || !optionIds.has(value)) fail("INVALID_VALUE");
      return value;
    case "multi_select": {
      if (!Array.isArray(value) || value.length > MAX_OPTIONS || value.some((x) => typeof x !== "string" || !optionIds.has(x))) fail("INVALID_VALUE");
      const ids = [...new Set(value as string[])];
      return ids.length ? ids : null;
    }
    case "person": {
      // 本空间已加入的成员或 AI（不收已邀请未注册的占位：注册认领时只替换负责人）
      if (typeof value !== "string") fail("INVALID_VALUE");
      if (value === AI_ASSIGNEE) return value;
      const m = await ctx.db
        .query("memberships")
        .withIndex("by_workspace_user", (q) => q.eq("workspaceId", p.workspaceId).eq("userId", value))
        .first();
      if (!m) fail("INVALID_VALUE");
      return value;
    }
  }
}

/** 填 / 清空一个任务的属性值。属性必须和任务在同一个空间 */
export const setValue = authedMutation({
  args: { nodeId: v.id("nodes"), propertyId: v.id("properties"), value: v.any() },
  handler: async (ctx, { nodeId, propertyId, value }) => {
    const node = await assertNode(ctx, ctx.viewer, nodeId);
    const p = await assertProperty(ctx, ctx.viewer, propertyId);
    if (p.workspaceId !== node.workspaceId) fail("CROSS_WORKSPACE");
    const clean = await checkValue(ctx, p, value);
    const props = { ...(node.props ?? {}) };
    const before = props[propertyId] ?? null;
    if (clean === null) delete props[propertyId];
    else props[propertyId] = clean;
    if (JSON.stringify(before) === JSON.stringify(clean)) return;
    await ctx.db.patch(nodeId, { props, updatedAt: Date.now() });
    // 变更记录：属性和任务在同一个空间，记属性 id，读的时候解析名字；同一人 10 分钟内改同一个属性合并成一条
    const now = Date.now();
    const last = await ctx.db
      .query("activityLog")
      .withIndex("by_node_at", (q) => q.eq("nodeId", nodeId))
      .order("desc")
      .first();
    const c = last?.changes as { propertyId?: string } | undefined;
    if (last && last.action === "prop_set" && sameActor(last, ctx.viewer) && c?.propertyId === propertyId && now - last.at < MERGE_WINDOW_MS) {
      await ctx.db.patch(last._id, { at: now, title: node.title });
    } else {
      await logActivity(ctx, ctx.viewer, node, "prop_set", { propertyId }, now);
    }
  },
});
