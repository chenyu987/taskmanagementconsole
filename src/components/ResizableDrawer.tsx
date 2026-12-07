import { useLingui } from "@lingui/react/macro";
import { useEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { cn } from "@/lib/utils";

/**
 * 右侧抽屉（任务详情、笔记、编辑视图）：左边缘可以拖动调整宽度（LYC 2026-12-04）。
 * 学 Notion 的侧边预览：拖动边缘调整大小，点一下边缘（没拖）关闭，⌘\ / Ctrl+\ 也关闭。
 * 宽度存在这台设备上（每种抽屉一份），键盘聚焦后左右方向键每次 32px。
 * 手机上占满整屏，左边缘不能拖（拖不了也没地方拖）；像 iPhone 的弹出页，从上面往下滑就关掉
 * （内容已经滚到最上面时才算，输入框、笔记里拖动不算），也可以点抽屉里的关闭按钮（LYC 2026-12-07）。
 */
const KEY = "tasktree.drawerWidth:";
const MIN = 360;
const STEP = 32;

// 手机竖屏（窄于 640px）占满整屏，宽屏留 80px 看得到下面的表格
const maxWidth = () => (window.innerWidth < 640 ? window.innerWidth : Math.max(MIN, window.innerWidth - 80));
const clamp = (w: number) => Math.round(Math.min(maxWidth(), Math.max(MIN, w)));

function load(kind: string, fallback: number) {
  try {
    const v = Number(localStorage.getItem(KEY + kind));
    return Number.isFinite(v) && v >= MIN ? v : fallback;
  } catch {
    return fallback;
  }
}

export function ResizableDrawer({
  kind,
  defaultWidth,
  label,
  onClose,
  children,
}: {
  /** 存宽度用的名字，如 "detail" / "note" / "view" */
  kind: string;
  defaultWidth: number;
  label: string;
  onClose: () => void;
  children: ReactNode;
}) {
  const { t } = useLingui();
  const [width, setWidth] = useState(() => load(kind, defaultWidth));
  const drag = useRef<{ x: number; w: number; moved: boolean } | null>(null);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === "\\") {
        e.preventDefault();
        onClose();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);
  const [active, setActive] = useState(false);
  const aside = useRef<HTMLElement>(null);
  const pull = useSwipeDownToClose(aside, onClose);
  const save = (w: number | null) => {
    const next = w === null ? defaultWidth : clamp(w);
    setWidth(next);
    try {
      if (w === null) localStorage.removeItem(KEY + kind);
      else localStorage.setItem(KEY + kind, String(next));
    } catch {
      // 拿不到 localStorage 时只在这次打开里生效
    }
  };
  return (
    <aside
      ref={aside}
      role="dialog"
      aria-label={label}
      style={{
        width: Math.min(width, maxWidth()),
        transform: pull.offset ? `translateY(${pull.offset}px)` : undefined,
        transition: pull.dragging ? "none" : "transform 200ms ease-out",
      }}
      className="fixed inset-y-0 right-0 z-30 flex max-w-full flex-col bg-raised shadow-pop motion-reduce:transition-none"
    >
      {/* 手机上顶部一条小横杠：提示可以往下滑关掉 */}
      <span aria-hidden className="mx-auto mt-2 h-1 w-9 shrink-0 rounded-full bg-line sm:hidden" />
      <span
        role="separator"
        aria-orientation="vertical"
        aria-label={t`调整宽度`}
        aria-valuenow={width}
        aria-valuemin={MIN}
        tabIndex={0}
        title={t`关闭：点击或 ⌘\\
调整大小：拖动`}
        onPointerDown={(e) => {
          e.preventDefault();
          e.currentTarget.setPointerCapture(e.pointerId);
          drag.current = { x: e.clientX, w: width, moved: false };
          setActive(true);
        }}
        onPointerMove={(e) => {
          // 抽屉在右边：往左拖变宽
          if (!drag.current) return;
          if (Math.abs(e.clientX - drag.current.x) > 3) drag.current.moved = true;
          if (drag.current.moved) setWidth(clamp(drag.current.w - (e.clientX - drag.current.x)));
        }}
        onPointerUp={(e) => {
          if (!drag.current) return;
          const { moved } = drag.current;
          const w = drag.current.w - (e.clientX - drag.current.x);
          drag.current = null;
          setActive(false);
          // 像 Notion：点一下（没拖动）就是关闭
          if (moved) save(w);
          else onClose();
        }}
        onPointerCancel={() => {
          drag.current = null;
          setActive(false);
        }}
        onKeyDown={(e) => {
          if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
            e.preventDefault();
            save(width + (e.key === "ArrowLeft" ? STEP : -STEP));
          }
        }}
        className={cn(
          "absolute inset-y-0 -left-1.5 z-10 w-3 cursor-col-resize max-sm:hidden touch-none outline-none",
          "after:absolute after:inset-y-0 after:left-1/2 after:w-px after:-translate-x-1/2 after:transition-colors after:duration-150",
          "hover:after:bg-ink-3 focus-visible:after:bg-accent",
          active && "after:bg-accent hover:after:bg-accent",
        )}
      />
      {children}
    </aside>
  );
}

