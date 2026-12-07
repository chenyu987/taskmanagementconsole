import { ConvexError, v } from "convex/values";
import { authedMutation, authedQuery } from "./lib/functions";

/**
 * 设置页「我的账号」（LYC 2026-12-07）：自己的邮箱和显示名。
 * 显示名存在自己每一条成员资格的 displayName 上（任务表负责人、看板分组显示的就是它），改一次所有空间一起改。
 * 只读写当前用户自己的成员资格，不碰别人的、也不碰任何节点。
 */
const MAX_NAME = 40;

export const get = authedQuery({
  args: {},
  handler: async (ctx) => {
    const mine = await ctx.db
      .query("memberships")
      .withIndex("by_user", (q) => q.eq("userId", ctx.viewer.userId))
      .collect();
    const email = mine[0]?.email ?? null;
    const named = mine.find((m) => m.displayName);
    return { email, displayName: named?.displayName ?? null, fallbackName: email ? email.split("@")[0] : null };
  },
});

/** 改自己的显示名；传空字符串 = 不设（显示邮箱 @ 前面的部分） */
export const setDisplayName = authedMutation({
  args: { name: v.string() },
  handler: async (ctx, { name }) => {
    const trimmed = name.trim();
    if (trimmed.length > MAX_NAME) throw new ConvexError({ code: "INVALID_VALUE" });
    const mine = await ctx.db
      .query("memberships")
      .withIndex("by_user", (q) => q.eq("userId", ctx.viewer.userId))
      .collect();
    for (const m of mine) await ctx.db.patch(m._id, { displayName: trimmed || undefined });
  },
});
