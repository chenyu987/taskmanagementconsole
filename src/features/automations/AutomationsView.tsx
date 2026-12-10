import { Trans, useLingui } from "@lingui/react/macro";
import { CalendarClock, ChevronRight, Play, Plus, Trash2 } from "lucide-react";
import { useState, type ReactNode } from "react";
import { isEnterKey } from "@/lib/keys";
import { cn } from "@/lib/utils";

/**
 * 设置页「自动任务」（#/settings/automations，LYC 2026-12-10）。只负责画，数据和操作从外面传进来，
 * 真页面在 AutomationsSection.tsx，示例页 /?preview=automations 用假数据。
 * 种类由代码定义（现在只有「每日总结写进日历」），这里改的是参数：几点跑、时区、总结哪天、哪些空间、写进哪个日历。
 */

export type Day = "yesterday" | "today";
export type AutomationItem = {
  _id: string;
  name: string;
  enabled: boolean;
  hour: number;
  minute: number;
  timeZone: string;
  config: { day: Day; workspaceIds: string[]; calendarId?: string; titlePrefix: string };
  nextRunAt?: number;
  lastRun?: { at: number; code: string };
};
export type RunItem = {
  _id: string;
  trigger: "schedule" | "manual";
  date: string;
  startedAt: number;
  code: string;
  detail?: string;
  taskCount?: number;
  title?: string;
};
export type PreviewData = {
  date: string;
  title: string;
  description: string;
  tasks: { _id: string; title: string; person: string | null; workspaceName: string; logged: boolean }[];
};
export type AutomationPatch = Partial<{
  name: string;
  enabled: boolean;
  hour: number;
  minute: number;
  timeZone: string;
  day: Day;
  workspaceIds: string[];
  calendarId: string | null;
  titlePrefix: string;
}>;

type Props = {
  automations: AutomationItem[] | undefined;
  workspaces: { _id: string; name: string }[];
  calendar: { configured: boolean; serviceAccountEmail: string | null; myEmail: string | null } | undefined;
  selectedId: string | null;
  onSelect: (id: string | null) => void;
  runs: RunItem[] | undefined;
  preview: PreviewData | undefined;
  previewDate: string | null;
  onPreviewDate: (date: string | null) => void;
  onCreate: () => void;
  onUpdate: (id: string, patch: AutomationPatch) => void;
  onRemove: (id: string) => void;
  onRunNow: (id: string, date?: string) => void;
};

const pad = (n: number) => String(n).padStart(2, "0");
const BUTTON =
  "inline-flex h-8 items-center gap-1.5 rounded-md border border-line px-3 text-sm text-ink-2 transition-colors duration-150 hover:bg-fill hover:text-ink disabled:opacity-50";
const INPUT =
  "h-8 rounded-md border border-line bg-canvas px-2 text-sm text-ink outline-none transition-colors duration-150 hover:bg-fill focus:border-ink-3 touch:text-base";

export function AutomationsView(p: Props) {
  const { t } = useLingui();
  if (p.automations === undefined) return <p className="py-4 text-sm text-ink-3"><Trans>正在加载…</Trans></p>;
  const selected = p.automations.find((a) => a._id === p.selectedId) ?? null;
  return (
    <div>
      <p className="text-sm leading-6 text-ink-2">
        <Trans>到点自动在后台跑，不用开着电脑。现在有一种：把一天完成的任务总结成一条全天事件，写进你的 Google 日历，并把这些任务标成「已写入日历」。</Trans>
      </p>
      <CalendarNotice calendar={p.calendar} />
      <div className="mt-4">
        {p.automations.length === 0 ? (
          <div className="flex flex-col items-start gap-3 border-y border-line py-6">
            <p className="text-sm text-ink-3"><Trans>还没有自动任务。</Trans></p>
            <button type="button" className={BUTTON} onClick={p.onCreate}>
              <Plus size={14} />
              <Trans>新建每日总结</Trans>
            </button>
          </div>
        ) : (
          <>
            <ul className="border-t border-line">
              {p.automations.map((a) => (
                <AutomationRow
                  key={a._id}
                  a={a}
                  open={a._id === p.selectedId}
                  onOpen={() => p.onSelect(a._id === p.selectedId ? null : a._id)}
                  onToggle={(enabled) => p.onUpdate(a._id, { enabled })}
                />
              ))}
            </ul>
            <button type="button" className={cn(BUTTON, "mt-3 border-transparent px-2 text-ink-3")} onClick={p.onCreate}>
              <Plus size={14} />
              <Trans>新建每日总结</Trans>
            </button>
          </>
        )}
      </div>
      {selected && (
        <div className="mt-8" aria-label={t`自动任务详情`}>
          <Detail {...p} a={selected} />
        </div>
      )}
    </div>
  );
}

