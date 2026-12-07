import { Trans, useLingui } from "@lingui/react/macro";
import { useEffect, useState, type FormEvent } from "react";
import { authClient } from "@/lib/auth-client";

const inputClass =
  "h-10 w-full rounded-md border border-line bg-canvas px-3 text-sm text-ink placeholder:text-ink-3 outline-none transition-colors duration-150 focus:border-ink-3 touch:text-base";

/**
 * 修改登录邮箱（设置页「我的账号」，LYC 2026-12-07）：输入新邮箱和现在的密码。
 * 后端是 convex/lib/changeEmail.ts 的 /change-email-with-password：还没有发信服务，所以用密码确认，不发确认信；
 * 改完自己在各个空间的成员资格也跟着换成新邮箱。
 */
export function ChangeEmailDialog({ current, onClose }: { current: string; onClose: () => void }) {
  const { t } = useLingui();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && !pending && onClose();
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose, pending]);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (pending) return;
    setError(null);
    const next = email.trim().toLowerCase();
    if (next === current.trim().toLowerCase()) return setError(t`新邮箱和现在的一样`);
    setPending(true);
    const { error } = await authClient.$fetch<{ status: boolean; email: string }>("/change-email-with-password", {
      method: "POST",
      body: { newEmail: next, password },
    });
    setPending(false);
    if (error) {
      const code = (error as { code?: string }).code;
      setError(
        code === "INVALID_PASSWORD"
          ? t`密码不对`
          : code === "EMAIL_TAKEN"
            ? t`这个邮箱已经有人在用了`
            : code === "INVALID_EMAIL"
              ? t`邮箱格式不对`
              : code === "SAME_EMAIL"
                ? t`新邮箱和现在的一样`
                : t`没改成功，请稍后再试`,
      );
      return;
    }
    setDone(next);
  };

  return (
    <>
      <div aria-hidden className="fixed inset-0 z-40 bg-ink/10" onPointerDown={() => !pending && onClose()} />
      <div
        role="dialog"
        aria-modal="true"
        aria-label={t`修改邮箱`}
        className="fixed inset-x-4 top-[12vh] z-40 mx-auto max-w-sm rounded-lg bg-raised p-5 shadow-pop"
      >
        <h2 className="text-base font-semibold text-ink">
          <Trans>修改邮箱</Trans>
        </h2>
        {done ? (
          <>
            <p role="status" className="mt-3 text-sm leading-6 text-ink-2">
              <Trans>登录邮箱已改成 {done}。下次登录用新邮箱，密码不变。</Trans>
            </p>
            <div className="mt-5 flex justify-end">
              <button autoFocus type="button" onClick={onClose} className="h-9 rounded-md bg-ink px-4 text-sm font-medium text-canvas hover:opacity-90">
                <Trans>好</Trans>
              </button>
            </div>
          </>
        ) : (
          <form onSubmit={submit} className="mt-4 flex flex-col gap-3">
            <p className="text-xs leading-5 text-ink-3">
              <Trans>现在是 {current}。改完之后用新邮箱登录，各个空间里也都换成新邮箱。请仔细核对，暂时不会发确认信。</Trans>
            </p>
            <input
              type="email"
              required
              autoFocus
              autoComplete="email"
              aria-label={t`新邮箱`}
              placeholder={t`新邮箱`}
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className={inputClass}
            />
            <input
              type="password"
              required
              autoComplete="current-password"
              aria-label={t`现在的密码`}
              placeholder={t`现在的密码`}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className={inputClass}
            />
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
                {pending ? <Trans>请稍候…</Trans> : <Trans>修改邮箱</Trans>}
              </button>
            </div>
          </form>
        )}
      </div>
    </>
  );
}
