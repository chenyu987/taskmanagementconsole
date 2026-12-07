import { t as tGlobal } from "@lingui/core/macro";
import { Trans, useLingui } from "@lingui/react/macro";
import { Check, Minus, PanelRightOpen, Trash2, X, type LucideIcon } from "lucide-react";
import { useState, type ReactNode } from "react";
import { cn } from "@/lib/utils";
import { AI_ASSIGNEE, PRIORITIES, type Person, type Priority, type Task } from "./model";
import { MENU_ITEM, Popover } from "./Popover";
import { COLUMN_META, PRIORITY_TEXT, STATUS_GROUPED, StatusChip, statusGroupLabel, type AreaOption, type TaskPatch } from "./TasksView";

/**
 * 勾选了几行之后，屏幕下方出现的批量修改工具条（LYC 2026-12-04，对照 Notion 的「已选择 N 个」）：
 * 状态、负责人、领域、优先级、开始、截止、预估 / 实际工时一次改全部勾选的任务，删除也是一次删。
 * 每次批量修改都能撤销（TasksView 记一笔，改回每个任务原来的值）。
 */
export function BulkBar({
  tasks,
  people,
  areaOptions,
  allSelected,
  onPatch,
  onToggleArea,
  onDelete,
  onOpen,
  onSelectAll,
  onClear,
}: {
  /** 勾选的任务 */
  tasks: Task[];
  people: Person[];
  /** 可选的领域；不传 = 不能改领域 */
  areaOptions?: AreaOption[];
  /** 这个视图里的行是不是全勾上了 */
  allSelected: boolean;
  onPatch: (patch: TaskPatch) => void;
  /** 领域：全部都有就去掉，否则给没有的加上（只加在同一个空间的任务上） */
  onToggleArea?: (area: AreaOption) => void;
  onDelete?: () => void;
  /** 只勾了一个时：打开详情 */
  onOpen?: () => void;
  onSelectAll: () => void;
  onClear: () => void;
}) {
  const { t } = useLingui();
  const n = tasks.length;
  const spaces = [...new Set(tasks.map((x) => x.workspaceId))];
  // 负责人只能选每个勾选任务所在空间都有的人（私人任务不能指给不在私人空间的人）
  const assignable = people.filter((p) => spaces.every((ws) => p.workspaceIds.includes(ws)));
  const areas = (areaOptions ?? []).filter((a) => spaces.includes(a.workspaceId));
  const same = <K extends keyof Task>(key: K) => (tasks.every((x) => x[key] === tasks[0]?.[key]) ? tasks[0]?.[key] : undefined);

  return (
    <div
      role="toolbar"
      aria-label={t`批量修改勾选的任务`}
      className="fixed inset-x-4 bottom-[calc(1.5rem+env(safe-area-inset-bottom))] z-40 mx-auto flex w-fit max-w-[calc(100vw-2rem)] items-center gap-0.5 rounded-md bg-raised p-1 text-sm shadow-pop"
    >
      <Item
        label={<Trans>已选择 {n} 个</Trans>}
        className="font-medium text-accent"
        menu={(close) => (
          <>
            {!allSelected && (
              <MenuButton onClick={() => (close(), onSelectAll())}>
                <Trans>全选这个视图</Trans>
              </MenuButton>
            )}
            {onOpen && (
              <MenuButton onClick={() => (close(), onOpen())}>
                <Trans>打开详情</Trans>
                <PanelRightOpen size={12} />
              </MenuButton>
            )}
            <MenuButton onClick={() => (close(), onClear())}>
              <Trans>取消勾选</Trans>
              <span className="font-mono text-xs text-ink-3">Esc</span>
            </MenuButton>
          </>
        )}
      />
      <Sep />
      {/* 改字段的按钮放不下时（手机）只有这一段横着滑；左边「已选择」、右边删除和取消勾选一直看得到 */}
      <div className="flex min-w-0 items-center gap-0.5 overflow-x-auto [scrollbar-width:none]">
      <Item
        icon={COLUMN_META.status.icon}
        label={COLUMN_META.status.label()}
        menu={(close) => (
          <>
            {STATUS_GROUPED.map(([g, list]) => (
              <div key={g} role="group">
                <p className="px-2 pb-0.5 pt-1.5 text-xs text-ink-3">{statusGroupLabel(g)}</p>
                {list.map((s) => (
                  <MenuButton key={s} onClick={() => (close(), onPatch({ status: s }))}>
                    <StatusChip status={s} />
                    {same("status") === s && <Check size={12} />}
                  </MenuButton>
                ))}
              </div>
            ))}
            <MenuButton onClick={() => (close(), onPatch({ status: null }))}>
              <span className="text-ink-3">
                <Trans>清空状态</Trans>
              </span>
            </MenuButton>
          </>
        )}
      />
      <Item
        icon={COLUMN_META.assignee.icon}
        label={COLUMN_META.assignee.label()}
        menu={(close) => (
          <>
            {[{ value: null as string | null, label: tGlobal`没有负责人` }, ...assignable.map((p) => ({ value: p.userId, label: p.name })), { value: AI_ASSIGNEE, label: "AI" }].map((o) => (
              <MenuButton key={o.value ?? "none"} onClick={() => (close(), onPatch({ assigneeId: o.value }))}>
                {o.label}
                {tasks.every((x) => (x.assigneeId ?? null) === o.value) && <Check size={12} />}
              </MenuButton>
            ))}
            {spaces.length > 1 && assignable.length < people.length && (
              <p className="px-2 pb-1 pt-1.5 text-xs text-ink-3">
                <Trans>勾选的任务在几个空间里，只列出每个空间都有的人。</Trans>
              </p>
            )}
          </>
        )}
      />
      {onToggleArea && (
        <Item
          icon={COLUMN_META.area.icon}
          label={COLUMN_META.area.label()}
          menu={() =>
            areas.length === 0 ? (
              <p className="px-2 py-1.5 text-xs text-ink-3">
                <Trans>这些任务所在的空间里还没有领域。</Trans>
              </p>
            ) : (
              areas.map((a) => {
                const inWs = tasks.filter((x) => x.workspaceId === a.workspaceId);
                const have = inWs.filter((x) => x.areas.some((r) => r._id === a._id)).length;
                return (
                  // 点了菜单不关，可以连着勾几个领域
                  <MenuButton key={a._id} onClick={() => onToggleArea(a)}>
                    <span className="truncate">{a.title}</span>
                    {have === inWs.length ? <Check size={12} /> : have > 0 ? <Minus size={12} /> : null}
                  </MenuButton>
                );
              })
            )
          }
        />
      )}
      <Item
        icon={COLUMN_META.priority.icon}
        label={COLUMN_META.priority.label()}
        menu={(close) => (
          <>
            {[null, ...PRIORITIES].map((p) => (
              <MenuButton key={p ?? "none"} onClick={() => (close(), onPatch({ priority: p }))}>
                {p ? <span className={cn("font-mono text-xs", PRIORITY_TEXT[p as Priority])}>{p.toUpperCase()}</span> : tGlobal`无`}
                {tasks.every((x) => (x.priority ?? null) === p) && <Check size={12} />}
              </MenuButton>
            ))}
          </>
        )}
      />
      <Item
        icon={COLUMN_META.start.icon}
        label={COLUMN_META.start.label()}
        menu={(close) => <DateForm value={same("startDate")} label={COLUMN_META.start.label()} onSave={(v) => (close(), onPatch({ startDate: v }))} />}
      />
      <Item
        icon={COLUMN_META.due.icon}
        label={COLUMN_META.due.label()}
        menu={(close) => <DateForm value={same("dueDate")} label={COLUMN_META.due.label()} onSave={(v) => (close(), onPatch({ dueDate: v }))} />}
      />
      <Item
        icon={COLUMN_META.estimate.icon}
        label={COLUMN_META.estimate.label()}
        menu={(close) => <NumberForm value={same("estimatedHours")} label={COLUMN_META.estimate.label()} onSave={(v) => (close(), onPatch({ estimatedHours: v }))} />}
      />
      <Item
        icon={COLUMN_META.actual.icon}
        label={COLUMN_META.actual.label()}
        menu={(close) => <NumberForm value={same("actualHours")} label={COLUMN_META.actual.label()} onSave={(v) => (close(), onPatch({ actualHours: v }))} />}
      />
      </div>
      {onDelete && (
        <>
          <Sep />
          <button type="button" onClick={onDelete} aria-label={t`删除`} title={t`删除（可以撤销）`} className={cn(BTN, "hover:text-danger")}>
            <Trash2 size={14} />
          </button>
        </>
      )}
      <button type="button" onClick={onClear} aria-label={t`取消勾选`} title={t`取消勾选（Esc）`} className={BTN}>
        <X size={14} />
      </button>
    </div>
  );
}

