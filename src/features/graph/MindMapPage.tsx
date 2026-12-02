import { useMutation, useQuery } from "convex/react";
import { useMemo } from "react";
import { api } from "../../../convex/_generated/api";
import type { Id } from "../../../convex/_generated/dataModel";
import { getElk } from "./elk";
import { MindMapView, type MapActions } from "./MindMapView";

type NodeId = Id<"nodes">;
const VIEW = "mindmap" as const;

/** 思维导图（真数据）。路由：#/map，只看某一枝：#/map/<节点 id> */
export function MindMapPage({ focusId, onFocus, onBack }: { focusId: string | null; onFocus: (id: string | null) => void; onBack: () => void }) {
  const data = useQuery(api.nodes.outline);
  const layouts = useQuery(api.graph.layouts, { view: VIEW });
  const links = useQuery(api.graph.links);
  const create = useMutation(api.nodes.create);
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
  const move = useMutation(api.nodes.move);
  const remove = useMutation(api.nodes.remove);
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
      create: (parentId, afterId, title) => create({ parentId: parentId as NodeId, afterId: afterId as NodeId | null | undefined, title }),
      update: async (id, patch) => {
        await update({ nodeId: id as NodeId, ...patch });
      },
      move: async (id, parentId, afterId) => {
        await move({ nodeId: id as NodeId, parentId: parentId as NodeId, afterId: afterId as NodeId | null | undefined });
      },
      remove: async (id) => {
        await remove({ nodeId: id as NodeId });
      },
      restore: async (id) => {
        await restore({ nodeId: id as NodeId });
      },
      saveLayouts: async (positions) => {
        await saveLayouts({ view: VIEW, positions: positions.map((p) => ({ ...p, nodeId: p.nodeId as NodeId })) });
      },
      clearLayouts: async (nodeIds) => {
        await clearLayouts({ view: VIEW, nodeIds: nodeIds as NodeId[] });
      },
    }),
    [create, update, move, remove, restore, saveLayouts, clearLayouts],
  );

  return (
    <MindMapView
      rootIds={data?.rootIds ?? []}
      links={links}
      nodes={data?.nodes}
      layouts={layouts}
      focusId={focusId}
      onFocus={onFocus}
      actions={actions}
      onBack={onBack}
      elk={getElk()}
    />
  );
}
