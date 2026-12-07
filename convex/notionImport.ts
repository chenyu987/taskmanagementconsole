import { generateKeyBetween, generateNKeysBetween } from "fractional-indexing";
import { v } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import { internalMutation, type MutationCtx } from "./_generated/server";
import { normalizeEmail } from "./lib/email";
import { refreshRollups } from "./lib/rollup";
import { positionUnder } from "./lib/tree";
import { AI_ASSIGNEE, INVITE_PREFIX } from "./nodes";
import { nodePriority, nodeStatus } from "./schema";
import { noteTextFromJson } from "./lib/noteText";
import { readNoteJson, sync } from "./notes";
import { applyStatusChange } from "./lib/status";

/**
 * 阶段 5：从 LYC 的 Notion（Tasks + Projects 数据库）导入。只能在命令行用部署管理员身份运行（internal）：
 *
 *   npx convex run notionImport:importTasks "$(cat notion-export.json)"
 *
 * - 按 notionPageId 去重：重复运行会更新已有节点，不会重复创建。
 * - space = "team" 进 EverHarvest；"personal" 进私人。area 只用在私人空间：在「人生」下面建同名的领域节点。
 *   拿不准的（Notion 里 Area 为空）由调用方放进私人，cxuq 看不到，LYC 之后可以自己移。
 * - 任务的 sortKey 按传入顺序（= Notion「Default view」的顺序）生成，表格里同一状态内按它排，和 Notion 一致。
 * - 负责人按邮箱找成员：已加入用用户 id，还没注册用 `invite:<邮箱>`，"ai" 就是 AI。
 */
const space = v.union(v.literal("personal"), v.literal("team"));

