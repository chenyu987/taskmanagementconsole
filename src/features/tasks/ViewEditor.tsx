import { isCustomStatus, type SpaceStatuses } from "./statusOptions";
import { t as tGlobal } from "@lingui/core/macro";
import { ResizableDrawer } from "@/components/ResizableDrawer";
import { Trans, useLingui } from "@lingui/react/macro";
import { Plus, X } from "lucide-react";
import { useEffect, useMemo, type ReactNode } from "react";
import { cn } from "@/lib/utils";
import { AI_ASSIGNEE, PRIORITIES, STATUS_ORDER, type GroupBy, type Person, type SortKey, type Task } from "./model";
import { statusLabel } from "./TasksView";
import { GROUPABLE, isPropKey, orderedStatus, propIdOf, propKey, type PropDefs, type PropertyDef } from "./properties";
import {
  FIELDS,
  GROUPS,
  NO_VALUE,
  RELATIVE_DAYS,
  RELATIVE_RANGES,
  SORT_KEYS,
  fieldKind,
  isGroup,
  opsFor,
  type FilterField,
  type FilterGroup,
  type FilterOp,
  type FilterRule,
  type SavedView,
  type SortRule,
} from "./views";

/**
 * 编辑一个命名视图（右侧抽屉）：名字、表格 / 看板、筛选（全部满足 / 任一满足，可以嵌套一层条件组）、
 * 多列排序、分组。每次改动立刻生效并保存（onChange）。Esc 或右上角关闭。
 */
export function ViewEditor({
  view,
  tasks,
  people,
  workspaces,
  properties = [],
  statusOptions,
  onChange,
  onDelete,
  onClose,
}: {
  view: SavedView;
  tasks: Task[];
  people: Person[];
  workspaces: { _id: string; name: string }[];
  /** 自定义属性：也能用来筛选、排序、分组 */
  properties?: PropertyDef[];
  /** 各空间新加的状态（也能筛选） */
  statusOptions?: SpaceStatuses[];
  onChange: (v: SavedView) => void;
  onDelete: () => void;
  onClose: () => void;
}) {
  const { t } = useLingui();
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);

  const choices = useFilterChoices(tasks, people, workspaces, properties, statusOptions);
  const defs: PropDefs = useMemo(() => new Map(properties.map((p) => [p._id, p])), [properties]);

  const set = (patch: Partial<SavedView>) => onChange({ ...view, ...patch });
  const pill = (on: boolean) =>
    cn("rounded-sm px-2.5 py-1 text-sm transition-colors duration-150", on ? "bg-fill text-ink" : "text-ink-3 hover:text-ink");

  return (
    <>
    {/* 点抽屉外面（左边的表格）只是关掉编辑器，这一下不会点到下面的东西；透明，不变暗 */}
    <div aria-hidden className="fixed inset-0 z-30" onClick={onClose} />
    <ResizableDrawer kind="view" defaultWidth={512} label={t`编辑视图`} onClose={onClose}>
      <header className="flex items-center gap-3 border-b border-line px-4 py-4 sm:px-6">
        <input
          value={view.name}
          onChange={(e) => set({ name: e.target.value.slice(0, 60) })}
          aria-label={t`视图名字`}
          className="min-w-0 flex-1 bg-transparent text-lg font-semibold text-ink outline-none"
        />
        <button
          type="button"
          onClick={onClose}
          aria-label={t`关闭`}
          className="grid size-7 shrink-0 place-items-center rounded-sm text-ink-3 transition-colors duration-150 hover:bg-fill hover:text-ink touch:size-9"
        >
          <X size={16} />
        </button>
      </header>

      <div className="flex-1 space-y-7 overflow-y-auto px-6 py-5">
        <Section title={<Trans>布局</Trans>}>
          <div className="flex gap-1">
            <button type="button" aria-pressed={view.kind === "table"} onClick={() => set({ kind: "table" })} className={pill(view.kind === "table")}>
              <Trans>表格</Trans>
            </button>
            <button type="button" aria-pressed={view.kind === "board"} onClick={() => set({ kind: "board" })} className={pill(view.kind === "board")}>
              <Trans>看板</Trans>
            </button>
            <button type="button" aria-pressed={view.kind === "timeline"} onClick={() => set({ kind: "timeline" })} className={pill(view.kind === "timeline")}>
              <Trans>时间线</Trans>
            </button>
            <button type="button" aria-pressed={view.kind === "calendar"} onClick={() => set({ kind: "calendar" })} className={pill(view.kind === "calendar")}>
              <Trans>日历</Trans>
            </button>
          </div>
        </Section>

        <Section title={<Trans>筛选</Trans>}>
          <GroupEditor group={view.filter} depth={0} choices={choices} defs={defs} onChange={(filter) => set({ filter })} />
        </Section>

        <Section title={<Trans>排序</Trans>}>
          <SortEditor sort={view.sort} defs={defs} onChange={(sort) => set({ sort })} />
        </Section>

        <Section title={<Trans>分组</Trans>}>
          <GroupPicker
            group={view.group}
            subGroup={view.kind === "board" ? (view.subGroup ?? "status") : undefined}
            properties={properties}
            onGroup={(g) => set({ group: g })}
            onSubGroup={(g) => set({ subGroup: g })}
          />
        </Section>
      </div>

      <footer className="border-t border-line px-6 py-3">
        <button type="button" onClick={onDelete} className="text-sm text-ink-3 transition-colors duration-150 hover:text-danger">
          <Trans>删除这个视图</Trans>
        </button>
      </footer>
    </ResizableDrawer>
    </>
  );
}