/**
 * 手机上往下滑关掉抽屉：手指按下时，手指下面能滚动的内容已经在最上面，才开始跟着手指往下移；
 * 松手时拉了超过 100px（或者甩得够快）就滑出去关掉，不然弹回去。
 * 用原生 touch 监听（passive: false），拉动时挡住页面本身的回弹。
 */
function useSwipeDownToClose(ref: RefObject<HTMLElement | null>, onClose: () => void) {
  const [offset, setOffset] = useState(0);
  const [dragging, setDragging] = useState(false);
  const close = useRef(onClose);
  useEffect(() => {
    close.current = onClose;
  }, [onClose]);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    let start: { y: number; x: number; t: number } | null = null;
    let pulling = false;
    let dy = 0;
    const atTop = (target: EventTarget | null) => {
      for (let n = target as HTMLElement | null; n && n !== el; n = n.parentElement) {
        if (n.matches("input, textarea, select, [contenteditable='true']")) return false;
        const oy = getComputedStyle(n).overflowY;
        if ((oy === "auto" || oy === "scroll") && n.scrollHeight > n.clientHeight && n.scrollTop > 0) return false;
      }
      return true;
    };
    const onStart = (e: TouchEvent) => {
      if (window.innerWidth >= 640 || e.touches.length !== 1 || !atTop(e.target)) return;
      start = { y: e.touches[0].clientY, x: e.touches[0].clientX, t: Date.now() };
      pulling = false;
      dy = 0;
    };
    const onMove = (e: TouchEvent) => {
      if (!start) return;
      const ddy = e.touches[0].clientY - start.y;
      const ddx = e.touches[0].clientX - start.x;
      if (!pulling) {
        // 先往上滑或横着滑：交给内容自己滚
        if (ddy < 0 || Math.abs(ddx) > Math.abs(ddy)) {
          if (Math.abs(ddy) > 6 || Math.abs(ddx) > 6) start = null;
          return;
        }
        if (ddy < 8) return;
        pulling = true;
        setDragging(true);
      }
      e.preventDefault();
      dy = Math.max(0, ddy);
      setOffset(dy);
    };
    const onEnd = () => {
      if (!start) return;
      const fast = pulling && dy / Math.max(1, Date.now() - start.t) > 0.6;
      start = null;
      if (!pulling) return;
      pulling = false;
      setDragging(false);
      if (dy > 100 || fast) {
        setOffset(window.innerHeight);
        setTimeout(() => close.current(), 200);
      } else {
        setOffset(0);
      }
    };
    el.addEventListener("touchstart", onStart, { passive: true });
    el.addEventListener("touchmove", onMove, { passive: false });
    el.addEventListener("touchend", onEnd);
    el.addEventListener("touchcancel", onEnd);
    return () => {
      el.removeEventListener("touchstart", onStart);
      el.removeEventListener("touchmove", onMove);
      el.removeEventListener("touchend", onEnd);
      el.removeEventListener("touchcancel", onEnd);
    };
  }, [ref]);
  return { offset, dragging };
}
