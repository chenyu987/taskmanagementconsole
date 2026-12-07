import { useSyncExternalStore } from "react";

/**
 * 外观（LYC 2026-12-07，像 Notion 设置里的「外观」）：跟随系统 / 浅色 / 深色，存在这台设备上。
 * 结果写到 <html data-theme>，index.css 的深色 token 挂在 :root[data-theme="dark"] 上；
 * index.html 里有同样逻辑的小脚本，第一次绘制前就设好。跟随系统时系统切换深浅色也跟着变。
 */
export type ThemeMode = "system" | "light" | "dark";
export const THEME_MODES: readonly ThemeMode[] = ["system", "light", "dark"];
const KEY = "tasktree.theme";
/** 和 --color-canvas 一致（iPhone 状态栏、浏览器标签栏的颜色） */
const BAR = { light: "#fdfdfd", dark: "#101010" };

const listeners = new Set<() => void>();
const media = typeof window !== "undefined" ? window.matchMedia("(prefers-color-scheme: dark)") : null;

export function getThemeMode(): ThemeMode {
  try {
    const m = localStorage.getItem(KEY);
    return m === "light" || m === "dark" ? m : "system";
  } catch {
    return "system";
  }
}

function apply() {
  const mode = getThemeMode();
  const dark = mode === "dark" || (mode === "system" && !!media?.matches);
  document.documentElement.dataset.theme = dark ? "dark" : "light";
  for (const meta of document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]')) {
    meta.content = dark ? BAR.dark : BAR.light;
  }
}

export function setThemeMode(mode: ThemeMode) {
  try {
    if (mode === "system") localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, mode);
  } catch {
    // 无痕模式等存不了：只在这次打开里生效
  }
  apply();
  for (const l of listeners) l();
}

/** 启动时调用一次：按设置定好，并跟着系统深浅色切换 */
export function initTheme() {
  apply();
  media?.addEventListener("change", apply);
}

export function useThemeMode(): ThemeMode {
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    getThemeMode,
  );
}
