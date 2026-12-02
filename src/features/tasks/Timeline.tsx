import { Trans, useLingui } from "@lingui/react/macro";
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import { cn } from "@/lib/utils";
import type { Status, Task } from "./model";
import { addDays, barOf, daysBetween, depConflict, dragDates, timelineRange, weekday, type Bar, type DatePatch, type DragMode } from "./timelineDates";

/**
 * 时间线视图（甘特图，LYC 2026-12-03）：任务表的第三种布局（表格 / 看板 / 时间线），和表格同一批行、同一套筛选和分组。
 * 每个任务一条：开始 → 截止。拖动整条改日期，拖两头改开始 / 截止；没排期的任务点一下时间线就排在那一天。
 * 依赖画成箭头（先做的 → 后做的），前置任务还没结束后续就开始了画成红色。
 * 不用 visx：条和格子是普通的 div（拖动、无障碍都简单），连线是一层 SVG，颜色全部是 design tokens。
 */
export type TimelineGroup = { key: string; title: ReactNode | null; tasks: Task[] };

type Zoom = "day" | "week" | "month";
const DAY_WIDTH: Record<Zoom, number> = { day: 36, week: 14, month: 5 };
const ROW_H = 36;
const HEAD_H = 52;
const LEFT_W = 288;
const ZOOM_KEY = "tasks.timelineZoom";

/** 条的颜色：跟着状态（没状态 = 灰） */
const BAR: Record<Status | "none", string> = {
  none: "bg-ink-3/35 border-ink-3/60",
  backlog: "bg-ink-3/35 border-ink-3/60",
  pending: "bg-warning/30 border-warning/70",
  in_progress: "bg-accent/30 border-accent/70",
  blocked: "bg-danger/30 border-danger/70",
  done: "bg-success/30 border-success/70",
  cancelled: "bg-line border-line",
};

type Row = { kind: "group"; key: string; title: ReactNode; count: number } | { kind: "task"; task: Task };