export const importTasks = internalMutation({
  args: {
    /** 成员显示名，如 { email: "…", name: "LYC" } */
    names: v.array(v.object({ email: v.string(), name: v.string() })),
    projects: v.array(
      v.object({
        notionId: v.string(),
        title: v.string(),
        space,
        area: v.optional(v.string()),
        priority: v.optional(nodePriority),
      }),
    ),
    tasks: v.array(
      v.object({
        notionId: v.string(),
        title: v.string(),
        status: nodeStatus,
        space,
        area: v.optional(v.string()),
        project: v.optional(v.string()),
        /** 成员邮箱，或 "ai" */
        assignee: v.optional(v.string()),
        priority: v.optional(nodePriority),
        estimatedHours: v.optional(v.number()),
        actualHours: v.optional(v.number()),
        startDate: v.optional(v.string()),
        dueDate: v.optional(v.string()),
        completedDate: v.optional(v.string()),
        createdAt: v.number(),
        dependsOn: v.array(v.string()),
      }),
    ),
  },
  handler: async (ctx, { names, projects, tasks }) => {
    const workspaces = await ctx.db.query("workspaces").collect();
    const wsOf = (s: "personal" | "team") => {
      const w = workspaces.find((x) => x.name === (s === "team" ? "EverHarvest" : "私人"));
      if (!w?.rootNodeId) throw new Error(`workspace for ${s} not found`);
      return w;
    };
    const personal = wsOf("personal");
    const team = wsOf("team");
    const personalRoot = (await ctx.db.get(personal.rootNodeId!))!;
    const teamRoot = (await ctx.db.get(team.rootNodeId!))!;

    for (const { email, name } of names) {
      const ms = await ctx.db
        .query("memberships")
        .withIndex("by_email", (q) => q.eq("email", normalizeEmail(email)))
        .collect();
      for (const m of ms) await ctx.db.patch(m._id, { displayName: name });
    }

    // 全局递增的排序键：领域、项目、任务各取一段，同一个父节点下的兄弟也就按 Notion 顺序排
    const areaTitles = [...new Set([...projects, ...tasks].filter((x) => x.space === "personal" && x.area).map((x) => x.area!))];
    const keys = generateNKeysBetween(null, null, areaTitles.length + projects.length + tasks.length);
    let k = 0;
    const now = Date.now();
    const touched = new Set<Id<"nodes">>();

    /** 新建或更新一个节点（按 notionPageId 或「父节点 + 标题 + 类型」找已有的） */
    async function upsert(
      parent: Doc<"nodes">,
      find: (n: Doc<"nodes">) => boolean,
      fields: Partial<Doc<"nodes">> & { title: string; type: string },
      existing?: Doc<"nodes"> | null,
    ): Promise<Doc<"nodes">> {
      const sortKey = keys[k++];
      let node = existing ?? null;
      let id: Id<"nodes">;
      if (!node) {
        const siblings = await ctx.db
          .query("nodes")
          .withIndex("by_parent_sort", (q) => q.eq("parentId", parent._id))
          .collect();
        node = siblings.find((n) => n.deletedAt === undefined && find(n)) ?? null;
      }
      if (node) {
        id = node._id;
        // 已导入过：更新字段；如果父节点变了（Notion 里换了项目 / 领域），挪过去。导入的节点没有子节点，不用改子孙。
        const moved = node.parentId !== parent._id;
        await ctx.db.patch(node._id, {
          ...fields,
          sortKey,
          ...(moved ? { parentId: parent._id, ...positionUnder(parent, node._id) } : {}),
          updatedAt: now,
        });
        if (moved) touched.add(node.parentId!);
      } else {
        id = await ctx.db.insert("nodes", {
          ...fields,
          parentId: parent._id,
          ancestorIds: [],
          path: "",
          depth: 0,
          sortKey,
          workspaceId: parent.workspaceId,
          createdAt: fields.createdAt ?? now,
          updatedAt: now,
        });
        await ctx.db.patch(id, positionUnder(parent, id));
      }
      touched.add(parent._id);
      return (await ctx.db.get(id))!;
    }
    const byNotionId = (id: string) =>
      ctx.db
        .query("nodes")
        .withIndex("by_notionPageId", (q) => q.eq("notionPageId", id))
        .first();

    const areas = new Map<string, Doc<"nodes">>();
    for (const title of areaTitles) {
      areas.set(title, await upsert(personalRoot, (n) => n.type === "area" && n.title === title, { title, type: "area" }));
    }
    const parentFor = (s: "personal" | "team", area?: string) =>
      s === "team" ? teamRoot : area ? areas.get(area)! : personalRoot;

    const projectNodes = new Map<string, Doc<"nodes">>();
    for (const p of projects) {
      const node = await upsert(
        parentFor(p.space, p.area),
        () => false,
        { title: p.title, type: "project", priority: p.priority, notionPageId: p.notionId },
        await byNotionId(p.notionId),
      );
      projectNodes.set(p.notionId, node);
    }

    async function assigneeFor(email: string | undefined, workspaceId: Id<"workspaces">) {
      if (!email) return undefined;
      if (email === AI_ASSIGNEE) return AI_ASSIGNEE;
      const m = await ctx.db
        .query("memberships")
        .withIndex("by_workspace_email", (q) => q.eq("workspaceId", workspaceId).eq("email", normalizeEmail(email)))
        .first();
      if (!m) throw new Error(`${email} is not a member of the task's space`);
      return m.userId ?? `${INVITE_PREFIX}${m.email}`;
    }

    const taskNodes = new Map<string, Id<"nodes">>();
    for (const t of tasks) {
      const parent = t.project ? projectNodes.get(t.project)! : parentFor(t.space, t.area);
      if (parent.workspaceId !== (t.space === "team" ? team._id : personal._id)) {
        throw new Error(`task ${t.notionId} and its project are in different spaces`);
      }
      const completedAt = t.completedDate
        ? Date.UTC(+t.completedDate.slice(0, 4), +t.completedDate.slice(5, 7) - 1, +t.completedDate.slice(8, 10), 12)
        : undefined;
      const node = await upsert(
        parent,
        () => false,
        {
          title: t.title,
          type: "task",
          status: t.status,
          assigneeId: await assigneeFor(t.assignee, parent.workspaceId),
          priority: t.priority,
          estimatedHours: t.estimatedHours,
          actualHours: t.actualHours,
          startDate: t.startDate,
          dueDate: t.dueDate,
          completedAt,
          notionPageId: t.notionId,
          createdAt: t.createdAt,
        },
        await byNotionId(t.notionId),
      );
      taskNodes.set(t.notionId, node._id);
    }

    // 依赖：Depends On → depends_on 连线（重复运行不重复建）
    let links = 0;
    for (const t of tasks) {
      const fromId = taskNodes.get(t.notionId)!;
      const existing = await ctx.db
        .query("nodeLinks")
        .withIndex("by_from", (q) => q.eq("fromId", fromId).eq("kind", "depends_on"))
        .collect();
      for (const dep of t.dependsOn) {
        const toId = taskNodes.get(dep);
        if (!toId || existing.some((l) => l.toId === toId)) continue;
        await ctx.db.insert("nodeLinks", { fromId, toId, kind: "depends_on", createdAt: now });
        links++;
      }
    }

    for (const id of touched) await refreshRollups(ctx, id);
    return { areas: areas.size, projects: projectNodes.size, tasks: taskNodes.size, links };
  },
});


