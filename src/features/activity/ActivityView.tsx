import { t as tGlobal } from "@lingui/core/macro";
import { Trans, useLingui } from "@lingui/react/macro";
import { ChevronLeft } from "lucide-react";
import { useMemo, type ReactNode } from "react";
import { AI_ASSIGNEE, PRIORITIES, type Person, type Status } from "@/features/tasks/model";
import { statusLabel } from "@/features/tasks/TasksView";
import { SpacePicker } from "@/features/tasks/SpacePicker";
import { repeatLabel } from "@/features/tasks/RepeatPicker";
import { inSpaces, useCurrentSpaces } from "@/lib/currentSpace";
import { cn } from "@/lib/utils";

/**
 * 变更记录（「昨天到今天变了什么」）：按天分组的时间线，私人和 EverHarvest 合在一起，可以按空间筛选。
 * 纯展示；数据来自 convex/activity.ts 的 recent（ActivityPage）或示例页。
 */
export type NodeRef = { _id: string; title: string; deleted?: boolean };
export type FieldChange = { from: unknown; to: unknown };
export type ActivityItem = {
  _id: string;
  at: number;
  actorId: string;
  actorKind: "user" | "ai";
  action: string;
  workspaceId: string;
  node: NodeRef & { type: string };
  fields?: Record<string, FieldChange>;
  from?: NodeRef | null;
  to?: NodeRef | null;
  parent?: NodeRef | null;
  other?: NodeRef;
  /** 连线种类：serves =「同时服务于」（上下层），不写 = 依赖 */
  linkKind?: string;
  body?: string;
  /** 改了哪个自定义属性（属性名） */
  property?: string;
};

export type Workspace = { _id: string; name: string };
export type Range = "yesterday" | "week";

/** 范围的起点：昨天 0 点 / 6 天前 0 点（本地时间） */
export function rangeStart(range: Range, now = new Date()): number {
  const days = range === "yesterday" ? 1 : 6;
  return new Date(now.getFullYear(), now.getMonth(), now.getDate() - days).getTime();
}

export function ActivityView({
  items,
  people,
  workspaces,
  range,
  onRange,
  onBack,
  now = new Date(),
}: {
  items: ActivityItem[] | undefined;
  people: Person[];
  workspaces: Workspace[];
  range: Range;
  onRange: (r: Range) => void;
  onBack: () => void;
  now?: Date;
}) {
  const { t } = useLingui();
  const [spaces, setSpaces] = useCurrentSpaces(workspaces);
  const names = useMemo(() => new Map(people.map((p) => [p.userId, p.name])), [people]);
  const rows = useMemo(() => (items ?? []).filter((i) => inSpaces(spaces, i.workspaceId)), [items, spaces]);
  const days = useMemo(() => groupByDay(rows), [rows]);

  const tab = (on: boolean) =>
    cn("rounded-sm px-2.5 py-1 text-sm transition-colors duration-150", on ? "bg-fill text-ink" : "text-ink-3 hover:text-ink");

  return (
    <main className="mx-auto min-h-dvh max-w-3xl px-4 py-6 sm:px-6 sm:py-10">
      <header className="mb-8 flex flex-wrap items-center gap-x-6 gap-y-3">
        <button
          type="button"
          onClick={onBack}
          aria-label={t`返回`}
          className="grid size-7 place-items-center rounded-sm text-ink-3 transition-colors duration-150 hover:bg-fill hover:text-ink"
        >
          <ChevronLeft size={16} />
        </button>
        <h1 className="font-display text-2xl font-semibold tracking-tight text-ink">
          <Trans>变更记录</Trans>
        </h1>
        <nav className="flex gap-1" aria-label={t`时间范围`}>
          <button type="button" aria-pressed={range === "yesterday"} onClick={() => onRange("yesterday")} className={tab(range === "yesterday")}>
            <Trans>昨天到今天</Trans>
          </button>
          <button type="button" aria-pressed={range === "week"} onClick={() => onRange("week")} className={tab(range === "week")}>
            <Trans>最近 7 天</Trans>
          </button>
        </nav>
        {workspaces.length > 1 && (
          <div className="ml-auto">
            <SpacePicker workspaces={workspaces} value={spaces} onChange={setSpaces} />
          </div>
        )}
      </header>

      {items === undefined ? (
        <p className="text-sm text-ink-3">
          <Trans>正在加载…</Trans>
        </p>
      ) : rows.length === 0 ? (
        <p className="py-10 text-sm text-ink-3">
          <Trans>这段时间没有变化。</Trans>
        </p>
      ) : (
        days.map((d) => (
          <section key={d.key} className="mb-8">
            <h2 className="mb-2 text-xs font-medium text-ink-3">{dayLabel(d.key, now)}</h2>
            <ol>
              {d.items.map((item) => (
                <Entry key={item._id} item={item} actor={actorName(item, names)} people={names} />
              ))}
            </ol>
          </section>
        ))
      )}
    </main>
  );
}

