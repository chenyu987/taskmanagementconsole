import { v } from "convex/values";
import { customMutation, customQuery } from "convex-helpers/server/customFunctions";
// 全项目只有这个文件可以导入裸 query / mutation / httpAction（ESLint 和 tests/wrapperGuard.test.ts 会检查）
import { httpAction, mutation, query, type ActionCtx } from "../_generated/server";
import { getViewer, getViewerFromApiToken } from "./access";

/**
 * 所有公开函数多收一个可选参数 apiToken（阶段 4 的 MCP 服务器用，见 convex/mcp.ts）：
 * - 不传：按网页登录的会话取 viewer（和以前一样），没登录抛 UNAUTHENTICATED
 * - 传了：按 token 取 viewer（lib/access.ts 的 getViewerFromApiToken），无效或已吊销抛 UNAUTHENTICATED
 * 两条路之后是同一个函数、同一套 assertNode / 按空间取数，token 的权限和本人完全一样，不另开口子。
 * handler 看不到 apiToken。
 */
const tokenArg = { apiToken: v.optional(v.string()) };

/** 需要登录的 query：ctx.viewer 已注入，未登录直接抛 UNAUTHENTICATED。 */
export const authedQuery = customQuery(query, {
  args: tokenArg,
  input: async (ctx, { apiToken }) => ({
    ctx: { viewer: apiToken !== undefined ? await getViewerFromApiToken(ctx, apiToken) : await getViewer(ctx) },
    args: {},
  }),
});

/** 需要登录的 mutation：ctx.viewer 已注入，未登录直接抛 UNAUTHENTICATED。 */
export const authedMutation = customMutation(mutation, {
  args: tokenArg,
  input: async (ctx, { apiToken }) => ({
    ctx: { viewer: apiToken !== undefined ? await getViewerFromApiToken(ctx, apiToken) : await getViewer(ctx) },
    args: {},
  }),
});

/**
 * 用 API token 认证的 HTTP 接口（MCP）：从 `Authorization: Bearer <token>` 取 token，没有就 401。
 * token 是否有效由之后调用的 authedQuery / authedMutation 检查（同一条路）。
 */
export function tokenHttpAction(handler: (ctx: ActionCtx, request: Request, apiToken: string) => Promise<Response>) {
  return httpAction(async (ctx, request) => {
    const auth = request.headers.get("Authorization") ?? "";
    const m = auth.match(/^Bearer\s+(\S+)$/i);
    if (!m) {
      return new Response(JSON.stringify({ error: "UNAUTHENTICATED" }), {
        status: 401,
        headers: { "Content-Type": "application/json", "WWW-Authenticate": 'Bearer realm="tasktree"' },
      });
    }
    return await handler(ctx, request, m[1]);
  });
}
