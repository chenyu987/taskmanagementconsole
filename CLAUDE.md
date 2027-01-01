# CLAUDE.md

[English](./CLAUDE.en.md) · **中文**

本文件记录这个项目的理念、架构、权限规则和关键决定。**每次重大改动都要同步更新本文件。**

> **English summary.** This is TaskTree (formerly LifeOS), LYC's long-term task system for the EverHarvest team and for LYC's private life, where everything is a node in one unlimited tree. Stack: Convex backend, Better Auth (email + password, invite-only), React + Vite + Tailwind, Lingui for Chinese/English UI, Cloudflare Workers for the static frontend. The hard rule is permissions: a node is readable/writable only by members of its workspace; team members must never see LYC's private space (enforced by `tests/personalIsolation.test.ts`). A full English version is in [CLAUDE.en.md](./CLAUDE.en.md), kept in sync in the same PR; if they disagree, this Chinese file wins. See also [README.md](./README.md), [DESIGN.en.md](./DESIGN.en.md) and `docs/decisions/*.en.md` for English docs.

## 理念

这是 **TaskTree**（原名 LifeOS，LYC 2026-12-04 改名），LYC 长期自用和维护的「人生操作系统」：既是 EverHarvest（北美雪票业务）的团队任务系统，也承载 LYC 的人生哲学和私人事务。

- **一切都是节点**，层级不设上限：人生状态 / 愿景 → 领域 → 项目 → 任务 → 子任务 → 要点 → 子要点……
- **类型只是标签**：vision / area / project / task / bullet / note 等可以随时修改，要点可以直接升级成任务。
- 随时可以在任何节点上方插入新的父节点。
- 每个节点有一个主父节点，另外可以用「同时服务于」（serves）连线关联到别的节点；依赖用 depends_on 连线。
- 进度自动向上汇总。首页是任务表（像 LYC 的 Notion Tasks，几个空间的任务放在一张表里；LYC 2026-12-03），「今天要做」是表里的一个视图，另有今日页 `#/today`；整棵树是地图视图。最上面的导航（LYC 2026-12-04 精简，`src/features/home/AppNav.tsx`）左边只放任务、今天、大纲、图（思维导图 / 树状图 / 依赖图收进一个下拉），当前页加粗；右边是搜索（⌘K）和「⋯」菜单（变更记录、空间与成员、导出 JSON、设置、检查更新、退出）。手机上导航钉在屏幕最上面（实底，往下滚了才有底线），内容不会从下面透出来。
- **设置页（LYC 2026-12-07，参考 Notion 的设置）**：`#/settings/<分区>`（`src/features/settings/SettingsPage.tsx`），「⋯」里的「设置」进来。左边一列分区（手机上变成上面横着滑的一排），右边一行一项（名字 + 说明，右边控件）。分区：**我的账号**（显示名：存在自己每条 `memberships.displayName` 上，所有空间一起改，`convex/profile.ts`；修改邮箱（见下面「成员与登录」）；修改密码；退出别的设备 = Better Auth `revokeOtherSessions`；退出登录）、**偏好**（外观：跟随系统 / 浅色 / 深色，存在这台设备上；语言：记在账号上）、**空间与成员**（原来的 `#/members`，旧链接也到这里）、**数据与更新**（导出 JSON、这一版的发布时间、检查更新）。**深色模式**改成 `<html data-theme>`：`index.css` 的深色 token 挂在 `:root[data-theme="dark"]` 上，`src/lib/theme.ts` 决定是哪种（跟随系统时监听系统切换，顺带改 `theme-color`），`index.html` 里有同样逻辑的小脚本在第一次绘制前设好，不闪。
- **LYC 看全部、cxuq 只看公司**（LYC 的硬性需求）：LYC 打开今日视图、任务列表、看板时，私人和 EverHarvest 的任务**合在一个视图里**，和他现在 Notion 里 Tasks 数据库的样子一样（一张表，每行标出属于哪个空间，可按空间筛选），不需要来回切换空间。cxuq 登录时只看到 LYC 允许他看的公司（EverHarvest）任务。由 LYC 决定每个人能看哪些空间（实现方式就是工作区成员资格，见「权限规则」；在「空间与成员」页面（设置页的 `#/settings/spaces`，`#/members` 也到这里）里新建空间、改名、邀请、移除、改角色；任务表右上角的空间筛选里也能直接「+ 新建空间」，建好后自动筛到这个空间）。**当前空间（LYC 2026-12-03）**：今日、任务表、思维导图、树状图、大纲、依赖图、变更记录右上角是同一个空间筛选（`SpacePicker`），是一个下拉、可以勾选多个空间（空间多了也只占一个按钮），一个都不勾 = 全部空间；勾一次各页都跟着变（存在这台设备上，`src/lib/currentSpace.ts`）。只勾一个空间时，图和大纲从这个空间的根开始画；勾了几个就把这几棵并排画（挂在另一个勾选空间下面的不重复画）。
- **空间 ≠ 领域**（LYC 2026-12-02 确认）：空间决定谁能看到（权限边界，一个任务只属于一个空间）；领域只是自己的分类标签（可多选，不影响谁能看到）。需要让另一组人看到时才建新空间，自己的分类用领域。删除空间见下面「删除空间」（2026-12-03，所有者软删除整个空间，可以恢复）。
- 做这个项目的核心原因是图（diagram）要能好好定制。
- 技术选择以长期最优为准，有更好的方案主动提出来。

## 架构

| 层 | 选型 |
| --- | --- |
| 后端 | Convex（数据库、函数、实时同步、全文搜索、向量搜索） |
| 登录 | Better Auth，经 `@convex-dev/better-auth` 组件；邮箱 + 密码，不公开注册（仅限邀请），会话 90 天滚动续期；Google / GitHub 以后再加 |
| 前端 | React + TypeScript + Vite，Tailwind v4，shadcn/ui 只当底层组件（按 DESIGN.md 重做主题） |
| 编辑器 | 大纲是自研组件（每行一个节点）；长笔记用 BlockNote + `@convex-dev/prosemirror-sync`（阶段 1） |
| 图 | React Flow + elkjs（阶段 2）；甘特图 / 时间线是任务表的一种布局，用 div + SVG 自绘（2026-12-03） |
| AI | Convex HTTP action 实现的 MCP 服务器（阶段 4，`/mcp`，见「MCP 服务器」），用 API token 认证（`apiTokens` 表） |
| 部署 | 前端静态站点放 Cloudflare Workers（`wrangler.jsonc`），后端 Convex 云 |
| 多语言 | Lingui（中文为源语言，英文翻译在 `src/locales/en/messages.po`），见「中英双语」 |

目录：

```text
convex/
  schema.ts            数据模型（nodes / nodeLinks / workspaces / memberships / …）
  auth.ts, auth.config.ts, http.ts   Better Auth 接入（邮箱 + 密码、注册门禁、会话时长）
  invites.ts           注册门禁：邮箱有没有未认领的邀请
  apiTokens.ts         internal：签发 / 吊销 API token（MCP 用）
  mcp.ts               MCP 服务器（HTTP action，`/mcp`）：工具带 token 调同一批公开函数
  search.ts            全文搜索（⌘K）：标题和长笔记，按读者每个空间分别搜
  lib/apiTokens.ts     token 生成与 SHA-256 哈希
  lib/email.ts         邮箱规范化
  lib/access.ts        公共权限检查（唯一入口）
  lib/functions.ts     authedQuery / authedMutation（唯一可以导入裸 query/mutation 的文件）
  lib/status.ts        startedAt / completedAt 规则
  lib/tree.ts          树位置、子树范围、挂载规则
  lib/order.ts         同级排序键（fractional-indexing 分数索引）
  lib/rollup.ts        进度汇总：沿祖先链重算，某层不变就停
  lib/activity.ts      写变更记录（所有改节点的入口都调用；同人同节点 10 分钟内的修改合并成一条）
  admin.ts             internal：初始化工作区（命令行运行）
  notionImport.ts      internal：从 Notion Tasks / Projects 导入（按 notionPageId 去重，可重复运行）
  spaceImport.ts       internal：把一棵树导入成一个新的独立空间（数据从命令行传入，不写在代码里；同名空间不重复导入）
  memberships.ts       认领邀请
  prefs.ts             每个用户自己的界面偏好（语言）
  profile.ts           设置页「我的账号」：自己的邮箱、显示名（改自己全部成员资格的 displayName）
  workspaces.ts        空间本身：create（建的人是唯一所有者，根节点挂在「只有你一个人的顶层空间」最后面）/ rename（只有所有者；根节点标题和旧空间名一样时一起改）/ remove、restore、deleted（删除空间：所有者软删除整个空间，可以恢复）/ setMark（空间标记的图标和颜色，只有所有者）
  members.ts           成员管理：列表 / 邀请 / 移除 / 改角色（owner 才能改；守挂载规则和「至少一个所有者」）
  nodes.ts             节点读写：get / listChildren / outline（大纲整棵树）/ create / update / move / remove / restore
  areas.ts             领域多选：options（读者各空间的 area 节点，按空间排好的顺序）/ set（读者看不到的已有领域保留）/ update（改名、颜色）/ reorder（拖动排序）
  statuses.ts          可以编辑的状态：list（读者各空间的状态列表）/ save（整份保存；内置的不能删，每组至少一个）
  properties.ts        自定义属性（任务表的列）：list / create / update / duplicate / remove / restore / setValue（属性属于一个空间，值存在 nodes.props）
  tasks.ts             多维表格：list（跨空间合并的任务行，含所属项目 / 上一层 / 下一层 / 层级 / 依赖 / 未完成依赖数）/ people（可指派的人）/ projects / parentOptions（改上一层的候选）
  today.ts             今日视图（首页）：逾期 / 今天要做 / 今天完成 / 进行中的项目 / 愿景，跨空间合并
  links.ts             连线：addDependency / addServes / remove（两端都要有权限；拒绝自连；依赖拒绝任何长度的环 CYCLE）
  viewer.ts            当前用户和所在空间
  exportData.ts        导出 JSON：当前用户能看到的全部数据（格式见 docs/export-format.md）
  automations.ts       自动任务（设置页「自动任务」）：list / calendarStatus / runs / preview / create / update / remove / runNow，只有主人看得到
  automationRuns.ts    internal：调度员 tick（crons.ts 每分钟）、collect、execute（写 Google 日历）、finish
  crons.ts             定时：每分钟跑一次自动任务的调度员；每天收起完成超过 7 天的任务；每 15 分钟重置到点的重复任务
  archive.ts           internal：收起完成超过 7 天的任务（打上 archivedAt）
  repeat.ts            internal：重复任务到了重复日把做完的改回待开始（crons.ts 每 15 分钟）
  activity.ts          读变更记录：recent（昨天到今天 / 最近 7 天，#/activity）/ forNode（任务详情里的历史）
  comments.ts          评论：list / add / remove（跟随节点权限；只有作者能删）
  notes.ts             长笔记（prosemirror-sync 协同编辑，文档 id = 节点 id）：checkRead / checkWrite 走 lib/access，快照写 noteText + 变更记录
  graph.ts             图的坐标（nodeLayouts）：layouts（按读者每个空间 + 图取）/ saveLayouts / clearLayouts（每个节点 assertNode）/ links（读者看得到两端的依赖和「同时服务于」连线）/ style、saveStyle（自己的图样式，存在 viewPrefs 的 view = "graphStyle"）
  savedViews.ts        任务表的个人设置：命名视图 get / save，列宽 widths / saveWidths，每个视图的列设置 layouts / saveLayouts，内置列改的名字 names / saveNames，层级的名字 levelNames / saveLevelNames（按空间分开）（存在 viewPrefs 里 view = "tasks"，每人只读写自己的）
tests/                 Vitest + convex-test；fixtures.ts 造 lyc / cxuq 两个身份
src/                   前端（features/ 按功能分目录；lib/useHashRoute.ts 是极简 hash 路由，如 #/members、#/tasks；lib/i18n.ts 语言切换；features/tasks/ 是表格和看板，model.ts 放筛选 / 排序 / 分组纯函数；features/graph/ 是图，mindmap.ts 放展开 / 分边 / 拖放规则和 ELK 自动布局，style.ts 放图的样式设置）
  locales/{zh-CN,en}/messages.po   界面翻译文件（`npm run i18n:extract` 生成）
docs/decisions/        ADR
```