export function Timeline({
  groups,
  today,
  onUpdate,
  onOpen,
}: {
  groups: TimelineGroup[];
  today: string;
  /** 改日期；不传 = 只能看 */
  onUpdate?: (id: string, patch: DatePatch) => void;
  onOpen?: (id: string) => void;
}) {
  const { t, i18n } = useLingui();
  const [zoom, setZoom] = useState<Zoom>(() => {
    try {
      const z = localStorage.getItem(ZOOM_KEY);
      return z === "week" || z === "month" ? z : "day";
    } catch {
      return "day";
    }
  });
  const pickZoom = (z: Zoom) => {
    setZoom(z);
    try {
      localStorage.setItem(ZOOM_KEY, z);
    } catch {
      /* 存不了就只在这次有效 */
    }
  };
  const dayW = DAY_WIDTH[zoom];

  const rows: Row[] = useMemo(
    () =>
      groups.flatMap((g): Row[] => [
        ...(g.title !== null ? [{ kind: "group" as const, key: g.key, title: g.title, count: g.tasks.length }] : []),
        ...g.tasks.map((task) => ({ kind: "task" as const, task })),
      ]),
    [groups],
  );
  const tasks = useMemo(() => rows.flatMap((r) => (r.kind === "task" ? [r.task] : [])), [rows]);
  const bars = useMemo(() => new Map(tasks.map((x) => [x._id, barOf(x)])), [tasks]);
  // 可见宽度：时间线至少铺满（按周、按月看时日期范围短，右边不留一大块空白）
  const scroller = useRef<HTMLDivElement>(null);
  const [viewW, setViewW] = useState(0);
  useEffect(() => {
    const el = scroller.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(([entry]) => setViewW(entry.contentRect.width));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const range = useMemo(() => timelineRange([...bars.values()], today), [bars, today]);
  const from = range.from;
  const days = Math.max(range.days, Math.ceil((viewW - LEFT_W) / dayW) + 1);
  const width = days * dayW;
  const xOf = (date: string) => daysBetween(from, date) * dayW;

  // 拖动中的那一条（松手前只在本地挪，松手才保存）
  const [drag, setDrag] = useState<{ id: string; mode: DragMode; x0: number; days: number } | null>(null);
  const shown = (task: Task): Bar | null => {
    const bar = bars.get(task._id) ?? null;
    if (!drag || drag.id !== task._id || !bar) return bar;
    return barOf({ ...task, ...cleanPatch(dragDates(task, drag.mode, drag.days)) });
  };

  const startDrag = (e: ReactPointerEvent, task: Task, mode: DragMode) => {
    if (!onUpdate || e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    (e.target as Element).setPointerCapture?.(e.pointerId);
    setDrag({ id: task._id, mode, x0: e.clientX, days: 0 });
  };
  const moveDrag = (e: ReactPointerEvent) => {
    if (!drag) return;
    const d = Math.round((e.clientX - drag.x0) / dayW);
    if (d !== drag.days) setDrag({ ...drag, days: d });
  };
  const endDrag = (task: Task) => {
    if (!drag) return;
    const patch = dragDates(task, drag.mode, drag.days);
    setDrag(null);
    if (Object.keys(patch).length) onUpdate?.(task._id, patch);
    else if (drag.mode === "move") onOpen?.(task._id);
  };

  // 打开时滚到今天（今天在左边留出一点）
  const scrollToToday = () => {
    const el = scroller.current;
    if (el) el.scrollLeft = Math.max(0, xOf(today) - 3 * dayW * (zoom === "day" ? 1 : 2) - 80);
  };
  const scrolled = useRef(false);
  useLayoutEffect(() => {
    if (scrolled.current || tasks.length === 0) return;
    scrolled.current = true;
    scrollToToday();
  });
  // 换缩放时保持今天在视野里
  const lastZoom = useRef(zoom);
  useEffect(() => {
    if (lastZoom.current === zoom) return;
    lastZoom.current = zoom;
    scrollToToday();
  });

  const taskIndex = new Map(rows.flatMap((r, i) => (r.kind === "task" ? [[r.task._id, i] as const] : [])));
  const y = (i: number) => i * ROW_H + ROW_H / 2;

  // 依赖箭头：两头都在图上、都排了期才画
  const arrows = tasks.flatMap((task) =>
    task.dependsOn.flatMap((d) => {
      const i = taskIndex.get(task._id);
      const j = taskIndex.get(d._id);
      const after = shown(task);
      const pre = tasks.find((x) => x._id === d._id);
      const before = pre ? shown(pre) : null;
      if (i === undefined || j === undefined || !after || !before) return [];
      const x1 = xOf(before.end) + dayW;
      const x2 = xOf(after.start);
      const y1 = y(j);
      const y2 = y(i);
      // 先往右出来一点，竖着走到目标那一行，再横着进去；目标在左边（排期冲突）时从两行中间绕回去
      const path =
        x2 - 8 >= x1 + 8
          ? `M${x1},${y1} H${x1 + 8} V${y2} H${x2}`
          : `M${x1},${y1} h8 V${(y1 + y2) / 2} H${x2 - 8} V${y2} H${x2}`;
      return [{ key: `${d._id}>${task._id}`, path, conflict: depConflict(before, after) }];
    }),
  );

  const months = useMemo(() => monthSpans(from, days, i18n.locale), [from, days, i18n.locale]);
  const ticks = useMemo(() => dayTicks(from, days, zoom), [from, days, zoom]);
  const unscheduled = tasks.filter((x) => !bars.get(x._id)).length;

  const pill = (on: boolean) =>
    cn("rounded-sm px-2 py-0.5 text-xs transition-colors duration-150", on ? "bg-fill text-ink" : "text-ink-3 hover:text-ink");

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="mb-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-ink-3">
        <div className="flex gap-0.5" role="group" aria-label={t`缩放`}>
          <button type="button" aria-pressed={zoom === "day"} onClick={() => pickZoom("day")} className={pill(zoom === "day")}>
            <Trans>天</Trans>
          </button>
          <button type="button" aria-pressed={zoom === "week"} onClick={() => pickZoom("week")} className={pill(zoom === "week")}>
            <Trans>周</Trans>
          </button>
          <button type="button" aria-pressed={zoom === "month"} onClick={() => pickZoom("month")} className={pill(zoom === "month")}>
            <Trans>月</Trans>
          </button>
        </div>
        <button type="button" onClick={scrollToToday} className="rounded-sm px-2 py-0.5 text-xs text-ink-3 transition-colors duration-150 hover:bg-fill hover:text-ink">
          <Trans>回到今天</Trans>
        </button>
        {unscheduled > 0 && (
          <span>
            {onUpdate ? <Trans>{unscheduled} 项没排期：点一下那一行的时间线就排在那天</Trans> : <Trans>{unscheduled} 项没排期</Trans>}
          </span>
        )}
      </div>

      <div ref={scroller} className="-mx-2 max-h-[calc(100dvh-15rem)] min-h-64 flex-1 overflow-auto border-t border-line" role="grid" aria-label={t`时间线`}>
        <div className="relative" style={{ width: LEFT_W + width, height: HEAD_H + rows.length * ROW_H + ROW_H }}>
          {/* 表头：月份 + 日期刻度（滚动时贴在上面） */}
          <div className="sticky top-0 z-20 flex bg-canvas" style={{ height: HEAD_H }}>
            <div className="sticky left-0 z-10 flex shrink-0 items-end border-b border-r border-line bg-canvas px-3 pb-1.5 text-xs text-ink-3" style={{ width: LEFT_W }}>
              <Trans>标题</Trans>
            </div>
            <div className="relative shrink-0 border-b border-line" style={{ width }}>
              {months.map((m) => (
                <span
                  key={m.start}
                  className="absolute top-1.5 truncate border-l border-line pl-1.5 text-xs font-medium text-ink-2"
                  style={{ left: daysBetween(from, m.start) * dayW, width: m.days * dayW }}
                >
                  {m.label}
                </span>
              ))}
              {ticks.map((d) => (
                <span
                  key={d}
                  className={cn("absolute bottom-1.5 -translate-x-1/2 font-mono text-xs tabular-nums", d === today ? "rounded-sm bg-accent px-1 text-canvas" : "text-ink-3")}
                  style={{ left: xOf(d) + dayW / 2 }}
                >
                  {+d.slice(8, 10)}
                </span>
              ))}
            </div>
          </div>

          {/* 背景：周末（按天看时）和今天的竖线 */}
          <div aria-hidden className="pointer-events-none absolute bottom-0" style={{ left: LEFT_W, top: HEAD_H, width }}>
            {zoom === "day" &&
              Array.from({ length: days }, (_, i) => addDays(from, i))
                .filter((d) => weekday(d) === 0 || weekday(d) === 6)
                .map((d) => <div key={d} className="absolute inset-y-0 bg-fill/60" style={{ left: xOf(d), width: dayW }} />)}
            <div className="absolute inset-y-0 w-px bg-accent" style={{ left: xOf(today) + dayW / 2 }} />
          </div>

          {/* 依赖箭头 */}
          <svg aria-hidden className="pointer-events-none absolute z-[1] overflow-visible" style={{ left: LEFT_W, top: HEAD_H, width, height: rows.length * ROW_H }}>
            <defs>
              <marker id="tl-arrow" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="6" markerHeight="6" orient="auto">
                <path d="M0,0 L8,4 L0,8 z" className="fill-ink-3" />
              </marker>
              <marker id="tl-arrow-bad" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="6" markerHeight="6" orient="auto">
                <path d="M0,0 L8,4 L0,8 z" className="fill-danger" />
              </marker>
            </defs>
            {arrows.map((a) => (
              <path
                key={a.key}
                d={a.path}
                fill="none"
                strokeWidth={1.25}
                className={a.conflict ? "stroke-danger" : "stroke-ink-3"}
                markerEnd={`url(#${a.conflict ? "tl-arrow-bad" : "tl-arrow"})`}
              />
            ))}
          </svg>

          {/* 行 */}
          {rows.map((r, i) =>
            r.kind === "group" ? (
              <div key={`g:${r.key}`} className="absolute flex items-end" style={{ top: HEAD_H + i * ROW_H, height: ROW_H, left: 0, width: LEFT_W + width }}>
                <div className="sticky left-0 flex items-center gap-2 bg-canvas px-3 pb-1.5 text-sm" style={{ width: LEFT_W }}>
                  <span className="truncate font-medium text-ink">{r.title}</span>
                  <span className="font-mono text-xs text-ink-3">{r.count}</span>
                </div>
              </div>
            ) : (
              <TaskLine
                key={r.task._id}
                task={r.task}
                top={HEAD_H + i * ROW_H}
                bar={shown(r.task)}
                dragging={drag?.id === r.task._id}
                x={(d) => xOf(d)}
                dayW={dayW}
                width={width}
                from={from}
                onOpen={onOpen}
                onSchedule={onUpdate ? (date) => onUpdate(r.task._id, { startDate: date, dueDate: date }) : undefined}
                onPointerDown={(e, mode) => startDrag(e, r.task, mode)}
                onPointerMove={moveDrag}
                onPointerUp={() => endDrag(r.task)}
                editable={!!onUpdate}
              />
            ),
          )}
          {rows.length === 0 && (
            <p className="sticky left-0 px-3 py-6 text-sm text-ink-3" style={{ marginTop: 0 }}>
              <Trans>这个视图里没有任务。</Trans>
            </p>
          )}
        </div>
      </div>
    </div>
  );
}

function TaskLine({
  task,
  top,
  bar,
  dragging,
  x,
  dayW,
  width,
  from,
  onOpen,
  onSchedule,
  onPointerDown,
  onPointerMove,
  onPointerUp,
  editable,
}: {
  task: Task;
  top: number;
  bar: Bar | null;
  dragging: boolean;
  x: (date: string) => number;
  dayW: number;
  width: number;
  from: string;
  onOpen?: (id: string) => void;
  onSchedule?: (date: string) => void;
  onPointerDown: (e: ReactPointerEvent, mode: DragMode) => void;
  onPointerMove: (e: ReactPointerEvent) => void;
  onPointerUp: () => void;
  editable: boolean;
}) {
  const { t } = useLingui();
  const done = task.status === "done" || task.status === "cancelled";
  const left = bar ? x(bar.start) : 0;
  const w = bar ? x(bar.end) - left + dayW : 0;
  const range = bar ? (bar.start === bar.end ? bar.start : `${bar.start} → ${bar.end}`) : "";
  // 条太窄放不下标题时，标题写在条的右边
  const inside = w >= 96;
  return (
    <div role="row" className="group/line absolute flex border-b border-line/60 hover:bg-fill/70" style={{ top, height: ROW_H, left: 0, width: LEFT_W + width }}>
      <div role="rowheader" className="sticky left-0 z-10 flex shrink-0 items-center border-r border-line bg-canvas px-3 group-hover/line:bg-fill" style={{ width: LEFT_W }}>
        <button
          type="button"
          onClick={() => onOpen?.(task._id)}
          className={cn("min-w-0 truncate text-left text-sm transition-colors duration-150 hover:text-ink", done ? "text-ink-3" : "text-ink")}
          title={task.title}
        >
          {task.title || t`（无标题）`}
        </button>
      </div>
      <div
        role="gridcell"
        className={cn("relative shrink-0", !bar && onSchedule && "cursor-copy")}
        style={{ width }}
        onClick={(e) => {
          if (bar || !onSchedule) return;
          const r = e.currentTarget.getBoundingClientRect();
          onSchedule(addDays(from, Math.floor((e.clientX - r.left) / dayW)));
        }}
        title={!bar && onSchedule ? t`点一下排在这一天` : undefined}
      >
        {bar && (
          <div
            className={cn(
              "absolute top-1.5 flex h-6 items-center rounded-sm border text-xs text-ink transition-shadow duration-150",
              BAR[task.status ?? "none"],
              editable && "cursor-grab touch-none",
              dragging && "cursor-grabbing shadow-pop",
              done && "text-ink-3",
            )}
            style={{ left, width: Math.max(w, 6) }}
            title={`${task.title}\n${range}`}
            onPointerDown={(e) => onPointerDown(e, "move")}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            onPointerCancel={onPointerUp}
          >
            {editable && (
              <>
                <span
                  aria-hidden
                  className="absolute inset-y-0 left-0 w-2 cursor-ew-resize rounded-l-sm hover:bg-ink/10"
                  onPointerDown={(e) => onPointerDown(e, "start")}
                />
                <span
                  aria-hidden
                  className="absolute inset-y-0 right-0 w-2 cursor-ew-resize rounded-r-sm hover:bg-ink/10"
                  onPointerDown={(e) => onPointerDown(e, "end")}
                />
              </>
            )}
            {inside && <span className="pointer-events-none truncate px-2">{task.title}</span>}
          </div>
        )}
        {bar && !inside && (
          <span className="pointer-events-none absolute top-1.5 flex h-6 items-center truncate pl-2 text-xs text-ink-2" style={{ left: left + Math.max(w, 6), maxWidth: 240 }}>
            {task.title}
          </span>
        )}
      </div>
    </div>
  );
}

/** 拖动预览时把 null 去掉（barOf 只认 undefined） */
function cleanPatch(p: DatePatch): { startDate?: string; dueDate?: string } {
  return { ...(p.startDate ? { startDate: p.startDate } : {}), ...(p.dueDate ? { dueDate: p.dueDate } : {}) };
}

/** 表头的月份：每个月一段 */
function monthSpans(from: string, days: number, locale: string) {
  const fmt = new Intl.DateTimeFormat(locale, { year: "numeric", month: "short", timeZone: "UTC" });
  const out: { start: string; days: number; label: string }[] = [];
  for (let i = 0; i < days; i++) {
    const d = addDays(from, i);
    const last = out.at(-1);
    if (last && last.start.slice(0, 7) === d.slice(0, 7)) last.days++;
    else {
      const [y, m] = d.split("-").map(Number);
      out.push({ start: d, days: 1, label: fmt.format(new Date(Date.UTC(y, m - 1, 1))) });
    }
  }
  return out;
}

/** 日期刻度：按天每天一个，按周每周一，按月每月 1 号和 15 号 */
function dayTicks(from: string, days: number, zoom: Zoom) {
  const out: string[] = [];
  for (let i = 0; i < days; i++) {
    const d = addDays(from, i);
    if (zoom === "day" || (zoom === "week" && weekday(d) === 1) || (zoom === "month" && (d.endsWith("-01") || d.endsWith("-15")))) out.push(d);
  }
  return out;
}
