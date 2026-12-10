import { Trans } from "@lingui/react/macro";
import { lazy, Suspense, useEffect } from "react";
import { useConvexAuth } from "convex/react";
import { useMutation } from "@/lib/useMutation";
import { api } from "../convex/_generated/api";
import { ActivityPage } from "@/features/activity/ActivityPage";
import { SignIn } from "@/features/auth/SignIn";
import { Home } from "@/features/home/Home";
import { OutlinePage } from "@/features/outline/OutlinePage";
import { TasksPage } from "@/features/tasks/TasksPage";
import { SearchPalette } from "@/features/search/SearchPalette";
import { SettingsPage, settingsRoute } from "@/features/settings/SettingsPage";
import { OfflineSync } from "@/features/offline/OfflineSync";
import { BackgroundErrors } from "@/features/offline/BackgroundErrors";
import { LocaleSync } from "@/lib/LocaleSync";
import { OfflineApp } from "@/features/offline/OfflineApp";
import { loadSnapshot } from "@/lib/offlineSnapshot";
import { navigate, useHashRoute } from "@/lib/useHashRoute";
import { useOnline } from "@/lib/useOnline";
import { useAuthStatus } from "@/lib/ConvexAuth";
import { CacheOwner } from "@/lib/useQuery";

// 图（React Flow + ELK）较大，打开时才加载
const MindMapPage = lazy(() => import("@/features/graph/MindMapPage").then((m) => ({ default: m.MindMapPage })));
const DepsPage = lazy(() => import("@/features/graph/DepsPage").then((m) => ({ default: m.DepsPage })));

export default function App() {
  const route = useHashRoute();
  const online = useOnline();
  // 秒开：设备上存着会话就直接显示 App（先用上次的数据），不等服务器确认登录（src/lib/ConvexAuth.tsx）
  const auth = useAuthStatus();
  // 没网时 Convex 连不上、登录状态也确认不了：直接显示这台设备上的离线快照（只读）
  if (!online) return <OfflineApp snapshot={loadSnapshot()} route={route} />;
  return (
    <>
      {auth === "loading" && (
        <main className="grid min-h-dvh place-items-center text-ink-3">
          <span className="text-sm">
            <Trans>正在加载…</Trans>
          </span>
        </main>
      )}
      {auth === "signedOut" && <SignIn />}
      {auth === "signedIn" && (
      <>
        <CacheOwner />
        <LocaleSync />
        <ConfirmedOnly>
          <ClaimInvites />
          <OfflineSync />
        </ConfirmedOnly>
        <SearchPalette />
        <BackgroundErrors />
        {settingsRoute(route) ? (
          <SettingsPage section={settingsRoute(route)!} />
        ) : route === "/activity" ? (
          <ActivityPage onBack={() => navigate("/")} />
        ) : route === "/today" ? (
          <Home />
        ) : route === "/deps" ? (
          <Suspense fallback={null}>
            <DepsPage onBack={() => navigate("/")} />
          </Suspense>
        ) : route === "/map" || route.startsWith("/map/") || route === "/tree" || route.startsWith("/tree/") ? (
          <Suspense fallback={null}>
            <MindMapPage
              // 两张图各自一个实例（布局、选中状态不串）
              key={route.startsWith("/tree") ? "tree" : "map"}
              mode={route.startsWith("/tree") ? "tree" : "mindmap"}
              focusId={route.split("/")[2] || null}
              onFocus={(id) => {
                const base = route.startsWith("/tree") ? "/tree" : "/map";
                navigate(id ? `${base}/${id}` : base);
              }}
              onBack={() => navigate("/")}
            />
          </Suspense>
        ) : route === "/outline" || route.startsWith("/outline/") ? (
          <OutlinePage
            zoomId={route.slice("/outline/".length) || null}
            onZoom={(id) => navigate(id ? `/outline/${id}` : "/outline")}
            onBack={() => navigate("/")}
          />
        ) : (
          // 首页 = 任务表（LYC 2026-12-03：像他的 Notion Tasks，几个空间的任务放一张表；看今天要做什么是其中一个视图 / #/today）
          <TasksPage />
        )}
      </>
      )}
    </>
  );
}

/** 服务器确认登录之后才挂上（一打开就要写数据的：认领邀请、交离线改动） */
function ConfirmedOnly({ children }: { children: React.ReactNode }) {
  const { isAuthenticated } = useConvexAuth();
  return isAuthenticated ? <>{children}</> : null;
}

/** 登录后按邮箱认领邀请（以前放在今日页，首页换成任务表后放到这里，进哪一页都会认领） */
function ClaimInvites() {
  const claim = useMutation(api.memberships.claimInvites);
  useEffect(() => {
    void claim({});
  }, [claim]);
  return null;
}