export type Choices = Partial<Record<FilterField, { value: string; label: string }[]>>;

/** 单选字段的候选值（项目 / 领域从当前任务里收集）；编辑器和工具栏的条件标签共用 */
export function useFilterChoices(
  tasks: Task[],
  people: Person[],
  workspaces: { _id: string; name: string }[],
  properties: PropertyDef[],
  statusOptions?: SpaceStatuses[],
): Choices {
  return useMemo(() => {
    const uniq = (refs: ({ _id: string; title: string } | null)[]) =>
      [...new Map(refs.filter((r): r is { _id: string; title: string } => !!r).map((r) => [r._id, r.title])).entries()].map(([value, label]) => ({ value, label }));
    const personChoices = [...people.filter((p) => !p.pending).map((p) => ({ value: p.userId, label: p.name })), { value: AI_ASSIGNEE, label: "AI" }];
    const propChoices = Object.fromEntries(
      properties.flatMap((p) => {
        if (p.type === "select" || p.type === "multi_select") return [[propKey(p._id), p.options.map((o) => ({ value: o.id, label: o.name }))]];
        if (p.type === "status") return [[propKey(p._id), orderedStatus(p.options).map((o) => ({ value: o.id, label: o.name }))]];
        if (p.type === "person") return [[propKey(p._id), personChoices]];
        if (p.type === "checkbox")
          return [
            [
              propKey(p._id),
              [
                { value: "true", label: tGlobal`已勾选` },
                { value: "false", label: tGlobal`未勾选` },
              ],
            ],
          ];
        return [];
      }),
    );
    return {
      ...propChoices,
      // 内置状态 + 各空间新加的状态（「待验证」），新加的排在它挂的内置状态后面
      status: STATUS_ORDER.flatMap((s) => [
        { value: s, label: statusLabel(s) },
        ...(statusOptions ?? []).flatMap((sp) =>
          sp.options.filter((o) => isCustomStatus(o.id) && o.base === s).map((o) => ({ value: o.id, label: o.name ?? o.id })),
        ),
      ]),
      assignee: [...people.map((p) => ({ value: p.userId, label: p.name })), { value: AI_ASSIGNEE, label: "AI" }],
      workspace: workspaces.map((w) => ({ value: w._id, label: w.name })),
      area: uniq(tasks.flatMap((x) => x.areas)),
      priority: PRIORITIES.map((p) => ({ value: p, label: p.toUpperCase() })),
      project: uniq(tasks.map((x) => x.project)),
      logged: [
        { value: "true", label: tGlobal`已写入` },
        { value: "false", label: tGlobal`还没写入` },
      ],
    } as Partial<Record<FilterField, { value: string; label: string }[]>>;
  }, [people, workspaces, tasks, properties, statusOptions]);
}

