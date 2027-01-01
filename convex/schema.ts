import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";

/**
 * 数据模型：一切都是节点（nodes），层级不设上限。
 * 权限按工作区（workspaces）+ 成员（memberships）沿树继承，见 convex/lib/access.ts。
 * Better Auth 的 user / session / account 表由其 Convex 组件管理，不在这里。
 */

export const nodeStatus = v.union(
  v.literal("backlog"),
  v.literal("pending"),
  v.literal("in_progress"),
  v.literal("blocked"),
  v.literal("done"),
  v.literal("cancelled"),
);

export const nodePriority = v.union(v.literal("p0"), v.literal("p1"), v.literal("p2"));

/** 自定义属性的类型（像 Notion 的属性类型），见 convex/properties.ts */
export const propertyType = v.union(
  v.literal("text"),
  v.literal("number"),
  v.literal("select"),
  v.literal("multi_select"),
  v.literal("status"),
  v.literal("person"),
  v.literal("date"),
  v.literal("checkbox"),
  v.literal("url"),
);

/** 选项（单选 / 多选 / 状态）。状态的选项分三组：todo 未开始 / doing 进行中 / done 完成 */
export const propertyOption = v.object({
  id: v.string(),
  name: v.string(),
  group: v.optional(v.union(v.literal("todo"), v.literal("doing"), v.literal("done"))),
});

/** 数字属性怎么显示（只改显示，值不动；前端 src/features/tasks/numberFormat.ts） */
export const numberFormat = v.object({
  format: v.optional(
    v.union(v.literal("number"), v.literal("comma"), v.literal("percent"), v.literal("usd"), v.literal("cad"), v.literal("cny"), v.literal("eur")),
  ),
  decimals: v.optional(v.number()),
  display: v.optional(v.union(v.literal("number"), v.literal("bar"), v.literal("ring"))),
  divideBy: v.optional(v.number()),
  showNumber: v.optional(v.boolean()),
});

export const linkKind = v.union(v.literal("depends_on"), v.literal("serves"));

export const graphView = v.union(
  v.literal("mindmap"),
  v.literal("tree"),
  v.literal("deps"),
);

