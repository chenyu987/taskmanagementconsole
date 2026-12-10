import { api } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import {
  outlineCreate,
  outlineMove,
  outlineRemove,
  outlineRestore,
  subtreeIds,
  tasksMove,
  tasksRemove,
  tasksRestore,
  type ONode,
  type TRow,
} from "./nodeOps";
import { currentValue, type LocalStore } from "./pending";
import type { Mutation } from "./useMutation";

/**
 * 大纲、任务表、思维导图共用的「先改了再说」节点操作：一次修改同时改大纲（nodes.outline）和任务表（tasks.list）
 * 两份显示的数据，切页面也一致。纯函数在 nodeOps.ts。
 */

type NodeId = Id<"nodes">;
type OutlineData = NonNullable<ReturnType<typeof readOutline>>;
const readOutline = (store: LocalStore) => store.getQuery(api.nodes.outline, {});

function setOutline(store: LocalStore, next: OutlineData | undefined, cur: OutlineData | undefined) {
  if (next && next !== cur) store.setQuery(api.nodes.outline, {}, next);
}
function setTasks(store: LocalStore, next: unknown, cur: unknown) {
  if (next && next !== cur) store.setQuery(api.tasks.list, {}, next as never);
}

export function createNodeOptimistic(create: Mutation<typeof api.nodes.create>) {
  return create.withTempId((tempId) => (store, args) => {
    const cur = readOutline(store);
    setOutline(
      store,
      outlineCreate(cur as never, {
        id: tempId,
        parentId: args.parentId,
        afterId: args.afterId,
        title: args.title,
        type: args.type,
        // 每次重新套都用同一个时间
        now: createdAt(tempId),
      }) as OutlineData | undefined,
      cur,
    );
  }) as (args: typeof api.nodes.create._args) => NodeId;
}

const times = new Map<string, number>();
function createdAt(tempId: string) {
  if (!times.has(tempId)) times.set(tempId, Date.now());
  return times.get(tempId)!;
}

export const moveUpdater = (store: LocalStore, args: { nodeId: NodeId; parentId: NodeId; afterId?: NodeId | null }) => {
  const o = readOutline(store);
  setOutline(store, outlineMove(o as never, args) as OutlineData | undefined, o);
  const t = store.getQuery(api.tasks.list, {});
  const p = (o?.nodes as ONode[] | undefined)?.find((n) => n._id === args.parentId);
  setTasks(store, tasksMove(t as unknown as TRow[], args, p && { title: p.title, type: p.type, status: p.status as string | undefined, depth: p.depth }), t);
};

export const removeUpdater = (store: LocalStore, args: { nodeId: NodeId; children?: "delete" | "lift" }) => {
  const o = readOutline(store);
  setOutline(store, outlineRemove(o as never, args) as OutlineData | undefined, o);
  const t = store.getQuery(api.tasks.list, {});
  // 任务表里 lift 的子任务换了上一层：交给服务器的结果（少见），这里只把删掉的这一行去掉
  const rows = t as unknown as TRow[] | undefined;
  const next = args.children === "lift" ? rows?.filter((r) => r._id !== args.nodeId) : tasksRemove(rows, args.nodeId);
  setTasks(store, next, t);
};

/** 删除前记下被删的节点 / 行，撤销时先放回去 */
const removedSnapshots = new Map<string, { outline: ONode[]; tasks: TRow[] }>();

export function removeNodeOptimistic(
  remove: Mutation<typeof api.nodes.remove>,
  _restore: Mutation<typeof api.nodes.restore>,
  id: string,
  children?: "delete" | "lift",
): { liftedIds: string[] } {
  const o = currentValue(api.nodes.outline, {}) as { nodes: ONode[] } | undefined;
  const t = currentValue(api.tasks.list, {}) as unknown as TRow[] | undefined;
  const oIds = children === "lift" ? new Set([id]) : subtreeIds(o?.nodes ?? [], id);
  const tIds = children === "lift" ? new Set([id]) : subtreeIds(t ?? [], id);
  removedSnapshots.set(id, {
    outline: (o?.nodes ?? []).filter((n) => oIds.has(n._id)),
    tasks: (t ?? []).filter((r) => tIds.has(r._id)),
  });
  const liftedIds =
    children === "lift"
      ? (o?.nodes ?? []).filter((n) => n.parentId === id).sort((a, b) => (a.sortKey < b.sortKey ? -1 : 1)).map((n) => n._id)
      : [];
  remove.fire({ nodeId: id as NodeId, children });
  return { liftedIds };
}

export function restoreNodeOptimistic(restore: Mutation<typeof api.nodes.restore>, id: string) {
  const snap = removedSnapshots.get(id);
  restore
    .withOptimisticUpdate((store) => {
      if (!snap) return;
      const o = readOutline(store);
      setOutline(store, outlineRestore(o as never, snap.outline) as OutlineData | undefined, o);
      const t = store.getQuery(api.tasks.list, {});
      setTasks(store, tasksRestore(t as unknown as TRow[], snap.tasks), t);
    })
    .fire({ nodeId: id as NodeId });
}
