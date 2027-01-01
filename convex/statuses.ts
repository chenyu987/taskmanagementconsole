import { ConvexError, v } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import type { QueryCtx } from "./_generated/server";
import { AREA_COLORS } from "./areas";
import { assertWorkspace } from "./lib/access";
import { authedMutation, authedQuery } from "./lib/functions";
import { nodeStatus } from "./schema";

/**
 * 可以编辑的状态（LYC 2026-12-10，像 Notion 的状态属性）。按空间共用：这个空间的成员看到、用的是同一套。
 *
 * 做法：任务的 `status` 仍然是六个内置状态之一（today、进度汇总、完成日期、自动任务、MCP 都只看它，不用改）；
 * 新加的状态（如「待验证」）挂在一个内置状态上（base），任务选它时 status = base、`statusOption` = 它的 id。
 * 所以「待验证」挂在「进行中」上，系统就把它当进行中；挂在「完成」上就算完成。
 *
 * workspaces.statusOptions 是这个空间的完整列表（顺序 = 选择器里的顺序）；没设过 = 默认六个。
 * - 内置的 id 就是 status 值（backlog / pending / …），可以改名（name）、改颜色、隐藏（hidden：选择器里不再出现，已经用着的照常显示）
 * - 新加的 id 以 "s_" 开头，必须有名字；删掉 = 从列表里去掉，用着它的任务显示回它挂的内置状态（不用迁移数据）
 * - 三组（未开始 / 进行中 / 完成）由 base 决定，每组至少留一个没隐藏的
 */
export const BUILTIN_STATUSES = ["backlog", "pending", "in_progress", "blocked", "done", "cancelled"] as const;
export type BuiltinStatus = (typeof BUILTIN_STATUSES)[number];
const GROUP_OF: Record<BuiltinStatus, "todo" | "doing" | "done"> = {
  backlog: "todo",
  pending: "todo",
  in_progress: "doing",
  blocked: "doing",
  done: "done",
  cancelled: "done",
};
const MAX_OPTIONS = 50;
const MAX_NAME = 30;

export const statusOptionValidator = v.object({
  id: v.string(),
  base: nodeStatus,
  name: v.optional(v.string()),
  color: v.optional(v.string()),
  hidden: v.optional(v.boolean()),
});
export type StatusOption = { id: string; base: BuiltinStatus; name?: string; color?: string; hidden?: boolean };

const isBuiltin = (id: string): id is BuiltinStatus => (BUILTIN_STATUSES as readonly string[]).includes(id);

/** 这个空间现在的状态列表（没设过 = 默认六个；新版本加了内置状态时补在后面） */
export function effectiveOptions(ws: Pick<Doc<"workspaces">, "statusOptions"> | null): StatusOption[] {
  const list: StatusOption[] = (ws?.statusOptions ?? []).map((o) => ({ ...o }));
  for (const b of BUILTIN_STATUSES) if (!list.some((o) => o.id === b)) list.push({ id: b, base: b });
  return list;
}

/** 任务要选的自定义状态：必须在任务所在空间里；返回它挂的内置状态 */
export async function resolveStatusOption(ctx: QueryCtx, workspaceId: Id<"workspaces">, optionId: string): Promise<BuiltinStatus> {
  const opt = effectiveOptions(await ctx.db.get(workspaceId)).find((o) => o.id === optionId && !isBuiltin(o.id));
  if (!opt) throw new ConvexError({ code: "INVALID_STATUS" });
  return opt.base;
}

/** 读者每个空间的状态列表（按空间取，权限规则 7） */
export const list = authedQuery({
  args: {},
  handler: async (ctx) => {
    const out: { workspaceId: Id<"workspaces">; options: StatusOption[] }[] = [];
    for (const workspaceId of ctx.viewer.workspaceIds) {
      out.push({ workspaceId, options: effectiveOptions(await ctx.db.get(workspaceId)) });
    }
    return out;
  },
});

/**
 * 保存一个空间的整份状态列表（改名、颜色、隐藏、新加、删除、排序都走这里）。空间成员都能改（像 Notion 里能编辑的人都能改选项）。
 * 内置的六个必须都在（只能隐藏），base 不能改；新加的 id 以 "s_" 开头、有名字。
 */
export const save = authedMutation({
  args: { workspaceId: v.id("workspaces"), options: v.array(statusOptionValidator) },
  handler: async (ctx, { workspaceId, options }) => {
    assertWorkspace(ctx.viewer, workspaceId);
    if (options.length > MAX_OPTIONS) throw new ConvexError({ code: "TOO_LONG" });
    const seen = new Set<string>();
    const clean: StatusOption[] = [];
    for (const o of options) {
      if (seen.has(o.id)) throw new ConvexError({ code: "INVALID_VALUE" });
      seen.add(o.id);
      const name = o.name?.trim() || undefined;
      if (name && name.length > MAX_NAME) throw new ConvexError({ code: "INVALID_NAME" });
      if (o.color !== undefined && !(AREA_COLORS as readonly string[]).includes(o.color)) throw new ConvexError({ code: "INVALID_VALUE" });
      if (isBuiltin(o.id)) {
        if (o.base !== o.id) throw new ConvexError({ code: "INVALID_VALUE" });
      } else {
        if (!/^s_[a-z0-9]{1,20}$/.test(o.id) || !name) throw new ConvexError({ code: o.id.startsWith("s_") ? "INVALID_NAME" : "INVALID_VALUE" });
        if (o.hidden) throw new ConvexError({ code: "INVALID_VALUE" });
      }
      clean.push({ id: o.id, base: o.base, ...(name ? { name } : {}), ...(o.color ? { color: o.color } : {}), ...(o.hidden ? { hidden: true } : {}) });
    }
    if (BUILTIN_STATUSES.some((b) => !seen.has(b))) throw new ConvexError({ code: "INVALID_VALUE" });
    for (const g of ["todo", "doing", "done"] as const) {
      if (!clean.some((o) => !o.hidden && GROUP_OF[o.base] === g)) throw new ConvexError({ code: "LAST_STATUS" });
    }
    await ctx.db.patch(workspaceId, { statusOptions: clean });
  },
});
