import { Trans, useLingui } from "@lingui/react/macro";
import { isEnterKey } from "@/lib/keys";
import { ArrowDownUp, ChevronDown, ListFilter, Plus, Rows3, Trash2 } from "lucide-react";
import { useState, type ReactNode } from "react";
import { cn } from "@/lib/utils";
import type { GroupBy } from "./model";
import { MENU_ITEM, Popover } from "./Popover";
import { isPropKey, propIdOf, propKey, type PropDefs, type PropertyDef } from "./properties";
import { dayLabel, defaultRule, fieldLabel, GroupEditor, GroupPicker, opLabel, rangeLabel, RuleEditor, sortLabel, type Choices } from "./ViewEditor";
import { FIELDS, NO_VALUE, isGroup, type FilterField, type FilterGroup, type FilterRule, type SortRule } from "./views";

/**
 * 像 Notion 的视图工具栏：右边「筛选 / 排序 / 分组」三个按钮，下面一行条件标签（每个筛选条件一个，排序一个），
 * 点标签直接在弹出框里改，不用打开右侧的「编辑视图」。
 * 预设视图的筛选是写死的：加筛选条件 = 复制成一个命名视图再加（TasksView 的 onAddRule 负责）；排序 / 分组改在预设视图自己的设置上。
 */

/** 工具栏上打开的是哪个弹出框：筛选字段列表 / 排序 / 分组 / 第几个条件标签 */
export type BarOpen = { kind: "addFilter" } | { kind: "addFilterBar" } | { kind: "sort" } | { kind: "group" } | { kind: "rule"; index: number } | null;

const ICON_BTN =
  "inline-flex size-7 items-center justify-center rounded-sm text-ink-3 transition-colors duration-150 hover:bg-fill hover:text-ink";

const CHIP =
  "inline-flex h-7 max-w-64 shrink-0 items-center gap-1 rounded-full border px-2.5 text-sm transition-colors duration-150 touch:h-8";

/** 字段列表（加筛选条件时选字段）：内置的 + 自定义属性 */
function FieldMenu({ defs, onPick }: { defs: PropDefs; onPick: (f: FilterField) => void }) {
  const [q, setQ] = useState("");
  const { t } = useLingui();
  const all: FilterField[] = [...FIELDS, ...[...defs.values()].map((p) => propKey(p._id))];
  const shown = all.filter((f) => fieldLabel(f, defs).toLowerCase().includes(q.trim().toLowerCase()));
  return (
    <>
      <input
        autoFocus
        value={q}
        onChange={(e) => setQ(e.target.value)}
        placeholder={t`按哪一列筛选…`}
        aria-label={t`按哪一列筛选…`}
        onKeyDown={(e) => {
          if (isEnterKey(e) && shown[0]) onPick(shown[0]);
        }}
        className="mb-1 h-8 w-full rounded-sm bg-fill px-2 text-sm text-ink outline-none placeholder:text-ink-3 touch:text-base"
      />
      {shown.map((f) => (
        <button key={f} type="button" role="menuitem" className={MENU_ITEM} onClick={() => onPick(f)}>
          <span className="truncate">{fieldLabel(f, defs)}</span>
        </button>
      ))}
      {shown.length === 0 && (
        <p className="px-2 py-1 text-sm text-ink-3">
          <Trans>没有这一列</Trans>
        </p>
      )}
    </>
  );
}

