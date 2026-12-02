import { Trans } from "@lingui/react/macro";
import { lazy, Suspense } from "react";
import { AuthLoading, Authenticated, Unauthenticated } from "convex/react";
import { ActivityPage } from "@/features/activity/ActivityPage";
import { SignIn } from "@/features/auth/SignIn";
import { Home } from "@/features/home/Home";
import { MembersPage } from "@/features/members/MembersPage";
import { OutlinePage } from "@/features/outline/OutlinePage";
import { TasksPage } from "@/features/tasks/TasksPage";
import { LocaleSync } from "@/lib/LocaleSync";
import { OfflineApp } from "@/features/offline/OfflineApp";
import { loadSnapshot } from "@/lib/offlineSnapshot";
import { navigate, useHashRoute } from "@/lib/useHashRoute";
import { useOnline } from "@/lib/useOnline";

// 图（React Flow + ELK）较大，打开时才加载
const MindMapPage = lazy(() => import("@/features/graph/MindMapPage").then((m) => ({ default: m.MindMapPage })));
const DepsPage = lazy(() => import("@/features/graph/DepsPage").then((m) => ({ default: m.DepsPage })));

export default function App() {
  const route = useHashRoute();
  const online = useOnline();
  // 没网时 Convex 连不上、登录状态也确认不了：直接显示这台设备上的离线快照（只读）
  if (!online) return <OfflineApp snapshot={loadSnapshot()} route={route} />;
  return (
    <>
      <AuthLoading>
        <main className="grid min-h-dvh place-items-center text-ink-3">
          <span className="text-sm">
            <Trans>正在加载…</Trans>
          </span>
        </main>
      </AuthLoading>
      <Unauthenticated>
        <SignIn />
      </Unauthenticated>
      <Authenticated>
        <LocaleSync />
        {route === "/members" ? (
          <MembersPage onBack={() => navigate("/")} />
        ) : route === "/activity" ? (
          <ActivityPage onBack={() => navigate("/")} />
        ) : route === "/tasks" ? (
          <TasksPage onBack={() => navigate("/")} />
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
          <Home />
        )}
      </Authenticated>
    </>
  );
}
