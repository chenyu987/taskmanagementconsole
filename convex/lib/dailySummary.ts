/**
 * 每日总结的文字（纯函数，tests/automations.test.ts）。照 LYC 原来 Notion 那个定时任务的格式：
 * 标题 = 前缀 + 这天完成的事连成一句；描述按人分组，每件事一行「▸ 标题」，最后写来源。
 */
export type SummaryTask = { title: string; person: string | null };

export const MAX_TITLE = 200;

export function buildSummary(
  tasks: readonly SummaryTask[],
  opts: { prefix: string; noAssignee: string; source: string },
): { title: string; description: string } {
  const titles = tasks.map((t) => t.title.trim()).filter(Boolean);
  let title = [opts.prefix.trim(), titles.join("、")].filter(Boolean).join(" ");
  if (title.length > MAX_TITLE) title = title.slice(0, MAX_TITLE - 1) + "…";

  const groups = new Map<string, string[]>();
  for (const t of tasks) {
    const who = t.person ?? opts.noAssignee;
    groups.set(who, [...(groups.get(who) ?? []), t.title.trim()]);
  }
  const blocks = [...groups].map(([who, items]) => [`【${who}】`, ...items.map((i) => `▸ ${i}`)].join("\n"));
  return { title, description: [...blocks, opts.source].join("\n\n") };
}