/** 分组（看板另有子分组）。分组和子分组的选项一样：内置的 + 能分组的自定义属性 */
export function GroupPicker({
  group,
  subGroup,
  properties,
  onGroup,
  onSubGroup,
}: {
  group: GroupBy;
  /** 不传 = 不是看板，没有子分组 */
  subGroup?: GroupBy;
  properties: PropertyDef[];
  onGroup: (g: GroupBy) => void;
  onSubGroup?: (g: GroupBy) => void;
}) {
  const { t } = useLingui();
  const defs: PropDefs = new Map(properties.map((p) => [p._id, p]));
  const options = (cur: GroupBy) =>
    [...GROUPS, ...properties.filter((p) => GROUPABLE.has(p.type)).map((p) => propKey(p._id))]
      .concat(isPropKey(cur) && !defs.has(propIdOf(cur)) ? [cur] : [])
      .map((g) => ({ value: g, label: groupLabel(g, defs) }));
  return (
    <div className="space-y-2">
      <div className="flex items-center gap-2">
        <span className="w-14 shrink-0 text-sm text-ink-3">
          <Trans>分组</Trans>
        </span>
        <Select value={group} ariaLabel={t`分组`} options={options(group)} onChange={(g) => onGroup(g as GroupBy)} className="min-w-0 flex-1" />
      </div>
      {subGroup !== undefined && onSubGroup && (
        <div className="flex items-center gap-2">
          <span className="w-14 shrink-0 text-sm text-ink-3">
            <Trans>子分组</Trans>
          </span>
          <Select
            value={subGroup}
            ariaLabel={t`子分组`}
            // 子分组不能和分组一样（和 Notion 一样）
            options={options(subGroup).filter((o) => o.value === "none" || o.value !== group)}
            onChange={(g) => onSubGroup(g as GroupBy)}
            className="min-w-0 flex-1"
          />
        </div>
      )}
    </div>
  );
}


function Section({ title, children }: { title: ReactNode; children: ReactNode }) {
  return (
    <section>
      <h3 className="mb-2 text-xs font-medium text-ink-3">{title}</h3>
      {children}
    </section>
  );
}

/** 原生下拉，按 token 做了样式 */
export function Select({
  value,
  options,
  onChange,
  ariaLabel,
  className,
}: {
  value: string;
  options: { value: string; label: string }[];
  onChange: (v: string) => void;
  ariaLabel: string;
  className?: string;
}) {
  return (
    <select
      value={value}
      aria-label={ariaLabel}
      onChange={(e) => onChange(e.target.value)}
      className={cn("h-8 rounded-sm border border-line bg-raised px-2 text-sm text-ink outline-none focus:border-ink-3", className)}
    >
      {options.map((o) => (
        <option key={o.value} value={o.value}>
          {o.label}
        </option>
      ))}
    </select>
  );
}

const SMALL_BTN =
  "inline-flex items-center gap-1 rounded-sm px-2 py-1 text-sm text-ink-3 transition-colors duration-150 hover:bg-fill hover:text-ink";
const REMOVE_BTN =
  "grid size-7 shrink-0 place-items-center rounded-sm text-ink-3 transition-colors duration-150 hover:bg-fill hover:text-ink touch:size-9";