/** 找工作区（私人 / EverHarvest）和它的根节点 */
async function spaceRoot(ctx: MutationCtx, s: "personal" | "team") {
  const ws = (await ctx.db.query("workspaces").collect()).find((x) => x.name === (s === "team" ? "EverHarvest" : "私人"));
  if (!ws?.rootNodeId) throw new Error(`workspace for ${s} not found`);
  return (await ctx.db.get(ws.rootNodeId))!;
}

/**
 * Notion 的 Goals 库 → type = "goal" 的节点（目标）。只能在命令行运行（internal），按 notionPageId 去重，可以重复运行：
 *
 *   npx convex run --prod notionImport:importGoals "$(cat goals.json)"
 *
 * - 放在空间根下（私人的可以指定「人生」下的领域），排在已有子节点前面；已导入过的只更新字段，不挪位置（LYC 可能已经移动过）。
 * - Notion 的状态：Planned → 不设状态（和项目一样，不出现在任务表里），In Progress → in_progress，Achieved → done。
 *   Target → 截止日。Metric 由调用方放进笔记正文（importNotes）。
 */
export const importGoals = internalMutation({
  args: {
    goals: v.array(
      v.object({
        notionId: v.string(),
        title: v.string(),
        space,
        area: v.optional(v.string()),
        status: v.optional(nodeStatus),
        dueDate: v.optional(v.string()),
        createdAt: v.number(),
      }),
    ),
  },
  handler: async (ctx, { goals }) => {
    const now = Date.now();
    let created = 0;
    let updated = 0;
    const touched = new Set<Id<"nodes">>();
    for (const g of goals) {
      const fields = { title: g.title, type: "goal", status: g.status, dueDate: g.dueDate, updatedAt: now };
      const existing = await ctx.db
        .query("nodes")
        .withIndex("by_notionPageId", (q) => q.eq("notionPageId", g.notionId))
        .first();
      if (existing) {
        await ctx.db.patch(existing._id, fields);
        updated++;
        continue;
      }
      let parent = await spaceRoot(ctx, g.space);
      if (g.space === "personal" && g.area) {
        const area = (
          await ctx.db
            .query("nodes")
            .withIndex("by_parent_sort", (q) => q.eq("parentId", parent._id))
            .collect()
        ).find((n) => n.deletedAt === undefined && n.type === "area" && n.title === g.area);
        if (area) parent = area;
      }
      const first = await ctx.db
        .query("nodes")
        .withIndex("by_parent_sort", (q) => q.eq("parentId", parent._id))
        .first();
      const id = await ctx.db.insert("nodes", {
        ...fields,
        parentId: parent._id,
        ancestorIds: [],
        path: "",
        depth: 0,
        sortKey: generateKeyBetween(null, first?.sortKey ?? null),
        workspaceId: parent.workspaceId,
        notionPageId: g.notionId,
        createdAt: g.createdAt,
      });
      await ctx.db.patch(id, positionUnder(parent, id));
      touched.add(parent._id);
      created++;
    }
    for (const id of touched) await refreshRollups(ctx, id);
    return { created, updated };
  },
});

