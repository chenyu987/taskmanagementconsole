import { Trans, useLingui } from "@lingui/react/macro";
import { useState, type ReactNode } from "react";
import type { FunctionReturnType } from "convex/server";
import type { api } from "../../../convex/_generated/api";
import { DoneBox, RelDate } from "@/features/tasks/TasksView";
import { AI_ASSIGNEE, dayDiff, type Person } from "@/features/tasks/model";
import { cn } from "@/lib/utils";

/**
 * 今日视图（默认首页）。只管显示，数据和写操作由 TodayPage / 示例页传入。
 * 私人和 EverHarvest 的任务在同一个列表里，每行标出空间，可按空间筛选（CLAUDE.md「理念」）。
 */
export type TodayData = FunctionReturnType<typeof api.today.get>;
export type TodayTask = TodayData["today"][number];
type Workspace = { _id: string; name: string };

export function TodayView({
  data,
  workspaces,
  people,
  meId,
  today,
  nav,
  onToggleDone,
}: {
  data: TodayData | undefined;
  workspaces: readonly Workspace[];
  people: readonly Person[];
  meId: string | undefined;
  today: string;
  nav: ReactNode;
  onToggleDone: (task: TodayTask) => void;
}) {
  const { t, i18n } = useLingui();
  const [filter, setFilter] = useState<string | null>(null);
  const spaceIndex = new Map(workspaces.map((w, i) => [w._id, i]));
  const spaceName = (id: string) => workspaces.find((w) => w._id === id)?.name ?? "";

  const pick = <T extends { workspaceId: string }>(items: readonly T[] = []) =>
    filter ? items.filter((x) => x.workspaceId === filter) : items;
  const overdue = pick(data?.overdue);
  const todays = pick(data?.today);
  const projects = pick(data?.projects);
  const doneCount = todays.filter((x) => x.status === "done").length;

  const [y, m, d] = today.split("-").map(Number);
  const date = new Date(y, m - 1, d);
  const dateLabel = [
    new Intl.DateTimeFormat(i18n.locale, { month: "long", day: "numeric" }).format(date),
    new Intl.DateTimeFormat(i18n.locale, { weekday: "short" }).format(date),
  ].join(" · ");

  const row = (task: TodayTask, late = false) => (
    <TaskRow
      key={task._id}
      task={task}
      late={late}
      today={today}
      space={spaceName(task.workspaceId)}
      spaceTone={spaceIndex.get(task.workspaceId) ?? 0}
      assignee={assigneeLabel(task.assigneeId, meId, people)}
      onToggle={() => onToggleDone(task)}
    />
  );

  return (
    <main className="mx-auto max-w-2xl px-6 pt-10 pb-24">
      <div className="flex flex-wrap justify-end gap-x-5 gap-y-2">{nav}</div>

      <header className="mt-10 flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
        <div>
          <h1 className="font-display text-3xl font-semibold tracking-tight text-ink">
            <Trans>今天</Trans>
          </h1>
          <p className="mt-1 text-sm text-ink-3">{dateLabel}</p>
        </div>
        {workspaces.length > 1 && (
          <div className="flex gap-4 text-sm" role="group" aria-label={t`按空间筛选`}>
            {[{ _id: null, name: t`全部` }, ...workspaces].map((w) => (
              <button
                key={w._id ?? "all"}
                type="button"
                aria-pressed={filter === w._id}
                onClick={() => setFilter(w._id)}
                className={cn(
                  "transition-colors duration-150",
                  filter === w._id ? "font-medium text-ink" : "text-ink-3 hover:text-ink-2",
                )}
              >
                {w.name}
              </button>
            ))}
          </div>
        )}
      </header>

      {data === undefined ? (
        <p className="mt-10 text-sm text-ink-3">
          <Trans>正在加载…</Trans>
        </p>
      ) : workspaces.length === 0 ? (
        <section className="mt-10 space-y-2">
          <p className="text-ink">
            <Trans>这个账号还没有加入任何空间。</Trans>
          </p>
          <p className="text-sm text-ink-3">
            <Trans>请让空间的所有者用你的登录邮箱邀请你。</Trans>
          </p>
        </section>
      ) : (
        <>
          {data.vision && (
            <p className="mt-10 font-display text-lg leading-relaxed text-ink-2">{data.vision}</p>
          )}

          <dl className="mt-10 grid grid-cols-3 gap-6 border-y border-line py-5">
            <Stat label={t`今天`} value={todays.length} />
            <Stat label={t`已完成`} value={doneCount} />
            <Stat label={t`逾期`} value={overdue.length} danger={overdue.length > 0} />
          </dl>

          {overdue.length > 0 && <Section title={t`逾期`}>{overdue.map((x) => row(x, true))}</Section>}

          <Section title={t`今天要做`}>
            {todays.length > 0 ? (
              todays.map((x) => row(x))
            ) : (
              <li className="py-2.5 text-sm text-ink-3">
                <Trans>今天没有到期或进行中的任务。</Trans>{" "}
                <a href="#/tasks" className="text-ink-2 underline-offset-4 hover:text-ink hover:underline">
                  <Trans>去任务列表安排</Trans>
                </a>
              </li>
            )}
          </Section>

          {projects.length > 0 && (
            <Section title={t`进行中的项目`}>
              {projects.map((p) => (
                <ProjectRow
                  key={p._id}
                  project={p}
                  space={spaceName(p.workspaceId)}
                  spaceTone={spaceIndex.get(p.workspaceId) ?? 0}
                />
              ))}
            </Section>
          )}
        </>
      )}
    </main>
  );
}

