import type { Status } from "./model";
import type { StatusGroup } from "./properties";

/**
 * 可以编辑的状态（LYC 2026-12-10，规则和 convex/statuses.ts 一致）：每个空间一份状态列表。
 * 内置六个的 id 就是 status 值；新加的 id 以 "s_" 开头，挂在一个内置状态（base）上，系统按 base 当它（进度、今日、完成日期……）。
 * 任务上：status = base，statusOption = 新加的那个的 id（选内置的时候没有 statusOption）。
 */
export type StatusOpt = { id: string; base: Status; name?: string; color?: string; hidden?: boolean };
export type SpaceStatuses = { workspaceId: string; options: StatusOpt[] };

export const BUILTIN_STATUSES: Status[] = ["backlog", "pending", "in_progress", "blocked", "done", "cancelled"];
export const isCustomStatus = (key: string | undefined): boolean => !!key && key.startsWith("s_");

export const STATUS_GROUP_OF: Record<Status, StatusGroup> = {
  backlog: "todo",
  pending: "todo",
  in_progress: "doing",
  blocked: "doing",
  done: "done",
  cancelled: "done",
};
/** 在某一组里新加的状态默认挂在哪个内置状态上 */
export const GROUP_BASE: Record<StatusGroup, Status> = { todo: "pending", doing: "in_progress", done: "done" };

export const defaultStatusOpts = (): StatusOpt[] => BUILTIN_STATUSES.map((s) => ({ id: s, base: s }));

/** 任务的状态键：新加的状态用它的 id，否则就是 status（没有状态 = undefined） */
export const statusKeyOf = (t: { status?: Status; statusOption?: string }): string | undefined => t.statusOption ?? t.status;

/** 选了某个状态键之后要写的字段（新加的同时带上 base，服务器也会按 base 写 status） */
export function statusPatchFor(key: string | null, opts: readonly StatusOpt[]): { status: Status | null; statusOption?: string } {
  if (!key) return { status: null };
  if (!isCustomStatus(key)) return { status: key as Status };
  const o = opts.find((x) => x.id === key);
  return o ? { status: o.base, statusOption: o.id } : { status: null };
}

export function newStatusId(taken: readonly StatusOpt[]): string {
  for (;;) {
    const id = `s_${Math.random().toString(36).slice(2, 10)}`;
    if (!taken.some((o) => o.id === id)) return id;
  }
}

/** 状态的组顺序（分组、看板的段）：按 base 在 order 里的位置，新加的排在它挂的内置状态后面 */
export function statusRankOf(key: string, base: Status | undefined, order: readonly Status[]): number {
  if (!base) return order.length + 1;
  return order.indexOf(base) + (isCustomStatus(key) ? 0.5 : 0);
}
