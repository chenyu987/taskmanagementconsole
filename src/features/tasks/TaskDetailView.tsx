import { Trans, useLingui } from "@lingui/react/macro";
import { ResizableDrawer } from "@/components/ResizableDrawer";
import { Trash2, X } from "lucide-react";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { Entry, type ActivityItem } from "@/features/activity/ActivityView";
import { cn } from "@/lib/utils";
import { AI_ASSIGNEE, type Person, type Task } from "./model";
import { statusLabel, type DetailPanel } from "./TasksView";

export type Comment = { _id: string; authorId: string; body: string; createdAt: number; mine: boolean };

export type DetailActions = {
  addComment: (body: string) => Promise<unknown>;
  removeComment: (id: string) => Promise<unknown>;
};

/**
 * 任务详情（右侧抽屉）：长笔记 + 评论 + 这个任务的变更历史。纯展示，数据由 TaskDetail（真数据）或示例页传入。
 * Esc 或点右上角关闭；⌘ / Ctrl + 回车发表评论。
 */
export function TaskDetailView({
  task,
  comments,
  history,
  people,
  wsName,
  actions,
  note,
  panel,
  onClose,
}: {
  task: Task;
  comments: Comment[] | undefined;
  history: ActivityItem[] | undefined;
  people: Person[];
  wsName: Record<string, string>;
  actions: DetailActions;
  /** 长笔记编辑器（真数据是 NoteEditor，示例页是本地编辑器） */
  note?: ReactNode;
  /** 可以直接编辑的标题和全部属性（任务表打开时有；不传就只显示标题和一行摘要） */
  panel?: DetailPanel;
  onClose: () => void;
}) {
  const { t } = useLingui();
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const names = useMemo(() => new Map(people.map((p) => [p.userId, p.name])), [people]);

  useEffect(() => {
    // 笔记的「/」菜单、格式工具条打开时按 Esc 只关菜单（BlockNote 自己处理并阻止冒泡），不关抽屉
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && !e.defaultPrevented && onClose();
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);

  const send = async () => {
    const body = draft.trim();
    if (!body || busy) return;
    setBusy(true);
    try {
      await actions.addComment(body);
      setDraft("");
    } finally {
      setBusy(false);
    }
  };

  const assignee = task.assigneeId === AI_ASSIGNEE ? "AI" : task.assigneeId ? names.get(task.assigneeId) : null;
  const space = task.area?.title ?? wsName[task.workspaceId];

  return (
    <>
      {/* 点抽屉外面（左边的表格 / 大纲）只是关掉抽屉，这一下不会点到下面的东西；透明，不变暗 */}
      <div aria-hidden className="fixed inset-0 z-30" onClick={onClose} />
      <ResizableDrawer kind="detail" defaultWidth={672} label={t`任务详情`} onClose={onClose}>
      <header className="flex items-start gap-3 border-b border-line px-4 pb-4 pt-5 sm:px-6 sm:pt-6">
        <div className="min-w-0 flex-1">
          {panel ? (
            <h2 className="flex">{panel.title}</h2>
          ) : (
            <>
              <h2 className="text-lg font-semibold leading-7 text-ink">{task.title || t`（无标题）`}</h2>
              <p className="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-xs text-ink-3">
                {task.status && <span>{statusLabel(task.status)}</span>}
                {assignee && <span>{assignee}</span>}
                {space && <span>{space}</span>}
                {task.project && <span>{task.project.title}</span>}
              </p>
            </>
          )}
        </div>
        {/* 电脑上删除在右上角；手机上放到最下面（LYC 2026-12-07），免得点关闭时误点 */}
        {panel?.onDelete && (
          <button
            type="button"
            onClick={panel.onDelete}
            aria-label={t`删除这个任务`}
            title={t`删除这个任务（可以撤销）`}
            className="grid size-7 shrink-0 place-items-center rounded-sm text-ink-3 transition-colors duration-150 hover:bg-fill hover:text-danger touch:size-9 max-sm:hidden"
          >
            <Trash2 size={15} />
          </button>
        )}
        <button
          type="button"
          onClick={onClose}
          aria-label={t`关闭`}
          className="grid size-7 shrink-0 place-items-center rounded-sm text-ink-3 transition-colors duration-150 hover:bg-fill hover:text-ink touch:size-9"
        >
          <X size={16} />
        </button>
      </header>

      <div className="flex-1 overflow-y-auto px-4 py-5 sm:px-6">
        {panel && (
          <section aria-label={t`属性`} className="-mx-2 mb-8">
            {panel.properties}
          </section>
        )}
        {note && (
          <section className="mb-8">
            <h3 className="mb-2 text-xs font-medium text-ink-3">
              <Trans>笔记</Trans>
            </h3>
            {note}
          </section>
        )}
        <h3 className="mb-2 text-xs font-medium text-ink-3">
          <Trans>评论</Trans>
        </h3>
        {comments === undefined ? (
          <p className="text-sm text-ink-3">
            <Trans>正在加载…</Trans>
          </p>
        ) : comments.length === 0 ? (
          <p className="pb-2 text-sm text-ink-3">
            <Trans>还没有评论。</Trans>
          </p>
        ) : (
          <ol className="mb-3 space-y-3">
            {comments.map((c) => (
              <li key={c._id} className="group/comment text-sm">
                <p className="flex items-baseline gap-2 text-xs text-ink-3">
                  <span className="font-medium text-ink-2">{names.get(c.authorId) ?? "—"}</span>
                  <time className="font-mono tabular-nums">{shortTime(c.createdAt)}</time>
                  {c.mine && (
                    <button
                      type="button"
                      onClick={() => void actions.removeComment(c._id)}
                      className="ml-auto opacity-0 transition-opacity duration-150 hover:text-danger group-hover/comment:opacity-100"
                    >
                      <Trans>删除</Trans>
                    </button>
                  )}
                </p>
                <p className="mt-0.5 whitespace-pre-wrap leading-6 text-ink">{c.body}</p>
              </li>
            ))}
          </ol>
        )}
        <div className="rounded-md border border-line focus-within:border-ink-3">
          <textarea
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && (e.metaKey || e.ctrlKey) && !e.nativeEvent.isComposing) {
                e.preventDefault();
                void send();
              }
            }}
            rows={3}
            aria-label={t`写评论`}
            placeholder={t`写评论，⌘ + 回车发表`}
            className="block w-full resize-none bg-transparent px-3 py-2 text-sm text-ink outline-none placeholder:text-ink-3"
          />
          <div className="flex justify-end px-2 pb-2">
            <button
              type="button"
              onClick={() => void send()}
              disabled={!draft.trim() || busy}
              className={cn(
                "rounded-sm px-2.5 py-1 text-sm transition-colors duration-150",
                draft.trim() ? "bg-ink text-canvas hover:opacity-90" : "text-ink-3",
              )}
            >
              <Trans>发表</Trans>
            </button>
          </div>
        </div>

        <h3 className="mb-1 mt-8 text-xs font-medium text-ink-3">
          <Trans>变更记录</Trans>
        </h3>
        {history === undefined ? (
          <p className="text-sm text-ink-3">
            <Trans>正在加载…</Trans>
          </p>
        ) : history.length === 0 ? (
          <p className="text-sm text-ink-3">
            <Trans>还没有变更。</Trans>
          </p>
        ) : (
          <ol>
            {history.map((item) => (
              <Entry
                key={item._id}
                item={item}
                actor={item.actorKind === "ai" ? "AI" : (names.get(item.actorId) ?? "—")}
                people={names}
                showDate
              />
            ))}
          </ol>
        )}
        {panel?.onDelete && (
          <button
            type="button"
            onClick={panel.onDelete}
            title={t`删除这个任务（可以撤销）`}
            className="mt-10 mb-[env(safe-area-inset-bottom)] flex h-11 w-full items-center justify-center gap-2 rounded-md border border-line text-sm text-danger transition-colors duration-150 hover:bg-fill sm:hidden"
          >
            <Trash2 size={15} />
            <Trans>删除这个任务</Trans>
          </button>
        )}
      </div>
      </ResizableDrawer>
    </>
  );
}

/** 「12/1 14:05」 */
function shortTime(ms: number) {
  const d = new Date(ms);
  return `${d.getMonth() + 1}/${d.getDate()} ${d.toTimeString().slice(0, 5)}`;
}
