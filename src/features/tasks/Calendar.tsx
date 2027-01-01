import { Trans, useLingui } from "@lingui/react/macro";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { useMemo, useState, type DragEvent } from "react";
import { cn } from "@/lib/utils";
import { TaskSpaceMark } from "@/components/SpaceMark";
import type { Status, Task } from "./model";
import { byDay, monthGrid, monthOf, moveToDay, shiftMonth } from "./calendarDates";
import type { DatePatch } from "./timelineDates";

/**
 * 日历视图（阶段 6，LYC 2026-12-03）：任务表的第四种布局（表格 / 看板 / 时间线 / 日历），和表格同一批行、同一套筛选。
 * 一个月一张：任务放在截止日那一格（没有截止放开始日）。拖到另一天改日期（开始和截止一起挪），
 * 没排期的列在右边，拖进某一天就排成那天截止。点任务打开详情。
 */

const DOT: Record<Status | "none", string> = {
  none: "bg-ink-3/50",
  backlog: "bg-ink-3/50",
  pending: "bg-warning",
  in_progress: "bg-accent",
  blocked: "bg-danger",
  done: "bg-success",
  cancelled: "bg-line",
};
const MAX_PER_DAY = 4;
const DRAG_TYPE = "application/x-tasktree-task";

export function Calendar({
  tasks,
  today,
  onUpdate,
  onOpen,
}: {
  tasks: Task[];
  today: string;
  /** 改日期；不传 = 只能看 */
  onUpdate?: (id: string, patch: DatePatch) => void;
  onOpen?: (id: string) => void;
}) {
  const { t, i18n } = useLingui();
  const [month, setMonth] = useState(() => monthOf(today));
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(new Set());
  const [over, setOver] = useState<string | null>(null);
  const grid = useMemo(() => monthGrid(month), [month]);
  const { days, unscheduled } = useMemo(() => byDay(tasks), [tasks]);
  const byId = useMemo(() => new Map(tasks.map((x) => [x._id, x])), [tasks]);

  const monthTitle = i18n.date(new Date(`${month}-01T12:00:00`), { year: "numeric", month: "long" });
  const weekdays = grid.slice(0, 7).map((d) => i18n.date(new Date(`${d}T12:00:00`), { weekday: "short" }));

  const drop = (e: DragEvent, day: string) => {
    e.preventDefault();
    setOver(null);
    const task = byId.get(e.dataTransfer.getData(DRAG_TYPE));
    if (!task || !onUpdate) return;
    const patch = moveToDay(task, day);
    if (Object.keys(patch).length) onUpdate(task._id, patch);
  };
  const dragProps = (day: string) =>
    onUpdate
      ? {
          onDragOver: (e: DragEvent) => {
            if (!e.dataTransfer.types.includes(DRAG_TYPE)) return;
            e.preventDefault();
            e.dataTransfer.dropEffect = "move";
            if (over !== day) setOver(day);
          },
          onDragLeave: () => setOver((o) => (o === day ? null : o)),
          onDrop: (e: DragEvent) => drop(e, day),
        }
      : {};

  const chip = (task: Task) => {
    const closed = task.status === "done" || task.status === "cancelled";
    const late = !closed && !!task.dueDate && task.dueDate < today;
    return (
      <button
        key={task._id}
        type="button"
        draggable={!!onUpdate}
        onDragStart={(e) => {
          e.dataTransfer.setData(DRAG_TYPE, task._id);
          e.dataTransfer.effectAllowed = "move";
        }}
        onClick={() => onOpen?.(task._id)}
        title={task.title}
        className={cn(
          "flex w-full min-w-0 items-center gap-1.5 rounded-sm px-1.5 py-0.5 text-left text-xs transition-colors duration-150 hover:bg-fill",
          onUpdate && "cursor-grab active:cursor-grabbing",
          closed ? "text-ink-3 line-through" : late ? "text-danger" : "text-ink",
        )}
      >
        <span aria-hidden className={cn("size-1.5 shrink-0 rounded-full", DOT[task.status ?? "none"])} />
        <TaskSpaceMark workspaceId={task.workspaceId} />
        <span className="truncate">{task.title || t`（无标题）`}</span>
      </button>
    );
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-4 pb-8 lg:flex-row">
      <section className="min-w-0 flex-1 overflow-x-auto">
        <div className="flex items-center gap-2 pb-3">
          <h2 className="min-w-32 text-base font-semibold text-ink">{monthTitle}</h2>
          <button type="button" aria-label={t`上个月`} title={t`上个月`} onClick={() => setMonth((m) => shiftMonth(m, -1))} className="grid size-7 place-items-center rounded-sm text-ink-3 transition-colors duration-150 hover:bg-fill hover:text-ink">
            <ChevronLeft size={16} />
          </button>
          <button type="button" aria-label={t`下个月`} title={t`下个月`} onClick={() => setMonth((m) => shiftMonth(m, 1))} className="grid size-7 place-items-center rounded-sm text-ink-3 transition-colors duration-150 hover:bg-fill hover:text-ink">
            <ChevronRight size={16} />
          </button>
          <button type="button" onClick={() => setMonth(monthOf(today))} className="rounded-sm px-2 py-1 text-sm text-ink-3 transition-colors duration-150 hover:bg-fill hover:text-ink">
            <Trans>今天</Trans>
          </button>
        </div>
        <div role="grid" aria-label={monthTitle} className="grid min-w-[640px] grid-cols-7 border-l border-t border-line">
          {weekdays.map((w, i) => (
            <div key={i} role="columnheader" className="border-b border-r border-line px-2 py-1 text-xs text-ink-3">
              {w}
            </div>
          ))}
          {grid.map((day) => {
            const list = days.get(day) ?? [];
            const open = expanded.has(day);
            const shown = open ? list : list.slice(0, MAX_PER_DAY);
            const inMonth = monthOf(day) === month;
            const isToday = day === today;
            return (
              <div
                key={day}
                role="gridcell"
                aria-label={day}
                {...dragProps(day)}
                className={cn(
                  "min-h-28 min-w-0 border-b border-r border-line p-1 transition-colors duration-150",
                  !inMonth && "bg-fill/50",
                  over === day && "bg-accent/10",
                )}
              >
                <div className="flex justify-end px-1 pb-0.5">
                  <span
                    className={cn(
                      "grid size-6 place-items-center rounded-full text-xs",
                      isToday ? "bg-accent font-medium text-canvas" : inMonth ? "text-ink-2" : "text-ink-3",
                    )}
                  >
                    {Number(day.slice(8))}
                  </span>
                </div>
                <div className="space-y-px">{shown.map((x) => chip(x))}</div>
                {list.length > MAX_PER_DAY && (
                  <button
                    type="button"
                    onClick={() =>
                      setExpanded((cur) => {
                        const next = new Set(cur);
                        if (next.has(day)) next.delete(day);
                        else next.add(day);
                        return next;
                      })
                    }
                    className="mt-0.5 px-1.5 text-xs text-ink-3 transition-colors duration-150 hover:text-ink"
                  >
                    {open ? <Trans>收起</Trans> : <Trans>还有 {list.length - MAX_PER_DAY} 项</Trans>}
                  </button>
                )}
              </div>
            );
          })}
        </div>
      </section>
      <aside className="shrink-0 lg:w-56">
        <h3 className="pb-2 text-sm font-medium text-ink-2">
          <Trans>没排期（{unscheduled.length}）</Trans>
        </h3>
        {unscheduled.length === 0 ? (
          <p className="text-xs text-ink-3">
            <Trans>这个视图里的任务都排上日期了。</Trans>
          </p>
        ) : (
          <>
            {onUpdate && (
              <p className="pb-2 text-xs text-ink-3">
                <Trans>拖到某一天，就排成那天截止。</Trans>
              </p>
            )}
            <div className="max-h-[60vh] space-y-px overflow-y-auto">{unscheduled.map((x) => chip(x))}</div>
          </>
        )}
      </aside>
    </div>
  );
}
