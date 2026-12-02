import { useMemo, useRef, useState } from "react";
import type { GraphLink, LinkKind } from "@/features/graph/deps";
import { DepsView, type DepsActions } from "@/features/graph/DepsView";
import { getElk } from "@/features/graph/elk";
import type { Position2 } from "@/features/graph/MindMapView";
import { usePreviewStyle } from "./MapPreview";
import { seedNodes, withRollups } from "./OutlinePreview";

/**
 * 设计确认 / 截图用：依赖图的样例数据（和大纲示例同一棵树），写操作在内存里完成。
 * 打开方式：本地 /?preview=deps
 */
const WORKSPACES = [
  { _id: "p", name: "私人" },
  { _id: "e", name: "EverHarvest" },
];

const SEED_LINKS: GraphLink[] = [
  // 上架文案要等 Epic 报价、Ikon 价格表；退款政策要等上架文案
  { _id: "l1", fromId: "listing", toId: "epic", kind: "depends_on" },
  { _id: "l2", fromId: "listing", toId: "ikon", kind: "depends_on" },
  { _id: "l3", fromId: "refund", toId: "listing", kind: "depends_on" },
  { _id: "l4", fromId: "cs-1", toId: "refund", kind: "depends_on" },
  // 跑步同时服务于「学习」（举例：边跑边听书）
  { _id: "l5", fromId: "run", toId: "learn", kind: "serves" },
];

let counter = 0;

export default function DepsPreview() {
  const nodes = useMemo(() => withRollups(seedNodes()), []);
  const [style, setStyle] = usePreviewStyle();
  const [links, setLinksState] = useState<GraphLink[]>(SEED_LINKS);
  // 撤销等回调里拿到的是旧的 links，用 ref 读最新的（真实后端查数据库，没有这个问题）
  const linksRef = useRef(links);
  const setLinks = (f: (all: GraphLink[]) => GraphLink[]) => {
    linksRef.current = f(linksRef.current);
    setLinksState(linksRef.current);
  };
  const [layouts, setLayouts] = useState<Position2[]>([]);
  const [extra, setExtra] = useState<string[]>([]);

  const reaches = (from: string, to: string) => {
    const seen = new Set([from]);
    const queue = [from];
    while (queue.length) {
      const id = queue.shift()!;
      for (const l of linksRef.current) {
        if (l.kind !== "depends_on" || l.fromId !== id) continue;
        if (l.toId === to) return true;
        if (!seen.has(l.toId)) {
          seen.add(l.toId);
          queue.push(l.toId);
        }
      }
    }
    return false;
  };

  const actions: DepsActions = {
    async addLink(kind: LinkKind, fromId, toId) {
      if (fromId === toId) throw { code: "INVALID_LINK" };
      if (linksRef.current.some((l) => l.kind === kind && l.fromId === fromId && l.toId === toId)) return;
      if (kind === "depends_on" && reaches(toId, fromId)) throw { code: "CYCLE" };
      setLinks((all) => [...all, { _id: `new-${++counter}`, fromId, toId, kind }]);
    },
    async removeLink(id) {
      setLinks((all) => all.filter((l) => l._id !== id));
    },
    async saveLayouts(positions) {
      setLayouts((all) => [...all.filter((l) => !positions.some((p) => p.nodeId === l.nodeId)), ...positions]);
    },
    async clearLayouts(ids) {
      setLayouts((all) => all.filter((l) => !ids.includes(l.nodeId)));
    },
  };

  return (
    <DepsView
      style={style}
      onStyle={setStyle}
      nodes={nodes}
      links={links}
      layouts={layouts}
      workspaces={WORKSPACES}
      actions={actions}
      onBack={() => window.location.assign("?preview=today")}
      elk={getElk()}
      extra={extra}
      onExtra={setExtra}
    />
  );
}
