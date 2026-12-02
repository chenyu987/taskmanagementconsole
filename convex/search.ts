import { v } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import { redactNode } from "./lib/access";
import { authedQuery } from "./lib/functions";

/**
 * 全文搜索（⌘K）：标题和长笔记的纯文本（noteText）。
 *
 * 权限规则 7：对 viewer.workspaceIds 里的每个空间分别用 search_title / search_note 索引（按 workspaceId 过滤）搜，
 * 再合并；cxuq 调同一个接口只会搜到 EverHarvest。结果经过 redactNode，面包屑只用读者看得到的祖先。
 * 回收站里的节点不返回。笔记命中时带一小段上下文（snippet）。
 */

const PER_INDEX = 20;
const MAX_LIMIT = 50;
const SNIPPET = 60;

function snippetOf(text: string, q: string): string | null {
  const lower = text.toLowerCase();
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  let at = -1;
  for (const w of words) {
    at = lower.indexOf(w);
    if (at >= 0) break;
  }
  if (at < 0) return null;
  const from = Math.max(0, at - SNIPPET / 2);
  const to = Math.min(text.length, from + SNIPPET);
  return (from > 0 ? "…" : "") + text.slice(from, to).replace(/\s+/g, " ").trim() + (to < text.length ? "…" : "");
}

export const nodes = authedQuery({
  args: { q: v.string(), limit: v.optional(v.number()) },
  handler: async (ctx, { q: raw, limit }) => {
    const q = raw.trim().slice(0, 200);
    if (!q) return [];
    const max = Math.min(Math.max(1, Math.floor(limit ?? 20)), MAX_LIMIT);

    // 标题命中排在笔记命中前面；同一类里按索引的相关度
    const hits = new Map<Id<"nodes">, { node: Doc<"nodes">; inTitle: boolean; rank: number }>();
    let rank = 0;
    for (const field of ["title", "note"] as const) {
      for (const workspaceId of ctx.viewer.workspaceIds) {
        const found =
          field === "title"
            ? await ctx.db
                .query("nodes")
                .withSearchIndex("search_title", (s) => s.search("title", q).eq("workspaceId", workspaceId))
                .take(PER_INDEX)
            : await ctx.db
                .query("nodes")
                .withSearchIndex("search_note", (s) => s.search("noteText", q).eq("workspaceId", workspaceId))
                .take(PER_INDEX);
        for (const n of found) {
          if (n.deletedAt !== undefined || hits.has(n._id)) continue;
          hits.set(n._id, { node: n, inTitle: field === "title", rank: rank++ });
        }
      }
    }

    const roots = new Set<Id<"nodes">>();
    for (const workspaceId of ctx.viewer.workspaceIds) {
      const ws = await ctx.db.get(workspaceId);
      if (ws?.rootNodeId) roots.add(ws.rootNodeId);
    }
    const redactCache = new Map<Id<"nodes">, Id<"workspaces"> | null>();
    const titles = new Map<Id<"nodes">, string | null>();
    const titleOf = async (id: Id<"nodes">) => {
      if (!titles.has(id)) {
        const a = await ctx.db.get(id);
        titles.set(id, a && a.deletedAt === undefined ? a.title : null);
      }
      return titles.get(id) ?? null;
    };

    const sorted = [...hits.values()].sort((a, b) => Number(b.inTitle) - Number(a.inTitle) || a.rank - b.rank).slice(0, max);
    const out = [];
    for (const { node, inTitle } of sorted) {
      const r = await redactNode(ctx, ctx.viewer, node, redactCache);
      const crumbs: string[] = [];
      for (const id of r.ancestorIds) {
        if (roots.has(id)) continue;
        const t = await titleOf(id);
        if (t !== null) crumbs.push(t);
      }
      out.push({
        _id: node._id,
        title: node.title,
        type: node.type,
        status: node.status,
        workspaceId: node.workspaceId,
        hasNote: !!node.noteText,
        crumbs: crumbs.slice(-2),
        snippet: inTitle ? null : snippetOf(node.noteText ?? "", q),
      });
    }
    return out;
  },
});
