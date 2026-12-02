import { Trans, useLingui } from "@lingui/react/macro";
import { Check, ChevronDown, Plus } from "lucide-react";
import { useState } from "react";
import { cn } from "@/lib/utils";
import { MENU_ITEM, Popover } from "./Popover";

type Workspace = { _id: string; name: string };

/** 空间筛选：收成一个下拉，省地方（图、大纲也用它） */
export function SpacePicker({
  workspaces,
  value,
  onChange,
  onCreate,
}: {
  workspaces: Workspace[];
  value: string | null;
  onChange: (id: string | null) => void;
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
    onChange(r.id);
  };
  const current = workspaces.find((w) => w._id === value);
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
          value ? "text-ink" : "text-ink-3 hover:text-ink",
        )}
      >
        {current ? current.name : <Trans>全部空间</Trans>}
        <ChevronDown size={12} className="text-ink-3" />
      </button>
      {open && (
        <Popover onClose={close} align="right">
          {[null, ...workspaces.map((w) => w._id)].map((id) => (
            <button
              key={id ?? "all"}
              type="button"
              role="menuitemradio"
              aria-checked={value === id}
              className={MENU_ITEM}
              onClick={() => {
                setOpen(false);
                onChange(id);
              }}
            >
              {id ? workspaces.find((w) => w._id === id)?.name : <Trans>全部空间</Trans>}
              {value === id && <Check size={12} />}
            </button>
          ))}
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
                    if (e.key === "Enter" && !e.nativeEvent.isComposing) void create();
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