/**
 * Notion 页面正文 → 节点的长笔记。正文（Notion MCP 读出的 Markdown）先在本机用 @blocknote/server-util 转成 BlockNote 的 ProseMirror JSON，再运行：
 *
 *   npx convex run --prod notionImport:importNotes "$(cat notes.json)"
 *
 * - 按 notionPageId 找节点；找不到或在回收站的跳过。
 * - 已经有笔记的不覆盖（LYC 可能已经在这边写过），所以可以重复运行。
 * - 同时写 noteText（表格里的笔记图标、导出、以后的全文搜索），不记变更记录（导入不是谁的编辑）。
 */
export const importNotes = internalMutation({
  args: { notes: v.array(v.object({ notionId: v.string(), doc: v.any() })) },
  handler: async (ctx, { notes }) => {
    let created = 0;
    const skipped: string[] = [];
    for (const { notionId, doc } of notes) {
      const node = await ctx.db
        .query("nodes")
        .withIndex("by_notionPageId", (q) => q.eq("notionPageId", notionId))
        .first();
      if (!node || node.deletedAt !== undefined || (await readNoteJson(ctx, node._id)) !== null) {
        skipped.push(notionId);
        continue;
      }
      await sync.create(ctx, node._id, doc);
      await ctx.db.patch(node._id, { noteText: noteTextFromJson(JSON.stringify(doc)), updatedAt: Date.now() });
      created++;
    }
    return { created, skipped };
  },
});

const noonUtc = (d: string) => Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10), 12);

/**
 * 增量同步 Notion Tasks（LYC 2026-12-04）。和 importTasks 不同：不重排、不挪位置，只改传进来的字段，
 * 所以在 TaskTree 里排过的顺序、换过的父节点、加的领域都不动。调用方先比较两边，只传 Notion 里变了的字段。
 *
 *   npx convex run --prod notionImport:syncTasks "$(cat sync.json)"
 *
 * - updates：按 notionPageId 找节点；找不到或已在回收站的跳过（LYC 在 TaskTree 里删掉的不恢复）。
 *   状态走 applyStatusChange；Notion 有完成日期时 completedAt 用那天。
 * - creates：Notion 里新加的任务，排在空间根的最后面；已经有这个 notionPageId 的跳过，可以重复运行。
 */
