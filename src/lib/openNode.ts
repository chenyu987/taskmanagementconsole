import { navigate } from "./useHashRoute";

/**
 * 从别的地方（⌘K 搜索）打开一个节点：先回到任务表，任务表里有这一行就打开详情，没有（项目、要点等）就到大纲里放大到它。
 * 任务表可能还没挂上（在别的页面），所以先记在这里，任务表挂上时取走；已经在任务表上就靠事件通知。
 */
let pending: string | null = null;
const EVENT = "tasktree:open-node";

export function openNode(id: string) {
  pending = id;
  window.dispatchEvent(new CustomEvent(EVENT, { detail: id }));
  const route = window.location.hash.replace(/^#/, "") || "/";
  if (route !== "/") navigate("/");
}

/** 任务表挂上时取走等待打开的节点 */
export function takePendingOpen(): string | null {
  const id = pending;
  pending = null;
  return id;
}

export function onOpenNode(cb: (id: string) => void): () => void {
  const h = (e: Event) => {
    pending = null;
    cb((e as CustomEvent<string>).detail);
  };
  window.addEventListener(EVENT, h);
  return () => window.removeEventListener(EVENT, h);
}

/** ⌘K 之外也能打开搜索框（导航里的「搜索」） */
const SEARCH_EVENT = "tasktree:open-search";
export function openSearch() {
  window.dispatchEvent(new Event(SEARCH_EVENT));
}
export function onOpenSearch(cb: () => void): () => void {
  window.addEventListener(SEARCH_EVENT, cb);
  return () => window.removeEventListener(SEARCH_EVENT, cb);
}
