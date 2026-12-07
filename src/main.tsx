// 必须最先执行：把旧名 LifeOS 时期的本机设置搬到新键名
import "@/lib/storageMigration";
import { ConvexBetterAuthProvider } from "@convex-dev/better-auth/react";
import { I18nProvider } from "@lingui/react";
import { ConvexReactClient } from "convex/react";
import { StrictMode, Suspense, lazy } from "react";
import { createRoot } from "react-dom/client";
import App from "./App";
import { UpdatePrompt } from "@/features/offline/UpdatePrompt";
import { authClient } from "@/lib/auth-client";
import { activateLocale, detectLocale, i18n } from "@/lib/i18n";
import { initTheme } from "@/lib/theme";
import "./fonts.css";
import "./index.css";

const convex = new ConvexReactClient(import.meta.env.VITE_CONVEX_URL as string);

// 阶段 1 设计确认用的示例页（样例数据，不连后端、不需要登录），只在本地开发时可用。
const preview = new URLSearchParams(window.location.search).get("preview");
const PREVIEWS = {
  today: lazy(() => import("@/features/design-preview/TodayPreview")),
  members: lazy(() => import("@/features/design-preview/MembersPreview")),
  outline: lazy(() => import("@/features/design-preview/OutlinePreview")),
  map: lazy(() => import("@/features/design-preview/MapPreview")),
  tree: lazy(() => import("@/features/design-preview/MapPreview").then((m) => ({ default: m.TreePreview }))),
  layersoutline: lazy(() => import("@/features/design-preview/OutlinePreview").then((m) => ({ default: m.LayersOutlinePreview }))),
  layerstasks: lazy(() => import("@/features/design-preview/TasksPreview").then((m) => ({ default: m.LayersTasksPreview }))),
  layersmap: lazy(() => import("@/features/design-preview/MapPreview").then((m) => ({ default: m.LayersMapPreview }))),
  layers: lazy(() => import("@/features/design-preview/MapPreview").then((m) => ({ default: m.LayersTreePreview }))),
  deps: lazy(() => import("@/features/design-preview/DepsPreview")),
  tasks: lazy(() => import("@/features/design-preview/TasksPreview")),
  activity: lazy(() => import("@/features/design-preview/ActivityPreview")),
  offline: lazy(() => import("@/features/design-preview/OfflinePreview")),
  signin: lazy(() => import("@/features/auth/SignIn").then((m) => ({ default: m.SignIn }))),
};
const Preview = preview && preview in PREVIEWS ? PREVIEWS[preview as keyof typeof PREVIEWS] : null;

initTheme();

// 先加载界面语言再渲染，避免先闪一下另一种语言
await activateLocale(detectLocale());

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <I18nProvider i18n={i18n}>
    {import.meta.env.DEV && Preview ? (
      <Suspense fallback={null}>
        <Preview />
      </Suspense>
    ) : (
      <ConvexBetterAuthProvider client={convex} authClient={authClient}>
        <App />
        <UpdatePrompt />
      </ConvexBetterAuthProvider>
    )}
    </I18nProvider>
  </StrictMode>,
);
