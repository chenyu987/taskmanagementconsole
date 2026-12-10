import { Trans, useLingui } from "@lingui/react/macro";
import { withToday } from "@/lib/statusDates";
import { useConvex } from "convex/react";
import { useQuery } from "@/lib/useQuery";
import { X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { api } from "../../../convex/_generated/api";
import type { Id } from "../../../convex/_generated/dataModel";
import { clearEdits, peekEdits, resolveEdit } from "@/lib/offlineEdits";

type Result = { synced: number; conflicts: number; failed: number };

/**
 * 联网后把离线时改的任务字段交给服务器（src/lib/offlineEdits.ts）。登录后跑一次：
 * 逐个任务读服务器上现在的值，离线期间没人动过的字段才写；别人改过的以服务器为准，提示一下。
 * 写走 nodes.update，权限检查、变更记录和平时一样。
 */
export function OfflineSync() {
  const { t } = useLingui();
  const convex = useConvex();
  const me = useQuery(api.viewer.me, {});
  const started = useRef(false);
  const [result, setResult] = useState<Result | null>(null);

  useEffect(() => {
    if (!me || started.current) return;
    started.current = true;
    const queued = peekEdits();
    if (!queued) return;
    // 别的账号在这台设备上离线改的：不交给现在这个账号
    if (queued.userId !== me.userId) return clearEdits();
    void (async () => {
      const r: Result = { synced: 0, conflicts: 0, failed: 0 };
      for (const edit of queued.edits) {
        try {
          const nodeId = edit.nodeId as Id<"nodes">;
          const server = (await convex.query(api.nodes.get, { nodeId })) as Record<string, unknown>;
          const { patch, conflicts } = resolveEdit(edit, server);
          r.conflicts += conflicts.length;
          if (Object.keys(patch).length) {
            await convex.mutation(api.nodes.update, withToday({ nodeId, ...(patch as Record<string, never>) }));
            r.synced += Object.keys(patch).length;
          }
        } catch {
          // 任务已经删了、没权限了、值不合法：这一条放弃
          r.failed += 1;
        }
      }
      clearEdits();
      setResult(r);
    })();
  }, [me, convex]);

  if (!result) return null;
  return (
    <div role="status" className="fixed inset-x-4 bottom-4 z-50 mx-auto flex max-w-md items-start gap-3 rounded-md bg-raised px-4 py-3 text-sm text-ink-2 shadow-pop">
      <p className="flex-1">
        <Trans>已同步离线时的修改：{result.synced} 处。</Trans>
        {result.conflicts > 0 && (
          <>
            {" "}
            <Trans>{result.conflicts} 处离线期间别人改过，保留了服务器上的值。</Trans>
          </>
        )}
        {result.failed > 0 && (
          <>
            {" "}
            <Trans>{result.failed} 个任务已经不在了或没有权限，没有同步。</Trans>
          </>
        )}
      </p>
      <button type="button" onClick={() => setResult(null)} aria-label={t`关闭`} className="shrink-0 text-ink-3 transition-colors duration-150 hover:text-ink">
        <X size={14} />
      </button>
    </div>
  );
}
