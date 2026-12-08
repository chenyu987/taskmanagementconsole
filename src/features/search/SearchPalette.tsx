import { Trans, useLingui } from "@lingui/react/macro";
import { isEnterKey } from "@/lib/keys";
import { useQuery } from "@/lib/useQuery";
import { FileText, Search } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { api } from "../../../convex/_generated/api";
import { typeLabels } from "@/features/outline/OutlineView";
import { statusLabel } from "@/features/tasks/TasksView";
import { onOpenSearch, openNode } from "@/lib/openNode";
import { cn } from "@/lib/utils";

/**
 * ⌘K / Ctrl+K 全文搜索：标题和长笔记，几个空间一起搜（convex/search.ts，按读者的每个空间分别搜）。
 * ↑↓ 选、Enter 打开（任务打开详情，其他节点在大纲里放大到它）、Esc 关。
 */
export function SearchPalette() {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setOpen((o) => !o);
      }
    };
    window.addEventListener("keydown", onKey);
    const off = onOpenSearch(() => setOpen(true));
    return () => {
      window.removeEventListener("keydown", onKey);
      off();
    };
  }, []);
  if (!open) return null;
  return <Palette onClose={() => setOpen(false)} />;
}

function useDebounced(value: string, ms: number) {
  const [v, setV] = useState(value);
  useEffect(() => {
    const id = setTimeout(() => setV(value), ms);
    return () => clearTimeout(id);
  }, [value, ms]);
  return v;
}

function Palette({ onClose }: { onClose: () => void }) {
  const { t } = useLingui();
  const [text, setText] = useState("");
  const q = useDebounced(text.trim(), 150);
  const results = useQuery(api.search.nodes, q ? { q } : "skip");
  const me = useQuery(api.viewer.me, {});
  const wsName = new Map((me?.workspaces ?? []).map((w) => [w._id as string, w.name]));
  const types = new Map(typeLabels());
  const [sel, setSel] = useState(0);
  const listRef = useRef<HTMLUListElement>(null);
  const items = q ? (results ?? []) : [];
  const cur = Math.min(sel, Math.max(0, items.length - 1));

  const choose = (id: string) => {
    onClose();
    openNode(id);
  };

  useEffect(() => {
    listRef.current?.querySelector<HTMLElement>(`[data-i="${cur}"]`)?.scrollIntoView({ block: "nearest" });
  }, [cur]);

  return (
    <>
      <div aria-hidden className="fixed inset-0 z-40 bg-ink/10" onPointerDown={onClose} />
      <div
        role="dialog"
        aria-label={t`搜索`}
        className="fixed inset-x-4 top-[12vh] z-40 mx-auto flex max-h-[70vh] max-w-xl flex-col overflow-hidden rounded-lg bg-raised shadow-pop"
      >
        <div className="flex items-center gap-2 border-b border-line px-4">
          <Search aria-hidden className="size-4 shrink-0 text-ink-3" />
          <input
            autoFocus
            value={text}
            onChange={(e) => {
              setText(e.target.value);
              setSel(0);
            }}
            onKeyDown={(e) => {
              if (e.key === "Escape") {
                e.preventDefault();
                onClose();
              } else if (e.key === "ArrowDown") {
                e.preventDefault();
                setSel(Math.min(cur + 1, items.length - 1));
              } else if (e.key === "ArrowUp") {
                e.preventDefault();
                setSel(Math.max(cur - 1, 0));
              } else if (isEnterKey(e) && items[cur]) {
                e.preventDefault();
                choose(items[cur]._id);
              }
            }}
            placeholder={t`搜索标题和笔记…`}
            aria-label={t`搜索`}
            role="combobox"
            aria-expanded={items.length > 0}
            aria-controls="search-results"
            aria-activedescendant={items[cur] ? `search-${items[cur]._id}` : undefined}
            className="h-12 min-w-0 flex-1 bg-transparent text-base text-ink outline-none placeholder:text-ink-3"
          />
          <kbd className="shrink-0 rounded-sm border border-line px-1.5 text-xs text-ink-3">Esc</kbd>
        </div>
        {q && (
          <ul id="search-results" ref={listRef} role="listbox" className="overflow-y-auto py-1">
            {results === undefined ? (
              <li className="px-4 py-3 text-sm text-ink-3">
                <Trans>正在搜索…</Trans>
              </li>
            ) : items.length === 0 ? (
              <li className="px-4 py-3 text-sm text-ink-3">
                <Trans>没有找到</Trans>
              </li>
            ) : (
              items.map((r, i) => (
                <li
                  key={r._id}
                  id={`search-${r._id}`}
                  data-i={i}
                  role="option"
                  aria-selected={i === cur}
                  onPointerMove={() => setSel(i)}
                  onClick={() => choose(r._id)}
                  className={cn("cursor-pointer px-4 py-2", i === cur && "bg-fill")}
                >
                  <div className="flex items-baseline gap-2">
                    <span className="min-w-0 flex-1 truncate text-sm text-ink">{r.title || t`（无标题）`}</span>
                    {r.hasNote && <FileText aria-label={t`有笔记`} className="size-3.5 shrink-0 self-center text-ink-3" />}
                    {r.status && <span className="shrink-0 text-xs text-ink-3">{statusLabel(r.status)}</span>}
                    <span className="shrink-0 text-xs text-ink-3">{types.get(r.type) ?? r.type}</span>
                  </div>
                  <div className="truncate text-xs text-ink-3">
                    {[wsName.get(r.workspaceId), ...r.crumbs].filter(Boolean).join(" › ")}
                  </div>
                  {r.snippet && <div className="mt-0.5 line-clamp-2 text-xs text-ink-2">{r.snippet}</div>}
                </li>
              ))
            )}
          </ul>
        )}
      </div>
    </>
  );
}
