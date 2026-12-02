import type { BlockNoteEditor, PartialBlock } from "@blocknote/core";
import { useBlockNoteSync } from "@convex-dev/prosemirror-sync/blocknote";
import { Trans, useLingui } from "@lingui/react/macro";
import { useEffect, useRef, useState } from "react";
import { api } from "../../../convex/_generated/api";
import { cacheNote, loadNote, planMerge, settleNote, withoutIds } from "@/lib/noteCache";
import { noteDictionary } from "./dictionary";
import { NoteSurface } from "./NoteSurface";

/** 新笔记的初始内容（BlockNote 的 ProseMirror 结构） */
export const EMPTY_NOTE = { type: "doc", content: [] };

/**
 * 一个节点的长笔记（真数据）：@convex-dev/prosemirror-sync 协同编辑，多个设备同时改会自动合并。
 * 读写权限在服务端 convex/notes.ts 按节点检查。还没有笔记时显示「写笔记」，点了才建文档，
 * 不会因为打开过详情就给每个任务建一篇空笔记。
 *
 * 离线（src/lib/noteCache.ts）：在线时每次改动后把内容存一份在这台设备；离线时写的草稿，
 * 联网后第一次打开这篇笔记时合并进来。
 */
export function NoteEditor({ nodeId }: { nodeId: string }) {
  const { t } = useLingui();
  const [error, setError] = useState(false);
  const [merged, setMerged] = useState<"replace" | "append" | null>(null);
  const sync = useBlockNoteSync<BlockNoteEditor>(api.notes, nodeId, {
    editorOptions: { dictionary: noteDictionary(t`输入「/」插入标题、列表、待办…`) },
    onSyncError: () => setError(true),
  });
  const editor = sync.editor;

  // 离线时新写的笔记（服务器上还没有这篇）：联网后自动建文档，再由下面合并草稿
  const creating = useRef(false);
  const hasDraft = !!loadNote(nodeId)?.draft;
  useEffect(() => {
    if (sync.isLoading || sync.editor || !hasDraft || creating.current) return;
    creating.current = true;
    void sync.create(EMPTY_NOTE).catch(() => setError(true));
  }, [sync, hasDraft]);

  // 合并离线草稿，然后每次改动都更新本机副本
  const draftLabel = t`离线时写的`;
  useEffect(() => {
    if (!editor) return;
    const cached = loadNote(nodeId);
    if (cached) {
      const plan = planMerge(editor.document, cached);
      if (plan === "replace") {
        editor.replaceBlocks(editor.document, cached.doc as PartialBlock[]);
      } else if (plan === "append") {
        const d = new Date(cached.savedAt);
        const when = `${d.getMonth() + 1}/${d.getDate()} ${d.toTimeString().slice(0, 5)}`;
        const last = editor.document[editor.document.length - 1];
        editor.insertBlocks(
          [{ type: "paragraph", content: [{ type: "text", text: `${draftLabel} · ${when}`, styles: { italic: true } }] }, ...(withoutIds(cached.doc) as PartialBlock[])],
          last,
          "after",
        );
      }
      // 编辑器是外部对象，合并只能在它就绪后做；提示放到下一个微任务里显示
      if (plan !== "none") queueMicrotask(() => setMerged(plan));
      if (cached.draft) settleNote(nodeId, editor.document);
    }
    cacheNote(nodeId, editor.document);
    let timer: number | undefined;
    const off = editor.onChange(() => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => cacheNote(nodeId, editor.document), 500);
    });
    return () => {
      window.clearTimeout(timer);
      off();
      cacheNote(nodeId, editor.document);
    };
  }, [editor, nodeId, draftLabel]);

  if (sync.isLoading || (!editor && hasDraft)) {
    return (
      <p className="text-sm text-ink-3">
        <Trans>正在加载…</Trans>
      </p>
    );
  }
  if (!editor) {
    return (
      <button
        type="button"
        onClick={() => void sync.create(EMPTY_NOTE).then(() => setError(false), () => setError(true))}
        className="-mx-2 rounded-sm px-2 py-1 text-sm text-ink-3 transition-colors duration-150 hover:bg-fill hover:text-ink"
      >
        <Trans>写笔记…</Trans>
      </button>
    );
  }
  return (
    <>
      {merged && (
        <p role="status" className="mb-2 text-xs text-ink-3">
          {merged === "replace" ? (
            <Trans>已同步离线时写的内容。</Trans>
          ) : (
            <Trans>离线期间这篇笔记被改过，离线时写的内容接在了最后。</Trans>
          )}
        </p>
      )}
      <NoteSurface editor={editor} />
      {error && (
        <p role="status" className="mt-1 text-xs text-warning">
          <Trans>笔记暂时没同步上，会自动重试。</Trans>
        </p>
      )}
    </>
  );
}
