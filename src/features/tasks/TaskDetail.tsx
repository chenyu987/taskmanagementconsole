import { useMutation } from "@/lib/useMutation";
import { useQuery } from "@/lib/useQuery";
import { lazy, Suspense, useMemo } from "react";
import { api } from "../../../convex/_generated/api";
import type { Id } from "../../../convex/_generated/dataModel";
import type { ActivityItem } from "@/features/activity/ActivityView";
import type { Person, Task } from "./model";
import type { DetailPanel } from "./TasksView";
import { TaskDetailView } from "./TaskDetailView";

// 编辑器（BlockNote，约 370KB gzip）打开详情时才加载，不拖慢首页
const NoteEditor = lazy(() => import("@/features/notes/NoteEditor").then((m) => ({ default: m.NoteEditor })));

/** 任务详情（真数据）：笔记用 notes.*（协同编辑），评论用 comments.list，历史用 activity.forNode，都按节点权限检查 */
export function TaskDetail({
  task,
  people,
  wsName,
  panel,
  onClose,
}: {
  task: Task;
  panel?: DetailPanel;
  people: Person[];
  wsName: Record<string, string>;
  onClose: () => void;
}) {
  const nodeId = task._id as Id<"nodes">;
  const comments = useQuery(api.comments.list, { nodeId });
  const history = useQuery(api.activity.forNode, { nodeId }) as ActivityItem[] | undefined;
  const me = useQuery(api.viewer.me, {});
  // 评论发出去立刻出现、删了立刻消失，服务器在后台确认（src/lib/pending.ts）
  const add = useMutation(api.comments.add);
  const addNow = useMemo(
    () =>
      add.withTempId((tempId) => (store, a) => {
        const cur = store.getQuery(api.comments.list, { nodeId: a.nodeId });
        if (!cur || cur.some((c) => c._id === tempId)) return;
        const createdAt = sentAt(tempId);
        store.setQuery(api.comments.list, { nodeId: a.nodeId }, [
          ...cur,
          { _id: tempId as Id<"comments">, authorId: me?.userId ?? "", body: a.body, createdAt, mine: true },
        ]);
      }),
    [add, me?.userId],
  );
  const remove = useMutation(api.comments.remove).withOptimisticUpdate((store, { commentId }) => {
    const cur = store.getQuery(api.comments.list, { nodeId });
    if (cur) store.setQuery(api.comments.list, { nodeId }, cur.filter((c) => c._id !== commentId));
  });
  return (
    <TaskDetailView
      task={task}
      comments={comments}
      history={history}
      people={people}
      wsName={wsName}
      panel={panel}
      onClose={onClose}
      // key：换任务时重建编辑器，不把上一篇笔记的同步状态带过去
      note={
        <Suspense fallback={null}>
          <NoteEditor key={nodeId} nodeId={nodeId} />
        </Suspense>
      }
      actions={{
        addComment: async (body) => addNow({ nodeId, body }),
        removeComment: async (id) => remove.fire({ commentId: id as Id<"comments"> }),
      }}
    />
  );
}

/** 临时评论的时间：每次重新套乐观更新都用同一个 */
const sentTimes = new Map<string, number>();
function sentAt(tempId: string) {
  if (!sentTimes.has(tempId)) sentTimes.set(tempId, Date.now());
  return sentTimes.get(tempId)!;
}
