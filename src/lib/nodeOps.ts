import { generateKeyBetween, generateNKeysBetween } from "fractional-indexing";

/**
 * 节点的新建、移动、删除、恢复、连线在界面上的「先改了再说」版本（乐观更新的纯函数，tests/nodeOps.test.ts）。
 * 规则和服务器（convex/nodes.ts、convex/links.ts）一致，服务器确认后以服务器的结果为准。
 * 都是纯函数：每次重新显示都会重新套一遍，不能有副作用。
 */

// ───────────────────────────── 大纲（nodes.outline） ─────────────────────────────

export type ONode = {
  _id: string;
  parentId?: string;
  sortKey: string;
  workspaceId: string;
  title: string;
  type: string;
  ancestorIds?: string[];
  path?: string;
  depth?: number;
  [k: string]: unknown;
};
export type Outline<N extends ONode = ONode> = { rootIds: string[]; nodes: N[] };

const byKey = (a: { sortKey: string }, b: { sortKey: string }) => (a.sortKey < b.sortKey ? -1 : a.sortKey > b.sortKey ? 1 : 0);

function childrenOf<N extends ONode>(nodes: readonly N[], parentId: string, exclude?: string) {
  return nodes.filter((n) => n.parentId === parentId && n._id !== exclude).sort(byKey);
}

/** 和服务器的 sortKeyAt 一样：afterId 省略 = 最后，null = 最前，id = 紧跟在它后面 */
export function sortKeyAmong(siblings: readonly { _id: string; sortKey: string }[], afterId: string | null | undefined): string {
  let before: string | null;
  let after: string | null;
  if (afterId === undefined) {
    before = siblings.at(-1)?.sortKey ?? null;
    after = null;
  } else if (afterId === null) {
    before = null;
    after = siblings[0]?.sortKey ?? null;
  } else {
    const i = siblings.findIndex((n) => n._id === afterId);
    if (i < 0) return generateKeyBetween(siblings.at(-1)?.sortKey ?? null, null);
    before = siblings[i].sortKey;
    after = siblings[i + 1]?.sortKey ?? null;
  }
  try {
    return generateKeyBetween(before, after);
  } catch {
    return generateKeyBetween(before, null);
  }
}

/** 把 id 这一枝挂到 parent 下：改写自己和子孙的 ancestorIds / path / depth */
function reposition<N extends ONode>(nodes: N[], id: string, parent: N, patch: Partial<N>): N[] {
  const kids = new Map<string, string[]>();
  for (const n of nodes) if (n.parentId) kids.set(n.parentId, [...(kids.get(n.parentId) ?? []), n._id]);
  const pos = new Map<string, { ancestorIds: string[]; path: string; depth: number }>();
  const walk = (nid: string, p: { ancestorIds?: string[]; path?: string; depth?: number; _id: string }) => {
    const me = { ancestorIds: [...(p.ancestorIds ?? []), p._id], path: `${p.path ?? ""}${nid}/`, depth: (p.depth ?? 0) + 1 };
    pos.set(nid, me);
    for (const k of kids.get(nid) ?? []) walk(k, { _id: nid, ...me });
  };
  walk(id, parent);
  return nodes.map((n) => {
    const p = pos.get(n._id);
    if (!p) return n;
    return { ...n, ...p, ...(n._id === id ? { parentId: parent._id, ...patch } : {}) };
  });
}

export function outlineCreate<N extends ONode>(
  data: Outline<N> | undefined,
  a: { id: string; parentId: string; afterId?: string | null; title?: string; type?: string; now: number },
): Outline<N> | undefined {
  if (!data) return data;
  const parent = data.nodes.find((n) => n._id === a.parentId);
  if (!parent || data.nodes.some((n) => n._id === a.id)) return data;
  const node = {
    _id: a.id,
    _creationTime: a.now,
    title: a.title ?? "",
    type: a.type ?? "bullet",
    parentId: parent._id,
    workspaceId: parent.workspaceId,
    ancestorIds: [...(parent.ancestorIds ?? []), parent._id],
    path: `${parent.path ?? ""}${a.id}/`,
    depth: (parent.depth ?? 0) + 1,
    sortKey: sortKeyAmong(childrenOf(data.nodes, parent._id), a.afterId),
    createdAt: a.now,
    updatedAt: a.now,
    hasNote: false,
  } as unknown as N;
  return { ...data, nodes: [...data.nodes, node] };
}

