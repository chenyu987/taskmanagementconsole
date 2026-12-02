import { Trans } from "@lingui/react/macro";
import { lazy, Suspense } from "react";
import { NoteDrawer } from "@/features/notes/NoteDrawer";
import { TasksView, type TasksActions } from "@/features/tasks/TasksView";
import { TodayView } from "@/features/today/TodayView";
import type { Snapshot } from "@/lib/offlineSnapshot";

const OfflineNote = lazy(() => import("@/features/notes/OfflineNote").then((m) => ({ default: m.OfflineNote })));

/**
 * 离线时的 App（PWA）：显示这台设备上最近一次在线时存下的快照，只读；
 * 只有长笔记可以离线写（存成草稿，联网后合并，见 src/lib/noteCache.ts）。
 * 有网了 App.tsx 会自动切回正常页面。
 */
const offline = async () => {
  throw { code: "OFFLINE" };
};
const READ_ONLY: TasksActions = {
  update: offline,
  create: offline,
  addDependency: offline,
  removeDependency: offline,
  move: offline,
  parentOptions: async () => [],
};

export function OfflineApp({ snapshot, route }: { snapshot: Snapshot | null; route: string }) {
  if (!snapshot) {
    return (
      <main className="grid min-h-dvh place-items-center px-6 text-center">
        <p className="max-w-sm text-sm leading-6 text-ink-3">
          <Trans>现在没有网络，这台设备上还没有存过数据。连上网打开一次以后，离线时就能看到最近的任务。</Trans>
        </p>
      </main>
    );
  }
  const savedAt = new Date(snapshot.savedAt);
  const time = `${savedAt.getMonth() + 1}/${savedAt.getDate()} ${savedAt.toTimeString().slice(0, 5)}`;
  const link = "text-sm text-ink-3 transition-colors duration-150 hover:text-ink";
  return (
    <>
      <div role="status" className="sticky top-0 z-20 bg-fill px-6 py-2 text-center text-xs text-ink-2">
        <Trans>离线中 · 显示的是 {time} 的数据；笔记可以接着写，其他内容联网后才能改</Trans>
      </div>
      {route !== "/today" ? (
        <TasksView
          tasks={snapshot.tasks ?? []}
          people={snapshot.people}
          workspaces={snapshot.workspaces}
          actions={READ_ONLY}
          nav={
            <div className="flex justify-end">
              <a href="#/today" className={link}>
                <Trans>今天</Trans>
              </a>
            </div>
          }
          renderDetail={(task, close) => (
            <NoteDrawer title={task.title} onClose={close}>
              <Suspense fallback={null}>
                <OfflineNote key={task._id} nodeId={task._id} />
              </Suspense>
            </NoteDrawer>
          )}
        />
      ) : (
        <TodayView
          data={snapshot.today?.data ?? { vision: null, overdue: [], today: [], projects: [] }}
          workspaces={snapshot.workspaces}
          people={snapshot.people}
          meId={snapshot.userId}
          today={snapshot.today?.date ?? ""}
          onToggleDone={() => undefined}
          nav={
            <a href="#/" className={link}>
              <Trans context="page">任务</Trans>
            </a>
          }
        />
      )}
    </>
  );
}