export default defineSchema({
  workspaces: defineTable({
    name: v.string(),
    // 该空间子树的根节点；空间刚建好、还没有根节点时为空
    rootNodeId: v.optional(v.id("nodes")),
    createdBy: v.string(),
    createdAt: v.number(),
    // 删除空间（软删除，workspaces.remove）：空间里的节点打上同一个 deletedAt；所有人的 Viewer 里都不再有它
    deletedAt: v.optional(v.number()),
    // 领域选项的顺序（像 Notion 拖动选项排序，convex/areas.ts 的 reorder）：这个空间里 area 节点的 id；没列到的排在后面
    areaOrder: v.optional(v.array(v.id("nodes"))),
    // 空间的标记（LYC 2026-12-10）：几个空间的任务混在一张表里时，标题前面的小图标。icon = 一个 emoji 或 1–2 个字（没设 = 名字的第一个字），
    // color = 和领域选项同一套颜色名（没设 = 按 id 算）。workspaces.setMark
    icon: v.optional(v.string()),
    color: v.optional(v.string()),
    // 这个空间的状态列表（可编辑的状态，convex/statuses.ts）：内置六个（可改名、颜色、隐藏）+ 新加的（挂在一个内置状态上）。没设 = 默认
    statusOptions: v.optional(
      v.array(
        v.object({
          id: v.string(),
          base: nodeStatus,
          name: v.optional(v.string()),
          color: v.optional(v.string()),
          hidden: v.optional(v.boolean()),
        }),
      ),
    ),
  }),

  /**
   * 成员资格。userId 为 Better Auth 的用户 id（即 JWT subject）。
   * 邀请时只知道 email，userId 为空；对方首次登录后由 memberships.claimInvites 绑定。
   */
  memberships: defineTable({
    workspaceId: v.id("workspaces"),
    email: v.string(),
    userId: v.optional(v.string()),
    role: v.union(v.literal("owner"), v.literal("member")),
    // 在任务表等处显示的名字（如 LYC、cxuq），由所有者设定；没有时显示邮箱 @ 前面的部分
    displayName: v.optional(v.string()),
    createdAt: v.number(),
  })
    .index("by_user", ["userId"])
    .index("by_email", ["email"])
    .index("by_workspace_user", ["workspaceId", "userId"])
    .index("by_workspace_email", ["workspaceId", "email"]),

  /**
   * API token（为阶段 4 的 MCP 服务器预留）。只存 SHA-256 哈希，明文只在签发时返回一次。
   * 用 token 调用时解析成与网页登录完全相同的 Viewer，权限仍只看 memberships（见 lib/access.ts）。
   */
  // 自定义属性（任务表的列，像 Notion 的属性）。每个属性属于一个空间：只有这个空间的成员看得到，只能填在这个空间的任务上
  properties: defineTable({
    workspaceId: v.id("workspaces"),
    name: v.string(),
    type: propertyType,
    options: v.optional(v.array(propertyOption)),
    /** 数字属性的显示格式（像 Notion 的「编辑属性」） */
    numberFormat: v.optional(numberFormat),
    sortKey: v.string(),
    createdAt: v.number(),
    updatedAt: v.number(),
    deletedAt: v.optional(v.number()),
  }).index("by_workspace", ["workspaceId", "sortKey"]),

  apiTokens: defineTable({
    userId: v.string(),
    name: v.string(),
    tokenHash: v.string(),
    /** 明文前几位，方便在列表里认出是哪一个 */
    prefix: v.string(),
    createdAt: v.number(),
    lastUsedAt: v.optional(v.number()),
    revokedAt: v.optional(v.number()),
  })
    .index("by_hash", ["tokenHash"])
    .index("by_user", ["userId"]),

  nodes: defineTable({
    title: v.string(),
    // vision / area / project / task / bullet / note …… 只是可随时修改的标签
    type: v.string(),
    parentId: v.optional(v.id("nodes")),
    // 从根到父的祖先链
    ancestorIds: v.array(v.id("nodes")),
    // 祖先路径字符串 "根id/…/自己id/"，用于子树前缀范围查询（Convex 索引不支持数组包含查询）
    path: v.string(),
    depth: v.number(),
    // 分数索引排序键
    sortKey: v.string(),
    workspaceId: v.id("workspaces"),
    status: v.optional(nodeStatus),
    // 新加的状态（如「待验证」，convex/statuses.ts）：status 是它挂的内置状态，这里是它的 id；没有 = 就是 status 本身
    statusOption: v.optional(v.string()),
    // 负责人：成员的用户 id，或 "ai"（交给 AI 做，对应 Notion 的 Assignee = AI）
    assigneeId: v.optional(v.string()),
    startDate: v.optional(v.string()), // "YYYY-MM-DD"
    dueDate: v.optional(v.string()), // "YYYY-MM-DD"
    priority: v.optional(nodePriority),
    estimatedHours: v.optional(v.number()),
    actualHours: v.optional(v.number()),
    // 已写入日历（对应 Notion 的 Logged：做完的事记进 Google Calendar 了没有；阶段 6）
    logged: v.optional(v.boolean()),
    // 以下两个时间戳只由服务端写，见 convex/lib/status.ts
    startedAt: v.optional(v.number()),
    completedAt: v.optional(v.number()),
    // 收起的时间（LYC 2026-12-11）：完成超过 7 天的任务每天由 convex/archive.ts 收起，「全部任务」等视图不再列出，
    // 「已完成」里照常有。离开 done 时由 lib/status.ts 清掉
    archivedAt: v.optional(v.number()),
    // 重复任务（LYC 2026-12-11）：一周里哪几天重置成「待开始」，"1,3,5"（0 = 周日），见 convex/lib/repeat.ts。
    // repeatTz = 按哪个时区算「那天」（设的人浏览器的时区），repeatNextAt = 下一次重置的时刻（convex/repeat.ts 的 cron 用），
    // repeatBy = 谁设的（重置记进变更记录时记成替他做的 AI）
    repeat: v.optional(v.string()),
    repeatTz: v.optional(v.string()),
    repeatNextAt: v.optional(v.number()),
    repeatBy: v.optional(v.string()),
    // 进度汇总缓存（子孙中有 status 的节点计数，不含 cancelled）
    rollup: v.optional(v.object({ done: v.number(), total: v.number() })),
    collapsed: v.optional(v.boolean()),
    // 简短备注（表格里的「备注」列，对应 Notion 的 Notes）；长笔记另用 BlockNote
    notes: v.optional(v.string()),
    // 长笔记的纯文本快照，供全文搜索
    noteText: v.optional(v.string()),
    // 软删除：进回收站的时间
    deletedAt: v.optional(v.number()),
    // 阶段 5：Notion 重复导入去重
    notionPageId: v.optional(v.string()),
    // 领域（多选，对应 Notion 的 Area）：type = area 的节点 id。没设过时按树推算（最近的 area 祖先），见 convex/areas.ts
    areaIds: v.optional(v.array(v.id("nodes"))),
    // 自定义属性的值：{ 属性 id: 值 }。只能是本空间的属性（convex/properties.ts）
    props: v.optional(v.record(v.string(), v.any())),
    // 标签颜色（领域选项的颜色，像 Notion：default / gray / brown / orange / yellow / green / blue / purple / pink / red）；没设 = 按 id 算
    color: v.optional(v.string()),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_parent_sort", ["parentId", "sortKey"])
    .index("by_workspace_path", ["workspaceId", "path"])
    .index("by_workspace_assignee_due", ["workspaceId", "assigneeId", "dueDate"])
    .index("by_workspace_status", ["workspaceId", "status"])
    .index("by_workspace_completedAt", ["workspaceId", "completedAt"])
    .index("by_workspace_type", ["workspaceId", "type"])
    .index("by_repeatNextAt", ["repeatNextAt"])
    .index("by_notionPageId", ["notionPageId"])
    .searchIndex("search_title", {
      searchField: "title",
      filterFields: ["workspaceId"],
    })
    .searchIndex("search_note", {
      searchField: "noteText",
      filterFields: ["workspaceId"],
    }),

  nodeLinks: defineTable({
    fromId: v.id("nodes"),
    toId: v.id("nodes"),
    kind: linkKind,
    createdAt: v.number(),
  })
    .index("by_from", ["fromId", "kind"])
    .index("by_to", ["toId", "kind"]),

  // 节点在各张图上的坐标（三张图各自一份）
  nodeLayouts: defineTable({
    nodeId: v.id("nodes"),
    // 节点所在空间（权限规则 7：按空间 + 图取一张图的全部坐标；随节点，节点只能在空间内移动）
    workspaceId: v.optional(v.id("workspaces")),
    view: graphView,
    x: v.number(),
    y: v.number(),
  })
    .index("by_node_view", ["nodeId", "view"])
    .index("by_workspace_view", ["workspaceId", "view"]),

  comments: defineTable({
    nodeId: v.id("nodes"),
    workspaceId: v.id("workspaces"),
    authorId: v.string(),
    body: v.string(),
    createdAt: v.number(),
  }).index("by_node", ["nodeId"]),

  activityLog: defineTable({
    workspaceId: v.id("workspaces"),
    nodeId: v.id("nodes"),
    actorId: v.string(),
    actorKind: v.union(v.literal("user"), v.literal("ai")),
    action: v.string(),
    // 节点当时的标题快照（节点进回收站后还能显示「删除了 X」）
    title: v.optional(v.string()),
    changes: v.optional(v.any()),
    at: v.number(),
  })
    .index("by_workspace_at", ["workspaceId", "at"])
    .index("by_node_at", ["nodeId", "at"]),

  /**
   * 自动任务（LYC 2026-12-10，设置页「自动任务」）：每个人自己的定时任务，种类由代码定义（现在只有 dailySummary），
   * 参数在页面上改。到点由 crons.ts 每分钟跑一次的调度员（automationRuns.tick）执行，用主人的身份按空间取数。
   */
  automations: defineTable({
    ownerId: v.string(),
    kind: v.literal("dailySummary"),
    name: v.string(),
    enabled: v.boolean(),
    hour: v.number(),
    minute: v.number(),
    timeZone: v.string(),
    config: v.object({
      // 总结哪一天：前一天（半夜跑）/ 当天（晚上跑）
      day: v.union(v.literal("yesterday"), v.literal("today")),
      // 包括哪些空间；空 = 主人能看到的全部
      workspaceIds: v.array(v.id("workspaces")),
      // 写进哪个 Google 日历（通常是自己的 Gmail 地址）；没填只生成不写
      calendarId: v.optional(v.string()),
      titlePrefix: v.string(),
    }),
    nextRunAt: v.optional(v.number()),
    lastRun: v.optional(v.object({ at: v.number(), code: v.string() })),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_owner", ["ownerId"])
    .index("by_due", ["enabled", "nextRunAt"]),

  // 自动任务每跑一次一条（运行历史）
  automationRuns: defineTable({
    automationId: v.id("automations"),
    ownerId: v.string(),
    trigger: v.union(v.literal("schedule"), v.literal("manual")),
    // 总结的是哪一天（YYYY-MM-DD，按自动任务的时区）
    date: v.string(),
    startedAt: v.number(),
    finishedAt: v.optional(v.number()),
    // RUNNING / OK / NO_TASKS / NO_CALENDAR / CALENDAR_ERROR / ERROR，前端按语言显示
    code: v.string(),
    detail: v.optional(v.string()),
    taskCount: v.optional(v.number()),
    // 写进日历的事件 id：同一天再跑就更新这条，不重复建
    eventId: v.optional(v.string()),
    title: v.optional(v.string()),
  })
    .index("by_automation_started", ["automationId", "startedAt"])
    .index("by_automation_date", ["automationId", "date"]),

  viewPrefs: defineTable({
    userId: v.string(),
    view: v.string(),
    settings: v.any(),
  }).index("by_user_view", ["userId", "view"]),
});
