import { useEffect, useRef, type RefObject } from "react";
import { isTouch } from "./touch";

/** 至少横着滑这么远才算（px） */
const MIN_DX = 60;
/** 横向位移至少是纵向的这么多倍（斜着滑、上下滚动不算） */
const RATIO = 1.5;
/** 太慢的拖动不算「滑一下」（ms） */
const MAX_MS = 700;

/**
 * 一次手势是不是「左右滑一下」：返回 "next"（手指往左滑 = 下一个）、"prev"（往右滑 = 上一个）或 null。
 * 纯函数，`tests/swipeNav.test.ts`。
 */
export function swipeDirection(dx: number, dy: number, ms: number): "next" | "prev" | null {
  if (ms > MAX_MS) return null;
  if (Math.abs(dx) < MIN_DX || Math.abs(dx) < Math.abs(dy) * RATIO) return null;
  return dx < 0 ? "next" : "prev";
}

/**
 * 手指底下那些能横着滚的元素（宽表格等），从里到外，记下手指按下时滚到哪了。
 * 停在边上的不算「能滚」：滚到头了再滑一下就切换。
 */
function horizontalScrollers(from: Element | null, root: Element) {
  const out: { el: Element; left: number; max: number }[] = [];
  for (let el = from; el && el !== root.parentElement; el = el.parentElement) {
    if (el.scrollWidth <= el.clientWidth + 1) continue;
    const ox = getComputedStyle(el).overflowX;
    if (ox !== "auto" && ox !== "scroll") continue;
    out.push({ el, left: el.scrollLeft, max: el.scrollWidth - el.clientWidth });
  }
  return out;
}

/**
 * 手机上在 `ref` 区域里左右滑一下，切到上一个 / 下一个（LYC 2026-12-07：任务表左右滑切换视图）。
 * 不抢别的手势：
 * - 手指下面的表格还能往那个方向滚（没到头），就让它滚，不切换；
 * - 在输入框、可编辑区域、拖动柄（`touch-none`，比如时间线的条）、`data-no-swipe` / `data-no-tab-swipe` 里开始的不算；
 * - 正在选文字、两根手指（缩放）不算。
 * 只在触摸设备上生效；`enabled = false` 时（抽屉、勾选工具条开着）不切换。
 */
export function useSwipeNav(
  ref: RefObject<HTMLElement | null>,
  onSwipe: (dir: "next" | "prev") => void,
  enabled = true,
) {
  const cb = useRef(onSwipe);
  const on = useRef(enabled);
  useEffect(() => {
    cb.current = onSwipe;
    on.current = enabled;
  });

  useEffect(() => {
    const root = ref.current;
    if (!root || !isTouch()) return;
    let start: { x: number; y: number; t: number; scrollers: ReturnType<typeof horizontalScrollers> } | null = null;

    const down = (e: TouchEvent) => {
      start = null;
      if (!on.current || e.touches.length !== 1) return;
      const target = e.target instanceof Element ? e.target : null;
      if (target?.closest("input, textarea, select, [contenteditable='true'], [data-no-swipe], [data-no-tab-swipe], .touch-none")) return;
      const p = e.touches[0];
      start = { x: p.clientX, y: p.clientY, t: performance.now(), scrollers: horizontalScrollers(target, root) };
    };
    const multi = (e: TouchEvent) => {
      if (e.touches.length > 1) start = null;
    };
    const up = (e: TouchEvent) => {
      const s = start;
      start = null;
      if (!s || !on.current || e.changedTouches.length !== 1) return;
      const p = e.changedTouches[0];
      const dir = swipeDirection(p.clientX - s.x, p.clientY - s.y, performance.now() - s.t);
      if (!dir) return;
      // 手指下面的表格在这个方向上本来还能滚（或者这次已经滚动了）：是在滚表格，不是切换
      const scrolled = s.scrollers.some(({ el, left, max }) =>
        el.scrollLeft !== left || (dir === "next" ? left < max - 1 : left > 1),
      );
      if (scrolled) return;
      const sel = window.getSelection();
      if (sel && !sel.isCollapsed) return;
      cb.current(dir);
    };
    const cancel = () => {
      start = null;
    };
    root.addEventListener("touchstart", down, { passive: true });
    root.addEventListener("touchmove", multi, { passive: true });
    root.addEventListener("touchend", up, { passive: true });
    root.addEventListener("touchcancel", cancel, { passive: true });
    return () => {
      root.removeEventListener("touchstart", down);
      root.removeEventListener("touchmove", multi);
      root.removeEventListener("touchend", up);
      root.removeEventListener("touchcancel", cancel);
    };
  }, [ref]);
}

/** 切换后内容从滑动的方向进来一点（180ms，缓出），表达「换到了旁边那一页」；系统设了减少动态效果就不动 */
export function slideIn(el: HTMLElement | null, dir: "next" | "prev") {
  if (!el || typeof el.animate !== "function") return;
  if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
  const from = dir === "next" ? 24 : -24;
  el.animate(
    [
      { transform: `translateX(${from}px)`, opacity: 0.4 },
      { transform: "none", opacity: 1 },
    ],
    { duration: 180, easing: "cubic-bezier(0.2, 0, 0, 1)" },
  );
}
