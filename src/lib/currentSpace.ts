import { useMemo, useSyncExternalStore } from "react";

/**
 * 当前看哪些空间（LYC 2026-12-03）：今日视图、任务表、思维导图、树状图、大纲、依赖图、变更记录共用一份，
 * 在任何一处勾选了，其他页面打开也只看这几个空间；一个都没勾 = 全部空间。
 * 记在这台设备上（localStorage），只有空间 id，不含内容。读的时候只留还在自己空间列表里的（被移出了就不算）。
 * 旧版本存的是单个 id，读出来当成只勾了这一个。
 */
const KEY = "tasktree.currentSpace";
const listeners = new Set<() => void>();

function read(): string {
  try {
    return localStorage.getItem(KEY) ?? "";
  } catch {
    return "";
  }
}

function parse(raw: string): string[] {
  if (!raw) return [];
  if (!raw.startsWith("[")) return [raw];
  try {
    const v: unknown = JSON.parse(raw);
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
  } catch {
    return [];
  }
}

export function setCurrentSpaces(ids: readonly string[]) {
  try {
    if (ids.length) localStorage.setItem(KEY, JSON.stringify([...new Set(ids)]));
    else localStorage.removeItem(KEY);
  } catch {
    // 无痕模式等存不了：只在这次打开里生效
  }
  for (const l of listeners) l();
}

function subscribe(l: () => void) {
  listeners.add(l);
  const onStorage = (e: StorageEvent) => e.key === KEY && l();
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(l);
    window.removeEventListener("storage", onStorage);
  };
}

/** [勾选的空间 id（只留 workspaces 里有的；空 = 全部空间）, 设置] */
export function useCurrentSpaces(workspaces: readonly { _id: string }[] | undefined): [string[], (ids: readonly string[]) => void] {
  const raw = useSyncExternalStore(subscribe, read, () => "");
  const valid = useMemo(() => parse(raw).filter((id) => workspaces?.some((w) => w._id === id)), [raw, workspaces]);
  return [valid, setCurrentSpaces];
}

/** 这个空间在不在勾选里（没勾 = 全部都在） */
export const inSpaces = (spaces: readonly string[] | null | undefined, workspaceId: string) =>
  !spaces || spaces.length === 0 || spaces.includes(workspaceId);

/**
 * 图和大纲：勾选的空间各自的根，去掉挂在另一个勾选空间下面的（已经画在上面那棵里了）。
 * 返回 null = 没勾（看整棵树）。
 */
export function spaceRoots(
  spaces: readonly string[],
  workspaces: readonly { _id: string; rootNodeId?: string | null }[] | undefined,
  nodes: readonly { _id: string; parentId?: string }[] | undefined,
): string[] | null {
  if (spaces.length === 0 || !workspaces) return null;
  const roots = workspaces.filter((w) => spaces.includes(w._id) && w.rootNodeId).map((w) => w.rootNodeId!);
  const set = new Set(roots);
  const parent = new Map((nodes ?? []).map((n) => [n._id, n.parentId]));
  return roots.filter((r) => {
    for (let p = parent.get(r); p; p = parent.get(p)) if (set.has(p)) return false;
    return true;
  });
}
