import { useLingui } from "@lingui/react/macro";
import { useConvex } from "convex/react";
import { useMutation } from "@/lib/useMutation";
import { moveUpdater, removeNodeOptimistic, removeUpdater, restoreNodeOptimistic } from "@/lib/nodeActions";
import { tasksAddDependency, tasksAddServes, tasksRemoveLink, type TRow } from "@/lib/nodeOps";
import { isTemp } from "@/lib/tempIds";
import { useQuery } from "@/lib/useQuery";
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
import { statusDateEffects, withToday } from "@/lib/statusDates";
import { todayString } from "./model";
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
    const fields = Object.fromEntries(Object.entries(patch).flatMap(([k, v]) => (k === "today" || k === "repeatTz" ? [] : [[k, v ?? undefined]])));
    // 只改了内置状态：原来的新状态（「待验证」）一起去掉（和服务器一样）
    if (args.status !== undefined && args.statusOption === undefined) fields.statusOption = undefined;
    // 变成进行中填开始日期、变成完成记完成日期，也立刻显示（src/lib/statusDates.ts）
    store.setQuery(api.tasks.list, {}, cur.map((r) => (r._id === nodeId ? { ...r, ...fields, ...statusDateEffects(r, args) } : r)));
  });
  const create = useMutation(api.nodes.create);
  // 可以编辑的状态（convex/statuses.ts）：改了立刻在选择器和表格里生效
  const statusOptions = useQuery(api.statuses.list, {});
  const saveStatuses = useMutation(api.statuses.save).withOptimisticUpdate((store, { workspaceId, options }) => {
    const cur = store.getQuery(api.statuses.list, {});
    if (cur) store.setQuery(api.statuses.list, {}, cur.map((x) => (x.workspaceId === workspaceId ? { ...x, options } : x)));
  });
  // 像 Apple Notes：换上一层、换空间、删除、撤销、加 / 删连线都先在表格里生效，服务器在后台确认（src/lib/pending.ts）
  const move = useMutation(api.nodes.move).withOptimisticUpdate(moveUpdater);
  const changeWorkspace = useMutation(api.nodes.changeWorkspace).withOptimisticUpdate((store, { nodeId, workspaceId }) => {
    const cur = store.getQuery(api.tasks.list, {});
    const viewer = store.getQuery(api.viewer.me, {});
    const ppl = store.getQuery(api.tasks.people, {});
    if (!cur) return;
    const ws = viewer?.workspaces.find((w) => w._id === workspaceId);
    const parent = ws?.rootNodeId
      ? { _id: ws.rootNodeId, title: ws.name, type: "area", status: undefined }
      : null;
    store.setQuery(
      api.tasks.list,
      {},
      cur.map((r) => {
        if (r._id !== nodeId) return r;
        const p = r.assigneeId && r.assigneeId !== "ai" ? ppl?.find((x) => x.userId === r.assigneeId) : undefined;
        const assigneeId = p && !p.workspaceIds.includes(workspaceId) ? undefined : r.assigneeId;
        return {
          ...r,
          workspaceId,
          parentId: ws?.rootNodeId ?? r.parentId,
          parent: parent ?? r.parent,
          project: null,
          depth: 1,
          assigneeId,
          props: {},
        };
      }),
    );
  });
  const convex = useConvex();
  const addDependency = useMutation(api.links.addDependency);
  const addDependencyNow = useMemo(
    () =>
      addDependency.withTempId((linkId) => (store, a) => {
        const cur = store.getQuery(api.tasks.list, {});
        const next = tasksAddDependency(cur as unknown as TRow[], { ...a, linkId });
        if (next && next !== (cur as unknown)) store.setQuery(api.tasks.list, {}, next as never);
      }),
    [addDependency],
  );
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
  // 领域选项的「⋯」菜单（改名 / 颜色 / 删除）和拖动排序：都先在界面上生效
  const updateArea = useMutation(api.areas.update).withOptimisticUpdate((store, { areaId, title, color }) => {
    const opts = store.getQuery(api.areas.options, {});
    if (opts)
      store.setQuery(
        api.areas.options,
        {},
        opts.map((o) => (o._id === areaId ? { ...o, ...(title !== undefined ? { title: title.trim() } : {}), ...(color !== undefined ? { color: color ?? undefined } : {}) } : o)),
      );
    const cur = store.getQuery(api.tasks.list, {});
    if (cur && title !== undefined) {
      const rename = <A extends { _id: string; title: string }>(a: A) => (a._id === areaId ? { ...a, title: title.trim() } : a);
      store.setQuery(api.tasks.list, {}, cur.map((r) => (r.areas.some((a) => a._id === areaId) ? { ...r, areas: r.areas.map(rename), area: r.area && rename(r.area) } : r)));
    }
  });
  const reorderAreas = useMutation(api.areas.reorder).withOptimisticUpdate((store, { workspaceId, ids }) => {
    const opts = store.getQuery(api.areas.options, {});
    if (!opts) return;
    const rank = new Map(ids.map((id, i) => [id as string, i]));
    const mine = opts.filter((o) => o.workspaceId === workspaceId).sort((a, b) => (rank.get(a._id) ?? 1e9) - (rank.get(b._id) ?? 1e9));
    let i = 0;
    store.setQuery(api.areas.options, {}, opts.map((o) => (o.workspaceId === workspaceId ? mine[i++] : o)));
  });
  const removeArea = useMutation(api.nodes.remove).withOptimisticUpdate((store, args) => {
    removeUpdater(store, args);
    const opts = store.getQuery(api.areas.options, {});
    if (opts) store.setQuery(api.areas.options, {}, opts.filter((o) => o._id !== args.nodeId));
    const cur = store.getQuery(api.tasks.list, {});
    if (cur)
      store.setQuery(
        api.tasks.list,
        {},
        cur.map((r) => {
          if (!r.areas.some((a) => a._id === args.nodeId)) return r;
          const areas = r.areas.filter((a) => a._id !== args.nodeId);
          return { ...r, areas, area: areas[0] ?? null };
        }),
      );
  });
  const removeDependency = useMutation(api.links.remove).withOptimisticUpdate((store, { linkId }) => {
    const cur = store.getQuery(api.tasks.list, {});
    const next = tasksRemoveLink(cur as unknown as TRow[], linkId);
    if (next && next !== (cur as unknown)) store.setQuery(api.tasks.list, {}, next as never);
  });
  const removeNode = useMutation(api.nodes.remove).withOptimisticUpdate(removeUpdater);
  const restoreNode = useMutation(api.nodes.restore);
  const addServes = useMutation(api.links.addServes);
  const addServesNow = useMemo(
    () =>
      addServes.withTempId((linkId) => (store, a) => {
        const cur = store.getQuery(api.tasks.list, {});
        const next = tasksAddServes(cur as unknown as TRow[], { ...a, linkId });
        if (next && next !== (cur as unknown)) store.setQuery(api.tasks.list, {}, next as never);
      }),
    [addServes],
  );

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
        await update(
          withToday({
            nodeId: id as Id<"nodes">,
            ...patch,
            // 重复任务按这台设备的时区算「那天」（convex/lib/repeat.ts）
            ...(patch.repeat ? { repeatTz: Intl.DateTimeFormat().resolvedOptions().timeZone } : {}),
          }),
        );
      },
      create: async (workspaceId, title, patch, parentId, props) => {
        const ws = workspaces.find((w) => w._id === workspaceId);
        if (!ws?.rootNodeId) return null;
        const args = {
          parentId: (parentId as Id<"nodes"> | undefined) ?? ws.rootNodeId,
          title,
          type: "task",
          // 不替 LYC 定状态（LYC 2026-12-03）：只有视图要求时（比如在「Done」视图、按状态分组的某一组里新建）才带上
          // 新加的状态：同时带上它挂的内置状态（临时行先显示对；服务器也按它算）
          ...(patch.status || patch.statusOption
            ? { status: patch.status ?? statusOptions?.find((x) => x.workspaceId === workspaceId)?.options.find((o) => o.id === patch.statusOption)?.base }
            : {}),
          ...(patch.statusOption ? { statusOption: patch.statusOption } : {}),
          ...(patch.assigneeId ? { assigneeId: patch.assigneeId } : {}),
          ...(patch.priority ? { priority: patch.priority } : {}),
          ...(patch.status === "in_progress" ? { today: todayString() } : {}),
        };
        // 新任务立刻出现在表格里（临时 id，src/lib/tempIds.ts），不等服务器（LYC 2026-12-07「加新任务有延迟」）
        const now = Date.now();
        return create.withTempId((temp) => (store) => {
            const cur = store.getQuery(api.tasks.list, {});
            if (!cur) return;
            const parentRow = cur.find((r) => r._id === args.parentId);
            const tempId = temp as Id<"nodes">;
            const row: (typeof cur)[number] = {
              _id: tempId,
              parentId: args.parentId,
              title,
              type: "task",
              workspaceId: ws._id as Id<"workspaces">,
              status: args.status,
              statusOption: args.statusOption,
              assigneeId: args.assigneeId,
              priority: args.priority,
              startDate: args.today,
              dueDate: undefined,
              completedAt: args.status === "done" ? now : undefined,
              archived: false,
              repeat: undefined,
              estimatedHours: undefined,
              actualHours: undefined,
              logged: undefined,
              notes: undefined,
              hasNote: false,
              createdAt: now,
              project: parentRow ? (parentRow.type === "project" ? { _id: parentRow._id, title: parentRow.title } : parentRow.project) : null,
              // 服务器在没有领域时返回 null（类型推成了非空）
              area: (parentRow?.area ?? null) as (typeof cur)[number]["area"],
              areas: parentRow ? parentRow.areas : [],
              props: { ...(props ?? {}) },
              // 排在同一组的最后（服务器生成的 sortKey 也是接在最后）
              sortKey: "~",
              parent: parentRow
                ? { _id: parentRow._id, title: parentRow.title, type: parentRow.type, status: parentRow.status }
                : { _id: args.parentId, title: ws.name, type: "area", status: undefined },
              children: [],
              alsoParents: [],
              alsoChildren: [],
              depth: parentRow ? parentRow.depth + 1 : 1,
              dependsOn: [],
              blocking: [],
              openDeps: 0,
            };
            store.setQuery(api.tasks.list, {}, [
              ...cur.map((r) =>
                r._id === args.parentId
                  ? { ...r, children: [...r.children, { _id: tempId, title, type: "task", status: args.status }] }
                  : r,
              ),
              row,
            ]);
        })(args);
      },
      addDependency: async (fromId, toId) => {
        addDependencyNow({ fromId: fromId as Id<"nodes">, toId: toId as Id<"nodes"> });
      },
      removeDependency: async (linkId) => {
        removeDependency.fire({ linkId: linkId as Id<"nodeLinks"> });
      },
      addServes: async (fromId, toId) => {
        addServesNow({ fromId: fromId as Id<"nodes">, toId: toId as Id<"nodes"> });
      },
      move: async (id, parentId) => {
        move.fire({ nodeId: id as Id<"nodes">, parentId: parentId as Id<"nodes"> });
      },
      changeWorkspace: async (id, workspaceId) => {
        await changeWorkspace({ nodeId: id as Id<"nodes">, workspaceId: workspaceId as Id<"workspaces"> });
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
      updateArea: async (id, patch) => {
        await updateArea({ areaId: id as Id<"nodes">, ...patch });
      },
      reorderAreas: async (workspaceId, ids) => {
        await reorderAreas({ workspaceId: workspaceId as Id<"workspaces">, ids: ids as Id<"nodes">[] });
      },
      // 删除领域 = 只删这个节点，下面的内容上移一层；撤销 = 恢复，再把上移了的按原顺序挪回去
      removeArea: async (id) => {
        const res = await removeArea({ nodeId: id as Id<"nodes">, children: "lift" });
        return res.liftedIds;
      },
      restoreArea: async (id, lifted) => {
        await restoreNode({ nodeId: id as Id<"nodes"> });
        let after: Id<"nodes"> | null = null;
        for (const kid of lifted) {
          await move({ nodeId: kid as Id<"nodes">, parentId: id as Id<"nodes">, afterId: after });
          after = kid as Id<"nodes">;
        }
      },
      saveStatuses: async (workspaceId, options) => {
        await saveStatuses({ workspaceId: workspaceId as Id<"workspaces">, options });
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
        removeNodeOptimistic(removeNode, restoreNode, id);
      },
      restore: async (id) => {
        restoreNodeOptimistic(restoreNode, id);
      },
    }),
    [update, create, saveStatuses, statusOptions, addDependencyNow, removeDependency, addServesNow, move, changeWorkspace, convex, workspaces, setAreas, updateArea, reorderAreas, removeArea, setProp, createProperty, updateProperty, duplicateProperty, removeProperty, restoreProperty, removeNode, restoreNode, t],
  );

  return (
    <TasksView
      tasks={tasks}
      people={people ?? []}
      workspaces={workspaces}
      actions={actions}
      nav={<AppNav current="tasks" />}
      renderDetail={(task, close, panel) =>
        // 刚建好、服务器还没确认的任务（乐观更新的临时行）先不开详情
        isTemp(task._id) ? null : (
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
      statusOptions={statusOptions}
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
