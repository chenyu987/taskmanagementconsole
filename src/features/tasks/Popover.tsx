import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { cn } from "@/lib/utils";

/** 菜单里的一项（任务表、空间筛选共用） */
export const MENU_ITEM =
  "flex w-full items-center justify-between gap-3 rounded-sm px-2 py-1 text-left text-sm text-ink-2 transition-colors duration-150 hover:bg-line/60 hover:text-ink";

/** 吞掉接下来这一次点击（松开鼠标之后就不再拦） */
function swallowNextClick() {
  const stop = (e: MouseEvent) => {
    e.stopPropagation();
    e.preventDefault();
    done();
  };
  const up = () => setTimeout(done, 0);
  const done = () => {
    document.removeEventListener("click", stop, true);
    document.removeEventListener("mouseup", up, true);
  };
  document.addEventListener("click", stop, true);
  document.addEventListener("mouseup", up, true);
}

/**
 * 弹出菜单。画在页面最上层（portal 到 body，fixed 定位），不会被表格的横向滚动区域裁掉；
 * 下面放不下就往上弹，高度不超过窗口能放下的部分。位置跟着放它的那个元素（父元素），滚动、缩放窗口时跟着走。
 */
export function Popover({
  children,
  onClose,
  align = "left",
  wide,
  tall,
  className,
}: {
  children: ReactNode;
  onClose: () => void;
  align?: "left" | "right";
  wide?: boolean;
  /** 长菜单（表头菜单）：高度放宽到窗口的 70% */
  tall?: boolean;
  /** 改宽度（条件编辑器要更宽） */
  className?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const marker = useRef<HTMLSpanElement>(null);
  const [pos, setPos] = useState<CSSProperties | null>(null);
  useEffect(() => {
    // 用 pointerdown（捕获阶段）：思维导图 / 树状图的画布（React Flow）在 pointerdown 上 preventDefault，
    // 浏览器就不再发 mousedown，点画布时菜单收不回去
    const onDown = (e: PointerEvent) => {
      const target = e.target as Node;
      // 点在菜单里，或点在打开它的那个按钮上（按钮自己会切换开关）都不算「点外面」
      if (ref.current?.contains(target) || marker.current?.parentElement?.contains(target)) return;
      onClose();
      // 像 Notion：菜单开着时点外面只是关掉菜单，这一下不再触发别的（比如打开旁边的单元格、把光标放进标题）。
      // 点在另一个菜单里（菜单套菜单）照常
      if (!(target instanceof Element && target.closest("[role=menu]"))) {
        e.preventDefault();
        swallowNextClick();
      }
    };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("pointerdown", onDown, true);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onDown, true);
      document.removeEventListener("keydown", onKey);
    };
  }, [onClose]);
  useLayoutEffect(() => {
    const place = () => {
      const anchor = marker.current?.parentElement;
      const menu = ref.current;
      if (!anchor || !menu) return;
      const r = anchor.getBoundingClientRect();
      const vh = window.innerHeight;
      const vw = window.innerWidth;
      const want = Math.min(tall ? vh * 0.7 : wide ? 384 : 288, menu.scrollHeight);
      const below = vh - r.bottom - 12;
      const above = r.top - 12;
      const up = below < want && above > below;
      const width = menu.offsetWidth;
      const left = align === "right" ? r.right - width : r.left;
      setPos({
        position: "fixed",
        left: Math.max(8, Math.min(left, vw - width - 8)),
        ...(up ? { bottom: vh - r.top + 4 } : { top: r.bottom + 4 }),
        maxHeight: Math.max(120, Math.min(want, up ? above : below)),
      });
    };
    place();
    window.addEventListener("scroll", place, true);
    window.addEventListener("resize", place);
    // 内容变了（翻到别的菜单页、加了选项）高度会变，重新放
    const ro = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(place);
    if (ref.current?.firstElementChild) ro?.observe(ref.current.firstElementChild);
    return () => {
      window.removeEventListener("scroll", place, true);
      window.removeEventListener("resize", place);
      ro?.disconnect();
    };
  }, [align, wide, tall]);
  return (
    <>
      <span ref={marker} hidden />
      {createPortal(
        <div
          ref={ref}
          role="menu"
          style={pos ?? { position: "fixed", visibility: "hidden", top: 0, left: 0 }}
          className={cn("z-50 overflow-y-auto rounded-md bg-raised p-1 shadow-pop", wide ? "w-64" : "w-52", className)}
        >
          <div>{children}</div>
        </div>,
        document.body,
      )}
    </>
  );
}
