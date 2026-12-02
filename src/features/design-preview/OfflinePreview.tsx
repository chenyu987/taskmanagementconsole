import { OfflineApp } from "@/features/offline/OfflineApp";
import type { Task } from "@/features/tasks/model";
import { cacheNote, loadNote } from "@/lib/noteCache";
import { useHashRoute } from "@/lib/useHashRoute";
import { PEOPLE, SAMPLE, TODAY, WORKSPACES } from "./TodayPreview";

const OFFLINE_TASKS: Task[] = [
  { _id: "epic", title: "确认 Epic Pass 团购报价", workspaceId: "e", status: "blocked", assigneeId: "lyc", priority: "p0", hasNote: true, createdAt: 1, project: null, area: null, areas: [], sortKey: "a0", parent: null, children: [], depth: 2, dependsOn: [], dependents: [], openDeps: 0 } as unknown as Task,
  { _id: "run", title: "每周跑步 3 次", workspaceId: "p", status: "in_progress", assigneeId: "lyc", createdAt: 2, project: null, area: null, areas: [], sortKey: "a1", parent: null, children: [], depth: 2, dependsOn: [], dependents: [], openDeps: 0 } as unknown as Task,
];
const OFFLINE_NOTE = [
  { id: "h", type: "heading", props: { level: 2, textColor: "default", backgroundColor: "default", textAlignment: "left", isToggleable: false }, content: [{ type: "text", text: "团购报价", styles: {} }], children: [] },
  { id: "p1", type: "paragraph", props: { textColor: "default", backgroundColor: "default", textAlignment: "left" }, content: [{ type: "text", text: "Vail 那边周三前回复。", styles: {} }], children: [] },
];

/**
 * 设计确认 / 截图用：离线时的样子（PWA 离线快照）。打开方式：本地 /?preview=offline，
 * 默认是离线的任务表（快照里没有任务时是空表），加 #/today 看今日视图；/?preview=offline&empty 看这台设备还没存过数据时的提示。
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
    tasks: OFFLINE_TASKS,
  };
  // 示例：「确认 Epic Pass 团购报价」在线时打开过笔记，这台设备上有副本
  if (!loadNote("epic")) cacheNote("epic", OFFLINE_NOTE);
  return <OfflineApp snapshot={empty ? null : snapshot} route={route} />;
}
