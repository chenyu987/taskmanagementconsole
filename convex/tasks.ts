import { v } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import { assertWorkspace, canAccessWorkspace, redactNode } from "./lib/access";
import { authedQuery } from "./lib/functions";
import { areasOf, spaceRoots } from "./areas";
import { INVITE_PREFIX } from "./nodes";

/**
 * 多维表格（CLAUDE.md「多维表格视图」）的数据：有状态的节点就是任务。
 *
 * 权限规则 7：对 viewer.workspaceIds 里的每个空间分别按 by_workspace_status 索引取数再合并，
 * LYC 拿到私人 + EverHarvest，cxuq 调同一个接口天然只有 EverHarvest。
 * 只返回表格要用的字段；「所属项目」「依赖」只取读者看得到的节点（权限规则 4、5）。
 */
const STATUSES = ["in_progress", "blocked", "pending", "done", "backlog", "cancelled"] as const;

type Ref = { _id: Id<"nodes">; title: string; status?: Doc<"nodes">["status"] };
type TreeRef = { _id: Id<"nodes">; title: string; type: string; status?: Doc<"nodes">["status"]; linkId?: Id<"nodeLinks"> };

export const list = authedQuery({
  args: {},
  handler: async (ctx) => {
    const docs = new Map<Id<"nodes">, Doc<"nodes"> | null>();
    const get = async (id: Id<"nodes">) => {
      if (!docs.has(id)) docs.set(id, await ctx.db.get(id));
      return docs.get(id) ?? null;
    };
    const visible = (n: Doc<"nodes"> | null): n is Doc<"nodes"> =>
      !!n && n.deletedAt === undefined && canAccessWorkspace(ctx.viewer, n.workspaceId);
    const redactCache = new Map<Id<"nodes">, Id<"workspaces"> | null>();
    // 空间的根不算领域（convex/areas.ts）
    const roots = await spaceRoots(ctx, ctx.viewer);

    const rows = [];
    for (const workspaceId of ctx.viewer.workspaceIds) {
      const batches: Doc<"nodes">[][] = [];
      for (const status of STATUSES) {
        batches.push(
          await ctx.db
            .query("nodes")
            .withIndex("by_workspace_status", (q) => q.eq("workspaceId", workspaceId).eq("status", status))
            .collect(),
        );
      }
      // 没设状态的任务（type = task）也列出来，状态那格空着（LYC 2026-12-03：状态由自己定，不替他填）
      batches.push(
        (
          await ctx.db
            .query("nodes")
            .withIndex("by_workspace_type", (q) => q.eq("workspaceId", workspaceId).eq("type", "task"))
            .collect()
        ).filter((n) => n.status === undefined),
      );
      for (const nodes of batches) {
        for (const n of nodes) {
          if (n.deletedAt !== undefined) continue;
          docs.set(n._id, n);
          const r = await redactNode(ctx, ctx.viewer, n, redactCache);

          // 所属项目 / 领域：最近的 type = project / area 的可见祖先（领域对应 Notion 的 Area）
          let project: Ref | null = null;
          let area: Ref | null = null;
          for (let i = r.ancestorIds.length - 1; i >= 0 && !(project && area); i--) {
            const a = await get(r.ancestorIds[i]);
            if (!visible(a)) continue;
            if (!project && a.type === "project") project = { _id: a._id, title: a.title };
            // 领域只从同一个空间的祖先推算（每个空间有自己的领域）
            if (!area && a.type === "area" && a.workspaceId === n.workspaceId && !roots.has(a._id)) area = { _id: a._id, title: a.title };
          }

          // 领域（多选）：明确设过的 areaIds（只给读者看得到的），没设过就是推算出的祖先领域
          const areas = await areasOf(ctx, ctx.viewer, n, area, roots, get);

          // 上一层 / 下一层：直接父节点和直接子节点，只给读者看得到的（父节点已经过 redactNode 裁剪）
          let parent: TreeRef | null = null;
          if (r.parentId) {
            const p = await get(r.parentId);
            if (visible(p)) parent = { _id: p._id, title: p.title, type: p.type, status: p.status };
          }
          const kids = await ctx.db
            .query("nodes")
            .withIndex("by_parent_sort", (q) => q.eq("parentId", n._id))
            .collect();
          const children: TreeRef[] = [];
          for (const k of kids) {
            if (!visible(k)) continue;
            docs.set(k._id, k);
            children.push({ _id: k._id, title: k.title, type: k.type, status: k.status });
          }

          // 「同时服务于」也算上一层 / 下一层（LYC 2026-12-03：树状图里几项一起汇到同一个节点，表里也要看得出来）：
          // 指向我的（from → 我）是另外的上一层，我指向的（我 → to）是另外的下一层。另一端看不到的不返回（权限规则 5）
          const alsoParents: TreeRef[] = [];
          for (const l of await ctx.db
            .query("nodeLinks")
            .withIndex("by_to", (q) => q.eq("toId", n._id).eq("kind", "serves"))
            .collect()) {
            const from = await get(l.fromId);
            if (visible(from)) alsoParents.push({ _id: from._id, title: from.title, type: from.type, status: from.status, linkId: l._id });
          }
          const alsoChildren: TreeRef[] = [];
          for (const l of await ctx.db
            .query("nodeLinks")
            .withIndex("by_from", (q) => q.eq("fromId", n._id).eq("kind", "serves"))
            .collect()) {
            const to = await get(l.toId);
            if (visible(to)) alsoChildren.push({ _id: to._id, title: to.title, type: to.type, status: to.status, linkId: l._id });
          }

          const out = await ctx.db
            .query("nodeLinks")
            .withIndex("by_from", (q) => q.eq("fromId", n._id).eq("kind", "depends_on"))
            .collect();
          const dependsOn = [];
          for (const l of out) {
            const to = await get(l.toId);
            if (visible(to)) dependsOn.push({ linkId: l._id, _id: to._id, title: to.title, status: to.status });
          }
          const inc = await ctx.db
            .query("nodeLinks")
            .withIndex("by_to", (q) => q.eq("toId", n._id).eq("kind", "depends_on"))
            .collect();
          const blocking = [];
          for (const l of inc) {
            const from = await get(l.fromId);
            if (visible(from)) blocking.push({ linkId: l._id, _id: from._id, title: from.title, status: from.status });
          }

          rows.push({
            _id: n._id,
            parentId: r.parentId,
            title: n.title,
            type: n.type,
            workspaceId: n.workspaceId,
            status: n.status,
            statusOption: n.statusOption,
            assigneeId: n.assigneeId,
            priority: n.priority,
            startDate: n.startDate,
            dueDate: n.dueDate,
            completedAt: n.completedAt,
            // 完成超过 7 天、已被每天的 cron 收起（convex/archive.ts）：「全部任务」等视图不列出
            archived: n.archivedAt !== undefined,
            // 重复任务：一周里哪几天重置成待开始（"1,3,5"，0 = 周日；convex/lib/repeat.ts）
            repeat: n.repeat,
            estimatedHours: n.estimatedHours,
            actualHours: n.actualHours,
            logged: n.logged,
            notes: n.notes,
            // 有长笔记：表格标题后面显示笔记图标（只给布尔值，正文要打开详情走 notes.getSnapshot）
            hasNote: !!n.noteText,
            createdAt: n.createdAt,
            project,
            // area = 第一个领域（兼容旧字段），areas = 全部
            area: areas[0] ?? null,
            areas,
            // 自定义属性的值（属性都属于任务所在的空间，读得到任务就读得到这些）
            props: (n.props ?? {}) as Record<string, unknown>,
            // 同一状态里的先后顺序（对应 Notion 的手动顺序；导入时按 Notion 视图的顺序生成）
            sortKey: n.sortKey,
            parent,
            children,
            alsoParents,
            alsoChildren,
            // 层级：在读者看得到的树里是第几层（工作区根 = 0）。用 redactNode 之后的 depth，不泄露上面的私人层数
            depth: r.depth,
            dependsOn,
            blocking,
            openDeps: dependsOn.filter((d) => d.status !== "done" && d.status !== "cancelled").length,
          });
        }
      }
    }
    return rows;
  },
});

