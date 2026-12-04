/** 这一版的打包时间（ISO 字符串）；测试环境里没有 define 时为空 */
export const BUILD_TIME: string = typeof __BUILD_TIME__ === "string" ? __BUILD_TIME__ : "";

const EVENT = "tasktree:check-update";

/** 「⋯」菜单的「检查更新」：让 UpdatePrompt 马上问一次服务器，有新版本就直接换上 */
export function requestUpdateCheck() {
  window.dispatchEvent(new Event(EVENT));
}

export function onUpdateCheck(fn: () => void) {
  window.addEventListener(EVENT, fn);
  return () => window.removeEventListener(EVENT, fn);
}
