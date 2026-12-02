import type { PartialBlock } from "@blocknote/core";
import { useCreateBlockNote } from "@blocknote/react";
import { useLingui } from "@lingui/react/macro";
import { noteDictionary } from "@/features/notes/dictionary";
import { NoteSurface } from "@/features/notes/NoteSurface";

/** 示例页的长笔记：本地 BlockNote 编辑器（不连 Convex），样式和真笔记一样 */
const SAMPLES: Record<string, PartialBlock[]> = {
  epic: [
    { type: "heading", props: { level: 2 }, content: "团购报价" },
    { type: "paragraph", content: "Vail 那边周三前回复。先别动价格，等报价回来再一起调。" },
    { type: "bulletListItem", content: "20 张以上每张 $629，含 Whistler 和 Park City" },
    { type: "bulletListItem", content: "要确认：学生票能不能混在同一单" },
    { type: "checkListItem", props: { checked: true }, content: "发邮件问价" },
    { type: "checkListItem", content: "对比去年 Ikon 的成交价" },
  ],
};

export function PreviewNote({ taskId }: { taskId: string }) {
  const { t } = useLingui();
  const editor = useCreateBlockNote({
    initialContent: SAMPLES[taskId],
    dictionary: noteDictionary(t`输入「/」插入标题、列表、待办…`),
  });
  return <NoteSurface editor={editor} />;
}