function actorName(item: ActivityItem, names: Map<string, string>) {
  if (item.actorKind === "ai") return "AI";
  return names.get(item.actorId) ?? "—";
}

function localDay(ms: number) {
  const d = new Date(ms);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function groupByDay(items: ActivityItem[]) {
  const out: { key: string; items: ActivityItem[] }[] = [];
  for (const item of items) {
    const key = localDay(item.at);
    const last = out.at(-1);
    if (last?.key === key) last.items.push(item);
    else out.push({ key, items: [item] });
  }
  return out;
}

function dayLabel(key: string, now: Date): ReactNode {
  const today = localDay(now.getTime());
  const yesterday = localDay(new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1).getTime());
  if (key === today) return <Trans>今天</Trans>;
  if (key === yesterday) return <Trans>昨天</Trans>;
  return `${+key.slice(5, 7)}/${+key.slice(8, 10)}`;
}

/** 节点标题：在回收站里的淡一档 */
function Title({ node }: { node: NodeRef | null | undefined }) {
  if (!node) return <span className="text-ink-3">—</span>;
  return <span className={node.deleted ? "text-ink-3" : "font-medium text-ink"}>{node.title || tGlobal`（无标题）`}</span>;
}

/** 一条记录：时间 + 一句话 + （改字段时）每个字段一行 + （评论时）评论内容 */
export function Entry({
  item,
  actor,
  people,
  showDate,
}: {
  item: ActivityItem;
  actor: string;
  people: Map<string, string>;
  /** 任务详情里不按天分组，时间前面带上日期 */
  showDate?: boolean;
}) {
  const who = <span className="font-medium text-ink">{actor}</span>;
  const what = <Title node={item.node} />;
  const d = new Date(item.at);
  const time = (showDate ? `${d.getMonth() + 1}/${d.getDate()} ` : "") + d.toTimeString().slice(0, 5);
  let sentence: ReactNode;
  switch (item.action) {
    case "create":
      sentence = <Trans>{who} 新建了 {what}</Trans>;
      break;
    case "update":
      sentence = <Trans>{who} 修改了 {what}</Trans>;
      break;
    case "move": {
      const to = <Title node={item.to} />;
      sentence = <Trans>{who} 把 {what} 移到了 {to} 下面</Trans>;
      break;
    }
    case "delete":
      sentence = <Trans>{who} 删除了 {what}</Trans>;
      break;
    case "restore":
      sentence = <Trans>{who} 恢复了 {what}</Trans>;
      break;
    case "link_add": {
      const other = <Title node={item.other} />;
      // serves：what 是上一层，other 是下一层
      sentence =
        item.linkKind === "serves" ? <Trans>{who} 把 {other} 也挂到了 {what} 下面</Trans> : <Trans>{who} 让 {what} 依赖 {other}</Trans>;
      break;
    }
    case "link_remove": {
      const other = <Title node={item.other} />;
      sentence =
        item.linkKind === "serves" ? (
          <Trans>{who} 去掉了 {what} 和 {other} 的上下层连线</Trans>
        ) : (
          <Trans>{who} 去掉了 {what} 对 {other} 的依赖</Trans>
        );
      break;
    }
    case "area_add": {
      const other = <Title node={item.other} />;
      sentence = <Trans>{who} 给 {what} 加了领域 {other}</Trans>;
      break;
    }
    case "area_remove": {
      const other = <Title node={item.other} />;
      sentence = <Trans>{who} 去掉了 {what} 的领域 {other}</Trans>;
      break;
    }
    case "prop_set": {
      const property = <span className="font-medium text-ink">{item.property}</span>;
      sentence = <Trans>{who} 修改了 {what} 的 {property}</Trans>;
      break;
    }
    case "comment":
      sentence = <Trans>{who} 评论了 {what}</Trans>;
      break;
    case "note":
      sentence = <Trans>{who} 编辑了 {what} 的笔记</Trans>;
      break;
    default:
      sentence = <>{who} · {what}</>;
  }
  return (
    <li className={cn("grid gap-x-3 border-b border-line/70 py-2.5 text-sm text-ink-2", showDate ? "grid-cols-[5.5rem_1fr]" : "grid-cols-[3rem_1fr]")}>
      <time className="pt-px font-mono text-xs text-ink-3 tabular-nums">{time}</time>
      <div className="min-w-0">
        <p className="leading-6">{sentence}</p>
        {item.fields && <Fields fields={item.fields} people={people} />}
        {item.body && <p className="mt-1 whitespace-pre-wrap border-l-2 border-line pl-3 text-ink-2">{item.body}</p>}
      </div>
    </li>
  );
}

