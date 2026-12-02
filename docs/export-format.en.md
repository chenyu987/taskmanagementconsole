# Export format (Export JSON)

**English** · [中文](./export-format.md) (both versions kept in sync)

"Export JSON" at the top right of the home page downloads `life-os-export-YYYY-MM-DD.json`: **everything the signed-in account can see** (`all` in `convex/exportData.ts`). cxuq's export contains only EverHarvest; `tests/personalIsolation.test.ts` covers this. Nodes in the trash are not exported.

## Version

| Field | Value |
| --- | --- |
| `format` | `"taskmanagementconsole-export"` |
| `version` | `1` (bumped on incompatible field changes, with a note below) |

## Structure

```jsonc
{
  "format": "taskmanagementconsole-export",
  "version": 1,
  "exportedAt": 1796120000000,      // milliseconds
  "exportedBy": "<user id>",
  "workspaces": [{ "_id", "name", "rootNodeId", "createdAt",
                   "members": [{ "userId" /* null if not signed up */, "email", "name", "role" }] }],
  "nodes":      [{ "_id", "workspaceId", "parentId", "sortKey", "title", "type", "status", "assigneeId",
                   "priority", "startDate", "dueDate", "estimatedHours", "actualHours",
                   "startedAt", "completedAt", "notes", "noteText", "noteDoc", "collapsed", "notionPageId", "areaIds",
                   "createdAt", "updatedAt" }],
  "links":      [{ "_id", "fromId", "toId", "kind" /* depends_on | serves */, "createdAt" }],
  "layouts":    [{ "nodeId", "view" /* mindmap | tree | deps */, "x", "y" }],
  "comments":   [{ "_id", "nodeId", "authorId", "body", "createdAt" }],
  "activity":   [{ "_id", "workspaceId", "nodeId", "actorId", "actorKind", "action", "changes", "at" }]
}
```

- **Tree**: expressed by `parentId` + `sortKey` (sibling order key). `ancestorIds` / `path` / `depth` / `rollup` are derived fields that can be recomputed, so they aren't exported. A parent the reader can't see becomes `parentId: null` (e.g. the EverHarvest root in cxuq's export).
- **Assignee**: `assigneeId` is a member's user id, `"ai"`, or `invite:<email>` (invited, not signed up yet); match it against `workspaces[].members`.
- **Dates**: `startDate` / `dueDate` are `"YYYY-MM-DD"`; all other times are millisecond timestamps. Missing values are always `null`.
- **Long notes**: `noteText` is plain text; `noteDoc` is the full content (BlockNote's ProseMirror JSON, with headings, lists and formatting), `null` when there is no note.
- **Links**: exported only when both ends are visible.

## Full backup (LYC only)

The in-app export only holds what you can see. For a snapshot of the whole database use the Convex CLI, saved to the local `backups/` folder (already in `.gitignore`):

```bash
npx convex export --prod --path backups/
```

## Version history

- **1** (2026-12-01): first version.
