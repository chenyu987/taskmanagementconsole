import type { BlockNoteEditor } from "@blocknote/core";
import { BlockNoteView } from "@blocknote/ariakit";
import "@blocknote/ariakit/style.css";
import "./notes.css";

/**
 * 长笔记的编辑区（BlockNote）。真数据（NoteEditor）和示例页共用这一层，主题见 notes.css。
 * 「/」插入标题、列表、待办、引用、代码块等；选中文字出现格式工具条；左边手柄拖动整块。
 */
export function NoteSurface({ editor, editable = true }: { editor: BlockNoteEditor; editable?: boolean }) {
  return (
    <div className="tasktree-note">
      <BlockNoteView editor={editor} editable={editable} />
    </div>
  );
}
