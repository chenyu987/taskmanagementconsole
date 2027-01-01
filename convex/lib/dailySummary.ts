/**
 * 每日总结的文字（纯函数，tests/automations.test.ts）。
 * 标题要短（LYC 2026-12-11「最好两行都能看完」）：前缀 + 每件事取第一小句（最多 SHORT_ITEM 个字）用「、」连起来，
 * 整个标题最多 MAX_TITLE 个字，放不下的写成「等 N 项」。完整的标题都在描述里：按人分组，每件事一行「▸ 标题」，最后写来源。
 */
export type SummaryTask = { title: string; person: string | null };

/** 标题最多几个字（emoji 算一个），日历上大约两行 */
export const MAX_TITLE = 30;
/** 每件事在标题里最多几个字 */
export const SHORT_ITEM = 12;

const len = (s: string) => [...s].length;

/** 一件事的短名字：第一小句（按标点、空格、括号断开），太长截断 */
export function shortItem(title: string): string {
  const first = title.trim().split(/[，,。.；;：:！!？?、\s（(【[—–-]+/u).find((p) => p.length > 0) ?? title.trim();
  const chars = [...first];
  return chars.length > SHORT_ITEM ? chars.slice(0, SHORT_ITEM - 1).join("") + "…" : first;
}

function shortTitle(prefix: string, titles: readonly string[]): string {
  const head = prefix.trim() ? prefix.trim() + " " : "";
  const items = titles.map(shortItem);
  let shown = items.length;
  const build = (n: number) => head + items.slice(0, n).join("、") + (n < items.length ? ` 等${items.length}项` : "");
  while (shown > 1 && len(build(shown)) > MAX_TITLE) shown--;
  const title = build(shown);
  return len(title) > MAX_TITLE ? [...title].slice(0, MAX_TITLE - 1).join("") + "…" : title;
}

export function buildSummary(
  tasks: readonly SummaryTask[],
  opts: { prefix: string; noAssignee: string; source: string },
): { title: string; description: string } {
  const titles = tasks.map((t) => t.title.trim()).filter(Boolean);
  const title = shortTitle(opts.prefix, titles);

  const groups = new Map<string, string[]>();
  for (const t of tasks) {
    const who = t.person ?? opts.noAssignee;
    groups.set(who, [...(groups.get(who) ?? []), t.title.trim()]);
  }
  const blocks = [...groups].map(([who, items]) => [`【${who}】`, ...items.map((i) => `▸ ${i}`)].join("\n"));
  return { title, description: [...blocks, opts.source].join("\n\n") };
}
