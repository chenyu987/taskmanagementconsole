import { Trans, useLingui } from "@lingui/react/macro";
import { X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useRegisterSW } from "virtual:pwa-register/react";
import { onUpdateCheck } from "@/lib/appUpdate";

/** 多久问一次服务器有没有新版本（app 一直开着的时候） */
const CHECK_EVERY = 30 * 60 * 1000;
/** 刚打开（或从后台切回来）这么久之内、还没点过没打过字：有新版本就直接换上 */
const FRESH_WINDOW = 30 * 1000;

/** 正在输入（输入框、笔记编辑器）：这时不自动重新载入 */
function isEditing() {
  const el = document.activeElement as HTMLElement | null;
  return !!el && (el.isContentEditable || el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.tagName === "SELECT");
}

/**
 * 自动更新（LYC 2026-12-04：Mac 程序坞和 iPhone 主屏幕上的 app 不会自己换新版本，每次要重装）。
 * PWA 是 prompt 模式（新版本下载好先等着），什么时候换上由这里决定，不会在打字时突然刷新：
 * - 刚打开 / 从后台切回来 30 秒内、还没点过没打过字：直接换上（打开 app 看到的就是最新版）；
 * - 用着用着发现有新版本：底部提示「有新版本 · 刷新」，点了就换；不点的话，切到别的 app（页面藏到后台）时自动换上；
 * - 「⋯」菜单的「检查更新」：马上问一次服务器，有就换上，没有就提示「已是最新版本」。
 * app 一直开着时每 30 分钟、从后台切回来时，问一次服务器有没有新版本。
 */
export function UpdatePrompt() {
  const { t } = useLingui();
  const [registration, setRegistration] = useState<ServiceWorkerRegistration>();
  const [note, setNote] = useState<"checking" | "latest" | null>(null);
  // 点了「稍后再说」只是收起提示，切到后台时照样换上
  const [dismissed, setDismissed] = useState(false);
  const {
    needRefresh: [needRefresh],
    updateServiceWorker,
  } = useRegisterSW({ onRegisteredSW: (_url, r) => setRegistration(r) });

  // 这次切到前台是什么时候、之后有没有点过 / 打过字
  const visibleSince = useRef(0);
  const touched = useRef(false);
  const applying = useRef(false);

  const apply = () => {
    if (applying.current) return;
    applying.current = true;
    // 这一页还没被离线脚本接管（第一次打开时）：直接重新载入就是新版本
    if (!navigator.serviceWorker?.controller) return location.reload();
    void updateServiceWorker(true);
    // 正常情况下新版本接管后页面会自己重新载入；万一没有，3 秒后手动载入
    setTimeout(() => location.reload(), 3000);
  };

  useEffect(() => {
    visibleSince.current = Date.now();
    const mark = () => (touched.current = true);
    const onVisible = () => {
      if (document.visibilityState !== "visible") return;
      visibleSince.current = Date.now();
      touched.current = false;
    };
    document.addEventListener("pointerdown", mark, true);
    document.addEventListener("keydown", mark, true);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      document.removeEventListener("pointerdown", mark, true);
      document.removeEventListener("keydown", mark, true);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, []);

  // 有新版本了：能不打扰地换就马上换，不然等切到后台时再换
  useEffect(() => {
    if (!needRefresh) return;
    const quiet = () => !isEditing();
    const fresh = Date.now() - visibleSince.current < FRESH_WINDOW && !touched.current;
    if ((document.visibilityState === "hidden" || fresh) && quiet()) return apply();
    const onHide = () => {
      if (document.visibilityState === "hidden" && quiet()) apply();
    };
    document.addEventListener("visibilitychange", onHide);
    return () => document.removeEventListener("visibilitychange", onHide);
    // apply 每次渲染都是新的，但里面只用 ref 和稳定的 updateServiceWorker
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [needRefresh]);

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

  // 「检查更新」：问一次服务器；新版本下载好了（waiting）就换上，没有就提示已是最新
  useEffect(
    () =>
      onUpdateCheck(() => {
        if (!registration) return location.reload();
        setNote("checking");
        void (async () => {
          try {
            await registration.update();
          } catch {
            /* 没网：当作没有新版本 */
          }
          const installing = registration.installing;
          if (installing)
            await new Promise<void>((done) => {
              installing.addEventListener("statechange", () => installing.state !== "installing" && done());
              setTimeout(done, 20000);
            });
          if (registration.waiting) return apply();
          setNote("latest");
          setTimeout(() => setNote(null), 3000);
        })();
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [registration],
  );

  const show = needRefresh && !dismissed;
  if (!show && !note) return null;
  return (
    <div
      role="status"
      className="fixed inset-x-4 bottom-[calc(1.5rem+env(safe-area-inset-bottom))] z-50 flex items-center gap-4 rounded-md bg-ink py-2.5 pl-4 pr-2 text-sm text-canvas shadow-pop sm:inset-x-auto sm:right-6"
    >
      <span className="min-w-0 flex-1">
        {show ? <Trans>有新版本</Trans> : note === "checking" ? <Trans>正在检查更新…</Trans> : <Trans>已是最新版本</Trans>}
      </span>
      {show && (
        <>
          <button type="button" onClick={apply} className="shrink-0 font-medium underline-offset-2 hover:underline">
            <Trans>刷新</Trans>
          </button>
          <button
            type="button"
            onClick={() => setDismissed(true)}
            aria-label={t`稍后再说`}
            title={t`稍后再说`}
            className="grid size-7 shrink-0 place-items-center rounded-sm opacity-70 transition-opacity duration-150 hover:opacity-100"
          >
            <X size={14} />
          </button>
        </>
      )}
      {!show && <span className="w-2" />}
    </div>
  );
}
