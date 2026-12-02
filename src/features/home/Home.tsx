import { Trans } from "@lingui/react/macro";
import { useMutation, useQuery } from "convex/react";
import { useEffect, useMemo, useState } from "react";
import { api } from "../../../convex/_generated/api";
import { ExportButton } from "@/features/export/ExportButton";
import { TodayView } from "@/features/today/TodayView";
import { cn } from "@/lib/utils";
import { todayString } from "@/features/tasks/model";
import { authClient } from "@/lib/auth-client";
import { LocaleSwitch } from "@/lib/LocaleSwitch";
import { clearSnapshot, saveSnapshot } from "@/lib/offlineSnapshot";

/** 首页 = 今日视图（真数据）。「今天」按浏览器本地日期，过了零点自动换天。 */
export function Home() {
  const claimInvites = useMutation(api.memberships.claimInvites);
  const saveLocale = useMutation(api.prefs.setLocale);
  const me = useQuery(api.viewer.me);
  const people = useQuery(api.tasks.people);
  const today = useToday();
  const args = useMemo(() => {
    const [y, m, d] = today.split("-").map(Number);
    return { today, dayStart: new Date(y, m - 1, d).getTime() };
  }, [today]);
  const data = useQuery(api.today.get, args);

  const update = useMutation(api.nodes.update).withOptimisticUpdate((store, { nodeId, status }) => {
    // 勾选立刻生效，不等服务器；完成的行留在列表里（打勾），撤销也不跳走
    const cur = store.getQuery(api.today.get, args);
    if (!cur || status === undefined || status === null) return;
    const patch = <T extends { _id: string; status: string }>(rows: T[]) =>
      rows.map((r) => (r._id === nodeId ? { ...r, status } : r));
    store.setQuery(api.today.get, args, { ...cur, overdue: patch(cur.overdue), today: patch(cur.today) });
  });

  useEffect(() => {
    void claimInvites();
  }, [claimInvites]);

  // 离线快照（PWA）：今日视图最近一次的数据存在本机，没网时打开也能看
  useEffect(() => {
    if (me && people && data) saveSnapshot(me.userId, { workspaces: me.workspaces, people, today: { date: today, data } });
  }, [me, people, data, today]);

  const link = "text-sm text-ink-3 transition-colors duration-150 hover:text-ink";
  return (
    <TodayView
      data={me && me.workspaces.length === 0 ? { vision: null, overdue: [], today: [], projects: [] } : data}
      workspaces={me?.workspaces ?? []}
      people={people ?? []}
      meId={me?.userId}
      today={today}
      onToggleDone={(task) =>
        void update({ nodeId: task._id, status: task.status === "done" ? "pending" : "done" })
      }
      nav={
        <>
          <a href="#/tasks" className={link}>
            <Trans context="page">任务</Trans>
          </a>
          <a href="#/outline" className={link}>
            <Trans>大纲</Trans>
          </a>
          <a href="#/map" className={link}>
            <Trans>思维导图</Trans>
          </a>
          <a href="#/tree" className={link}>
            <Trans>树状图</Trans>
          </a>
          <a href="#/deps" className={link}>
            <Trans>依赖图</Trans>
          </a>
          <a href="#/activity" className={link}>
            <Trans>变更记录</Trans>
          </a>
          <a href="#/members" className={link}>
            <Trans>空间与成员</Trans>
          </a>
          <ExportButton className={cn(link, "disabled:text-ink-3")} />
          <LocaleSwitch onSwitch={(locale) => void saveLocale({ locale })} />
          <button
            type="button"
            onClick={() => {
              clearSnapshot();
              void authClient.signOut();
            }}
            className={link}
          >
            <Trans>退出</Trans>
          </button>
        </>
      }
    />
  );
}

/** 本地日期；每分钟和切回页面时检查一次，跨过零点就换天 */
function useToday() {
  const [today, setToday] = useState(() => todayString());
  useEffect(() => {
    const tick = () => setToday(todayString());
    const timer = setInterval(tick, 60_000);
    document.addEventListener("visibilitychange", tick);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", tick);
    };
  }, []);
  return today;
}