function CalendarNotice({ calendar }: { calendar: Props["calendar"] }) {
  if (!calendar) return null;
  return (
    <p className="mt-3 text-xs leading-5 text-ink-3">
      {calendar.configured ? (
        <Trans>
          日历：已接上服务账号 <span className="font-mono text-ink-2 select-all">{calendar.serviceAccountEmail}</span>。在 Google 日历里把要写的日历共享给这个邮箱，权限选「更改活动」。
        </Trans>
      ) : (
        <Trans>日历：还没接上。在 Convex 环境变量里设好 GOOGLE_SERVICE_ACCOUNT_JSON（Google Cloud 服务账号的密钥）之后才能写进日历；没接上时也可以先预览。</Trans>
      )}
    </p>
  );
}

function useScheduleText() {
  const { t } = useLingui();
  return (a: AutomationItem) => {
    const time = `${pad(a.hour)}:${pad(a.minute)}`;
    const tz = a.timeZone;
    return a.config.day === "yesterday" ? t`每天 ${time}（${tz}）· 总结前一天` : t`每天 ${time}（${tz}）· 总结当天`;
  };
}

function useWhen() {
  const { i18n } = useLingui();
  return (ms: number) => new Date(ms).toLocaleString(i18n.locale, { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" });
}

function AutomationRow({ a, open, onOpen, onToggle }: { a: AutomationItem; open: boolean; onOpen: () => void; onToggle: (v: boolean) => void }) {
  const { t } = useLingui();
  const when = useWhen();
  const scheduleText = useScheduleText();
  return (
    <li className="flex items-center gap-3 border-b border-line py-3">
      <button type="button" onClick={onOpen} aria-expanded={open} className="group flex min-w-0 flex-1 items-center gap-3 text-left">
        <CalendarClock size={16} className="shrink-0 text-ink-3" />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-medium text-ink">{a.name}</span>
          <span className="mt-0.5 block truncate text-xs text-ink-3 tabular-nums">
            {scheduleText(a)}
            {a.enabled && a.nextRunAt ? <> · <Trans>下次 {when(a.nextRunAt)}</Trans></> : null}
          </span>
        </span>
        {a.lastRun && <CodeBadge code={a.lastRun.code} />}
        <ChevronRight size={14} className={cn("shrink-0 text-ink-3 transition-transform duration-150", open && "rotate-90")} />
      </button>
      <Switch checked={a.enabled} onChange={onToggle} label={t`打开自动运行`} />
    </li>
  );
}

function Switch({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={() => onChange(!checked)}
      className={cn(
        "relative h-5 w-9 shrink-0 rounded-full transition-colors duration-150",
        checked ? "bg-accent" : "bg-line",
      )}
    >
      <span
        className={cn(
          "absolute top-0.5 left-0.5 size-4 rounded-full bg-canvas shadow-pop transition-transform duration-200 ease-out motion-reduce:transition-none",
          checked && "translate-x-4",
        )}
      />
    </button>
  );
}

function useCodeText() {
  const { t } = useLingui();
  return (code: string, taskCount?: number) => {
    switch (code) {
      case "RUNNING":
        return t`正在跑`;
      case "OK":
        return t`写进了日历（${taskCount ?? 0} 个任务）`;
      case "NO_TASKS":
        return t`这天没有完成的任务`;
      case "NO_CALENDAR":
        return t`还没接上日历，没写`;
      case "CALENDAR_ERROR":
        return t`写日历失败`;
      default:
        return t`出错了`;
    }
  };
}

function CodeBadge({ code }: { code: string }) {
  const { t } = useLingui();
  const tone = code === "OK" ? "text-success" : code === "CALENDAR_ERROR" || code === "ERROR" ? "text-danger" : "text-ink-3";
  const label =
    code === "OK" ? t`上次成功` : code === "RUNNING" ? t`正在跑` : code === "NO_TASKS" ? t`上次没东西可写` : code === "NO_CALENDAR" ? t`没接上日历` : t`上次失败`;
  return <span className={cn("shrink-0 text-xs max-sm:hidden", tone)}>{label}</span>;
}

function Field({ title, description, children }: { title: ReactNode; description?: ReactNode; children: ReactNode }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2 border-b border-line py-3 last:border-b-0">
      <div className="min-w-0 flex-1 basis-56">
        <p className="text-sm text-ink">{title}</p>
        {description && <p className="mt-0.5 text-xs leading-5 text-ink-3">{description}</p>}
      </div>
      <div className="flex shrink-0 flex-wrap items-center gap-2">{children}</div>
    </div>
  );
}

/** 改完离开输入框（或回车）才保存 */
function TextField({ value, onSave, placeholder, className, label }: { value: string; onSave: (v: string) => void; placeholder?: string; className?: string; label: string }) {
  const [draft, setDraft] = useState<string | null>(null);
  const commit = () => {
    if (draft !== null && draft !== value) onSave(draft);
    setDraft(null);
  };
  return (
    <input
      aria-label={label}
      className={cn(INPUT, className)}
      value={draft ?? value}
      placeholder={placeholder}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (isEnterKey(e)) e.currentTarget.blur();
        if (e.key === "Escape" && !e.nativeEvent.isComposing) setDraft(null);
      }}
    />
  );
}

