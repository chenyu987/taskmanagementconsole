import { ConvexError } from "convex/values";
import { api } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import type { ActionCtx } from "./_generated/server";
import { tokenHttpAction } from "./lib/functions";

/**
 * MCP 服务器（阶段 4，LYC 2026-12-03）：让 Claude 等 AI 客户端读写任务。
 *
 * - 传输：MCP 的 Streamable HTTP，`POST /mcp`，一次请求一条（或一批）JSON-RPC，直接回 JSON（不开 SSE 流）。
 * - 认证：`Authorization: Bearer <API token>`（`npx convex run --prod apiTokens:issue …` 签发）。
 * - 权限：每个工具都是调用网页用的同一批公开函数，带上 apiToken（见 lib/functions.ts），
 *   所以 token 的权限和本人完全一样：cxuq 的 token 只看得到 EverHarvest。没有另写一套数据访问。
 * - 通过 MCP 做的改动在变更记录里记成「AI」。
 * - 不提供删除：AI 只能新建、修改、移动、评论、连线。
 */

const PROTOCOL_VERSIONS = ["2025-06-18", "2025-03-26", "2024-11-05"];
const MAX_TASKS = 500;

type Json = null | boolean | number | string | Json[] | { [k: string]: Json };
type RpcRequest = { jsonrpc?: string; id?: string | number | null; method?: string; params?: Record<string, unknown> };
type Args = Record<string, unknown>;

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const STATUSES = ["backlog", "pending", "in_progress", "blocked", "done", "cancelled"] as const;
const PRIORITIES = ["p0", "p1", "p2"] as const;

/** 工具出错：作为工具结果（isError）返回给 AI，而不是协议错误 */
class ToolError extends Error {}

const str = (a: Args, k: string, required = false): string | undefined => {
  const v = a[k];
  if (v === undefined || v === null || v === "") {
    if (required) throw new ToolError(`缺少参数 ${k}`);
    return undefined;
  }
  if (typeof v !== "string") throw new ToolError(`参数 ${k} 应该是字符串`);
  return v;
};
/** 可以清空的字段：null = 清空，undefined = 不改 */
const clearableStr = (a: Args, k: string): string | null | undefined => (a[k] === null ? null : str(a, k));
const clearableNum = (a: Args, k: string): number | null | undefined => {
  const v = a[k];
  if (v === undefined) return undefined;
  if (v === null) return null;
  if (typeof v !== "number" || !isFinite(v)) throw new ToolError(`参数 ${k} 应该是数字`);
  return v;
};
const oneOf = <T extends string>(a: Args, k: string, options: readonly T[]): T | null | undefined => {
  const v = clearableStr(a, k);
  if (v === undefined || v === null) return v;
  if (!options.includes(v as T)) throw new ToolError(`参数 ${k} 只能是 ${options.join(" / ")}`);
  return v as T;
};
const date = (a: Args, k: string) => {
  const v = clearableStr(a, k);
  if (v && !DATE.test(v)) throw new ToolError(`参数 ${k} 的格式是 YYYY-MM-DD`);
  return v;
};

const STATUS_SCHEMA = {
  type: "string",
  description: "backlog / pending / in_progress / blocked / done / cancelled，或这个空间里新加的状态的名字（如「待验证」，list_spaces 的 statuses 里有）",
};
const PRIORITY_SCHEMA = { type: ["string", "null"], enum: [...PRIORITIES, null], description: "p0（最急）/ p1 / p2；null 清空" };
const TASK_FIELDS = {
  title: { type: "string" },
  status: { ...STATUS_SCHEMA, type: ["string", "null"] },
  priority: PRIORITY_SCHEMA,
  assignee: { type: ["string", "null"], description: "负责人：me、ai、成员的显示名或用户 id；null 清空" },
  start_date: { type: ["string", "null"], description: "开始日 YYYY-MM-DD；null 清空" },
  due_date: { type: ["string", "null"], description: "截止日 YYYY-MM-DD；null 清空" },
  estimated_hours: { type: ["number", "null"] },
  actual_hours: { type: ["number", "null"] },
  notes: { type: ["string", "null"], description: "一行备注（不是长笔记）" },
  today: { type: "string", description: "用户本地的今天 YYYY-MM-DD。状态变成 in_progress、开始日还空着时，开始日填这天；不传按 UTC" },
};