数据模型要点：

- `nodes.ancestorIds` 是从根到父的祖先链；`nodes.path` 是 `"根id/…/自己id/"` 字符串，用 `by_workspace_path` 索引做子树前缀范围查询（Convex 索引不支持数组包含查询）。
- 图上坐标存在 `nodeLayouts`（每张图一份），不在 nodes 上。
- 删除是软删除（`deletedAt`），回收站里的节点对所有读接口视为不存在。
- `rollup` 是进度汇总缓存，由服务端在状态变化时沿祖先链更新。
- 大纲编辑规则（`convex/nodes.ts`）：
  - 移动整棵子树时一起改写 `ancestorIds` / `path` / `depth`（含回收站里的子孙）。
  - **只能在同一个工作区里移动**（`CROSS_WORKSPACE`）：私人节点不能挂进 EverHarvest，否则 cxuq 会看到。以后要做「把私人内容转给团队」时，另做一个明确的操作，不放宽 move。
  - 工作区根节点不能移动或删除（`ROOT_LOCKED`），挂载关系以后单独做；下面挂着别的工作区的子树不能删（`CONTAINS_WORKSPACE`）。
  - 删除 = 整棵子树打上同一个 `deletedAt`；恢复按这个时间戳恢复同一批（前端删除后有「撤销」）。
  - 删除有子节点的节点时（大纲「…」菜单里的删除），先问子节点怎么处理：「下面的内容上移一层」= `nodes.remove({ children: "lift" })`，直接子节点连同各自的子树按原顺序挪到被删节点的位置，只删这一个节点；「连同下面一起删除」= 默认的整棵子树。撤销 lift 时恢复节点再把子节点挪回去。快捷键 ⇧⌘⌫ 仍然是整棵一起删，不问。
- 状态有 backlog / pending / in_progress / blocked / done / cancelled；节点有 `priority`（p0–p2）、`estimatedHours`、`actualHours`。
- **变更记录**：新建、改字段、换父节点、删除、恢复、加 / 删依赖、评论，都由 `lib/activity.ts` 写进 `activityLog`；以后新增改节点的入口也必须调用它。记录里只存别的节点的 id，读的时候按读者权限解析标题；依赖的另一端读者看不到时整条不显示（cxuq 看不到「EverHarvest 任务依赖某个私人任务」）。界面：首页「变更记录」（`#/activity`），任务表格每行悬停出现「打开详情」，详情里有评论和这个任务的历史。
- `startedAt` / `completedAt` 只能由 `lib/status.ts` 的 `applyStatusChange` 写：变成 in_progress 写 startedAt（保留首次值），变成 done 写 completedAt，离开 done 清空 completedAt。
- **标成进行中时自动填「开始」（LYC 2026-12-10）**：状态变成 in_progress、`startDate` 还空着（这次也没同时改开始日期）时，`startDate` 填成今天；已经填了的不覆盖。「今天」按用户本地日期：前端发 `nodes.update` / `nodes.create` 时用 `src/lib/statusDates.ts` 的 `withToday` 带上 `today`，MCP 的 `update_node` / `create_task` 也可以传 `today`，没传按 UTC。规则在 `lib/status.ts` 的 `autoStartDate`，任务表的乐观更新（`statusDateEffects`）同一套规则，开始日期和完成日期都立刻显示（`tests/statusDates.test.ts`）。完成日期本来就是标成完成那天（`completedAt`）。
- **收起完成超过 7 天的任务（LYC 2026-12-11）**：`convex/crons.ts` 每天 UTC 10:00 跑 `archive.sweep`，按空间用 `by_workspace_completedAt` 取完成超过 7 天的 done 任务，打上 `nodes.archivedAt`（任务本身不动、不进变更记录；一次最多 1000 个）。离开 done 时 `lib/status.ts` 的 `applyStatusChange` 清掉它（乐观更新 `statusDateEffects` 同样）。`tasks.list` 返回 `archived`。前端：预设视图默认不列收起的，只有「已完成」「待写日历」「日历」（`model.ts` 的 `keepArchived`）列出；命名视图筛选里有「状态是完成」或完成日期条件时列出（`views.ts` 的 `showsArchived`），否则不列。「全部任务」表格下面提示「已收起 N 个…」，点了到「已完成」。测试 `tests/archive.test.ts`。
- **重复任务（LYC 2026-12-11）**：任务表的「重复」列（默认显示，在状态后面）点开选星期几（一到日，另有「每天」「工作日」「不重复」），标题后面有一个 ↻ 小标记，一看就知道是重复出现的。**同一条任务重复使用**（LYC 选的，不每次复制新任务）：到了重复日（按设的人浏览器的时区，零点起），已经完成或取消的改回「待开始」，开始日期填成那天、已经过了的截止日期清掉；还没做完的不动（不堆好几条）。代价：上一次的完成日期被清掉，变更记录里留着那次「完成」。存在 `nodes.repeat`（"1,3,5"，0 = 周日）/ `repeatTz` / `repeatNextAt`（下一次重置的时刻，`by_repeatNextAt` 索引）/ `repeatBy`（谁设的；重置记进变更记录时记成替他做的 AI）。`nodes.update` 收 `repeat`（null = 不重复）和 `repeatTz`，`convex/repeat.ts` 的 `sweep` 由 `crons.ts` 每 15 分钟跑一次。纯函数 `convex/lib/repeat.ts`、`src/features/tasks/repeat.ts`，界面 `RepeatPicker.tsx`，测试 `tests/repeat.test.ts`。MCP 还不能设重复。

## 多维表格视图（LYC 的需求，2026-11-25）

LYC 现在用 Notion 的 Tasks + Projects 数据库管理项目，这个系统要有同样的「多维表格」。下面是对照他的 Notion（只读看过）定下的范围：

- **一份数据，多种视图**：表格、看板、时间线都是同一批节点（`nodes`）的不同视图，不另建表。视图配置（显示哪些列、列宽、筛选、排序、分组）按用户保存在 `viewPrefs`，可以存多个命名视图。
- **列**（全部对应节点字段）：标题、状态、负责人、领域（对应 Notion 的 Area：同一个空间里最近的 type=area 祖先，空间的根不算；空间改成表格上方的筛选）、优先级 P0/P1/P2、开始、截止、完成日期、预估工时、实际工时、所属项目（最近的 type=project 祖先）、依赖 / 被依赖（`depends_on` 连线）、未完成依赖数（0 = 可以开工）、备注。
- **状态**：Backlog / Pending / In Progress / Blocked / Done（另有 cancelled）。没设状态的任务（type = task）也列在任务表里，状态那格空着（LYC 2026-12-03：状态由自己定，系统不替他填）；新建任务（「+ 新建」「+ 加子任务」）也不带状态，只有视图的条件或按状态分组的那一组要求时才带上；没有状态的项目 / 领域等不进任务表。日期列在前后 5 天内显示「X 天前 / 今天 / X 天后」，否则显示日期。
- **筛选**：AND / OR 组合，可嵌套一层；**排序**：多列，含按状态的自定义顺序（In Progress → Blocked → Pending → Done → Backlog）；**分组**：任一单选列（负责人、状态、空间、优先级、项目），看板支持「分组 + 子分组」（如按人分列、按状态分行）。
- **要复刻的 Notion 视图**：默认表格（按负责人分组）、按人看板、时间线（开始→截止）、AI 待办、已完成、依赖、待写日历。
- **权限不变**：表格只是合并视图的另一种显示，数据仍按「权限规则 7」从 LYC / 成员有权限的空间分别取数；cxuq 打开同一个视图只有 EverHarvest 的行。
- **阶段安排**：表格 + 看板 + 保存视图放进阶段 1（和今日视图一起，是日常管理任务的主界面，阶段 5 从 Notion 导入后也直接落到这里）；时间线视图和甘特图一起放阶段 3。
- **时间线 / 甘特图（LYC 2026-12-03，原计划阶段 3，提前做了第一版）**：任务表的第三种布局（表格 / 看板 / 时间线），和表格同一批行、同一套筛选、排序、分组、空间筛选、详情抽屉；预设视图「时间线」= 没完成的任务按开始日排，命名视图的「布局」里也能选时间线。每个任务一条：开始 → 截止（只填一个就是一天，都没填 = 没排期）。拖动整条改日期，拖两头改开始 / 截止，点一下条打开详情；没排期的任务点那一行的时间线就排在那天。依赖画成箭头（先做的 → 后做的），前置任务还没结束后续就开始了画成红色。缩放：天 / 周 / 月（存在这台设备上），「回到今天」，按天看时周末底色淡一点，今天一条竖线。代码：`src/features/tasks/Timeline.tsx`（画）、`timelineDates.ts`（日期换算、拖动后的新日期、范围，纯函数，`tests/timeline.test.ts`）。**没用 visx**：条和格子是普通 div（拖动、无障碍简单），连线是一层 SVG，颜色都是 design tokens；以后要画更复杂的图表再考虑 visx。
  - **手机上的时间线（LYC 2026-12-07「task 名字挡住大多数」「线贯穿很丑」）**：窄屏（< 640px）换一种排法，宽屏不变。没有左边的标题列，整屏都是时间线；每个任务两层：上面是标题，下面一根细的状态色实色条（进行中蓝、待开始黄、卡住了红、完成绿淡、没状态灰）。标题左右都 sticky：条的开头滚出屏幕时贴屏幕左边，条还在屏幕右边外面时贴右边（标题永远看得到）。**不画会穿过文字的线**：不画依赖箭头（等前置任务的在标题后面写「等 N」，详情里看具体是哪几项），今天不是竖线而是一列很淡的底色、垫在条和字后面；月份名贴在左上角。没排期的任务不进时间线，收在下面的「没排期 N」（点开是列表，点任务打开详情排期）。触摸：点条或标题打开详情，滑动就是滚动；长按条约 0.4 秒（轻震）再拖才改日期（拖动中由非被动的 touchmove 拦住页面滚动）。时间线的滚动区域带 `data-no-tab-swipe`，手机上左右滑切视图标签不会在这里触发。
