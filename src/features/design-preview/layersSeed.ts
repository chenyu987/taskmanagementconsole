import { generateKeyBetween } from "fractional-indexing";
import type { GraphLink } from "@/features/graph/deps";
import type { OutlineNode } from "@/features/outline/tree";

/**
 * 设计确认用：一棵「从下往上」的分层示例树（通用的假数据，不放任何人的真实内容——仓库是公开的）。
 * 演示树状图「根在下，往上长」、每一层左边的层级名字、被好几项指向的节点放到正中间。
 * 打开方式：/?preview=layers（树状图）、/?preview=layersmap（思维导图）、/?preview=layerstasks（任务表）、/?preview=layersoutline（大纲）
 */
export const LAYERS_WS = "layers";
export const LAYERS_ROOT = "base";

// [id, 父 id, 标题, 类型, 状态]
// 0 基础 → 1 身体：睡眠 / 运动 / 饮食 → 2 能量：精力管理 → 3 方向：事业 / 关系 / 成长 → 4、5 具体的事
const SEED: [string, string | null, string, string, string?][] = [
  ["base", null, "基础", "vision"],
  ["sleep", "base", "*睡眠", "task", "in_progress"],
  ["move", "base", "运动", "task", "in_progress"],
  ["food", "base", "饮食", "task", "pending"],
  ["energy", "sleep", "*精力管理", "project", "in_progress"],
  ["career", "energy", "事业", "project", "in_progress"],
  ["product", "career", "产品", "project", "in_progress"],
  ["spec", "product", "写需求", "task", "in_progress"],
  ["review", "spec", "每周复盘", "note"],
  ["proto", "product", "做原型", "task", "pending"],
  ["sales", "career", "销售", "project", "pending"],
  ["leads", "sales", "找客户", "task", "pending"],
  ["pitch", "sales", "写提案", "task", "backlog"],
  ["people", "energy", "关系", "project", "pending"],
  ["family", "people", "陪家人", "task", "in_progress"],
  ["friends", "people", "约朋友", "task", "pending"],
  ["grow", "energy", "成长", "project", "in_progress"],
  ["read", "grow", "读书", "task", "in_progress"],
  ["write", "grow", "写作", "task", "backlog"],
];

/** 每一层的名字（和任务表「层级」列同一份设置） */
export const LAYERS_LEVEL_NAMES: Record<string, string> = { "1": "身体", "2": "能量", "3": "方向" };

export function layersNodes(): OutlineNode[] {
  const last = new Map<string, string | null>();
  return SEED.map(([id, parent, title, type, status]) => {
    const key = generateKeyBetween(last.get(parent ?? "") ?? null, null);
    last.set(parent ?? "", key);
    return { _id: id, parentId: parent ?? undefined, title, type, workspaceId: LAYERS_WS, sortKey: key, status: status as OutlineNode["status"] };
  });
}

/** 树里表达不了的多对一箭头（from 服务于 to） */
const SERVES: [string, string][] = [
  ["move", "energy"],
  ["food", "energy"],
  ["proto", "review"],
  ["leads", "review"],
  ["pitch", "review"],
];

export const LAYERS_LINKS: GraphLink[] = SERVES.map(([fromId, toId], i) => ({ _id: `layers-${i}`, fromId, toId, kind: "serves" }));
