import { Trans, useLingui } from "@lingui/react/macro";
import { CalendarArrowUp } from "lucide-react";
import { useState } from "react";
import { cn } from "@/lib/utils";
import { dateString, type Task } from "./model";
import { buildIcs } from "./ics";
import { Popover } from "./Popover";

/**
 * 「待写日历」工具栏上的「导出到日历」：把这个视图里的任务导成 .ics（完成那天的全天事件），
 * 导进 Google Calendar 之后一键标成「已写入日历」（对应 Notion 的 Logged）。
 */
export function LogToCalendar({ rows, today, className, onMarkLogged }: { rows: Task[]; today: string; className: string; onMarkLogged: (ids: string[]) => void }) {
  const { t } = useLingui();
  const [exported, setExported] = useState<string[] | null>(null);
  if (rows.length === 0) return null;

  const download = () => {
    const events = rows.map((r) => ({
      uid: r._id,
      date: r.completedAt ? dateString(r.completedAt) : today,
      title: r.title,
      description: r.actualHours !== undefined ? t`实际工时 ${r.actualHours} 小时` : undefined,
    }));
    const blob = new Blob([buildIcs(events, new Date())], { type: "text/calendar;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `tasktree-${today}.ics`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    setExported(rows.map((r) => r._id));
  };

  const count = rows.length;
  return (
    <div className="relative">
      <button type="button" onClick={download} title={t`导出 .ics，导进 Google Calendar 等日历`} className={cn(className, "w-auto gap-1 px-1.5 text-sm")}>
        <CalendarArrowUp size={14} />
        <Trans>导出到日历（{count}）</Trans>
      </button>
      {exported && (
        <Popover onClose={() => setExported(null)} align="right">
          <div className="w-64 space-y-2 p-2 text-sm">
            <p className="text-ink-2">
              <Trans>导进日历以后，把这 {exported.length} 项标成「已写入日历」？</Trans>
            </p>
            <div className="flex gap-3">
              <button
                type="button"
                onClick={() => {
                  onMarkLogged(exported);
                  setExported(null);
                }}
                className="font-medium text-ink transition-opacity duration-150 hover:opacity-80"
              >
                <Trans>标成已写入</Trans>
              </button>
              <button type="button" onClick={() => setExported(null)} className="text-ink-3 transition-colors duration-150 hover:text-ink">
                <Trans>先不标</Trans>
              </button>
            </div>
          </div>
        </Popover>
      )}
    </div>
  );
}
