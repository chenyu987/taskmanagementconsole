import { Trans } from "@lingui/react/macro";
import { useState } from "react";
import { ExportButtonView } from "@/features/export/ExportButton";
import { LocaleSwitch } from "@/lib/LocaleSwitch";
import { TodayView, type TodayData, type TodayTask } from "@/features/today/TodayView";
import type { Person } from "@/features/tasks/model";

/**
 * 设计确认 / 截图用：今日视图的样例数据，勾选在内存里完成。
 * 打开方式：本地 /?preview=today（固定「今天」= 2026-12-01，截图稳定）
 * 演示 LYC 的合并视图：私人和 EverHarvest 的任务在同一个列表里，每行标出空间，可按空间筛选。
 */
export const TODAY = "2026-12-01";
const NAV_LINK = "text-sm text-ink-3 transition-colors duration-150 hover:text-ink";
const E = "e";
const P = "p";
export const WORKSPACES = [
  { _id: E, name: "EverHarvest" },
  { _id: P, name: "私人" },
];
export const PEOPLE: Person[] = [
  { userId: "lyc", email: "lyc@example.com", name: "LYC", pending: false, workspaceIds: [P, E], isMe: true },
  { userId: "team", email: "cx@example.com", name: "cxuq", pending: false, workspaceIds: [E], isMe: false },
];

type Loose = Omit<Partial<TodayTask>, "_id" | "workspaceId"> & { _id: string; title: string; workspaceId: string };
const task = (t: Loose): TodayTask => ({ type: "task", status: "pending", crumbs: [], ...t }) as unknown as TodayTask;

export const SAMPLE: TodayData = {
  vision: "把 EverHarvest 做成不需要我也能运转的生意，留出时间给家人和身体。",
  overdue: [
    task({ _id: "epic", title: "确认 Epic Pass 团购报价", workspaceId: E, status: "blocked", assigneeId: "team", priority: "p0", dueDate: "2026-11-28", crumbs: ["雪票采购"] }),
  ],
  today: [
    task({ _id: "weekly", title: "和 cxuq 过本周订单", workspaceId: E, status: "in_progress", crumbs: ["运营", "周会"], dueDate: TODAY }),
    task({ _id: "ikon", title: "更新 Ikon Pass 价格表", workspaceId: E, assigneeId: "team", priority: "p1", startDate: "2026-11-30", dueDate: "2026-12-03", crumbs: ["雪票采购"] }),
    task({ _id: "faq", title: "整理客服常见问题", workspaceId: E, assigneeId: "ai", status: "in_progress", crumbs: ["客服"] }),
    task({ _id: "run", title: "跑步 5 公里", workspaceId: P, dueDate: TODAY, crumbs: ["健康"] }),
    task({ _id: "read", title: "读完《穷查理宝典》第 3 章", workspaceId: P, status: "in_progress", crumbs: ["学习", "读书"] }),
    task({ _id: "refund", title: "回复 3 位客户的退款邮件", workspaceId: E, status: "done", crumbs: ["客服"] }),
    task({ _id: "checkup", title: "预约年度体检", workspaceId: P, status: "done", crumbs: ["健康"] }),
  ],
  projects: [
    { _id: "season", title: "2026–27 雪季上架", workspaceId: E, done: 7, total: 12, crumbs: ["雪票采购"] },
    { _id: "os", title: "TaskTree · 阶段 1", workspaceId: P, done: 5, total: 9, crumbs: ["工具"] },
  ],
} as unknown as TodayData;

export default function TodayPreview() {
  const [data, setData] = useState(SAMPLE);
  const toggle = (t: TodayTask) => {
    const status = t.status === "done" ? "pending" : "done";
    const patch = (rows: TodayTask[]) => rows.map((r) => (r._id === t._id ? { ...r, status } : r));
    setData((d) => ({ ...d, overdue: patch(d.overdue), today: patch(d.today) }) as TodayData);
  };
  return (
    <TodayView
      data={data}
      workspaces={WORKSPACES}
      people={PEOPLE}
      meId="lyc"
      today={TODAY}
      onToggleDone={toggle}
      nav={
        // 和真首页（Home.tsx）一样的右上角导航；导出用样例数据
        <div className="flex flex-wrap justify-end gap-x-5 gap-y-2 pt-5 sm:pt-0">
          <a href="?preview=tasks" className={NAV_LINK}>
            <Trans context="page">任务</Trans>
          </a>
          <a href="?preview=outline" className={NAV_LINK}>
            <Trans>大纲</Trans>
          </a>
          <a href="?preview=map" className={NAV_LINK}>
            <Trans>思维导图</Trans>
          </a>
          <a href="?preview=tree" className={NAV_LINK}>
            <Trans>树状图</Trans>
          </a>
          <a href="?preview=deps" className={NAV_LINK}>
            <Trans>依赖图</Trans>
          </a>
          <a href="?preview=members" className={NAV_LINK}>
            <Trans>空间与成员</Trans>
          </a>
          <ExportButtonView className={NAV_LINK} load={async () => ({ format: "taskmanagementconsole-export", version: 1, sample: true })} />
          <LocaleSwitch />
        </div>
      }
    />
  );
}
