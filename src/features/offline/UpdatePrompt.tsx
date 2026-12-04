import { Trans, useLingui } from "@lingui/react/macro";
import { X } from "lucide-react";
import { useEffect, useState } from "react";
import { useRegisterSW } from "virtual:pwa-register/react";

/** 多久问一次服务器有没有新版本（app 一直开着的时候） */
const CHECK_EVERY = 30 * 60 * 1000;

/**
 * 有新版本时右下角（手机上在底部）提示「有新版本 · 刷新」（LYC 2026-12-04）。
 * PWA 用的是 prompt 模式：新版本下载好了先等着，不自己换，点「刷新」才换上并重新载入页面
 * （正在打字、拖东西时不会被突然刷新打断）。不点也行，所有窗口都关掉、下次打开时就是新版本。
 * app 一直开着时每 30 分钟、以及从后台切回来时，问一次服务器有没有新版本。
 */
export function UpdatePrompt() {
  const { t } = useLingui();
  const [registration, setRegistration] = useState<ServiceWorkerRegistration>();
  const {
    needRefresh: [needRefresh, setNeedRefresh],
    updateServiceWorker,
  } = useRegisterSW({ onRegisteredSW: (_url, r) => setRegistration(r) });

  useEffect(() => {
    if (!registration) return;
    const check = () => {
      if (navigator.onLine && document.visibilityState === "visible") void registration.update().catch(() => {});
    };
    const timer = setInterval(check, CHECK_EVERY);
    document.addEventListener("visibilitychange", check);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", check);
    };
  }, [registration]);

  if (!needRefresh) return null;
  return (
    <div
      role="status"
      className="fixed inset-x-4 bottom-[calc(1.5rem+env(safe-area-inset-bottom))] z-50 flex items-center gap-4 rounded-md bg-ink py-2.5 pl-4 pr-2 text-sm text-canvas shadow-pop sm:inset-x-auto sm:right-6"
    >
      <span className="min-w-0 flex-1">
        <Trans>有新版本</Trans>
      </span>
      <button
        type="button"
        onClick={() => {
          // 这一页还没被离线脚本接管（第一次打开时）：直接重新载入就是新版本
          if (!navigator.serviceWorker?.controller) return location.reload();
          void updateServiceWorker(true);
          // 正常情况下新版本接管后页面会自己重新载入；万一没有，3 秒后手动载入
          setTimeout(() => location.reload(), 3000);
        }}
        className="shrink-0 font-medium underline-offset-2 hover:underline"
      >
        <Trans>刷新</Trans>
      </button>
      <button
        type="button"
        onClick={() => setNeedRefresh(false)}
        aria-label={t`稍后再说`}
        title={t`稍后再说`}
        className="grid size-7 shrink-0 place-items-center rounded-sm opacity-70 transition-opacity duration-150 hover:opacity-100"
      >
        <X size={14} />
      </button>
    </div>
  );
}
