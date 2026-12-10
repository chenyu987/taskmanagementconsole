import { ConvexProviderWithAuth, type ConvexReactClient } from "convex/react";
import { createContext, useCallback, useContext, useMemo, type ReactNode } from "react";
import { authClient } from "./auth-client";
import { TOKEN_KEY } from "./queryCache";

/**
 * 登录状态 + Convex 认证（替代 @convex-dev/better-auth 的 ConvexBetterAuthProvider）。
 *
 * 秒开（LYC 2026-12-08）：原来打开 App 要依次等「问服务器登录了没有（get-session）→ 换 Convex 通行证（JWT）→ 连上 WebSocket」，
 * 期间只显示「正在加载…」。现在：
 * - 这台设备上存着会话 cookie（crossDomain 插件存在 localStorage）就先当作已登录，直接显示 App（数据先用 queryCache 里上次的），
 *   get-session 在后台确认；确认是退出了 / 会话失效才回到登录页。
 * - Convex 的 JWT 也存一份（约 15 分钟有效），还没过期就直接用，省掉一次往返；过期了再换新的。
 * 在 Convex 确认之前发的 query / mutation 由 Convex 客户端排队，拿到通行证后才发出，不会以未登录身份执行。
 */

export type AuthStatus = "loading" | "signedIn" | "signedOut";
const AuthStatusContext = createContext<AuthStatus>("loading");
/** App 用它决定显示登录页还是 App（不等服务器确认） */
export const useAuthStatus = () => useContext(AuthStatusContext);

function hasStoredSession(): boolean {
  try {
    return authClient.getCookie().includes("session_token=");
  } catch {
    return false;
  }
}

function tokenExpiry(token: string): number {
  try {
    const payload = JSON.parse(atob(token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/"))) as { exp?: number };
    return typeof payload.exp === "number" ? payload.exp * 1000 : 0;
  } catch {
    return 0;
  }
}

function readToken(): string | null {
  try {
    const t = localStorage.getItem(TOKEN_KEY);
    // 至少还剩 1 分钟才用，不然直接换新的
    return t && tokenExpiry(t) > Date.now() + 60_000 ? t : null;
  } catch {
    return null;
  }
}

function writeToken(token: string | null) {
  try {
    if (token) localStorage.setItem(TOKEN_KEY, token);
    else localStorage.removeItem(TOKEN_KEY);
  } catch {
    /* 记不住只是下次多换一次 */
  }
}

function useBetterAuthForConvex() {
  const { data: session, isPending } = authClient.useSession();
  // 有存着的会话就先当作已登录；get-session 回来后以它为准
  const optimistic = isPending && hasStoredSession();
  const isAuthenticated = Boolean(session?.session) || optimistic;

  const fetchAccessToken = useCallback(async ({ forceRefreshToken = false } = {}) => {
    if (!forceRefreshToken) {
      const cached = readToken();
      if (cached) return cached;
    }
    const token = await authClient.convex
      .token({ fetchOptions: { throw: false } })
      .then(({ data }) => data?.token || null)
      .catch(() => null);
    writeToken(token);
    return token;
    // 只在登录状态变了（退出再登录、换账号）时换一个新的函数；从「先当作已登录」到「确认已登录」不换，免得重新认证
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isAuthenticated]);

  return useMemo(
    () => ({ isLoading: isPending && !isAuthenticated, isAuthenticated, fetchAccessToken }),
    [isPending, isAuthenticated, fetchAccessToken],
  );
}

export function ConvexAuthProvider({ client, children }: { client: ConvexReactClient; children: ReactNode }) {
  const auth = useBetterAuthForConvex();
  const status: AuthStatus = auth.isAuthenticated ? "signedIn" : auth.isLoading ? "loading" : "signedOut";
  // 每次渲染都要拿到最新的 auth：ConvexProviderWithAuth 在自己的渲染里调用 useAuth
  const useAuth = useCallback(() => auth, [auth]);
  return (
    <AuthStatusContext.Provider value={status}>
      <ConvexProviderWithAuth client={client} useAuth={useAuth}>
        {children}
      </ConvexProviderWithAuth>
    </AuthStatusContext.Provider>
  );
}