function assigneeLabel(id: string | undefined, meId: string | undefined, people: readonly Person[]) {
  if (!id || id === meId) return null;
  if (id === AI_ASSIGNEE) return "AI";
  const p = people.find((x) => x.userId === id);
  // 用成员显示名（如 LYC、cxuq），和任务表一致
  return p ? p.name.slice(0, 2) : "?";
}

function Stat({ label, value, danger }: { label: string; value: number; danger?: boolean }) {
  return (
    <div>
      <dt className="text-xs text-ink-3">{label}</dt>
      <dd className={cn("mt-1 font-mono text-2xl font-medium tabular-nums", danger ? "text-danger" : "text-ink")}>
        {value}
      </dd>
    </div>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="mt-10">
      <h2 className="mb-2 text-xs font-medium text-ink-3">{title}</h2>
      <ul>{children}</ul>
    </section>
  );
}

/** 空间圆点：第一个空间用主色，其余用灰，只用来区分，不表达含义 */
function SpacePath({ space, tone, crumbs }: { space: string; tone: number; crumbs: readonly string[] }) {
  return (
    <span className="flex min-w-0 items-center gap-1.5 text-xs text-ink-3">
      <span aria-hidden className={cn("size-1.5 shrink-0 rounded-full", tone === 0 ? "bg-accent" : "bg-ink-3")} />
      <span className="truncate">{[space, ...crumbs].join(" › ")}</span>
    </span>
  );
}

function DueLabel({ date, today, late }: { date: string; today: string; late: boolean }) {
  return (
    <span className={cn("font-mono text-xs tabular-nums", late ? "text-danger" : "text-ink-3")}>
      <RelDate date={date} today={today} />
    </span>
  );
}

function TaskRow({
  task,
  late,
  today,
  space,
  spaceTone,
  assignee,
  onToggle,
}: {
  task: TodayTask;
  late: boolean;
  today: string;
  space: string;
  spaceTone: number;
  assignee: string | null;
  onToggle: () => void;
}) {
  const done = task.status === "done";
  // 今天到期的不再标日期（都在「今天要做」里）；其余显示相对日期
  const showDue = task.dueDate && (late || dayDiff(task.dueDate, today) !== 0);
  return (
    <li className="-mx-2 flex items-start gap-3 rounded-md px-2 py-2.5 transition-colors duration-150 hover:bg-fill">
      <span className="mt-1">
        <DoneBox status={task.status} onToggle={onToggle} />
      </span>
      <div className="min-w-0 flex-1">
        <p className={cn("text-base leading-6", done ? "text-ink-2" : "text-ink")}>{task.title}</p>
        <SpacePath space={space} tone={spaceTone} crumbs={task.crumbs} />
      </div>
      <div className="flex shrink-0 items-center gap-3 pt-0.5">
        {assignee && (
          <span className="grid size-6 place-items-center rounded-full border border-line text-xs font-medium text-ink-2">
            {assignee}
          </span>
        )}
        {showDue && <DueLabel date={task.dueDate!} today={today} late={late} />}
      </div>
    </li>
  );
}

function ProjectRow({
  project,
  space,
  spaceTone,
}: {
  project: TodayData["projects"][number];
  space: string;
  spaceTone: number;
}) {
  const pct = project.total > 0 ? Math.round((project.done / project.total) * 100) : 0;
  return (
    <li>
      <a
        href={`#/outline/${project._id}`}
        className="-mx-2 block rounded-md px-2 py-3 transition-colors duration-150 hover:bg-fill"
      >
        <div className="flex items-baseline justify-between gap-4">
          <p className="font-display text-base font-medium text-ink">{project.title}</p>
          <span className="font-mono text-xs tabular-nums text-ink-3">
            {project.done}/{project.total}
          </span>
        </div>
        <div className="mt-1">
          <SpacePath space={space} tone={spaceTone} crumbs={project.crumbs} />
        </div>
        <div className="mt-2 h-1 overflow-hidden rounded-full bg-line">
          <div className="h-full rounded-full bg-ink transition-[width] duration-200" style={{ width: `${pct}%` }} />
        </div>
      </a>
    </li>
  );
}
