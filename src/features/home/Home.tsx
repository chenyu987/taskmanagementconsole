import { useMutation } from "@/lib/useMutation";
import { useQuery } from "@/lib/useQuery";
import { useEffect, useMemo, useState } from "react";
import { api } from "../../../convex/_generated/api";
import { TodayView } from "@/features/today/TodayView";
import { todayString } from "@/features/tasks/model";
import { saveSnapshot } from "@/lib/offlineSnapshot";
import { AppNav } from "./AppNav";

/** 今日视图（真数据，#/today；首页是任务表）。「今天」按浏览器本地日期，过了零点自动换天。 */
export function Home() {
  const me = useQuery(api.viewer.me, {});
  const people = useQuery(api.tasks.people, {});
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

  // 离线快照（PWA）：今日视图最近一次的数据存在本机，没网时打开也能看
  useEffect(() => {
    if (me && people && data) saveSnapshot(me.userId, { workspaces: me.workspaces, people, today: { date: today, data } });
  }, [me, people, data, today]);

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
      nav={<AppNav current="today" />}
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
