import { Trans } from "@lingui/react/macro";
import { lazy, Suspense, useState } from "react";
import { NoteDrawer } from "@/features/notes/NoteDrawer";
import { TasksView, type TasksActions } from "@/features/tasks/TasksView";
import { TodayView } from "@/features/today/TodayView";
import type { Snapshot } from "@/lib/offlineSnapshot";
import { addEdit, applyEdits, loadEdits, saveEdits } from "@/lib/offlineEdits";

const OfflineNote = lazy(() => import("@/features/notes/OfflineNote").then((m) => ({ default: m.OfflineNote })));

/**
 * 离线时的 App（PWA）：显示这台设备上最近一次在线时存下的快照。
 * 能离线改的：长笔记（存成草稿，联网后合并，见 src/lib/noteCache.ts）和任务的字段（状态、负责人、日期……
 * 存进本机队列，联网后由 OfflineSync 同步，见 src/lib/offlineEdits.ts）。新建、移动、连线要联网。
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
  if (!snapshot) return <NoSnapshot />;
  return <WithSnapshot snapshot={snapshot} route={route} />;
}

function NoSnapshot() {
  return (
    <main className="grid min-h-dvh place-items-center px-6 text-center">
      <p className="max-w-sm text-sm leading-6 text-ink-3">
        <Trans>现在没有网络，这台设备上还没有存过数据。连上网打开一次以后，离线时就能看到最近的任务。</Trans>
      </p>
    </main>
  );
}

function WithSnapshot({ snapshot, route }: { snapshot: Snapshot; route: string }) {
  const [edits, setEdits] = useState(() => loadEdits(snapshot.userId));
  const tasks = applyEdits(snapshot.tasks ?? [], edits.edits);
  const actions: TasksActions = {
    ...READ_ONLY,
    // 字段修改先存进本机队列，联网后同步（src/lib/offlineEdits.ts）
    update: async (id, patch) => {
      const task = (snapshot.tasks ?? []).find((x) => x._id === id);
      if (!task) throw { code: "OFFLINE" };
      setEdits((cur) => {
        // 以快照里的原值为 base；已经改过的字段 base 不变
        const next = addEdit(cur, task, patch);
        saveEdits(next);
        return next;
      });
    },
  };
  const pending = edits.edits.length;
  const savedAt = new Date(snapshot.savedAt);
  const time = `${savedAt.getMonth() + 1}/${savedAt.getDate()} ${savedAt.toTimeString().slice(0, 5)}`;
  const link = "text-sm text-ink-3 transition-colors duration-150 hover:text-ink";
  return (
    <>
      <div role="status" className="sticky top-0 z-20 bg-fill px-6 py-2 text-center text-xs text-ink-2">
        <Trans>离线中 · 显示的是 {time} 的数据；任务的字段和笔记可以改，联网后自动同步；新建、移动、连线要联网</Trans>
        {pending > 0 && (
          <span className="ml-2 text-ink-3">
            <Trans>· {pending} 个任务的修改等联网后同步</Trans>
          </span>
        )}
      </div>
      {route !== "/today" ? (
        <TasksView
          tasks={tasks}
          people={snapshot.people}
          workspaces={snapshot.workspaces}
          actions={actions}
          nav={
            <div className="flex justify-end pt-5 sm:pt-0">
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
            <div className="flex justify-end pt-5 sm:pt-0">
              <a href="#/" className={link}>
                <Trans context="page">任务</Trans>
              </a>
            </div>
          }
        />
      )}
    </>
  );
}
