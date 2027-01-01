import { Trans, useLingui } from "@lingui/react/macro";
import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from "react";
import { cn } from "@/lib/utils";
import { TaskSpaceMark } from "@/components/SpaceMark";
import { isNarrow, isTouch } from "@/lib/touch";
import type { Status, Task } from "./model";
import {
  addDays,
  barOf,
  daysBetween,
  depConflict,
  dragDates,
  timelineRange,
  weekday,
  type Bar,
  type DatePatch,
  type DragMode,
} from "./timelineDates";

/**
 * 时间线视图（甘特图，LYC 2026-12-03）：任务表的第三种布局（表格 / 看板 / 时间线），和表格同一批行、同一套筛选和分组。
 * 每个任务一条：开始 → 截止。拖动整条改日期，拖两头改开始 / 截止；没排期的任务点一下时间线就排在那一天。
 * 依赖画成箭头（先做的 → 后做的），前置任务还没结束后续就开始了画成红色。
 * 不用 visx：条和格子是普通的 div（拖动、无障碍都简单），连线是一层 SVG，颜色全部是 design tokens。
 */
export type TimelineGroup = {
  key: string;
  title: ReactNode | null;
  tasks: Task[];
};

type Zoom = "day" | "week" | "month";
const DAY_WIDTH: Record<Zoom, number> = { day: 36, week: 14, month: 5 };
const HEAD_H = 52;
/**
 * 两种排法：
 * - 宽屏：左边一列标题（288px），右边是条；没排期的任务也占一行，点那一行就排在那天。
 * - 手机（LYC 2026-12-07「task 名字挡住大多数」）：没有标题列，整屏都是时间线。每个任务两层：
 *   每个任务两层：上面是标题，下面一条细的状态色条。标题从条的开头写起，条往左滚出屏幕时贴在屏幕左边，
 *   条在屏幕右边外面时贴在屏幕右边（所以标题永远看得到、不会被切掉）。
 *   不画依赖线、不画贯穿的今天竖线（LYC 2026-12-07「线贯穿很丑」）：
 *   今天是一列很淡的底色，在条后面；等前置任务的在标题后面写「等 N」。
 *   没排期的任务不占时间线，收进下面的「没排期」列表，点一下打开详情排期。
 *   触摸时条不抢滚动：点一下打开详情，长按约 0.4 秒再拖才改日期。
 */
type Metrics = { rowH: number; leftW: number; barTop: number; barH: number };
const WIDE: Metrics = { rowH: 36, leftW: 288, barTop: 6, barH: 24 };
const COMPACT: Metrics = { rowH: 46, leftW: 0, barTop: 27, barH: 8 };
const LONG_PRESS_MS = 400;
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

/** 手机上的细条：实色状态色（细条用浅色看不清），完成 / 取消淡一点 */
const THIN_BAR: Record<Status | "none", string> = {
  none: "bg-ink-3/45",
  backlog: "bg-ink-3/45",
  pending: "bg-warning",
  in_progress: "bg-accent",
  blocked: "bg-danger",
  done: "bg-success/50",
  cancelled: "bg-line",
};

