import { useLingui } from "@lingui/react/macro";
import { useConvex, useMutation, useQuery } from "convex/react";
import { useEffect, useMemo } from "react";
import { errorCode } from "@/lib/errorCode";
import { saveSnapshot } from "@/lib/offlineSnapshot";
import { memberErrorText } from "@/features/members/MembersView";
import { api } from "../../../convex/_generated/api";
import type { Id } from "../../../convex/_generated/dataModel";
import { TaskDetail } from "./TaskDetail";
import { TasksView, type TasksActions } from "./TasksView";
import { normalizeLayouts, type Layouts } from "./layout";
import { AppNav } from "@/features/home/AppNav";
import { normalizeViews } from "./views";

/** 多维表格（真数据），也是首页。路由：#/（旧链接 #/tasks 也到这里） */
export function TasksPage() {
  const { t } = useLingui();
  const tasks = useQuery(api.tasks.list, {});
  const people = useQuery(api.tasks.people, {});
  const me = useQuery(api.viewer.me, {});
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
  const areaOptions = useQuery(api.areas.options, {});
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
  const removeNode = useMutation(api.nodes.remove);
  const restoreNode = useMutation(api.nodes.restore);
  const addServes = useMutation(api.links.addServes);

  // 自定义属性（convex/properties.ts）：填值立刻显示（乐观更新）
  const properties = useQuery(api.properties.list, {});
  const setProp = useMutation(api.properties.setValue).withOptimisticUpdate((store, { nodeId, propertyId, value }) => {
    const cur = store.getQuery(api.tasks.list, {});
    if (!cur) return;
    store.setQuery(
      api.tasks.list,
      {},
      cur.map((r) => {
        if (r._id !== nodeId) return r;
        const props = { ...r.props };
        if (value === null) delete props[propertyId];
        else props[propertyId] = value;
        return { ...r, props };
      }),
    );
  });
  const createProperty = useMutation(api.properties.create);
  const updateProperty = useMutation(api.properties.update).withOptimisticUpdate((store, { propertyId, name, type, options, numberFormat }) => {
    const cur = store.getQuery(api.properties.list, {});
    if (!cur) return;
    store.setQuery(
      api.properties.list,
      {},
      cur.map((p) =>
        p._id === propertyId
          ? {
              ...p,
              ...(name !== undefined ? { name } : {}),
              ...(type ? { type } : {}),
              ...(options ? { options } : {}),
              ...(numberFormat !== undefined ? { numberFormat: numberFormat ?? undefined } : {}),
            }
          : p,
      ),
    );
  });
  const duplicateProperty = useMutation(api.properties.duplicate);
  const removeProperty = useMutation(api.properties.remove);
  const restoreProperty = useMutation(api.properties.restore);
  const columnNames = useQuery(api.savedViews.names, {});
  const levelNames = useQuery(api.savedViews.levelNames, {});
  const createSpace = useMutation(api.workspaces.create);
  const saveLevelNames = useMutation(api.savedViews.saveLevelNames).withOptimisticUpdate((store, { workspaceId, names }) => {
    const cur = store.getQuery(api.savedViews.levelNames, {}) ?? {};
    store.setQuery(api.savedViews.levelNames, {}, { ...cur, [workspaceId]: names });
  });
  const saveNames = useMutation(api.savedViews.saveNames).withOptimisticUpdate((store, { names }) => {
    store.setQuery(api.savedViews.names, {}, names);
  });

  const workspaces = useMemo(() => me?.workspaces ?? [], [me]);

  // 离线快照（PWA）：任务表最近一次的数据存在本机
  useEffect(() => {
    if (me && tasks && people) saveSnapshot(me.userId, { workspaces: me.workspaces, people, tasks });
  }, [me, tasks, people]);
  // 自己存的命名视图：改了立刻生效（乐观更新），再存到服务器
  const rawViews = useQuery(api.savedViews.get, {});
  const savedViews = useMemo(() => (rawViews === undefined ? undefined : normalizeViews(rawViews)), [rawViews]);
  const saveViews = useMutation(api.savedViews.save).withOptimisticUpdate((store, { views }) => {
    store.setQuery(api.savedViews.get, {}, views);
  });

  // 列宽：拖动表头边缘，松手后存到服务器（每人一份，所有表格视图共用）
  const columnWidths = useQuery(api.savedViews.widths, {});
  const rawLayouts = useQuery(api.savedViews.layouts, {});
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
      create: async (workspaceId, title, patch, parentId) => {
        const ws = workspaces.find((w) => w._id === workspaceId);
        if (!ws?.rootNodeId) return null;
        return await create({
          parentId: (parentId as Id<"nodes"> | undefined) ?? ws.rootNodeId,
          title,
          type: "task",
          // 不替 LYC 定状态（LYC 2026-12-03）：只有视图要求时（比如在「Done」视图、按状态分组的某一组里新建）才带上
          ...(patch.status ? { status: patch.status } : {}),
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
      addServes: async (fromId, toId) => {
        await addServes({ fromId: fromId as Id<"nodes">, toId: toId as Id<"nodes"> });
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
      setProp: async (nodeId, propertyId, value) => {
        await setProp({ nodeId: nodeId as Id<"nodes">, propertyId: propertyId as Id<"properties">, value });
      },
      // 状态属性默认三个选项的名字按界面语言（后端不放界面文字）
      createProperty: (workspaceId, name, type) =>
        createProperty({ workspaceId: workspaceId as Id<"workspaces">, name, type, statusNames: [t`未开始`, t`进行中`, t`完成`] }),
      updateProperty: async (id, patch) => {
        await updateProperty({ propertyId: id as Id<"properties">, ...patch, statusNames: [t`未开始`, t`进行中`, t`完成`] });
      },
      duplicateProperty: (id, name) => duplicateProperty({ propertyId: id as Id<"properties">, name }),
      removeProperty: async (id) => {
        await removeProperty({ propertyId: id as Id<"properties"> });
      },
      restoreProperty: async (id) => {
        await restoreProperty({ propertyId: id as Id<"properties"> });
      },
      remove: async (id) => {
        await removeNode({ nodeId: id as Id<"nodes"> });
      },
      restore: async (id) => {
        await restoreNode({ nodeId: id as Id<"nodes"> });
      },
    }),
    [update, create, addDependency, removeDependency, addServes, move, convex, workspaces, setAreas, setProp, createProperty, updateProperty, duplicateProperty, removeProperty, restoreProperty, removeNode, restoreNode, t],
  );

  return (
    <TasksView
      tasks={tasks}
      people={people ?? []}
      workspaces={workspaces}
      actions={actions}
      nav={<AppNav current="tasks" />}
      renderDetail={(task, close, panel) => (
        <TaskDetail
          task={task}
          panel={panel}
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
      properties={properties}
      columnNames={columnNames}
      onSaveColumnNames={(names) => void saveNames({ names })}
      onCreateSpace={async (name) => {
        try {
          const { workspaceId } = await createSpace({ name });
          return { id: workspaceId };
        } catch (e) {
          return { error: memberErrorText(errorCode(e), "space") };
        }
      }}
      levelNames={levelNames}
      onSaveLevelNames={(workspaceId, names) => void saveLevelNames({ workspaceId: workspaceId as Id<"workspaces">, names })}
      undoKey={me ? `tasks:${me.userId}` : undefined}
      // JSON 往返去掉 undefined 字段（Convex 不收 undefined）
      onSaveLayouts={(layouts) => void saveLayouts({ layouts: JSON.parse(JSON.stringify(layouts)) as Layouts })}
    />
  );
}