export function GroupEditor({
  group,
  depth,
  choices,
  defs,
  onChange,
  onRemove,
}: {
  group: FilterGroup;
  depth: number;
  choices: Partial<Record<FilterField, { value: string; label: string }[]>>;
  defs: PropDefs;
  onChange: (g: FilterGroup) => void;
  onRemove?: () => void;
}) {
  const { t } = useLingui();
  const setRule = (i: number, r: FilterRule | FilterGroup | null) =>
    onChange({ ...group, rules: r ? group.rules.map((x, j) => (j === i ? r : x)) : group.rules.filter((_, j) => j !== i) });
  return (
    <div className={cn("space-y-2", depth > 0 && "rounded-md border border-line p-3")}>
      <div className="flex items-center gap-2 text-sm text-ink-2">
        <Select
          value={group.op}
          ariaLabel={t`条件之间的关系`}
          options={[
            { value: "and", label: tGlobal`全部满足` },
            { value: "or", label: tGlobal`任一满足` },
          ]}
          onChange={(op) => onChange({ ...group, op: op as "and" | "or" })}
        />
        {group.rules.length === 0 && (
          <span className="text-ink-3">
            <Trans>还没有条件，显示全部任务</Trans>
          </span>
        )}
        {onRemove && (
          <button type="button" onClick={onRemove} aria-label={t`删除条件组`} className={cn(REMOVE_BTN, "ml-auto")}>
            <X size={14} />
          </button>
        )}
      </div>
      {group.rules.map((r, i) =>
        isGroup(r) ? (
          <GroupEditor key={i} group={r} depth={depth + 1} choices={choices} defs={defs} onChange={(g) => setRule(i, g)} onRemove={() => setRule(i, null)} />
        ) : (
          <RuleEditor key={i} rule={r} choices={choices} defs={defs} onChange={(x) => setRule(i, x)} onRemove={() => setRule(i, null)} />
        ),
      )}
      <div className="flex gap-1">
        <button
          type="button"
          onClick={() => onChange({ ...group, rules: [...group.rules, { field: "status", op: "is", value: "in_progress" }] })}
          className={SMALL_BTN}
        >
          <Plus size={12} />
          <Trans>条件</Trans>
        </button>
        {depth === 0 && (
          <button
            type="button"
            onClick={() => onChange({ ...group, rules: [...group.rules, { op: group.op === "and" ? "or" : "and", rules: [] }] })}
            className={SMALL_BTN}
          >
            <Plus size={12} />
            <Trans>条件组</Trans>
          </button>
        )}
      </div>
    </div>
  );
}

export function RuleEditor({
  rule,
  choices,
  defs,
  onChange,
  onRemove,
}: {
  rule: FilterRule;
  choices: Partial<Record<FilterField, { value: string; label: string }[]>>;
  defs: PropDefs;
  onChange: (r: FilterRule) => void;
  onRemove: () => void;
}) {
  const { t } = useLingui();
  const ops = opsFor(rule.field, defs);
  const def = isPropKey(rule.field) ? defs.get(propIdOf(rule.field)) : undefined;
  const fields: FilterField[] = [...FIELDS, ...[...defs.values()].map((p) => propKey(p._id))];
  const opts = choices[rule.field];
  const kind = fieldKind(rule.field, def);
  const input = "h-8 min-w-0 flex-1 rounded-sm border border-line bg-raised px-2 text-sm text-ink outline-none focus:border-ink-3";
  let value: ReactNode = null;
  if (!NO_VALUE.includes(rule.op)) {
    if (opts) {
      value = (
        <Select
          value={rule.value ?? ""}
          ariaLabel={t`值`}
          options={[{ value: "", label: "—" }, ...opts]}
          onChange={(v) => onChange({ ...rule, value: v || undefined })}
          className="min-w-0 flex-1"
        />
      );
    } else if (kind === "date" && rule.op === "within") {
      value = (
        <Select
          value={rule.value ?? ""}
          ariaLabel={t`时间段`}
          options={[{ value: "", label: "—" }, ...RELATIVE_RANGES.map((r) => ({ value: r, label: rangeLabel(r) }))]}
          onChange={(v) => onChange({ ...rule, value: v || undefined })}
          className="min-w-0 flex-1"
        />
      );
    } else if (kind === "date") {
      const rel = (RELATIVE_DAYS as readonly string[]).includes(rule.value ?? "") ? rule.value! : "date";
      value = (
        <div className="flex min-w-0 flex-1 gap-1">
          <Select
            value={rel}
            ariaLabel={t`日期`}
            options={[...RELATIVE_DAYS.map((d) => ({ value: d as string, label: dayLabel(d) })), { value: "date", label: tGlobal`指定日期` }]}
            onChange={(v) => onChange({ ...rule, value: v === "date" ? undefined : v })}
          />
          {rel === "date" && (
            <input type="date" value={rule.value ?? ""} aria-label={t`日期`} onChange={(e) => onChange({ ...rule, value: e.target.value || undefined })} className={input} />
          )}
        </div>
      );
    } else if (kind === "number") {
      value = (
        <input type="number" min={def ? undefined : 0} value={rule.value ?? ""} aria-label={t`值`} onChange={(e) => onChange({ ...rule, value: e.target.value || undefined })} className={input} />
      );
    } else {
      value = <input value={rule.value ?? ""} aria-label={t`值`} onChange={(e) => onChange({ ...rule, value: e.target.value || undefined })} className={input} />;
    }
  }
  return (
    <div className="flex items-center gap-1.5">
      <Select
        value={rule.field}
        ariaLabel={t`字段`}
        // 属性被删了：条件不生效，下拉里留着它的位置（显示「已删除的属性」）
        options={(fields.includes(rule.field) ? fields : [rule.field, ...fields]).map((f) => ({ value: f, label: fieldLabel(f, defs) }))}
        onChange={(f) => {
          const field = f as FilterField;
          onChange(defaultRule(field, defs));
        }}
      />
      <Select
        value={rule.op}
        ariaLabel={t`条件`}
        options={ops.map((o) => ({ value: o, label: opLabel(o, rule.field, def) }))}
        onChange={(o) => {
          const op = o as FilterOp;
          // 换成 / 换出「在…之内」时值的种类不一样，清掉
          const keep = (op === "within") === (rule.op === "within");
          onChange({ ...rule, op, ...(keep ? {} : { value: undefined }) });
        }}
      />
      {value ?? <span className="flex-1" />}
      <button type="button" onClick={onRemove} aria-label={t`删除条件`} className={REMOVE_BTN}>
        <X size={14} />
      </button>
    </div>
  );
}