- **进度（2026-11-25）**：表格 + 看板第一版已做（`#/tasks`）：五个预设视图（全部任务按负责人分组、按人看板、AI 待办、已完成、依赖）、按空间筛选、单元格直接编辑、加 / 删依赖、看板拖动换人和换状态。指派给 AI 用固定值 `assigneeId = "ai"`；任务只能指派给该空间已加入的成员（`INVALID_ASSIGNEE`）。**列宽（2026-12-02）**：拖动表头右边缘调整，双击恢复默认，键盘聚焦后左右方向键每次 16px；松手后按人保存（`savedViews.saveWidths`，40–1200px），所有表格视图共用一套列宽。**表头菜单（LYC 2026-12-02，对照 Notion）**：点列名弹出菜单：筛选（预设视图里会新建一个命名视图并带上预设的条件）、升序 / 降序（放到排序第一位，没填的总在最后）、按这一列分组 / 取消分组、计算（计数、已填写、未填写、已填写百分比；数字列另有求和、平均、最小、最大，显示在每组最下面）、冻结到这一列（横向滚动时固定在左边；冻结部分超过表格宽度的 70% 时先不冻结，任何一列的菜单里都能取消冻结）、隐藏（表头最右边的「⋯」里点眼睛显示回来；LYC 2026-12-04 起工具栏不再放「N 列已隐藏」按钮，和 Notion 一样都在「⋯」里）。这些按视图保存（`savedViews.layouts`，键是预设 id 或 `saved:<id>`，前端 `src/features/tasks/layout.ts` 的 `normalizeLayouts` 校验）；预设视图改过的排序 / 分组也存在这里，工具栏「恢复默认排序和分组」。插入列、改类型、删除属性见下面「自定义属性」。
- **「全部任务」对齐 Notion 的 Default view（LYC 2026-12-01）**：列顺序 = 标题、负责人、状态、领域、预估、实际、依赖、开始、完成、截止、优先级、项目，后面是上一层 / 下一层 / 层级 / 备注；按负责人分组（可折叠；折叠了哪些组按「视图 + 分组方式」记在这台设备上，LYC 2026-12-04），只按状态排（In Progress → Blocked → Pending → Done → Backlog），同一状态内按手动顺序（`sortKey`，导入时按 Notion 视图顺序生成）；负责人 / 状态 / 领域显示成带颜色的标签（LYC 2026-12-07，像 Notion：颜色由 id 算，同一个人、同一个领域在哪儿都同色，`src/features/tasks/tagColor.ts`；状态按含义：进行中蓝、完成绿、卡住了红、待开始黄、以后再说 / 取消灰；分组标题同色），标题加粗（`font-medium`），表头带类型小图标；5 天以外的日期显示「11月21日」。负责人显示成员的显示名（`memberships.displayName`，如 LYC、cxuq）。
- **Notion 导入（LYC 2026-12-01）**：`convex/notionImport.ts` 的 `importTasks`（internal，命令行或 Convex MCP 运行）。已把 Notion Tasks 的 81 条导入正式部署（也导过旧的 dev 部署），顺序和 Notion「Default view」逐行一致。映射：Area = EverHarvest → EverHarvest 空间；个人 / 求职 / Side Project → 私人空间「人生」下的同名领域；Area 为空 → 私人（cxuq 看不到，LYC 以后自己挪）。Projects 库的项目建成 project 节点（Business 的 EverHarvest 项目进 EverHarvest，其余进私人）。Depends On → `depends_on` 连线。
  - **Goals 和页面正文（2026-12-02）**：`importGoals` 把 Goals 库建成 `type = "goal"` 的节点（目标，大纲里用标题字体），放在空间根（或「人生」下的同名领域）的最前面；Planned 不设状态（和项目一样不进任务表），In Progress / Achieved → in_progress / done。`importNotes` 把页面正文写成长笔记：正文由 Notion MCP 读出 Markdown，在本机用 `@blocknote/server-util`（不是项目依赖）转成 BlockNote JSON 再传入；已经有笔记的节点不覆盖，所以可以重复运行。项目的 Description、目标的 Metric 也作为笔记正文导入。Logged 当时没导入（2026-12-03 加了 `logged` 字段，以后需要可以补导）。
  - **增量同步（LYC 2026-12-04）**：以后再从 Notion 同步用 `syncTasks`，不要重跑 `importTasks`（它会按 Notion 重排全部顺序、把挪过的任务挪回去）。做法：用 Notion MCP 读 Tasks，`npx convex data --prod nodes` 读正式库，按 `notionPageId` 逐个字段比较，只把 Notion 里变了的字段（标题、状态、开始、截止、完成日期、已写入日历）和新任务传进去；在 TaskTree 里删掉的不恢复。负责人只能是该空间现在的成员（2026-12-04 时 cxuq 不在 EverHarvest 成员里，新任务先不指派；2026-12-07 起他已是成员）。**读 Notion 要用 `query-data-sources` 的 rows 模式（或逐页 fetch），不要用 SQL 模式**：SQL 模式返回的是几天前的旧缓存（2026-12-07 因此把几条已完成的任务同步成了进行中，后来改回）。TaskTree 里有人改过的字段（看 `activityLog`）以 TaskTree 为准，不覆盖。
- **领域多选（LYC 2026-12-02）**：领域列可以直接编辑，一个任务可以有多个领域，像 Notion 的多选：点开搜索、勾选 / 取消、标签上的 × 去掉，输入没有的名字回车就新建（建在任务所在空间的根下面，type = area）。存在 `nodes.areaIds`（`convex/areas.ts` 的 options / set）；没设过的任务按树推算（最近的 area 祖先，导入的数据都是这样），设过之后以设的为准、和树上的位置无关。读者只看得到自己空间里的领域；cxuq 改 EverHarvest 任务的领域时，LYC 加的私人领域原样保留。加 / 去掉领域记进变更记录（`area_add` / `area_remove`，只存领域 id，读的时候按权限解析）。筛选里领域的「是 / 不是」= 包含 / 不包含。
  - **领域选项的编辑（LYC 2026-12-10，像 Notion 选项）**：领域选择器里每个选项左边有拖动柄（同一个空间里换顺序，存在 `workspaces.areaOrder`，这个空间的人看到同一个顺序，`areas.reorder`），右边「⋯」打开小菜单：改名、删除、颜色（默认 / 灰 / 棕 / 橙 / 黄 / 绿 / 蓝 / 紫 / 粉 / 红，存在 `nodes.color`，没选过按 id 算；`areas.update`，传 `null` 恢复自动颜色）。颜色在任务表、看板、分组标题里都一样（`tagColor.ts` 的 `optionTag`）。**删除领域 = `nodes.remove({ children: "lift" })`**：只删这个领域节点，任务上的这个领域自然去掉，挂在它下面的内容上移一层、不会删掉；删之前确认（写明几个任务会受影响）。**每个空间有自己的领域（LYC 2026-12-10）**：任务只能加自己空间里的领域（`areas.set` 对别的空间的领域报 `CROSS_WORKSPACE`），选择器里只列这个空间的领域（几个空间合在一起时上面写「X 的领域」）；以前留下的别的空间的领域照常显示、可以去掉。状态是另一回事：状态列表大家共用。**空间的根（如 EverHarvest）不算领域**（LYC 2026-12-10「领域里不需要有空间名，标题前已经有空间标记了；没有哪个领域是必须有的」）：选项里没有它，任务不会推算出它（推算也只看同一个空间的祖先），不能加（`INVALID_AREA`）；以前设过的读的时候跳过，下次改领域时去掉。所以列出来的每个领域都能改名、删除。改名记进变更记录，颜色和顺序不记。都能撤销（撤销删除 = 恢复领域，再把上移了的内容按原顺序挪回去）。小菜单用 `Popover` 的 `nested`（点小菜单不会关掉外面的菜单，Esc 先关小菜单）。测试 `tests/areas.test.ts`。
  - **可以编辑的状态（LYC 2026-12-10，「加入待验证」「状态共享」）**：状态选择器像 Notion 的状态属性，分「未开始 / 进行中 / 完成」三组；每组右边「+」加一个新状态（如「待验证」），每项左边拖动柄在组里换顺序，「⋯」改名、改颜色、删除（内置的六个不能删，只能隐藏；每组至少留一个）。列表存在每个空间的 `workspaces.statusOptions`（`convex/statuses.ts` 的 list / save，空间里任何成员都能改），但**大家共用一份**：在任何一个任务上改，前端把同一份列表存进你所在的每个空间（别的空间里别人加的、这里没有的新状态留着，除非这次就是删它；撤销也是每个空间一起回去）。**新加的状态挂在它那一组的内置状态上**（未开始 → 待开始、进行中 → 进行中、完成 → 完成）：任务上 `status` 还是内置的那个（今日、进度汇总、完成日期、MCP、导出照旧按它算），另存 `nodes.statusOption = "s_…"` 表示显示成哪个；只改 `status` 时服务器顺带去掉 `statusOption`，新状态删掉了的任务显示回内置状态。筛选里新状态「是」= 正好是它，内置状态「是」包括挂在它上面的新状态；分组、看板子分组按状态顺序排（新的排在它挂的内置状态后面，`statusOptions.ts` 的 `statusRankOf`）。变更记录里显示新状态的名字。MCP：`list_spaces` 列出每个空间的状态，`update_node` / `create_task` 的 `status` 可以直接写新状态的名字，`list_tasks` 多一个 `status_label`。都能撤销。测试 `tests/statuses.test.ts`。
  - **空间标记（LYC 2026-12-10，「各个 space 的东西混到一块儿」）**：几个空间的任务放在一起时（任务表、看板、时间线、日历、今日），标题前面有一个小方块标记：空间的图标（一个 emoji 或一两个字，空着就是名字的第一个字）+ 颜色（和领域同一套颜色）。只有一个空间时不显示。在「空间与成员」里点空间名字旁边的大标记改（只有所有者，`workspaces.setMark`，存在 `workspaces.icon` / `color`）。组件 `src/components/SpaceMark.tsx`。
