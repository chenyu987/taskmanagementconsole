import { useMutation } from "@/lib/useMutation";
import { withToday } from "@/lib/statusDates";
import { useQuery } from "@/lib/useQuery";
import { lazy, Suspense, useMemo } from "react";
import { api } from "../../../convex/_generated/api";
import type { Id } from "../../../convex/_generated/dataModel";
import { NoteDrawer } from "@/features/notes/NoteDrawer";
import { SpacePicker } from "@/features/tasks/SpacePicker";
import { spaceRoots, useCurrentSpaces } from "@/lib/currentSpace";
import { OutlineView, type OutlineActions } from "./OutlineView";
import { createNodeOptimistic, moveUpdater, removeNodeOptimistic, removeUpdater, restoreNodeOptimistic } from "@/lib/nodeActions";

// 编辑器打开笔记时才加载（和任务详情一样）
const NoteEditor = lazy(() => import("@/features/notes/NoteEditor").then((m) => ({ default: m.NoteEditor })));

type NodeId = Id<"nodes">;

/** 大纲（真数据）。路由：#/outline，放大到某一项：#/outline/<节点 id> */
export function OutlinePage({
  zoomId,
  onZoom,
  onBack,
}: {
  zoomId: string | null;
  onZoom: (id: string | null) => void;
  onBack: () => void;
}) {
  const data = useQuery(api.nodes.outline, {});
  const me = useQuery(api.viewer.me, {});
  const create = useMutation(api.nodes.create);
  const createNode = useMemo(() => createNodeOptimistic(create), [create]);
  const update = useMutation(api.nodes.update).withOptimisticUpdate((store, args) => {
    // 折叠、改状态、改类型立刻生效，不等服务器
    const cur = store.getQuery(api.nodes.outline, {});
    if (!cur) return;
    const { nodeId, ...patch } = args;
    store.setQuery(api.nodes.outline, {}, {
      ...cur,
      nodes: cur.nodes.map((n) =>
        n._id === nodeId
          ? {
              ...n,
              ...(patch.title !== undefined && { title: patch.title }),
              ...(patch.type !== undefined && { type: patch.type }),
              ...(patch.collapsed !== undefined && { collapsed: patch.collapsed }),
              ...(patch.status !== undefined && { status: patch.status ?? undefined }),
            }
          : n,
      ),
    });
  });
  const move = useMutation(api.nodes.move).withOptimisticUpdate(moveUpdater);
  const remove = useMutation(api.nodes.remove).withOptimisticUpdate(removeUpdater);
  const restore = useMutation(api.nodes.restore);

  // 勾选了空间（和今日、任务表、图共用）就只看这几个空间的树
  const [spaces, setSpaces] = useCurrentSpaces(me?.workspaces);
  const roots = useMemo(() => spaceRoots(spaces, me?.workspaces, data?.nodes), [spaces, me, data]);
  const allRoots = data?.rootIds;
  const rootIds = useMemo(() => roots ?? allRoots ?? [], [roots, allRoots]);

  const workspaces = useMemo(
    () => Object.fromEntries((me?.workspaces ?? []).map((w) => [w._id, w.name])),
    [me],
  );

  const actions: OutlineActions = useMemo(
    () => ({
      // 像 Apple Notes：新建、改字、缩进、移动、删除、撤销都先在界面上生效，服务器在后台确认（src/lib/pending.ts）
      create: async (parentId, afterId, title) =>
        createNode({ parentId: parentId as NodeId, afterId: afterId as NodeId | null | undefined, title }),
      update: async (id, patch) => {
        update.fire(withToday({ nodeId: id as NodeId, ...patch }));
      },
      move: async (id, parentId, afterId) => {
        move.fire({ nodeId: id as NodeId, parentId: parentId as NodeId, afterId: afterId as NodeId | null | undefined });
      },
      remove: async (id, children) => removeNodeOptimistic(remove, restore, id, children),
      restore: async (id) => {
        restoreNodeOptimistic(restore, id);
      },
    }),
    [createNode, update, move, remove, restore],
  );

  return (
    <OutlineView
      rootIds={rootIds}
      nodes={data?.nodes}
      workspaces={workspaces}
      zoomId={zoomId}
      onZoom={onZoom}
      actions={actions}
      onBack={onBack}
      toolbar={
        me && me.workspaces.length > 1 ? (
          <SpacePicker
            workspaces={me.workspaces}
            value={spaces}
            onChange={(ids) => {
              setSpaces(ids);
              onZoom(null);
            }}
          />
        ) : null
      }
      renderNote={(node, close) => (
        <NoteDrawer title={node.title} onClose={close}>
          <Suspense fallback={null}>
            <NoteEditor key={node._id} nodeId={node._id} />
          </Suspense>
        </NoteDrawer>
      )}
    />
  );
}
