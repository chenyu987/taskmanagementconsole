import { useMutation } from "@/lib/useMutation";
import { useQuery } from "@/lib/useQuery";
import { useMemo, useState } from "react";
import { api } from "../../../convex/_generated/api";
import type { Id } from "../../../convex/_generated/dataModel";
import { DepsView, type DepsActions } from "./DepsView";
import { getElk } from "./elk";
import { useGraphStyle } from "./useGraphStyle";

type NodeId = Id<"nodes">;
const VIEW = "deps" as const;
const EXTRA_KEY = "tasktree.deps.extra:";

function loadExtra(key: string): string[] {
  try {
    const v = JSON.parse(localStorage.getItem(key) ?? "[]");
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string").slice(0, 200) : [];
  } catch {
    return [];
  }
}

/** 依赖图（真数据）。路由：#/deps */
export function DepsPage({ onBack }: { onBack: () => void }) {
  const data = useQuery(api.nodes.outline, {});
  const links = useQuery(api.graph.links, {});
  const [style, setStyle] = useGraphStyle();
  const layouts = useQuery(api.graph.layouts, { view: VIEW });
  const me = useQuery(api.viewer.me, {});
  const addDependency = useMutation(api.links.addDependency);
  const addServes = useMutation(api.links.addServes);
  const removeLink = useMutation(api.links.remove).withOptimisticUpdate((store, { linkId }) => {
    const cur = store.getQuery(api.graph.links, {});
    if (cur) store.setQuery(api.graph.links, {}, cur.filter((l) => l._id !== linkId));
  });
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

  // 手动加到图上、还没连线的节点：按人存在这台设备上
  const key = me ? EXTRA_KEY + me.userId : null;
  const [extraState, setExtraState] = useState<{ key: string | null; ids: string[] }>({ key: null, ids: [] });
  const extra = extraState.key === key ? extraState.ids : key ? loadExtra(key) : [];
  const onExtra = (ids: string[]) => {
    setExtraState({ key, ids });
    if (key) localStorage.setItem(key, JSON.stringify(ids.slice(-200)));
  };

  const actions: DepsActions = useMemo(
    () => ({
      addLink: async (kind, fromId, toId) => {
        const args = { fromId: fromId as NodeId, toId: toId as NodeId };
        await (kind === "depends_on" ? addDependency(args) : addServes(args));
      },
      removeLink: async (linkId) => {
        await removeLink({ linkId: linkId as Id<"nodeLinks"> });
      },
      saveLayouts: async (positions) => {
        await saveLayouts({ view: VIEW, positions: positions.map((p) => ({ ...p, nodeId: p.nodeId as NodeId })) });
      },
      clearLayouts: async (nodeIds) => {
        await clearLayouts({ view: VIEW, nodeIds: nodeIds as NodeId[] });
      },
    }),
    [addDependency, addServes, removeLink, saveLayouts, clearLayouts],
  );

  return (
    <DepsView
      style={style}
      onStyle={setStyle}
      nodes={data?.nodes}
      links={links}
      layouts={layouts}
      workspaces={me?.workspaces ?? []}
      actions={actions}
      onBack={onBack}
      elk={getElk()}
      extra={extra}
      onExtra={onExtra}
    />
  );
}