export const syncTasks = internalMutation({
  args: {
    updates: v.array(
      v.object({
        notionId: v.string(),
        title: v.optional(v.string()),
        status: v.optional(nodeStatus),
        startDate: v.optional(v.string()),
        dueDate: v.optional(v.string()),
        completedDate: v.optional(v.string()),
        logged: v.optional(v.boolean()),
        /** 成员邮箱，或 "ai" */
        assignee: v.optional(v.string()),
      }),
    ),
    creates: v.array(
      v.object({
        notionId: v.string(),
        title: v.string(),
        status: v.optional(nodeStatus),
        space,
        /** 成员邮箱，或 "ai" */
        assignee: v.optional(v.string()),
        startDate: v.optional(v.string()),
        dueDate: v.optional(v.string()),
        completedDate: v.optional(v.string()),
        logged: v.optional(v.boolean()),
        createdAt: v.number(),
      }),
    ),
  },
  handler: async (ctx, { updates, creates }) => {
    const now = Date.now();
    const touched = new Set<Id<"nodes">>();
    const skipped: string[] = [];
    const byNotionId = (id: string) =>
      ctx.db
        .query("nodes")
        .withIndex("by_notionPageId", (q) => q.eq("notionPageId", id))
        .first();

    async function memberAssignee(workspaceId: Id<"workspaces">, email: string) {
      if (email === AI_ASSIGNEE) return AI_ASSIGNEE;
      const m = await ctx.db
        .query("memberships")
        .withIndex("by_workspace_email", (q) => q.eq("workspaceId", workspaceId).eq("email", normalizeEmail(email)))
        .first();
      if (!m) throw new Error(`${email} is not a member of the task's space`);
      return m.userId ?? `${INVITE_PREFIX}${m.email}`;
    }

    let updated = 0;
    for (const u of updates) {
      const node = await byNotionId(u.notionId);
      if (!node || node.deletedAt !== undefined) {
        skipped.push(u.notionId);
        continue;
      }
      const patch: Partial<Doc<"nodes">> = { updatedAt: now };
      if (u.title !== undefined) patch.title = u.title;
      if (u.startDate !== undefined) patch.startDate = u.startDate;
      if (u.dueDate !== undefined) patch.dueDate = u.dueDate;
      if (u.logged !== undefined) patch.logged = u.logged;
      if (u.assignee !== undefined) patch.assigneeId = await memberAssignee(node.workspaceId, u.assignee);
      if (u.status !== undefined) Object.assign(patch, applyStatusChange(node, u.status, now));
      if (u.completedDate !== undefined && (patch.status ?? node.status) === "done") patch.completedAt = noonUtc(u.completedDate);
      await ctx.db.patch(node._id, patch);
      if (u.status !== undefined && node.parentId) touched.add(node.parentId);
      updated++;
    }

    let created = 0;
    for (const c of creates) {
      if (await byNotionId(c.notionId)) continue;
      const parent = await spaceRoot(ctx, c.space);
      const assigneeId = c.assignee ? await memberAssignee(parent.workspaceId, c.assignee) : undefined;
      const last = await ctx.db
        .query("nodes")
        .withIndex("by_parent_sort", (q) => q.eq("parentId", parent._id))
        .order("desc")
        .first();
      const status = applyStatusChange({ status: undefined, startedAt: undefined, completedAt: undefined }, c.status, now);
      const id = await ctx.db.insert("nodes", {
        title: c.title,
        type: "task",
        ...status,
        ...(c.completedDate && c.status === "done" ? { completedAt: noonUtc(c.completedDate) } : {}),
        assigneeId,
        startDate: c.startDate,
        dueDate: c.dueDate,
        logged: c.logged,
        notionPageId: c.notionId,
        parentId: parent._id,
        ancestorIds: [],
        path: "",
        depth: 0,
        sortKey: generateKeyBetween(last?.sortKey ?? null, null),
        workspaceId: parent.workspaceId,
        createdAt: c.createdAt,
        updatedAt: now,
      });
      await ctx.db.patch(id, positionUnder(parent, id));
      touched.add(parent._id);
      created++;
    }

    for (const id of touched) await refreshRollups(ctx, id);
    return { updated, created, skipped };
  },
});

/**
 * 同步 Notion 的 Area（LYC 2026-12-07）。只能在命令行运行（internal）：
 *
 *   npx convex run --prod notionImport:syncAreas "$(cat areas.json)"
 *
 * - area = "EverHarvest" → 放进 EverHarvest 空间（根下面最后）；其他（个人 / 求职 / Side Project）→ 私人空间「人生」根下同名领域的下面。
 * - 已经在对的空间、对的领域里的不动（LYC 可能已经挪到某个项目下面）。
 * - 跨空间移动是这里特意做的明确操作（普通 move 仍然拒绝 CROSS_WORKSPACE）：只挪没有子节点的任务；
 *   别的空间的自定义属性值、领域、图上坐标去掉；负责人不是新空间成员就清空；评论跟着节点走；变更记录留在原空间（历史不外泄）。
 */
