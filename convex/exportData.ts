import type { Doc, Id } from "./_generated/dataModel";
import { canAccessWorkspace, redactNode } from "./lib/access";
import { authedQuery } from "./lib/functions";
import { readNoteJson } from "./notes";

/**
 * 「导出 JSON」：当前用户能看到的全部数据，格式见 docs/export-format.md（带版本号）。
 *
 * 权限规则 7：对 viewer.workspaceIds 里的每个空间分别按索引取数；LYC 拿到私人 + EverHarvest，
 * cxuq 调同一个接口只拿到 EverHarvest。节点经过 redactNode（权限规则 4），连线两端都可读才导出（规则 5），
 * 评论、变更记录、图上坐标跟随所属节点。回收站里的节点视为不存在，不导出。
 *
 * 只是一次性读取（前端点按钮时调一次），不做订阅。数据量变大到接近 Convex 单次查询的读取上限时，
 * 改成按空间分批导出。
 */
export const EXPORT_FORMAT = "taskmanagementconsole-export";
export const EXPORT_VERSION = 1;

export const all = authedQuery({
  args: {},
  handler: async (ctx) => {
    const viewer = ctx.viewer;
    const redactCache = new Map<Id<"nodes">, Id<"workspaces"> | null>();

    const workspaces = [];
    const nodes = [];
    const visibleIds = new Set<Id<"nodes">>();
    const docs: Doc<"nodes">[] = [];

    for (const workspaceId of viewer.workspaceIds) {
      const ws = await ctx.db.get(workspaceId);
      if (!ws) continue;
      const members = await ctx.db
        .query("memberships")
        .withIndex("by_workspace_email", (q) => q.eq("workspaceId", workspaceId))
        .collect();
      workspaces.push({
        _id: ws._id,
        name: ws.name,
        rootNodeId: ws.rootNodeId,
        createdAt: ws.createdAt,
        members: members.map((m) => ({
          // userId 为空 = 已邀请、还没注册；任务的 assigneeId 用 `invite:<邮箱>` 指向这种成员
          userId: m.userId ?? null,
          email: m.email,
          name: m.displayName ?? null,
          role: m.role,
        })),
      });

      const inWs = await ctx.db
        .query("nodes")
        .withIndex("by_workspace_path", (q) => q.eq("workspaceId", workspaceId))
        .collect();
      for (const n of inWs) {
        if (n.deletedAt !== undefined) continue;
        visibleIds.add(n._id);
        docs.push(n);
      }
    }

    for (const n of docs) {
      const r = await redactNode(ctx, viewer, n, redactCache);
      nodes.push({
        _id: r._id,
        workspaceId: r.workspaceId,
        parentId: r.parentId ?? null,
        sortKey: r.sortKey,
        title: r.title,
        type: r.type,
        status: r.status ?? null,
        assigneeId: r.assigneeId ?? null,
        priority: r.priority ?? null,
        startDate: r.startDate ?? null,
        dueDate: r.dueDate ?? null,
        estimatedHours: r.estimatedHours ?? null,
        actualHours: r.actualHours ?? null,
        logged: r.logged ?? false,
        startedAt: r.startedAt ?? null,
        completedAt: r.completedAt ?? null,
        notes: r.notes ?? null,
        noteText: r.noteText ?? null,
        // 长笔记全文（BlockNote 的 ProseMirror JSON）；只读有文字的，没有笔记的节点不多查一次组件
        noteDoc: r.noteText ? parseJson(await readNoteJson(ctx, r._id)) : null,
        collapsed: r.collapsed ?? false,
        notionPageId: r.notionPageId ?? null,
        // 领域（多选）：只导出读者看得到的；null = 没设过（按树推算）
        areaIds: r.areaIds ? r.areaIds.filter((id) => visibleIds.has(id)) : null,
        // 自定义属性的值：{ 属性 id: 值 }（属性定义见顶层 properties）
        props: r.props ?? null,
        createdAt: r.createdAt,
        updatedAt: r.updatedAt,
      });
    }

    // 自定义属性的定义：读者各空间的（含已删除的，值还在节点上）
    const properties = [];
    for (const workspaceId of viewer.workspaceIds) {
      const rows = await ctx.db
        .query("properties")
        .withIndex("by_workspace", (q) => q.eq("workspaceId", workspaceId))
        .collect();
      for (const p of rows) {
        properties.push({
          _id: p._id,
          workspaceId: p.workspaceId,
          name: p.name,
          type: p.type,
          options: p.options ?? [],
          sortKey: p.sortKey,
          deletedAt: p.deletedAt ?? null,
          createdAt: p.createdAt,
        });
      }
    }

    // 连线：从每个可见节点出发的 depends_on / serves，另一端也必须可见（且不在回收站）
    const links = [];
    const layouts = [];
    const comments = [];
    for (const n of docs) {
      for (const kind of ["depends_on", "serves"] as const) {
        const out = await ctx.db
          .query("nodeLinks")
          .withIndex("by_from", (q) => q.eq("fromId", n._id).eq("kind", kind))
          .collect();
        for (const l of out) {
          if (!visibleIds.has(l.toId)) continue;
          links.push({ _id: l._id, fromId: l.fromId, toId: l.toId, kind: l.kind, createdAt: l.createdAt });
        }
      }
      for (const view of ["mindmap", "tree", "deps"] as const) {
        const layout = await ctx.db
          .query("nodeLayouts")
          .withIndex("by_node_view", (q) => q.eq("nodeId", n._id).eq("view", view))
          .first();
        if (layout) layouts.push({ nodeId: layout.nodeId, view: layout.view, x: layout.x, y: layout.y });
      }
      const cs = await ctx.db
        .query("comments")
        .withIndex("by_node", (q) => q.eq("nodeId", n._id))
        .collect();
      for (const c of cs) {
        comments.push({ _id: c._id, nodeId: c.nodeId, authorId: c.authorId, body: c.body, createdAt: c.createdAt });
      }
    }

    // 变更记录：按空间取，只留所属节点可见的
    const activity = [];
    for (const workspaceId of viewer.workspaceIds) {
      const rows = await ctx.db
        .query("activityLog")
        .withIndex("by_workspace_at", (q) => q.eq("workspaceId", workspaceId))
        .collect();
      for (const a of rows) {
        if (!visibleIds.has(a.nodeId)) continue;
        // 记录里引用的别的节点（依赖另一端、移动前后的父节点、新建时的父节点）读者也必须看得到：
        // 依赖另一端看不到就整条不导出（和 activity.recent 一样），其余看不到的 id 换成 null
        const changes = { ...((a.changes ?? {}) as Record<string, unknown>) };
        let hidden = false;
        for (const key of ["otherId", "fromParentId", "toParentId", "parentId"]) {
          const id = changes[key];
          if (typeof id !== "string") continue;
          const n = await ctx.db.get(id as Id<"nodes">);
          if (n && canAccessWorkspace(viewer, n.workspaceId)) continue;
          if (key === "otherId") hidden = true;
          changes[key] = null;
        }
        if (hidden) continue;
        activity.push({
          _id: a._id,
          workspaceId: a.workspaceId,
          nodeId: a.nodeId,
          actorId: a.actorId,
          actorKind: a.actorKind,
          action: a.action,
          changes: a.changes === undefined ? null : changes,
          at: a.at,
        });
      }
    }

    return {
      format: EXPORT_FORMAT,
      version: EXPORT_VERSION,
      exportedAt: Date.now(),
      exportedBy: viewer.userId,
      workspaces,
      properties,
      nodes,
      links,
      layouts,
      comments,
      activity,
    };
  },
});

function parseJson(s: string | null): unknown {
  if (s === null) return null;
  try {
    return JSON.parse(s);
  } catch {
    return null;
  }
}
