import { Trans, useLingui } from "@lingui/react/macro";
import { isEnterKey } from "@/lib/keys";
import { Check, ChevronDown, Plus } from "lucide-react";
import { useState } from "react";
import { cn } from "@/lib/utils";
import { MENU_ITEM, Popover } from "./Popover";

type Workspace = { _id: string; name: string };

/**
 * 空间筛选：收成一个下拉，省地方（今日、任务表、图、大纲都用它）。可以勾选多个空间；
 * 一个都没勾 = 全部空间（点「全部空间」清掉勾选）。空间多了也只占一个按钮的位置（LYC 2026-12-03）。
 */
export function SpacePicker({
  workspaces,
  value,
  onChange,
  onCreate,
}: {
  workspaces: readonly Workspace[];
  /** 勾选的空间 id；空 = 全部空间 */
  value: readonly string[];
  onChange: (ids: string[]) => void;
  /** 新建空间：成功返回新空间 id（选中它），失败返回错误文字 */
  onCreate?: (name: string) => Promise<{ id: string } | { error: string }>;
}) {
  const { t } = useLingui();
  const [open, setOpen] = useState(false);
  /** 正在输入的新空间名（null = 没在新建） */
  const [draft, setDraft] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const close = () => {
    setOpen(false);
    setDraft(null);
    setError(null);
  };
  const create = async () => {
    const name = draft?.trim();
    if (!name || !onCreate || pending) return;
    setPending(true);
    const r = await onCreate(name);
    setPending(false);
    if ("error" in r) return setError(r.error);
    close();
    onChange([r.id]);
  };
  const picked = workspaces.filter((w) => value.includes(w._id));
  const label =
    picked.length === 0 ? (
      <Trans>全部空间</Trans>
    ) : picked.length <= 2 ? (
      picked.map((w) => w.name).join("、")
    ) : (
      <Trans>{picked.length} 个空间</Trans>
    );
  const toggle = (id: string) => onChange(value.includes(id) ? value.filter((x) => x !== id) : [...value, id]);
  return (
    <div className="relative">
      <button
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={t`空间`}
        onClick={() => setOpen((o) => !o)}
        className={cn(
          "inline-flex h-7 items-center gap-1 rounded-sm px-2 text-sm transition-colors duration-150 hover:bg-fill",
          value.length ? "text-ink" : "text-ink-3 hover:text-ink",
        )}
      >
        <span className="max-w-56 truncate">{label}</span>
        <ChevronDown size={12} className="text-ink-3" />
      </button>
      {open && (
        <Popover onClose={close} align="right">
          <button
            type="button"
            role="menuitemcheckbox"
            aria-checked={value.length === 0}
            className={MENU_ITEM}
            onClick={() => onChange([])}
          >
            <Trans>全部空间</Trans>
            {value.length === 0 && <Check size={12} />}
          </button>
          {workspaces.map((w) => {
            const on = value.includes(w._id);
            return (
              <button
                key={w._id}
                type="button"
                role="menuitemcheckbox"
                aria-checked={on}
                className={cn(MENU_ITEM, "justify-start gap-2")}
                onClick={() => toggle(w._id)}
              >
                <span
                  aria-hidden
                  className={cn(
                    "grid size-3.5 shrink-0 place-items-center rounded-[3px] ring-1",
                    on ? "bg-ink text-canvas ring-ink" : "ring-ink-3",
                  )}
                >
                  {on && <Check size={10} strokeWidth={3} />}
                </span>
                <span className="truncate">{w.name}</span>
              </button>
            );
          })}
          {onCreate &&
            (draft === null ? (
              <button
                type="button"
                role="menuitem"
                className={cn(MENU_ITEM, "justify-start gap-1.5 text-ink-3")}
                onClick={() => setDraft("")}
              >
                <Plus size={12} />
                <Trans>新建空间</Trans>
              </button>
            ) : (
              <div className="px-1 py-1">
                <input
                  autoFocus
                  value={draft}
                  maxLength={60}
                  disabled={pending}
                  aria-label={t`新空间的名字`}
                  placeholder={t`新空间的名字`}
                  onChange={(e) => {
                    setDraft(e.target.value);
                    setError(null);
                  }}
                  onKeyDown={(e) => {
                    if (isEnterKey(e)) void create();
                    if (e.key === "Escape") {
                      e.stopPropagation();
                      setDraft(null);
                    }
                  }}
                  className="h-7 w-full rounded-sm bg-transparent px-1.5 text-sm text-ink outline-none ring-1 ring-line placeholder:text-ink-3 focus:ring-ink-3"
                />
                {error ? (
                  <p role="alert" className="px-1.5 pt-1 text-xs text-danger">{error}</p>
                ) : (
                  <p className="px-1.5 pt-1 text-xs text-ink-3">
                    <Trans>回车建好；现在只有你能看到，去「空间与成员」邀请别人</Trans>
                  </p>
                )}
              </div>
            ))}
        </Popover>
      )}
    </div>
  );
}