const BTN =
  "flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-sm px-2 text-ink-2 transition-colors duration-150 hover:bg-fill hover:text-ink";

function Sep() {
  return <span aria-hidden className="mx-0.5 h-5 w-px shrink-0 bg-line" />;
}

function MenuButton({ onClick, children }: { onClick: () => void; children: ReactNode }) {
  return (
    <button type="button" role="menuitem" className={MENU_ITEM} onClick={onClick}>
      {children}
    </button>
  );
}

/** 工具条上的一项：点开是一个菜单（往上弹） */
function Item({
  icon: Icon,
  label,
  menu,
  className,
}: {
  icon?: LucideIcon;
  label: ReactNode;
  menu: (close: () => void) => ReactNode;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  return (
    <span className="relative shrink-0">
      <button
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        title={typeof label === "string" ? label : undefined}
        onClick={() => setOpen((v) => !v)}
        className={cn(BTN, open && "bg-fill text-ink", className)}
      >
        {Icon && <Icon size={14} className="shrink-0" />}
        {/* 手机上只显示图标（开头的「已选择 N 个」除外） */}
        <span className={cn(Icon && "max-sm:sr-only")}>{label}</span>
      </button>
      {open && <Popover onClose={() => setOpen(false)}>{menu(() => setOpen(false))}</Popover>}
    </span>
  );
}

const INPUT = "w-full rounded-sm bg-fill px-2 py-1 text-sm text-ink outline-none focus:ring-1 focus:ring-accent touch:text-base";
const SMALL_BTN = "rounded-sm px-2 py-1 text-xs transition-colors duration-150";

/** 日期：选好点「确定」（或回车），「清空」= 全部去掉这个日期 */
function DateForm({ value, label, onSave }: { value: string | undefined; label: string; onSave: (v: string | null) => void }) {
  const [draft, setDraft] = useState(value ?? "");
  return (
    <form
      className="flex flex-col gap-2 p-1"
      onSubmit={(e) => {
        e.preventDefault();
        if (draft) onSave(draft);
      }}
    >
      <input type="date" autoFocus value={draft} aria-label={label} onChange={(e) => setDraft(e.target.value)} className={INPUT} />
      <FormButtons canSave={!!draft} onClear={() => onSave(null)} />
    </form>
  );
}

/** 工时：填好点「确定」（或回车），「清空」= 全部去掉 */
function NumberForm({ value, label, onSave }: { value: number | undefined; label: string; onSave: (v: number | null) => void }) {
  const [draft, setDraft] = useState(value === undefined ? "" : String(value));
  const n = Number(draft);
  const ok = draft.trim() !== "" && Number.isFinite(n) && n >= 0;
  return (
    <form
      className="flex flex-col gap-2 p-1"
      onSubmit={(e) => {
        e.preventDefault();
        if (ok) onSave(n);
      }}
    >
      <input inputMode="decimal" autoFocus value={draft} aria-label={label} onChange={(e) => setDraft(e.target.value)} className={cn(INPUT, "font-mono")} />
      <FormButtons canSave={ok} onClear={() => onSave(null)} />
    </form>
  );
}

function FormButtons({ canSave, onClear }: { canSave: boolean; onClear: () => void }) {
  return (
    <div className="flex justify-end gap-1">
      <button type="button" onClick={onClear} className={cn(SMALL_BTN, "text-ink-3 hover:bg-fill hover:text-ink-2")}>
        <Trans>清空</Trans>
      </button>
      <button type="submit" disabled={!canSave} className={cn(SMALL_BTN, "bg-ink text-canvas disabled:opacity-40")}>
        <Trans>确定</Trans>
      </button>
    </div>
  );
}

