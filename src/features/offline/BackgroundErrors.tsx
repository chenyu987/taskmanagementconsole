import { t } from "@lingui/core/macro";
import { useEffect, useState } from "react";
import { outlineErrorText } from "@/features/outline/OutlineView";
import { errorCode } from "@/lib/errorCode";
import { onBackgroundError } from "@/lib/pending";

/**
 * 修改都是先在界面上生效、服务器在后台确认（src/lib/pending.ts）。服务器没收下时界面会退回去，
 * 这里在屏幕上方说一声为什么，几秒后自己消失。
 */
export function BackgroundErrors() {
  const [msg, setMsg] = useState<string | null>(null);
  useEffect(
    () =>
      onBackgroundError((e) => {
        const code = errorCode(e);
        const why = code === "CYCLE" ? t`这样会形成循环依赖。` : outlineErrorText(code);
        setMsg(t`没保存上，已经改回去了：${why}`);
      }),
    [],
  );
  useEffect(() => {
    if (!msg) return;
    const timer = window.setTimeout(() => setMsg(null), 6000);
    return () => window.clearTimeout(timer);
  }, [msg]);
  if (!msg) return null;
  return (
    <div
      role="alert"
      className="fixed left-1/2 top-4 z-50 max-w-[calc(100vw-2rem)] -translate-x-1/2 rounded-md bg-ink px-4 py-2.5 text-sm text-canvas shadow-pop"
    >
      {msg}
    </div>
  );
}