function timeZones(current: string): string[] {
  const local = Intl.DateTimeFormat().resolvedOptions().timeZone;
  return [...new Set([current, local, "Asia/Shanghai", "America/New_York", "America/Los_Angeles", "America/Vancouver", "Europe/London", "UTC"])];
}

function Detail(p: Props & { a: AutomationItem }) {
  const { t } = useLingui();
  const { a } = p;
  const when = useWhen();
  const codeText = useCodeText();
  const [confirmDelete, setConfirmDelete] = useState(false);
  const save = (patch: AutomationPatch) => p.onUpdate(a._id, patch);
  const scope = a.config.workspaceIds;

  return (
    <div className="space-y-8">
      <section>
        <h3 className="text-sm font-semibold text-ink"><Trans>设置</Trans></h3>
        <div className="mt-2 border-t border-line">
          <Field title={<Trans>名字</Trans>}>
            <TextField label={t`名字`} value={a.name} onSave={(name) => save({ name })} className="w-56" />
          </Field>
          <Field title={<Trans>几点跑</Trans>} description={<Trans>按下面选的时区算。</Trans>}>
            <input
              type="time"
              aria-label={t`几点跑`}
              className={cn(INPUT, "tabular-nums")}
              value={`${pad(a.hour)}:${pad(a.minute)}`}
              onChange={(e) => {
                const [h, m] = e.target.value.split(":").map(Number);
                if (Number.isInteger(h) && Number.isInteger(m)) save({ hour: h, minute: m });
              }}
            />
            <select aria-label={t`时区`} className={INPUT} value={a.timeZone} onChange={(e) => save({ timeZone: e.target.value })}>
              {timeZones(a.timeZone).map((z) => (
                <option key={z} value={z}>{z}</option>
              ))}
            </select>
          </Field>
          <Field title={<Trans>总结哪一天</Trans>} description={<Trans>半夜跑选「前一天」，晚上跑选「当天」。</Trans>}>
            <select aria-label={t`总结哪一天`} className={INPUT} value={a.config.day} onChange={(e) => save({ day: e.target.value as Day })}>
              <option value="yesterday">{t`前一天`}</option>
              <option value="today">{t`当天`}</option>
            </select>
          </Field>
          <Field title={<Trans>包括哪些空间</Trans>} description={<Trans>一个都不勾 = 你能看到的全部空间。</Trans>}>
            <div className="flex flex-wrap gap-x-4 gap-y-1">
              {p.workspaces.map((w) => (
                <label key={w._id} className="flex items-center gap-1.5 text-sm text-ink-2">
                  <input
                    type="checkbox"
                    className="accent-accent"
                    checked={scope.includes(w._id)}
                    onChange={(e) => save({ workspaceIds: e.target.checked ? [...scope, w._id] : scope.filter((x) => x !== w._id) })}
                  />
                  {w.name}
                </label>
              ))}
            </div>
          </Field>
          <Field
            title={<Trans>写进我的 Google 日历</Trans>}
            description={
              p.calendar?.myEmail ? (
                <Trans>写进你自己账号（{p.calendar.myEmail}）的主日历。每个人的自动任务只能写进自己的日历。关着只生成、不写。</Trans>
              ) : (
                <Trans>每个人的自动任务只能写进自己账号的日历。关着只生成、不写。</Trans>
              )
            }
          >
            <Switch
              checked={!!a.config.calendarId}
              label={t`写进我的 Google 日历`}
              onChange={(on) => save({ calendarId: on ? (p.calendar?.myEmail ?? null) : null })}
            />
          </Field>
          <Field title={<Trans>标题前缀</Trans>} description={<Trans>加在事件标题最前面，方便在日历里认出来。</Trans>}>
            <TextField label={t`标题前缀`} value={a.config.titlePrefix} onSave={(titlePrefix) => save({ titlePrefix })} className="w-20" />
          </Field>
        </div>
      </section>

      <section>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-semibold text-ink"><Trans>预览</Trans></h3>
          <div className="flex items-center gap-2">
            <input
              type="date"
              aria-label={t`预览哪一天`}
              className={cn(INPUT, "tabular-nums")}
              value={p.previewDate ?? p.preview?.date ?? ""}
              onChange={(e) => p.onPreviewDate(e.target.value || null)}
            />
            <button type="button" className={BUTTON} onClick={() => p.onRunNow(a._id, p.previewDate ?? undefined)}>
              <Play size={13} />
              <Trans>现在跑一次</Trans>
            </button>
          </div>
        </div>
        <p className="mt-1 text-xs text-ink-3"><Trans>只是看看会写什么，不会写进日历。「现在跑一次」会按这一天真的写进去。</Trans></p>
        <div className="mt-3 rounded-md bg-fill px-4 py-3">
          {p.preview === undefined ? (
            <p className="text-sm text-ink-3"><Trans>正在加载…</Trans></p>
          ) : p.preview.tasks.length === 0 ? (
            <p className="text-sm text-ink-3"><Trans>{p.preview.date} 没有完成的任务，跑的话什么都不写。</Trans></p>
          ) : (
            <>
              <p className="text-sm font-medium text-ink">{p.preview.title}</p>
              <p className="mt-2 text-sm leading-6 whitespace-pre-wrap text-ink-2">{p.preview.description}</p>
            </>
          )}
        </div>
      </section>

      <section>
        <h3 className="text-sm font-semibold text-ink"><Trans>运行记录</Trans></h3>
        {p.runs === undefined ? (
          <p className="mt-2 text-sm text-ink-3"><Trans>正在加载…</Trans></p>
        ) : p.runs.length === 0 ? (
          <p className="mt-2 text-sm text-ink-3"><Trans>还没跑过。</Trans></p>
        ) : (
          <ul className="mt-2 border-t border-line">
            {p.runs.map((r) => (
              <li key={r._id} className="border-b border-line py-2.5">
                <div className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5 text-sm">
                  <span className="text-ink-3 tabular-nums">{when(r.startedAt)}</span>
                  <span className="text-xs text-ink-3">{r.trigger === "manual" ? t`手动` : t`定时`}</span>
                  <span className="text-ink-2 tabular-nums">{r.date}</span>
                  <span className={cn(r.code === "OK" ? "text-success" : r.code === "CALENDAR_ERROR" || r.code === "ERROR" ? "text-danger" : "text-ink-2")}>
                    {codeText(r.code, r.taskCount)}
                  </span>
                </div>
                {r.title && r.code === "OK" && <p className="mt-0.5 truncate text-xs text-ink-3">{r.title}</p>}
                {r.detail && <p className="mt-0.5 font-mono text-xs break-all text-ink-3">{r.detail}</p>}
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="border-t border-line pt-4">
        {confirmDelete ? (
          <div className="flex flex-wrap items-center gap-2 text-sm text-ink-2">
            <Trans>删除这个自动任务和它的运行记录？已经写进日历的不会删。</Trans>
            <button type="button" className={cn(BUTTON, "text-danger")} onClick={() => p.onRemove(a._id)}>
              <Trans>删除</Trans>
            </button>
            <button type="button" className={BUTTON} onClick={() => setConfirmDelete(false)}>
              <Trans>取消</Trans>
            </button>
          </div>
        ) : (
          <button type="button" className={cn(BUTTON, "border-transparent px-2 text-ink-3 hover:text-danger")} onClick={() => setConfirmDelete(true)}>
            <Trash2 size={13} />
            <Trans>删除这个自动任务</Trans>
          </button>
        )}
      </section>
    </div>
  );
}
