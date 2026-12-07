import { Trans, useLingui } from "@lingui/react/macro";
import { useEffect, useState, type FormEvent } from "react";
import { authClient } from "@/lib/auth-client";

const MIN = 8;

const inputClass =
  "h-10 w-full rounded-md border border-line bg-canvas px-3 text-sm text-ink placeholder:text-ink-3 outline-none transition-colors duration-150 focus:border-ink-3 touch:text-base";

/**
 * 修改密码（「⋯」菜单里，LYC 2026-12-07）：输入现在的密码和新密码（至少 8 位，和注册一样，convex/auth.ts）。
 * 走 Better Auth 的 changePassword；可以顺便让别的设备都退出登录（默认不退，手机上的 app 还登着）。
 * 忘了密码的情况还没有：没有发信服务，以后接上再做「忘记密码」。
 */
export function ChangePasswordDialog({ onClose }: { onClose: () => void }) {
  const { t } = useLingui();
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [again, setAgain] = useState("");
  const [others, setOthers] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && !pending && onClose();
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose, pending]);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (pending) return;
    setError(null);
    if (next.length < MIN) return setError(t`新密码至少 8 位`);
    if (next !== again) return setError(t`两次输入的新密码不一样`);
    if (next === current) return setError(t`新密码和现在的密码一样`);
    setPending(true);
    const { error } = await authClient.changePassword({ currentPassword: current, newPassword: next, revokeOtherSessions: others });
    setPending(false);
    if (error) {
      setError(
        error.code === "INVALID_PASSWORD"
          ? t`现在的密码不对`
          : error.code === "PASSWORD_TOO_SHORT"
            ? t`新密码至少 8 位`
            : error.code === "PASSWORD_TOO_LONG"
              ? t`新密码太长了`
              : t`没改成功，请稍后再试`,
      );
      return;
    }
    setDone(true);
  };

  return (
    <>
      <div aria-hidden className="fixed inset-0 z-40 bg-ink/10" onPointerDown={() => !pending && onClose()} />
      <div
        role="dialog"
        aria-modal="true"
        aria-label={t`修改密码`}
        className="fixed inset-x-4 top-[12vh] z-40 mx-auto max-w-sm rounded-lg bg-raised p-5 shadow-pop"
      >
        <h2 className="text-base font-semibold text-ink">
          <Trans>修改密码</Trans>
        </h2>
        {done ? (
          <>
            <p role="status" className="mt-3 text-sm leading-6 text-ink-2">
              {others ? <Trans>密码已修改，别的设备已经退出登录，要用新密码重新登录。</Trans> : <Trans>密码已修改。下次登录用新密码。</Trans>}
            </p>
            <div className="mt-5 flex justify-end">
              <button autoFocus type="button" onClick={onClose} className="h-9 rounded-md bg-ink px-4 text-sm font-medium text-canvas hover:opacity-90">
                <Trans>好</Trans>
              </button>
            </div>
          </>
        ) : (
          <form onSubmit={submit} className="mt-4 flex flex-col gap-3">
            <input
              type="password"
              required
              autoFocus
              autoComplete="current-password"
              aria-label={t`现在的密码`}
              placeholder={t`现在的密码`}
              value={current}
              onChange={(e) => setCurrent(e.target.value)}
              className={inputClass}
            />
            <input
              type="password"
              required
              minLength={MIN}
              autoComplete="new-password"
              aria-label={t`新密码（至少 8 位）`}
              placeholder={t`新密码（至少 8 位）`}
              value={next}
              onChange={(e) => setNext(e.target.value)}
              className={inputClass}
            />
            <input
              type="password"
              required
              autoComplete="new-password"
              aria-label={t`再输一次新密码`}
              placeholder={t`再输一次新密码`}
              value={again}
              onChange={(e) => setAgain(e.target.value)}
              className={inputClass}
            />
            <label className="flex cursor-pointer items-center gap-2 text-sm text-ink-2">
              <input type="checkbox" checked={others} onChange={(e) => setOthers(e.target.checked)} className="size-4 accent-[var(--color-accent)]" />
              <Trans>同时让别的设备退出登录</Trans>
            </label>
            {error && (
              <p role="alert" className="text-sm text-danger">
                {error}
              </p>
            )}
            <div className="mt-2 flex justify-end gap-2">
              <button type="button" onClick={onClose} disabled={pending} className="h-9 rounded-md px-3 text-sm text-ink-3 hover:text-ink">
                <Trans context="action">取消</Trans>
              </button>
              <button type="submit" disabled={pending} className="h-9 rounded-md bg-ink px-4 text-sm font-medium text-canvas hover:opacity-90 disabled:opacity-50">
                {pending ? <Trans>请稍候…</Trans> : <Trans>修改密码</Trans>}
              </button>
            </div>
          </form>
        )}
      </div>
    </>
  );
}
