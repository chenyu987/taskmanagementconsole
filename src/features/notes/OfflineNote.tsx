import type { PartialBlock } from "@blocknote/core";
import { useCreateBlockNote } from "@blocknote/react";
import { Trans, useLingui } from "@lingui/react/macro";
import { useEffect } from "react";
import { isEmptyDoc, loadNote, saveDraft } from "@/lib/noteCache";
import { noteDictionary } from "./dictionary";
import { NoteSurface } from "./NoteSurface";

/**
 * 离线时的笔记（PWA）：从这台设备存的副本打开，改动存成草稿（src/lib/noteCache.ts），
 * 联网后打开这篇笔记时由 NoteEditor 合并到服务器。
 */
export function OfflineNote({ nodeId }: { nodeId: string }) {
  const { t } = useLingui();
  const cached = loadNote(nodeId);
  const editor = useCreateBlockNote({
    initialContent: cached && !isEmptyDoc(cached.doc) ? (cached.doc as PartialBlock[]) : undefined,
    dictionary: noteDictionary(t`输入「/」插入标题、列表、待办…`),
  });
  useEffect(() => {
    let timer: number | undefined;
    const off = editor.onChange(() => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => saveDraft(nodeId, editor.document), 300);
    });
    return () => {
      // 关掉时立刻存，不等防抖
      if (timer !== undefined) saveDraft(nodeId, editor.document);
      window.clearTimeout(timer);
      off();
    };
  }, [editor, nodeId]);

  return (
    <>
      <p className="mb-2 text-xs text-ink-3">
        {cached ? (
          <Trans>离线编辑：改动先存在这台设备上，联网后打开这篇笔记会自动同步。</Trans>
        ) : (
          <Trans>这篇笔记还没在这台设备上打开过，看不到之前的内容；现在写的会在联网后接到笔记里。</Trans>
        )}
      </p>
      <NoteSurface editor={editor} />
    </>
  );
}