- **指派给还没注册的成员**：`assigneeId = "invite:<邮箱>"`，只能指给该空间里已邀请的人；对方注册认领邀请时（`claimInvitesForUser`）自动换成真正的用户 id。
- **树结构列（LYC 2026-12-01）**：表格加了「上一层」（直接父节点，点开可在同一空间里换父节点 = `nodes.move`，连同子孙一起移动）、「下一层」（直接子节点；2026-12-03 起「同时服务于」也算：指向这个任务的接在上一层后面、颜色淡一点，它指向的在下一层里画成虚线框，另一端读者看不到的不显示）、「层级」（在读者看得到的树里是第几层，空间根 = 0）。层级由树自动算，不手填，不会和真实位置不一致；用 `redactNode` 之后的 depth，所以 cxuq 看到的 EverHarvest 层数从 EverHarvest 根算起，不泄露上面有几层私人节点。**层级的名字（LYC 2026-12-02）**：层级列显示「数字 + 这一层的名字」（如「3 任务」）；点开给每一层起名字，按住左边的拖动柄上下拖（或 ⌥↑ / ⌥↓）把名字换到别的层，中间的名字依次让开。名字每人一份、**按空间分开**（`savedViews.levelNames` 返回「空间 id → 层级号 → 名字」，层级号 0–50，名字最多 30 字；改的是这个任务所在空间的）：同一个任务在不同人眼里层数不同（cxuq 从 EverHarvest 根算起），不同空间的层也是不同的东西（一个空间第 1 层的名字不能让另一个空间的第 1 层也跟着叫这个名字）。
- **今日视图（2026-12-01；2026-12-03 起在 `#/today`，首页换成任务表，任务表里另有同样规则的「今天要做」视图，`model.ts` 的 `isTodayTask`）**：真的今日视图（`convex/today.ts` + `src/features/today/`），和任务表同一套跨空间合并 + 按空间筛选。规则：「我的」= 指派给我或没有指派人；**逾期** = 截止日早于今天且未完成；**今天要做** = 今天到期，或开始日已到且未过截止日，或正在进行，外加今天完成的（打勾留在列表末尾）；**进行中的项目** = type=project、未完成、状态是进行中或已有部分子任务完成；**愿景** = 第一条 type=vision 的非根节点。「今天」按浏览器本地日期，由前端传 `today` 和本地零点时间戳。为此加了 `by_workspace_type` 索引。
- **长笔记（2026-12-02）**：任务详情抽屉最上面是「笔记」，BlockNote 编辑器（`/` 插入标题、列表、待办、引用、代码块；选中文字出格式工具条），多个设备同时编辑由 `@convex-dev/prosemirror-sync` 合并。服务端 `convex/notes.ts`：组件生成的 getSnapshot / submitSnapshot / latestVersion / getSteps / submitSteps 不经过 authedQuery，所以按权限规则 8 在 checkRead / checkWrite 里用 `assertNode`（不是节点 id、无权、在回收站一律 NOT_FOUND）。编辑停下约 1 秒提交快照时，纯文本写进 `nodes.noteText`（供以后全文搜索、导出、表格里的笔记图标 `hasNote`），并记一条变更记录「编辑了笔记」（同一人 10 分钟内合并）。没有笔记的任务显示「写笔记…」，点了才建文档。导出里 `noteDoc` 是完整内容。编辑器按需加载（约 370KB gzip），表情选择器的各语言数据不进 PWA 预缓存。颜色全部映射到 design tokens（`src/features/notes/notes.css`）。**大纲里**：有笔记的行尾有笔记图标，「…」菜单第一项「打开笔记 / 写笔记」，快捷键 ⇧Enter（像 Workflowy），打开右侧笔记抽屉（`NoteDrawer`）；`nodes.outline` 只返回 `hasNote`，不下发笔记全文。**离线编辑**（`src/lib/noteCache.ts`）：在线打开过的笔记在本机存一份副本；离线时任务表可以打开笔记接着写，改动存成草稿并记下离线前的内容（base）；联网后打开这篇笔记时合并：服务器上没被改过就直接换成草稿，别人改过就把草稿接在末尾（前面一行「离线时写的 · 时间」），两边都不丢；离线时新写的笔记联网后自动建文档。退出登录时和离线快照一起清掉。
- **命名视图（2026-12-01）**：任务表的预设视图后面是自己存的视图，「+」新建，「编辑视图」打开右侧编辑器：名字、表格 / 看板、筛选（全部满足 / 任一满足，可以嵌套一层条件组；字段有状态、负责人、空间、领域、优先级、项目、标题、开始、截止、未完成依赖）、多列排序（正序 / 倒序）、分组。再点一次已选中的视图标签（或右键）弹出菜单：改名、编辑视图、复制视图、删除视图（删除后几秒内可撤销）。改了立刻生效并保存（`convex/savedViews.ts`，存在 `viewPrefs` 的 `view = "tasks"`，每人只看得到自己的）。筛选和排序的纯函数在 `src/features/tasks/views.ts`，读出来的设置先过 `normalizeViews`。在命名视图里新建任务时，「全部满足」里的「负责人 / 状态 / 优先级 是 X」会直接带上。
- **筛选 / 排序 / 分组补全（LYC 2026-12-08「把表格做完整」，像 Notion 的视图工具栏）**：工具栏右边有「筛选 / 排序 / 分组」三个图标按钮，下面一行条件标签（`src/features/tasks/FilterBar.tsx`）：每个筛选条件一个标签（「状态：进行中」「截止：本周」，没填值的是虚线框、不生效），点标签在弹出框里改或删除，两个以上条件时前面的「全部满足 / 任一满足」点一下切换；改过排序才多一个排序标签；「+ 筛选」再加。预设视图的条件写死：在预设视图上加筛选（工具栏或表头菜单）= 复制成命名视图再加，并直接打开这个条件；预设视图改了排序 / 分组后标签行右边有「存成新视图」（预设视图回到默认）。右侧「编辑视图」抽屉照旧，用的是同一套编辑器（`ViewEditor.tsx` 导出 `RuleEditor` / `SortEditor` / `GroupPicker`）。都能撤销。
  - 筛选新增：状态为空 / 不为空、完成日期、预估 / 实际工时、层级、已写入日历；日期可以选今天 / 昨天 / 明天，以及「在…之内」本周 / 上周 / 下周 / 本月 / 上个月 / 下个月 / 最近或未来 7、30 天（星期一开始，按浏览器的今天算，`views.ts` 的 `resolveDay` / `rangeOf`）。
  - 排序新增：完成日期、项目、领域（第一个）、层级。分组新增：领域（多选，一个任务在它每个领域的组里都出现）、截止日（已过截止日 / 今天 / 明天 / 本周 / 下周 / 以后 / 没有截止日，`model.ts` 的 `dueBucket`；在「今天」「明天」组里新建就截止在那天）。
  - **看板子分组**：看板每列里再按子分组分段，默认按状态，可以换成任一能分组的字段或「不分组」（命名视图存在 `subGroup`，预设视图存在 layout 的 `subGroup`）。拖到另一段 = 改成那一段的值（负责人 / 状态 / 优先级 / 自定义属性；空间、项目、领域、截止日拖过去不改）。没有状态的任务在「没有状态」段里，不再被看板漏掉。
- **自定义属性（LYC 2026-12-02，像 Notion 的属性）**：每一列都是一个有类型的属性。类型：文本、数字、单选、多选、状态（选项分「未开始 / 进行中 / 完成」三组）、人员、日期、复选框、链接。表头菜单里：最上面改名字；编辑选项（单选 / 多选 / 状态，状态按组）、更改类型、在左侧 / 右侧插入（多个空间且没筛选空间时先选建在哪个空间）、创建属性副本（连值一起复制）、删除属性（软删除，几秒内可撤销）；筛选 / 排序 / 分组 / 计算和内置列一样（命名视图编辑器里也能选）。
  - 后端 `convex/properties.ts`，表 `properties`（`workspaceId`、`name`、`type`、`options`、`sortKey`、`deletedAt`），值存在 `nodes.props[属性 id]`，`setValue` 按类型检查（`INVALID_VALUE`），人员只能是本空间已加入的成员或 AI，属性只能填在同一个空间的任务上（`CROSS_WORKSPACE`）。每个空间最多 50 个属性。
  - **权限**：属性属于一个空间，只有这个空间的成员看得到它的名字和值（`properties.list` 按空间分别取）。私人空间的属性 cxuq 看不到，EverHarvest 的任务也填不了私人属性；在「全部空间」里别的空间的任务这一格是空的、不能点。改值记进变更记录（`prop_set`，存属性 id，读的时候按权限解析名字，同一人 10 分钟内改同一属性合并）。
  - 内置列（标题、状态、负责人……）类型固定，不能改类型或删除；名字可以改，只影响自己（`savedViews.names`）。内置「状态」的选择器也分成三组：未开始（以后再说、待开始）/ 进行中（进行中、卡住了）/ 完成（完成、取消）。
  - **列顺序、删除、撤销（LYC 2026-12-02）**：拖动表头的名字换列顺序（标题列固定在最左边），按视图存在 `layouts` 的 `order`。内置属性也能「删除属性」：数据在任务的字段上不动，只是所有视图都不显示（存在 `layouts` 的 `"*"` 键的 hidden 里），表头最右边「⋯」的「隐藏的属性」里能加回来。表头上的每个操作（隐藏、排序、分组、计算、冻结、换顺序、改名、改类型、改选项、插入、副本、删除，以及删除视图）都能撤销：做完下面弹出提示带「撤销」，工具栏有撤销按钮，不在输入框里时 ⌘Z / Ctrl+Z 也行；最多记 30 步，存在这台设备上（`src/lib/undoHistory.ts`，按人分开，24 小时内有效），刷新页面后还能撤销，退出登录时和离线快照一起清掉。
  - 按自定义属性分组时，在某一组下「+ 新建」的任务建在这个属性的空间里，并自动填上这一组的值；命名视图里「全部满足」的自定义属性「是」条件也会带上。
  - 表头最右边（像 Notion）：「+」新建属性（选空间 → 选类型，加在最后一列），「⋯」列出这个视图的全部属性，点眼睛隐藏 / 显示。
  - **数字的显示格式（LYC 2026-12-07，像 Notion 的「编辑属性」）**：数字列（自定义数字属性，内置的预估 / 实际）的表头菜单最上面有「编辑属性」：数字格式（数字、带千位分隔符、百分比、美元、加元、人民币、欧元）、小数位数（默认 / 0–4）、显示为（数字 / 条形 / 圆圈；条形和圆圈可以设「除以」多少算满、要不要显示数字）。只改显示，值不动；编辑时显示原来的数字；每组下面的求和 / 平均 / 最小 / 最大也按这个格式。自定义属性的格式存在属性上（`properties.numberFormat`，`properties.update` 传 `null` 恢复默认，复制属性时带上），这个空间的人看到的都一样；内置的预估 / 实际存在自己的设置里（`layouts` 的 `"*"` 的 `numberFormats`），只影响自己。可以撤销。纯函数 `src/features/tasks/numberFormat.ts`（`tests/numberFormat.test.ts`）。
  - 表格里的弹出菜单（表头菜单、单元格选择器等）画在页面最上层（portal + fixed 定位），不会被表格的横向滚动区域裁掉，下面放不下就往上弹。右侧抽屉（任务详情、笔记、编辑视图）开着时，点抽屉外面只是关掉抽屉，不会点到下面的表格 / 大纲。右侧抽屉的左边缘像 Notion 的侧边预览（LYC 2026-12-04，`src/components/ResizableDrawer.tsx`）：拖动调整宽度（每种抽屉的宽度存在这台设备上），点一下边缘或按 ⌘\ 关闭。菜单开着时（像 Notion）点外面只是关掉菜单，不会顺手打开旁边的单元格；再点一次打开它的格子也是关掉。菜单用捕获阶段的 `pointerdown` 判断「点外面」（图的画布 React Flow 会拦掉 mousedown）。
  - **被截断的文字悬停显示全部（LYC 2026-12-07）**：表格里放不下、末尾是「…」的格子（标题、标签、文字等），鼠标停一下就在下面弹出完整内容（`src/components/OverflowTooltip.tsx`，挂在表格的滚动区域上，看 `text-overflow: ellipsis` 且真的放不下才显示；正在输入、触摸设备上不显示）。
  - **新建任务立刻出现（LYC 2026-12-07）**：「+ 新建」、详情里加子任务用 `convex.mutation(api.nodes.create, …, { optimisticUpdate })` 先往 `tasks.list` 里插一行临时的（id 前缀 `optimistic:`，带上分组的负责人 / 状态 / 优先级和自定义属性值），服务器确认后换成真的；临时行不开详情。
  - **详情的标题完整显示（LYC 2026-12-07）**：任务详情抽屉最上面的标题不截断，长了自动换行、高度跟着内容（`DetailTitle` 用自动长高的 textarea；回车保存，粘贴进来的换行变成空格）。
  - **好几个上一层 / 下一层（LYC 2026-12-03）**：一个节点只有一个**主上一层**（决定大纲位置、层级、进度汇总、属于哪个空间），另外可以有任意多个上一层 / 下一层，都是「同时服务于」连线（`nodeLinks` kind = serves，from = 上一层，to = 下一层）。**一条连线两头都看得到**：A 加了 B 做下一层，B 的上一层里自动有 A，不用连两次，删掉也是两头一起没。任务表「上一层」/「下一层」格子、详情抽屉里点开 `LinkPicker`：列出现在的（主上一层 / 子节点标「主」「子节点」，「同时服务于」的可以 × 去掉），搜索同一个空间里的节点点一下加上；「移到这下面」才是换主上一层（`nodes.move`）。主上一层也能点 × 去掉（LYC 2026-12-04）：有「同时服务于」的上一层就把第一个升成主上一层（移过去再删掉那条连线），没有就上移一层挂到上一层的上一层；主上一层是空间根时没有 ×。上一层不能选自己的子孙，下一层不能选自己的祖先。`tasks.list` 的 `alsoParents` / `alsoChildren` 带 `linkId`。变更记录里 serves 写成「把 B 也挂到了 A 下面」（`activity` 返回 `linkKind`），不再误写成「依赖」。
  - **子任务怎么显示（LYC 2026-12-03，像 Notion 的 Sub-items）**：工具栏「子任务」按视图选：平铺（默认，子任务和别的任务一样列出来）/ 嵌套（上一层也在这一组里的任务折叠在它下面，标题前有展开箭头和子任务数，展开了哪些记在这台设备上）/ 只看上层（上一层也是任务的不列出来）。存在 `layouts` 的 `subItems`；纯函数 `model.ts` 的 `nestRows` / `isSubItem`。只看主上一层，不算「同时服务于」。嵌套时画树形引导线（LYC 2026-12-07「子任务不够明显」，像文件树）：展开的上一层从箭头下面垂下一条竖线，每个子任务从线上拐进来（├ / └，`nestRows` 返回每一列竖线要不要往下接的 `rails`），子任务标题用常规字重、上一层保持加粗。每层缩进 28px（`NEST_INDENT`）。一个任务有好几个上一层（主上一层 + 「同时服务于」）且这几个上一层是同一层的兄弟时（LYC 2026-12-07：饮食、控制AV、睡眠、薄肌一起连着「精力/注意力分配」），这几项排在一起，箭头那一列画一条线（每项一个小圆点）把它们连起来，一直连到挂在组下面的共同下一层；几项同等重要：展开 / 收起共同下一层的箭头放在组的第一项（最上面）上，只看位置、不看谁是主上一层，其余几项是小圆点（`nestRows` 的 `join`）。⌥ 点展开箭头 = 这个任务连同下面所有层一起展开 / 收起（`model.ts` 的 `descendantIds`）。
  - **勾选和批量修改（LYC 2026-12-04，像 Notion）**：表格每行左边（标题左边的页边上）有勾选框，悬停才出现，勾了的行底色是 `selected`；表头的勾选框 = 这一组全选 / 全不选，按住 Shift 点 = 从上次点的那一行勾到这一行。勾了之后屏幕下方出现工具条（`src/features/tasks/BulkBar.tsx`；手机上放不下时只有中间改字段的按钮横着滑，左边「已选择」、右边删除和取消勾选一直看得到）：「已选择 N 个」（全选这个视图、只勾一个时打开详情、取消勾选）、状态、负责人（多个空间时只列每个空间都有的人）、领域（全部都有就去掉，否则给同一空间里没有的加上）、优先级、开始、截止、预估、实际、删除。每次批量修改都记一笔撤销（改回每个任务原来的值；删除 = 进回收站，撤销按上层先恢复）。Esc 取消勾选，Delete / Backspace 删除勾选的任务。任务详情抽屉右上角也有删除（同一套，可以撤销；手机上放在详情最下面，LYC 2026-12-07）。换视图就清掉。手机上没有悬停：长按一行开始勾选，之后点一行就是勾上 / 取消，勾选框那一格这时才出现；触摸设备上表格的行不能选字（`touch:select-none`），长按只用来勾选，不会顺带选中文字、弹出「拷贝」菜单。只在表格布局里有。
  - **预设视图也能删（LYC 2026-12-03）**：再点一次已选中的预设视图弹出菜单：复制视图（变成一个命名视图，带上预设的筛选、排序、分组和列设置）、删除视图。删除 = 自己不再显示（存在 `layouts` 的 `"*"` 的 `removedPresets`），可以撤销，「+」菜单里能加回来；至少留一个视图。
  - **任务详情里的属性（LYC 2026-12-03，像 Notion 打开一页）**：抽屉最上面标题可以直接改，下面列出这个任务的全部属性（不管视图隐藏了哪些列；「删除属性」删掉的内置列不显示；自定义属性只显示任务所在空间的），每一项和表格里同一个编辑器（`TasksView.tsx` 的 `useTaskCells` / `TaskProperties`）。「上一层」可以换；「下一层」列出全部子节点和「同时服务于」指向的，点一下打开那一项，最后一格直接加子任务（`actions.create` 的 `parentId`）。
  - 前端：列 id 是 `p:<属性 id>`（`src/features/tasks/properties.ts`），视图的列顺序存在 `layouts` 的 `order`。改类型时值不动：单选 ↔ 多选 ↔ 状态之间值还读得懂，其他读不懂的显示为空，改回来又出现。
