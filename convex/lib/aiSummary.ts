/**
 * 每日总结让 Gemini 来写（LYC 2026-12-11：照原来 Notion 那个 AI 写的样子）。
 * 标题 = 前缀 + 一句话总结；描述按人分组，每条「主题：结果」，再附「明细」（原来的任务名），最后写来源。
 * 没配 GEMINI_API_KEY 或调用失败时由调用方退回 dailySummary.ts 的截短标题，日历照样写。
 * 纯函数（提示词、解析、拼描述）在这里，tests/automations.test.ts 有用例；网络请求是 geminiSummary。
 */
import type { SummaryTask } from "./dailySummary";

export const AI_TITLE_MAX = 40;
const DEFAULT_MODEL = "gemini-3.5-flash";

export type AiSummary = { headline: string; groups: { person: string; bullets: string[] }[] };

export function geminiConfig(): { apiKey: string; model: string } | null {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) return null;
  return { apiKey, model: process.env.GEMINI_MODEL?.trim() || DEFAULT_MODEL };
}

function grouped(tasks: readonly SummaryTask[], noAssignee: string): [string, string[]][] {
  const groups = new Map<string, string[]>();
  for (const t of tasks) {
    const who = t.person ?? noAssignee;
    groups.set(who, [...(groups.get(who) ?? []), t.title.trim()]);
  }
  return [...groups];
}

export function buildPrompt(tasks: readonly SummaryTask[], noAssignee: string): string {
  const lines = grouped(tasks, noAssignee)
    .map(([who, items]) => [`【${who}】`, ...items.map((i) => `- ${i}`)].join("\n"))
    .join("\n\n");
  return [
    "下面是一个小团队某一天完成的任务（任务名是随手记的，可能很长、口语化、中英混杂），按负责人分组。",
    "请写这一天的工作总结，放进日历事件。要求：",
    `1. headline：一句话总结这一天做成了什么，口语化、具体，最多 ${AI_TITLE_MAX - 2} 个字，不加句号，不加 emoji。几件事用空格隔开，例如「epikon能直接粘卡主信息了 epic回查搞完 cxuq写了dribocloud和美区id教程」。`,
    "2. groups：每个负责人一组（person 原样照抄【】里的名字），bullets 每条写成「主题：结果」，例如「Epic 回查：邮件 + 电话都跟进完了」；意思相近的任务合成一条，每条不超过 30 个字。",
    "3. 只根据任务名写，不编造没有的事；保持原来的中英文用词。",
    "",
    lines,
  ].join("\n");
}

/** Gemini 的结构化输出格式（responseSchema，OpenAPI 子集） */
export const RESPONSE_SCHEMA = {
  type: "OBJECT",
  properties: {
    headline: { type: "STRING" },
    groups: {
      type: "ARRAY",
      items: {
        type: "OBJECT",
        properties: { person: { type: "STRING" }, bullets: { type: "ARRAY", items: { type: "STRING" } } },
        required: ["person", "bullets"],
      },
    },
  },
  required: ["headline", "groups"],
};

/** 解析模型返回的 JSON；格式不对返回 null（调用方退回截短标题） */
export function parseAiSummary(text: string): AiSummary | null {
  try {
    const d = JSON.parse(text) as unknown;
    if (!d || typeof d !== "object") return null;
    const { headline, groups } = d as Record<string, unknown>;
    if (typeof headline !== "string" || !headline.trim() || !Array.isArray(groups)) return null;
    const out: AiSummary["groups"] = [];
    for (const g of groups as unknown[]) {
      if (!g || typeof g !== "object") continue;
      const { person, bullets } = g as Record<string, unknown>;
      if (typeof person !== "string" || !Array.isArray(bullets)) continue;
      const bs = bullets.filter((b): b is string => typeof b === "string" && b.trim().length > 0).map((b) => b.trim());
      if (bs.length) out.push({ person: person.trim(), bullets: bs });
    }
    return { headline: headline.trim(), groups: out };
  } catch {
    return null;
  }
}

/** 拼成日历事件的标题和描述：每组先是 AI 写的「主题：结果」，再是「明细：」原来的任务名，保证原文不丢 */
export function composeAiSummary(
  ai: AiSummary,
  tasks: readonly SummaryTask[],
  opts: { prefix: string; noAssignee: string; source: string },
): { title: string; description: string } {
  const head = ai.headline.replace(/[。.]+$/u, "");
  const short = [...head].length > AI_TITLE_MAX ? [...head].slice(0, AI_TITLE_MAX - 1).join("") + "…" : head;
  const title = [opts.prefix.trim(), short].filter(Boolean).join(" ");
  const bulletsOf = new Map(ai.groups.map((g) => [g.person, g.bullets]));
  const blocks = grouped(tasks, opts.noAssignee).map(([who, items]) =>
    [`【${who}】`, ...(bulletsOf.get(who) ?? []).map((b) => `▸ ${b}`), `明细：${items.join("、")}`].join("\n"),
  );
  return { title, description: [...blocks, opts.source].join("\n\n") };
}

/** 调 Gemini（generateContent，JSON 输出）。失败抛错，由调用方退回截短标题 */
export async function geminiSummary(
  cfg: { apiKey: string; model: string },
  tasks: readonly SummaryTask[],
  noAssignee: string,
): Promise<AiSummary> {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(cfg.model)}:generateContent`;
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-goog-api-key": cfg.apiKey },
    body: JSON.stringify({
      contents: [{ role: "user", parts: [{ text: buildPrompt(tasks, noAssignee) }] }],
      generationConfig: { responseMimeType: "application/json", responseSchema: RESPONSE_SCHEMA, temperature: 0.3 },
    }),
  });
  if (!res.ok) throw new Error(`GEMINI_${res.status}: ${(await res.text()).slice(0, 300)}`);
  const data = (await res.json()) as { candidates?: { content?: { parts?: { text?: string }[] } }[] };
  const text = data.candidates?.[0]?.content?.parts?.map((p) => p.text ?? "").join("") ?? "";
  const parsed = parseAiSummary(text);
  if (!parsed) throw new Error(`GEMINI_BAD_OUTPUT: ${text.slice(0, 300)}`);
  return parsed;
}
