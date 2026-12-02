/**
 * 长笔记的离线副本（PWA）：
 * - 在线打开过的笔记，内容存一份在这台设备（localStorage），离线时也能打开、接着写。
 * - 离线时写的内容存成「草稿」，并记下开始离线编辑前的内容（base）。
 * - 联网后再打开这篇笔记时合并（planMerge）：
 *   服务器上的笔记没被别人改过（等于 base）→ 直接换成草稿；
 *   服务器上已经是草稿的内容 → 什么都不做；
 *   别人在这期间也改过 → 草稿接在笔记末尾（前面加一行「离线时写的」），两边的内容都不丢。
 * - 退出登录时和离线快照一起清掉（clearSnapshot 会调用 clearNotes）。
 */
const PREFIX = "note:v1:";

/** BlockNote 的块（editor.document）；这里只当 JSON 处理 */
export type Blocks = unknown[];

export type CachedNote = {
  doc: Blocks;
  /** 离线编辑开始前的内容；null = 当时还没有这篇笔记 */
  base: Blocks | null;
  /** 有离线时写的、还没合并到服务器的内容 */
  draft: boolean;
  savedAt: number;
};

export function loadNote(nodeId: string): CachedNote | null {
  try {
    const raw = localStorage.getItem(PREFIX + nodeId);
    if (!raw) return null;
    const n = JSON.parse(raw) as CachedNote;
    return n && Array.isArray(n.doc) ? n : null;
  } catch {
    return null;
  }
}

function write(nodeId: string, note: CachedNote) {
  try {
    localStorage.setItem(PREFIX + nodeId, JSON.stringify(note));
  } catch {
    /* 隐私模式或存储满了：不存，离线时这篇笔记就打不开 */
  }
}

/** 在线时：记下服务器上的最新内容（有未合并的草稿时不覆盖） */
export function cacheNote(nodeId: string, doc: Blocks, now = Date.now()) {
  if (loadNote(nodeId)?.draft) return;
  write(nodeId, { doc, base: null, draft: false, savedAt: now });
}

/** 离线时：存草稿；第一次离线修改时把原来的内容记成 base */
export function saveDraft(nodeId: string, doc: Blocks, now = Date.now()) {
  const prev = loadNote(nodeId);
  const base = prev?.draft ? prev.base : (prev?.doc ?? null);
  write(nodeId, { doc, base, draft: true, savedAt: now });
}

/** 合并完成：清掉草稿标记，内容换成合并后的 */
export function settleNote(nodeId: string, doc: Blocks, now = Date.now()) {
  write(nodeId, { doc, base: null, draft: false, savedAt: now });
}

export function clearNotes() {
  try {
    for (const key of Object.keys(localStorage)) if (key.startsWith(PREFIX)) localStorage.removeItem(key);
  } catch {
    /* 同上 */
  }
}

type Block = { type?: string; content?: unknown; children?: unknown[] };

/** 只有空段落（BlockNote 新建文档时就是一个空段落） */
export function isEmptyDoc(doc: Blocks): boolean {
  return doc.every((b) => {
    const x = b as Block;
    const empty = x.content === undefined || (Array.isArray(x.content) && x.content.length === 0);
    return x.type === "paragraph" && empty && (x.children ?? []).length === 0;
  });
}

const same = (a: Blocks, b: Blocks) => JSON.stringify(a) === JSON.stringify(b);

export function planMerge(server: Blocks, cached: CachedNote): "none" | "replace" | "append" {
  if (!cached.draft || same(server, cached.doc)) return "none";
  if (isEmptyDoc(cached.doc)) return "none";
  const untouched = cached.base === null ? isEmptyDoc(server) : same(server, cached.base);
  return untouched ? "replace" : "append";
}

/** 接到末尾时去掉块 id，避免和服务器上已有的块重复 */
export function withoutIds(doc: Blocks): Blocks {
  return doc.map((b) => {
    const copy: Record<string, unknown> = { ...(b as Record<string, unknown>) };
    delete copy.id;
    if (Array.isArray(copy.children)) copy.children = withoutIds(copy.children);
    return copy;
  });
}