## 树和图（阶段 2，2026-12-02 开始）

计划：思维导图、树视图、依赖图（React Flow `@xyflow/react` + ELK `elkjs`）；拖动、连线、编辑写回数据库；「同时服务于」连线可见；样式可定制并保存；进度向上汇总。分三步做，合成一个 PR：① 思维导图，② 依赖图，③ 树状图 + 样式设置（都已做）。

- **思维导图**（`#/map`，只看某一枝 `#/map/<节点 id>`；首页「思维导图」）：和大纲同一份数据（`nodes.outline`），折叠就是节点的 `collapsed`，和大纲同步。像 XMind：根在中间，第一层前一半放右边、后一半放左边。每个节点显示状态、进度（`rollup`，数字 + 底边细条）。
  - 键盘：Tab 加子节点、Enter 加同级（先出现输入框，确认了才新建，打字不会因为等服务器而丢）、双击 / 空格 / F2 改名、Delete 删除（整枝进回收站，可撤销）、方向键在节点间移动、⌘. 折叠。
  - 拖动：整枝一起动。中心落在另一个节点上 = 移到它下面（`nodes.move`，排在最后，可撤销；跨空间的弹回去并提示）；放在空白处 = 记住位置（`graph.saveLayouts`，view = "mindmap"）。手动位置优先于自动布局，没拖过的子孙跟着祖先平移；「自动排版」清掉这些位置（可撤销）。
  - 坐标属于节点，同一个空间的成员看到同一张图。`nodeLayouts` 加了 `workspaceId` 和 `by_workspace_view` 索引（按空间取一张图的全部坐标，权限规则 7）。
  - 自动布局：ELK（layered，从左到右，按大纲顺序）在 Web Worker 里算（`src/features/graph/elk.ts`）。左右两边各算一次，左边镜像。节点宽度用 canvas 量标题，字体下载完重新量。图的页面按需加载；ELK 的 worker（约 1.5MB）不进 PWA 预缓存，第一次打开图时下载后缓存。
  - React Flow 只用 `base.css`，颜色在 `src/features/graph/graph.css` 里映射到 design tokens。注意 v13 的 `fitView` padding 写数字是像素。
  - 示例页：本地 `/?preview=map`（内存数据，和大纲示例同一棵树）。
  - 「同时服务于」连线在思维导图上画成虚线箭头（两端都展开在图上才画）。

- **依赖图**（`#/deps`，首页「依赖图」；示例页 `/?preview=deps`）：图上是有连线的任务 + 用「加任务…」搜进来的任务（手动加的存在这台设备的 localStorage，按人分开），从左到右排（ELK layered）。
  - 实线箭头 = 依赖：从「先做的」指向「后做的」（数据里是 后做的 depends_on 先做的）；虚线 = 「同时服务于」，可以用复选框隐藏。任务上「等 N 项」= 还没完成的前置任务数。
  - 从任务右边的小圆点拖到另一个任务 = 连线；工具栏切换新连线是「依赖」还是「同时服务于」。点中线后按 Delete（或工具栏「删除这条线」）删除，可撤销；删了线两端留在图上。
  - **拒绝任何长度的循环依赖**（`links.addDependency` 在服务端沿 depends_on 广度优先查，`CYCLE`）。查的时候包括读者看不到的连线（否则 cxuq 能借私人任务绕出一个环）；代价是 cxuq 被拒绝时能知道「有一条他看不到的链」，但看不到是哪些任务。「同时服务于」可以成环，不检查。
  - 按空间筛选；拖动节点记住位置（`graph.saveLayouts`，view = "deps"），「自动排版」清掉。
  - `graph.links` 按读者每个空间分别取，另一端看不到或在回收站的连线不返回（`personalIsolation` 有 cxuq 的用例）。

- **树状图**（`#/tree`，只看某一枝 `#/tree/<节点 id>`；首页「树状图」；示例页 `/?preview=tree`）：和思维导图同一个组件（`MindMapView` 的 `mode = "tree"`），根在最上面，子节点往下排。树状图不用 ELK，用自己的布局（`mindmap.ts` 的 `treeLayout`，LYC 2026-12-03，像他手绘的分层图那样对称）：每个节点在子节点正中间，同一行一样高，连线汇到同一条横线上；同一个父节点下几项一起汇到同一个节点时，这几项并排成一块，汇到的节点在块的正中间。编辑、拖动、折叠、快捷键都一样；方向键：上 = 父节点、下 = 第一个子节点、左右 = 兄弟。手动坐标单独存一份（view = "tree"）。
  - **从下往上（LYC 2026-12-02）**：样式里的「方向」可以选「根在下，往上长」（`treeDir = "up"`，像他手绘的分层图）：先按往下排算，再上下镜像；手动坐标仍按往下长存，显示时镜像，所以切换方向不乱；方向键也跟着反过来。
  - **层级名字**：每一层左边标出这一层的名字（和任务表「层级」列同一份 `savedViews.levelNames`，用这一行节点所在空间的名字；层级号是整棵树里的层数，只看某一枝时也一样）。「适应窗口」把标签也算进去。
  - 「同时服务于」虚线在树状图里不在同一层就从上下两边连；起点和目标的父节点在同一层时（几项一起汇到同一个节点）画成和父子连线一样的实线、没有箭头（LYC 2026-12-03）。树状图里长标题换行成块状（一行最多约 8 个汉字，各行差不多长，最多 4 行，`mindmap.ts` 的 `balancedWrap` / `wrapLines` 按浏览器的断行规则算好宽高），层与层之间留得宽一些，整张图不会太宽（LYC 2026-12-03）。被好几项指向的节点自动放到这几项和它父节点的正中间，连同上面整枝一起挪；挪了会重叠就不挪（`mindmap.ts` 的 `centerOnServes`）。
  - 示例页 `/?preview=layers`（树状图）、`/?preview=layersmap`、`/?preview=layerstasks`（任务表）、`/?preview=layersoutline`（大纲）：通用的分层示例（`src/features/design-preview/layersSeed.ts`）。**仓库是公开的，示例数据只放假数据，不放任何人的真实内容。**
  - **「人生系统」空间（LYC 2026-12-02）**：LYC 手绘的分层图（从下往上），用 `spaceImport:importSpace` 导进正式库，成为他自己的一个独立空间（不挂在「人生」下面，根 = 第 0 层），带这个空间的层级名字。内容只在数据库里，不在仓库里。导入时替他填的状态 / 优先级已经用 `spaceImport:clearStatuses` 清掉（2026-12-03）。

- **样式设置**（三张图工具栏的「样式」）：着色（不着色 / 状态 / 类型 / 空间 / 负责人）、形状（圆角 / 胶囊 / 只有文字）、连线（曲线 / 折线 / 直线），树状图另有方向（根在上 / 根在下）。每个人一份、三张图共用，改了立刻生效（`graph.style` / `graph.saveStyle`，存在 `viewPrefs` 的 view = "graphStyle"，只有设置、没有节点内容；`personalIsolation` 有 cxuq 读不到 LYC 样式的用例）。默认不着色；按状态用已有的状态色，按类型 / 空间 / 负责人用图专用的标记色 `mark-1…6`（见 DESIGN.md；负责人按 id 排序分配颜色，几张图里同一个人同一个颜色，没有负责人的不着色）。

- **数据模型**：状态 `blocked`、节点 `priority`、`actualHours` 已加（大纲 PR）。「已写入日历」`logged` 2026-12-03 加了（见「搜索、离线改字段、删除空间、日历」）。

## 搜索、离线改字段、删除空间、日历（2026-12-03）