type Row =
  | { kind: "group"; key: string; title: ReactNode; count: number }
  | { kind: "task"; task: Task };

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
  const compact = useCompact();
  const M = compact ? COMPACT : WIDE;
  const { rowH: ROW_H, leftW: LEFT_W } = M;

  const all = useMemo(() => groups.flatMap((g) => g.tasks), [groups]);
  const bars = useMemo(() => new Map(all.map((x) => [x._id, barOf(x)])), [all]);
  // 手机上没排期的不进时间线，列在下面
  const rows: Row[] = useMemo(
    () =>
      groups.flatMap((g): Row[] => {
        const list = compact ? g.tasks.filter((x) => bars.get(x._id)) : g.tasks;
        if (compact && list.length === 0) return [];
        return [
          ...(g.title !== null
            ? [
                {
                  kind: "group" as const,
                  key: g.key,
                  title: g.title,
                  count: list.length,
                },
              ]
            : []),
          ...list.map((task) => ({ kind: "task" as const, task })),
        ];
      }),
    [groups, compact, bars],
  );
  const tasks = useMemo(
    () => rows.flatMap((r) => (r.kind === "task" ? [r.task] : [])),
    [rows],
  );
  const unscheduledTasks = useMemo(
    () => all.filter((x) => !bars.get(x._id)),
    [all, bars],
  );
  // 可见宽度：时间线至少铺满（按周、按月看时日期范围短，右边不留一大块空白）
  const scroller = useRef<HTMLDivElement>(null);
  const [viewW, setViewW] = useState(0);
  useEffect(() => {
    const el = scroller.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(([entry]) =>
      setViewW(entry.contentRect.width),
    );
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const range = useMemo(
    () => timelineRange([...bars.values()], today),
    [bars, today],
  );
  const from = range.from;
  const days = Math.max(range.days, Math.ceil((viewW - LEFT_W) / dayW) + 1);
  const width = days * dayW;
  const xOf = (date: string) => daysBetween(from, date) * dayW;

  // 拖动中的那一条（松手前只在本地挪，松手才保存）
  const [drag, setDrag] = useState<{
    id: string;
    mode: DragMode;
    x0: number;
    days: number;
  } | null>(null);
  const dragging = useRef(false);
  useEffect(() => {
    dragging.current = drag !== null;
  }, [drag]);
  // 触摸：按下先等一等，没动就算长按开始拖；先动了 = 滚动，交给浏览器
  const press = useRef<{
    timer: number;
    id: string;
    x0: number;
    y0: number;
    moved: boolean;
  } | null>(null);
  const cancelPress = () => {
    if (press.current) window.clearTimeout(press.current.timer);
    press.current = null;
  };
  // 开始拖之后不让页面跟着滚（iOS 要非被动的 touchmove 才拦得住）
  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const stop = (e: TouchEvent) => {
      if (dragging.current) e.preventDefault();
    };
    el.addEventListener("touchmove", stop, { passive: false });
    return () => el.removeEventListener("touchmove", stop);
  }, []);
  const shown = (task: Task): Bar | null => {
    const bar = bars.get(task._id) ?? null;
    if (!drag || drag.id !== task._id || !bar) return bar;
    return barOf({
      ...task,
      ...cleanPatch(dragDates(task, drag.mode, drag.days)),
    });
  };

  const startDrag = (e: ReactPointerEvent, task: Task, mode: DragMode) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    if (e.pointerType === "touch") {
      // 触摸：不立刻拦，让横竖滚动照常；长按才开始拖（没有 onUpdate 就只能点开）
      cancelPress();
      const target = e.currentTarget as Element;
      const pointerId = e.pointerId;
      const x0 = e.clientX;
      press.current = {
        id: task._id,
        x0,
        y0: e.clientY,
        moved: false,
        timer: window.setTimeout(() => {
          if (!press.current || press.current.moved || !onUpdate) return;
          try {
            target.setPointerCapture(pointerId);
          } catch {
            /* 指针已经没了 */
          }
          navigator.vibrate?.(10);
          setDrag({ id: task._id, mode: "move", x0, days: 0 });
        }, LONG_PRESS_MS),
      };
      return;
    }
    if (!onUpdate) return;
    e.preventDefault();
    (e.target as Element).setPointerCapture?.(e.pointerId);
    setDrag({ id: task._id, mode, x0: e.clientX, days: 0 });
  };
  const moveDrag = (e: ReactPointerEvent) => {
    const p = press.current;
    if (p && !drag && Math.hypot(e.clientX - p.x0, e.clientY - p.y0) > 8)
      p.moved = true;
    if (!drag) return;
    const d = Math.round((e.clientX - drag.x0) / dayW);
    if (d !== drag.days) setDrag({ ...drag, days: d });
  };
  const endDrag = (task: Task, cancelled = false) => {
    const p = press.current;
    cancelPress();
    if (!drag) {
      // 触摸点一下（没长按、没滚动）= 打开详情
      if (p && !p.moved && !cancelled && p.id === task._id) onOpen?.(task._id);
      return;
    }
    const patch = dragDates(task, drag.mode, drag.days);
    setDrag(null);
    if (Object.keys(patch).length) onUpdate?.(task._id, patch);
    else if (drag.mode === "move") onOpen?.(task._id);
  };

  // 打开时滚到今天（今天在左边留出一点）
  const scrollToToday = () => {
    const el = scroller.current;
    if (el)
      el.scrollLeft = Math.max(
        0,
        xOf(today) - 3 * dayW * (zoom === "day" ? 1 : 2) - 80,
      );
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

  const taskIndex = new Map(
    rows.flatMap((r, i) =>
      r.kind === "task" ? [[r.task._id, i] as const] : [],
    ),
  );
  const y = (i: number) => i * ROW_H + M.barTop + M.barH / 2;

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
      return [
        {
          key: `${d._id}>${task._id}`,
          path,
          conflict: depConflict(before, after),
        },
      ];
    }),
  );

  const months = useMemo(
    () => monthSpans(from, days, i18n.locale),
    [from, days, i18n.locale],
  );
  const ticks = useMemo(() => dayTicks(from, days, zoom), [from, days, zoom]);
  const unscheduled = unscheduledTasks.length;

  const pill = (on: boolean) =>
    cn(
      "rounded-sm px-2 py-0.5 text-xs transition-colors duration-150",
      on ? "bg-fill text-ink" : "text-ink-3 hover:text-ink",
    );

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="mb-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-ink-3">
        <div className="flex gap-0.5" role="group" aria-label={t`缩放`}>
          <button
            type="button"
            aria-pressed={zoom === "day"}
            onClick={() => pickZoom("day")}
            className={pill(zoom === "day")}
          >
            <Trans>天</Trans>
          </button>
          <button
            type="button"
            aria-pressed={zoom === "week"}
            onClick={() => pickZoom("week")}
            className={pill(zoom === "week")}
          >
            <Trans>周</Trans>
          </button>
          <button
            type="button"
            aria-pressed={zoom === "month"}
            onClick={() => pickZoom("month")}
            className={pill(zoom === "month")}
          >
            <Trans>月</Trans>
          </button>
        </div>
        <button
          type="button"
          onClick={scrollToToday}
          className="rounded-sm px-2 py-0.5 text-xs text-ink-3 transition-colors duration-150 hover:bg-fill hover:text-ink"
        >
          <Trans>回到今天</Trans>
        </button>
        {unscheduled > 0 && !compact && (
          <span>
            {onUpdate ? (
              <Trans>
                {unscheduled} 项没排期：点一下那一行的时间线就排在那天
              </Trans>
            ) : (
              <Trans>{unscheduled} 项没排期</Trans>
            )}
          </span>
        )}
      </div>

      <div
        ref={scroller}
        data-no-tab-swipe
        className={cn(
          "-mx-2 flex-1 overflow-auto overscroll-x-contain border-t border-line",
          compact
            ? "max-h-[calc(100dvh-13rem)] min-h-48"
            : "max-h-[calc(100dvh-15rem)] min-h-64",
        )}
        role="grid"
        aria-label={t`时间线`}
      >
        <div
          className="relative"
          style={{
            width: LEFT_W + width,
            height: HEAD_H + rows.length * ROW_H + (compact ? 8 : ROW_H),
          }}
        >
          {/* 表头：月份 + 日期刻度（滚动时贴在上面） */}
          <div
            className="sticky top-0 z-20 flex bg-canvas"
            style={{ height: HEAD_H }}
          >
            {!compact && (
              <div
                className="sticky left-0 z-10 flex shrink-0 items-end border-b border-r border-line bg-canvas px-3 pb-1.5 text-xs text-ink-3"
                style={{ width: LEFT_W }}
              >
                <Trans>标题</Trans>
              </div>
            )}
            <div
              className="relative shrink-0 border-b border-line"
              style={{ width }}
            >
              {months.map((m) => (
                <span
                  key={m.start}
                  className="absolute top-1.5 overflow-x-clip border-l border-line text-xs font-medium whitespace-nowrap text-ink-2"
                  style={{
                    left: daysBetween(from, m.start) * dayW,
                    width: m.days * dayW,
                  }}
                >
                  {/* 月份名贴在左边：这个月的开头滚出去了也看得到是几月 */}
                  <span className="sticky pl-1.5" style={{ left: LEFT_W }}>
                    {m.label}
                  </span>
                </span>
              ))}
              {ticks.map((d) => (
                <span
                  key={d}
                  className={cn(
                    "absolute bottom-1.5 -translate-x-1/2 font-mono text-xs tabular-nums",
                    d === today
                      ? "rounded-sm bg-accent px-1 text-canvas"
                      : "text-ink-3",
                  )}
                  style={{ left: xOf(d) + dayW / 2 }}
                >
                  {+d.slice(8, 10)}
                </span>
              ))}
            </div>
          </div>

          {/* 背景：周末（按天看时）和今天的竖线 */}
          <div
            aria-hidden
            className="pointer-events-none absolute bottom-0"
            style={{ left: LEFT_W, top: HEAD_H, width }}
          >
            {zoom === "day" &&
              Array.from({ length: days }, (_, i) => addDays(from, i))
                .filter((d) => weekday(d) === 0 || weekday(d) === 6)
                .map((d) => (
                  <div
                    key={d}
                    className="absolute inset-y-0 bg-fill/60"
                    style={{ left: xOf(d), width: dayW }}
                  />
                ))}
            {compact ? (
              <div
                className="absolute inset-y-0 bg-accent/8"
                style={{ left: xOf(today), width: Math.max(dayW, 2) }}
              />
            ) : (
              <div
                className="absolute inset-y-0 w-px bg-accent"
                style={{ left: xOf(today) + dayW / 2 }}
              />
            )}
          </div>

          {/* 依赖箭头（手机上不画，见上面） */}
          {!compact && (
            <svg
              aria-hidden
              className="pointer-events-none absolute z-[1] overflow-visible"
              style={{
                left: LEFT_W,
                top: HEAD_H,
                width,
                height: rows.length * ROW_H,
              }}
            >
              <defs>
                <marker
                  id="tl-arrow"
                  viewBox="0 0 8 8"
                  refX="7"
                  refY="4"
                  markerWidth="6"
                  markerHeight="6"
                  orient="auto"
                >
                  <path d="M0,0 L8,4 L0,8 z" className="fill-ink-3" />
                </marker>
                <marker
                  id="tl-arrow-bad"
                  viewBox="0 0 8 8"
                  refX="7"
                  refY="4"
                  markerWidth="6"
                  markerHeight="6"
                  orient="auto"
                >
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
          )}

          {/* 行 */}
          {rows.map((r, i) =>
            r.kind === "group" ? (
              <div
                key={`g:${r.key}`}
                className="absolute flex items-end"
                style={{
                  top: HEAD_H + i * ROW_H,
                  height: ROW_H,
                  left: 0,
                  width: LEFT_W + width,
                }}
              >
                <div
                  className={cn(
                    "sticky left-0 flex items-center gap-2 px-3 pb-1.5 text-sm",
                    !compact && "bg-canvas",
                  )}
                  style={compact ? undefined : { width: LEFT_W }}
                >
                  <span className="truncate font-medium text-ink">
                    {r.title}
                  </span>
                  <span className="font-mono text-xs text-ink-3">
                    {r.count}
                  </span>
                </div>
              </div>
            ) : (
              <TaskLine
                key={r.task._id}
                task={r.task}
                top={HEAD_H + i * ROW_H}
                bar={shown(r.task)}
                dragging={drag?.id === r.task._id}
                m={M}
                compact={compact}
                x={(d) => xOf(d)}
                dayW={dayW}
                width={width}
                from={from}
                onOpen={onOpen}
                onSchedule={
                  onUpdate
                    ? (date) =>
                        onUpdate(r.task._id, { startDate: date, dueDate: date })
                    : undefined
                }
                onPointerDown={(e, mode) => startDrag(e, r.task, mode)}
                onPointerMove={moveDrag}
                onPointerUp={() => endDrag(r.task)}
                onPointerCancel={() => endDrag(r.task, true)}
                editable={!!onUpdate}
              />
            ),
          )}
          {rows.length === 0 && (
            <p
              className="sticky left-0 px-3 py-6 text-sm text-ink-3"
              style={{ marginTop: 0 }}
            >
              {compact && unscheduled > 0 ? (
                <Trans>这个视图里的任务都还没排期。</Trans>
              ) : (
                <Trans>这个视图里没有任务。</Trans>
              )}
            </p>
          )}
        </div>
      </div>
      {compact && unscheduled > 0 && (
        <Unscheduled tasks={unscheduledTasks} onOpen={onOpen} />
      )}
    </div>
  );
}

