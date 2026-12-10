import { useState } from "react";
import { AutomationsView, type AutomationItem, type PreviewData, type RunItem } from "@/features/automations/AutomationsView";

/** 设计确认 / 截图用：设置页「自动任务」的样例数据（全是假数据）。打开方式：本地 /?preview=automations */
const DAY = 86_400_000;
const now = Date.now();

const AUTOMATIONS: AutomationItem[] = [
  {
    _id: "a1",
    name: "每日总结写进日历",
    enabled: true,
    hour: 2,
    minute: 15,
    timeZone: "Asia/Shanghai",
    config: { day: "yesterday", workspaceIds: [], calendarId: "you@example.com", titlePrefix: "📝" },
    nextRunAt: now + 5 * 3_600_000,
    lastRun: { at: now - 19 * 3_600_000, code: "OK" },
  },
];

const RUNS: RunItem[] = [
  { _id: "r1", trigger: "schedule", date: "2026-12-09", startedAt: now - 19 * 3_600_000, code: "OK", taskCount: 3, title: "📝 团购报价发出去了、雪况视频剪完、续费服务器" },
  { _id: "r2", trigger: "schedule", date: "2026-12-08", startedAt: now - 19 * 3_600_000 - DAY, code: "NO_TASKS" },
  { _id: "r3", trigger: "manual", date: "2026-12-07", startedAt: now - 2 * DAY, code: "CALENDAR_ERROR", detail: "calendar 403: The caller does not have permission" },
];

const PREVIEW: PreviewData = {
  date: "2026-12-09",
  title: "📝 团购报价发出去了、雪况视频剪完、续费服务器",
  description: "【LYC】\n▸ 团购报价发出去了\n▸ 续费服务器\n\n【Alex】\n▸ 雪况视频剪完\n\n来源：TaskTree",
  tasks: [
    { _id: "t1", title: "团购报价发出去了", person: "LYC", workspaceName: "示例团队", logged: true },
    { _id: "t2", title: "雪况视频剪完", person: "Alex", workspaceName: "示例团队", logged: true },
    { _id: "t3", title: "续费服务器", person: "LYC", workspaceName: "私人", logged: true },
  ],
};

export default function AutomationsPreview() {
  const [automations, setAutomations] = useState(AUTOMATIONS);
  const [selectedId, setSelectedId] = useState<string | null>("a1");
  const [previewDate, setPreviewDate] = useState<string | null>(null);
  return (
    <main className="mx-auto max-w-3xl px-4 py-10 sm:px-6">
      <h2 className="mb-4 text-lg font-semibold text-ink">自动任务</h2>
      <AutomationsView
        automations={automations}
        workspaces={[
          { _id: "w1", name: "示例团队" },
          { _id: "w2", name: "私人" },
        ]}
        calendar={{ configured: true, serviceAccountEmail: "tasktree@example-project.iam.gserviceaccount.com", myEmail: "you@example.com" }}
        selectedId={selectedId}
        onSelect={setSelectedId}
        runs={RUNS}
        preview={PREVIEW}
        previewDate={previewDate}
        onPreviewDate={setPreviewDate}
        onCreate={() => {}}
        onUpdate={(id, patch) =>
          setAutomations((all) =>
            all.map((a) =>
              a._id !== id
                ? a
                : {
                    ...a,
                    ...(patch.enabled !== undefined && { enabled: patch.enabled }),
                    ...(patch.name !== undefined && { name: patch.name }),
                    ...(patch.hour !== undefined && { hour: patch.hour, minute: patch.minute ?? a.minute }),
                    ...(patch.timeZone !== undefined && { timeZone: patch.timeZone }),
                    config: {
                      ...a.config,
                      ...(patch.day !== undefined && { day: patch.day }),
                      ...(patch.workspaceIds !== undefined && { workspaceIds: patch.workspaceIds }),
                      ...(patch.titlePrefix !== undefined && { titlePrefix: patch.titlePrefix }),
                      ...(patch.calendarId !== undefined && { calendarId: patch.calendarId ?? undefined }),
                    },
                  },
            ),
          )
        }
        onRemove={() => {}}
        onRunNow={() => {}}
      />
    </main>
  );
}