export const TOOLS = [
  {
    name: "list_spaces",
    description: "列出你能看到的空间（工作区），以及每个空间的成员。空间决定谁能看到；任务属于且只属于一个空间。",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
  },
  {
    name: "list_tasks",
    description:
      "列出任务（和网页上的任务表同一份数据，几个空间合在一起）。默认不含已完成和已取消的。返回每个任务的 id、标题、空间、状态、负责人、优先级、日期、所属项目、上一层 / 下一层、依赖。",
    inputSchema: {
      type: "object",
      properties: {
        space: { type: "string", description: "只看这个空间（名字或 id）" },
        status: { type: "array", items: STATUS_SCHEMA, description: "只看这些状态" },
        assignee: { type: "string", description: "只看这个负责人：me、ai、unassigned、显示名或用户 id" },
        query: { type: "string", description: "标题里包含这段文字（不分大小写）" },
        include_done: { type: "boolean", description: "包含已完成 / 已取消的（默认 false）" },
        limit: { type: "number", description: `最多返回几条（默认 100，最多 ${MAX_TASKS}）` },
      },
      additionalProperties: false,
    },
  },
  {
    name: "today",
    description: "今天要做的事：逾期的、今天要做的（今天到期 / 已开始 / 进行中 / 今天完成）、进行中的项目。",
    inputSchema: {
      type: "object",
      properties: {
        date: { type: "string", description: "今天的日期 YYYY-MM-DD（用户所在时区）。不传就按 utc_offset_minutes 算" },
        utc_offset_minutes: { type: "number", description: "用户时区相对 UTC 的分钟数，例如北京 480、纽约 -300。默认 0" },
      },
      additionalProperties: false,
    },
  },
  {
    name: "search",
    description: "全文搜索：标题和长笔记正文，几个空间一起搜（包括项目、要点、目标等非任务节点）。标题命中排在前面；笔记命中带一小段上下文。",
    inputSchema: {
      type: "object",
      properties: { query: { type: "string" }, limit: { type: "number", description: "最多返回几条（默认 20，最多 50）" } },
      required: ["query"],
      additionalProperties: false,
    },
  },
  {
    name: "get_node",
    description: "读一个节点（任务、项目、要点……）的全部字段、长笔记的纯文本、直接子节点和评论。",
    inputSchema: { type: "object", properties: { id: { type: "string" } }, required: ["id"], additionalProperties: false },
  },
  {
    name: "create_task",
    description: "新建一个任务。parent_id 给了就建在那个节点下面，否则建在 space 的根下面（只有一个空间时可以都不给）。不会替用户填状态，除非传了 status。",
    inputSchema: {
      type: "object",
      properties: { parent_id: { type: "string" }, space: { type: "string", description: "空间名字或 id" }, ...TASK_FIELDS },
      required: ["title"],
      additionalProperties: false,
    },
  },
  {
    name: "update_node",
    description: "修改一个节点的字段。只改传了的字段；传 null 清空。",
    inputSchema: {
      type: "object",
      properties: {
        id: { type: "string" },
        type: { type: "string", description: "类型标签：task / project / area / bullet / note / goal / vision …" },
        ...TASK_FIELDS,
        logged: { type: "boolean", description: "已写入日历（做完的事记进日历了没有）" },
      },
      required: ["id"],
      additionalProperties: false,
    },
  },
  {
    name: "move_node",
    description: "把节点（连同下面的全部）挪到另一个节点下面，也就是换「主上一层」。只能在同一个空间里挪。",
    inputSchema: {
      type: "object",
      properties: { id: { type: "string" }, parent_id: { type: "string" } },
      required: ["id", "parent_id"],
      additionalProperties: false,
    },
  },
  {
    name: "add_comment",
    description: "在节点下面发一条评论。",
    inputSchema: {
      type: "object",
      properties: { id: { type: "string" }, body: { type: "string" } },
      required: ["id", "body"],
      additionalProperties: false,
    },
  },
  {
    name: "link",
    description:
      "连线。kind = depends_on：from 依赖 to（to 做完 from 才能开工；不能成环）。kind = serves：from 成为 to 的另一个上一层（to 同时服务于 from）。返回连线 id。",
    inputSchema: {
      type: "object",
      properties: { from_id: { type: "string" }, to_id: { type: "string" }, kind: { type: "string", enum: ["depends_on", "serves"] } },
      required: ["from_id", "to_id", "kind"],
      additionalProperties: false,
    },
  },
  {
    name: "unlink",
    description: "删掉一条连线（依赖或另一个上一层）。连线 id 在 list_tasks 的 depends_on / blocking / also_parents / also_children 里。",
    inputSchema: { type: "object", properties: { link_id: { type: "string" } }, required: ["link_id"], additionalProperties: false },
  },
];

