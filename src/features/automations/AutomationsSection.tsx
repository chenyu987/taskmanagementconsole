import { useLingui } from "@lingui/react/macro";
import { useState } from "react";
import { api } from "../../../convex/_generated/api";
import type { Id } from "../../../convex/_generated/dataModel";
import { useMutation } from "@/lib/useMutation";
import { useQuery } from "@/lib/useQuery";
import { AutomationsView, type AutomationPatch } from "./AutomationsView";

/** 设置页「自动任务」：真数据（convex/automations.ts） */
export function AutomationsSection() {
  const { t } = useLingui();
  const automations = useQuery(api.automations.list, {});
  const calendar = useQuery(api.automations.calendarStatus, {});
  const me = useQuery(api.viewer.me, {});
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [previewDate, setPreviewDate] = useState<string | null>(null);
  const selected = automations?.find((a) => a._id === selectedId);
  const runs = useQuery(api.automations.runs, selected ? { automationId: selected._id } : "skip");
  const preview = useQuery(
    api.automations.preview,
    selected ? { automationId: selected._id, ...(previewDate ? { date: previewDate } : {}) } : "skip",
  );
  const create = useMutation(api.automations.create);
  // 改设置立刻生效（乐观更新），服务器在后台确认
  const update = useMutation(api.automations.update).withOptimisticUpdate((store, args) => {
    const cur = store.getQuery(api.automations.list, {});
    if (!cur) return;
    const { automationId, name, enabled, hour, minute, timeZone, day, workspaceIds, calendarId, titlePrefix } = args;
    store.setQuery(
      api.automations.list,
      {},
      cur.map((a) =>
        a._id !== automationId
          ? a
          : {
              ...a,
              name: name ?? a.name,
              enabled: enabled ?? a.enabled,
              hour: hour ?? a.hour,
              minute: minute ?? a.minute,
              timeZone: timeZone ?? a.timeZone,
              config: {
                day: day ?? a.config.day,
                workspaceIds: workspaceIds ?? a.config.workspaceIds,
                calendarId: calendarId === null ? undefined : (calendarId ?? a.config.calendarId),
                titlePrefix: titlePrefix ?? a.config.titlePrefix,
              },
            },
      ),
    );
  });
  const remove = useMutation(api.automations.remove).withOptimisticUpdate((store, { automationId }) => {
    const cur = store.getQuery(api.automations.list, {});
    if (cur) store.setQuery(api.automations.list, {}, cur.filter((a) => a._id !== automationId));
  });
  const runNow = useMutation(api.automations.runNow);

  return (
    <AutomationsView
      automations={automations}
      workspaces={me?.workspaces ?? []}
      calendar={calendar}
      selectedId={selectedId}
      onSelect={(id) => {
        setSelectedId(id);
        setPreviewDate(null);
      }}
      runs={runs}
      preview={preview}
      previewDate={previewDate}
      onPreviewDate={setPreviewDate}
      onCreate={async () => {
        const id = await create({ name: t`每日总结写进日历`, timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone });
        setSelectedId(id);
      }}
      onUpdate={(id, patch: AutomationPatch) =>
        update.fire({ automationId: id as Id<"automations">, ...patch, workspaceIds: patch.workspaceIds as Id<"workspaces">[] | undefined })
      }
      onRemove={(id) => {
        setSelectedId(null);
        remove.fire({ automationId: id as Id<"automations"> });
      }}
      onRunNow={(id, date) => runNow.fire({ automationId: id as Id<"automations">, ...(date ? { date } : {}) })}
    />
  );
}
