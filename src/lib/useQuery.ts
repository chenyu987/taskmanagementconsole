import { useQuery as useConvexQuery } from "convex/react";
import { getFunctionName } from "convex/server";
import { useEffect } from "react";
import { api } from "../../convex/_generated/api";
import { cacheKey, readCached, setCacheUser, writeCached } from "./queryCache";

/**
 * 和 convex/react 的 useQuery 一样，只是服务器结果还没回来时先返回这台设备上次存的结果（src/lib/queryCache.ts），
 * 所以打开 App、切页面都是立刻有内容。前端一律从这里导入 useQuery（ESLint 会拦直接从 convex/react 导入）。
 */
const NOT_CACHED = new Set(["search:nodes"]);

export const useQuery = ((query: Parameters<typeof useConvexQuery>[0], ...rest: unknown[]) => {
  const live = (useConvexQuery as (q: unknown, ...a: unknown[]) => unknown)(query, ...rest);
  const args = rest[0];
  const name = getFunctionName(query);
  const key = args === "skip" || NOT_CACHED.has(name) ? null : cacheKey(name, args);
  useEffect(() => {
    if (key && live !== undefined) writeCached(key, live);
  }, [key, live]);
  if (live !== undefined || !key) return live;
  return readCached(key);
}) as typeof useConvexQuery;

/** 登录后用服务器返回的 viewer.me（不是缓存里的）认定缓存属于谁；换了账号就清掉上一个账号的缓存 */
export function CacheOwner() {
  const me = useConvexQuery(api.viewer.me, {});
  useEffect(() => {
    if (me?.userId) setCacheUser(me.userId);
  }, [me?.userId]);
  return null;
}
