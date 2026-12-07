import { useEffect, useState, type RefObject } from "react";
import { createPortal } from "react-dom";
import { isTouch } from "@/lib/touch";

/**
 * 被截断（…）的文字，鼠标停一下就在下面显示完整内容（LYC 2026-12-07）。
 * 挂在一个容器上（比如任务表），容器里任何 `truncate` 的元素（包括标题的输入框）只要真的放不下就会显示；
 * 放得下的、正在输入的、触摸设备上都不显示。
 */
export function OverflowTooltip({ container }: { container: RefObject<HTMLElement | null> }) {
  const [tip, setTip] = useState<{ text: string; rect: DOMRect } | null>(null);

  useEffect(() => {
    const root = container.current;
    if (!root || isTouch()) return;
    let timer: number | undefined;
    let current: HTMLElement | null = null;
    const hide = () => {
      window.clearTimeout(timer);
      current = null;
      setTip(null);
    };
    const onOver = (e: PointerEvent) => {
      const el = clippedAt(e.target as Element, root);
      if (el === current) return;
      hide();
      if (!el) return;
      current = el;
      timer = window.setTimeout(() => {
        const text = textOf(el);
        if (current === el && text && document.activeElement !== el) setTip({ text, rect: el.getBoundingClientRect() });
      }, 400);
    };
    root.addEventListener("pointerover", onOver);
    root.addEventListener("pointerleave", hide);
    root.addEventListener("pointerdown", hide, true);
    window.addEventListener("scroll", hide, true);
    window.addEventListener("keydown", hide, true);
    return () => {
      hide();
      root.removeEventListener("pointerover", onOver);
      root.removeEventListener("pointerleave", hide);
      root.removeEventListener("pointerdown", hide, true);
      window.removeEventListener("scroll", hide, true);
      window.removeEventListener("keydown", hide, true);
    };
  }, [container]);

  if (!tip) return null;
  const below = tip.rect.bottom + 120 < window.innerHeight;
  const left = Math.max(8, Math.min(tip.rect.left - 8, window.innerWidth - 8 - 420));
  return createPortal(
    <div
      role="tooltip"
      className="pointer-events-none fixed z-50 max-w-[min(420px,calc(100vw-1rem))] rounded-md border border-line bg-raised px-2.5 py-1.5 text-sm break-words whitespace-pre-wrap text-ink shadow-pop"
      style={below ? { top: tip.rect.bottom + 4, left } : { bottom: window.innerHeight - tip.rect.top + 4, left }}
    >
      {tip.text}
    </div>,
    document.body,
  );
}

/** 从指针下的元素往上找，第一个被截断（text-overflow: ellipsis 且真的放不下）的元素 */
function clippedAt(target: Element, root: HTMLElement): HTMLElement | null {
  for (let el: Element | null = target; el && el !== root; el = el.parentElement) {
    if (!(el instanceof HTMLElement)) continue;
    if (getComputedStyle(el).textOverflow !== "ellipsis") continue;
    if (el.scrollWidth > el.clientWidth + 1) return el;
  }
  return null;
}

function textOf(el: HTMLElement) {
  const text = el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement ? el.value : el.textContent;
  return text?.trim() ?? "";
}