export function SortEditor({ sort, defs, onChange }: { sort: SortRule[]; defs: PropDefs; onChange: (s: SortRule[]) => void }) {
  const { t } = useLingui();
  const setAt = (i: number, r: SortRule | null) => onChange(r ? sort.map((x, j) => (j === i ? r : x)) : sort.filter((_, j) => j !== i));
  const keys: SortKey[] = [...SORT_KEYS, ...[...defs.values()].map((p) => propKey(p._id))];
  const unused = keys.filter((k) => !sort.some((s) => s.key === k));
  return (
    <div className="space-y-2">
      {sort.length === 0 && (
        <p className="text-sm text-ink-3">
          <Trans>没有排序时按状态排</Trans>
        </p>
      )}
      {sort.map((s, i) => (
        <div key={s.key} className="flex items-center gap-1.5">
          <Select
            value={s.key}
            ariaLabel={t`排序字段`}
            options={[s.key, ...unused].map((k) => ({ value: k, label: sortLabel(k, defs) }))}
            onChange={(k) => setAt(i, { ...s, key: k as SortKey })}
            className="min-w-0 flex-1"
          />
          <Select
            value={s.dir}
            ariaLabel={t`方向`}
            options={[
              { value: "asc", label: tGlobal`正序` },
              { value: "desc", label: tGlobal`倒序` },
            ]}
            onChange={(d) => setAt(i, { ...s, dir: d as "asc" | "desc" })}
          />
          <button type="button" onClick={() => setAt(i, null)} aria-label={t`删除排序`} className={REMOVE_BTN}>
            <X size={14} />
          </button>
        </div>
      ))}
      {unused.length > 0 && (
        <button type="button" onClick={() => onChange([...sort, { key: unused[0], dir: "asc" }])} className={SMALL_BTN}>
          <Plus size={12} />
          <Trans>排序</Trans>
        </button>
      )}
    </div>
  );
}

/** 自定义属性的名字；属性被删了（或在别的空间看不到）显示「已删除的属性」 */
function propName(k: string, defs?: PropDefs) {
  return defs?.get(k.slice(2))?.name ?? tGlobal`已删除的属性`;
}

