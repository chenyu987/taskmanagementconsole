import { useSyncExternalStore } from "react";

/**
 * 当前空间（LYC 2026-12-03：进「人生系统」时只看这个空间）：任务表、思维导图、树状图、大纲共用一个，
 * 在任何一处选了，其他页面打开也只看这个空间；null = 全部空间。记在这台设备上（localStorage），只是一个空间 id，不含内容。
 * 读的地方要先确认这个空间还在自己的空间列表里（被移出了就当作全部空间）。
 */
const KEY = "lifeos.currentSpace";
const listeners = new Set<() => void>();

function read(): string | null {
  try {
    return localStorage.getItem(KEY);
  } catch {
    return null;
  }
}

export function setCurrentSpace(id: string | null) {
  try {
    if (id) localStorage.setItem(KEY, id);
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

/** [当前空间 id（不在 workspaces 里就是 null）, 设置] */
export function useCurrentSpace(workspaces: readonly { _id: string }[] | undefined): [string | null, (id: string | null) => void] {
  const raw = useSyncExternalStore(subscribe, read, () => null);
  const valid = raw && workspaces?.some((w) => w._id === raw) ? raw : null;
  return [valid, setCurrentSpace];
}
