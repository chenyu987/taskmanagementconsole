import { useLingui } from "@lingui/react/macro";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { cn } from "@/lib/utils";

/**
 * 右侧抽屉（任务详情、笔记、编辑视图）：左边缘可以拖动调整宽度（LYC 2026-12-04）。
 * 学 Notion 的侧边预览：拖动边缘调整大小，点一下边缘（没拖）关闭，⌘\ / Ctrl+\ 也关闭。
 * 宽度存在这台设备上（每种抽屉一份），键盘聚焦后左右方向键每次 32px。
 * 手机上占满整屏，左边缘不能拖（拖不了也没地方拖），关闭用抽屉里的关闭按钮。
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
      role="dialog"
      aria-label={label}
      style={{ width: Math.min(width, maxWidth()) }}
      className="fixed inset-y-0 right-0 z-30 flex max-w-full flex-col bg-raised shadow-pop"
    >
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
