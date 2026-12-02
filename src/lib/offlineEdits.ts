import type { Task } from "@/features/tasks/model";
import type { TaskPatch } from "@/features/tasks/TasksView";

/**
 * 离线时改任务字段（PWA，LYC 2026-12-03）：没网时在离线页面改状态、负责人、日期……先存进这台设备的队列，
 * 联网后由 OfflineSync 逐条交给服务器（nodes.update，和平时一样检查权限、写变更记录）。
 *
 * 冲突：每个字段记下离线改之前的值（base，来自离线快照）。联网后服务器上这个字段：
 * - 还是 base（没人动过）→ 用离线改的值；
 * - 已经等于离线改的值 → 不用再改；
 * - 变成了别的值（离线期间别人改过）→ 以服务器为准，不覆盖，提示一下。
 * 只有字段修改能离线做；新建、移动、连线、删除要联网（需要服务器分配 id、检查树结构）。
 * 按账号存，换了账号或退出登录就清掉。
 */
const KEY = "offline-edits:v1";

export const EDIT_FIELDS = ["title", "status", "assigneeId", "priority", "startDate", "dueDate", "estimatedHours", "actualHours", "notes", "logged"] as const;
export type EditField = (typeof EDIT_FIELDS)[number];
type Value = string | number | boolean | null;

export type OfflineEdit = {
  nodeId: string;
  /** 离线改成的值（null = 清空） */
  patch: Partial<Record<EditField, Value>>;
  /** 离线第一次改这个字段之前的值 */
  base: Partial<Record<EditField, Value>>;
  at: number;
};
export type OfflineEdits = { userId: string; edits: OfflineEdit[] };

const norm = (v: unknown): Value => (v === undefined || v === null ? null : (v as Value));

/** 记一次离线修改：同一个任务的修改合成一条，每个字段的 base 只记第一次的 */
export function addEdit(state: OfflineEdits, task: Task, patch: TaskPatch, now = Date.now()): OfflineEdits {
  const fields = Object.entries(patch).filter(([k, v]) => (EDIT_FIELDS as readonly string[]).includes(k) && v !== undefined) as [EditField, Value][];
  if (fields.length === 0) return state;
  const prev = state.edits.find((e) => e.nodeId === task._id);
  const next: OfflineEdit = prev ? { ...prev, patch: { ...prev.patch }, base: { ...prev.base }, at: now } : { nodeId: task._id, patch: {}, base: {}, at: now };
  for (const [k, v] of fields) {
    if (!(k in next.base)) next.base[k] = norm((task as Record<string, unknown>)[k]);
    next.patch[k] = norm(v);
    // 改回了原来的值：这个字段不用同步
    if (next.patch[k] === next.base[k]) {
      delete next.patch[k];
      delete next.base[k];
    }
  }
  const others = state.edits.filter((e) => e.nodeId !== task._id);
  return { ...state, edits: Object.keys(next.patch).length ? [...others, next] : others };
}

/** 离线页面显示用：快照里的任务套上还没同步的修改 */
export function applyEdits(tasks: readonly Task[], edits: readonly OfflineEdit[]): Task[] {
  const byId = new Map(edits.map((e) => [e.nodeId, e]));
  return tasks.map((t) => {
    const e = byId.get(t._id);
    if (!e) return t;
    const out = { ...t } as Record<string, unknown>;
    for (const [k, v] of Object.entries(e.patch)) out[k] = v ?? undefined;
    return out as Task;
  });
}

/** 联网后：对照服务器现在的值，算出要交给 nodes.update 的字段，以及因为别人改过而放弃的字段 */
export function resolveEdit(edit: OfflineEdit, server: Record<string, unknown>): { patch: Partial<Record<EditField, Value>>; conflicts: EditField[] } {
  const patch: Partial<Record<EditField, Value>> = {};
  const conflicts: EditField[] = [];
  for (const [k, v] of Object.entries(edit.patch) as [EditField, Value][]) {
    const now = norm(server[k]);
    if (now === v) continue;
    if (now === norm(edit.base[k])) patch[k] = v;
    else conflicts.push(k);
  }
  return { patch, conflicts };
}

export function loadEdits(userId: string): OfflineEdits {
  try {
    const raw = localStorage.getItem(KEY);
    const s = raw ? (JSON.parse(raw) as OfflineEdits) : null;
    if (s && s.userId === userId && Array.isArray(s.edits)) return s;
  } catch {
    /* 读不出来就当没有 */
  }
  return { userId, edits: [] };
}

/** 不管是哪个账号的，原样读出来（联网后同步时再核对账号） */
export function peekEdits(): OfflineEdits | null {
  try {
    const raw = localStorage.getItem(KEY);
    const s = raw ? (JSON.parse(raw) as OfflineEdits) : null;
    return s && typeof s.userId === "string" && Array.isArray(s.edits) && s.edits.length ? s : null;
  } catch {
    return null;
  }
}

export function saveEdits(state: OfflineEdits) {
  try {
    if (state.edits.length) localStorage.setItem(KEY, JSON.stringify(state));
    else localStorage.removeItem(KEY);
  } catch {
    /* 存储满了：这次修改只在这次打开期间有效 */
  }
}

export function clearEdits() {
  try {
    localStorage.removeItem(KEY);
  } catch {
    /* 同上 */
  }
}
