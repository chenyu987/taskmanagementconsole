import { t as tGlobal } from "@lingui/core/macro";
import type { Status } from "./model";

/**
 * 标签颜色（像 Notion 的选项颜色，LYC 2026-12-07）：负责人、领域、单选 / 多选 / 状态选项、分组标题。
 * 颜色由 id 算出来，不用存：同一个人、同一个领域在哪儿都是同一个颜色。token 在 index.css 的 tag-0…8（浅色 / 深色各一套）。
 * 类名要写全（Tailwind 按字面扫描）。
 */
export const TAG_COLORS = [
  "bg-tag-0 text-tag-0-ink",
  "bg-tag-1 text-tag-1-ink",
  "bg-tag-2 text-tag-2-ink",
  "bg-tag-3 text-tag-3-ink",
  "bg-tag-4 text-tag-4-ink",
  "bg-tag-5 text-tag-5-ink",
  "bg-tag-6 text-tag-6-ink",
  "bg-tag-7 text-tag-7-ink",
  "bg-tag-8 text-tag-8-ink",
] as const;

export const GRAY_TAG = TAG_COLORS[0];

/** 按 id 稳定地挑一个颜色（不用灰色，灰色留给「没有 / 以后再说」这类） */
export function tagColor(key: string): string {
  let h = 2166136261;
  for (let i = 0; i < key.length; i++) h = Math.imul(h ^ key.charCodeAt(i), 16777619);
  return TAG_COLORS[1 + ((h >>> 0) % (TAG_COLORS.length - 1))];
}

/** 状态标签（像 Notion：进行中蓝、完成绿、卡住了红、待开始黄、以后再说 / 取消灰） */
export const STATUS_TAG: Record<Status, string> = {
  backlog: TAG_COLORS[0],
  pending: TAG_COLORS[3],
  in_progress: TAG_COLORS[5],
  blocked: TAG_COLORS[8],
  done: TAG_COLORS[4],
  cancelled: TAG_COLORS[0],
};

/** 自定义「状态」属性的三组 */
export const STATUS_GROUP_TAG = { todo: TAG_COLORS[0], doing: TAG_COLORS[5], done: TAG_COLORS[4] } as const;

/**
 * 选项可以手动选的颜色（像 Notion 选项的「⋯」菜单，LYC 2026-12-10，先用在领域上）。
 * default = 中性的浅灰底（和没有颜色的标签一样），其余对应 tag-0…8。没选过 = 按 id 算（tagColor）。
 * 名字和 convex/areas.ts 的 AREA_COLORS 一致。
 */
export const OPTION_COLORS = ["default", "gray", "brown", "orange", "yellow", "green", "blue", "purple", "pink", "red"] as const;
export type OptionColor = (typeof OPTION_COLORS)[number];
export const OPTION_COLOR_TAG: Record<OptionColor, string> = {
  default: "bg-fill text-ink-2",
  gray: TAG_COLORS[0],
  brown: TAG_COLORS[1],
  orange: TAG_COLORS[2],
  yellow: TAG_COLORS[3],
  green: TAG_COLORS[4],
  blue: TAG_COLORS[5],
  purple: TAG_COLORS[6],
  pink: TAG_COLORS[7],
  red: TAG_COLORS[8],
};

export const isOptionColor = (c: unknown): c is OptionColor => typeof c === "string" && (OPTION_COLORS as readonly string[]).includes(c);

/** 选项标签的颜色：选过就用选的，没选过按 id 算 */
export function optionTag(id: string, color?: string | null): string {
  return isOptionColor(color) ? OPTION_COLOR_TAG[color] : tagColor(id);
}

/** 没选过颜色时，按 id 算出来的是哪一个（菜单里在它后面打勾） */
export function autoOptionColor(id: string): OptionColor {
  const cls = tagColor(id);
  return OPTION_COLORS.find((c) => c !== "default" && OPTION_COLOR_TAG[c] === cls) ?? "gray";
}

/** 颜色的名字（菜单里显示） */
export function optionColorLabel(c: OptionColor): string {
  switch (c) {
    case "default":
      return tGlobal`默认`;
    case "gray":
      return tGlobal`灰色`;
    case "brown":
      return tGlobal`棕色`;
    case "orange":
      return tGlobal`橙色`;
    case "yellow":
      return tGlobal`黄色`;
    case "green":
      return tGlobal`绿色`;
    case "blue":
      return tGlobal`蓝色`;
    case "purple":
      return tGlobal`紫色`;
    case "pink":
      return tGlobal`粉色`;
    case "red":
      return tGlobal`红色`;
  }
}

