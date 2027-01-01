import { t as tGlobal } from "@lingui/core/macro";
import { Trans, useLingui } from "@lingui/react/macro";
import { Repeat } from "lucide-react";
import { useState } from "react";
import { cn } from "@/lib/utils";
import { MENU_ITEM, Popover } from "./Popover";
import { formatRepeat, parseRepeat, repeatKind, WEEK } from "./repeat";

/**
 * 重复任务（LYC 2026-12-11）：一周里哪几天重置成「待开始」。值是 "1,3,5"（0 = 周日，和 convex/lib/repeat.ts 一样）。
 * 显示时星期一排第一（中国习惯，和日历视图一样）。
 */

function dayShort(d: number): string {
  switch (d) {
    case 1:
      return tGlobal`一`;
    case 2:
      return tGlobal`二`;
    case 3:
      return tGlobal`三`;
    case 4:
      return tGlobal`四`;
    case 5:
      return tGlobal`五`;
    case 6:
      return tGlobal`六`;
    default:
      return tGlobal`日`;
  }
}

/** 「每天」「工作日」「周末」或「每周一、三、五」 */
export function repeatLabel(repeat: string | undefined): string {
  switch (repeatKind(repeat)) {
    case null:
      return "";
    case "daily":
      return tGlobal`每天`;
    case "weekdays":
      return tGlobal`工作日`;
    case "weekend":
      return tGlobal`周末`;
    default: {
      const days = parseRepeat(repeat);
      const list = WEEK.filter((d) => days.includes(d))
        .map(dayShort)
        .join(tGlobal`、`);
      return tGlobal`每周${list}`;
    }
  }
}

/** 标题旁边的小标记：一看就知道是重复出现的任务 */
export function RepeatMark({ repeat }: { repeat?: string }) {
  if (!repeat) return null;
  const label = repeatLabel(repeat);
  return (
    <span
      className="ml-1 flex shrink-0 text-ink-3"
      title={tGlobal`重复：${label}`}
      aria-label={tGlobal`重复：${label}`}
    >
      <Repeat size={12} />
    </span>
  );
}

/** 「重复」列的编辑器：七个星期按钮点一下选上 / 取消，「不重复」清掉 */
export function RepeatPicker({
  repeat,
  onChange,
}: {
  repeat?: string;
  onChange: (repeat: string | null) => void;
}) {
  const { t } = useLingui();
  const [open, setOpen] = useState(false);
  const days = parseRepeat(repeat);
  const toggle = (d: number) =>
    onChange(formatRepeat(days.includes(d) ? days.filter((x) => x !== d) : [...days, d]));
  const label = repeatLabel(repeat);
  return (
    <div className="relative w-full min-w-0">
      <button
        type="button"
        aria-label={t`重复`}
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className="flex h-7 w-full min-w-0 items-center gap-1 overflow-hidden rounded-sm text-left text-sm"
      >
        {label ? (
          <span className="inline-flex max-w-full items-center gap-1 rounded-sm bg-fill px-1.5 text-sm leading-5 text-ink-2">
            <Repeat size={12} className="shrink-0" />
            <span className="truncate">{label}</span>
          </span>
        ) : (
          <span className="text-ink-3 opacity-0 group-hover/row:opacity-100">—</span>
        )}
      </button>
      {open && (
        <Popover onClose={() => setOpen(false)}>
          <p className="px-2 pb-1.5 pt-1 text-xs text-ink-3">
            <Trans>这几天自动回到「待开始」</Trans>
          </p>
          <div className="flex gap-1 px-2 pb-2" role="group" aria-label={t`重复的日子`}>
            {WEEK.map((d) => (
              <button
                key={d}
                type="button"
                aria-pressed={days.includes(d)}
                onClick={() => toggle(d)}
                className={cn(
                  "grid size-8 place-items-center rounded-sm text-sm transition-colors duration-150",
                  days.includes(d)
                    ? "bg-selected font-medium text-accent"
                    : "bg-fill text-ink-2 hover:bg-line/60 hover:text-ink",
                )}
              >
                {dayShort(d)}
              </button>
            ))}
          </div>
          <button type="button" className={MENU_ITEM} onClick={() => onChange(formatRepeat([0, 1, 2, 3, 4, 5, 6]))}>
            {t`每天`}
          </button>
          <button type="button" className={MENU_ITEM} onClick={() => onChange(formatRepeat([1, 2, 3, 4, 5]))}>
            {t`工作日`}
          </button>
          {days.length > 0 && (
            <button
              type="button"
              className={MENU_ITEM}
              onClick={() => {
                onChange(null);
                setOpen(false);
              }}
            >
              {t`不重复`}
            </button>
          )}
        </Popover>
      )}
    </div>
  );
}