type Ctx = { ctx: ActionCtx; apiToken: string };
type Space = { _id: Id<"workspaces">; name: string; rootNodeId?: Id<"nodes">; role: string };
type Person = { userId: string; name: string; email: string; pending: boolean; workspaceIds: Id<"workspaces">[]; isMe: boolean };

async function me({ ctx, apiToken }: Ctx) {
  return (await ctx.runQuery(api.viewer.me, { apiToken })) as { userId: string; workspaces: Space[] };
}

function findSpace(spaces: Space[], key: string): Space {
  const s = spaces.find((w) => w._id === key) ?? spaces.find((w) => w.name.toLowerCase() === key.toLowerCase());
  if (!s) throw new ToolError(`找不到空间「${key}」。可用的空间：${spaces.map((w) => w.name).join("、")}`);
  return s;
}

/** 负责人：me / ai / 显示名 / 用户 id → 存进数据库的 assigneeId */
function resolveAssignee(value: string | null | undefined, people: Person[], myId: string): string | null | undefined {
  if (value === undefined || value === null) return value;
  if (value === "me") return myId;
  if (value.toLowerCase() === "ai") return "ai";
  const p = people.find((x) => x.userId === value) ?? people.find((x) => x.name.toLowerCase() === value.toLowerCase()) ?? people.find((x) => x.email === value.toLowerCase());
  if (!p) throw new ToolError(`找不到负责人「${value}」。可用的：me、ai、${people.map((x) => x.name).join("、")}`);
  return p.userId;
}

function taskFields(a: Args) {
  return {
    title: str(a, "title"),
    // 内置状态或新加的状态的名字：在知道是哪个空间之后再解析（statusFields）
    status: clearableStr(a, "status"),
    priority: oneOf(a, "priority", PRIORITIES),
    startDate: date(a, "start_date"),
    dueDate: date(a, "due_date"),
    estimatedHours: clearableNum(a, "estimated_hours"),
    actualHours: clearableNum(a, "actual_hours"),
    notes: clearableStr(a, "notes"),
    today: date(a, "today") ?? undefined,
  };
}

type SpaceStatus = { id: string; base: (typeof STATUSES)[number]; name?: string; hidden?: boolean };
/** status 参数 → nodes.update / create 的字段：内置状态原样；新加的状态按名字（不分大小写）找，找到就给 statusOption */
function statusFields(value: string | null | undefined, options: SpaceStatus[]): { status?: (typeof STATUSES)[number] | null; statusOption?: string } {
  if (value === undefined) return {};
  if (value === null) return { status: null };
  if ((STATUSES as readonly string[]).includes(value)) return { status: value as (typeof STATUSES)[number] };
  const o = options.find((x) => x.id.startsWith("s_") && (x.name ?? "").toLowerCase() === value.toLowerCase());
  if (!o) {
    const custom = options.filter((x) => x.id.startsWith("s_")).map((x) => x.name);
    throw new ToolError(`参数 status 只能是 ${STATUSES.join(" / ")}${custom.length ? `，或这个空间新加的：${custom.join("、")}` : ""}`);
  }
  return { status: o.base, statusOption: o.id };
}