export function outlineMove<N extends ONode>(
  data: Outline<N> | undefined,
  a: { nodeId: string; parentId: string; afterId?: string | null },
): Outline<N> | undefined {
  if (!data) return data;
  const node = data.nodes.find((n) => n._id === a.nodeId);
  const parent = data.nodes.find((n) => n._id === a.parentId);
  if (!node || !parent || parent.workspaceId !== node.workspaceId) return data;
  // 不能挂到自己的子孙下面（服务器会拒绝 INVALID_MOVE）
  for (let p: N | undefined = parent; p; p = data.nodes.find((n) => n._id === p!.parentId)) if (p._id === node._id) return data;
  const sortKey = sortKeyAmong(childrenOf(data.nodes, parent._id, node._id), a.afterId);
  return { ...data, nodes: reposition(data.nodes, node._id, parent, { sortKey } as Partial<N>) };
}

/** 这一枝的全部节点（自己 + 子孙） */
export function subtreeIds(nodes: readonly { _id: string; parentId?: string }[], id: string): Set<string> {
  const out = new Set([id]);
  let grew = true;
  while (grew) {
    grew = false;
    for (const n of nodes) if (n.parentId && out.has(n.parentId) && !out.has(n._id)) {
      out.add(n._id);
      grew = true;
    }
  }
  return out;
}

export function outlineRemove<N extends ONode>(
  data: Outline<N> | undefined,
  a: { nodeId: string; children?: "delete" | "lift" },
): Outline<N> | undefined {
  if (!data) return data;
  const node = data.nodes.find((n) => n._id === a.nodeId);
  if (!node) return data;
  if (a.children === "lift" && node.parentId) {
    const parent = data.nodes.find((n) => n._id === node.parentId);
    if (!parent) return data;
    const kids = childrenOf(data.nodes, node._id);
    const sibs = childrenOf(data.nodes, parent._id);
    const next = sibs[sibs.findIndex((s) => s._id === node._id) + 1];
    let keys: string[];
    try {
      keys = generateNKeysBetween(node.sortKey, next?.sortKey ?? null, kids.length);
    } catch {
      keys = generateNKeysBetween(node.sortKey, null, kids.length);
    }
    let nodes = data.nodes;
    kids.forEach((k, i) => {
      nodes = reposition(nodes, k._id, parent, { sortKey: keys[i] } as Partial<N>);
    });
    return { ...data, nodes: nodes.filter((n) => n._id !== node._id) };
  }
  const gone = subtreeIds(data.nodes, node._id);
  return { ...data, nodes: data.nodes.filter((n) => !gone.has(n._id)) };
}

/** 撤销删除：把删除前记下的节点放回去（已经在的不重复放） */
export function outlineRestore<N extends ONode>(data: Outline<N> | undefined, removed: readonly N[]): Outline<N> | undefined {
  if (!data || removed.length === 0) return data;
  const have = new Set(data.nodes.map((n) => n._id));
  const back = removed.filter((n) => !have.has(n._id));
  return back.length ? { ...data, nodes: [...data.nodes, ...back] } : data;
}

// ───────────────────────────── 任务表（tasks.list） ─────────────────────────────

type Ref = { linkId?: string; _id: string; title: string; status?: string };
type TreeRef = { _id: string; title: string; type: string; status?: string; linkId?: string };
export type TRow = {
  _id: string;
  parentId?: string;
  title: string;
  type: string;
  status?: string;
  depth: number;
  parent: TreeRef | null;
  children: TreeRef[];
  alsoParents?: TreeRef[];
  alsoChildren?: TreeRef[];
  dependsOn: Ref[];
  blocking: Ref[];
  openDeps: number;
};

const isOpen = (r: { status?: string }) => r.status !== "done" && r.status !== "cancelled";

/** 删除一个任务（连同子孙）：这些行不见了，别的行里指向它们的引用也去掉 */
export function tasksRemove<R extends TRow>(rows: R[] | undefined, nodeId: string): R[] | undefined {
  if (!rows || !rows.some((r) => r._id === nodeId)) return rows;
  const gone = subtreeIds(rows, nodeId);
  const keep = <T extends { _id: string }>(list: T[] | undefined) => list?.filter((x) => !gone.has(x._id));
  return rows
    .filter((r) => !gone.has(r._id))
    .map((r) => {
      const dependsOn = keep(r.dependsOn)!;
      return {
        ...r,
        children: keep(r.children)!,
        alsoParents: keep(r.alsoParents),
        alsoChildren: keep(r.alsoChildren),
        dependsOn,
        blocking: keep(r.blocking)!,
        openDeps: dependsOn.filter(isOpen).length,
      };
    });
}

