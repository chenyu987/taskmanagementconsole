/**
 * 长笔记的纯文本：从 ProseMirror JSON（BlockNote 存的格式）里取出所有文字，块之间换行。
 * 存在 nodes.noteText，供全文搜索、导出和「有没有笔记」判断用。
 */
export const MAX_NOTE_TEXT = 100_000;

type PMNode = { type?: string; text?: string; content?: PMNode[] };

/** 这些节点是「块」：前后换行 */
const BLOCKS = new Set(["paragraph", "heading", "blockContainer", "codeBlock", "listItem", "checkListItem", "bulletListItem", "numberedListItem", "quote", "tableCell"]);

export function noteTextFromJson(json: string): string {
  let doc: PMNode;
  try {
    doc = JSON.parse(json) as PMNode;
  } catch {
    return "";
  }
  const out: string[] = [];
  const walk = (n: PMNode) => {
    if (typeof n.text === "string") out.push(n.text);
    if (n.type === "hardBreak") out.push("\n");
    for (const c of n.content ?? []) walk(c);
    if (n.type && BLOCKS.has(n.type)) out.push("\n");
  };
  walk(doc);
  return out
    .join("")
    .replace(/\n{2,}/g, "\n")
    .trim()
    .slice(0, MAX_NOTE_TEXT);
}