/** 工具栏右边的三个按钮 */
export function ViewControls({
  open,
  setOpen,
  defs,
  filterCount,
  sortActive,
  group,
  subGroup,
  properties,
  onAddRule,
  sortEditor,
  onGroup,
  onSubGroup,
}: {
  open: BarOpen;
  setOpen: (o: BarOpen) => void;
  defs: PropDefs;
  /** 生效的筛选条件数（按钮高亮） */
  filterCount: number;
  sortActive: boolean;
  group: GroupBy;
  /** 看板才有 */
  subGroup?: GroupBy;
  properties: PropertyDef[];
  onAddRule: (r: FilterRule) => void;
  sortEditor: ReactNode;
  onGroup: (g: GroupBy) => void;
  onSubGroup: (g: GroupBy) => void;
}) {
  const { t } = useLingui();
  const toggle = (o: NonNullable<BarOpen>) => setOpen(open?.kind === o.kind ? null : o);
  return (
    <>
      <div className="relative">
        <button
          type="button"
          aria-haspopup="menu"
          aria-expanded={open?.kind === "addFilter"}
          onClick={() => toggle({ kind: "addFilter" })}
          aria-label={t`筛选`}
          title={t`筛选`}
          className={cn(ICON_BTN, filterCount > 0 && "text-accent hover:text-accent")}
        >
          <ListFilter size={14} />
        </button>
        {open?.kind === "addFilter" && (
          <Popover onClose={() => setOpen(null)} align="right" wide tall>
            <FieldMenu defs={defs} onPick={(f) => onAddRule(defaultRule(f, defs))} />
          </Popover>
        )}
      </div>
      <div className="relative">
        <button
          type="button"
          aria-haspopup="menu"
          aria-expanded={open?.kind === "sort"}
          onClick={() => toggle({ kind: "sort" })}
          aria-label={t`排序`}
          title={t`排序`}
          className={cn(ICON_BTN, sortActive && "text-accent hover:text-accent")}
        >
          <ArrowDownUp size={14} />
        </button>
        {open?.kind === "sort" && (
          <Popover onClose={() => setOpen(null)} align="right" className="w-96 max-w-[calc(100vw-16px)] p-3">
            {sortEditor}
          </Popover>
        )}
      </div>
      <div className="relative">
        <button
          type="button"
          aria-haspopup="menu"
          aria-expanded={open?.kind === "group"}
          onClick={() => toggle({ kind: "group" })}
          aria-label={t`分组`}
          title={t`分组`}
          className={cn(ICON_BTN, group !== "none" && "text-ink")}
        >
          <Rows3 size={14} />
        </button>
        {open?.kind === "group" && (
          <Popover onClose={() => setOpen(null)} align="right" className="w-80 max-w-[calc(100vw-16px)] p-3">
            <GroupPicker group={group} subGroup={subGroup} properties={properties} onGroup={onGroup} onSubGroup={onSubGroup} />
          </Popover>
        )}
      </div>
    </>
  );
}

/** 一个条件标签上的字：「状态：进行中」「截止 早于 今天」「领域 为空」 */
function ruleText(r: FilterRule, choices: Choices, defs: PropDefs): { field: string; rest: string; filled: boolean } {
  const field = fieldLabel(r.field, defs);
  const def = isPropKey(r.field) ? defs.get(propIdOf(r.field)) : undefined;
  const op = opLabel(r.op, r.field, def) ?? "";
  if (NO_VALUE.includes(r.op)) return { field, rest: op, filled: true };
  if (!r.value) return { field, rest: "", filled: false };
  const v =
    choices[r.field]?.find((c) => c.value === r.value)?.label ??
    (r.op === "within" ? rangeLabel(r.value) : ["today", "yesterday", "tomorrow"].includes(r.value) ? dayLabel(r.value) : r.value);
  // 「状态：进行中」「截止：本周」读起来比「状态 是 进行中」干净
  return { field, rest: (r.op === "is" && choices[r.field]) || r.op === "within" ? `：${v}` : ` ${op} ${v}`, filled: true };
}

/**
 * 条件标签那一行：只在有筛选条件或改过排序时出现。
 * filter = null：预设视图（条件写死，不显示条件标签，只显示排序）。
 */