- **全文搜索（⌘K）**：任何页面按 ⌘K / Ctrl+K（或导航里的「搜索」）打开搜索框，搜标题和长笔记正文（`convex/search.ts`，用 `search_title` / `search_note` 索引，按读者的每个空间分别搜再合并，权限规则 7；结果经过 `redactNode`，面包屑只用看得到的祖先；回收站里的不返回；标题命中排在前面，笔记命中带一小段上下文）。↑↓ 选、Enter 打开：任务打开任务表的详情，其他节点（项目、要点……）到大纲里放大到它（`src/lib/openNode.ts`）。MCP 也有 `search` 工具。
- **离线改任务字段**（`src/lib/offlineEdits.ts`）：没网时离线页面里的任务表可以改字段（标题、状态、负责人、优先级、日期、工时、备注、已写入日历），存进本机队列，每个字段记下改之前的值（base）。联网后 `OfflineSync`（`src/features/offline/OfflineSync.tsx`，登录后跑一次）逐个任务读服务器现在的值：没人动过的字段写回（走 `nodes.update`，权限、变更记录照常）；已经一样的跳过；离线期间别人改过的以服务器为准，底部提示几处没覆盖。新建、移动、连线、删除仍然要联网。队列按账号存，退出登录清掉。
- **删除空间**（`workspaces.remove / restore / deleted`，「空间与成员」页最下面）：只有所有者能删。软删除：空间和里面的全部节点打上同一个 `deletedAt`，`lib/access.ts` 建 Viewer 时跳过删除了的空间，所有成员的读接口自然都看不到；成员资格留着。下面还挂着没删的空间时不能删（`CONTAINS_WORKSPACE`），至少留一个空间（`LAST_SPACE`）。所有者在「已删除的空间」里恢复（原来挂的父节点也删了 = `PARENT_DELETED`）。暂时没有彻底删除。
- **日历视图（阶段 6）**：任务表的第四种布局（表格 / 看板 / 时间线 / 日历），预设视图「日历」，命名视图的「布局」里也能选。一个月一张，星期一开始；任务放在截止日（没有截止放开始日），拖到另一天改日期（开始和截止一起挪），没排期的列在右边，拖进某一天就排成那天截止。代码 `src/features/tasks/Calendar.tsx`、`calendarDates.ts`（纯函数，`tests/calendar.test.ts`）。
- **已写入日历（Logged）+ 待写日历**：节点加了 `logged`（对应 Notion 的 Logged「已写入 Google Calendar」），任务表的「已写入日历」列（复选框）默认隐藏，只有预设视图「待写日历」（= 已完成且没写入，对照 Notion 的「📅 待写日历」：标题、负责人、领域、实际、完成、已写入日历）默认显示；在别的视图里从表头「⋯」的「隐藏的属性」加回来后记在 layout 的 `shown` 里（`layout.ts` 的 `DEFAULT_HIDDEN` / `defaultLayout` / `hiddenColumns`）。「待写日历」工具栏有「导出到日历」：把这些任务导成 .ics（完成那天的全天事件，描述里写实际工时，`ics.ts`），导进 Google Calendar 后一键标成已写入。不接 Google 授权（不依赖第三方登录服务）。

## MCP 服务器（阶段 4，2026-12-03）

让 Claude 等 AI 客户端直接读写任务。地址 `https://little-dragon-391.convex.site/mcp`，请求头 `Authorization: Bearer <token>`。

- **协议**：Streamable HTTP，只用 `POST /mcp` 收发 JSON-RPC（单条或批量），直接回 JSON、不用 SSE；通知回 202；GET / DELETE 回 405；没有 token、token 错或已吊销回 401。`initialize` 支持 2025-06-18 / 2025-03-26 / 2024-11-05。代码 `convex/mcp.ts`，路由在 `convex/http.ts`。
- **工具**：`list_spaces`、`list_tasks`（按空间 / 状态 / 负责人 / 关键词筛，默认不含已完成，最多 500 条）、`today`（和今日视图同一套规则，传日期和时区偏移）、`get_node`（节点字段 + 子节点 / 笔记纯文本 / 评论 / 进度；依赖和「同时服务于」在 `list_tasks` 的结果里）、`create_task`（给 `parent_id` 或 `space`；没给状态就不填状态）、`update_node`（传 `null` 清空字段）、`move_node`、`add_comment`、`link` / `unlink`（depends_on / serves）、`search`（全文搜索）；`update_node` 还能改 `logged`。**没有删除工具**：删除只在网页上做（可撤销）。工具出错作为结果返回（`isError`），不是协议错误。
- **权限只有一套**：`authedQuery` / `authedMutation` 多收一个可选参数 `apiToken`；带了就用 `getViewerFromApiToken` 解析成 Viewer（`viaApi: true`），否则照旧用登录会话。MCP 的每个工具都是带着 token 调同一批公开函数，所以 `assertNode`、挂载规则、`CROSS_WORKSPACE`、变更记录全都一样，cxuq 的 token 只能碰 EverHarvest（`tests/mcp.test.ts`、`personalIsolation` 有用例）。因为多了这个可选参数，前端调没有参数的 query / mutation 要写 `useQuery(api.x, {})`。
- **记成 AI**：用 token 做的修改，变更记录里 `actorKind = "ai"`（`lib/activity.ts` 的 `actorKind` / `sameActor`），而且不会和本人在网页上的修改合并成一条。
- **签发 token**（LYC 自己在命令行运行，明文只显示一次）：`npx convex run --prod apiTokens:issue '{"email":"<你的邮箱>","name":"claude-mcp"}'`；吊销用 `apiTokens:revoke`。

## 自动任务（LYC 2026-12-10）

设置页「自动任务」（`#/settings/automations`，示例页 `/?preview=automations`）：定时在后台跑的任务，不依赖谁开着电脑，也不靠 Claude 的定时任务（替代原来 Notion 那个「每日总结写进日历」）。

- **种类写在代码里，参数在页面上改**：现在只有一种 `dailySummary`：把某一天完成的任务（按自动任务的时区算那一天，`completedAt` 落在那天的 done 任务）总结成一条全天事件（空闲）写进 Google 日历，再把这些任务标成「已写入日历」（`logged`，变更记录里记成 AI）。页面上能改：名字、开关、几点跑、时区、总结前一天 / 当天、包括哪些空间（不勾 = 全部）、要不要写进自己的 Google 日历、标题前缀；能预览某一天会写什么（不写）、现在跑一次（可以指定日期补写）、看最近 30 次运行记录、删除。以后加新种类 = 在代码里加一种。
- **总结的格式**（LYC 2026-12-11「标题太长，最好两行都能看完」，照原来 Notion 那个 AI 写的样子）：配了 Convex 环境变量 `GEMINI_API_KEY`（Google AI Studio 的 key；`GEMINI_MODEL` 可换模型，默认 gemini-3.5-flash）时，由 Gemini 写（`convex/lib/aiSummary.ts`，JSON 结构化输出）：标题 = 前缀 + 一句话总结（最多 40 字）；描述按负责人分组，每条「主题：结果」，再附「明细：」原来的任务名，最后「来源：TaskTree」。没配 key 或 Gemini 出错时退回不用 AI 的版本（`convex/lib/dailySummary.ts`）：标题 = 前缀 + 每件事的第一小句（最多 12 字）用「、」连起来，最多 30 字，放不下的写成「等 N 项」；描述按负责人分组（【LYC】▸ …）。出错的原因记在运行记录的 detail（`AI_FALLBACK: …`），日历照样写。页面上的「预览」是不用 AI 的版本。同一天再跑更新同一条事件（记在运行记录的 `eventId` 上），不重复建。
- **调度**：`convex/crons.ts` 每分钟跑一次 `automationRuns.tick`，找打开着、`nextRunAt` 到了的，记一条运行（`automationRuns`）、排好下一次、交给 `execute`（internal action）。时区计算用 `Intl`（`convex/lib/schedule.ts`，夏令时也对）。
- **写日历**：Google 服务账号，不走 OAuth（`convex/lib/googleCalendar.ts`）。LYC 在 Google Cloud 建服务账号，密钥（整份 JSON）放进 Convex 环境变量 `GOOGLE_SERVICE_ACCOUNT_JSON`，再在 Google 日历里把日历共享给服务账号的邮箱、权限「更改活动」。页面只显示服务账号邮箱，不显示密钥。没配置时运行记成 `NO_CALENDAR`，不勾已写入。
- **跟着每个独立账号（LYC 2026-12-10）**：每个自动任务属于建它的账号（`ownerId`），列表、预览、运行记录、开关都只对本人；调度员虽然只有一个，但每次运行都用那个任务主人的身份取数、写日历。**日历只能写进自己账号的**：页面上是一个开关「写进我的 Google 日历」，存的是自己的登录邮箱；`update` 填别人的邮箱一律 `CALENDAR_NOT_YOURS`，运行时也按主人现在的登录邮箱写（服务账号全站共用，不限制的话谁都能往已共享给服务账号的别人日历里写）。
- **权限**：自动任务属于建它的人，只有本人看得到、改得了（别人一律 `NOT_FOUND`）；运行时用主人的身份（`viewerForUserId`，和网页登录同一套成员资格）按空间用 `by_workspace_completedAt` 索引取数，只能勾自己是成员的空间。cxuq 的自动任务碰不到私人空间（`tests/automations.test.ts`、`personalIsolation`）。

## 权限规则（硬性，最重要）

1. 每个节点属于且只属于一个工作区。能否读写一个节点，**只看当前用户是不是该工作区的成员**。
2. 所有公开的 query / mutation 必须用 `convex/lib/functions.ts` 的 `authedQuery` / `authedMutation` 编写；单节点读写必须先调用 `assertNode`。ESLint 和 `tests/wrapperGuard.test.ts` 会拦截直接导入裸 `query` / `mutation` / `action` / `httpAction`。
3. 不存在和无权访问一律返回 `NOT_FOUND`，不能让人用 id 试探私人节点是否存在。
4. 返回给前端的节点必须经过 `redactNode`：裁掉读者看不到的祖先（parentId、ancestorIds、path、depth 都要裁）。
5. 连线两端都可读才可见、都可写才可改。笔记、评论、变更记录跟随所属节点。
6. **挂载规则**：只有工作区根节点可以挂在别的工作区的节点下，而且父空间成员必须是子空间成员的子集（私人 ⊆ EverHarvest 可以；反过来不行）。这样任何人能看到的节点，其子孙和进度汇总里都不会混入他看不到的东西。
7. 列表类查询在服务端按工作区 + 索引取数，不能取全表再在前端过滤。跨空间的合并视图（LYC 的「全部任务」）= 对 `viewer.workspaceIds` 里的每个空间分别按索引取数再合并，不是取全表；cxuq 调同一个接口，天然只拿到 EverHarvest。
8. 非常规入口（prosemirror-sync 的 checkRead / checkWrite、搜索结果、MCP 的 HTTP action）也必须走 `lib/access.ts`。
9. **以后每新增一个读类入口，都必须在 `tests/personalIsolation.test.ts` 里加上 cxuq 读不到私人内容的用例**（用 `expectNoPrivateData` 检查哨兵字符串和私人 id）。这些测试失败的 PR 不能合并。

成员与登录：

