import type { BlockNoteEditor } from "@blocknote/core";
import { useBlockNoteSync } from "@convex-dev/prosemirror-sync/blocknote";
import { Trans, useLingui } from "@lingui/react/macro";
import { useState } from "react";
import { api } from "../../../convex/_generated/api";
import { noteDictionary } from "./dictionary";
import { NoteSurface } from "./NoteSurface";

/** 新笔记的初始内容：一个空段落（BlockNote 的 ProseMirror 结构） */
export const EMPTY_NOTE = { type: "doc", content: [] };

/**
 * 一个节点的长笔记（真数据）：@convex-dev/prosemirror-sync 协同编辑，多个设备同时改会自动合并。
 * 读写权限在服务端 convex/notes.ts 按节点检查。还没有笔记时显示「写笔记」，点了才建文档，
 * 不会因为打开过详情就给每个任务建一篇空笔记。
 */
export function NoteEditor({ nodeId }: { nodeId: string }) {
  const { t } = useLingui();
  const [error, setError] = useState(false);
  const sync = useBlockNoteSync<BlockNoteEditor>(api.notes, nodeId, {
    editorOptions: { dictionary: noteDictionary(t`输入「/」插入标题、列表、待办…`) },
    onSyncError: () => setError(true),
  });

  if (sync.isLoading) {
    return (
      <p className="text-sm text-ink-3">
        <Trans>正在加载…</Trans>
      </p>
    );
  }
  if (!sync.editor) {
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
      <NoteSurface editor={sync.editor} />
      {error && (
        <p role="status" className="mt-1 text-xs text-warning">
          <Trans>笔记暂时没同步上，会自动重试。</Trans>
        </p>
      )}
    </>
  );
}
