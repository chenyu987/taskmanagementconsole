import { useState } from "react";
import { ActivityView, type Range } from "@/features/activity/ActivityView";
import type { Person } from "@/features/tasks/model";
import { sampleActivity } from "./activitySample";

/** 设计确认 / 截图用：变更记录的样例数据。打开方式：本地 /?preview=activity */
const PEOPLE: Person[] = [
  { userId: "lyc", email: "lyc@example.com", name: "LYC", pending: false, workspaceIds: ["p", "e"], isMe: true },
  { userId: "team", email: "team@example.com", name: "cxuq", pending: false, workspaceIds: ["e"], isMe: false },
];
const WORKSPACES = [
  { _id: "e", name: "EverHarvest" },
  { _id: "p", name: "私人" },
];

export default function ActivityPreview() {
  const [range, setRange] = useState<Range>("yesterday");
  return (
    <ActivityView items={sampleActivity()} people={PEOPLE} workspaces={WORKSPACES} range={range} onRange={setRange} onBack={() => window.location.assign("?preview=today")} />
  );
}