- 登录方式是邮箱 + 密码（Better Auth），密码至少 8 位（`convex/auth.ts` 的 `minPasswordLength`，LYC 2026-12-07 从 10 位改成 8 位）。**不公开注册**：只有 `memberships` 里有未认领邀请的邮箱才能建账号（`convex/auth.ts` 的 `databaseHooks.user.create.before` → `invites.hasPendingInvite`），以后加 Google / GitHub 也走同一道门禁。只有空间的所有者（LYC）能发邀请，在「空间与成员」页面操作（`convex/members.ts`）。邀请私人这类上层空间时，对方必须已在挂在它下面的空间里（挂载规则）；每个空间至少保留一个已加入的所有者。
- **修改密码（LYC 2026-12-07）**：设置页「我的账号」→「修改密码」（`src/features/auth/ChangePassword.tsx`），输入现在的密码和新密码（至少 8 位），走 Better Auth 的 `changePassword`，可以勾「同时让别的设备退出登录」；「退出别的设备」也可以单独点。
- **修改邮箱（LYC 2026-12-07）**：设置页「我的账号」→「修改邮箱」（`src/features/auth/ChangeEmail.tsx`），输入新邮箱和现在的密码。没有发信服务，Better Auth 自带的 changeEmail 对已验证邮箱一定要发确认信，所以加了一个 Better Auth 插件端点 `/change-email-with-password`（`convex/lib/changeEmail.ts`）：核对密码 → 新邮箱不能是别的账号、别的成员或未认领的邀请（`EMAIL_TAKEN`）→ 改登录邮箱（保持已验证）→ `profile.changeMemberEmail` 把自己全部成员资格的 email 一起改（空间按邮箱认人）。风险：不发确认信，打错邮箱就会改成错的，界面上提醒仔细核对。以后接上发信服务改回发确认信。
- **还没有「忘记密码」**：没有发信服务，忘了密码只能等以后接上发信再做（或由 LYC 在后台处理）。
- 门禁放行的邮箱注册时直接标记为已验证（邀请即验证），之后前端调用 `memberships.claimInvites` 按邮箱绑定成员资格。已知风险：没有发信验证，谁先用被邀请的邮箱注册谁就拿到邀请——发出邀请后让对方尽快注册；以后接入发信服务再加邮箱验证。
- 登录成功不代表有权限，权限只看 `memberships`。
- 会话 90 天有效，每天使用会自动续期（`session.expiresIn` / `updateAge`），手机 PWA 上基本不用重新登录。
- **API token（MCP 用）**：`npx convex run --prod apiTokens:issue '{"email":"…","name":"…"}'` 签发，明文只显示一次，库里只存 SHA-256。HTTP action 里用 `lib/access.ts` 的 `getViewerFromApiToken` 解析成与网页登录相同的 `Viewer`，之后照常走 `assertNode` / `assertWorkspace`，token 的权限与本人完全相同。

## 中英双语（LYC 的需求，2026-11-25）

- **App**：界面有中文和英文，右上角切换；第一次跟随浏览器语言，之后记在账号上（`convex/prefs.ts`）。只翻译界面，不翻译用户写的内容。
- **所有界面文字必须用 Lingui**（`<Trans>` 或 `` t`…` ``，从 `@lingui/react/macro` / `@lingui/core/macro` 导入），不能写死在 JSX 里。中文是源语言。加了文字后运行 `npm run i18n:extract`，在 `src/locales/en/messages.po` 补英文。CI 的 `i18n:check` 和 `tests/i18n.test.ts` 会拦住没更新或漏翻的 PR。
- 后端只返回错误码（`ConvexError({ code })`），给人看的话由前端按语言显示。
- **仓库文档双语**：README（英文是 `README.md`，中文是 `README.zh-CN.md`）、CLAUDE（`CLAUDE.md` / `CLAUDE.en.md`）、DESIGN（`DESIGN.md` / `DESIGN.en.md`）、决策记录（`*.md` / `*.en.md`）都有两版，**改一版时同一个 PR 里同步改另一版**。本文件以中文版为准，两版不一致时按中文；顶部的英文概要也要随之更新。
- 代码注释暂时保持中文。

## PWA（2026-12-01）

- 可以「添加到主屏幕」（iPhone：Safari 分享 → 添加到主屏幕；安卓：安装应用），全屏打开。产品名 **TaskTree**（主屏幕、浏览器标签、登录页、MCP 服务器名、导出的 .ics，中英文都不翻译；2026-12-04 前叫 LifeOS，本机存的设置 `lifeos.*` 第一次打开时自动改成 `tasktree.*`，见 `src/lib/storageMigration.ts`）。图标是「节点树」：一个蓝色节点分出三个子节点，对应「一切都是节点」（LYC 2026-12-01 从 4 个方案里选的，`public/pwa-*.png`）。配置在 `vite.config.ts` 的 `VitePWA`，iPhone 用的 meta 在 `index.html`。
- Service worker 只缓存前端自己的文件（应用外壳预缓存，字体用到哪片缓存哪片）；Convex 的请求一律不缓存。
- **自动更新（LYC 2026-12-04）**：PWA 用 prompt 模式（`vite.config.ts` 的 `registerType: "prompt"`）：部署后新版本在后台下载好先等着，什么时候换上由 `src/features/offline/UpdatePrompt.tsx` 决定，不会在打字时突然刷新：刚打开 / 从后台切回来 30 秒内、还没点过没打过字就直接换上（Mac 程序坞、iPhone 主屏幕上的 app 打开就是最新版，不用重装）；用着用着发现有新版本，底部提示「有新版本 · 刷新」，不点的话切到别的 app（页面藏到后台）时自动换上（正在输入时不换）。「⋯」菜单里有「检查更新」，旁边显示这一版的发布时间（打包时写进 `__BUILD_TIME__`，`src/lib/appUpdate.ts`）。app 一直开着时每 30 分钟、从后台切回来时问一次有没有新版本。只 push 不会更新网站，要部署前端（见「开发」）。
- **手机适配（LYC 2026-12-04）**：窄屏（< 640px）边距、顶部留白都小一些；任务表的视图标签一行横着滑，这个视图的操作（撤销、子任务）和空间筛选放到视图标签横线下面靠右（宽屏上和标签在同一行右边，标签多了不换行、横着滑，右边缘淡出，横线紧贴标签），标题列最多占屏幕 55%（后面的负责人、状态露出来，横着滑看更多）；右侧抽屉占满整屏（左边缘不能拖；像 iPhone 的弹出页，内容在最上面时往下滑就关掉，也可以点右上角关闭；`ResizableDrawer` 的 `useSwipeDownToClose`）；图的工具栏只显示图标。**左右滑切换视图（LYC 2026-12-07）**：手机上在任务表的内容区左右滑一下 = 切到旁边的视图标签（手指往左 = 下一个，到头了不循环），视图标签那一行跟着滚到选中的标签，内容从滑的方向进来一点（180ms）；手指下面的表格还能往那个方向横着滚时先滚表格，滚到头了再滑才切换（触摸设备上表格的滚动区不撑满剩下的高度，表格下面的空白里滑总是切换）；在输入框、拖动柄（`touch-none`）、`data-no-swipe` / `data-no-tab-swipe` 里开始的不算；详情抽屉、编辑视图、勾选工具条开着时不切换（`src/lib/useSwipeNav.ts`，`tests/swipeNav.test.ts`）。触摸设备（`index.css` 的 `touch` 变体 / `src/lib/touch.ts`，条件是 `(hover: none) and (pointer: coarse)`）：点任务标题打开详情（不直接弹键盘，在详情里改标题）；输入框统一 16px（iPhone 上小于 16px 一点进去整页会放大）；没有悬停，所以悬停才出现的按钮要么一直显示（大纲有子项的折叠箭头），要么在正在编辑的那一行显示（大纲的「⋯」）；不显示快捷键按钮。
- 离线能看最近数据：在线时今日视图和任务表把最近一次的数据存进本机 localStorage（`src/lib/offlineSnapshot.ts`），没网时 `App.tsx` 直接显示 `OfflineApp`（只读，顶部提示数据是哪个时间的）。退出登录时清掉快照。离线时能写长笔记（见「长笔记」）和改任务字段（见「搜索、离线改字段、删除空间、日历」），新建、移动、连线要联网。
- **秒开（LYC 2026-12-08，目标是像 Apple Notes 一样丝滑）**：打开 App 不等网络。① 每个 query 最近一次的结果存在这台设备的 IndexedDB（`src/lib/queryCache.ts`），启动时渲染前读进内存，`src/lib/useQuery.ts` 的 `useQuery` 在服务器结果回来前先返回它，回来了再换上；**前端一律从 `@/lib/useQuery` 导入 useQuery**（ESLint 拦直接从 `convex/react` 导入）。搜索结果不存。缓存按账号分开（`CacheOwner` 用服务器返回的 `viewer.me` 认人，换账号就清），退出登录时清掉（`clearSnapshot`），退出后到下一个账号确认之前不收新结果（`tests/queryCache.test.ts`）。② 登录不再挡着：`src/lib/ConvexAuth.tsx` 替代 `ConvexBetterAuthProvider`，设备上存着会话 cookie 就先当作已登录直接显示 App，get-session 在后台确认，失效了才回登录页；Convex 的 JWT（约 15 分钟）也存一份，没过期就直接用。服务器确认前发的请求由 Convex 客户端排队，拿到通行证后才发；一打开就要写数据的（认领邀请、交离线改动）等服务器确认后才挂上（`App.tsx` 的 `ConfirmedOnly`）。
- **修改立刻生效（LYC 2026-12-08，像 Apple Notes）**：改字段、新建、缩进 / 移动、删除、撤销、加 / 删连线、发 / 删评论都先在界面上生效，服务器在后台确认，不等网络。① **前端一律从 `@/lib/useMutation` 导入 useMutation**（ESLint 拦直接从 `convex/react` 导入）：写法和 Convex 一样（`.withOptimisticUpdate`），但乐观更新放进 `src/lib/pending.ts`，套在服务器的值或本机缓存上，所以刚打开、还没连上服务器时也生效；mutation 在服务器结果反映到 query 之后才 resolve，那时去掉乐观更新，不闪。`.fire(args)` = 不等结果，失败了界面退回去、屏幕上方提示（`BackgroundErrors`）。② **新建用临时 id**（`src/lib/tempIds.ts`，`.withTempId`）：立刻返回临时 id，界面先显示；之后对它的修改（打字、Tab 缩进、删除）先显示，发给服务器前等真 id（`resolveArgs`）。换成真 id 时 React key 用 `stableKey` 保持不变，正在打字的输入框不重新挂载、光标不跳；选中 / 聚焦按 `canonical` 比较。③ 节点操作的乐观更新是纯函数（`src/lib/nodeOps.ts`，规则和 `convex/nodes.ts` 一致，`tests/nodeOps.test.ts`），`src/lib/nodeActions.ts` 一次同时改大纲和任务表两份数据。以后新增修改入口都要带乐观更新。还没做：关掉 App 时还没发出去的修改会丢（Convex 客户端只在内存里排队）。

## 设计规则（硬性）

- **所有前端改动必须遵守 [DESIGN.md](./DESIGN.md)。**
- 每次前端改动的 PR 都要附截图（浅色 + 深色）。
- 只能用 `src/index.css` 里 `@theme` 定义的 design tokens，不写死颜色、间距、圆角、阴影。
- **中文输入法的回车（LYC 2026-12-08，硬性，这个问题出现过好几次）**：用中文输入法打字时按回车是确认输入法里的英文 / 选字，不能被当成「提交 / 新建 / 保存」。**判断回车一律用 `src/lib/keys.ts` 的 `isEnterKey(e)`**（要整段跳过输入法按键用 `isImeComposing(e)`），不能直接写 `e.key === "Enter"`：只看 `isComposing` 不够，Safari（含 Mac / iPhone 上的 PWA）确认选字那次回车的 `isComposing` 已经是 false、`keyCode` 是 229。ESLint（`no-restricted-syntax`）和 `tests/imeEnter.test.ts` 会拦住直接比较 `"Enter"` 的代码。**全站兜底（2026-12-09，笔记编辑器里又出现过：BlockNote 底下的 ProseMirror 1.44 在 Safari 里把这次回车当成换行）**：`main.tsx` 一启动就调 `installImeEnterGuard()`，在 window 的捕获阶段把输入法的回车和 Esc 拦下（只停止传播、不 preventDefault，输入法照常上屏），紧跟着的表单隐式提交也拦下；所以第三方编辑器、以后新加的任何输入框都收不到这次按键（`tests/imeGuard.test.ts`）。

