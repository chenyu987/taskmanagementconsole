import { useMutation } from "@/lib/useMutation";
import { withToday } from "@/lib/statusDates";
import { createNodeOptimistic, moveUpdater, removeNodeOptimistic, removeUpdater, restoreNodeOptimistic } from "@/lib/nodeActions";
import { useQuery } from "@/lib/useQuery";
import { useMemo } from "react";
import { api } from "../../../convex/_generated/api";
import type { Id } from "../../../convex/_generated/dataModel";
import { getElk } from "./elk";
import type { MapMode } from "./mindmap";
import { MindMapView, type MapActions } from "./MindMapView";
import { useGraphStyle } from "./useGraphStyle";
import { SpacePicker } from "@/features/tasks/SpacePicker";
import { spaceRoots, useCurrentSpaces } from "@/lib/currentSpace";

type NodeId = Id<"nodes">;

/** 思维导图 / 树状图（真数据）。路由：#/map、#/tree，只看某一枝：#/map/<节点 id>、#/tree/<节点 id>。两张图的手动坐标各存一份 */
export function MindMapPage({
  mode,
  focusId,
  onFocus,
  onBack,
}: {
  mode: MapMode;
  focusId: string | null;
  onFocus: (id: string | null) => void;
  onBack: () => void;
}) {
  const VIEW = mode;
  const me = useQuery(api.viewer.me, {});
  const [spaces, setSpaces] = useCurrentSpaces(me?.workspaces);
  const [style, setStyle] = useGraphStyle();
  const data = useQuery(api.nodes.outline, {});
  // 勾选的空间（和今日、任务表、大纲共用）：只勾一个就从这个空间的根开始画；勾了几个就把这几棵并排画
  const roots = useMemo(() => spaceRoots(spaces, me?.workspaces, data?.nodes), [spaces, me, data]);
  const spaceRoot = roots?.length === 1 ? roots[0] : null;
  const allRoots = data?.rootIds;
  const rootIds = useMemo(() => (roots && roots.length > 1 ? roots : (allRoots ?? [])), [roots, allRoots]);
  const layouts = useQuery(api.graph.layouts, { view: VIEW });
  const links = useQuery(api.graph.links, {});
  // 层级的名字（和任务表「层级」列同一份，每人一份）：树状图在每一层左边标出来
  const levelNames = useQuery(api.savedViews.levelNames, mode === "tree" ? {} : "skip");
  const create = useMutation(api.nodes.create);
  const createNode = useMemo(() => createNodeOptimistic(create), [create]);
  const update = useMutation(api.nodes.update).withOptimisticUpdate((store, args) => {
    const cur = store.getQuery(api.nodes.outline, {});
    if (!cur) return;
    const { nodeId, title, collapsed } = args;
    store.setQuery(api.nodes.outline, {}, {
      ...cur,
      nodes: cur.nodes.map((n) =>
        n._id === nodeId ? { ...n, ...(title !== undefined && { title }), ...(collapsed !== undefined && { collapsed }) } : n,
      ),
    });
  });
  // 像 Apple Notes：新建、移动、删除、撤销都先在图上生效，服务器在后台确认（src/lib/pending.ts）
  const move = useMutation(api.nodes.move).withOptimisticUpdate(moveUpdater);
  const remove = useMutation(api.nodes.remove).withOptimisticUpdate(removeUpdater);
  const restore = useMutation(api.nodes.restore);
  // 拖完立刻停在放下的位置，不等服务器（否则会先弹回去再过去）
  const saveLayouts = useMutation(api.graph.saveLayouts).withOptimisticUpdate((store, { view, positions }) => {
    const cur = store.getQuery(api.graph.layouts, { view });
    if (!cur) return;
    const next = new Map(cur.map((l) => [l.nodeId, l]));
    for (const p of positions) next.set(p.nodeId, p);
    store.setQuery(api.graph.layouts, { view }, [...next.values()]);
  });
  const clearLayouts = useMutation(api.graph.clearLayouts).withOptimisticUpdate((store, { view, nodeIds }) => {
    const cur = store.getQuery(api.graph.layouts, { view });
    if (!cur) return;
    const drop = new Set<string>(nodeIds);
    store.setQuery(api.graph.layouts, { view }, cur.filter((l) => !drop.has(l.nodeId)));
  });

  const actions: MapActions = useMemo(
    () => ({
      create: async (parentId, afterId, title) =>
        createNode({ parentId: parentId as NodeId, afterId: afterId as NodeId | null | undefined, title }),
      update: async (id, patch) => {
        update.fire(withToday({ nodeId: id as NodeId, ...patch }));
      },
      move: async (id, parentId, afterId) => {
        await move({ nodeId: id as NodeId, parentId: parentId as NodeId, afterId: afterId as NodeId | null | undefined });
      },
      remove: async (id) => {
        removeNodeOptimistic(remove, restore, id);
      },
      restore: async (id) => {
        restoreNodeOptimistic(restore, id);
      },
      saveLayouts: async (positions) => {
        await saveLayouts({ view: VIEW, positions: positions.map((p) => ({ ...p, nodeId: p.nodeId as NodeId })) });
      },
      clearLayouts: async (nodeIds) => {
        await clearLayouts({ view: VIEW, nodeIds: nodeIds as NodeId[] });
      },
    }),
    [createNode, update, move, remove, restore, saveLayouts, clearLayouts, VIEW],
  );

  return (
    <MindMapView
      mode={mode}
      style={style}
      onStyle={setStyle}
      rootIds={rootIds}
      links={links}
      levelNames={levelNames}
      nodes={data?.nodes}
      layouts={layouts}
      focusId={focusId ?? spaceRoot}
      homeId={spaceRoot}
      onFocus={onFocus}
      toolbar={
        me && me.workspaces.length > 1 ? (
          <SpacePicker
            workspaces={me.workspaces}
            value={spaces}
            onChange={(ids) => {
              setSpaces(ids);
              onFocus(null);
            }}
          />
        ) : null
      }
      actions={actions}
      onBack={onBack}
      elk={getElk()}
    />
  );
}