export function FilterBar({
  open,
  setOpen,
  filter,
  sort,
  showSort,
  choices,
  defs,
  onFilter,
  onAddRule,
  sortEditor,
  extra,
}: {
  open: BarOpen;
  setOpen: (o: BarOpen) => void;
  filter: FilterGroup | null;
  sort: SortRule[];
  showSort: boolean;
  choices: Choices;
  defs: PropDefs;
  onFilter: (g: FilterGroup) => void;
  onAddRule: (r: FilterRule) => void;
  sortEditor: ReactNode;
  /** 最右边额外的按钮（预设视图的「存成新视图」） */
  extra?: ReactNode;
}) {
  const { t } = useLingui();
  const rules = filter?.rules ?? [];
  if (rules.length === 0 && !showSort && !extra && open?.kind !== "rule") return null;
  const setRule = (i: number, r: FilterRule | FilterGroup | null) => {
    if (!filter) return;
    onFilter({ ...filter, rules: r ? filter.rules.map((x, j) => (j === i ? r : x)) : filter.rules.filter((_, j) => j !== i) });
    if (!r) setOpen(null);
  };
  return (
    <div
      // 手机上标签多了横着滑；在这里左右滑不切换视图
      data-no-tab-swipe=""
      className="-mx-1 mb-4 flex items-center gap-1.5 overflow-x-auto px-1 py-0.5 [scrollbar-width:none] max-sm:-mx-4 max-sm:px-4"
    >
      {showSort && sort.length > 0 && (
        <div className="relative shrink-0">
          <button
            type="button"
            aria-haspopup="menu"
            aria-expanded={open?.kind === "sort"}
            onClick={() => setOpen(open?.kind === "sort" ? null : { kind: "sort" })}
            className={cn(CHIP, "border-line text-ink-2 hover:bg-fill")}
          >
            <ArrowDownUp size={12} className="shrink-0 text-ink-3" />
            <span className="truncate">
              {sortLabel(sort[0].key, defs)}
              {sort.length > 1 && <span className="text-ink-3">{t` 等 ${sort.length} 项`}</span>}
            </span>
            <ChevronDown size={12} className="shrink-0 text-ink-3" />
          </button>
          {open?.kind === "sort" && (
            <Popover onClose={() => setOpen(null)} className="w-96 max-w-[calc(100vw-16px)] p-3">
              {sortEditor}
            </Popover>
          )}
        </div>
      )}
      {showSort && sort.length > 0 && rules.length > 0 && <span aria-hidden className="mx-1 h-4 w-px shrink-0 bg-line" />}
      {filter && rules.length > 1 && (
        <button
          type="button"
          onClick={() => onFilter({ ...filter, op: filter.op === "and" ? "or" : "and" })}
          title={t`点一下切换：全部满足 / 任一满足`}
          className="shrink-0 rounded-sm px-1.5 py-1 text-xs text-ink-3 transition-colors duration-150 hover:bg-fill hover:text-ink"
        >
          {filter.op === "and" ? <Trans>全部满足</Trans> : <Trans>任一满足</Trans>}
        </button>
      )}
      {rules.map((r, i) => {
        const isOpen = open?.kind === "rule" && open.index === i;
        const text = isGroup(r) ? null : ruleText(r, choices, defs);
        return (
          <div key={i} className="relative shrink-0">
            <button
              type="button"
              aria-haspopup="menu"
              aria-expanded={isOpen}
              onClick={() => setOpen(isOpen ? null : { kind: "rule", index: i })}
              className={cn(
                CHIP,
                text && !text.filled ? "border-dashed border-line text-ink-3 hover:bg-fill" : "border-accent/40 bg-selected text-accent hover:border-accent",
              )}
            >
              {text ? (
                <span className="truncate">
                  <span className="font-medium">{text.field}</span>
                  {text.rest}
                </span>
              ) : (
                <span className="truncate">{t`条件组 · ${(r as FilterGroup).rules.length} 条`}</span>
              )}
              <ChevronDown size={12} className="shrink-0 opacity-70" />
            </button>
            {isOpen && (
              <Popover onClose={() => setOpen(null)} className="w-[28rem] max-w-[calc(100vw-16px)] p-3">
                {isGroup(r) ? (
                  <GroupEditor group={r} depth={1} choices={choices} defs={defs} onChange={(g) => setRule(i, g)} onRemove={() => setRule(i, null)} />
                ) : (
                  <div className="space-y-2">
                    <RuleEditor rule={r} choices={choices} defs={defs} onChange={(x) => setRule(i, x)} onRemove={() => setRule(i, null)} />
                    <button
                      type="button"
                      onClick={() => setRule(i, null)}
                      className="inline-flex items-center gap-1.5 rounded-sm px-2 py-1 text-sm text-ink-3 transition-colors duration-150 hover:bg-fill hover:text-danger"
                    >
                      <Trash2 size={12} />
                      <Trans>删除这个条件</Trans>
                    </button>
                  </div>
                )}
              </Popover>
            )}
          </div>
        );
      })}
      {filter && rules.length > 0 && (
        <div className="relative shrink-0">
          <button
            type="button"
            aria-haspopup="menu"
            aria-expanded={open?.kind === "addFilterBar"}
            onClick={() => setOpen(open?.kind === "addFilterBar" ? null : { kind: "addFilterBar" })}
            className="inline-flex h-7 items-center gap-1 rounded-sm px-2 text-sm text-ink-3 transition-colors duration-150 hover:bg-fill hover:text-ink touch:h-8"
          >
            <Plus size={12} />
            <Trans>筛选</Trans>
          </button>
          {open?.kind === "addFilterBar" && (
            <Popover onClose={() => setOpen(null)} wide tall>
              <FieldMenu defs={defs} onPick={(f) => onAddRule(defaultRule(f, defs))} />
            </Popover>
          )}
        </div>
      )}
      {extra && <span className="ml-auto shrink-0 pl-2">{extra}</span>}
    </div>
  );
}
