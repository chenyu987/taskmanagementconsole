import { useQuery } from "@/lib/useQuery";
import { useMemo, useState } from "react";
import { api } from "../../../convex/_generated/api";
import { ActivityView, rangeStart, type ActivityItem, type Range } from "./ActivityView";

/** 变更记录（真数据）。路由：#/activity */
export function ActivityPage({ onBack }: { onBack: () => void }) {
  const [range, setRange] = useState<Range>("yesterday");
  // 起点在切换范围时算一次（不随时间变化，避免订阅参数一直变）
  const since = useMemo(() => rangeStart(range), [range]);
  const items = useQuery(api.activity.recent, { since }) as ActivityItem[] | undefined;
  const people = useQuery(api.tasks.people, {});
  const me = useQuery(api.viewer.me, {});
  return (
    <ActivityView
      items={items}
      people={people ?? []}
      workspaces={me?.workspaces ?? []}
      range={range}
      onRange={setRange}
      onBack={onBack}
    />
  );
}
