import { useMutation, useQuery } from "convex/react";
import { api } from "../../../convex/_generated/api";
import type { Id } from "../../../convex/_generated/dataModel";
import type { ActivityItem } from "@/features/activity/ActivityView";
import type { Person, Task } from "./model";
import { TaskDetailView } from "./TaskDetailView";

/** 任务详情（真数据）：评论用 comments.list，历史用 activity.forNode，都按节点权限检查 */
export function TaskDetail({
  task,
  people,
  wsName,
  onClose,
}: {
  task: Task;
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
      onClose={onClose}
      actions={{
        addComment: (body) => add({ nodeId, body }),
        removeComment: (id) => remove({ commentId: id as Id<"comments"> }),
      }}
    />
  );
}