/** 某个节点所在空间的状态列表（解析 status 参数用） */
async function statusesOfNode(c: Ctx, nodeId: Id<"nodes">): Promise<SpaceStatus[]> {
  const n = await c.ctx.runQuery(api.nodes.get, { apiToken: c.apiToken, nodeId });
  const lists = await c.ctx.runQuery(api.statuses.list, { apiToken: c.apiToken });
  return lists.find((x: { workspaceId: string }) => x.workspaceId === n.workspaceId)?.options ?? [];
}

/** 去掉 undefined，免得 Convex 的参数校验报多余字段 */
function defined<T extends Record<string, unknown>>(o: T): Partial<T> {
  return Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as Partial<T>;
}

async function callTool(c: Ctx, name: string, a: Args): Promise<Json> {
  const { ctx, apiToken } = c;
  switch (name) {
    case "list_spaces": {
      const { workspaces } = await me(c);
      const people = (await ctx.runQuery(api.tasks.people, { apiToken })) as Person[];
      const statusLists = await ctx.runQuery(api.statuses.list, { apiToken });
      return workspaces.map((w) => ({
        id: w._id,
        name: w.name,
        role: w.role,
        root_id: w.rootNodeId ?? null,
        // 这个空间能用的状态：内置的 value 是状态值，新加的 value 是名字，counts_as = 系统按哪个内置状态算
        statuses: (statusLists.find((x) => x.workspaceId === w._id)?.options ?? [])
          .filter((o) => !o.hidden)
          .map((o) => ({ value: o.id.startsWith("s_") ? (o.name ?? o.id) : o.id, name: o.name ?? null, counts_as: o.base as string })),
        members: people.filter((p) => p.workspaceIds.includes(w._id)).map((p) => ({ id: p.userId, name: p.name, me: p.isMe, pending: p.pending })),
      }));
    }

    case "list_tasks": {
      const { userId, workspaces } = await me(c);
      const space = str(a, "space");
      const ws = space ? findSpace(workspaces, space) : null;
      const statuses = Array.isArray(a.status) ? (a.status as string[]) : null;
      const q = str(a, "query")?.toLowerCase();
      const assignee = str(a, "assignee");
      const people = (await ctx.runQuery(api.tasks.people, { apiToken })) as Person[];
      const wanted = assignee === undefined || assignee === "unassigned" ? assignee : resolveAssignee(assignee, people, userId);
      const limit = Math.min(MAX_TASKS, Math.max(1, typeof a.limit === "number" ? Math.floor(a.limit) : 100));
      const names = new Map(workspaces.map((w) => [w._id as string, w.name]));
      const personName = (id?: string) => (!id ? null : id === "ai" ? "AI" : (people.find((p) => p.userId === id)?.name ?? id));
      const rows = await ctx.runQuery(api.tasks.list, { apiToken });
      const statusLists = await ctx.runQuery(api.statuses.list, { apiToken });
      const customName = (wsId: string, id?: string) => (id ? (statusLists.find((x) => x.workspaceId === wsId)?.options.find((o) => o.id === id)?.name ?? null) : null);
      const out = rows
        .filter((r) => !ws || r.workspaceId === ws._id)
        .filter((r) => (statuses ? statuses.includes(r.status ?? "") : a.include_done === true || (r.status !== "done" && r.status !== "cancelled")))
        .filter((r) => !q || r.title.toLowerCase().includes(q))
        .filter((r) => wanted === undefined || (wanted === "unassigned" ? !r.assigneeId : r.assigneeId === wanted));
      return {
        total: out.length,
        tasks: out.slice(0, limit).map((r) => ({
          id: r._id,
          title: r.title,
          type: r.type,
          space: names.get(r.workspaceId) ?? null,
          status: r.status ?? null,
          // 新加的状态（「待验证」）的名字；status 是它挂的内置状态
          ...(customName(r.workspaceId, r.statusOption) ? { status_label: customName(r.workspaceId, r.statusOption) } : {}),
          assignee: personName(r.assigneeId),
          priority: r.priority ?? null,
          start_date: r.startDate ?? null,
          due_date: r.dueDate ?? null,
          estimated_hours: r.estimatedHours ?? null,
          actual_hours: r.actualHours ?? null,
          logged: r.logged ?? false,
          notes: r.notes ?? null,
          has_note: r.hasNote,
          project: r.project?.title ?? null,
          parent: r.parent ? { id: r.parent._id, title: r.parent.title } : null,
          also_parents: r.alsoParents.map((p) => ({ id: p._id, title: p.title, link_id: p.linkId ?? null })),
          children: r.children.map((x) => ({ id: x._id, title: x.title })),
          also_children: r.alsoChildren.map((x) => ({ id: x._id, title: x.title, link_id: x.linkId ?? null })),
          depends_on: r.dependsOn.map((d) => ({ id: d._id, title: d.title, status: d.status ?? null, link_id: d.linkId })),
          blocking: r.blocking.map((d) => ({ id: d._id, title: d.title, link_id: d.linkId })),
          open_dependencies: r.openDeps,
        })),
      };
    }

    case "today": {
      const offset = typeof a.utc_offset_minutes === "number" ? a.utc_offset_minutes : 0;
      const today = str(a, "date") ?? new Date(Date.now() + offset * 60_000).toISOString().slice(0, 10);
      if (!DATE.test(today)) throw new ToolError("date 的格式是 YYYY-MM-DD");
      const [y, m, d] = today.split("-").map(Number);
      const dayStart = Date.UTC(y, m - 1, d) - offset * 60_000;
      const { workspaces } = await me(c);
      const names = new Map(workspaces.map((w) => [w._id as string, w.name]));
      const data = await ctx.runQuery(api.today.get, { apiToken, today, dayStart });
      const row = (r: (typeof data.today)[number]) => ({
        id: r._id,
        title: r.title,
        space: names.get(r.workspaceId) ?? null,
        path: r.crumbs.join(" › "),
        status: r.status ?? null,
        due_date: r.dueDate ?? null,
      });
      return {
        date: today,
        vision: data.vision ?? null,
        overdue: data.overdue.map(row),
        today: data.today.map(row),
        projects: data.projects.map((p) => ({ id: p._id, title: p.title, space: names.get(p.workspaceId) ?? null, done: p.done, total: p.total })),
      };
    }

    case "search": {
      const { workspaces } = await me(c);
      const names = new Map(workspaces.map((w) => [w._id as string, w.name]));
      const limit = typeof a.limit === "number" && Number.isFinite(a.limit) ? a.limit : undefined;
      const found = await ctx.runQuery(api.search.nodes, { apiToken, q: str(a, "query", true)!, limit });
      return found.map((x) => ({
        id: x._id,
        title: x.title,
        type: x.type,
        status: x.status ?? null,
        space: names.get(x.workspaceId) ?? null,
        path: x.crumbs,
        note_snippet: x.snippet,
      }));
    }

    case "get_node": {
      const nodeId = str(a, "id", true) as Id<"nodes">;
      const n = await ctx.runQuery(api.nodes.get, { apiToken, nodeId });
      const children = await ctx.runQuery(api.nodes.listChildren, { apiToken, parentId: nodeId });
      const comments = await ctx.runQuery(api.comments.list, { apiToken, nodeId });
      return {
        id: n._id,
        title: n.title,
        type: n.type,
        space_id: n.workspaceId,
        parent_id: n.parentId ?? null,
        depth: n.depth,
        status: n.status ?? null,
        assignee_id: n.assigneeId ?? null,
        priority: n.priority ?? null,
        start_date: n.startDate ?? null,
        due_date: n.dueDate ?? null,
        estimated_hours: n.estimatedHours ?? null,
        actual_hours: n.actualHours ?? null,
        notes: n.notes ?? null,
        note_text: n.noteText ?? null,
        progress: n.rollup ? { done: n.rollup.done, total: n.rollup.total } : null,
        children: children.map((x) => ({ id: x._id, title: x.title, type: x.type, status: x.status ?? null })),
        comments: comments.map((x) => ({ author_id: x.authorId, body: x.body, at: new Date(x.createdAt).toISOString() })),
      };
    }

    case "create_task": {
      const { userId, workspaces } = await me(c);
      const title = str(a, "title", true)!;
      let parentId = str(a, "parent_id") as Id<"nodes"> | undefined;
      if (!parentId) {
        const space = str(a, "space");
        const ws = space ? findSpace(workspaces, space) : workspaces.length === 1 ? workspaces[0] : null;
        if (!ws) throw new ToolError(`你有好几个空间，请给 space 或 parent_id。可用的空间：${workspaces.map((w) => w.name).join("、")}`);
        if (!ws.rootNodeId) throw new ToolError("这个空间还没有根节点");
        parentId = ws.rootNodeId;
      }
      const people = (await ctx.runQuery(api.tasks.people, { apiToken })) as Person[];
      const f = taskFields(a);
      const assigneeId = resolveAssignee(clearableStr(a, "assignee"), people, userId);
      const st = f.status ? statusFields(f.status, await statusesOfNode(c, parentId)) : {};
      const id = await ctx.runMutation(api.nodes.create, {
        apiToken,
        parentId,
        title,
        type: "task",
        ...defined({ status: st.status ?? undefined, statusOption: st.statusOption, priority: f.priority ?? undefined, assigneeId: assigneeId ?? undefined, today: f.today }),
      });
      const rest = defined({ startDate: f.startDate, dueDate: f.dueDate, estimatedHours: f.estimatedHours, actualHours: f.actualHours, notes: f.notes });
      if (Object.keys(rest).length) await ctx.runMutation(api.nodes.update, { apiToken, nodeId: id, ...rest });
      return { id };
    }

    case "update_node": {
      const nodeId = str(a, "id", true) as Id<"nodes">;
      const { userId } = await me(c);
      const people = (await ctx.runQuery(api.tasks.people, { apiToken })) as Person[];
      if (a.logged !== undefined && typeof a.logged !== "boolean") throw new ToolError("参数 logged 应该是 true 或 false");
      const logged = a.logged as boolean | undefined;
      const { status, ...fields } = taskFields(a);
      const st = status === undefined ? {} : statusFields(status, status === null ? [] : await statusesOfNode(c, nodeId));
      const patch = defined({ ...fields, ...st, type: str(a, "type"), logged, assigneeId: resolveAssignee(clearableStr(a, "assignee"), people, userId) });
      if (Object.keys(patch).length === 0) throw new ToolError("没有要改的字段");
      await ctx.runMutation(api.nodes.update, { apiToken, nodeId, ...patch });
      return { ok: true };
    }

    case "move_node":
      await ctx.runMutation(api.nodes.move, { apiToken, nodeId: str(a, "id", true) as Id<"nodes">, parentId: str(a, "parent_id", true) as Id<"nodes"> });
      return { ok: true };

    case "add_comment": {
      const id = await ctx.runMutation(api.comments.add, { apiToken, nodeId: str(a, "id", true) as Id<"nodes">, body: str(a, "body", true)! });
      return { id };
    }

    case "link": {
      const fromId = str(a, "from_id", true) as Id<"nodes">;
      const toId = str(a, "to_id", true) as Id<"nodes">;
      const kind = str(a, "kind", true);
      if (kind !== "depends_on" && kind !== "serves") throw new ToolError("kind 只能是 depends_on / serves");
      const fn = kind === "depends_on" ? api.links.addDependency : api.links.addServes;
      return { link_id: await ctx.runMutation(fn, { apiToken, fromId, toId }) };
    }

    case "unlink":
      await ctx.runMutation(api.links.remove, { apiToken, linkId: str(a, "link_id", true) as Id<"nodeLinks"> });
      return { ok: true };

    default:
      throw new ToolError(`没有这个工具：${name}`);
  }
}

