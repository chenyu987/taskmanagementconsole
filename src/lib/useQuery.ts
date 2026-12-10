import { useQuery as useConvexQuery } from "convex/react";
import { getFunctionName } from "convex/server";
import { useEffect, useMemo, useSyncExternalStore } from "react";
import { api } from "../../convex/_generated/api";
import { applyPending, pendingCount, pendingVersion, subscribePending } from "./pending";
import { cacheKey, readCached, setCacheUser, writeCached } from "./queryCache";

/**
 * 和 convex/react 的 useQuery 一样，另外：
 * - 服务器结果还没回来时先返回这台设备上次存的结果（src/lib/queryCache.ts），打开 App、切页面都是立刻有内容；
 * - 套上还没被服务器确认的修改（src/lib/pending.ts），改了立刻看到，没连上服务器时也一样。
 * 前端一律从这里导入 useQuery（ESLint 会拦直接从 convex/react 导入）。
 */
const NOT_CACHED = new Set(["search:nodes"]);

export const useQuery = ((query: Parameters<typeof useConvexQuery>[0], ...rest: unknown[]) => {
  const live = (useConvexQuery as (q: unknown, ...a: unknown[]) => unknown)(query, ...rest);
  const args = rest[0];
  const name = getFunctionName(query);
  const key = args === "skip" ? null : cacheKey(name, args);
  const persist = key !== null && !NOT_CACHED.has(name);
  useEffect(() => {
    if (persist && key && live !== undefined) writeCached(key, live);
  }, [persist, key, live]);
  const base = live !== undefined || !persist ? live : readCached(key);
  const version = useSyncExternalStore(subscribePending, pendingVersion);
  return useMemo(
    () => (key && pendingCount() > 0 ? applyPending(key, base) : base),
    // version：还没确认的修改变了就重新套
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [key, base, version],
  );
}) as typeof useConvexQuery;

/** 登录后用服务器返回的 viewer.me（不是缓存里的）认定缓存属于谁；换了账号就清掉上一个账号的缓存 */
export function CacheOwner() {
  const me = useConvexQuery(api.viewer.me, {});
  useEffect(() => {
    if (me?.userId) setCacheUser(me.userId);
  }, [me?.userId]);
  return null;
}
