import type { GenericCtx } from "@convex-dev/better-auth";
import { APIError, createAuthEndpoint, sensitiveSessionMiddleware } from "better-auth/api";
import { setSessionCookie } from "better-auth/cookies";
import type { BetterAuthPlugin } from "better-auth/types";
import * as z from "zod";
import { internal } from "../_generated/api";
import type { DataModel } from "../_generated/dataModel";
import { normalizeEmail } from "./email";

/**
 * 改登录邮箱，用现在的密码确认（LYC 2026-12-07，设置页「我的账号」）。
 * Better Auth 自带的 changeEmail 对已验证的邮箱一定要发确认信，我们还没有发信服务，所以自己加一个端点：
 * POST /api/auth/change-email-with-password { newEmail, password }
 *  1. 新邮箱格式、和现在的一样 → BAD_REQUEST（INVALID_EMAIL / SAME_EMAIL）
 *  2. 密码不对 → INVALID_PASSWORD（和 changePassword 同一个错误码）
 *  3. 新邮箱已经是别的账号，或者别的成员 / 未认领的邀请在用 → EMAIL_TAKEN
 *  4. 改 Better Auth 用户的邮箱（保持已验证），刷新会话；再把自己全部成员资格的 email 改成新的
 * 以后接上发信服务，可以换回 Better Auth 的 changeEmail（发确认信）。
 */
export const changeEmailWithPassword = (ctx: GenericCtx<DataModel>) =>
  ({
    id: "change-email-with-password",
    endpoints: {
      changeEmailWithPassword: createAuthEndpoint(
        "/change-email-with-password",
        {
          method: "POST",
          body: z.object({ newEmail: z.string(), password: z.string() }),
          use: [sensitiveSessionMiddleware],
        },
        async (c) => {
          const session = c.context.session;
          const newEmail = normalizeEmail(c.body.newEmail);
          if (!z.email().safeParse(newEmail).success) throw new APIError("BAD_REQUEST", { code: "INVALID_EMAIL", message: "Invalid email" });
          if (newEmail === normalizeEmail(session.user.email)) throw new APIError("BAD_REQUEST", { code: "SAME_EMAIL", message: "Email is the same" });

          const account = await c.context.internalAdapter.findCredentialAccount(session.user.id);
          if (!account?.password || !(await c.context.password.verify({ hash: account.password, password: c.body.password }))) {
            throw new APIError("BAD_REQUEST", { code: "INVALID_PASSWORD", message: "Invalid password" });
          }

          if (!("runMutation" in ctx)) throw new APIError("INTERNAL_SERVER_ERROR", { message: "No mutation context" });
          const takenByUser = await c.context.internalAdapter.findUserByEmail(newEmail);
          const takenByMember = await ctx.runQuery(internal.profile.emailTakenByOthers, { userId: session.user.id, email: newEmail });
          if (takenByUser || takenByMember) throw new APIError("BAD_REQUEST", { code: "EMAIL_TAKEN", message: "Email is taken" });

          const user = await c.context.internalAdapter.updateUser(session.user.id, { email: newEmail, emailVerified: true });
          await ctx.runMutation(internal.profile.changeMemberEmail, { userId: session.user.id, email: newEmail });
          await setSessionCookie(c, { session: session.session, user: { ...session.user, ...user, email: newEmail } });
          return c.json({ status: true, email: newEmail });
        },
      ),
    },
  }) satisfies BetterAuthPlugin;
