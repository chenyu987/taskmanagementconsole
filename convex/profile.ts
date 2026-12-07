import { ConvexError, v } from "convex/values";
import { internalMutation, internalQuery } from "./_generated/server";
import { normalizeEmail } from "./lib/email";
import { authedMutation, authedQuery } from "./lib/functions";

/**
 * 设置页「我的账号」（LYC 2026-12-07）：自己的邮箱和显示名。
 * 显示名存在自己每一条成员资格的 displayName 上（任务表负责人、看板分组显示的就是它），改一次所有空间一起改。
 * 只读写当前用户自己的成员资格，不碰别人的、也不碰任何节点。
 * 改邮箱（LYC 2026-12-07）：没有发信服务，先用「输入现在的密码」确认（convex/lib/changeEmail.ts 的 Better Auth 插件），
 * 改完登录邮箱再用 changeMemberEmail 把自己全部成员资格上的 email 一起改掉（空间按邮箱认人，不改会对不上）。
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

/** 改邮箱前检查：新邮箱有没有被别人（别的成员、还没认领的邀请）占着 */
export const emailTakenByOthers = internalQuery({
  args: { userId: v.string(), email: v.string() },
  handler: async (ctx, { userId, email }) => {
    const rows = await ctx.db
      .query("memberships")
      .withIndex("by_email", (q) => q.eq("email", normalizeEmail(email)))
      .collect();
    return rows.some((m) => m.userId !== userId);
  },
});

/** 登录邮箱改好之后：把这个用户全部成员资格上的 email 换成新的 */
export const changeMemberEmail = internalMutation({
  args: { userId: v.string(), email: v.string() },
  handler: async (ctx, { userId, email }) => {
    const mine = await ctx.db
      .query("memberships")
      .withIndex("by_user", (q) => q.eq("userId", userId))
      .collect();
    for (const m of mine) await ctx.db.patch(m._id, { email: normalizeEmail(email) });
    return mine.length;
  },
});
