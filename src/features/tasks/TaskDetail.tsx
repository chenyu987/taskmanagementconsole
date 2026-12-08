import { useMutation } from "convex/react";
import { useQuery } from "@/lib/useQuery";
import { lazy, Suspense } from "react";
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
  const add = useMutation(api.comments.add);
  const remove = useMutation(api.comments.remove);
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
        addComment: (body) => add({ nodeId, body }),
        removeComment: (id) => remove({ commentId: id as Id<"comments"> }),
      }}
    />
  );
}
