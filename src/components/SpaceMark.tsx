import { createContext, useContext, type ReactNode } from "react";
import { optionTag } from "@/features/tasks/tagColor";
import { cn } from "@/lib/utils";

/** 有标记的空间：图标（emoji 或 1–2 个字）和颜色都可以不设 */
export type MarkedSpace = { _id: string; name: string; icon?: string; color?: string };

/** 没设图标时用名字的第一个字（按字素取，emoji 不会被切开） */
export function spaceGlyph(ws: MarkedSpace): string {
  if (ws.icon) return ws.icon;
  const name = ws.name.trim();
  if (!name) return "·";
  const first =
    typeof Intl.Segmenter === "function"
      ? ([...new Intl.Segmenter(undefined, { granularity: "grapheme" }).segment(name)][0]?.segment ?? name[0])
      : [...name][0];
  return /^[a-z]$/i.test(first) ? first.toUpperCase() : first;
}

/**
 * 空间的标记（LYC 2026-12-10）：几个空间的任务混在一起时，放在标题前面，一眼看出是哪个空间的。
 * 小圆角方块，底色是空间的颜色（和领域标签同一套），里面是图标或名字的第一个字。
 */
export function SpaceMark({ ws, className }: { ws: MarkedSpace; className?: string }) {
  const glyph = spaceGlyph(ws);
  return (
    <span
      role="img"
      aria-label={ws.name}
      title={ws.name}
      className={cn(
        "inline-grid h-4 min-w-4 shrink-0 select-none place-items-center px-0.5 overflow-hidden rounded-sm text-xs font-semibold leading-none",
        optionTag(ws._id, ws.color),
        className,
      )}
    >
      {glyph}
    </span>
  );
}

/**
 * 当前视图要不要给每个任务加空间标记：表格以外的布局（时间线、日历、今日）用这个取，不用一层层传。
 * 值为空 = 只有一个空间，不显示。
 */
export const SpaceMarkContext = createContext<((workspaceId: string) => ReactNode) | undefined>(undefined);

/** 某个任务的空间标记（不该显示时为 null） */
export function TaskSpaceMark({ workspaceId, className }: { workspaceId: string; className?: string }) {
  const mark = useContext(SpaceMarkContext);
  if (!mark) return null;
  return <span className={cn("inline-flex shrink-0", className)}>{mark(workspaceId)}</span>;
}
