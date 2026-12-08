import { clearUndoHistory } from "./undoHistory";
import type { Person, Task } from "@/features/tasks/model";
import type { TodayData } from "@/features/today/TodayView";
import { clearNotes } from "./noteCache";
import { clearEdits } from "./offlineEdits";
import { clearQueryCache } from "./queryCache";

/**
 * 离线快照（PWA）：在线时把今日视图和任务表最近一次的数据存在这台设备的 localStorage，
 * 没网时打开 App 就显示它（只读）。Convex 的实时连接离线时什么都拿不到，所以只能靠这份快照。
 *
 * - 只存当前登录账号自己能看到的数据（就是页面上显示的那份），退出登录时清掉。
 * - 格式变了就改 KEY 的版本号，旧快照自动作废。
 */
const KEY = "offline-snapshot:v1";

export type Workspace = { _id: string; name: string; rootNodeId?: string; role?: string };

export type Snapshot = {
  userId: string;
  savedAt: number;
  workspaces: Workspace[];
  people: Person[];
  /** 今日视图的数据和它对应的日期（YYYY-MM-DD） */
  today?: { date: string; data: TodayData };
  tasks?: Task[];
};

export function loadSnapshot(): Snapshot | null {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return null;
    const s = JSON.parse(raw) as Snapshot;
    return s && typeof s.userId === "string" ? s : null;
  } catch {
    return null;
  }
}

/** 合并保存：换了账号就从头存 */
export function saveSnapshot(userId: string, part: Partial<Omit<Snapshot, "userId" | "savedAt">>, now = Date.now()) {
  try {
    const prev = loadSnapshot();
    const base: Snapshot = prev && prev.userId === userId ? prev : { userId, savedAt: now, workspaces: [], people: [] };
    localStorage.setItem(KEY, JSON.stringify({ ...base, ...part, userId, savedAt: now }));
  } catch {
    /* 隐私模式或存储满了：不存，离线时就没有快照 */
  }
}

export function clearSnapshot() {
  // 笔记的离线副本、离线改的任务字段、任务表的撤销记录也一起清
  clearNotes();
  clearEdits();
  clearUndoHistory();
  // 秒开用的 query 缓存和 Convex 通行证
  clearQueryCache();
  try {
    localStorage.removeItem(KEY);
  } catch {
    /* 同上 */
  }
}