/** 撤销删除：把删除前的行放回去 */
export function tasksRestore<R extends TRow>(rows: R[] | undefined, removed: readonly R[]): R[] | undefined {
  if (!rows || removed.length === 0) return rows;
  const have = new Set(rows.map((r) => r._id));
  const back = removed.filter((r) => !have.has(r._id));
  if (!back.length) return rows;
  return [
    ...rows.map((r) => {
      const kids = back.filter((b) => b.parentId === r._id);
      return kids.length
        ? { ...r, children: [...r.children, ...kids.map((k) => ({ _id: k._id, title: k.title, type: k.type, status: k.status }))] }
        : r;
    }),
    ...back,
  ];
}

/** 换上一层（主上一层）：parent / children / 层级跟着改；parent 的标题从任务表或大纲里找 */
export function tasksMove<R extends TRow>(
  rows: R[] | undefined,
  a: { nodeId: string; parentId: string },
  parentInfo?: { title: string; type: string; status?: string; depth?: number },
): R[] | undefined {
  if (!rows) return rows;
  const row = rows.find((r) => r._id === a.nodeId);
  if (!row || row.parentId === a.parentId) return rows;
  const pRow = rows.find((r) => r._id === a.parentId);
  const info = pRow ?? parentInfo;
  if (!info) return rows;
  const pDepth = pRow ? pRow.depth : (parentInfo?.depth ?? row.depth - 1);
  const delta = pDepth + 1 - row.depth;
  const branch = subtreeIds(rows, row._id);
  const ref = { _id: row._id, title: row.title, type: row.type, status: row.status };
  return rows.map((r) => {
    let next = r;
    if (branch.has(r._id) && delta) next = { ...next, depth: r.depth + delta };
    if (r._id === row._id) {
      next = { ...next, parentId: a.parentId, parent: { _id: a.parentId, title: info.title, type: info.type, status: info.status } };
    }
    if (r._id === row.parentId) next = { ...next, children: next.children.filter((c) => c._id !== row._id) };
    if (r._id === a.parentId) next = { ...next, children: [...next.children.filter((c) => c._id !== row._id), ref] };
    return next;
  });
}

/** 加依赖：from 依赖 to（to 先做） */
export function tasksAddDependency<R extends TRow>(rows: R[] | undefined, a: { fromId: string; toId: string; linkId: string }): R[] | undefined {
  if (!rows) return rows;
  const from = rows.find((r) => r._id === a.fromId);
  const to = rows.find((r) => r._id === a.toId);
  if (!from || !to || from.dependsOn.some((d) => d._id === to._id)) return rows;
  return rows.map((r) => {
    if (r._id === from._id) {
      const dependsOn = [...r.dependsOn, { linkId: a.linkId, _id: to._id, title: to.title, status: to.status }];
      return { ...r, dependsOn, openDeps: dependsOn.filter(isOpen).length };
    }
    if (r._id === to._id) return { ...r, blocking: [...r.blocking, { linkId: a.linkId, _id: from._id, title: from.title, status: from.status }] };
    return r;
  });
}

/** 加「同时服务于」：from 也是 to 的上一层 */
export function tasksAddServes<R extends TRow>(rows: R[] | undefined, a: { fromId: string; toId: string; linkId: string }): R[] | undefined {
  if (!rows) return rows;
  const from = rows.find((r) => r._id === a.fromId);
  const to = rows.find((r) => r._id === a.toId);
  if (!from || !to || (from.alsoChildren ?? []).some((d) => d._id === to._id)) return rows;
  const ref = (r: R) => ({ _id: r._id, title: r.title, type: r.type, status: r.status, linkId: a.linkId });
  return rows.map((r) => {
    if (r._id === from._id) return { ...r, alsoChildren: [...(r.alsoChildren ?? []), ref(to)] };
    if (r._id === to._id) return { ...r, alsoParents: [...(r.alsoParents ?? []), ref(from)] };
    return r;
  });
}

/** 删连线（依赖或「同时服务于」）：两头一起去掉 */
export function tasksRemoveLink<R extends TRow>(rows: R[] | undefined, linkId: string): R[] | undefined {
  if (!rows) return rows;
  const drop = <T extends { linkId?: string }>(list: T[] | undefined) => list?.filter((x) => x.linkId !== linkId);
  return rows.map((r) => {
    const has = [r.dependsOn, r.blocking, r.alsoParents ?? [], r.alsoChildren ?? []].some((l) => l.some((x) => x.linkId === linkId));
    if (!has) return r;
    const dependsOn = drop(r.dependsOn)!;
    return {
      ...r,
      dependsOn,
      blocking: drop(r.blocking)!,
      alsoParents: drop(r.alsoParents),
      alsoChildren: drop(r.alsoChildren),
      openDeps: dependsOn.filter(isOpen).length,
    };
  });
}