export const syncAreas = internalMutation({
  args: { items: v.array(v.object({ notionId: v.string(), area: v.string() })) },
  handler: async (ctx, { items }) => {
    const now = Date.now();
    const touched = new Set<Id<"nodes">>();
    const moved: string[] = [];
    const skipped: string[] = [];
    const personalRoot = await spaceRoot(ctx, "personal");
    const teamRoot = await spaceRoot(ctx, "team");
    const personalChildren = await ctx.db
      .query("nodes")
      .withIndex("by_parent_sort", (q) => q.eq("parentId", personalRoot._id))
      .collect();

    for (const { notionId, area } of items) {
      const node = await ctx.db
        .query("nodes")
        .withIndex("by_notionPageId", (q) => q.eq("notionPageId", notionId))
        .first();
      if (!node || node.deletedAt !== undefined) {
        skipped.push(notionId);
        continue;
      }
      let target: Doc<"nodes">;
      if (area === "EverHarvest") target = teamRoot;
      else {
        const a = personalChildren.find((n) => n.deletedAt === undefined && n.type === "area" && n.title === area);
        if (!a) throw new Error(`area ${area} not found`);
        target = a;
      }
      const inPlace =
        node.workspaceId === target.workspaceId &&
        (area === "EverHarvest" || node.ancestorIds.includes(target._id)) &&
        (node.areaIds === undefined || node.areaIds.includes(target._id));
      if (inPlace) continue;

      const cross = node.workspaceId !== target.workspaceId;
      const patch: Partial<Doc<"nodes">> = { updatedAt: now };
      if (cross) {
        const child = await ctx.db
          .query("nodes")
          .withIndex("by_parent_sort", (q) => q.eq("parentId", node._id))
          .first();
        if (child) throw new Error(`${notionId} has children; move it by hand`);
        patch.workspaceId = target.workspaceId;
        // 别的空间的属性值、领域不跟过去
        const props = await ctx.db
          .query("properties")
          .withIndex("by_workspace", (q) => q.eq("workspaceId", target.workspaceId))
          .collect();
        if (node.props) {
          const keep = Object.fromEntries(Object.entries(node.props).filter(([k]) => props.some((p) => p._id === k)));
          patch.props = keep;
        }
        if (node.assigneeId && node.assigneeId !== AI_ASSIGNEE) {
          const ms = await ctx.db
            .query("memberships")
            .withIndex("by_workspace_user", (q) => q.eq("workspaceId", target.workspaceId))
            .collect();
          if (!ms.some((m) => m.userId === node.assigneeId || `${INVITE_PREFIX}${m.email}` === node.assigneeId)) {
            patch.assigneeId = undefined;
          }
        }
        for (const l of await ctx.db.query("nodeLayouts").withIndex("by_node_view", (q) => q.eq("nodeId", node._id)).collect()) {
          await ctx.db.delete(l._id);
        }
        for (const c of await ctx.db.query("comments").withIndex("by_node", (q) => q.eq("nodeId", node._id)).collect()) {
          await ctx.db.patch(c._id, { workspaceId: target.workspaceId });
        }
      }
      // 领域：明确设过的换成目标领域（EverHarvest 的根就是领域）
      if (node.areaIds !== undefined) patch.areaIds = [target._id];
      const last = await ctx.db
        .query("nodes")
        .withIndex("by_parent_sort", (q) => q.eq("parentId", target._id))
        .order("desc")
        .first();
      patch.parentId = target._id;
      patch.sortKey = generateKeyBetween(last?.sortKey ?? null, null);
      Object.assign(patch, positionUnder(target, node._id));
      await ctx.db.patch(node._id, patch);
      if (node.parentId) touched.add(node.parentId);
      touched.add(target._id);
      moved.push(node.title);
    }
    for (const id of touched) await refreshRollups(ctx, id);
    return { moved, skipped };
  },
});