function fieldLabel(f: string) {
  switch (f) {
    case "title":
      return tGlobal`标题`;
    case "type":
      return tGlobal`类型`;
    case "status":
    case "statusOption":
      return tGlobal`状态`;
    case "assigneeId":
      return tGlobal`负责人`;
    case "priority":
      return tGlobal`优先级`;
    case "startDate":
      return tGlobal`开始`;
    case "dueDate":
      return tGlobal`截止`;
    case "estimatedHours":
      return tGlobal`预估工时`;
    case "actualHours":
      return tGlobal`实际工时`;
    case "notes":
      return tGlobal`备注`;
    case "logged":
      return tGlobal`已写入日历`;
    case "repeat":
      return tGlobal`重复`;
    default:
      return f;
  }
}

function fieldValue(f: string, v: unknown, people: Map<string, string>): string {
  if (v === null || v === undefined || v === "") return "—";
  if (f === "status") return statusLabel(v as Status);
  if (f === "logged") return v ? tGlobal`是` : tGlobal`否`;
  if (f === "repeat") return repeatLabel(String(v));
  if (f === "assigneeId") return v === AI_ASSIGNEE ? "AI" : (people.get(String(v)) ?? "—");
  if (f === "priority" && PRIORITIES.includes(v as never)) return String(v).toUpperCase();
  if ((f === "startDate" || f === "dueDate") && typeof v === "string") return `${+v.slice(5, 7)}/${+v.slice(8, 10)}`;
  return String(v);
}

function Fields({ fields, people }: { fields: Record<string, FieldChange>; people: Map<string, string> }) {
  return (
    <ul className="mt-1 space-y-0.5 text-xs text-ink-3">
      {Object.entries(fields).map(([f, c]) => (
        <li key={f} className="flex min-w-0 gap-2">
          <span className="shrink-0">{fieldLabel(f)}</span>
          <span className="truncate">
            {fieldValue(f, c.from, people)} → <span className="text-ink-2">{fieldValue(f, c.to, people)}</span>
          </span>
        </li>
      ))}
    </ul>
  );
}
