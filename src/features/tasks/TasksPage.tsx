import { useConvex, useMutation, useQuery } from "convex/react";
import { useEffect, useMemo } from "react";
import { saveSnapshot } from "@/lib/offlineSnapshot";
import { api } from "../../../convex/_generated/api";
import type { Id } from "../../../convex/_generated/dataModel";
import { TaskDetail } from "./TaskDetail";
import { TasksView, type TasksActions } from "./TasksView";
import { normalizeLayouts, type Layouts } from "./layout";
import { normalizeViews } from "./views";

/** 多维表格（真数据）。路由：#/tasks */
export function TasksPage({ onBack }: { onBack: () => void }) {
  const tasks = useQuery(api.tasks.list);
  const people = useQuery(api.tasks.people);
  const me = useQuery(api.viewer.me);
  const update = useMutation(api.nodes.update).withOptimisticUpdate((store, args) => {
    // 改状态、负责人、优先级等立刻生效，不等服务器
    const cur = store.getQuery(api.tasks.list, {});
    if (!cur) return;
    const { nodeId, ...patch } = args;
    const fields = Object.fromEntries(Object.entries(patch).map(([k, v]) => [k, v ?? undefined]));
    store.setQuery(api.tasks.list, {}, cur.map((r) => (r._id === nodeId ? { ...r, ...fields } : r)));
  });
  const create = useMutation(api.nodes.create);
  const move = useMutation(api.nodes.move);
  const convex = useConvex();
  const addDependency = useMutation(api.links.addDependency);
  const areaOptions = useQuery(api.areas.options);
  // 改领域立刻显示（乐观更新）：按候选里的标题换掉这一行的 areas
  const setAreas = useMutation(api.areas.set).withOptimisticUpdate((store, { nodeId, areaIds }) => {
    const cur = store.getQuery(api.tasks.list, {});
    const opts = store.getQuery(api.areas.options, {});
    if (!cur || !opts) return;
    const areas = areaIds.flatMap((id) => {
      const o = opts.find((x) => x._id === id);
      return o ? [{ _id: o._id, title: o.title }] : [];
    });
    store.setQuery(api.tasks.list, {}, cur.map((r) => (r._id === nodeId ? { ...r, areas, area: areas[0] ?? null } : r)));
  });
  const removeDependency = useMutation(api.links.remove);

  const workspaces = useMemo(() => me?.workspaces ?? [], [me]);

  // 离线快照（PWA）：任务表最近一次的数据存在本机
  useEffect(() => {
    if (me && tasks && people) saveSnapshot(me.userId, { workspaces: me.workspaces, people, tasks });
  }, [me, tasks, people]);
  // 自己存的命名视图：改了立刻生效（乐观更新），再存到服务器
  const rawViews = useQuery(api.savedViews.get);
  const savedViews = useMemo(() => (rawViews === undefined ? undefined : normalizeViews(rawViews)), [rawViews]);
  const saveViews = useMutation(api.savedViews.save).withOptimisticUpdate((store, { views }) => {
    store.setQuery(api.savedViews.get, {}, views);
  });

  // 列宽：拖动表头边缘，松手后存到服务器（每人一份，所有表格视图共用）
  const columnWidths = useQuery(api.savedViews.widths);
  const rawLayouts = useQuery(api.savedViews.layouts);
  const layouts = useMemo(() => normalizeLayouts(rawLayouts), [rawLayouts]);
  const saveLayouts = useMutation(api.savedViews.saveLayouts).withOptimisticUpdate((store, args) => {
    store.setQuery(api.savedViews.layouts, {}, args.layouts);
  });
  const saveWidths = useMutation(api.savedViews.saveWidths).withOptimisticUpdate((store, { widths }) => {
    store.setQuery(api.savedViews.widths, {}, widths);
  });

  const actions: TasksActions = useMemo(
    () => ({
      update: async (id, patch) => {
        await update({ nodeId: id as Id<"nodes">, ...patch });
      },
      create: async (workspaceId, title, patch) => {
        const ws = workspaces.find((w) => w._id === workspaceId);
        if (!ws?.rootNodeId) return;
        await create({
          parentId: ws.rootNodeId,
          title,
          type: "task",
          status: patch.status ?? "pending",
          ...(patch.assigneeId ? { assigneeId: patch.assigneeId } : {}),
          ...(patch.priority ? { priority: patch.priority } : {}),
        });
      },
      addDependency: async (fromId, toId) => {
        await addDependency({ fromId: fromId as Id<"nodes">, toId: toId as Id<"nodes"> });
      },
      removeDependency: async (linkId) => {
        await removeDependency({ linkId: linkId as Id<"nodeLinks"> });
      },
      move: async (id, parentId) => {
        await move({ nodeId: id as Id<"nodes">, parentId: parentId as Id<"nodes"> });
      },
      parentOptions: (workspaceId) =>
        convex.query(api.tasks.parentOptions, { workspaceId: workspaceId as Id<"workspaces"> }),
      setAreas: async (id, areaIds) => {
        await setAreas({ nodeId: id as Id<"nodes">, areaIds: areaIds as Id<"nodes">[] });
      },
      createArea: async (workspaceId, title) => {
        const ws = workspaces.find((w) => w._id === workspaceId);
        if (!ws?.rootNodeId) return null;
        return await create({ parentId: ws.rootNodeId, title, type: "area" });
      },
    }),
    [update, create, addDependency, removeDependency, move, convex, workspaces, setAreas],
  );

  return (
    <TasksView
      tasks={tasks}
      people={people ?? []}
      workspaces={workspaces}
      actions={actions}
      onBack={onBack}
      renderDetail={(task, close) => (
        <TaskDetail
          task={task}
          people={people ?? []}
          wsName={Object.fromEntries(workspaces.map((w) => [w._id, w.name]))}
          onClose={close}
        />
      )}
      savedViews={savedViews}
      onSaveViews={(views) => void saveViews({ views })}
      columnWidths={columnWidths}
      onSaveColumnWidths={(widths) => void saveWidths({ widths })}
      layouts={layouts}
      areaOptions={areaOptions}
      // JSON 往返去掉 undefined 字段（Convex 不收 undefined）
      onSaveLayouts={(layouts) => void saveLayouts({ layouts: JSON.parse(JSON.stringify(layouts)) as Layouts })}
    />
  );
}
