import { Trans, useLingui } from "@lingui/react/macro";
import { X } from "lucide-react";
import { useEffect, type ReactNode } from "react";
import { ResizableDrawer } from "@/components/ResizableDrawer";

/**
 * 大纲里打开一项的长笔记：右侧抽屉，上面是这一项的标题，下面是笔记编辑器（children）。
 * 和任务详情抽屉一个样子；Esc 关闭（笔记里的菜单打开时 Esc 只关菜单）。
 */
export function NoteDrawer({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const { t } = useLingui();
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && !e.defaultPrevented && onClose();
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);
  return (
    <>
      {/* 点抽屉外面（左边的表格 / 大纲）只是关掉抽屉，这一下不会点到下面的东西；透明，不变暗 */}
      <div aria-hidden className="fixed inset-0 z-30" onClick={onClose} />
      <ResizableDrawer kind="detail" defaultWidth={672} label={t`笔记`} onClose={onClose}>
      <header className="flex items-start gap-3 border-b border-line px-4 pb-4 pt-5 sm:px-6 sm:pt-6">
        <div className="min-w-0 flex-1">
          <p className="text-xs text-ink-3">
            <Trans>笔记</Trans>
          </p>
          <h2 className="mt-1 text-lg font-semibold leading-7 text-ink">{title || t`无标题`}</h2>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label={t`关闭`}
          className="grid size-7 shrink-0 place-items-center rounded-sm text-ink-3 transition-colors duration-150 hover:bg-fill hover:text-ink touch:size-9"
        >
          <X size={16} />
        </button>
      </header>
      <div className="flex-1 overflow-y-auto px-4 py-5 sm:px-6">{children}</div>
      </ResizableDrawer>
    </>
  );
}