export function fieldLabel(f: FilterField, defs?: PropDefs) {
  if (isPropKey(f)) return propName(f, defs);
  switch (f) {
    case "status":
      return tGlobal`状态`;
    case "assignee":
      return tGlobal`负责人`;
    case "workspace":
      return tGlobal`空间`;
    case "area":
      return tGlobal`领域`;
    case "priority":
      return tGlobal`优先级`;
    case "project":
      return tGlobal`项目`;
    case "title":
      return tGlobal`标题`;
    case "dueDate":
      return tGlobal`截止`;
    case "startDate":
      return tGlobal`开始`;
    case "openDeps":
      return tGlobal`未完成依赖`;
    case "completed":
      return tGlobal`完成日期`;
    case "estimate":
      return tGlobal`预估工时`;
    case "actual":
      return tGlobal`实际工时`;
    case "level":
      return tGlobal`层级`;
    case "logged":
      return tGlobal`已写入日历`;
  }
}

/** 新加一个条件时的默认值：有候选值的先不选值（不生效），日期默认「今天」 */
export function defaultRule(field: FilterField, defs?: PropDefs): FilterRule {
  const op = opsFor(field, defs)[0] ?? "is";
  if (field === "logged") return { field, op, value: "false" };
  return { field, op };
}

export function dayLabel(d: string) {
  switch (d) {
    case "today":
      return tGlobal`今天`;
    case "yesterday":
      return tGlobal`昨天`;
    case "tomorrow":
      return tGlobal`明天`;
    default:
      return d;
  }
}

export function rangeLabel(r: string) {
  switch (r) {
    case "thisWeek":
      return tGlobal`本周`;
    case "lastWeek":
      return tGlobal`上周`;
    case "nextWeek":
      return tGlobal`下周`;
    case "thisMonth":
      return tGlobal`本月`;
    case "lastMonth":
      return tGlobal`上个月`;
    case "nextMonth":
      return tGlobal`下个月`;
    case "past7":
      return tGlobal`最近 7 天`;
    case "next7":
      return tGlobal`未来 7 天`;
    case "past30":
      return tGlobal`最近 30 天`;
    case "next30":
      return tGlobal`未来 30 天`;
    default:
      return r;
  }
}

export function opLabel(o: FilterOp, field: FilterField, def?: PropertyDef) {
  switch (o) {
    case "is":
      return field === "openDeps" || def?.type === "number" ? tGlobal`等于` : def?.type === "multi_select" ? tGlobal`包含` : tGlobal`是`;
    case "isNot":
      return def?.type === "multi_select" ? tGlobal`不包含` : tGlobal`不是`;
    case "isEmpty":
      return tGlobal`为空`;
    case "isNotEmpty":
      return tGlobal`不为空`;
    case "contains":
      return tGlobal`包含`;
    case "notContains":
      return tGlobal`不包含`;
    case "before":
      return tGlobal`早于`;
    case "after":
      return tGlobal`晚于`;
    case "on":
      return tGlobal`等于`;
    case "within":
      return tGlobal`在…之内`;
    case "gt":
      return tGlobal`大于`;
    case "lt":
      return tGlobal`小于`;
  }
}

export function sortLabel(k: SortKey, defs?: PropDefs) {
  if (isPropKey(k)) return propName(k, defs);
  switch (k) {
    case "status":
      return tGlobal`状态`;
    case "priority":
      return tGlobal`优先级`;
    case "dueDate":
      return tGlobal`截止`;
    case "startDate":
      return tGlobal`开始`;
    case "title":
      return tGlobal`标题`;
    case "recent":
      return tGlobal`最近完成 / 新建`;
    case "manual":
      return tGlobal`手动顺序`;
    case "estimate":
      return tGlobal`预估工时`;
    case "actual":
      return tGlobal`实际工时`;
    case "completed":
      return tGlobal`完成日期`;
    case "project":
      return tGlobal`项目`;
    case "area":
      return tGlobal`领域`;
    case "level":
      return tGlobal`层级`;
  }
}

export function groupLabel(g: GroupBy, defs?: PropDefs) {
  if (isPropKey(g)) return propName(g, defs);
  switch (g) {
    case "assignee":
      return tGlobal`负责人`;
    case "status":
      return tGlobal`状态`;
    case "workspace":
      return tGlobal`空间`;
    case "priority":
      return tGlobal`优先级`;
    case "project":
      return tGlobal`项目`;
    case "area":
      return tGlobal`领域`;
    case "dueDate":
      return tGlobal`截止日`;
    case "none":
      return tGlobal`不分组`;
  }
}