## 开发

### 先记住：用的人大多在用中文输入法（LYC 2026-12-09，硬性）

LYC 和 cxuq 平时都用中文输入法打字（Mac 上的 Safari / PWA、iPhone 的 PWA 居多）。写任何和键盘、输入有关的代码时都默认「对方正在用输入法」：

- 输入法选字期间（`isComposing`，或 Safari 里 `keyCode === 229`）按下的回车、Esc、方向键、Tab、退格都是输入法自己的，不能触发我们的操作（提交、新建、换行、关闭、移动选中项、缩进……）。判断一律用 `src/lib/keys.ts` 的 `isEnterKey` / `isImeComposing`，规则和全站兜底见「设计规则」里的「中文输入法的回车」。
- 新加输入框、快捷键、第三方编辑器（BlockNote 这类）时，都要想一遍：「打了几个拼音 / 英文字母，按回车上屏」会发生什么。只在 Chrome 里试不够，Safari 的行为不一样。
- 测试里用 `keyCode: 229`、`isComposing: false` 的回车模拟 Safari（参考 `tests/imeEnter.test.ts`、`tests/imeGuard.test.ts`）；改完让 LYC 在真机上用输入法试一下，模拟替代不了真输入法。

### 数据库：本地和正式站共用一个（LYC 2026-12-01）

和 ikon-app 一样，**只有一个数据库：Convex 正式部署 `little-dragon-391`**。正式站（https://taskmanagementconsole.lucas-yu-chen.workers.dev）和本地 `npm run dev` 都连它，本地看到、改动的都是真实数据。旧的 dev 部署 `proper-hawk-984` 不再使用。

- 前端连哪个库只看 `.env.local` 的 `VITE_CONVEX_URL` / `VITE_CONVEX_SITE_URL`（见 `.env.example`）。
- 改后端（`convex/` 下的代码）：`npm run deploy:backend`（= `npx convex deploy`），**直接上正式部署**。部署前先跑 typecheck / lint / test；改 schema 只做向后兼容的改动（加可选字段、加表），删字段要先迁移数据。
- 自动化测试不碰数据库：`npm test` 用 convex-test 的内存数据库。
- 本地能登录正式后端，是因为正式部署设了 `TRUSTED_ORIGINS=http://localhost:5173,http://localhost:5174`（`convex/auth.ts`）。
- 命令行查数据、跑函数一律加 `--prod`（`npx convex run --prod …`、`npx convex data --prod …`）；不加会连到废弃的 dev 部署。
- 前端上线：`VITE_CONVEX_URL=… VITE_CONVEX_SITE_URL=… npm run build && npx wrangler deploy`（Cloudflare Workers Builds 还没接上，合并到 main 不会自动部署）。

```bash
npm install
npm run dev             # 只起前端，连正式数据库
npm run deploy:backend  # 后端代码上正式部署
npm run codegen         # 只重新生成 convex/_generated，不部署
npm run typecheck       # tsc -b && tsc -p convex
npm run lint
npm test                # vitest + convex-test，不需要真实部署
```

- `convex/_generated/` 要提交进仓库（CI 的类型检查需要它）。改了 `convex/` 下的模块后运行 `npm run codegen`，差异直接提交。
- 测试文件放在根目录 `tests/`，不要放进 `convex/`（`convex/` 下的文件都会被部署）。

### Convex MCP 服务器

查数据、看表结构、看日志、调试函数都通过 Convex 的 MCP 服务器来做，不要另写临时脚本。

- 仓库根目录的 `.mcp.json` 已配置好（Claude Code 打开本仓库时会提示启用）：

  ```json
  { "mcpServers": { "convex": { "command": "npx", "args": ["convex", "mcp", "start", "--project-dir", "."] } } }
  ```

- MCP 默认连 `.env.local` 里 `CONVEX_DEPLOYMENT` 指的旧 dev 部署，那里的数据不再更新（共用数据库之后）。要让 MCP 读正式数据，由 LYC 自己决定是否在 `.mcp.json` 的 args 里加 `--prod --cautiously-allow-production-pii`（只读）；Claude 不自己改这个权限。
- 不要加 `--dangerously-enable-production-deployments`。要写正式数据（例如重新导入 Notion）用命令行 `npx convex run --prod …`，并且只在 LYC 明确要求时做。
- 常用工具：`status`（当前部署）、`tables`（表结构）、`data`（分页读表）、`runOneoffQuery`（只读临时查询）、`functionSpec`（函数签名）、`run`（调用函数）、`logs`（日志）。
- 其他 MCP 客户端（如 Claude Desktop、Cursor）用同样的 command 和 args 配置即可。

## 工作流程

- 分阶段交付，每个阶段 LYC 验收后才进入下一阶段。计划文档：https://claude.ai/artifact/7jp1Tg8Gxt1GqqbCWaWtYP
- 每个改动走分支 + PR，CI（typecheck、lint、test）全绿才合并。
- **PR 和 CI 额度（LYC 2026-12-01，硬性）**：GitHub Actions 额度有限，上个月就很快用完过。
  - **LYC 没让开 PR 就不能开 PR**。做完的改动先在本地分支提交，告诉 LYC，等他说开再开。也不要自己 push 触发 CI。
  - 一连串小改动（像这次的导出 / 变更记录 / PWA / 删除选项 / 命名视图）**合成一个 PR，CI 只跑一次**，不要每项各开一个 PR。
  - 推送前先在本地跑完 typecheck / lint / test / build，全绿了一次推上去；不要推了再修、修了再推，每推一次 CI 就跑一次。
  - CI 只在 PR 上跑（`ci.yml` 不在合并到 main 后再跑一遍），同一个 PR 新推送会取消还没跑完的旧一轮。
- 数据从第一天起可以完整导出 JSON：首页「导出 JSON」按钮（`convex/exportData.ts`，2026-12-01 起），格式见 `docs/export-format.md`。

## 关键决定

| 日期 | 决定 | 理由 |
| --- | --- | --- |
| 2026-11-25 | 统一节点树，层级不写死 | 人生愿景到最小要点用同一套结构，类型可随时改 |
| 2026-11-25 | 登录用 Better Auth（`@convex-dev/better-auth`）而非 Clerk，不再考虑回退 Clerk | LYC 和 cxuq 平时都用 VPN，Clerk 的风控会拦截 VPN 登录；cxuq 在中国，不能依赖第三方登录服务。另外用户数据留在自己的 Convex，不绑定 SaaS |
| 2026-11-25 | 第一版只开邮箱 + 密码；Google / GitHub 以后作为可选再加 | 同上：不依赖第三方登录服务，国内和 VPN 下都能用 |
| 2026-11-25 | 不公开注册，只有 LYC 能邀请；会话 90 天滚动续期 | 这是自用 + 小团队系统；手机 PWA 上不想频繁重新登录 |
| 2026-11-25 | 为 MCP 预留 API token 认证（`apiTokens` 表，只存哈希） | 阶段 4 的 MCP 客户端不走浏览器会话；token 解析成同一个 Viewer，权限规则只有一套 |
| 2026-11-25 | 权限按工作区沿树继承 + 挂载规则 | 见「权限规则」 |
| 2026-11-25 | 增加 `path` 字段、`nodeLayouts` 表、软删除、`rollup` 缓存 | 子树查询需要可索引的路径；三张图坐标各自独立；删除可恢复；汇总读取不遍历整棵树 |
| 2026-11-25 | 大纲自研、长笔记用 BlockNote | 每个要点都是真正的节点，才能升级成任务、连线、按节点判权限 |
| 2026-12-02 | BlockNote 用 Ariakit 皮肤（`@blocknote/ariakit`），不用 shadcn / Mantine 皮肤 | shadcn 皮肤要求全站加一套 shadcn 语义色（还和我们的 `accent` 撞名），Mantine 要多带一个 UI 库；Ariakit 只靠 CSS 变量和少量覆盖就能全部映射到 design tokens |
| 2026-11-25 | 甘特图自绘（2026-12-03 第一版用 div + SVG，没引入 visx） | 与 React Flow 共用设计 token，完全可定制；条的拖动用普通 div 更简单 |
| 2026-11-25 | 任务视图默认跨空间合并（像 Notion Tasks），按成员资格自动过滤 | LYC 要在一个地方看私人 + 工作的全部任务；cxuq 只看 LYC 允许的公司任务。只有一套权限规则，不为合并视图另开口子 |
| 2026-11-25 | 加多维表格视图（表格 / 看板 / 时间线 + 保存视图），对齐 LYC 的 Notion Tasks | LYC 现在就是这样管项目的；同一份节点数据换视图，不另建表，权限规则不变 |
| 2026-11-25 | 界面中英双语（Lingui），仓库文档中英两版（含完整英文版 CLAUDE.en.md） | LYC 希望以后看这个项目的人也有英文可看；见 `docs/decisions/0003-bilingual.md` |
| 2026-12-01 | 本地和正式站共用一个数据库（Convex 正式部署），不再用 dev 部署 | LYC 决定，和 ikon-app 一样：测试时直接看真实数据，不用同步两份。代价是本地改动就是改真数据、后端改动直接上线，所以自动化测试只用内存数据库，写正式数据只在 LYC 明确要求时做 |
| 2026-11-25 | 前端部署用 Cloudflare，不用 Vercel | LYC 决定。前端是纯静态 SPA，用 Workers 静态资源托管即可；后端不动，仍在 Convex |

更详细的理由见 `docs/decisions/`。

## TODO / 待试验

新的待办和想试的东西都记在这里。

### 愿景画面：做到之后的具体结果 + AI 配图（LYC 2026-11-25）

- 状态：待办，等主界面（大纲、今日视图、表格）可用之后再做。
- 想法：给节点加一个「愿景」标签 / 字段，写下做到之后能看到的具体结果。例：「打好高尔夫」→「去 17 Mile Drive（圆石滩）那个以前特别喜欢的球场打一场」。目标越具象，做事越有动力。
- 可以让 AI 按这段描述出图，当成这个节点（及其下面的任务）的背景 / 封面。在大纲放大到这一项、项目页、今日视图里都能看到。
- 待定：
  - 和现有 `type = vision` 的关系。倾向做成任何节点都能加的「愿景画面」字段，不限类型。
  - 出图用哪个模型、图存哪里（Convex 文件存储）。
  - 私人节点的图和描述同样只有本人可见，走同一套权限规则，并在 `personalIsolation` 加用例。
  - 背景图怎么放才不影响阅读（DESIGN.md 内容优先）。

### 设计工具对比实验（待 LYC 接上 Figma MCP 和 v0 后执行）

- 状态：待办。前提未满足前，所有视图先用方案 1。
- 目标：找到最能做出高级感的设计工作流。
- 时机：设计系统（DESIGN.md）定下来之后。
- 方法：同一个「今日视图」，按 DESIGN.md 分别出三版：
  1. Cowork / Claude Code 按 DESIGN.md 直接实现
  2. Figma Make 生成设计，再通过 Figma MCP 读取设计稿转成代码
  3. Vercel v0 生成（React + shadcn + Tailwind，与本项目技术栈一致，代码可直接复用）
- 三版截图并排对比，由 LYC 挑方向；把胜出的设计语言反写进 DESIGN.md，再统一推广到全站。
- 前提：LYC 先接好 Figma MCP 和 v0。