/**
 * 可以指派的人：读者所在各空间里的成员（按空间分开，私人任务只能指给私人空间的成员）。
 * 已邀请还没注册的成员也列出来，userId 用 `invite:<邮箱>` 占位（pending = true）。
 * name 是所有者设定的显示名（如 LYC、cxuq），没有时用邮箱 @ 前面的部分。
 */
export const people = authedQuery({
  args: {},
  handler: async (ctx) => {
    type Person = { userId: string; email: string; name: string; pending: boolean; workspaceIds: Id<"workspaces">[] };
    const byUser = new Map<string, Person>();
    for (const workspaceId of ctx.viewer.workspaceIds) {
      const ms = await ctx.db
        .query("memberships")
        .withIndex("by_workspace_email", (q) => q.eq("workspaceId", workspaceId))
        .collect();
      for (const m of ms) {
        const key = m.userId ?? `${INVITE_PREFIX}${m.email}`;
        const p = byUser.get(key) ?? {
          userId: key,
          email: m.email,
          name: m.displayName ?? m.email.split("@")[0],
          pending: !m.userId,
          workspaceIds: [],
        };
        if (m.displayName) p.name = m.displayName;
        p.workspaceIds.push(workspaceId);
        byUser.set(key, p);
      }
    }
    return [...byUser.values()].map((p) => ({ ...p, isMe: p.userId === ctx.viewer.userId }));
  },
});

/**
 * 「上一层」选择器的候选：某个空间里所有没删除的节点（含空间根节点）。
 * 只能在同一个空间里移动（CROSS_WORKSPACE），所以按任务所在空间取数；ancestorIds 经 redactNode 裁剪，
 * 前端用它排除自己的子孙（服务端 move 也会拒绝 INVALID_MOVE）。
 */
export const parentOptions = authedQuery({
  args: { workspaceId: v.id("workspaces") },
  handler: async (ctx, { workspaceId }) => {
    assertWorkspace(ctx.viewer, workspaceId);
    const all = await ctx.db
      .query("nodes")
      .withIndex("by_workspace_path", (q) => q.eq("workspaceId", workspaceId))
      .collect();
    const cache = new Map<Id<"nodes">, Id<"workspaces"> | null>();
    const out = [];
    for (const n of all) {
      if (n.deletedAt !== undefined) continue;
      const r = await redactNode(ctx, ctx.viewer, n, cache);
      out.push({ _id: n._id, title: n.title, type: n.type, depth: r.depth, ancestorIds: r.ancestorIds });
    }
    return out;
  },
});

/** 某个空间下可以挂任务的项目（type = project），给「新建任务」和「改所属项目」用。 */
export const projects = authedQuery({
  args: { workspaceId: v.id("workspaces") },
  handler: async (ctx, { workspaceId }) => {
    assertWorkspace(ctx.viewer, workspaceId);
    const all = await ctx.db
      .query("nodes")
      .withIndex("by_workspace_path", (q) => q.eq("workspaceId", workspaceId))
      .collect();
    return all
      .filter((n) => n.deletedAt === undefined && n.type === "project")
      .map((n) => ({ _id: n._id, title: n.title }));
  },
});