/** 窄屏时用手机排法（转屏、改窗口大小时跟着变） */
function useCompact() {
  const [compact, setCompact] = useState(isNarrow);
  useEffect(() => {
    const on = () => setCompact(isNarrow());
    window.addEventListener("resize", on);
    return () => window.removeEventListener("resize", on);
  }, []);
  return compact;
}

/** 手机：没排期的任务收在时间线下面，点开详情去排期 */
function Unscheduled({
  tasks,
  onOpen,
}: {
  tasks: Task[];
  onOpen?: (id: string) => void;
}) {
  const { t } = useLingui();
  const [open, setOpen] = useState(false);
  const n = tasks.length;
  return (
    <section className="mt-3 border-t border-line pt-1">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        className="flex w-full items-center gap-2 py-2 text-left text-sm text-ink-2 transition-colors duration-150 active:text-ink"
      >
        <svg
          aria-hidden
          viewBox="0 0 12 12"
          className={cn(
            "size-3 text-ink-3 transition-transform duration-150",
            open && "rotate-90",
          )}
        >
          <path
            d="M4 2.5 7.5 6 4 9.5"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
        <span className="font-medium">
          <Trans>没排期</Trans>
        </span>
        <span className="font-mono text-xs text-ink-3">{n}</span>
        {!open && (
          <span className="ml-auto text-xs text-ink-3">
            <Trans>点开任务设开始 / 截止</Trans>
          </span>
        )}
      </button>
      {open && (
        <ul>
          {tasks.map((x) => {
            const done = x.status === "done" || x.status === "cancelled";
            return (
              <li key={x._id}>
                <button
                  type="button"
                  onClick={() => onOpen?.(x._id)}
                  className={cn(
                    "flex w-full items-center gap-2 py-2.5 pl-5 text-left text-sm active:bg-fill",
                    done ? "text-ink-3" : "text-ink",
                  )}
                >
                  <span
                    aria-hidden
                    className={cn(
                      "size-2 shrink-0 rounded-full border",
                      BAR[x.status ?? "none"],
                    )}
                  />
                  <span className="min-w-0 truncate">
                    {x.title || t`（无标题）`}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

function TaskLine({
  task,
  top,
  bar,
  dragging,
  m,
  compact,
  x,
  dayW,
  width,
  from,
  onOpen,
  onSchedule,
  onPointerDown,
  onPointerMove,
  onPointerUp,
  onPointerCancel,
  editable,
}: {
  task: Task;
  top: number;
  bar: Bar | null;
  dragging: boolean;
  m: Metrics;
  compact: boolean;
  x: (date: string) => number;
  dayW: number;
  width: number;
  from: string;
  onOpen?: (id: string) => void;
  onSchedule?: (date: string) => void;
  onPointerDown: (e: ReactPointerEvent, mode: DragMode) => void;
  onPointerMove: (e: ReactPointerEvent) => void;
  onPointerUp: () => void;
  onPointerCancel: () => void;
  editable: boolean;
}) {
  const { rowH: ROW_H, leftW: LEFT_W } = m;
  const { t } = useLingui();
  const done = task.status === "done" || task.status === "cancelled";
  const left = bar ? x(bar.start) : 0;
  const w = bar ? x(bar.end) - left + dayW : 0;
  const range = bar
    ? bar.start === bar.end
      ? bar.start
      : `${bar.start} → ${bar.end}`
    : "";
  // 条太窄放不下标题时，标题写在条的右边
  const inside = !compact && w >= 96;
  const label = task.title || t`（无标题）`;
  const waiting = done ? 0 : task.openDeps;
  const touch = isTouch();
  return (
    <div
      role="row"
      className={cn(
        "group/line absolute flex",
        compact ? "" : "border-b border-line/60 hover:bg-fill/70",
      )}
      style={{ top, height: ROW_H, left: 0, width: LEFT_W + width }}
    >
      {!compact && (
        <div
          role="rowheader"
          className="sticky left-0 z-10 flex shrink-0 items-center border-r border-line bg-canvas px-3 group-hover/line:bg-fill"
          style={{ width: LEFT_W }}
        >
          <button
            type="button"
            onClick={() => onOpen?.(task._id)}
            className={cn(
              "min-w-0 truncate text-left text-sm transition-colors duration-150 hover:text-ink",
              done ? "text-ink-3" : "text-ink",
            )}
            title={task.title}
          >
            <TaskSpaceMark workspaceId={task.workspaceId} className="mr-1.5 translate-y-0.5 align-top" />
            {task.title || t`（无标题）`}
          </button>
        </div>
      )}
      <div
        role="gridcell"
        className={cn("relative shrink-0", !bar && onSchedule && "cursor-copy")}
        style={{ width }}
        onClick={(e) => {
          if (bar || !onSchedule || compact) return;
          const r = e.currentTarget.getBoundingClientRect();
          onSchedule(addDays(from, Math.floor((e.clientX - r.left) / dayW)));
        }}
        title={!bar && onSchedule ? t`点一下排在这一天` : undefined}
      >
        {bar && (
          <div
            className={cn(
              "absolute flex items-center text-xs transition-shadow duration-150",
              compact
                ? cn("rounded-full", THIN_BAR[task.status ?? "none"])
                : cn("rounded-sm border text-ink", BAR[task.status ?? "none"]),
              editable && "cursor-grab",
              // 鼠标：按下就拖；触摸：照常滚动，长按才拖（拖动中由 Timeline 拦住 touchmove）
              editable && !touch && "touch-none",
              touch && "select-none [-webkit-touch-callout:none]",
              dragging && "cursor-grabbing shadow-pop",
              done && !compact && "text-ink-3",
            )}
            style={{
              left,
              width: Math.max(w, 6),
              top: m.barTop,
              height: m.barH,
            }}
            title={`${task.title}\n${range}`}
            onPointerDown={(e) => onPointerDown(e, "move")}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            onPointerCancel={onPointerCancel}
          >
            {editable && !touch && (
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
            {inside && (
              <span className="pointer-events-none flex min-w-0 items-center gap-1.5 truncate px-2">
                <TaskSpaceMark workspaceId={task.workspaceId} />
                <span className="truncate">{task.title}</span>
              </span>
            )}
          </div>
        )}
        {bar && compact && (
          // 标题层铺满整行，标题放在条的开头；左右都 sticky：条的开头滚出屏幕时贴左边，条在屏幕右边外面时贴右边
          <div className="pointer-events-none absolute inset-x-0 top-0 flex h-6 items-end">
            {/* 用占位推到条的开头（不能用 margin：sticky 不会把元素的 margin 挪出父元素） */}
            <span aria-hidden className="shrink-0" style={{ width: left }} />
            <button
              type="button"
              onClick={() => onOpen?.(task._id)}
              className={cn(
                "pointer-events-auto sticky right-3 left-3 flex max-w-[calc(100vw-3rem)] min-w-0 items-baseline gap-1.5 text-left text-sm whitespace-nowrap",
                done ? "text-ink-3" : "text-ink",
              )}
            >
              <TaskSpaceMark workspaceId={task.workspaceId} className="self-center" />
              <span className="truncate">{label}</span>
              {waiting > 0 && (
                <span className="shrink-0 text-xs text-ink-3">
                  <Trans>等 {waiting}</Trans>
                </span>
              )}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

/** 拖动预览时把 null 去掉（barOf 只认 undefined） */
function cleanPatch(p: DatePatch): { startDate?: string; dueDate?: string } {
  return {
    ...(p.startDate ? { startDate: p.startDate } : {}),
    ...(p.dueDate ? { dueDate: p.dueDate } : {}),
  };
}

/** 表头的月份：每个月一段 */
function monthSpans(from: string, days: number, locale: string) {
  const fmt = new Intl.DateTimeFormat(locale, {
    year: "numeric",
    month: "short",
    timeZone: "UTC",
  });
  const out: { start: string; days: number; label: string }[] = [];
  for (let i = 0; i < days; i++) {
    const d = addDays(from, i);
    const last = out.at(-1);
    if (last && last.start.slice(0, 7) === d.slice(0, 7)) last.days++;
    else {
      const [y, m] = d.split("-").map(Number);
      out.push({
        start: d,
        days: 1,
        label: fmt.format(new Date(Date.UTC(y, m - 1, 1))),
      });
    }
  }
  return out;
}

/** 日期刻度：按天每天一个，按周每周一，按月每月 1 号和 15 号 */
function dayTicks(from: string, days: number, zoom: Zoom) {
  const out: string[] = [];
  for (let i = 0; i < days; i++) {
    const d = addDays(from, i);
    if (
      zoom === "day" ||
      (zoom === "week" && weekday(d) === 1) ||
      (zoom === "month" && (d.endsWith("-01") || d.endsWith("-15")))
    )
      out.push(d);
  }
  return out;
}