/** 错误码 → 给 AI 看的一句话（后端只返回错误码，规则见 CLAUDE.md「中英双语」） */
function errorText(e: unknown): string {
  if (e instanceof ToolError) return e.message;
  const code = e instanceof ConvexError ? (e.data as { code?: string })?.code : undefined;
  const msg = code ?? (e instanceof Error ? e.message : String(e));
  if (/NOT_FOUND|Validator error|Unable to decode|Invalid ID/i.test(msg)) return "NOT_FOUND：找不到这个 id，或者你没有权限";
  return msg.split("\n")[0].slice(0, 300);
}

async function handle(c: Ctx, req: RpcRequest): Promise<Json | undefined> {
  const id = req.id ?? null;
  const reply = (result: Json) => ({ jsonrpc: "2.0", id, result });
  const fail = (code: number, message: string) => ({ jsonrpc: "2.0", id, error: { code, message } });
  // 通知（没有 id）不用回
  if (req.id === undefined) return undefined;
  switch (req.method) {
    case "initialize": {
      const asked = typeof req.params?.protocolVersion === "string" ? req.params.protocolVersion : "";
      return reply({
        protocolVersion: PROTOCOL_VERSIONS.includes(asked) ? asked : PROTOCOL_VERSIONS[0],
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: "tasktree", version: "1.0.0" },
        instructions:
          "TaskTree：LYC 的任务系统。一切都是节点（愿景 → 领域 → 项目 → 任务 → 要点），每个节点属于一个空间。先用 list_spaces / list_tasks / today 了解情况，再改。不要替用户编造状态、日期或优先级；不确定时先问用户。",
      });
    }
    case "ping":
      return reply({});
    case "tools/list":
      return reply({ tools: TOOLS as unknown as Json });
    case "tools/call": {
      const name = typeof req.params?.name === "string" ? req.params.name : "";
      const args = (req.params?.arguments && typeof req.params.arguments === "object" ? req.params.arguments : {}) as Args;
      try {
        const result = await callTool(c, name, args);
        return reply({ content: [{ type: "text", text: JSON.stringify(result, null, 1) }], structuredContent: Array.isArray(result) ? { items: result } : (result as Json) });
      } catch (e) {
        // token 无效 / 已吊销：整个请求按协议错误回（客户端会提示重新配置）
        if (e instanceof ConvexError && (e.data as { code?: string })?.code === "UNAUTHENTICATED") throw e;
        return reply({ content: [{ type: "text", text: errorText(e) }], isError: true });
      }
    }
    default:
      return fail(-32601, `Method not found: ${req.method}`);
  }
}

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

export const mcp = tokenHttpAction(async (ctx, request, apiToken) => {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return json({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error" } }, 400);
  }
  const c = { ctx, apiToken };
  try {
    // 先确认 token 有效（无效直接 401，不进具体工具）
    await me(c);
    if (Array.isArray(body)) {
      const out = (await Promise.all(body.map((r) => handle(c, r as RpcRequest)))).filter((x) => x !== undefined);
      return out.length ? json(out) : new Response(null, { status: 202 });
    }
    const out = await handle(c, body as RpcRequest);
    return out === undefined ? new Response(null, { status: 202 }) : json(out);
  } catch (e) {
    if (e instanceof ConvexError && (e.data as { code?: string })?.code === "UNAUTHENTICATED") {
      return json({ error: "UNAUTHENTICATED" }, 401);
    }
    return json({ jsonrpc: "2.0", id: null, error: { code: -32603, message: "Internal error" } }, 500);
  }
});

/** 只支持 POST（不开 SSE 流，也没有会话可删） */
export const mcpOther = tokenHttpAction(async () => new Response(null, { status: 405, headers: { Allow: "POST" } }));
