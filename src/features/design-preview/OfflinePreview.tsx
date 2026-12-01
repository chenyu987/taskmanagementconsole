import { OfflineApp } from "@/features/offline/OfflineApp";
import { useHashRoute } from "@/lib/useHashRoute";
import { PEOPLE, SAMPLE, TODAY, WORKSPACES } from "./TodayPreview";

/**
 * 设计确认 / 截图用：离线时的样子（PWA 离线快照）。打开方式：本地 /?preview=offline，
 * 加 #/tasks 看离线的任务表（快照里没有任务时是空表）；/?preview=offline&empty 看这台设备还没存过数据时的提示。
 */
export default function OfflinePreview() {
  const route = useHashRoute();
  const empty = new URLSearchParams(window.location.search).has("empty");
  const snapshot = {
    userId: "lyc",
    savedAt: new Date(2026, 11, 1, 8, 30).getTime(),
    workspaces: WORKSPACES,
    people: PEOPLE,
    today: { date: TODAY, data: SAMPLE },
  };
  return <OfflineApp snapshot={empty ? null : snapshot} route={route} />;
}
