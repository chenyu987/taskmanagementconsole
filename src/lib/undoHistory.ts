/**
 * 撤销记录存在这台设备的 localStorage（刷新页面后还能撤销）。只存 24 小时内的、最多 30 笔；
 * 退出登录时和离线快照一起清掉（clearSnapshot 调 clearUndoHistory）。内容由调用方定义，这里只管存取。
 */
const PREFIX = "tasktree.undo:";
export const UNDO_MAX = 30;
export const UNDO_TTL_MS = 24 * 60 * 60 * 1000;

type Stored = { at: number };

export function loadUndoHistory<T extends Stored>(key: string, now = Date.now()): T[] {
  try {
    const raw = localStorage.getItem(PREFIX + key);
    const list: unknown = raw ? JSON.parse(raw) : [];
    if (!Array.isArray(list)) return [];
    return (list as T[]).filter((e) => e && typeof e.at === "number" && now - e.at < UNDO_TTL_MS).slice(-UNDO_MAX);
  } catch {
    return [];
  }
}

export function saveUndoHistory<T extends Stored>(key: string, entries: readonly T[]) {
  try {
    if (entries.length === 0) localStorage.removeItem(PREFIX + key);
    else localStorage.setItem(PREFIX + key, JSON.stringify(entries.slice(-UNDO_MAX)));
  } catch {
    /* 隐私模式或存储满了：只在这次打开期间有效 */
  }
}

export function clearUndoHistory() {
  try {
    for (let i = localStorage.length - 1; i >= 0; i--) {
      const k = localStorage.key(i);
      if (k?.startsWith(PREFIX)) localStorage.removeItem(k);
    }
  } catch {
    /* 同上 */
  }
}
