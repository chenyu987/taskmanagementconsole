import { generateKeyBetween } from "fractional-indexing";
import { useMemo, useState } from "react";
import { getElk } from "@/features/graph/elk";
import type { MapMode } from "@/features/graph/mindmap";
import { MindMapView, type MapActions, type Position2 } from "@/features/graph/MindMapView";
import { normalizeStyle, type GraphStyle } from "@/features/graph/style";
import type { OutlineNode } from "@/features/outline/tree";
import { seedNodes, withRollups } from "./OutlinePreview";

/**
 * 设计确认 / 截图用：思维导图的样例数据（和大纲示例同一棵树），写操作在内存里完成。
 * 打开方式：本地 /?preview=map（思维导图）、/?preview=tree（树状图）
 */
let counter = 0;

/** 示例页的样式设置存在 localStorage（真页面存在 graph.style） */
export function usePreviewStyle(): [GraphStyle, (s: GraphStyle) => void] {
  const [style, setStyle] = useState(() => normalizeStyle(JSON.parse(localStorage.getItem("lifeos.preview.graphStyle") ?? "null")));
  return [
    style,
    (s) => {
      localStorage.setItem("lifeos.preview.graphStyle", JSON.stringify(s));
      setStyle(s);
    },
  ];
}

export function TreePreview() {
  return <MapPreview mode="tree" />;
}

export default function MapPreview({ mode = "mindmap" }: { mode?: MapMode }) {
  const [style, setStyle] = usePreviewStyle();
  const [nodes, setNodes] = useState<(OutlineNode & { deleted?: boolean })[]>(seedNodes);
  const [layouts, setLayouts] = useState<Position2[]>([]);
  const [focusId, setFocusId] = useState<string | null>(null);
  const live = useMemo(() => withRollups(nodes.filter((n) => !n.deleted)), [nodes]);

  const below = (all: OutlineNode[], id: string) => {
    const out = new Set([id]);
    for (let grew = true; grew; ) {
      grew = false;
      for (const n of all) {
        if (n.parentId && out.has(n.parentId) && !out.has(n._id)) {
          out.add(n._id);
          grew = true;
        }
      }
    }
    return out;
  };

  const actions: MapActions = {
    async create(parentId, afterId, title) {
      const id = `new-${++counter}`;
      setNodes((all) => {
        const parent = all.find((n) => n._id === parentId)!;
        const sibs = all.filter((n) => n.parentId === parentId && !n.deleted).sort((a, b) => (a.sortKey < b.sortKey ? -1 : 1));
        const i = afterId ? sibs.findIndex((n) => n._id === afterId) : sibs.length - 1;
        const key = generateKeyBetween(sibs[i]?.sortKey ?? null, sibs[i + 1]?.sortKey ?? null);
        return [...all, { _id: id, parentId, title, type: "bullet", workspaceId: parent.workspaceId, sortKey: key }];
      });
      return id;
    },
    async update(id, patch) {
      setNodes((all) => all.map((n) => (n._id === id ? { ...n, ...patch } : n)));
    },
    async move(id, parentId, afterId) {
      const node = nodes.find((n) => n._id === id)!;
      const parent = nodes.find((n) => n._id === parentId)!;
      if (parent.workspaceId !== node.workspaceId) throw { code: "CROSS_WORKSPACE" };
      setNodes((all) => {
        const sibs = all.filter((n) => n.parentId === parentId && n._id !== id && !n.deleted).sort((a, b) => (a.sortKey < b.sortKey ? -1 : 1));
        const i = afterId === undefined ? sibs.length - 1 : afterId === null ? -1 : sibs.findIndex((n) => n._id === afterId);
        const key = generateKeyBetween(sibs[i]?.sortKey ?? null, sibs[i + 1]?.sortKey ?? null);
        return all.map((n) => (n._id === id ? { ...n, parentId, sortKey: key } : n));
      });
    },
    async remove(id) {
      if (id === "life") throw { code: "ROOT_LOCKED" };
      const ids = below(nodes, id);
      setNodes((all) => all.map((n) => (ids.has(n._id) ? { ...n, deleted: true } : n)));
    },
    async restore(id) {
      const ids = below(nodes, id);
      setNodes((all) => all.map((n) => (ids.has(n._id) ? { ...n, deleted: false } : n)));
    },
    async saveLayouts(positions) {
      setLayouts((all) => [...all.filter((l) => !positions.some((p) => p.nodeId === l.nodeId)), ...positions]);
    },
    async clearLayouts(ids) {
      setLayouts((all) => all.filter((l) => !ids.includes(l.nodeId)));
    },
  };

  return (
    <MindMapView
      mode={mode}
      style={style}
      onStyle={setStyle}
      rootIds={["life"]}
      nodes={live}
      layouts={layouts}
      links={[{ _id: "s1", fromId: "run", toId: "learn", kind: "serves" }]}
      focusId={focusId}
      onFocus={setFocusId}
      actions={actions}
      onBack={() => window.location.assign("?preview=today")}
      elk={getElk()}
    />
  );
}
