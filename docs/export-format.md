# 导出格式（导出 JSON）

[English](./export-format.en.md) · **中文**（两版同步更新）

右上角「⋯」菜单里的「导出 JSON」下载 `tasktree-export-YYYY-MM-DD.json`，内容是**当前账号能看到的全部数据**（`convex/exportData.ts` 的 `all`）。cxuq 导出时只有 EverHarvest，`tests/personalIsolation.test.ts` 有用例。回收站里的节点不导出。

## 版本

| 字段 | 值 |
| --- | --- |
| `format` | `"taskmanagementconsole-export"` |
| `version` | `1`（字段有不兼容的改动时加一，并在下面记一笔） |

## 结构

```jsonc
{
  "format": "taskmanagementconsole-export",
  "version": 1,
  "exportedAt": 1796120000000,      // 毫秒时间戳
  "exportedBy": "<用户 id>",
  "workspaces": [{ "_id", "name", "rootNodeId", "createdAt",
                   "members": [{ "userId" /* 没注册为 null */, "email", "name", "role" }] }],
  "nodes":      [{ "_id", "workspaceId", "parentId", "sortKey", "title", "type", "status", "assigneeId",
                   "priority", "startDate", "dueDate", "estimatedHours", "actualHours", "logged",
                   "startedAt", "completedAt", "notes", "noteText", "noteDoc", "collapsed", "notionPageId", "areaIds",
                   "props", "createdAt", "updatedAt" }],
  "properties": [{ "_id", "workspaceId", "name", "type", "options", "sortKey", "createdAt", "deletedAt" }],
  "links":      [{ "_id", "fromId", "toId", "kind" /* depends_on | serves */, "createdAt" }],
  "layouts":    [{ "nodeId", "view" /* mindmap | tree | deps */, "x", "y" }],
  "comments":   [{ "_id", "nodeId", "authorId", "body", "createdAt" }],
  "activity":   [{ "_id", "workspaceId", "nodeId", "actorId", "actorKind", "action", "changes", "at" }]
}
```

- **树**：用 `parentId` + `sortKey`（同级排序键）表达。`ancestorIds` / `path` / `depth` / `rollup` 是可以重算的派生字段，不导出。读者看不到的父节点，`parentId` 为 `null`（例如 cxuq 导出里的 EverHarvest 根）。
- **负责人**：`assigneeId` 是成员的用户 id、`"ai"`，或 `invite:<邮箱>`（已邀请、还没注册），对照 `workspaces[].members`。
- **日期**：`startDate` / `dueDate` 是 `"YYYY-MM-DD"`；其余时间都是毫秒时间戳。没有值的字段一律是 `null`。
- **长笔记**：`noteText` 是纯文本；`noteDoc` 是完整内容（BlockNote 的 ProseMirror JSON，标题、列表、格式都在里面），没有笔记时为 `null`。
- **领域**：`areaIds` 是明确设过的领域（多选）；没设过为 `null`，按树上最近的 `type = "area"` 祖先算。读者看不到的领域不导出。
- **自定义属性**：`properties` 是属性定义（每个属于一个空间；`type` 是 text / number / select / multi_select / status / person / date / checkbox / url；`options` 是 `{ id, name, group? }`，状态的 `group` 是 todo / doing / done；删除的属性也导出，带 `deletedAt`）。节点的 `props` 是 `{ 属性 id: 值 }`：文本 / 链接 / 日期（`"YYYY-MM-DD"`）/ 人（用户 id 或 `"ai"`）是字符串，数字是数字，复选框是 `true`，单选 / 状态是选项 id，多选是选项 id 的数组。
- **连线**：两端都可见才导出。

## 全量备份（只有 LYC）

App 内导出只含自己能看到的数据。整个数据库的快照用 Convex 命令行，存到本机 `backups/`（已在 `.gitignore`）：

```bash
npx convex export --prod --path backups/
```

## 版本记录

- **1**（2026-12-01）：第一版。
